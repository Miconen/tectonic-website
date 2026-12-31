/**
 * Small helpers for admin form actions: read and validate fields with the
 * same limits as the bot's slash command options, and turn API errors into
 * a message the form can show.
 */
import { fail, isHttpError } from '@sveltejs/kit';

export class FieldError extends Error {}

/** Whole number in [min, max]; label is used in the error message. */
export function intField(
	data: FormData,
	key: string,
	label: string,
	min: number,
	max: number
): number {
	const raw = String(data.get(key) ?? '').trim();
	if (!/^-?\d+$/.test(raw)) throw new FieldError(`${label} must be a whole number.`);
	const n = Number(raw);
	if (n < min || n > max) throw new FieldError(`${label} must be between ${min} and ${max}.`);
	return n;
}

/** Trimmed text, '' if missing. */
export function textField(data: FormData, key: string): string {
	return String(data.get(key) ?? '').trim();
}

/**
 * Turn a validation error or an API error (thrown by $lib/api/client as an
 * HttpError carrying the API's detail) into fail() for the form. Anything
 * else is rethrown.
 */
export function failFrom(e: unknown, extra: Record<string, unknown> = {}) {
	if (e instanceof FieldError) return fail(400, { ...extra, message: e.message });
	if (isHttpError(e)) return fail(e.status, { ...extra, message: e.body.message });
	throw e;
}
