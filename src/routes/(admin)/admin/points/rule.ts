import type { PayoutRule } from '#lib/api/client.ts';
import { FieldError } from '#lib/server/forms.ts';
import { MAX_TIERS } from './limits.ts';

const MAX_POINTS = 100_000;

const count = (v: unknown, what: string): number => {
	if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > MAX_POINTS) {
		throw new FieldError(`${what} must be a whole number from 0 to ${MAX_POINTS}.`);
	}
	return v;
};

/**
 * Reads a payout rule the form sends as JSON, the shape the API takes.
 * The API validates again; this keeps junk from reaching it.
 */
export function readRule(raw: string): PayoutRule {
	let v: unknown;
	try {
		v = JSON.parse(raw);
	} catch {
		throw new FieldError('The rule could not be read. Reload the page and try again.');
	}
	const r = v as Partial<Record<keyof PayoutRule, unknown>>;
	if (!Array.isArray(r.tiers) || r.tiers.length === 0 || r.tiers.length > MAX_TIERS) {
		throw new FieldError(`Give between 1 and ${MAX_TIERS} tiers.`);
	}
	const tiers = r.tiers.map((t: { points?: unknown; min_gained?: unknown }, i: number) => {
		const min = t.min_gained;
		if (min != null && (typeof min !== 'number' || !Number.isFinite(min) || min < 0)) {
			throw new FieldError(`Tier ${i + 1}'s cutoff must be a positive number or empty.`);
		}
		return { points: count(t.points, `Tier ${i + 1}'s points`), min_gained: min ?? null };
	});
	const placements = Array.isArray(r.placements)
		? r.placements.map((p, i) => count(p, `Bonus for place ${i + 1}`))
		: [];
	const exclude = Array.isArray(r.exclude_user_ids)
		? r.exclude_user_ids.filter((id): id is string => typeof id === 'string' && /^\d{17,20}$/.test(id))
		: [];
	return { tiers, placements, exclude_user_ids: exclude };
}
