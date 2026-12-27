import { env } from '$env/dynamic/public';
import { createServerClient } from '@supabase/ssr';
import type { Handle } from '@sveltejs/kit';

export const handle: Handle = async ({ event, resolve }) => {
	const supabaseUrl = env.PUBLIC_SUPABASE_URL?.trim();
	const supabaseKey = env.PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

	if (supabaseUrl && supabaseKey) {
		event.locals.supabase = createServerClient(supabaseUrl, supabaseKey, {
			cookies: {
				getAll: () => event.cookies.getAll(),
				setAll: (cookiesToSet, headers) => {
					cookiesToSet.forEach(({ name, value, options }) => {
						event.cookies.set(name, value, { ...options, path: '/' });
					});
					if (headers && Object.keys(headers).length > 0) {
						event.setHeaders(headers);
					}
				}
			}
		});
	} else {
		event.locals.supabase = null;
	}

	event.locals.safeGetUser = async () => {
		if (!event.locals.supabase) return null;
		try {
			const { data, error } = await event.locals.supabase.auth.getClaims();
			if (error || !data?.claims?.sub) return null;
			return {
				id: String(data.claims.sub),
				email: typeof data.claims.email === 'string' ? data.claims.email : null
			};
		} catch {
			return null;
		}
	};

	return resolve(event, {
		filterSerializedResponseHeaders(name) {
			return name === 'content-range' || name === 'x-supabase-api-version';
		}
	});
};
