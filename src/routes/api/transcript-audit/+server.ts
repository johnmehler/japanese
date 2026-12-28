import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { handleTutorStream, readJsonBody } from '$lib/server/aiModel';
import { buildTranscriptAuditSpec, type AuditPayload } from '$lib/tutorPrompts';

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJsonBody<AuditPayload>(request);
	if (!body) return json({ error: 'Invalid JSON request.' }, { status: 400 });
	return handleTutorStream(buildTranscriptAuditSpec(body), 'Audit unavailable.');
};
