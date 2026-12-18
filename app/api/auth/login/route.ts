import { getDb } from "@/lib/server/db";
import { ApiError, readJson, route } from "@/lib/server/http";
import { hashPassword, verifyPassword } from "@/lib/server/passwords";
import { createSession, sessionCookie } from "@/lib/server/sessions";
import { publicUser, type UserRow } from "@/lib/server/users";

// Checked when the email is unknown, so that case takes as long as a wrong password
// and response time doesn't reveal which emails have accounts.
const decoyHash = hashPassword("decoy-password");

export const POST = route(async (request) => {
  const body = await readJson(request);
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  const db = await getDb();
  const [user] = await db.query<UserRow>("SELECT * FROM users WHERE email = $1", [email]);
  const matches = await verifyPassword(password, user?.password_hash ?? (await decoyHash));
  if (!user || !matches) throw new ApiError(401, "invalid_credentials", "Incorrect email or password");

  const session = await createSession(user.id);
  return Response.json(
    { token: session.token, user: await publicUser(user) },
    { headers: { "Set-Cookie": sessionCookie(session.token, session.expiresAt) } },
  );
});
