import { streamText } from 'ai';
import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';
import { getStageById, type MasteryLevel } from '$lib/data/curriculum';
import { buildSocraticSystemPrompt } from '$lib/socratic';

const DEFAULT_MODEL = 'google/gemini-3-flash';
const FALLBACK_MODELS = ['google/gemini-2.5-flash', 'anthropic/claude-sonnet-4.6'];

interface ChatPayload {
	messages: { role: 'user' | 'assistant'; content: string }[];
	stageId: string;
	levels: Record<string, MasteryLevel>;
	currentSubskillId: string | null;
	targetLevel: 4 | 5;
	difficulty: 'easier' | 'standard' | 'harder';
	notes: string[];
	customGatewayKey?: string;
}

export const POST: RequestHandler = async ({ request }) => {
	let body: ChatPayload;
	try {
		body = (await request.json()) as ChatPayload;
	} catch {
		return json({ error: 'Invalid JSON request body.' }, { status: 400 });
	}

	const stage = getStageById(body.stageId || 'kana-phonology');
	const system = buildSocraticSystemPrompt({
		stage,
		levels: body.levels ?? {},
		currentSubskillId: body.currentSubskillId ?? null,
		targetLevel: body.targetLevel === 5 ? 5 : 4,
		difficulty:
			body.difficulty === 'easier' || body.difficulty === 'harder'
				? body.difficulty
				: 'standard',
		notes: Array.isArray(body.notes) ? body.notes : []
	});

	const messages = Array.isArray(body.messages)
		? body.messages
				.filter(
					(m) =>
						(m.role === 'user' || m.role === 'assistant') &&
						typeof m.content === 'string' &&
						m.content.trim().length > 0
				)
				.map((m) => ({ role: m.role, content: m.content }))
		: [];

	if (messages.length === 0) {
		messages.push({
			role: 'user',
			content: `Begin my Socratic tutoring session for "${stage.title} (${stage.japaneseTitle})". Start with the diagnostic placement per the Socratic Tutor protocol.`
		});
	}

	const model = env.AI_GATEWAY_MODEL || DEFAULT_MODEL;

	try {
		const result = streamText({
			model,
			system,
			messages,
			temperature: 0.45,
			maxOutputTokens: 700,
			providerOptions: {
				gateway: {
					models: FALLBACK_MODELS,
					caching: 'auto'
				}
			}
		});

		return result.toTextStreamResponse({
			headers: {
				'Cache-Control': 'no-cache, no-transform'
			}
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : 'AI Gateway request failed.';
		return json(
			{
				error: message,
				fallbackAvailable: true
			},
			{ status: 503 }
		);
	}
};
