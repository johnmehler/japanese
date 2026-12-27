import type { SupabaseClient } from '@supabase/supabase-js';

export interface AuthUserSummary {
	id: string;
	email: string | null;
}

declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			supabase: SupabaseClient | null;
			safeGetUser: () => Promise<AuthUserSummary | null>;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
