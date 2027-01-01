/**
 * Reads a PB record from form or query input, with the same rules as the bot
 * and the API, so a mistake shows on the form instead of coming back from the
 * API. Shared by the create action and the preview endpoint.
 */
import { isTimeValue, parseTicks } from '#lib/format/time.ts';
import { FieldError } from '#lib/server/forms.ts';
import { teamSize } from '#lib/format/boss.ts';

/** The API takes at most this many team members. */
export const MAX_TEAM = 8;

export interface BossInfo {
	name: string;
	display_name: string;
	solo: boolean;
	value_type: string;
	/** How many members a record takes; null when any number goes (ToA, Sepulchre). */
	team_size?: number | null;
}

export interface RecordInput {
	boss: string;
	value: string;
	userIds: string[];
}

export function readRecord(input: RecordInput, bosses: BossInfo[], members: Set<string>) {
	const boss = bosses.find((b) => b.name === input.boss);
	if (!boss) throw new FieldError('Pick a boss.');

	const userIds = input.userIds.map((id) => id.trim()).filter(Boolean);
	if (userIds.length === 0) throw new FieldError('Pick at least one member.');
	if (new Set(userIds).size !== userIds.length) throw new FieldError('A member is picked twice.');
	const size = teamSize(boss);
	if (boss.solo && userIds.length !== 1)
		throw new FieldError(`${boss.display_name} is solo: pick exactly one member.`);
	if (size && userIds.length !== size)
		throw new FieldError(`${boss.display_name} takes a team of ${size}: pick exactly ${size} members.`);
	if (userIds.length > MAX_TEAM) throw new FieldError(`A team has at most ${MAX_TEAM} members.`);
	for (const id of userIds) {
		if (!members.has(id)) throw new FieldError('Pick members from the list.');
	}

	return { boss, userIds, value: readValue(input.value, boss.value_type) };
}

/** A time in ticks, or a positive whole number for other value types. */
export function readValue(raw: string, valueType: string): number {
	if (!raw)
		throw new FieldError(isTimeValue(valueType) ? 'Enter a time.' : `Enter the ${valueType}.`);
	if (isTimeValue(valueType)) {
		const r = parseTicks(raw);
		if ('error' in r) throw new FieldError(r.error);
		return r.ticks;
	}
	if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 2_147_483_647) {
		throw new FieldError(`The ${valueType} must be a positive whole number.`);
	}
	return Number(raw);
}
