import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { streamText } from 'ai';
import { env } from '$env/dynamic/private';

const GATEWAY_DEFAULT_MODEL = 'google/gemini-2.5-flash-lite';
const GATEWAY_FALLBACK_MODELS = ['anthropic/claude-haiku-5.5', 'google/gemini-3.1-flash-lite'];
const DIRECT_GOOGLE_MODEL = 'gemini-3.8-flash';

interface StreamTutorParams {
	system: string;
	messages: { role: 'user' | 'assistant'; content: string }[];
	temperature: number;
	maxOutputTokens: number;
}

/**
 * Streams a tutor response, preferring direct Google AI Studio when GOOGLE_GENERATIVE_AI_API_KEY
 * is configured, and automatically falling back to Vercel AI Gateway if the direct key fails
 * (e.g. while Google billing verification is still pending).
 */
export async function streamTutorResponse(params: StreamTutorParams): Promise<Response> {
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
