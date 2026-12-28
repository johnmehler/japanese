import { env } from '$env/dynamic/public';
import { createServerClient } from '@supabase/ssr';
import type { Handle } from '@sveltejs/kit';

function isAllowedDesktopOrigin(origin: string | null): boolean {
	if (!origin) return false;
	return (
		origin === 'http://tauri.localhost' ||
		origin === 'https://tauri.localhost' ||
		origin === 'tauri://localhost' ||
		/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin)
	);
}

function applyCorsHeaders(headers: Headers, origin: string) {
	headers.set('Access-Control-Allow-Origin', origin);
	headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
	headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
	headers.set('Access-Control-Max-Age', '86400');
	headers.append('Vary', 'Origin');
}

export const handle: Handle = async ({ event, resolve }) => {
	const origin = event.request.headers.get('origin');
	const isApiRoute = event.url.pathname.includes('/api/');
	const allowCors = isApiRoute && isAllowedDesktopOrigin(origin);

	if (allowCors && event.request.method === 'OPTIONS') {
		const headers = new Headers();
		applyCorsHeaders(headers, origin!);
		return new Response(null, { status: 204, headers });
	}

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

	const response = await resolve(event, {
		filterSerializedResponseHeaders(name) {
			return name === 'content-range' || name === 'x-supabase-api-version';
		}
	});

	if (allowCors && origin) {
		applyCorsHeaders(response.headers, origin);
	}

	return response;
};
