import { route } from "@/lib/server/http";
import { clearedSessionCookie, revokeSession, tokenFromRequest } from "@/lib/server/sessions";

export const POST = route(async (request) => {
  const token = tokenFromRequest(request);
  if (token) await revokeSession(token);
  return new Response(null, { status: 204, headers: { "Set-Cookie": clearedSessionCookie() } });
});
