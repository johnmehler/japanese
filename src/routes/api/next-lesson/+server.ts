import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { buildNextLessonPrompt, type AdaptiveLessonPlan, type NextLessonRequest } from '$lib/adaptivePlanner';
import { generateTutorTextOnce, readJsonBody } from '$lib/server/aiModel';
import { sanitizeSocraticBriefForProfile } from '$lib/scopeGuard';

export type { AdaptiveLessonPlan };

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJsonBody<Partial<NextLessonRequest>>(request);
	if (!body) return json({ error: 'Invalid JSON request.' }, { status: 400 });

	const { unit, profile, fallback, prompt } = buildNextLessonPrompt(body);

	try {
		const { text } = await generateTutorTextOnce({ prompt, temperature: 0.3, maxOutputTokens: 700 });
		const parsed = JSON.parse(text.replace(/```json|```/g, '').trim()) as { title?: string; teacherNote?: string; socraticBrief?: string };
		const opts = { unitOrder: unit.order, allowKanji: unit.order >= 8 };
		return json({
			...fallback,
			title: parsed.title?.trim() || fallback.title,
			teacherNote: sanitizeSocraticBriefForProfile(parsed.teacherNote, profile, opts) || fallback.teacherNote,
			socraticBrief: sanitizeSocraticBriefForProfile(parsed.socraticBrief, profile, opts) || fallback.socraticBrief,
			generatedBy: 'ai-teacher'
		} satisfies AdaptiveLessonPlan);
	} catch {
		return json(fallback);
	}
};
