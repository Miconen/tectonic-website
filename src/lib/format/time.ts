/**
 * OSRS game tick = 0.6 seconds. PB times from the API are expressed in ticks.
 */
export const TICK_SECONDS = 0.6;

/**
 * Format a tick count as a human-readable duration.
 *   < 60s    -> "48.6"
 *   < 60m    -> "2:13.8"
 *   >= 60m   -> "1:02:13.8"
 * Single decimal since tick resolution is 0.6s.
 */
export function formatTicks(ticks: number | null | undefined): string {
	if (ticks == null || !Number.isFinite(ticks) || ticks < 0) return '—';
	const totalSeconds = ticks * TICK_SECONDS;
	const hours = Math.floor(totalSeconds / 3600);
	const minutes = Math.floor((totalSeconds % 3600) / 60);
	const seconds = totalSeconds - hours * 3600 - minutes * 60;

	const secStr = seconds.toFixed(1).padStart(4, '0'); // "02.4"
	if (hours > 0) {
		return `${hours}:${String(minutes).padStart(2, '0')}:${secStr}`;
	}
	if (minutes > 0) {
		return `${minutes}:${secStr}`;
	}
	return seconds.toFixed(1);
}

export function formatDate(iso: string | null | undefined): string {
	if (!iso) return '—';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '—';
	return new Intl.DateTimeFormat('en-GB', {
		year: 'numeric',
		month: 'short',
		day: 'numeric'
	}).format(d);
}

export function formatDateTime(iso: string | null | undefined): string {
	if (!iso) return '—';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '—';
	return new Intl.DateTimeFormat('en-GB', {
		year: 'numeric',
		month: 'short',
		day: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	}).format(d);
}

const TICK_MS = 600;

/**
 * Parse a PB time ("1:23:45", "12:34" or "12:34.6") into game ticks,
 * rounding up. Same rules and messages as the bot's /pb (timefmt.ParseTicks),
 * so a time is accepted in both or neither.
 */
export function parseTicks(input: string): { ticks: number } | { error: string } {
	const parts = input.trim().split(':');
	if (parts.length < 2 || parts.length > 3) {
		return {
			error: 'Invalid time format. Expected formats: H:M:S, M:S.Ms or M:S'
		};
	}
	let hours = '';
	if (parts.length === 3) {
		if (parts[2].includes('.'))
			return {
				error: 'Invalid time format. Hours and milliseconds cannot coexist.'
			};
		hours = parts.shift()!;
	}
	const [minutes, rest] = parts;
	const [seconds, frac = ''] = rest.split(/\.(.*)/s);

	const errors: string[] = [];
	const num = (s: string, unit: string, max: number) => {
		if (!/^\d+$/.test(s)) {
			errors.push(`Invalid time format. Expected a numeric value for ${unit}.`);
			return 0;
		}
		const n = Number(s);
		if (n > max) {
			errors.push(
				`Invalid time range. ${unit[0].toUpperCase()}${unit.slice(1)} fall outside the valid range (0-${max}).`
			);
		}
		return n;
	};
	const h = hours ? num(hours, 'hours', 23) : 0;
	const m = num(minutes, 'minutes', 59);
	const s = num(seconds, 'seconds', 59);
	let ms = 0;
	if (frac) {
		if (frac.length > 3)
			errors.push('Invalid time format. Expected at most 3 digits after the decimal point.');
		// "6" and "60" both mean 600 ms, as in the bot.
		else ms = num(frac.padEnd(3, '0'), 'milliseconds', 999);
	}
	if (errors.length) return { error: errors.join('\n') };

	const ticks = Math.ceil((((h * 60 + m) * 60 + s) * 1000 + ms) / TICK_MS);
	if (ticks < 1) return { error: 'Invalid time. It must be longer than 0 seconds.' };
	return { ticks };
}

/** A time bosses' value type; anything else is a plain count (e.g. depth). */
export function isTimeValue(valueType: string): boolean {
	return valueType === '' || valueType.toLowerCase() === 'time';
}
