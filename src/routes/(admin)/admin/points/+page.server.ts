import { DEFAULT_GUILD_ID } from '$app/env/private';
import { error, isHttpError, redirect } from '@sveltejs/kit';
import {
	getGuildSettings,
	getLeaderboard,
	getWomCompetitions,
	giveCustomPoints,
	givePayout
} from '#lib/api/client.ts';
import {
	DiscordUnavailable,
	getAssignableRoles,
	getDiscordNamesMap,
	getRoleMembers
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

	const [settings, users, names, roles, roleMembers] = await Promise.all([
		getGuildSettings(fetch, id),
		getLeaderboard(fetch, id),
		getDiscordNamesMap(id),
		getAssignableRoles(id).catch(discordOrNull<Awaited<ReturnType<typeof getAssignableRoles>>>('roles')),
		getRoleMembers(id).catch(discordOrNull<Map<string, string[]>>('members'))
	]);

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
			return { id: u.user_id, label: name ?? rsn ?? u.user_id, rsn };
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
		members
	};
};

function reasonField(data: FormData, required: boolean): string {
	const reason = textField(data, 'reason');
	if (required && !reason) throw new FieldError('Give a reason; it shows in points history.');
	if (reason.length > REASON_MAX) throw new FieldError(`Reason must be at most ${REASON_MAX} characters.`);
	return reason;
}

const given = (points: number, members: number) =>
	redirect(303, `/admin/points?given=${points}&members=${members}`);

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
		throw given(result.totals.points, result.totals.members);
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
		throw given(awards.reduce((n, a) => n + a.given_points, 0), awards.length);
	}
};
