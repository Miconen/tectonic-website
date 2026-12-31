/**
 * Who counts as a moderator. One definition, used at login (oauth.ts) and in
 * the recheck before every admin write (mod.ts). Same rule as the bot's
 * RequireAdmin: the guild owner, or Administrator, or Moderate Members.
 */

export const ADMINISTRATOR = 1n << 3n;
export const MODERATE_MEMBERS = 1n << 40n;

/** True if a permission bitfield grants moderator access. */
export function hasModPermission(permissions: bigint): boolean {
	return (permissions & ADMINISTRATOR) !== 0n || (permissions & MODERATE_MEMBERS) !== 0n;
}
