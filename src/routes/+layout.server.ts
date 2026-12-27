import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ cookies, locals }) => {
	const user = await locals.safeGetUser();
	return {
		cookies: cookies.getAll(),
		serverUser: user
	};
};
