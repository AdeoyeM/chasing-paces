import { route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/sessions";
import * as strava from "@/lib/server/strava";

export const DELETE = route(async (request) => {
  const user = await requireUser(request);
  await strava.disconnect(user.id);
  return new Response(null, { status: 204 });
});
