/**
 * Discord OAuth2 login (authorization code grant with PKCE).
 *
 * We only need the Discord token for a moment at login: to learn who the user
 * is and their permissions in the clan guild. Then we revoke it and keep
 * nothing but the signed session cookie.
 */
import { createHash, randomBytes } from 'node:crypto';
import { env } from '$env/dynamic/private';
import { error } from '@sveltejs/kit';

const DISCORD = 'https://discord.com/api/v10';
const SCOPES = 'identify guilds';

/** Short-lived cookie holding one login attempt's state and PKCE verifier. */
export const LOGIN_COOKIE = 'oauth_login';

// Permission bits. GET /users/@me/guilds leaves out implicit permissions, so
// the owner and Administrator do not get Moderate Members set for them; the
// bot sees those implicitly (interaction member permissions), so count them.
const ADMINISTRATOR = 1n << 3n;
const MODERATE_MEMBERS = 1n << 40n;

function config() {
	const clientId = env.DISCORD_CLIENT_ID;
	const clientSecret = env.DISCORD_CLIENT_SECRET;
	const guildId = env.DEFAULT_GUILD_ID;
	if (!clientId || !clientSecret) {
		throw error(500, 'Discord login is not configured (DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET)');
	}
	if (!guildId) {
		throw error(500, 'DEFAULT_GUILD_ID is not configured; it decides who is a mod');
	}
	return { clientId, clientSecret, guildId };
}

export function redirectUri(origin: string): string {
	return `${origin}/auth/callback`;
}

/** Random state and PKCE verifier for one login attempt. */
export function newLoginAttempt() {
	const state = randomBytes(16).toString('base64url');
	const verifier = randomBytes(32).toString('base64url');
	const challenge = createHash('sha256').update(verifier).digest('base64url');
	return { state, verifier, challenge };
}

export function authorizeUrl(origin: string, state: string, challenge: string): string {
	const { clientId } = config();
	const params = new URLSearchParams({
		response_type: 'code',
		client_id: clientId,
		scope: SCOPES,
		redirect_uri: redirectUri(origin),
		state,
		code_challenge: challenge,
		code_challenge_method: 'S256',
		prompt: 'none'
	});
	return `https://discord.com/oauth2/authorize?${params}`;
}

async function form(url: string, body: Record<string, string>): Promise<Response> {
	const { clientId, clientSecret } = config();
	return fetch(url, {
		method: 'POST',
		headers: {
			'content-type': 'application/x-www-form-urlencoded',
			authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`
		},
		body: new URLSearchParams(body)
	});
}

async function discordGet<T>(path: string, accessToken: string): Promise<T> {
	const res = await fetch(`${DISCORD}${path}`, {
		headers: { authorization: `Bearer ${accessToken}` }
	});
	if (!res.ok) {
		console.error(`[oauth] GET ${path} failed with ${res.status}`);
		throw error(502, 'Could not read your Discord account');
	}
	return (await res.json()) as T;
}

interface DiscordUser {
	id: string;
	username: string;
	global_name: string | null;
	avatar: string | null;
}

interface PartialGuild {
	id: string;
	owner: boolean;
	permissions: string;
}

export interface LoginResult {
	id: string;
	username: string;
	avatar: string | null;
	isMod: boolean;
}

/** Same rule as the bot's RequireAdmin, plus the implicit owner/admin cases. */
export function isModerator(guild: PartialGuild | undefined): boolean {
	if (!guild) return false;
	if (guild.owner) return true;
	const perms = BigInt(guild.permissions);
	return (perms & ADMINISTRATOR) !== 0n || (perms & MODERATE_MEMBERS) !== 0n;
}

export async function completeLogin(
	origin: string,
	code: string,
	verifier: string
): Promise<LoginResult> {
	const { guildId } = config();

	const tokenRes = await form('https://discord.com/api/oauth2/token', {
		grant_type: 'authorization_code',
		code,
		redirect_uri: redirectUri(origin),
		code_verifier: verifier
	});
	if (!tokenRes.ok) {
		console.error(`[oauth] token exchange failed with ${tokenRes.status}: ${await tokenRes.text()}`);
		throw error(400, 'Discord login failed. Try again.');
	}
	const { access_token: accessToken } = (await tokenRes.json()) as { access_token: string };

	try {
		const [user, guilds] = await Promise.all([
			discordGet<DiscordUser>('/users/@me', accessToken),
			discordGet<PartialGuild[]>('/users/@me/guilds', accessToken)
		]);
		return {
			id: user.id,
			username: user.global_name || user.username,
			avatar: user.avatar,
			isMod: isModerator(guilds.find((g) => g.id === guildId))
		};
	} finally {
		// We keep nothing from Discord but the session, so drop the token.
		form('https://discord.com/api/oauth2/token/revoke', {
			token: accessToken,
			token_type_hint: 'access_token'
		}).catch((e) => console.error('[oauth] token revoke failed', e));
	}
}

/** Only allow redirects back to a path on this site. */
export function safeRedirect(target: string | null | undefined): string {
	if (!target || !target.startsWith('/') || target.startsWith('//') || target.startsWith('/\\')) {
		return '/';
	}
	return target;
}
