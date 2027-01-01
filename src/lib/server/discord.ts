import { DISCORD_BOT_TOKEN } from '$app/env/private';

// A single cached map of the entire guild roster.
// userId -> { name, global_name, username }
let guildRosterCache: Map<string, string> | null = null;
let rosterCacheExpiry = 0;
// We'll also keep a small cache for fallback individual fetches if needed
const fallbackCache = new Map<string, { name: string; expiry: number }>();

async function fetchFullRoster(guildId: string, token: string): Promise<Map<string, string>> {
	const roster = new Map<string, string>();
	let after = '0';
	
	console.log(`[Discord API] Attempting bulk fetch for guild ${guildId}...`);
	
	try {
		while (true) {
			const res = await fetch(`https://discord.com/api/v10/guilds/${guildId}/members?limit=1000&after=${after}`, {
				headers: {
					Authorization: `Bot ${token}`
				}
			});

			if (!res.ok) {
				const errText = await res.text();
				console.error(`[Discord API] Bulk fetch failed with ${res.status}: ${errText}`);
				// Force cache to expire immediately so we can retry on next load while debugging
				rosterCacheExpiry = 0; 
				break;
			}

			const members = await res.json();
			if (members.length === 0) {
				console.log(`[Discord API] Bulk fetch completed. Found 0 members.`);
				break;
			}

			for (const member of members) {
				const name = member.nick || member.user?.global_name || member.user?.username;
				if (name) {
					roster.set(member.user.id, name);
				}
			}
			
			if (members.length < 1000) {
				console.log(`[Discord API] Bulk fetch completed. Cached ${roster.size} names.`);
				break;
			}
			after = members[members.length - 1].user.id;
		}
	} catch (e) {
		console.error(`[Discord API] Error during bulk roster fetch:`, e);
		rosterCacheExpiry = 0;
	}
	
	return roster;
}

export async function getDiscordName(guildId: string, userId: string): Promise<string | null> {
	const token = DISCORD_BOT_TOKEN;
	if (!token) return null;

	const now = Date.now();

	// If roster cache is missing or expired, fetch in background and serve stale if available
	if (!guildRosterCache || now > rosterCacheExpiry) {
		rosterCacheExpiry = now + 15 * 60 * 1000; // 15 minutes
		// Non-blocking fetch
		fetchFullRoster(guildId, token).then((r) => {
			if (r.size > 0) guildRosterCache = r;
		});
	}

	// Try roster cache first
	if (guildRosterCache && guildRosterCache.has(userId)) {
		return guildRosterCache.get(userId) || null;
	}

	// Try fallback individual cache
	const cached = fallbackCache.get(userId);
	if (cached && cached.expiry > now) {
		return cached.name;
	}

	// Fallback individual fetch if not in bulk cache (maybe they left the server)
	try {
		const userRes = await fetch(`https://discord.com/api/v10/users/${userId}`, {
			headers: {
				Authorization: `Bot ${token}`
			}
		});
		
		if (userRes.ok) {
			const user = await userRes.json();
			const name = user.global_name || user.username;
			fallbackCache.set(userId, { name, expiry: now + 3600000 }); // 1 hour
			return name;
		}

		return null;
	} catch (e) {
		return null;
	}
}

/**
 * Returns the entire bulk-fetched roster map to be used by server endpoints.
 * Very fast since it almost always serves from memory.
 */
export async function getDiscordNamesMap(guildId: string): Promise<Map<string, string>> {
	const token = DISCORD_BOT_TOKEN;
	if (!token) return new Map();

	const now = Date.now();
	
	if (!guildRosterCache || now > rosterCacheExpiry) {
		// If we don't have it at all, await it. If we have it but it's expired, await it to ensure fresh data.
		rosterCacheExpiry = now + 15 * 60 * 1000;
		const r = await fetchFullRoster(guildId, token);
		if (r.size > 0) guildRosterCache = r;
	}
	
	return guildRosterCache || new Map();
}

// ---------- guild structure (roles, channels, members) ----------

const DISCORD_API = 'https://discord.com/api/v10';

export interface DiscordRole {
	id: string;
	name: string;
	position: number;
	permissions: string;
	managed: boolean;
	color: number;
}

export interface DiscordChannel {
	id: string;
	name: string;
	type: number;
	position: number;
	parent_id: string | null;
}

export interface DiscordGuild { id: string; name: string; owner_id: string; roles: DiscordRole[] }
export interface DiscordMember { roles: string[] }

/** Thrown when Discord can't be reached or refuses the bot. */
export class DiscordUnavailable extends Error {}

/**
 * GET a Discord REST path with the bot token. Returns null on 404 (unknown
 * member, guild...), throws DiscordUnavailable on anything else not OK.
 */
async function botGet<T>(path: string): Promise<T | null> {
	const token = DISCORD_BOT_TOKEN;
	if (!token) throw new DiscordUnavailable('DISCORD_BOT_TOKEN is not configured');
	let res: Response;
	try {
		res = await fetch(`${DISCORD_API}${path}`, { headers: { Authorization: `Bot ${token}` } });
	} catch (e) {
		throw new DiscordUnavailable(`GET ${path} failed: ${e}`);
	}
	if (res.status === 404) return null;
	if (!res.ok) {
		throw new DiscordUnavailable(`GET ${path} returned ${res.status}: ${await res.text()}`);
	}
	return await res.json() as T;
}

/** Short cache so a page load plus its form actions don't hit Discord repeatedly. */
const STRUCTURE_TTL_MS = 60 * 1000;
const structureCache = new Map<string, { value: unknown; expiry: number }>();

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
	const hit = structureCache.get(key);
	if (hit && hit.expiry > Date.now()) return hit.value as T;
	const value = await load();
	structureCache.set(key, { value, expiry: Date.now() + STRUCTURE_TTL_MS });
	return value;
}

/** Guild owner and roles (with permissions), cached briefly. */
export function getDiscordGuild(guildId: string): Promise<DiscordGuild> {
	return cached(`guild:${guildId}`, async () => {
		const g = await botGet<DiscordGuild>(`/guilds/${guildId}`);
		if (!g) throw new DiscordUnavailable(`Bot is not in guild ${guildId}`);
		return g;
	});
}

/**
 * Roles a rank can be given: everything but @everyone and roles managed by an
 * integration (bot roles, boosters), highest first like Discord shows them.
 */
export async function getAssignableRoles(guildId: string): Promise<DiscordRole[]> {
	const { roles } = await getDiscordGuild(guildId);
	return roles
		.filter((r) => r.id !== guildId && !r.managed)
		.sort((a, b) => b.position - a.position);
}

/**
 * Text channels (type 0, the same the bot's channel pickers allow), in the
 * order Discord shows them, with the name of their category.
 */
export async function getTextChannels(
	guildId: string
): Promise<(DiscordChannel & { category: string | null })[]> {
	const channels = await cached(`channels:${guildId}`, async () => {
		return await botGet<DiscordChannel[]>(`/guilds/${guildId}/channels`) ?? [];
	});
	const categories = new Map(channels.filter((c) => c.type === 4).map((c) => [c.id, c]));
	const catPos = (c: DiscordChannel) => c.parent_id ? categories.get(c.parent_id)?.position ?? -1 : -1;

	return channels.filter((c) => c.type === 0).sort((a, b) => catPos(a) - catPos(b) || a.position - b.position).map((c) => ({
		...c,
		category: c.parent_id ? categories.get(c.parent_id)?.name ?? null : null
	}));
}

/** A member's role ids, or null if they are not in the guild. Not cached. */
export async function getDiscordMember(
	guildId: string,
	userId: string
): Promise<DiscordMember | null> {
	return botGet<DiscordMember>(`/guilds/${guildId}/members/${userId}`);
}

interface RawMember {
	user: { id: string; username: string; global_name?: string | null; bot?: boolean };
	nick?: string | null;
	roles: string[];
}

/** Every human member with their role ids, cached briefly. Needs the Server Members intent. */
async function getGuildMembers(guildId: string): Promise<RawMember[]> {
	return cached(`members:${guildId}`, async () => {
		const all: RawMember[] = [];
		let after = '0';
		for (;;) {
			const page = (await botGet<RawMember[]>(`/guilds/${guildId}/members?limit=1000&after=${after}`)) ?? [];
			all.push(...page.filter((m) => !m.user.bot));
			if (page.length < 1000) return all;
			after = page[page.length - 1].user.id;
		}
	});
}

/** User ids of everyone holding each role, keyed by role id. */
export async function getRoleMembers(guildId: string): Promise<Map<string, string[]>> {
	const byRole = new Map<string, string[]>();
	for (const m of await getGuildMembers(guildId)) {
		for (const r of m.roles) {
			const list = byRole.get(r);
			if (list) list.push(m.user.id);
			else byRole.set(r, [m.user.id]);
		}
	}
	return byRole;
}

/**
 * Fresh signed URLs for Discord attachments. CDN links expire after about a
 * day; request screenshots stay on Discord for good, so refresh them before
 * showing them. Up to 50 URLs per call. An URL Discord doesn't refresh maps to
 * itself, and any failure leaves the originals.
 */
export async function refreshAttachmentUrls(urls: string[]): Promise<Map<string, string>> {
	const out = new Map(urls.map((u) => [u, u]));
	const token = DISCORD_BOT_TOKEN;
	if (!token || urls.length === 0) return out;
	for (let i = 0; i < urls.length; i += 50) {
		try {
			const res = await fetch(`${DISCORD_API}/attachments/refresh-urls`, {
				method: 'POST',
				headers: { Authorization: `Bot ${token}`, 'content-type': 'application/json' },
				body: JSON.stringify({ attachment_urls: urls.slice(i, i + 50) })
			});
			if (!res.ok) {
				console.error(`[Discord API] refresh-urls returned ${res.status}: ${await res.text()}`);
				continue;
			}
			const body = (await res.json()) as { refreshed_urls?: { original: string; refreshed: string }[] };
			for (const r of body.refreshed_urls ?? []) out.set(r.original, r.refreshed);
		} catch (e) {
			console.error('[Discord API] refresh-urls failed:', e);
		}
	}
	return out;
}

/**
 * Posts a message to a channel with the bot token. Mentions never ping: the
 * message names members the way the bot's own points replies do.
 */
export async function postMessage(channelId: string, content: string): Promise<void> {
	const token = DISCORD_BOT_TOKEN;
	if (!token) throw new DiscordUnavailable('DISCORD_BOT_TOKEN is not configured');
	const path = `/channels/${channelId}/messages`;
	let res: Response;
	try {
		res = await fetch(`${DISCORD_API}${path}`, {
			method: 'POST',
			headers: { Authorization: `Bot ${token}`, 'content-type': 'application/json' },
			body: JSON.stringify({ content, allowed_mentions: { parse: [] } })
		});
	} catch (e) {
		throw new DiscordUnavailable(`POST ${path} failed: ${e}`);
	}
	if (!res.ok) {
		throw new DiscordUnavailable(`POST ${path} returned ${res.status}: ${await res.text()}`);
	}
}
