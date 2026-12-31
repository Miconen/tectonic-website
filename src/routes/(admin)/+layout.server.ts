import { error, redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';

/**
 * Admin area: moderators only. Mod status comes from the session (checked at
 * login), so every action here must still run on the server, never trusting
 * the browser.
 */
export const load: LayoutServerLoad = async ({ locals, url }) => {
	const user = locals.user;
	if (!user) {
		throw redirect(303, `/auth/login?redirectTo=${encodeURIComponent(url.pathname + url.search)}`);
	}
	if (!user.isMod) {
		throw error(403, 'You need the Moderate Members permission in the clan Discord.');
	}
	return { user };
};
