import { defineEnvVars } from '@sveltejs/kit/env';

// Read at runtime. Missing values come through as undefined; the code that uses
// each one checks it (e.g. session.ts refuses a short SESSION_SECRET).
export const variables = defineEnvVars({
	DEFAULT_GUILD_ID: { schema: (input) => input },
	DISCORD_BOT_TOKEN: { schema: (input) => input },
	DISCORD_CLIENT_ID: { schema: (input) => input },
	DISCORD_CLIENT_SECRET: { schema: (input) => input },
	SESSION_SECRET: { schema: (input) => input },
	API_BASE_URL: { schema: (input) => input },
	API_TOKEN: { schema: (input) => input }
});
