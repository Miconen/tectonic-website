import { DEFAULT_GUILD_ID } from '$app/env/private';
import { error, isHttpError, json } from '@sveltejs/kit';
import { getBossRanking } from '#lib/api/client.ts';
import type { RequestHandler } from './$types';

/** A boss's whole board, shown as soon as a boss is picked. Read-only, so the session's mod flag is enough. */
export const GET: RequestHandler = async ({ url, locals, fetch }) => {
	if (!locals.user?.isMod) throw error(403, 'Moderators only.');
	const guildId = DEFAULT_GUILD_ID;
	if (!guildId) throw error(500, 'DEFAULT_GUILD_ID is not configured');
	const boss = url.searchParams.get('boss') ?? '';
	if (!boss) return json({ message: 'Pick a boss.' }, { status: 400 });
	try {
		const board = await getBossRanking(fetch, guildId, boss);
		return json(board, { headers: { 'cache-control': 'no-store' } });
	} catch (e) {
		if (isHttpError(e)) return json({ message: e.body.message }, { status: e.status });
		throw e;
	}
};
