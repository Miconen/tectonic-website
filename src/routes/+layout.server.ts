import type { LayoutServerLoad } from './$types';

/** Exposes the logged-in user (or null) to every page, e.g. for the header. */
export const load: LayoutServerLoad = ({ locals }) => {
	return { viewer: locals.user ?? null };
};
