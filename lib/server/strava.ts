import { randomUUID } from "node:crypto";
import { getDb } from "./db";
import { ApiError } from "./http";
import { sign, verify } from "./signing";

const RUN_TYPES = new Set(["Run", "TrailRun", "VirtualRun"]);
const REQUIRED_SCOPE = "activity:read";

export type StravaClient = "ios" | "web";

export function isConfigured(): boolean {
  return Boolean(process.env.STRAVA_CLIENT_ID && process.env.STRAVA_CLIENT_SECRET);
}

export function requireConfigured() {
  if (!isConfigured()) {
    throw new ApiError(503, "provider_not_configured", "Strava is not set up on the server");
  }
}

export function appUrl(request: Request): string {
  return (process.env.APP_URL ?? new URL(request.url).origin).replace(/\/$/, "");
}

export function authorizeUrl(request: Request, userId: string, client: StravaClient): string {
  const query = new URLSearchParams({
    client_id: process.env.STRAVA_CLIENT_ID!,
    redirect_uri: `${appUrl(request)}/api/strava/callback`,
    response_type: "code",
    approval_prompt: "auto",
    scope: REQUIRED_SCOPE,
    state: sign({ uid: userId, client }, 600),
  });
  return `https://www.strava.com/oauth/authorize?${query}`;
}

export function readState(state: string | null): { uid: string; client: StravaClient } | null {
  return state ? verify<{ uid: string; client: StravaClient }>(state) : null;
}

export function grantsActivityRead(scope: string | null): boolean {
  return (scope ?? "").split(",").some((s) => s === "activity:read" || s === "activity:read_all");
}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  athlete?: { id: number };
}

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const response = await fetch("https://www.strava.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.STRAVA_CLIENT_ID!,
      client_secret: process.env.STRAVA_CLIENT_SECRET!,
      ...params,
    }),
  });
  if (!response.ok) throw new Error(`Strava token request failed: ${response.status}`);
  return (await response.json()) as TokenResponse;
}

export async function connect(userId: string, code: string, scope: string): Promise<void> {
  const tokens = await tokenRequest({ code, grant_type: "authorization_code" });
  const db = await getDb();
  await db.query(
    `INSERT INTO strava_connections (user_id, athlete_id, access_token, refresh_token, expires_at, scope)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id) DO UPDATE SET
       athlete_id = EXCLUDED.athlete_id, access_token = EXCLUDED.access_token,
       refresh_token = EXCLUDED.refresh_token, expires_at = EXCLUDED.expires_at,
       scope = EXCLUDED.scope, connected_at = now()`,
    [userId, String(tokens.athlete?.id ?? ""), tokens.access_token, tokens.refresh_token,
     new Date(tokens.expires_at * 1000), scope],
  );
}

interface Connection {
  access_token: string;
  refresh_token: string;
  expires_at: Date;
}

/** Strava access tokens last six hours; this returns a valid one, refreshing it if needed. */
async function freshAccessToken(userId: string): Promise<string> {
  const db = await getDb();
  const [connection] = await db.query<Connection>(
    "SELECT access_token, refresh_token, expires_at FROM strava_connections WHERE user_id = $1",
    [userId],
  );
  if (!connection) throw new ApiError(409, "strava_not_connected", "Connect Strava first");
  if (connection.expires_at.getTime() > Date.now() + 60_000) return connection.access_token;

  const tokens = await tokenRequest({ grant_type: "refresh_token", refresh_token: connection.refresh_token });
  await db.query(
    "UPDATE strava_connections SET access_token = $2, refresh_token = $3, expires_at = $4 WHERE user_id = $1",
    [userId, tokens.access_token, tokens.refresh_token, new Date(tokens.expires_at * 1000)],
  );
  return tokens.access_token;
}

export interface StravaActivity {
  id: number;
  name: string;
  type?: string;
  sport_type?: string;
  distance: number;
  moving_time: number;
  start_date: string;
}

export function isRun(activity: StravaActivity): boolean {
  return RUN_TYPES.has(activity.sport_type ?? activity.type ?? "");
}

export async function syncRuns(userId: string): Promise<number> {
  const token = await freshAccessToken(userId);
  const response = await fetch("https://www.strava.com/api/v3/athlete/activities?per_page=50", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new ApiError(502, "provider_error", "Could not reach Strava");

  const runs = ((await response.json()) as StravaActivity[]).filter(isRun);
  const db = await getDb();
  for (const run of runs) {
    await db.query(
      `INSERT INTO runs (id, user_id, started_at, distance_meters, duration_seconds, name, source, external_id)
       VALUES ($1, $2, $3, $4, $5, $6, 'strava', $7)
       ON CONFLICT (user_id, source, external_id) DO UPDATE SET
         started_at = EXCLUDED.started_at, distance_meters = EXCLUDED.distance_meters,
         duration_seconds = EXCLUDED.duration_seconds, name = EXCLUDED.name`,
      [randomUUID(), userId, new Date(run.start_date), run.distance, Math.round(run.moving_time),
       run.name, String(run.id)],
    );
  }
  return runs.length;
}

export async function disconnect(userId: string): Promise<void> {
  const db = await getDb();
  const [connection] = await db.query<Connection>(
    "DELETE FROM strava_connections WHERE user_id = $1 RETURNING access_token, refresh_token, expires_at",
    [userId],
  );
  if (!connection) return;
  // Best effort: the local connection is already gone if Strava can't be reached.
  await fetch("https://www.strava.com/oauth/deauthorize", {
    method: "POST",
    headers: { Authorization: `Bearer ${connection.access_token}` },
  }).catch(() => undefined);
}
