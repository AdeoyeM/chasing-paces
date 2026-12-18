/** @jest-environment node */
import { GET as me } from "@/app/api/me/route";
import { GET as listRuns } from "@/app/api/runs/route";
import { GET as callback } from "@/app/api/strava/callback/route";
import { GET as connect } from "@/app/api/strava/connect/route";
import { DELETE as disconnect } from "@/app/api/strava/route";
import { POST as sync } from "@/app/api/strava/sync/route";
import { getDb } from "@/lib/server/db";
import { mockFetch, request, signUp, withTestDatabase } from "@/test-support/api";

withTestDatabase();

const env = { ...process.env };
beforeEach(() => {
  process.env.STRAVA_CLIENT_ID = "12345";
  process.env.STRAVA_CLIENT_SECRET = "strava-secret";
});
afterEach(() => {
  process.env = { ...env };
});

const inSixHours = () => Math.floor(Date.now() / 1000) + 6 * 3600;
const tokens = (access = "access-1") => ({
  access_token: access,
  refresh_token: "refresh-1",
  expires_at: inSixHours(),
  athlete: { id: 987 },
});

const activities = [
  { id: 1, name: "Morning Run", sport_type: "Run", distance: 10012.5, moving_time: 3001, start_date: "2026-12-10T07:00:00Z" },
  { id: 2, name: "Commute", sport_type: "Ride", distance: 8000, moving_time: 1500, start_date: "2026-12-11T08:00:00Z" },
  { id: 3, name: "Hills", type: "Run", distance: 6000, moving_time: 2100, start_date: "2026-12-12T07:00:00Z" },
  { id: 4, name: "Trails", sport_type: "TrailRun", distance: 12000, moving_time: 4800, start_date: "2026-12-13T07:00:00Z" },
];

async function startLink(client = "web") {
  const user = await signUp();
  const response = await connect(request("GET", `/api/strava/connect?client=${client}`, { token: user.token }));
  const url = new URL((await response.json()).url);
  return { ...user, url, state: url.searchParams.get("state")! };
}

async function link(client = "web") {
  const user = await startLink(client);
  mockFetch({ "https://www.strava.com/oauth/token": tokens() });
  const query = new URLSearchParams({ code: "one-time-code", scope: "read,activity:read", state: user.state });
  const response = await callback(request("GET", `/api/strava/callback?${query}`));
  return { ...user, response };
}

describe("linking Strava", () => {
  it("sends the user to Strava asking only to read activities", async () => {
    const { url } = await startLink();
    expect(url.origin + url.pathname).toBe("https://www.strava.com/oauth/authorize");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: "12345",
      redirect_uri: "http://test.local/api/strava/callback",
      response_type: "code",
      scope: "activity:read",
    });
  });

  it("stores the connection when the user approves, then returns to the website", async () => {
    const { token, response } = await link();
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("http://test.local/?strava=connected");
    expect((await (await me(request("GET", "/api/me", { token }))).json()).user.stravaConnected).toBe(true);
  });

  it("returns to the iOS app when the link was started there", async () => {
    const { response } = await link("ios");
    expect(response.headers.get("location")).toBe("chasingpaces://strava?status=connected");
  });

  it("does not connect when the user declines or withholds activity access", async () => {
    const declined = await startLink();
    const first = await callback(request("GET", `/api/strava/callback?error=access_denied&state=${declined.state}`));
    expect(first.headers.get("location")).toBe("http://test.local/?strava=denied");

    const partial = await startLink();
    const query = new URLSearchParams({ code: "c", scope: "read", state: partial.state });
    const second = await callback(request("GET", `/api/strava/callback?${query}`));
    expect(second.headers.get("location")).toBe("http://test.local/?strava=denied");
    expect((await (await me(request("GET", "/api/me", { token: partial.token }))).json()).user.stravaConnected).toBe(false);
  });

  it("rejects a callback whose state is missing or forged", async () => {
    expect((await callback(request("GET", "/api/strava/callback?code=c&scope=activity:read"))).status).toBe(400);
    expect((await callback(request("GET", "/api/strava/callback?code=c&scope=activity:read&state=forged.value"))).status).toBe(400);
  });

  it("reports a failed code exchange", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const user = await startLink();
    mockFetch({});
    const query = new URLSearchParams({ code: "c", scope: "activity:read", state: user.state });
    const response = await callback(request("GET", `/api/strava/callback?${query}`));
    expect(response.headers.get("location")).toBe("http://test.local/?strava=failed");
  });

  it("needs a signed-in user and Strava credentials to start", async () => {
    expect((await connect(request("GET", "/api/strava/connect"))).status).toBe(401);
    delete process.env.STRAVA_CLIENT_ID;
    const { token } = await signUp();
    expect((await connect(request("GET", "/api/strava/connect", { token }))).status).toBe(503);
  });
});

describe("importing runs", () => {
  it("imports only runs, and importing again does not duplicate them", async () => {
    const { token } = await link();
    mockFetch({ "https://www.strava.com/api/v3/athlete/activities": activities });

    expect(await (await sync(request("POST", "/api/strava/sync", { token }))).json()).toEqual({ imported: 3 });
    await sync(request("POST", "/api/strava/sync", { token }));

    const { runs } = await (await listRuns(request("GET", "/api/runs", { token }))).json();
    expect(runs.map((run: { name: string }) => run.name)).toEqual(["Trails", "Hills", "Morning Run"]);
    expect(runs[2]).toMatchObject({
      source: "strava",
      distanceMeters: 10012.5,
      durationSeconds: 3001,
      startedAt: "2026-12-10T07:00:00.000Z",
    });
  });

  it("refreshes an expired access token first", async () => {
    const { token, userId } = await link();
    const db = await getDb();
    await db.query("UPDATE strava_connections SET expires_at = now() - interval '1 hour' WHERE user_id = $1", [userId]);

    const calls = mockFetch({
      "https://www.strava.com/oauth/token": tokens("access-2"),
      "https://www.strava.com/api/v3/athlete/activities": [],
    });
    await sync(request("POST", "/api/strava/sync", { token }));

    expect(String(calls[0].init?.body)).toContain("grant_type=refresh_token");
    expect((calls[1].init?.headers as Record<string, string>).Authorization).toBe("Bearer access-2");
  });

  it("asks the user to connect first", async () => {
    const { token } = await signUp();
    const response = await sync(request("POST", "/api/strava/sync", { token }));
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("strava_not_connected");
  });
});

describe("unlinking Strava", () => {
  it("revokes access at Strava and keeps imported runs", async () => {
    const { token } = await link();
    mockFetch({ "https://www.strava.com/api/v3/athlete/activities": activities });
    await sync(request("POST", "/api/strava/sync", { token }));

    const calls = mockFetch({ "https://www.strava.com/oauth/deauthorize": {} });
    expect((await disconnect(request("DELETE", "/api/strava", { token }))).status).toBe(204);

    expect(calls[0].url).toBe("https://www.strava.com/oauth/deauthorize");
    expect((await (await me(request("GET", "/api/me", { token }))).json()).user.stravaConnected).toBe(false);
    expect((await (await listRuns(request("GET", "/api/runs", { token }))).json()).runs).toHaveLength(3);
  });
});
