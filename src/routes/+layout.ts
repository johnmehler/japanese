import { env } from '$env/dynamic/public';
import { createBrowserClient, createServerClient, isBrowser } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getBuildSupabaseEnv, isDesktopApp } from '$lib/desktop';
import type { LayoutLoad } from './$types';
import type { AuthUserSummary } from '../app';

let desktopSupabaseSingleton: SupabaseClient | null = null;

function getDesktopSupabaseClient(url: string, key: string): SupabaseClient {
	if (!desktopSupabaseSingleton) {
		desktopSupabaseSingleton = createClient(url, key, {
			auth: {
				persistSession: true,
				autoRefreshToken: true,
				detectSessionInUrl: false,
				storageKey: 'nihongo:supabase-auth'
			}
		});
	}
	return desktopSupabaseSingleton;
}

export const load: LayoutLoad = async ({ fetch, data, depends }) => {
	depends('supabase:auth');

	const baked = getBuildSupabaseEnv();
	const supabaseUrl = env.PUBLIC_SUPABASE_URL?.trim() || baked.url;
	const supabaseKey = env.PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() || baked.key;

	if (!supabaseUrl || !supabaseKey) {
		return {
			supabase: null,
			user: null as AuthUserSummary | null,
			sessionExp: null as number | null,
			cloudEnabled: false
		};
	}

	const desktop = isBrowser() && isDesktopApp();
	const serverData = data as { cookies?: { name: string; value: string }[]; serverUser?: AuthUserSummary | null } | undefined;

	const supabase = desktop
		? getDesktopSupabaseClient(supabaseUrl, supabaseKey)
		: isBrowser()
			? createBrowserClient(supabaseUrl, supabaseKey, {
					global: { fetch }
				})
			: createServerClient(supabaseUrl, supabaseKey, {
					global: { fetch },
					cookies: {
						getAll() {
							return serverData?.cookies ?? [];
						}
					}
				});

	let user: AuthUserSummary | null = serverData?.serverUser ?? null;
	let sessionExp: number | null = null;

	try {
		if (desktop) {
			const { data: sessionData } = await supabase.auth.getSession();
			const sess = sessionData?.session;
			if (sess?.user) {
				user = { id: sess.user.id, email: sess.user.email ?? null };
				sessionExp = sess.expires_at ?? null;
			} else {
				user = null;
			}
		} else {
			const { data: claimsData, error } = await supabase.auth.getClaims();
			if (!error && claimsData?.claims?.sub) {
				user = {
					id: String(claimsData.claims.sub),
					email: typeof claimsData.claims.email === 'string' ? claimsData.claims.email : null
				};
				sessionExp = typeof claimsData.claims.exp === 'number' ? claimsData.claims.exp : null;
			} else if (isBrowser()) {
				const { data: userData } = await supabase.auth.getUser();
				if (userData?.user) {
					user = { id: userData.user.id, email: userData.user.email ?? null };
				} else {
					user = null;
				}
			}
		}
	} catch {
		// keep fallback when offline
	}

	return {
		supabase,
		user,
		sessionExp,
		cloudEnabled: true
	};
};
