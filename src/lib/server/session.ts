/**
 * Stateless sessions: the session is a signed cookie, so the website needs no
 * database. The cookie holds who the user is and whether they were a mod when
 * they logged in. It cannot be forged without SESSION_SECRET, but it is not
 * encrypted, so it must never hold secrets (no Discord tokens, no API key).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { SESSION_SECRET } from '$app/env/private';
import { error, type Cookies } from '@sveltejs/kit';

export const SESSION_COOKIE = 'session';

/** Mod status is checked at login only, so keep sessions short. */
export const SESSION_TTL_SECONDS = 24 * 60 * 60;

export interface Session {
	id: string;
	username: string;
	avatar: string | null;
	isMod: boolean;
	/** Expiry, unix seconds. */
	exp: number;
}

function secret(): string {
	const s = SESSION_SECRET;
	if (!s || s.length < 32) {
		throw error(500, 'SESSION_SECRET is not configured (needs at least 32 characters)');
	}
	return s;
}

function sign(payload: string): string {
	return createHmac('sha256', secret()).update(payload).digest('base64url');
}

export function encodeSession(session: Session): string {
	const payload = Buffer.from(JSON.stringify(session)).toString('base64url');
	return `${payload}.${sign(payload)}`;
}

/** Returns the session if the cookie is genuine and unexpired, else null. */
export function decodeSession(value: string | undefined): Session | null {
	if (!value) return null;
	const dot = value.indexOf('.');
	if (dot < 1) return null;
	const payload = value.slice(0, dot);
	const given = Buffer.from(value.slice(dot + 1));
	const expected = Buffer.from(sign(payload));
	if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

	try {
		const s = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Session;
		if (typeof s.exp !== 'number' || s.exp * 1000 < Date.now()) return null;
		return s;
	} catch {
		return null;
	}
}

export function setSession(cookies: Cookies, user: Omit<Session, 'exp'>): void {
	const session: Session = { ...user, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS };
	cookies.set(SESSION_COOKIE, encodeSession(session), {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: SESSION_TTL_SECONDS
	});
}

export function clearSession(cookies: Cookies): void {
	cookies.delete(SESSION_COOKIE, { path: '/' });
}
