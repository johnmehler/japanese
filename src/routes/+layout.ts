import { env } from '$env/dynamic/public';
import { createBrowserClient, createServerClient, isBrowser } from '@supabase/ssr';
import type { LayoutLoad } from './$types';
import type { AuthUserSummary } from '../app';

export const load: LayoutLoad = async ({ fetch, data, depends }) => {
	depends('supabase:auth');

	const supabaseUrl = env.PUBLIC_SUPABASE_URL?.trim();
	const supabaseKey = env.PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

	if (!supabaseUrl || !supabaseKey) {
		return {
			supabase: null,
			user: null as AuthUserSummary | null,
			sessionExp: null as number | null,
			cloudEnabled: false
		};
	}

	const supabase = isBrowser()
		? createBrowserClient(supabaseUrl, supabaseKey, {
				global: { fetch }
			})
		: createServerClient(supabaseUrl, supabaseKey, {
				global: { fetch },
				cookies: {
					getAll() {
						return data.cookies;
					}
				}
			});

	let user: AuthUserSummary | null = data.serverUser ?? null;
	let sessionExp: number | null = null;

	try {
		const { data: claimsData, error } = await supabase.auth.getClaims();
		if (!error && claimsData?.claims?.sub) {
			user = {
				id: String(claimsData.claims.sub),
				email: typeof claimsData.claims.email === 'string' ? claimsData.claims.email : null
			};
			sessionExp = typeof claimsData.claims.exp === 'number' ? claimsData.claims.exp : null;
		} else if (isBrowser()) {
			// Fall back to checking active browser user cleanly if claims weren't cached yet
			const { data: userData } = await supabase.auth.getUser();
			if (userData?.user) {
				user = { id: userData.user.id, email: userData.user.email ?? null };
			} else {
				user = null;
			}
		}
	} catch {
		// keep serverUser fallback
	}

	return {
		supabase,
		user,
		sessionExp,
		cloudEnabled: true
	};
};
