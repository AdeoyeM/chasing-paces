/** @jest-environment node */
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { POST as register } from "@/app/api/auth/register/route";
import { DELETE as deleteAccount, GET as me, PATCH as updateMe } from "@/app/api/me/route";
import { getDb } from "@/lib/server/db";
import { hashPassword, verifyPassword } from "@/lib/server/passwords";
import { sign, verify } from "@/lib/server/signing";
import { request, signUp, withTestDatabase } from "@/test-support/api";

withTestDatabase();

const credentials = { email: "Misty@Example.com", password: "correct horse" };

describe("registration", () => {
  it("creates an account and signs the user in", async () => {
    const response = await register(request("POST", "/api/auth/register", { body: { ...credentials, name: "Misty" } }));
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.token).toEqual(expect.any(String));
    expect(body.user).toMatchObject({
      email: "misty@example.com",
      name: "Misty",
      preferredUnit: "km",
      musicProvider: null,
      stravaConnected: false,
    });
    expect(body.user).not.toHaveProperty("password_hash");
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
  });

  it("stores a hash, never the password", async () => {
    const db = await getDb();
    const [row] = await db.query<{ password_hash: string }>("SELECT password_hash FROM users WHERE email = $1", [
      "misty@example.com",
    ]);
    expect(row.password_hash).not.toContain(credentials.password);
    expect(row.password_hash.startsWith("scrypt$")).toBe(true);
  });

  it("rejects an email that is already registered, whatever its capitalisation", async () => {
    const response = await register(
      request("POST", "/api/auth/register", { body: { email: "MISTY@example.com", password: "another password" } }),
    );
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("email_taken");
  });

  it.each([
    [{ email: "not-an-email", password: "long enough" }],
    [{ email: "a@example.com", password: "short" }],
    [{ email: "a@example.com" }],
  ])("rejects invalid details %#", async (body) => {
    const response = await register(request("POST", "/api/auth/register", { body }));
    expect(response.status).toBe(400);
  });

  it("rejects a body that is not JSON", async () => {
    const response = await register(new Request("http://test.local/api/auth/register", { method: "POST", body: "nope" }));
    expect(response.status).toBe(400);
  });
});

describe("signing in", () => {
  it("returns a working token for the right password", async () => {
    const response = await login(request("POST", "/api/auth/login", { body: credentials }));
    expect(response.status).toBe(200);
    const { token } = await response.json();

    const profile = await me(request("GET", "/api/me", { token }));
    expect((await profile.json()).user.email).toBe("misty@example.com");
  });

  it("gives the same error for a wrong password and an unknown email", async () => {
    const wrong = await login(request("POST", "/api/auth/login", { body: { ...credentials, password: "wrong password" } }));
    const unknown = await login(request("POST", "/api/auth/login", { body: { email: "nobody@example.com", password: "x" } }));
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
  });

  it("accepts the session cookie in place of a bearer token", async () => {
    const response = await login(request("POST", "/api/auth/login", { body: credentials }));
    const cookie = response.headers.get("set-cookie")!.split(";")[0];
    const profile = await me(request("GET", "/api/me", { cookie }));
    expect(profile.status).toBe(200);
  });
});

describe("sessions", () => {
  it("rejects requests with no token or an unknown token", async () => {
    expect((await me(request("GET", "/api/me"))).status).toBe(401);
    expect((await me(request("GET", "/api/me", { token: "made-up" }))).status).toBe(401);
  });

  it("rejects an expired session", async () => {
    const { token } = await signUp();
    const db = await getDb();
    await db.query("UPDATE sessions SET expires_at = now() - interval '1 minute'");
    expect((await me(request("GET", "/api/me", { token }))).status).toBe(401);
  });

  it("stops accepting a token after sign out", async () => {
    const { token } = await signUp();
    expect((await logout(request("POST", "/api/auth/logout", { token }))).status).toBe(204);
    expect((await me(request("GET", "/api/me", { token }))).status).toBe(401);
  });
});

describe("profile", () => {
  it("updates only the fields that are sent", async () => {
    const { token } = await signUp();
    await updateMe(request("PATCH", "/api/me", { token, body: { name: "Ada", preferredUnit: "mile" } }));
    const response = await updateMe(request("PATCH", "/api/me", { token, body: { musicProvider: "spotify" } }));
    expect((await response.json()).user).toMatchObject({ name: "Ada", preferredUnit: "mile", musicProvider: "spotify" });
  });

  it("rejects unknown values", async () => {
    const { token } = await signUp();
    expect((await updateMe(request("PATCH", "/api/me", { token, body: { preferredUnit: "furlong" } }))).status).toBe(400);
    expect((await updateMe(request("PATCH", "/api/me", { token, body: { musicProvider: "tidal" } }))).status).toBe(400);
  });

  it("deletes the account and its sessions", async () => {
    const { token, email } = await signUp();
    expect((await deleteAccount(request("DELETE", "/api/me", { token }))).status).toBe(204);
    expect((await me(request("GET", "/api/me", { token }))).status).toBe(401);
    const again = await login(request("POST", "/api/auth/login", { body: { email, password: "correct horse" } }));
    expect(again.status).toBe(401);
  });
});

describe("password hashing", () => {
  it("verifies the right password only, with a different hash each time", async () => {
    const first = await hashPassword("secret password");
    const second = await hashPassword("secret password");
    expect(first).not.toBe(second);
    expect(await verifyPassword("secret password", first)).toBe(true);
    expect(await verifyPassword("Secret password", first)).toBe(false);
    expect(await verifyPassword("secret password", "garbage")).toBe(false);
  });
});

describe("signed state", () => {
  it("round-trips data and rejects tampering and expiry", () => {
    const token = sign({ uid: "abc" }, 60);
    expect(verify(token)).toMatchObject({ uid: "abc" });

    const [payload, mac] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ uid: "someone-else", exp: Date.now() + 60_000 })).toString("base64url");
    expect(verify(`${forged}.${mac}`)).toBeNull();
    expect(verify(`${payload}.`)).toBeNull();
    expect(verify(sign({ uid: "abc" }, -1))).toBeNull();
  });
});
