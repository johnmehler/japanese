import vercelAdapter from '@sveltejs/adapter-vercel';
import staticAdapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

const isDesktop = process.env.TAURI_BUILD === '1';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: isDesktop
		? {
				adapter: staticAdapter({
					pages: 'build-desktop',
					assets: 'build-desktop',
					fallback: 'index.html',
					precompress: false,
					strict: false
				}),
				paths: {
					base: ''
				},
				files: {
					routes: 'src/.desktop-routes'
				}
			}
		: {
				adapter: vercelAdapter(),
				paths: {
					base: '/japanese'
				}
			}
};

export default config;
