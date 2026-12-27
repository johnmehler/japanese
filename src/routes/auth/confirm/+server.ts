import type { EmailOtpType } from '@supabase/supabase-js';
import { redirect } from '@sveltejs/kit';
import { base } from '$app/paths';
import type { RequestHandler } from './$types';

function safeNextPath(raw: string | null, origin: string): string {
	const fallback = `${base}/`;
	if (!raw) return fallback;
	try {
		const parsed = new URL(raw, origin);
		if (
			(parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
			parsed.origin === origin &&
			!parsed.pathname.startsWith('//')
		) {
			return `${parsed.pathname}${parsed.search}${parsed.hash}`;
		}
	} catch {
		// ignore malformed next URL
	}
	return fallback;
}

export const GET: RequestHandler = async ({ url, locals: { supabase } }) => {
	const next = safeNextPath(url.searchParams.get('next'), url.origin);

	if (!supabase) {
		redirect(303, next);
	}

	const code = url.searchParams.get('code');
	if (code) {
		const { error } = await supabase.auth.exchangeCodeForSession(code);
		if (!error) {
			redirect(303, next);
		}
	}

	const token_hash = url.searchParams.get('token_hash');
	const type = url.searchParams.get('type') as EmailOtpType | null;
	if (token_hash && type) {
		const { error } = await supabase.auth.verifyOtp({ type, token_hash });
		if (!error) {
			redirect(303, next);
		}
	}

	redirect(303, `${base}/account?error=confirm_failed`);
};
