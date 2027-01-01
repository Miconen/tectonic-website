import type { PageServerLoad } from './$types';
import { getLeaderboard, resolveGuild } from '#lib/api/client.ts';
import { getAssignableRoles, getDiscordNamesMap } from '#lib/server/discord.ts';
import { roleColor } from '#lib/format/role.ts';

export const load: PageServerLoad = async ({ params, fetch, setHeaders, parent }) => {
	const guildId = resolveGuild(params);

	const [leaderboard, discordNames, { ranks }, roles] = await Promise.all([
		getLeaderboard(fetch, guildId),
		getDiscordNamesMap(guildId),
		parent(),
		// Rank colours come from their Discord roles; the page works without them.
		getAssignableRoles(guildId).catch(() => [])
	]);

	const colorByRole = new Map(roles.map((r) => [r.id, roleColor(r.color)]));
	const rankColors: Record<string, string> = {};
	for (const r of ranks) {
		const c = r.role_id ? colorByRole.get(r.role_id) : undefined;
		if (c) rankColors[r.name] = c;
	}

	setHeaders({ 'cache-control': 'public, max-age=30' });
	return {
		leaderboard: leaderboard.map((u) => ({ ...u, discordName: discordNames.get(u.user_id) || null })),
		rankColors
	};
};
