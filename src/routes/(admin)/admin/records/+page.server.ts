import { DEFAULT_GUILD_ID } from '$app/env/private';
import { error, redirect } from '@sveltejs/kit';
import { createRecord, getCategories, getGuild, getLeaderboard, removeRecord, updateRecord } from '#lib/api/client.ts';
import { getDiscordNamesMap } from '#lib/server/discord.ts';
import { requireMod } from '#lib/server/mod.ts';
import { FieldError, failFrom, textField } from '#lib/server/forms.ts';
import { readRecord } from './record.ts';
import type { Actions, PageServerLoad } from './$types';

function guildId(): string {
	const id = DEFAULT_GUILD_ID;
	if (!id) throw error(500, 'DEFAULT_GUILD_ID is not configured');
	return id;
}

export const load: PageServerLoad = async ({ fetch }) => {
	const id = guildId();
	const [guild, categories, users, names] = await Promise.all([
		getGuild(fetch, id),
		getCategories(fetch),
		getLeaderboard(fetch, id),
		getDiscordNamesMap(id)
	]);

	const order = new Map(categories.map((c) => [c.name, c.order]));
	const recordCount = new Map<string, number>();
	for (const r of guild.records ?? []) recordCount.set(r.boss_name, (recordCount.get(r.boss_name) ?? 0) + 1);
	const bosses = (guild.bosses ?? [])
		.map((b) => ({
			name: b.name,
			display_name: b.display_name,
			category: b.category,
			solo: b.solo,
			value_type: b.value_type,
			team_size: b.team_size ?? null,
			records: recordCount.get(b.name) ?? 0
		}))
		.sort(
			(a, b) =>
				(order.get(a.category) ?? 999) - (order.get(b.category) ?? 999) ||
				a.display_name.localeCompare(b.display_name)
		);

	const members = users
		.map((u) => {
			const rsn = u.rsns?.[0]?.rsn ?? null;
			const name = names.get(u.user_id) ?? null;
			return { id: u.user_id, name, rsn, label: name ?? rsn ?? u.user_id };
		})
		.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));

	return { bosses, members, positionCount: guild.position_count };
};

export const actions: Actions = {
	create: async (event) => {
		const mod = await requireMod(event);
		const data = await event.request.formData();
		const keep = {
			boss: textField(data, 'boss'),
			value: textField(data, 'value'),
			userIds: data.getAll('user_id').map(String),
			date: textField(data, 'date'),
			awardPoints: data.get('award_points') === 'on'
		};
		let res;
		try {
			const [guild, users] = await Promise.all([
				getGuild(event.fetch, mod.guildId),
				getLeaderboard(event.fetch, mod.guildId)
			]);
			const rec = readRecord(
				{ boss: keep.boss, value: keep.value, userIds: keep.userIds },
				guild.bosses ?? [],
				new Set(users.map((u) => u.user_id))
			);
			const date = readDate(keep.date);
			res = await createRecord(event.fetch, mod, mod.guildId, {
				boss_name: rec.boss.name,
				value: rec.value,
				user_ids: rec.userIds,
				...(date ? { date } : {}),
				...(keep.awardPoints ? { award_points: true } : {})
			});
		} catch (e) {
			return failFrom(e);
		}

		const given = res.points_given ?? [];
		const q = new URLSearchParams({
			saved: res.boss_name,
			value: String(res.value),
			position: res.position == null ? '' : String(res.position),
			points: given.length ? String(given[0].given_points) : ''
		});
		throw redirect(303, `/admin/records?${q}`);
	},

	/** Replaces a record's boss, value, members and date. Points stay as they are. */
	update: async (event) => {
		const mod = await requireMod(event);
		const data = await event.request.formData();
		const recordId = readRecordId(data);
		let res;
		try {
			const [guild, users] = await Promise.all([
				getGuild(event.fetch, mod.guildId),
				getLeaderboard(event.fetch, mod.guildId)
			]);
			const rec = readRecord(
				{ boss: textField(data, 'boss'), value: textField(data, 'value'), userIds: data.getAll('user_id').map(String) },
				guild.bosses ?? [],
				new Set(users.map((u) => u.user_id))
			);
			const date = readDate(textField(data, 'date'));
			res = await updateRecord(event.fetch, mod, mod.guildId, recordId, {
				boss_name: rec.boss.name,
				value: rec.value,
				user_ids: rec.userIds,
				...(date ? { date } : {})
			});
		} catch (e) {
			return failFrom(e);
		}
		const q = new URLSearchParams({
			updated: res.boss_name,
			value: String(res.value),
			position: res.position == null ? '' : String(res.position)
		});
		throw redirect(303, `/admin/records?${q}`);
	},

	/** Removes a record. The page asks twice first; history keeps the record. */
	remove: async (event) => {
		const mod = await requireMod(event);
		const data = await event.request.formData();
		const recordId = readRecordId(data, 'remove_id');
		try {
			await removeRecord(event.fetch, mod, mod.guildId, recordId);
		} catch (e) {
			return failFrom(e);
		}
		const q = new URLSearchParams({ removed: textField(data, 'boss'), value: textField(data, 'removed_value') });
		throw redirect(303, `/admin/records?${q}`);
	}
};

function readRecordId(data: FormData, name = 'record_id'): number {
	const id = Number(data.get(name));
	if (!Number.isInteger(id) || id <= 0) throw error(400, 'Missing record.');
	return id;
}

/**
 * The browser sends the date as an ISO string in UTC (see the page's submit
 * handler). Without JavaScript the datetime-local value arrives with no time
 * zone and is taken as UTC.
 */
function readDate(raw: string): string | undefined {
	if (!raw) return undefined;
	const d = new Date(/(Z|[+-]\d\d:\d\d)$/.test(raw) ? raw : `${raw}Z`);
	if (Number.isNaN(d.getTime())) throw new FieldError('Pick a valid date.');
	if (d.getTime() > Date.now() + 5 * 60 * 1000)
		throw new FieldError("The date can't be in the future.");
	return d.toISOString();
}
