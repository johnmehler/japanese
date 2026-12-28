import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getStageById, type MasteryLevel } from '$lib/data/curriculum';
import { FLUENCY_PATH } from '$lib/data/path';
import { buildSocraticSystemPrompt } from '$lib/socratic';
import { streamTutorResponse } from '$lib/server/aiModel';
import { containsPastTense } from '$lib/server/scopeGuard';

interface ChatPayload {
	messages: { role: 'user' | 'assistant'; content: string }[];
	stageId: string;
	levels: Record<string, MasteryLevel>;
	currentSubskillId: string | null;
	targetLevel: 4 | 5;
	difficulty: 'easier' | 'standard' | 'harder';
	notes: string[];
	customGatewayKey?: string;
	completedUnitIds?: string[];
	currentPathUnitOrder?: number;
	unlockedKanji?: string[];
}

export const POST: RequestHandler = async ({ request }) => {
	let body: ChatPayload;
	try {
		body = (await request.json()) as ChatPayload;
	} catch {
		return json({ error: 'Invalid JSON request body.' }, { status: 400 });
	}

	const stage = getStageById(body.stageId || 'kana-phonology');
	const completedIds = Array.isArray(body.completedUnitIds) ? body.completedUnitIds : [];
	const studiedUnits = FLUENCY_PATH.filter((u) => completedIds.includes(u.id));
	const studiedUnitsSummary =
		studiedUnits.length > 0
			? studiedUnits
					.map((u) => `- Unit ${u.order} (${u.title}): ${u.lessons.map((l) => l.title).join(', ')}`)
					.join('\n')
			: 'None completed yet (early beginner on Unit 1).';

	const currentPathUnitOrder =
		typeof body.currentPathUnitOrder === 'number' ? body.currentPathUnitOrder : 1;
	const allowPastTense =
		stage.id === 'verbs-conjugation' ||
		stage.number >= 5 ||
		(currentPathUnitOrder >= 9 && stage.number > 2);

	const rawNotes = Array.isArray(body.notes) ? body.notes : [];
	const filteredNotes = allowPastTense ? rawNotes : rawNotes.filter((n) => !containsPastTense(n));

	const system = buildSocraticSystemPrompt({
		stage,
		levels: body.levels ?? {},
		currentSubskillId: body.currentSubskillId ?? null,
		targetLevel: body.targetLevel === 5 ? 5 : 4,
		difficulty:
			body.difficulty === 'easier' || body.difficulty === 'harder'
				? body.difficulty
				: 'standard',
		notes: filteredNotes,
		studiedUnitsSummary,
		unlockedKanji: Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [],
		currentPathUnitOrder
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
			content: `Begin my Socratic tutoring session for "${stage.title} (${stage.japaneseTitle})". Start with the diagnostic placement per the Socratic Tutor protocol.${!allowPastTense ? ' (Strictly PRESENT tense only — do NOT ask about or use past tense.)' : ''}`
		});
	}

	try {
		return await streamTutorResponse({
			system,
			messages,
			temperature: 0.45,
			maxOutputTokens: 450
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
