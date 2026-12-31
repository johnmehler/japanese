import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { handleTutorStream, readJsonBody } from '$lib/server/aiModel';
import { buildTutorSpec, type TutorPayload } from '$lib/tutorPrompts';

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJsonBody<TutorPayload>(request);
	if (!body) return json({ error: 'Invalid JSON request body.' }, { status: 400 });
	return handleTutorStream(buildTutorSpec(body), 'Gemini API request failed.', true);
};
