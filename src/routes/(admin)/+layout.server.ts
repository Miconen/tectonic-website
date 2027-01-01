import { DEFAULT_GUILD_ID } from '$app/env/private';
import { error, redirect } from '@sveltejs/kit';
import { DiscordUnavailable, getDiscordGuild } from '#lib/server/discord.ts';
import type { LayoutServerLoad } from './$types';

/**
 * Admin area: moderators only. Mod status comes from the session (checked at
 * login), so every action here must still run on the server, never trusting
 * the browser.
 */
export const load: LayoutServerLoad = async ({ locals, url }) => {
	const user = locals.user;
	if (!user) {
		throw redirect(303, `/auth/login?redirectTo=${encodeURIComponent(url.pathname + url.search)}`);
	}
	if (!user.isMod) {
		throw error(403, 'You need the Moderate Members permission in the clan Discord.');
	}
	return { user, managed: await managedGuild() };
};

/**
 * The one guild this deployment's admin area manages (DEFAULT_GUILD_ID, not
 * the guild in public URLs), and whether the bot token can reach it. Every
 * admin write rechecks mod status through the bot, so when Discord can't be
 * reached nothing can be saved: say why on every admin page.
 */
async function managedGuild(): Promise<{ id: string; name: string | null; discordError: string | null }> {
	const id = DEFAULT_GUILD_ID ?? '';
	try {
		const g = await getDiscordGuild(id);
		return { id, name: g.name, discordError: null };
	} catch (e) {
		if (!(e instanceof DiscordUnavailable)) throw e;
		console.error('[admin]', e.message);
		return { id, name: null, discordError: e.message };
	}
}
