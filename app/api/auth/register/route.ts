import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/server/db";
import { ApiError, readJson, route } from "@/lib/server/http";
import { hashPassword } from "@/lib/server/passwords";
import { createSession, sessionCookie } from "@/lib/server/sessions";
import { publicUser, type UserRow } from "@/lib/server/users";
import * as validate from "@/lib/server/validation";

export const POST = route(async (request) => {
  const body = await readJson(request);
  const email = validate.email(body);
  const password = validate.newPassword(body);
  const name = body.name === undefined ? "" : validate.name(body);

  const db = await getDb();
  const [user] = await db.query<UserRow>(
    `INSERT INTO users (id, email, password_hash, name) VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO NOTHING RETURNING *`,
    [randomUUID(), email, await hashPassword(password), name],
  );
  if (!user) throw new ApiError(409, "email_taken", "An account with this email already exists");

  const session = await createSession(user.id);
  return Response.json(
    { token: session.token, user: await publicUser(user) },
    { status: 201, headers: { "Set-Cookie": sessionCookie(session.token, session.expiresAt) } },
  );
});
