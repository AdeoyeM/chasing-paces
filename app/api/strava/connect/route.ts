import { route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/sessions";
import * as strava from "@/lib/server/strava";

export const GET = route(async (request) => {
  const user = await requireUser(request);
  strava.requireConfigured();
  const client = new URL(request.url).searchParams.get("client") === "ios" ? "ios" : "web";
  return Response.json({ url: strava.authorizeUrl(request, user.id, client) });
});
