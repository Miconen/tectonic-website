import { DEFAULT_GUILD_ID } from '$app/env/private';
import { error, isHttpError, json } from '@sveltejs/kit';
import { previewPayout } from '#lib/api/client.ts';
import { FieldError } from '#lib/server/forms.ts';
import { readRule } from '../rule.ts';
import type { RequestHandler } from './$types';

/**
 * Who a payout rule would give what, for the form's live preview. Read-only,
 * so the session's mod flag is enough (giving rechecks with requireMod).
 * Answers { payout } or { message }.
 */
export const POST: RequestHandler = async ({ request, locals, fetch }) => {
	if (!locals.user?.isMod) throw error(403, 'Moderators only.');
	const guildId = DEFAULT_GUILD_ID;
	if (!guildId) throw error(500, 'DEFAULT_GUILD_ID is not configured');

	try {
		const body = (await request.json()) as { competition_id?: unknown; rule?: unknown };
		const id = Number(body.competition_id);
		if (!Number.isInteger(id) || id < 1) throw new FieldError('Pick a competition.');
		const rule = readRule(JSON.stringify(body.rule ?? null));
		const payout = await previewPayout(fetch, guildId, id, rule);
		return json({ payout }, { headers: { 'cache-control': 'no-store' } });
	} catch (e) {
		if (e instanceof FieldError) return json({ message: e.message });
		if (isHttpError(e)) return json({ message: e.body.message }, { status: e.status });
		throw e;
	}
};
