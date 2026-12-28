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

async function generateTutorTextOnce(params: {
	system: string;
	messages: { role: 'user' | 'assistant'; content: string }[];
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
			if (result.text.trim()) {
				return { text: result.text, provider: 'google-direct' };
			}
		} catch {
			// Fall through to Vercel AI Gateway
		}
	}

	const gatewayModel = env.AI_GATEWAY_MODEL?.trim() || GATEWAY_DEFAULT_MODEL;
	const fallbackResult = await generateText({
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

	return { text: fallbackResult.text, provider: 'vercel-gateway' };
}

/**
 * Streams or scope-verifies a tutor response, preferring direct Google AI Studio when
 * GOOGLE_GENERATIVE_AI_API_KEY is configured, and automatically falling back to Vercel AI Gateway
 * if the direct key fails.
 *
 * When `scopeGuard` is supplied, the draft response is deterministically checked against the
 * learner's locked boundaries (e.g. untaught past tense, て-form, unlearned kanji) BEFORE being
 * sent to the client — and automatically rewritten in a single corrective pass if any violation slips through.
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

		const violations = detectScopeViolations(draft.text, params.scopeGuard);
		let finalText = draft.text;
		let provider = draft.provider;
		let guardStatus: 'clean' | 'rewritten' = 'clean';

		if (violations.length > 0) {
			try {
				const rewriteInstruction = buildScopeRewriteInstruction(violations, params.scopeGuard);
				const corrected = await generateTutorTextOnce({
					system: guardedSystem,
					messages: [
						...params.messages,
						{ role: 'assistant', content: draft.text },
						{ role: 'user', content: rewriteInstruction }
					],
					temperature: Math.min(0.25, params.temperature),
					maxOutputTokens: params.maxOutputTokens
				});
				if (corrected.text.trim()) {
					const remaining = detectScopeViolations(corrected.text, params.scopeGuard);
					if (remaining.length <= violations.length) {
						finalText = corrected.text;
						provider = corrected.provider;
						guardStatus = 'rewritten';
					}
				}
			} catch {
				// If rewrite pass fails transiently, still return original response rather than 503
			}
		}

		return new Response(finalText, {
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

			// Await the first chunk so 401/403/429 errors trigger automatic fallback before returning 200
			const iterator = result.textStream[Symbol.asyncIterator]();
			const first = await iterator.next();
			if (!first.done && first.value) {
				return createTextStreamResponse(first.value, iterator);
			}
		} catch {
			// Fall through to Vercel AI Gateway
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
