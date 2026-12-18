import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/server/db";
import { ApiError, readJson, route } from "@/lib/server/http";
import { publicRun, RUN_COLUMNS, type RunRow } from "@/lib/server/runs";
import { requireUser } from "@/lib/server/sessions";
import * as validate from "@/lib/server/validation";

export const GET = route(async (request) => {
  const user = await requireUser(request);
  const db = await getDb();
  const runs = await db.query<RunRow>(
    `SELECT ${RUN_COLUMNS} FROM runs WHERE user_id = $1 ORDER BY started_at DESC LIMIT 200`,
    [user.id],
  );
  return Response.json({ runs: runs.map(publicRun) });
});

/**
 * Saves a run. The app may choose the id itself; sending the same run again
 * (after a dropped connection, say) then returns the saved run instead of a duplicate.
 */
export const POST = route(async (request) => {
  const user = await requireUser(request);
  const run = validate.run(await readJson(request));
  const id = run.id ?? randomUUID();

  const db = await getDb();
  await db.query(
    `INSERT INTO runs (id, user_id, started_at, distance_meters, duration_seconds, name, goal_distance_meters, goal_seconds)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (id) DO NOTHING`,
    [id, user.id, run.startedAt, run.distanceMeters, run.durationSeconds, run.name,
     run.goalDistanceMeters, run.goalSeconds],
  );
  const [saved] = await db.query<RunRow>(`SELECT ${RUN_COLUMNS} FROM runs WHERE id = $1 AND user_id = $2`, [
    id,
    user.id,
  ]);
  // The id exists but belongs to someone else.
  if (!saved) throw new ApiError(409, "id_taken", "A run with this id already exists");
  return Response.json({ run: publicRun(saved) }, { status: 201 });
});
