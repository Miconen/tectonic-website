import type { PageServerLoad } from './$types';
import {
	getGuild,
	getLeaderboard,
	getUsersById,
	getBosses,
	resolveGuild
} from '#lib/api/client.ts';
import { getDiscordNamesMap } from '#lib/server/discord.ts';
import { formatPoints } from '#lib/format/points.ts';
import type { PageMeta } from '#lib/meta.ts';

export const load: PageServerLoad = async ({ params, fetch, setHeaders }) => {
	const guildId = resolveGuild(params);

	const [leaderboard, guild, bosses, discordNames] = await Promise.all([
		getLeaderboard(fetch, guildId),
		getGuild(fetch, guildId),
		getBosses(fetch),
		getDiscordNamesMap(guildId)
	]);

	const bossByName = new Map(bosses.map((b) => [b.name, b]));

	const enrichedLeaderboard = leaderboard.map((u) => ({
		...u,
		discordName: discordNames.get(u.user_id) || null
	}));

	const top5 = enrichedLeaderboard.slice(0, 5);

	// Build RSN lookup for any user that appears as a record holder or top-5
	const records = (guild.records ?? [])
		.slice()
		.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
		.slice(0, 5);

	const teammateIds = new Set<string>();
	for (const record of records) {
		for (const t of guild.teammates ?? []) {
			if (t.record_id === record.record_id) teammateIds.add(t.user_id);
		}
	}

	// Resolve user ids -> primary RSN for chip rendering
	const users = teammateIds.size > 0 ? await getUsersById(fetch, guildId, [...teammateIds]) : [];
	const userMap = new Map<string, { rsn: string; points: number }>();
	for (const u of users) {
		userMap.set(u.user_id, { rsn: u.rsns?.[0]?.rsn ?? u.user_id, points: u.points });
	}

	const latestPbs = records.map((record) => {
		const b = bossByName.get(record.boss_name);
		return {
			...record,
			display_name: b?.display_name ?? record.boss_name,
			category: b?.category ?? '',
			solo: b?.solo ?? true,
			value_type: b?.value_type ?? 'time',
			holders: (guild.teammates ?? [])
				.filter((t) => t.record_id === record.record_id)
				.map((t) => {
					const u = userMap.get(t.user_id);
					return {
						rsn: u ? u.rsn : t.user_id,
						display: discordNames.get(t.user_id),
						points: u?.points
					};
				})
		};
	});

	setHeaders({ 'cache-control': 'public, max-age=30' });

	const totalMembers = guild.user_count ?? leaderboard.length;
	const totalTimes = guild.record_count ?? 0;
	const meta: PageMeta = {
		description: `OSRS clan. ${formatPoints(totalMembers)} members, ${formatPoints(totalTimes)} PBs on the boards. Leaderboards, personal bests and events.`
	};

	return {
		meta,
		top5,
		latestPbs,
		totalMembers,
		totalTimes
	};
};
