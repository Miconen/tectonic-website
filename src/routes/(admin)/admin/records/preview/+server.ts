import { DEFAULT_GUILD_ID } from '$app/env/private';
import { error, isHttpError, json } from '@sveltejs/kit';
import { getGuild, getLeaderboard, previewRecord } from '#lib/api/client.ts';
import { FieldError } from '#lib/server/forms.ts';
import { readRecord } from '../record.ts';
import type { RequestHandler } from './$types';

/**
 * Where a record would rank, for the form's live check. Read-only, so the
 * session's mod flag is enough (writes recheck with requireMod).
 * Answers { preview } or { message } for input the form should explain.
 */
export const GET: RequestHandler = async ({ url, locals, fetch }) => {
	if (!locals.user?.isMod) throw error(403, 'Moderators only.');
	const guildId = DEFAULT_GUILD_ID;
	if (!guildId) throw error(500, 'DEFAULT_GUILD_ID is not configured');

	try {
		const [guild, users] = await Promise.all([
			getGuild(fetch, guildId),
			getLeaderboard(fetch, guildId)
		]);
		const rec = readRecord(
			{
				boss: url.searchParams.get('boss') ?? '',
				value: url.searchParams.get('value') ?? '',
				userIds: url.searchParams.getAll('user_id')
			},
			guild.bosses ?? [],
			new Set(users.map((u) => u.user_id))
		);
		const recordId = Number(url.searchParams.get('record_id')) || undefined;
		const preview = await previewRecord(fetch, guildId, rec.boss.name, rec.value, rec.userIds, recordId);
		return json({ preview }, { headers: { 'cache-control': 'no-store' } });
	} catch (e) {
		if (e instanceof FieldError) return json({ message: e.message });
		if (isHttpError(e)) return json({ message: e.body.message }, { status: e.status });
		throw e;
	}
};
