import type { PageServerLoad } from './$types';
import { getLeaderboard, resolveGuild } from '#lib/api/client.ts';
import { getAssignableRoles, getDiscordNamesMap } from '#lib/server/discord.ts';
import { roleColor } from '#lib/format/role.ts';
import { formatPoints } from '#lib/format/points.ts';
import { clip, type PageMeta } from '#lib/meta.ts';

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
	const meta: PageMeta = {
		title: 'Leaderboard',
		description: clip(
			leaderboard
				.slice(0, 5)
				.map((u, i) => `#${i + 1} ${u.rsns?.[0]?.rsn ?? u.user_id}: ${formatPoints(u.points)} points`)
				.join('\n')
		)
	};
	return {
		meta,
		leaderboard: leaderboard.map((u) => ({ ...u, discordName: discordNames.get(u.user_id) || null })),
		rankColors
	};
};
