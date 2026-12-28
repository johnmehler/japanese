import type { SupabaseClient } from '@supabase/supabase-js';

export interface AuthUserSummary {
	id: string;
	email: string | null;
}

declare global {
	const __NIH_DESKTOP_BUILD__: boolean | undefined;
	const __NIH_API_ORIGIN__: string | undefined;
	const __NIH_PUBLIC_SUPABASE_URL__: string | undefined;
	const __NIH_PUBLIC_SUPABASE_KEY__: string | undefined;

	namespace App {
		interface Locals {
			supabase: SupabaseClient | null;
			safeGetUser: () => Promise<AuthUserSummary | null>;
		}
	}
}

export {};
