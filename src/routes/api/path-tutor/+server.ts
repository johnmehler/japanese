import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { handleTutorStream, readJsonBody } from '$lib/server/aiModel';
import { buildPathTutorSpec, type PathTutorPayload } from '$lib/tutorPrompts';

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJsonBody<PathTutorPayload>(request);
	if (!body) return json({ error: 'Invalid JSON request.' }, { status: 400 });
	return handleTutorStream(buildPathTutorSpec(body), 'Gemini API unavailable.', true);
};
