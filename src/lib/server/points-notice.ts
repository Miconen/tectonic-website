import { getGuildRanks } from '#lib/api/client.ts';
import { noticeMessages, type Given } from '#lib/format/points-notice.ts';
import { getDiscordNamesMap, postMessage } from '#lib/server/discord.ts';

export type { Given };

/**
 * Tells the points channel about points given from the website, in the same
 * words as the bot's /points give reply: one line per member with their
 * points and rank icons before and after, and a line when their rank changes.
 * Long lists go out as several messages.
 */
export async function announcePoints(
	fetch: typeof globalThis.fetch,
	guildId: string,
	channelId: string,
	title: string,
	by: string,
	given: Given[]
): Promise<void> {
	const [ranks, names] = await Promise.all([getGuildRanks(fetch, guildId), getDiscordNamesMap(guildId)]);
	for (const m of noticeMessages(title, by, given, ranks, names)) await postMessage(channelId, m);
}
