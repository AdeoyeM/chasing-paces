import { badRequest, route } from "@/lib/server/http";
import * as strava from "@/lib/server/strava";

/**
 * Step 2 of linking Strava: Strava sends the user's browser here after they
 * approve or decline. There is no session on this request, so the user is
 * identified by the signed `state` created in step 1.
 */
export const GET = route(async (request) => {
  strava.requireConfigured();
  const query = new URL(request.url).searchParams;

  const state = strava.readState(query.get("state"));
  if (!state) throw badRequest("This Strava link has expired. Start again from the app.");

  const finish = (status: "connected" | "denied" | "failed") =>
    Response.redirect(
      state.client === "ios"
        ? `chasingpaces://strava?status=${status}`
        : `${strava.appUrl(request)}/?strava=${status}`,
      302,
    );

  const code = query.get("code");
  // Declined outright, or approved without permission to read activities.
  if (query.get("error") || !code || !strava.grantsActivityRead(query.get("scope"))) return finish("denied");

  try {
    await strava.connect(state.uid, code, query.get("scope") ?? "");
  } catch (error) {
    console.error(error);
    return finish("failed");
  }
  return finish("connected");
});
