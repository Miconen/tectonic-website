import { DEFAULT_GUILD_ID } from '$app/env/private';
import { error, fail, redirect } from '@sveltejs/kit';
import {
	createGuildRank,
	deleteGuildRank,
	getGuildRanks,
	getLeaderboard,
	updateGuildRank,
	type UpdateGuildRankBody
} from '#lib/api/client.ts';
import { DiscordUnavailable, getAssignableRoles } from '#lib/server/discord.ts';
import { requireMod } from '#lib/server/mod.ts';
import { FieldError, failFrom, intField, textField } from '#lib/server/forms.ts';
import type { Actions, PageServerLoad } from './$types';

// Limits match the bot's /ranks options and the database columns
// (min_points int4, display_order int2).
const NAME_MAX = 32;
const MIN_POINTS_MAX = 2_147_483_647;
const DISPLAY_ORDER_MAX = 32_767;
const ICON_MAX = 200;

function guildId(): string {
	const id = DEFAULT_GUILD_ID;
	if (!id) throw error(500, 'DEFAULT_GUILD_ID is not configured');
	return id;
}

export const load: PageServerLoad = async ({ fetch }) => {
	const id = guildId();
	const [ranks, roles, members] = await Promise.all([
		getGuildRanks(fetch, id),
		getAssignableRoles(id).catch((e) => {
			if (e instanceof DiscordUnavailable) {
				console.error('[admin/ranks]', e.message);
				return null;
			}
			throw e;
		}),
		// Only the points: the ladder counts members per rank and previews
		// who a new threshold would move. Null if it can't load.
		getLeaderboard(fetch, id).catch((e) => {
			console.error('[admin/ranks] leaderboard', e);
			return null;
		})
	]);
	ranks.sort((a, b) => a.display_order - b.display_order || a.min_points - b.min_points);
	return {
		ranks,
		roles: roles?.map((r) => ({ id: r.id, name: r.name, color: r.color })) ?? null,
		points: members?.map((m) => m.points) ?? null
	};
};

/** Fields shared by create and update. */
function readFields(data: FormData) {
	const icon = textField(data, 'icon');
	if (icon.length > ICON_MAX) throw new FieldError(`Icon must be at most ${ICON_MAX} characters.`);
	const role = textField(data, 'role');
	if (role && !(/^\d{17,20}$/).test(role)) throw new FieldError('Pick a role from the list.');
	return {
		min_points: intField(data, 'min_points', 'Minimum points', 0, MIN_POINTS_MAX),
		display_order: intField(data, 'display_order', 'Display order', 0, DISPLAY_ORDER_MAX),
		icon,
		role
	};
}

const done = (what: string, name: string) =>
	redirect(303, `/admin/ranks?done=${what}&rank=${encodeURIComponent(name)}`);

export const actions: Actions = {
	create: async (event) => {
		const mod = await requireMod(event);
		const data = await event.request.formData();
		const values = Object.fromEntries(
			['name', 'min_points', 'display_order', 'icon', 'role'].map((k) => [k, textField(data, k)])
		);
		const name = values.name;
		try {
			if (!name) throw new FieldError('Name is required.');
			if (name.length > NAME_MAX) throw new FieldError(`Name must be at most ${NAME_MAX} characters.`);
			const f = readFields(data);
			await createGuildRank(event.fetch, mod, mod.guildId, {
				name,
				min_points: f.min_points,
				display_order: f.display_order,
				...f.icon ? { icon: f.icon } : {},
				...f.role ? { role_id: f.role } : {}
			});
		} catch (e) {
			return failFrom(e, { action: 'create', values });
		}
		throw done('created', name);
	},

	update: async (event) => {
		const mod = await requireMod(event);
		const data = await event.request.formData();
		const name = textField(data, 'name');
		try {
			const f = readFields(data);
			const current = (await getGuildRanks(event.fetch, mod.guildId)).find((r) => r.name === name);
			if (!current) throw new FieldError(`Rank "${name}" no longer exists.`);

			// The API keeps a field when it's left out and can't set one back to
			// empty, so send only what changed and refuse clearing.
			const body: UpdateGuildRankBody = {};
			if (f.min_points !== current.min_points) body.min_points = f.min_points;
			if (f.display_order !== current.display_order) body.display_order = f.display_order;
			if (f.icon !== (current.icon ?? '')) {
				if (!f.icon) throw new FieldError("The icon can't be removed from a rank yet, only changed.");
				body.icon = f.icon;
			}
			if (f.role !== (current.role_id ?? '')) {
				if (!f.role) throw new FieldError("The role can't be removed from a rank yet, only changed.");
				body.role_id = f.role;
			}
			if (Object.keys(body).length === 0) throw new FieldError('Nothing to update.');

			await updateGuildRank(event.fetch, mod, mod.guildId, name, body);
		} catch (e) {
			return failFrom(e, { action: 'update', name });
		}
		throw done('updated', name);
	},

	delete: async (event) => {
		const mod = await requireMod(event);
		const data = await event.request.formData();
		const name = textField(data, 'name');
		if (!name) return fail(400, { action: 'delete', name, message: 'No rank given.' });
		try {
			await deleteGuildRank(event.fetch, mod, mod.guildId, name);
		} catch (e) {
			return failFrom(e, { action: 'delete', name });
		}
		throw done('deleted', name);
	}
};
