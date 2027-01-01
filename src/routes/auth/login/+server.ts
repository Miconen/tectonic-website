import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { LOGIN_COOKIE, authorizeUrl, newLoginAttempt, safeRedirect } from '#lib/server/oauth.ts';

/** Starts Discord login. `?redirectTo=/path` says where to land afterwards. */
export const GET: RequestHandler = ({ url, cookies }) => {
	const { state, verifier, challenge } = newLoginAttempt();
	const redirectTo = safeRedirect(url.searchParams.get('redirectTo'));

	cookies.set(LOGIN_COOKIE, JSON.stringify({ state, verifier, redirectTo }), {
		path: '/auth',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: 10 * 60
	});

	// Kit 3 refuses off-site redirects unless their origin is allowed.
	throw redirect(303, authorizeUrl(url.origin, state, challenge), {
		external: ['https://discord.com']
	});
};
