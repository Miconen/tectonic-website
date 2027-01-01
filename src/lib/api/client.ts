/**
 * Server-only Tectonic API client.
 *
 * Every function takes a `fetch` (the SvelteKit `event.fetch` or equivalent)
 * so calls can be traced and cached by the framework.
 *
 * Do not import this file into any .svelte component directly — it should
 * only be used from +page.server.ts / +layout.server.ts.
 */
import { API_BASE_URL, API_TOKEN, DEFAULT_GUILD_ID } from "$app/env/private";
import { error } from "@sveltejs/kit";
import type {
  Achievement,
  Boss,
  Category,
  DetailedGuild,
  DetailedUser,
  LeaderboardUser,
  RawText,
  ErrorModel,
} from "./types";
import type { components } from "./types.gen";
import { text } from "./unwrap";

type Fetch = typeof fetch;

/**
 * Error bodies come in two shapes: huma's (title/detail, plus `errors` for
 * validation) and the API's own TectonicError (code/message).
 */
type ApiErrorBody = ErrorModel & {
  message?: string;
  errors?: { message?: string; location?: string }[] | null;
};

function errorDetail(body: ApiErrorBody): string | undefined {
  const main = body.message ?? body.detail ?? body.title;
  const extra = (body.errors ?? [])
    .map((e) => [e.location, e.message].filter(Boolean).join(": "))
    .filter(Boolean);
  if (extra.length === 0) return main;
  return main ? `${main} (${extra.join("; ")})` : extra.join("; ");
}

function baseUrl(): string {
  const u = API_BASE_URL;
  if (!u) {
    throw error(500, "API_BASE_URL is not configured");
  }
  // Safety fallback: if no scheme is provided, assume https
  const withScheme = u.startsWith('http://') || u.startsWith('https://') ? u : `https://${u}`;
  return withScheme.replace(/\/$/, "");
}

async function call<T>(
  fetch: Fetch,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const headers: Record<string, string> = {
    accept: "application/json",
    ...init?.headers as Record<string, string> ?? {}
  };

  if (API_TOKEN) {
    headers.Authorization = API_TOKEN;
  }

  const res = await fetch(`${baseUrl()}${path}`, {
    ...init,
    headers,
  });

  if (!res.ok) {
    let detail: string | undefined;
    try {
      detail = errorDetail(await res.json() as ApiErrorBody);
    } catch {
      /* ignore */
    }
    throw error(res.status, detail ?? `Upstream API returned ${res.status}`);
  }

  // 204 No Content
  if (res.status === 204) return undefined as unknown as T;

  return await res.json() as T;
}

/** Who a write is made for: the logged-in moderator. */
export interface WriteActor {
  id: string;
  username: string;
}

/**
 * A write on behalf of a moderator. Sends who did it (X-Actor-ID and
 * X-Actor-Name) and from which app (X-Client), which the API records in the
 * change history. Writes need the full API key in API_TOKEN (a read-only key gets 403).
 * Call requireMod first; this does not check anything itself.
 */
function write<T = void>(
  fetch: Fetch,
  actor: WriteActor,
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  const headers: Record<string, string> = {
    "X-Actor-ID": actor.id,
    // Header values must be ASCII: names can hold any Unicode.
    "X-Actor-Name": encodeURIComponent(actor.username),
    "X-Client": "website",
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  return call<T>(fetch, path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

type Schemas = components["schemas"];
export type GuildSettings = Schemas["GuildResponse"];
export type CreateGuildRankBody = Omit<Schemas["CreateGuildRankBody"], "$schema">;
export type UpdateGuildRankBody = Omit<Schemas["UpdateGuildRankBody"], "$schema">;
export type UpdateGuildBody = Omit<Schemas["UpdateGuildBody"], "$schema">;

const guildPath = (guildId: string) => `/api/v1/guilds/${encodeURIComponent(guildId)}`;

/** The guild row (channels, position count) without details. */
export function getGuildSettings(fetch: Fetch, guildId: string) {
  return call<GuildSettings>(fetch, guildPath(guildId));
}

export function updateGuild(fetch: Fetch, actor: WriteActor, guildId: string, body: UpdateGuildBody) {
  return write(fetch, actor, "PUT", guildPath(guildId), body);
}

export function createGuildRank(
  fetch: Fetch,
  actor: WriteActor,
  guildId: string,
  body: CreateGuildRankBody,
) {
  return write(fetch, actor, "POST", `${guildPath(guildId)}/ranks`, body);
}

export function updateGuildRank(
  fetch: Fetch,
  actor: WriteActor,
  guildId: string,
  name: string,
  body: UpdateGuildRankBody,
) {
  return write(
    fetch,
    actor,
    "PUT",
    `${guildPath(guildId)}/ranks/${encodeURIComponent(name)}`,
    body,
  );
}

export function deleteGuildRank(fetch: Fetch, actor: WriteActor, guildId: string, name: string) {
  return write(fetch, actor, "DELETE", `${guildPath(guildId)}/ranks/${encodeURIComponent(name)}`);
}

// ---------- guild-scoped ----------

export function getEvents(fetch: Fetch, guildId: string) {
	return call<import('./types').Event[] | null>(
		fetch,
		`/api/v1/guilds/${encodeURIComponent(guildId)}/events`
	).then((r) => r ?? []);
}

export function getDetailedEvent(fetch: Fetch, guildId: string, eventId: string) {
	return call<import('./types').DetailedEvent | null>(
		fetch,
		`/api/v1/guilds/${encodeURIComponent(guildId)}/events/${encodeURIComponent(eventId)}`
	);
}

export function getLeaderboard(fetch: Fetch, guildId: string, limit: number = 1000) {
  return call<LeaderboardUser[] | null>(
    fetch,
    `/api/v1/guilds/${encodeURIComponent(guildId)}/leaderboard?limit=${limit}`,
  ).then((r) => r ?? []);
}

export function getGuild(fetch: Fetch, guildId: string, detailed: boolean = true) {
  return call<DetailedGuild>(
    fetch,
    `/api/v1/guilds/${encodeURIComponent(guildId)}${detailed ? "?detailed=true" : ""}`,
  );
}

export async function getUsersByRsn(
  fetch: Fetch,
  guildId: string,
  rsns: string[],
): Promise<DetailedUser[]> {
  if (rsns.length === 0) return [];
  const joined = rsns.map(encodeURIComponent).join(",");
  const r = await call<DetailedUser[] | null>(
    fetch,
    `/api/v1/guilds/${encodeURIComponent(guildId)}/users/rsn/${joined}`,
  );
  return r ?? [];
}

export async function getUsersById(
  fetch: Fetch,
  guildId: string,
  ids: string[],
): Promise<DetailedUser[]> {
  if (ids.length === 0) return [];
  const joined = ids.map(encodeURIComponent).join(",");
  const r = await call<DetailedUser[] | null>(
    fetch,
    `/api/v1/guilds/${encodeURIComponent(guildId)}/users/${joined}`,
  );
  return r ?? [];
}

export function getGuildCombatAchievements(fetch: Fetch, guildId: string) {
  return call<import("./types").GetGuildCombatAchievementsRow[] | null>(
    fetch,
    `/api/v1/guilds/${encodeURIComponent(guildId)}/combat-achievements`,
  ).then((r) => r ?? []);
}

export function getGuildRanks(fetch: Fetch, guildId: string) {
  return call<import("./types").GuildRankResponse[] | null>(
    fetch,
    `/api/v1/guilds/${encodeURIComponent(guildId)}/ranks`,
  ).then((r) => r ?? []);
}

// ---------- records ----------

export type CreateRecordBody = Omit<Schemas["InputRecord"], "$schema">;
export type RecordResponse = Schemas["RecordResponse"];
export type RecordPreview = Schemas["RecordPreview"];

/** Where a value would rank for a boss if saved now. Saves nothing. */
export function previewRecord(
  fetch: Fetch,
  guildId: string,
  boss: string,
  value: number,
  userIds: string[],
  /** Previews an edit of this record instead of a new one. */
  recordId?: number,
) {
  const q = new URLSearchParams({ value: String(value), user_ids: userIds.join(",") });
  if (recordId) q.set("record_id", String(recordId));
  return call<RecordPreview>(
    fetch,
    `${guildPath(guildId)}/records/${encodeURIComponent(boss)}/preview?${q}`,
  );
}

/** Saves a record. With award_points, a new #1 gives each member clan_pb points. */
export function createRecord(
  fetch: Fetch,
  actor: WriteActor,
  guildId: string,
  body: CreateRecordBody,
) {
  return write<RecordResponse>(fetch, actor, "POST", `${guildPath(guildId)}/records`, body);
}

export type RankedRecord = Schemas["RankedRecord"];
export type UpdateRecordBody = Omit<Schemas["UpdateRecord"], "$schema">;

/** A boss's whole ranking, best first. */
export function getBossRanking(fetch: Fetch, guildId: string, boss: string) {
  return call<{ position_count: number; ranking: RankedRecord[] | null }>(
    fetch,
    `${guildPath(guildId)}/records/${encodeURIComponent(boss)}/ranking`,
  ).then((r) => ({ positionCount: r.position_count, ranking: r.ranking ?? [] }));
}

/** Replaces a record's boss, value, members and date. Never changes points. */
export function updateRecord(
  fetch: Fetch,
  actor: WriteActor,
  guildId: string,
  recordId: number,
  body: UpdateRecordBody,
) {
  return write<RecordResponse>(fetch, actor, "PATCH", `${guildPath(guildId)}/records/id/${recordId}`, body);
}

/** Removes a record. History keeps it; points it gave stay. */
export function removeRecord(fetch: Fetch, actor: WriteActor, guildId: string, recordId: number) {
  return write(fetch, actor, "DELETE", `${guildPath(guildId)}/records/id/${recordId}`);
}

// ---------- points ----------

export type Competition = Schemas["Competition"];
export type CompetitionList = Schemas["CompetitionList"];
export type Payout = Schemas["Payout"];
export type PayoutRow = Schemas["PayoutRow"];
export type PayoutRule = Omit<Schemas["PayoutRule"], "$schema">;
export type CustomAwardBody = Omit<Schemas["CustomAwardBody"], "$schema">;
export type CustomAward = Schemas["CustomAward"];

/** The guild's WOM group competitions, newest first. 409 if no group is set. */
export function getWomCompetitions(fetch: Fetch, guildId: string, limit = 3, offset = 0) {
  const q = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  return call<CompetitionList>(fetch, `${guildPath(guildId)}/wom/competitions?${q}`);
}

/** Who a payout rule would give what for a competition. Saves nothing. */
export function previewPayout(fetch: Fetch, guildId: string, competitionId: number, rule: PayoutRule) {
  return call<Payout>(
    fetch,
    `${guildPath(guildId)}/wom/competitions/${competitionId}/payout/preview`,
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(rule) },
  );
}

/** Gives a competition's points by a rule. Once per competition (409 after). */
export function givePayout(
  fetch: Fetch,
  actor: WriteActor,
  guildId: string,
  competitionId: number,
  rule: PayoutRule,
) {
  return write<Payout>(fetch, actor, "POST", `${guildPath(guildId)}/wom/competitions/${competitionId}/payout`, rule);
}

/** The same amount to each listed member, with a reason. */
export function giveCustomPoints(fetch: Fetch, actor: WriteActor, guildId: string, body: CustomAwardBody) {
  return write<CustomAward>(fetch, actor, "POST", `${guildPath(guildId)}/points/custom`, body);
}

// ---------- member requests ----------

export type PointSource = Schemas["GetGuildPointSourcesRow"];

/** The guild's point sources: source, display name and points. */
export function getPointSources(fetch: Fetch, guildId: string) {
  return call<PointSource[] | null>(fetch, `${guildPath(guildId)}/points`).then((r) => r ?? []);
}

export type MemberRequest = Schemas["MemberRequest"];
export type RequestStatus = "pending" | "approved" | "denied" | "cancelled" | "all";

/** A guild's requests: pending ones oldest first, the others newest first. */
export function getRequests(fetch: Fetch, guildId: string, status: RequestStatus = "pending", limit = 50) {
  const q = new URLSearchParams({ status, limit: String(limit) });
  return call<MemberRequest[] | null>(fetch, `${guildPath(guildId)}/requests?${q}`).then((r) => r ?? []);
}

/** Does the request's write (record, points, CA or achievement). 409 once resolved. */
export function approveRequest(fetch: Fetch, actor: WriteActor, guildId: string, requestId: number) {
  return write<MemberRequest>(fetch, actor, "POST", `${guildPath(guildId)}/requests/${requestId}/approve`);
}

/** Denies a request; the reason is shown to the member and kept in history. 409 once resolved. */
export function denyRequest(fetch: Fetch, actor: WriteActor, guildId: string, requestId: number, reason: string) {
  return write<MemberRequest>(
    fetch,
    actor,
    "POST",
    `${guildPath(guildId)}/requests/${requestId}/deny`,
    reason ? { reason } : {},
  );
}

// ---------- global ----------

export function getBosses(fetch: Fetch) {
  return call<Boss[] | null>(fetch, `/api/v1/bosses`).then((r) => r ?? []);
}

interface RawCategory {
  name: string;
  order: number;
  thumbnail: RawText | string | null;
}

export async function getCategories(fetch: Fetch): Promise<Category[]> {
  const r = await call<RawCategory[] | null>(fetch, `/api/v1/categories`);
  return (r ?? []).map((c) => ({
    name: c.name,
    order: c.order,
    thumbnail: text(c.thumbnail),
  }));
}

export function getAchievements(fetch: Fetch) {
  return call<Achievement[] | null>(fetch, `/api/v1/achievements`).then(
    (r) => r ?? [],
  );
}

// ---------- guild id resolution ----------

/**
 * Resolve the effective guild id from route params with env fallback.
 * - If `params.guild_id` is present, use it.
 * - Else fall back to DEFAULT_GUILD_ID.
 * - If neither is available, throw 404.
 */
export function resolveGuild(params: { guild_id?: string }): string {
  const fromUrl = params.guild_id;
  const fromEnv = DEFAULT_GUILD_ID;
  const resolved = fromUrl || fromEnv;
  if (!resolved) {
    throw error(
      404,
      "No guild id: include a /{guild_id}/ segment or set DEFAULT_GUILD_ID.",
    );
  }
  return resolved;
}

// guildPath lives in ./paths.ts (browser-safe). Re-export not done to keep
// server-only imports clearly separated.
