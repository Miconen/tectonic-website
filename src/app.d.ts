// See https://svelte.dev/docs/kit/types#app
declare global {
	namespace App {
		interface Locals {
			/** Set by hooks.server.ts from the signed session cookie. */
			user?: {
				/** Discord user ID. */
				id: string;
				username: string;
				/** Discord avatar hash, if they have one. */
				avatar: string | null;
				/** Had Moderate Members (or owner/admin) in the clan guild at login. */
				isMod: boolean;
			};
		}
		interface PageData {
			viewer?: { id: string; username: string; avatar: string | null; isMod: boolean } | null;
		}
		// interface Error {}
		// interface Platform {}
	}
}

export {};
