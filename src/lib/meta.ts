import { formatBossName } from '#lib/format/boss.ts';
import { formatPoints } from '#lib/format/points.ts';
import { formatTicks } from '#lib/format/time.ts';

/**
 * What a page says about itself in link previews (Discord embeds and the
 * like). A page's load returns it as `meta`; the root layout renders it, with
 * the site's defaults for anything left out.
 */
export interface PageMeta {
	/** Bold embed title, without the site name. */
	title?: string;
	/** Text under the title: a few short lines at most. */
	description?: string;
	/** The embed's side bar colour, as `#rrggbb`. */
	color?: string;
	/** Thumbnail: an absolute URL, or a path on this site. */
	image?: string;
}

export const SITE_NAME = 'Tectonic';
export const SITE_DESCRIPTION = 'Tectonic OSRS clan: leaderboards, personal bests, and achievements.';
export const SITE_COLOR = '#dc2626';

/** Keeps a description within what embeds show before cutting it. */
export function clip(text: string, max = 300): string {
	return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/** A PB value the way the site shows it: a time, or a plain number. */
export function formatValue(value: number, valueType: string): string {
	return valueType.toLowerCase() === 'time' ? formatTicks(value) : formatPoints(value);
}

export function bossTitle(b: { display_name: string; category?: string | null }): string {
	return formatBossName(b.display_name, b.category ?? '');
}
