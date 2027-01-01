import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getUsersByRsn, getUsersById, getGuild, getBosses, getGuildCombatAchievements, resolveGuild } from '#lib/api/client.ts';
import { getAssignableRoles, getDiscordNamesMap } from '#lib/server/discord.ts';
import { formatPoints, formatRankText, getRankIconUrl, getTierForPoints } from '#lib/format/points.ts';
import { roleColor } from '#lib/format/role.ts';
import { bossTitle, clip, formatValue, type PageMeta } from '#lib/meta.ts';

export const load: PageServerLoad = async ({ params, fetch, setHeaders, parent }) => {
	const guildId = resolveGuild(params);
	const rsn = decodeURIComponent(params.rsn);

	const [users, guild, bosses, guildCAs, discordNames, { ranks }, roles] = await Promise.all([
		getUsersByRsn(fetch, guildId, [rsn]),
		getGuild(fetch, guildId),
		getBosses(fetch),
		getGuildCombatAchievements(fetch, guildId),
		getDiscordNamesMap(guildId),
		parent(),
		// Only for the embed colour; the page works without it.
		getAssignableRoles(guildId).catch(() => [])
	]);

	const user = users[0];
	if (!user) {
		throw error(404, `No user with RSN "${rsn}" in this guild`);
	}

	const bossByName = new Map(bosses.map((b) => [b.name, b]));

	// Attempt to get Discord name from cache
	const discordName = discordNames.get(user.user_id) || null;

	// Determine PBs this user holds/contributed to by joining with guild times
	const userRuns = new Set(
		(guild.teammates ?? [])
			.filter((t) => t.user_id === user.user_id)
			.map((t) => t.record_id)
	);
	const heldPbs = (guild.records ?? []).filter((pb) => userRuns.has(pb.record_id));

	// Resolve teammates on each held PB to RSN chips
	const teammateIds = new Set<string>();
	for (const pb of heldPbs) {
		for (const t of guild.teammates ?? []) {
			if (t.record_id === pb.record_id && t.user_id !== user.user_id) {
				teammateIds.add(t.user_id);
			}
		}
	}
	const teammates = teammateIds.size
		? await getUsersById(fetch, guildId, [...teammateIds])
		: [];
	const userMap = new Map<string, { rsn: string; points: number }>();
	for (const u of teammates) {
		userMap.set(u.user_id, { rsn: u.rsns?.[0]?.rsn ?? u.user_id, points: u.points });
	}

	const pbs = heldPbs
		.slice()
		.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
		.map((pb) => {
			const b = bossByName.get(pb.boss_name);
			return {
				...pb,
				display_name: b?.display_name ?? pb.boss_name,
				category: b?.category ?? '',
				solo: b?.solo ?? true,
				value_type: b?.value_type ?? 'time',
				holders: (guild.teammates ?? [])
				.filter((t) => t.record_id === pb.record_id && t.user_id !== user.user_id)
					.map((t) => {
						const u = userMap.get(t.user_id);
						return {
							rsn: u ? u.rsn : t.user_id,
							display: discordNames.get(t.user_id) || undefined,
							points: u?.points
						};
					})
			};
		});

	setHeaders({ 'cache-control': 'public, max-age=60' });

	const primaryRsn =
		user.rsns?.find((r) => r.rsn.toLowerCase() === rsn.toLowerCase())?.rsn ?? user.rsns?.[0]?.rsn ?? rsn;
	const rank = getTierForPoints(user.points, ranks);
	const clanPbs = pbs.filter((pb) => pb.position === 1);
	const best = clanPbs.slice(0, 3).map((pb) => `${bossTitle(pb)} ${formatValue(pb.value, pb.value_type)}`);
	const lines = [
		[rank ? formatRankText(rank.name) : null, `${formatPoints(user.points)} points`]
			.filter(Boolean)
			.join(' · '),
		pbs.length
			? `${pbs.length} PB${pbs.length === 1 ? '' : 's'} on the boards, ${clanPbs.length} clan PB${clanPbs.length === 1 ? '' : 's'}`
			: null,
		best.length ? `Clan PBs: ${best.join(', ')}` : null
	];
	const rankRole = rank?.role_id ? roles.find((r) => r.id === rank.role_id) : undefined;
	const meta: PageMeta = {
		title: discordName && discordName !== primaryRsn ? `${primaryRsn} (${discordName})` : primaryRsn,
		description: clip(lines.filter(Boolean).join('\n')),
		color: roleColor(rankRole?.color),
		image: getRankIconUrl(rank?.icon) ?? undefined
	};

	return {
		meta,
		user,
		pbs,
		discordName,
		primaryRsn,
		guildCAs
	};
};
