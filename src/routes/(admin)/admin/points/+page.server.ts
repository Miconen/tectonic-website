import { DEFAULT_GUILD_ID } from '$app/env/private';
import { error, isHttpError, redirect } from '@sveltejs/kit';
import {
	getGuildRanks,
	getGuildSettings,
	getLeaderboard,
	getWomCompetitions,
	getUsersById,
	giveCustomPoints,
	givePayout,
	type GuildSettings
} from '#lib/api/client.ts';
import { announcePoints, type Given } from '#lib/server/points-notice.ts';
import {
	DiscordUnavailable,
	getAssignableRoles,
	getDiscordNamesMap,
	getRoleMembers,
	getTextChannels
} from '#lib/server/discord.ts';
import { requireMod } from '#lib/server/mod.ts';
import { FieldError, failFrom, intField, textField } from '#lib/server/forms.ts';
import { readRule } from './rule.ts';
import type { Actions, PageServerLoad } from './$types';

const PAGE = 3;
const REASON_MAX = 500;
const POINTS_MAX = 100_000;

function guildId(): string {
	const id = DEFAULT_GUILD_ID;
	if (!id) throw error(500, 'DEFAULT_GUILD_ID is not configured');
	return id;
}

function discordOrNull<T>(what: string) {
	return (e: unknown): T | null => {
		if (e instanceof DiscordUnavailable) {
			console.error(`[admin/points] ${what}:`, e.message);
			return null;
		}
		throw e;
	};
}

export const load: PageServerLoad = async ({ fetch, url }) => {
	const id = guildId();
	const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);

	const [settings, users, names, roles, roleMembers, channels, ranks] = await Promise.all([
		getGuildSettings(fetch, id),
		getLeaderboard(fetch, id),
		getDiscordNamesMap(id),
		getAssignableRoles(id).catch(discordOrNull<Awaited<ReturnType<typeof getAssignableRoles>>>('roles')),
		getRoleMembers(id).catch(discordOrNull<Map<string, string[]>>('members')),
		getTextChannels(id).catch(discordOrNull<Awaited<ReturnType<typeof getTextChannels>>>('channels')),
		getGuildRanks(fetch, id)
	]);
	const pointsChannel = settings.points_channel_id
		? {
				id: settings.points_channel_id,
				name: channels?.find((c) => c.id === settings.points_channel_id)?.name ?? null
			}
		: null;

	let competitions = null;
	let competitionsError: string | null = null;
	if (settings.wom_group_id) {
		try {
			competitions = await getWomCompetitions(fetch, id, PAGE, offset);
		} catch (e) {
			if (!isHttpError(e)) throw e;
			competitionsError = e.body.message;
		}
	}

	const members = users
		.map((u) => {
			const rsn = u.rsns?.[0]?.rsn ?? null;
			const name = names.get(u.user_id) ?? null;
			return { id: u.user_id, label: name ?? rsn ?? u.user_id, rsn, points: u.points };
		})
		.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));

	// Only clan members can get points, so keep role holders who are members.
	const memberIds = new Set(members.map((m) => m.id));
	const byRole: Record<string, string[]> = {};
	for (const [role, ids] of roleMembers ?? []) byRole[role] = ids.filter((i) => memberIds.has(i));

	return {
		groupSet: !!settings.wom_group_id,
		competitions: competitions?.competitions ?? [],
		total: competitions?.total ?? 0,
		offset,
		pageSize: PAGE,
		competitionsError,
		roles: roles?.map((r) => ({ id: r.id, name: r.name, color: r.color })) ?? null,
		roleMembers: roleMembers ? byRole : null,
		members,
		pointsChannel,
		// For the Discord preview.
		ranks: ranks.map((r) => ({ name: r.name, min_points: r.min_points, icon: r.icon ?? null }))
	};
};

function reasonField(data: FormData, required: boolean): string {
	const reason = textField(data, 'reason');
	if (required && !reason) throw new FieldError('Give a reason; it shows in points history.');
	if (reason.length > REASON_MAX) throw new FieldError(`Reason must be at most ${REASON_MAX} characters.`);
	return reason;
}

const given = (points: number, members: number, notice: 'posted' | 'failed' | null) =>
	redirect(303, `/admin/points?given=${points}&members=${members}${notice ? `&notice=${notice}` : ''}`);

/**
 * Tells the points channel, when the moderator ticked "Post in Discord". The
 * points are already given, so a failure here only shows on the page.
 */
async function notify(
	data: FormData,
	settings: Pick<GuildSettings, 'points_channel_id'> | null,
	post: (channelId: string) => Promise<void>
): Promise<'posted' | 'failed' | null> {
	if (data.get('notify') !== 'on' || !settings?.points_channel_id) return null;
	try {
		await post(settings.points_channel_id);
		return 'posted';
	} catch (e) {
		console.error('[admin/points] points notice:', e);
		return 'failed';
	}
}

export const actions: Actions = {
	payout: async (event) => {
		const mod = await requireMod(event);
		const data = await event.request.formData();
		let result;
		try {
			const competitionId = intField(data, 'competition_id', 'Competition', 1, 2_147_483_647);
			const rule = readRule(textField(data, 'rule'));
			rule.reason = reasonField(data, false) || undefined;
			result = await givePayout(event.fetch, mod, mod.guildId, competitionId, rule);
		} catch (e) {
			return failFrom(e, { action: 'payout' });
		}
		const settings = await getGuildSettings(event.fetch, mod.guildId).catch(() => null);
		const notice = await notify(data, settings, async (channelId) => {
			const rows = (result.rows ?? []).filter((r) => r.status === 'awarded' && r.user_id && r.total !== 0);
			const now = await getUsersById(event.fetch, mod.guildId, rows.map((r) => r.user_id!));
			const totals = new Map(now.map((u) => [u.user_id, u.points]));
			const list: Given[] = rows.map((r) => ({
				user_id: r.user_id!,
				given: r.total,
				total: totals.get(r.user_id!) ?? r.total,
				fallback: r.rsn
			}));
			const title = textField(data, 'reason') || result.competition.title;
			await announcePoints(event.fetch, mod.guildId, channelId, title, mod.username, list);
		});
		throw given(result.totals.points, result.totals.members, notice);
	},

	custom: async (event) => {
		const mod = await requireMod(event);
		const data = await event.request.formData();
		let result;
		try {
			const points = intField(data, 'points', 'Points', -POINTS_MAX, POINTS_MAX);
			if (points === 0) throw new FieldError('Points must not be 0.');
			const userIds = data.getAll('user_id').map(String).filter((i) => /^\d{17,20}$/.test(i));
			if (userIds.length === 0) throw new FieldError('Nobody to give points to.');
			const reason = reasonField(data, true);
			result = await giveCustomPoints(event.fetch, mod, mod.guildId, { user_ids: userIds, points, reason });
		} catch (e) {
			return failFrom(e, { action: 'custom' });
		}
		const awards = result.awards ?? [];
		const settings = await getGuildSettings(event.fetch, mod.guildId).catch(() => null);
		const notice = await notify(data, settings, (channelId) =>
			announcePoints(
				event.fetch,
				mod.guildId,
				channelId,
				textField(data, 'reason'),
				mod.username,
				awards.map((a) => ({ user_id: a.user_id, given: a.given_points, total: a.points }))
			)
		);
		throw given(awards.reduce((n, a) => n + a.given_points, 0), awards.length, notice);
	}
};
