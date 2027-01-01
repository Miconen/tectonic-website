/**
 * Recheck moderator status before every admin write.
 *
 * The session cookie says whether the user was a mod when they logged in, and
 * lasts a day. Writes must not trust that: a mod who lost the role should be
 * refused on their next write. So every form action and +server.ts handler
 * under (admin) that changes something calls requireMod(event) first.
 */
import { DEFAULT_GUILD_ID } from '$app/env/private';
import { error, type RequestEvent } from '@sveltejs/kit';
import { clearSession } from './session';
import { hasModPermission } from './permissions';
import { DiscordUnavailable, getDiscordGuild, getDiscordMember } from './discord';

const RECHECK_TTL_MS = 60 * 1000;
const recheckCache = new Map<string, { isMod: boolean; expiry: number }>();

/** Is this Discord user a mod in the guild right now, according to the bot? */
export async function isGuildModerator(guildId: string, userId: string): Promise<boolean> {
	const key = `${guildId}:${userId}`;
	const hit = recheckCache.get(key);
	if (hit && hit.expiry > Date.now()) return hit.isMod;

	const [guild, member] = await Promise.all([
		getDiscordGuild(guildId),
		getDiscordMember(guildId, userId)
	]);

	let isMod = false;
	if (guild.owner_id === userId) {
		isMod = true;
	} else if (member) {
		// @everyone's role id is the guild id; members don't list it.
		const held = new Set([guildId, ...member.roles]);
		let perms = 0n;
		for (const role of guild.roles) {
			if (held.has(role.id)) perms |= BigInt(role.permissions);
		}
		isMod = hasModPermission(perms);
	}

	recheckCache.set(key, { isMod, expiry: Date.now() + RECHECK_TTL_MS });
	return isMod;
}

export interface Moderator {
	id: string;
	username: string;
	guildId: string;
}

/**
 * Returns the logged-in moderator, or throws: 401 if logged out, 403 (and
 * clears the session) if they are no longer a mod, 503 if Discord can't be
 * asked. Fails closed: no answer from Discord means no write.
 */
export async function requireMod(event: Pick<RequestEvent, 'locals' | 'cookies'>): Promise<Moderator> {
	const user = event.locals.user;
	if (!user) throw error(401, 'Log in again to make changes.');
	if (!user.isMod) throw error(403, 'You need the Moderate Members permission in the clan Discord.');

	const guildId = DEFAULT_GUILD_ID;
	if (!guildId) throw error(500, 'DEFAULT_GUILD_ID is not configured');

	let isMod: boolean;
	try {
		isMod = await isGuildModerator(guildId, user.id);
	} catch (e) {
		if (e instanceof DiscordUnavailable) {
			console.error('[requireMod]', e.message);
			throw error(503, 'Could not check your Discord permissions. Try again in a moment.');
		}
		throw e;
	}

	if (!isMod) {
		clearSession(event.cookies);
		event.locals.user = undefined;
		throw error(403, 'You no longer have the Moderate Members permission in the clan Discord.');
	}
	return { id: user.id, username: user.username, guildId };
}
