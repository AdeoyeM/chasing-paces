import { createEmbeddedDb, setDbForTests, type Db } from "@/lib/server/db";
import { POST as register } from "@/app/api/auth/register/route";

export function withTestDatabase() {
  let db: Db;
  beforeAll(async () => {
    db = await createEmbeddedDb();
    setDbForTests(db);
  });
  afterAll(async () => {
    setDbForTests(undefined);
    await db.close?.();
  });
}

export function request(method: string, path: string, options: { token?: string; body?: unknown; cookie?: string } = {}) {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  return new Request(`http://test.local${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

let counter = 0;

export async function signUp(email = `runner${++counter}@example.com`) {
  const response = await register(request("POST", "/api/auth/register", { body: { email, password: "correct horse" } }));
  const body = await response.json();
  return { email, token: body.token as string, userId: body.user.id as string };
}

export function mockFetch(routes: Record<string, unknown | (() => unknown)>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const match = Object.keys(routes).find((prefix) => url.startsWith(prefix));
    if (!match) return new Response("not mocked", { status: 500 });
    const value = routes[match];
    return Response.json(typeof value === "function" ? (value as () => unknown)() : value);
  }) as unknown as typeof fetch;
  return calls;
}
