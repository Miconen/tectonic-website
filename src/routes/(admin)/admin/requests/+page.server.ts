import { DEFAULT_GUILD_ID } from '$app/env/private';
import { error, redirect } from '@sveltejs/kit';
import {
	approveRequest,
	denyRequest,
	getGuild,
	getGuildRanks,
	getPointSources,
	getRequests,
	previewRecord,
	type MemberRequest
} from '#lib/api/client.ts';
import { getDiscordNamesMap, refreshAttachmentUrls } from '#lib/server/discord.ts';
import { requireMod } from '#lib/server/mod.ts';
import { failFrom, textField } from '#lib/server/forms.ts';
import { formatBossName } from '#lib/format/boss.ts';
import { formatTicks, isTimeValue } from '#lib/format/time.ts';
import type { Actions, PageServerLoad } from './$types';

function guildId(): string {
	const id = DEFAULT_GUILD_ID;
	if (!id) throw error(500, 'DEFAULT_GUILD_ID is not configured');
	return id;
}

/** How many resolved requests show under the queue. */
const RECENT = 15;

export const load: PageServerLoad = async ({ fetch }) => {
	const id = guildId();
	const [pending, all, guild, sources, ranks, names] = await Promise.all([
		getRequests(fetch, id, 'pending'),
		getRequests(fetch, id, 'all', RECENT + 50),
		getGuild(fetch, id),
		getPointSources(fetch, id),
		getGuildRanks(fetch, id),
		getDiscordNamesMap(id)
	]);
	const recent = all.filter((r) => r.status !== 'pending').slice(0, RECENT);

	const bosses = new Map((guild.bosses ?? []).map((b) => [b.name, b]));
	const sourceName = new Map(sources.map((s) => [s.source, s.name]));
	const shots = await refreshAttachmentUrls(
		[...pending, ...recent].map((r) => r.screenshot_url).filter((u): u is string => !!u)
	);

	// Where each pending PB would rank now: clan PB points only come with #1.
	const previews = new Map(
		await Promise.all(
			pending
				.filter((r) => r.kind === 'pb' && r.boss_name && r.value)
				.map(async (r) => {
					try {
						const p = await previewRecord(fetch, id, r.boss_name!, r.value!, r.user_ids ?? []);
						return [r.request_id, { position: p.position ?? null, onBoard: p.on_board }] as const;
					} catch {
						return [r.request_id, null] as const;
					}
				})
		)
	);

	const view = (r: MemberRequest) => {
		const given = new Map((r.outcome?.points_given ?? []).map((g) => [g.user_id, g]));
		const boss = r.boss_name ? bosses.get(r.boss_name) : undefined;
		const value =
			r.value == null ? null : boss && isTimeValue(boss.value_type) ? formatTicks(r.value) : String(r.value);
		const what =
			r.kind === 'pb'
				? boss
					? formatBossName(boss.display_name, boss.category)
					: (r.boss_name ?? '')
				: r.kind === 'split'
					? (sourceName.get(r.point_source ?? '') ?? r.point_source ?? '')
					: r.kind === 'ca'
						? (r.ca_name ?? '')
						: (r.achievement_name ?? '');
		return {
			id: r.request_id,
			kind: r.kind,
			status: r.status,
			what,
			value,
			points: r.points,
			createdAt: r.created_at,
			resolvedAt: r.resolved_at ?? null,
			resolvedBy: r.resolved_by_name || null,
			denyReason: r.deny_reason ?? null,
			screenshot: r.screenshot_url ? (shots.get(r.screenshot_url) ?? r.screenshot_url) : null,
			message:
				r.channel_id && r.message_id
					? `https://discord.com/channels/${id}/${r.channel_id}/${r.message_id}`
					: null,
			preview: previews.get(r.request_id) ?? null,
			outcome: r.outcome
				? {
						position: r.outcome.record?.position ?? null,
						given: (r.outcome.points_given ?? []).map((g) => ({ id: g.user_id, given: g.given_points }))
					}
				: null,
			members: (r.members ?? []).map((m) => ({
				id: m.user_id,
				name: names.get(m.user_id) ?? null,
				points: m.points ?? null,
				awarded: m.awarded,
				submitter: m.user_id === r.submitter_id,
				/** Resolved: what approving gave them, and their total right after. */
				given: given.has(m.user_id)
					? { points: given.get(m.user_id)!.given_points, total: given.get(m.user_id)!.points }
					: null
			}))
		};
	};

	return {
		pending: pending.map(view),
		recent: recent.map(view),
		positionCount: guild.position_count,
		ranks: ranks.map((r) => ({ name: r.name, min_points: r.min_points, icon: r.icon ?? null }))
	};
};

function readId(data: FormData): number {
	const id = Number(data.get('request_id'));
	if (!Number.isInteger(id) || id <= 0) throw error(400, 'Missing request.');
	return id;
}

export const actions: Actions = {
	approve: async (event) => {
		const mod = await requireMod(event);
		const id = readId(await event.request.formData());
		try {
			await approveRequest(event.fetch, mod, mod.guildId, id);
		} catch (e) {
			return failFrom(e, { id });
		}
		throw redirect(303, `/admin/requests?approved=${id}`);
	},

	/** The page asks twice first. */
	deny: async (event) => {
		const mod = await requireMod(event);
		const data = await event.request.formData();
		const id = readId(data);
		const reason = textField(data, 'reason').slice(0, 500);
		try {
			await denyRequest(event.fetch, mod, mod.guildId, id, reason);
		} catch (e) {
			return failFrom(e, { id });
		}
		throw redirect(303, `/admin/requests?denied=${id}`);
	}
};
