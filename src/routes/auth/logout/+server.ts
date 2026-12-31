import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { clearSession } from '#lib/server/session.ts';

// POST only (a form button), so another site can't log people out with a link.
export const POST: RequestHandler = ({ cookies }) => {
	clearSession(cookies);
	throw redirect(303, '/');
};
