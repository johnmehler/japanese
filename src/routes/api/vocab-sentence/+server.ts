import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { handleTutorStream, readJsonBody } from '$lib/server/aiModel';
import { buildVocabSentenceSpec, type VocabSentencePayload } from '$lib/tutorPrompts';

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJsonBody<VocabSentencePayload>(request);
	if (!body) return json({ error: 'Invalid JSON request.' }, { status: 400 });
	return handleTutorStream(buildVocabSentenceSpec(body), 'Sentence tutor unavailable.');
};
