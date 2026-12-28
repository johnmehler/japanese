import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { generateText, streamText } from 'ai';
import { env } from '$env/dynamic/private';
import {
	buildScopeRewriteInstruction,
	detectScopeViolations,
	type ScopeGuardConfig
} from './scopeGuard';

const GATEWAY_DEFAULT_MODEL = 'google/gemini-2.5-flash-lite';
const GATEWAY_FALLBACK_MODELS = ['anthropic/claude-haiku-5.5', 'google/gemini-3.1-flash-lite'];
const DIRECT_GOOGLE_MODEL = 'gemini-3.8-flash';

interface StreamTutorParams {
	system: string;
	messages: { role: 'user' | 'assistant'; content: string }[];
	temperature: number;
	maxOutputTokens: number;
	scopeGuard?: ScopeGuardConfig;
}

const CONTROL_TAG_RE =
	/<(unit_check|exam_grade|vocab_check|skill_update)>[\s\S]*?<\/\1>/g;

function preserveTerminalControlTags(original: string, rewritten: string): string {
	const originalTags = [...original.matchAll(CONTROL_TAG_RE)].map((m) => ({
		tagName: m[1],
		full: m[0]
	}));
	if (originalTags.length === 0) return rewritten;

	let out = rewritten.trimEnd();
	for (const { tagName, full } of originalTags) {
		const presentRe = new RegExp(`<${tagName}>[\\s\\S]*?<\\/${tagName}>`);
		if (!presentRe.test(out)) {
			out = `${out}\n${full}`;
		}
	}
	return out;
}

export async function generateTutorTextOnce(params: {
	system?: string;
	messages?: { role: 'user' | 'assistant'; content: string }[];
	prompt?: string;
	temperature: number;
	maxOutputTokens: number;
}): Promise<{ text: string; provider: 'google-direct' | 'vercel-gateway' }> {
	const googleKey = env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();

	if (googleKey) {
		try {
			const google = createGoogleGenerativeAI({ apiKey: googleKey });
			const modelId = env.GOOGLE_MODEL?.trim() || DIRECT_GOOGLE_MODEL;
			const result = await generateText({
				model: google(modelId),
				...(params.system ? { system: params.system } : {}),
				...(params.messages ? { messages: params.messages } : { prompt: params.prompt ?? '' }),
				temperature: params.temperature,
				maxOutputTokens: params.maxOutputTokens,
				providerOptions: {
					google: {
						thinkingConfig: { thinkingLevel: 'low' }
					}
				}
			});
			if (result.text.trim()) {
				return { text: result.text, provider: 'google-direct' };
			}
		} catch (err) {
			console.warn('[aiModel] Google direct call failed, falling back to Vercel AI Gateway:', err instanceof Error ? err.message : err);
		}
	}

	const gatewayModel = env.AI_GATEWAY_MODEL?.trim() || GATEWAY_DEFAULT_MODEL;
	const fallbackResult = await generateText({
		model: gatewayModel,
		...(params.system ? { system: params.system } : {}),
		...(params.messages ? { messages: params.messages } : { prompt: params.prompt ?? '' }),
		temperature: params.temperature,
		maxOutputTokens: params.maxOutputTokens,
		providerOptions: {
			google: {
				thinkingConfig: { thinkingBudget: 0 }
			},
			gateway: {
				models: GATEWAY_FALLBACK_MODELS,
				caching: 'auto'
			}
		}
	});

	if (!fallbackResult.text.trim()) {
		throw new Error('AI model returned an empty response.');
	}

	return { text: fallbackResult.text, provider: 'vercel-gateway' };
}

/**
 * Streams or scope-verifies a tutor response, preferring direct Google AI Studio when
 * GOOGLE_GENERATIVE_AI_API_KEY is configured, and automatically falling back to Vercel AI Gateway
 * if the direct key fails.
 *
 * When `scopeGuard` is supplied, the draft response is deterministically checked against the
 * learner's locked boundaries (e.g. untaught past tense, て-form, unlearned kanji) BEFORE being
 * sent to the client — and automatically rewritten (up to 2 passes) if any violation slips through,
 * while preserving terminal XML control tags (<unit_check>, <exam_grade>, <vocab_check>, <skill_update>).
 */
export async function streamTutorResponse(params: StreamTutorParams): Promise<Response> {
	if (params.scopeGuard) {
		const guardedSystem = `${params.system}\n\n${params.scopeGuard.perTurnReminder}`;
		const draft = await generateTutorTextOnce({
			system: guardedSystem,
			messages: params.messages,
			temperature: params.temperature,
			maxOutputTokens: params.maxOutputTokens
		});

		let bestText = draft.text;
		let bestViolations = detectScopeViolations(draft.text, params.scopeGuard);
		let provider = draft.provider;
		let guardStatus: 'clean' | 'rewritten' | 'best-effort' =
			bestViolations.length === 0 ? 'clean' : 'best-effort';

		for (let attempt = 0; attempt < 2 && bestViolations.length > 0; attempt++) {
			try {
				const rewriteInstruction = buildScopeRewriteInstruction(bestViolations, params.scopeGuard);
				const corrected = await generateTutorTextOnce({
					system: guardedSystem,
					messages: [
						...params.messages,
						{ role: 'assistant', content: bestText },
						{ role: 'user', content: rewriteInstruction }
					],
					temperature: Math.min(0.2, params.temperature),
					maxOutputTokens: params.maxOutputTokens
				});
				if (corrected.text.trim()) {
					const withTags = preserveTerminalControlTags(draft.text, corrected.text);
					const remaining = detectScopeViolations(withTags, params.scopeGuard);
					if (remaining.length < bestViolations.length) {
						bestText = withTags;
						bestViolations = remaining;
						provider = corrected.provider;
						guardStatus = remaining.length === 0 ? 'rewritten' : 'best-effort';
					}
				}
			} catch (err) {
				console.warn('[aiModel] Scope rewrite attempt failed:', err instanceof Error ? err.message : err);
				break;
			}
		}

		return new Response(bestText, {
			status: 200,
			headers: {
				'Content-Type': 'text/plain; charset=utf-8',
				'Cache-Control': 'no-cache, no-transform',
				'X-Tutor-Provider': provider,
				'X-Scope-Guard': guardStatus
			}
		});
	}

	const googleKey = env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();

	if (googleKey) {
		try {
			const google = createGoogleGenerativeAI({ apiKey: googleKey });
			const modelId = env.GOOGLE_MODEL?.trim() || DIRECT_GOOGLE_MODEL;
			const result = streamText({
				model: google(modelId),
				system: params.system,
				messages: params.messages,
				temperature: params.temperature,
				maxOutputTokens: params.maxOutputTokens,
				providerOptions: {
					google: {
						thinkingConfig: { thinkingLevel: 'low' }
					}
				}
			});

			// Loop past any empty leading chunks (e.g. while thinking starts) before deciding fallback
			const iterator = result.textStream[Symbol.asyncIterator]();
			while (true) {
				const next = await iterator.next();
				if (next.done) break;
				if (next.value) {
					return createTextStreamResponse(next.value, iterator);
				}
			}
		} catch (err) {
			console.warn('[aiModel] Google direct stream failed, falling back to Vercel AI Gateway:', err instanceof Error ? err.message : err);
		}
	}

	const gatewayModel = env.AI_GATEWAY_MODEL?.trim() || GATEWAY_DEFAULT_MODEL;
	const fallbackResult = streamText({
		model: gatewayModel,
		system: params.system,
		messages: params.messages,
		temperature: params.temperature,
		maxOutputTokens: params.maxOutputTokens,
		providerOptions: {
			google: {
				thinkingConfig: { thinkingBudget: 0 }
			},
			gateway: {
				models: GATEWAY_FALLBACK_MODELS,
				caching: 'auto'
			}
		}
	});

	return fallbackResult.toTextStreamResponse({
		headers: {
			'Cache-Control': 'no-cache, no-transform',
			'X-Tutor-Provider': 'vercel-gateway'
		}
	});
}

function createTextStreamResponse(
	firstChunk: string,
	iterator: AsyncIterator<string>
): Response {
	const encoder = new TextEncoder();
	const stream = new ReadableStream<Uint8Array>({
		async start(controller) {
			try {
				controller.enqueue(encoder.encode(firstChunk));
				while (true) {
					const { value, done } = await iterator.next();
					if (done) break;
					if (value) controller.enqueue(encoder.encode(value));
				}
				controller.close();
			} catch (err) {
				controller.error(err);
			}
		}
	});

	return new Response(stream, {
		status: 200,
		headers: {
			'Content-Type': 'text/plain; charset=utf-8',
			'Cache-Control': 'no-cache, no-transform',
			'X-Tutor-Provider': 'google-direct'
		}
	});
}
