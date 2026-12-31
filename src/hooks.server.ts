import type { Handle } from '@sveltejs/kit/hooks';
import { SESSION_COOKIE, decodeSession } from '#lib/server/session.ts';

/**
 * Reads the signed session cookie (see $lib/server/session) and attaches the
 * logged-in user to `event.locals.user`. Routes under src/routes/(admin)
 * require a moderator.
 */
export const handle: Handle = async ({ event, resolve }) => {
	const cookie = event.cookies.get(SESSION_COOKIE);
	if (cookie) {
		const session = decodeSession(cookie);
		if (session) {
			const { exp: _exp, ...user } = session;
			event.locals.user = user;
		} else {
			event.cookies.delete(SESSION_COOKIE, { path: '/' });
		}
	}
	return resolve(event);
};
