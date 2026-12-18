import { getDb } from "./db";

export type MusicProvider = "spotify" | "apple";

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  preferred_unit: "km" | "mile";
  music_provider: MusicProvider | null;
  created_at: Date;
}

export async function publicUser(user: UserRow) {
  const db = await getDb();
  const strava = await db.query("SELECT 1 FROM strava_connections WHERE user_id = $1", [user.id]);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    preferredUnit: user.preferred_unit,
    musicProvider: user.music_provider,
    stravaConnected: strava.length > 0,
    createdAt: user.created_at.toISOString(),
  };
}
