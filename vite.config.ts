import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig, loadEnv } from 'vite';

const nodeProcess = (globalThis as { process?: { env?: Record<string, string | undefined>; cwd?: () => string } }).process;

export default defineConfig(({ mode }) => {
	const env = nodeProcess?.env ?? {};
	const cwd = nodeProcess?.cwd?.() ?? '.';
	const isDesktop = env.TAURI_BUILD === '1';
	const pubEnv = loadEnv(mode, cwd, 'PUBLIC_');
	const apiOrigin = (pubEnv.PUBLIC_API_ORIGIN || env.PUBLIC_API_ORIGIN || 'https://japanese-orcin.vercel.app').trim();
	const supaUrl = isDesktop ? (pubEnv.PUBLIC_SUPABASE_URL || env.PUBLIC_SUPABASE_URL || '').trim() : '';
	const supaKey = isDesktop ? (pubEnv.PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.PUBLIC_SUPABASE_PUBLISHABLE_KEY || '').trim() : '';

	return {
		plugins: [sveltekit()],
		define: {
			__NIH_DESKTOP_BUILD__: JSON.stringify(isDesktop),
			__NIH_API_ORIGIN__: JSON.stringify(apiOrigin),
			__NIH_PUBLIC_SUPABASE_URL__: JSON.stringify(supaUrl),
			__NIH_PUBLIC_SUPABASE_KEY__: JSON.stringify(supaKey)
		},
		clearScreen: false,
		server: isDesktop
			? {
					port: 5174,
					strictPort: true
				}
			: undefined
	};
});
