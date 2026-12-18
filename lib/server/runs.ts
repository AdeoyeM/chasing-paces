export interface RunRow {
  id: string;
  started_at: Date;
  distance_meters: number;
  duration_seconds: number;
  name: string | null;
  source: "app" | "strava";
  goal_distance_meters: number | null;
  goal_seconds: number | null;
}

export const RUN_COLUMNS =
  "id, started_at, distance_meters, duration_seconds, name, source, goal_distance_meters, goal_seconds";

export function publicRun(row: RunRow) {
  return {
    id: row.id,
    startedAt: row.started_at.toISOString(),
    distanceMeters: row.distance_meters,
    durationSeconds: row.duration_seconds,
    name: row.name,
    source: row.source,
    goalDistanceMeters: row.goal_distance_meters,
    goalSeconds: row.goal_seconds,
  };
}
