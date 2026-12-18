import { badRequest } from "./http";
import type { MusicProvider } from "./users";

type Body = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function number(body: Body, key: string, min: number, max: number): number {
  const value = body[key];
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw badRequest(`${key} must be a number between ${min} and ${max}`);
  }
  return value;
}

function optionalNumber(body: Body, key: string, min: number, max: number): number | null {
  return body[key] === undefined || body[key] === null ? null : number(body, key, min, max);
}

export function email(body: Body): string {
  const value = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (value.length > 254 || !EMAIL.test(value)) throw badRequest("Enter a valid email address");
  return value;
}

export function newPassword(body: Body): string {
  const value = body.password;
  if (typeof value !== "string" || value.length < 8 || value.length > 200) {
    throw badRequest("Password must be between 8 and 200 characters");
  }
  return value;
}

export function name(body: Body): string {
  if (typeof body.name !== "string" || body.name.trim().length > 80) {
    throw badRequest("name must be text of at most 80 characters");
  }
  return body.name.trim();
}

export function unit(value: unknown, key = "unit"): "km" | "mile" {
  if (value !== "km" && value !== "mile") throw badRequest(`${key} must be "km" or "mile"`);
  return value;
}

export function musicProvider(value: unknown): MusicProvider | null {
  if (value === null) return null;
  if (value !== "spotify" && value !== "apple") {
    throw badRequest('musicProvider must be "spotify", "apple" or null');
  }
  return value;
}

export function goal(body: Body) {
  return {
    distance: number(body, "distance", 0.1, 1000),
    unit: unit(body.unit),
    goalSeconds: Math.round(number(body, "goalSeconds", 1, 7 * 24 * 3600)),
  };
}

export function run(body: Body) {
  const startedAt = typeof body.startedAt === "string" ? new Date(body.startedAt) : new Date(NaN);
  if (Number.isNaN(startedAt.getTime())) throw badRequest("startedAt must be an ISO 8601 date");

  if (body.id !== undefined && (typeof body.id !== "string" || !UUID.test(body.id))) {
    throw badRequest("id must be a UUID");
  }
  if (body.name !== undefined && body.name !== null && (typeof body.name !== "string" || body.name.length > 120)) {
    throw badRequest("name must be text of at most 120 characters");
  }

  const goalSeconds = optionalNumber(body, "goalSeconds", 1, 7 * 24 * 3600);
  return {
    id: body.id as string | undefined,
    startedAt,
    distanceMeters: number(body, "distanceMeters", 0, 1_000_000),
    durationSeconds: Math.round(number(body, "durationSeconds", 1, 7 * 24 * 3600)),
    name: (body.name as string | null | undefined) ?? null,
    goalDistanceMeters: optionalNumber(body, "goalDistanceMeters", 1, 1_000_000),
    goalSeconds: goalSeconds === null ? null : Math.round(goalSeconds),
  };
}

export function isUuid(value: string): boolean {
  return UUID.test(value);
}
