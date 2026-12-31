import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { handleTutorStream, readJsonBody } from '$lib/server/aiModel';
import { buildConversationSpec, type ConversationPayload } from '$lib/tutorPrompts';

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJsonBody<ConversationPayload>(request);
	if (!body) return json({ error: 'Invalid JSON request.' }, { status: 400 });
	return handleTutorStream(buildConversationSpec(body), 'Conversation partner unavailable.', true);
};
