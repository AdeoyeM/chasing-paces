import { route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/sessions";
import * as strava from "@/lib/server/strava";

export const POST = route(async (request) => {
  const user = await requireUser(request);
  strava.requireConfigured();
  return Response.json({ imported: await strava.syncRuns(user.id) });
});
