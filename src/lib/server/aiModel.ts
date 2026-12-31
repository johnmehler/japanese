import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { json } from '@sveltejs/kit';
import { generateText, streamText } from 'ai';
import { env } from '$env/dynamic/private';
import { buildScopeRewriteInstruction, detectScopeViolations, type ScopeGuardConfig } from './scopeGuard';

const GATEWAY_MODEL = 'google/gemini-2.5-flash-lite';
const GATEWAY_FALLBACKS = ['anthropic/claude-haiku-5.5', 'google/gemini-3.1-flash-lite'];
const DIRECT_MODEL = 'gemini-3.8-flash';
const CONTROL_TAG_RE = /<(unit_check|exam_grade|vocab_check|skill_update|conv_state)>[\s\S]*?<\/\1>/g;

export type ChatMsg = { role: 'user' | 'assistant'; content: string };

export async function readJsonBody<T>(request: Request): Promise<T | null> {
	try { return (await request.json()) as T; } catch { return null; }
}

export function sanitizeMessages(raw: unknown, openingPrompt?: string): ChatMsg[] {
	const msgs = Array.isArray(raw)
		? raw
			.filter((m): m is ChatMsg => Boolean(m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim().length > 0))
			.map((m) => ({ role: m.role, content: m.content }))
		: [];
	if (msgs.length === 0 && openingPrompt) msgs.push({ role: 'user', content: openingPrompt });
	return msgs;
}

function preserveTags(original: string, rewritten: string): string {
	let out = rewritten.trimEnd();
	for (const m of original.matchAll(CONTROL_TAG_RE)) {
		if (!new RegExp(`<${m[1]}>[\\s\\S]*?<\\/${m[1]}>`).test(out)) out = `${out}\n${m[0]}`;
	}
	return out;
}

const directModel = () => {
	const key = env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
	return key ? createGoogleGenerativeAI({ apiKey: key })(env.GOOGLE_MODEL?.trim() || DIRECT_MODEL) : null;
};

const gatewayOpts = { google: { thinkingConfig: { thinkingBudget: 0 } }, gateway: { models: GATEWAY_FALLBACKS, caching: 'auto' as const } };
const directOpts = { google: { thinkingConfig: { thinkingLevel: 'low' as const } } };

export async function generateTutorTextOnce(params: {
	system?: string; messages?: ChatMsg[]; prompt?: string; temperature: number; maxOutputTokens: number;
}): Promise<{ text: string; provider: 'google-direct' | 'vercel-gateway' }> {
	const baseArgs = {
		...(params.system ? { system: params.system } : {}),
		...(params.messages ? { messages: params.messages } : { prompt: params.prompt ?? '' }),
		temperature: params.temperature,
		maxOutputTokens: params.maxOutputTokens
	};
	const dm = directModel();
	if (dm) {
		try {
			const res = await generateText({ model: dm, ...baseArgs, providerOptions: directOpts });
			if (res.text.trim()) return { text: res.text, provider: 'google-direct' };
		} catch (err) {
			console.warn('[aiModel] Google direct call failed, falling back to Gateway:', err instanceof Error ? err.message : err);
		}
	}
	const res = await generateText({ model: env.AI_GATEWAY_MODEL?.trim() || GATEWAY_MODEL, ...baseArgs, providerOptions: gatewayOpts });
	if (!res.text.trim()) throw new Error('AI model returned an empty response.');
	return { text: res.text, provider: 'vercel-gateway' };
}

export async function streamTutorResponse(params: {
	system: string; messages: ChatMsg[]; temperature: number; maxOutputTokens: number; scopeGuard?: ScopeGuardConfig;
}): Promise<Response> {
	if (params.scopeGuard) {
		const guardedSystem = `${params.system}\n\n${params.scopeGuard.perTurnReminder}`;
		const draft = await generateTutorTextOnce({ system: guardedSystem, messages: params.messages, temperature: params.temperature, maxOutputTokens: params.maxOutputTokens });
		let bestText = draft.text;
		let bestViolations = detectScopeViolations(draft.text, params.scopeGuard);
		let provider = draft.provider;
		let status: 'clean' | 'rewritten' | 'best-effort' = bestViolations.length === 0 ? 'clean' : 'best-effort';

		for (let i = 0; i < 2 && bestViolations.length > 0; i++) {
			try {
				const corr = await generateTutorTextOnce({
					system: guardedSystem,
					messages: [...params.messages, { role: 'assistant', content: bestText }, { role: 'user', content: buildScopeRewriteInstruction(bestViolations, params.scopeGuard) }],
					temperature: Math.min(0.2, params.temperature),
					maxOutputTokens: params.maxOutputTokens
				});
				if (corr.text.trim()) {
					const withTags = preserveTags(draft.text, corr.text);
					const rem = detectScopeViolations(withTags, params.scopeGuard);
					if (rem.length < bestViolations.length) {
						bestText = withTags; bestViolations = rem; provider = corr.provider;
						status = rem.length === 0 ? 'rewritten' : 'best-effort';
					}
				}
			} catch (err) {
				console.warn('[aiModel] Scope rewrite attempt failed:', err instanceof Error ? err.message : err);
				break;
			}
		}
		return new Response(bestText, {
			status: 200,
			headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Tutor-Provider': provider, 'X-Scope-Guard': status }
		});
	}

	const dm = directModel();
	if (dm) {
		try {
			const res = streamText({ model: dm, system: params.system, messages: params.messages, temperature: params.temperature, maxOutputTokens: params.maxOutputTokens, providerOptions: directOpts });
			const iter = res.textStream[Symbol.asyncIterator]();
			while (true) {
				const next = await iter.next();
				if (next.done) break;
				if (next.value) {
					const enc = new TextEncoder();
					const stream = new ReadableStream<Uint8Array>({
						async start(ctrl) {
							try {
								ctrl.enqueue(enc.encode(next.value));
								while (true) {
									const { value, done } = await iter.next();
									if (done) break;
									if (value) ctrl.enqueue(enc.encode(value));
								}
								ctrl.close();
							} catch (e) { ctrl.error(e); }
						}
					});
					return new Response(stream, {
						status: 200,
						headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Tutor-Provider': 'google-direct' }
					});
				}
			}
		} catch (err) {
			console.warn('[aiModel] Google direct stream failed, falling back to Gateway:', err instanceof Error ? err.message : err);
		}
	}

	const fb = streamText({ model: env.AI_GATEWAY_MODEL?.trim() || GATEWAY_MODEL, system: params.system, messages: params.messages, temperature: params.temperature, maxOutputTokens: params.maxOutputTokens, providerOptions: gatewayOpts });
	return fb.toTextStreamResponse({ headers: { 'Cache-Control': 'no-cache, no-transform', 'X-Tutor-Provider': 'vercel-gateway' } });
}

export async function handleTutorStream(
	params: Parameters<typeof streamTutorResponse>[0],
	fallbackError: string,
	fallbackAvailable = false
): Promise<Response> {
	try {
		return await streamTutorResponse(params);
	} catch (err) {
		return json(
			{ error: err instanceof Error ? err.message : fallbackError, ...(fallbackAvailable ? { fallbackAvailable: true } : {}) },
			{ status: 503 }
		);
	}
}
