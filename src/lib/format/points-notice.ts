import type { GuildRankResponse } from '#lib/api/types.ts';
import { formatRankText, getTierForPoints } from '#lib/format/points.ts';

/** Someone who just got points: what they got and their total after. */
export interface Given {
	user_id: string;
	given: number;
	total: number;
	/** Shown when Discord has no name for them. */
	fallback?: string;
}

const MESSAGE_MAX = 2000;

/**
 * The message text announcePoints posts, split to fit Discord's limit. The
 * reason heads it in bold; with no reason there's no heading.
 */
export function noticeMessages(
	reason: string,
	given: Given[],
	ranks: GuildRankResponse[],
	names: Map<string, string>
): string[] {
	const lines = given
		.filter((g) => g.given !== 0)
		.map((g) => {
			const before = g.total - g.given;
			const oldRank = getTierForPoints(before, ranks);
			const newRank = getTierForPoints(g.total, ranks);
			const oldIcon = oldRank?.icon ?? '';
			const newIcon = newRank?.icon ?? oldIcon;
			const name = names.get(g.user_id) ?? g.fallback ?? g.user_id;
			const sign = g.given > 0 ? '+' : '';
			let line = `✔ **${escape(name)}** ${sign}${g.given} points (${before} ${oldIcon} → ${g.total} ${newIcon})`;
			if (newRank && newRank.name !== oldRank?.name) {
				const word = g.given >= 0 ? 'Ranked up' : 'Ranked down';
				line += `\n${word} to ${newRank.icon ?? ''} ${formatRankText(newRank.name)}`;
			}
			return line;
		});
	if (lines.length === 0) return [];

	const messages: string[] = [];
	let current = reason.trim() ? `**${escape(reason.trim())}**` : '';
	for (const line of lines) {
		if (!current) {
			current = line;
		} else if (current.length + 1 + line.length > MESSAGE_MAX) {
			messages.push(current);
			current = line;
		} else {
			current += `\n${line}`;
		}
	}
	messages.push(current);
	return messages;
}

/** Keeps names and reasons from turning into Discord formatting. */
function escape(s: string): string {
	return s.replace(/([\\*_~`|>#-])/g, '\\$1').replace(/@/g, '@\u200b');
}
