import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { handleTutorStream, readJsonBody } from '$lib/server/aiModel';
import { buildExamSpec, type ExamPayload } from '$lib/tutorPrompts';

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJsonBody<ExamPayload>(request);
	if (!body) return json({ error: 'Invalid JSON request.' }, { status: 400 });

	const spec = buildExamSpec(body);
	if (!spec) return json({ error: 'This assessment does not have a Socratic oral defense section.' }, { status: 400 });
	return handleTutorStream(spec, 'Examiner unavailable.');
};
