import { DEFAULT_GUILD_ID } from '$app/env/private';
import { error, redirect } from '@sveltejs/kit';
import { getGuildSettings, updateGuild, type UpdateGuildBody } from '#lib/api/client.ts';
import { DiscordUnavailable, getTextChannels } from '#lib/server/discord.ts';
import { requireMod } from '#lib/server/mod.ts';
import { FieldError, failFrom, intField, textField } from '#lib/server/forms.ts';
import type { Actions, PageServerLoad } from './$types';

function guildId(): string {
	const id = DEFAULT_GUILD_ID;
	if (!id) throw error(500, 'DEFAULT_GUILD_ID is not configured');
	return id;
}

export const load: PageServerLoad = async ({ fetch }) => {
	const id = guildId();
	const [guild, channels] = await Promise.all([
		getGuildSettings(fetch, id),
		getTextChannels(id).catch((e) => {
			if (e instanceof DiscordUnavailable) {
				console.error('[admin/settings]', e.message);
				return null;
			}
			throw e;
		})
	]);
	return {
		settings: {
			position_count: guild.position_count,
			mod_channel_id: guild.mod_channel_id,
			log_channel_id: guild.log_channel_id,
			points_channel_id: guild.points_channel_id ?? null,
			wom_group_id: guild.wom_group_id ?? null
		},
		channels: channels?.map((c) => ({ id: c.id, name: c.name, category: c.category })) ?? null
	};
};

export const actions: Actions = {
	save: async (event) => {
		const mod = await requireMod(event);
		const data = await event.request.formData();
		try {
			// Same range as the bot's /positioncount.
			const positionCount = intField(data, 'position_count', 'Tracked positions', 1, 10);
			const modChannel = textField(data, 'mod_channel_id');
			const logChannel = textField(data, 'log_channel_id');
			const pointsChannel = textField(data, 'points_channel_id');
			const womRaw = textField(data, 'wom_group_id');
			const womGroup = womRaw ? intField(data, 'wom_group_id', 'WOM group ID', 1, 2_147_483_647) : 0;

			const current = await getGuildSettings(event.fetch, mod.guildId);
			const body: UpdateGuildBody = {};
			if (positionCount !== current.position_count) body.position_count = positionCount;
			// 0 clears the group.
			if (womGroup !== (current.wom_group_id ?? 0)) body.wom_group_id = womGroup;

			// The API can't unset a channel, so an empty choice means "leave it".
			// A changed channel must be one of the guild's text channels.
			if (modChannel && modChannel !== current.mod_channel_id) body.mod_channel_id = modChannel;
			if (logChannel && logChannel !== current.log_channel_id) body.log_channel_id = logChannel;
			if (pointsChannel && pointsChannel !== current.points_channel_id) {
				body.points_channel_id = pointsChannel;
			}
			if (body.mod_channel_id || body.log_channel_id || body.points_channel_id) {
				const channels = await getTextChannels(mod.guildId).catch((e) => {
					if (e instanceof DiscordUnavailable) {
						throw new FieldError("Couldn't load the Discord channels; try again in a moment.");
					}
					throw e;
				});
				const ids = new Set(channels.map((c) => c.id));
				if (body.mod_channel_id && !ids.has(body.mod_channel_id)) {
					throw new FieldError('Moderation channel must be a text channel in the server.');
				}
				if (body.log_channel_id && !ids.has(body.log_channel_id)) {
					throw new FieldError('Log channel must be a text channel in the server.');
				}
				if (body.points_channel_id && !ids.has(body.points_channel_id)) {
					throw new FieldError('Points channel must be a text channel in the server.');
				}
			}

			if (Object.keys(body).length === 0) throw new FieldError('Nothing to update.');
			await updateGuild(event.fetch, mod, mod.guildId, body);
		} catch (e) {
			return failFrom(e);
		}
		throw redirect(303, '/admin/settings?saved=1');
	}
};
