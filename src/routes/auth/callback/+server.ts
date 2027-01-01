import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { LOGIN_COOKIE, completeLogin, safeRedirect } from '#lib/server/oauth.ts';
import { setSession } from '#lib/server/session.ts';

interface LoginAttempt {
	state: string;
	verifier: string;
	redirectTo: string;
}

/** Discord sends the user back here with `code` and `state`. */
export const GET: RequestHandler = async ({ url, cookies }) => {
	const raw = cookies.get(LOGIN_COOKIE);
	cookies.delete(LOGIN_COOKIE, { path: '/auth' });

	let attempt: LoginAttempt | null = null;
	try {
		attempt = raw ? (JSON.parse(raw) as LoginAttempt) : null;
	} catch {
		attempt = null;
	}

	const state = url.searchParams.get('state');
	if (!attempt || !state || state !== attempt.state) {
		throw error(400, 'Login expired or was started elsewhere. Try again.');
	}

	// The user pressed Cancel on Discord's screen.
	if (url.searchParams.get('error')) {
		throw redirect(303, safeRedirect(attempt.redirectTo));
	}

	const code = url.searchParams.get('code');
	if (!code) throw error(400, 'Discord did not return a login code.');

	const user = await completeLogin(url.origin, code, attempt.verifier);
	setSession(cookies, user);

	throw redirect(303, safeRedirect(attempt.redirectTo));
};
