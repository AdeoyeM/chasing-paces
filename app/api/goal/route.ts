import { getDb } from "@/lib/server/db";
import { readJson, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/sessions";
import * as validate from "@/lib/server/validation";

interface GoalRow {
  distance: number;
  unit: "km" | "mile";
  goal_seconds: number;
  updated_at: Date;
}

const publicGoal = (row: GoalRow) => ({
  distance: row.distance,
  unit: row.unit,
  goalSeconds: row.goal_seconds,
  updatedAt: row.updated_at.toISOString(),
});

export const GET = route(async (request) => {
  const user = await requireUser(request);
  const db = await getDb();
  const [goal] = await db.query<GoalRow>("SELECT * FROM goals WHERE user_id = $1", [user.id]);
  return Response.json({ goal: goal ? publicGoal(goal) : null });
});

export const PUT = route(async (request) => {
  const user = await requireUser(request);
  const goal = validate.goal(await readJson(request));
  const db = await getDb();
  const [saved] = await db.query<GoalRow>(
    `INSERT INTO goals (user_id, distance, unit, goal_seconds) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id) DO UPDATE SET
       distance = EXCLUDED.distance, unit = EXCLUDED.unit, goal_seconds = EXCLUDED.goal_seconds, updated_at = now()
     RETURNING *`,
    [user.id, goal.distance, goal.unit, goal.goalSeconds],
  );
  return Response.json({ goal: publicGoal(saved) });
});

export const DELETE = route(async (request) => {
  const user = await requireUser(request);
  const db = await getDb();
  await db.query("DELETE FROM goals WHERE user_id = $1", [user.id]);
  return new Response(null, { status: 204 });
});
