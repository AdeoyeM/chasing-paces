import { getDb } from "@/lib/server/db";
import { readJson, route } from "@/lib/server/http";
import { clearedSessionCookie, requireUser } from "@/lib/server/sessions";
import * as strava from "@/lib/server/strava";
import { publicUser, type UserRow } from "@/lib/server/users";
import * as validate from "@/lib/server/validation";

export const GET = route(async (request) => {
  return Response.json({ user: await publicUser(await requireUser(request)) });
});

export const PATCH = route(async (request) => {
  const user = await requireUser(request);
  const body = await readJson(request);

  const name = body.name === undefined ? user.name : validate.name(body);
  const unit = body.preferredUnit === undefined ? user.preferred_unit : validate.unit(body.preferredUnit, "preferredUnit");
  const provider = body.musicProvider === undefined ? user.music_provider : validate.musicProvider(body.musicProvider);

  const db = await getDb();
  const [updated] = await db.query<UserRow>(
    "UPDATE users SET name = $2, preferred_unit = $3, music_provider = $4 WHERE id = $1 RETURNING *",
    [user.id, name, unit, provider],
  );
  return Response.json({ user: await publicUser(updated) });
});

export const DELETE = route(async (request) => {
  const user = await requireUser(request);
  await strava.disconnect(user.id);
  const db = await getDb();
  await db.query("DELETE FROM users WHERE id = $1", [user.id]);
  return new Response(null, { status: 204, headers: { "Set-Cookie": clearedSessionCookie() } });
});
