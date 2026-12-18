/** @jest-environment node */
import { DELETE as deleteGoal, GET as getGoal, PUT as putGoal } from "@/app/api/goal/route";
import { DELETE as deleteRun } from "@/app/api/runs/[id]/route";
import { GET as listRuns, POST as createRun } from "@/app/api/runs/route";
import { request, signUp, withTestDatabase } from "@/test-support/api";

withTestDatabase();

const halfMarathon = { distance: 21.1, unit: "km", goalSeconds: 7200 };
const run = { startedAt: "2026-12-01T07:30:00.000Z", distanceMeters: 5012.4, durationSeconds: 1505 };

const remove = (id: string, token: string) =>
  deleteRun(request("DELETE", `/api/runs/${id}`, { token }), { params: Promise.resolve({ id }) });

describe("goal", () => {
  it("is empty until one is saved, then replaced by each save", async () => {
    const { token } = await signUp();
    expect((await (await getGoal(request("GET", "/api/goal", { token }))).json()).goal).toBeNull();

    await putGoal(request("PUT", "/api/goal", { token, body: halfMarathon }));
    await putGoal(request("PUT", "/api/goal", { token, body: { distance: 6.21, unit: "mile", goalSeconds: 3000 } }));

    const { goal } = await (await getGoal(request("GET", "/api/goal", { token }))).json();
    expect(goal).toMatchObject({ distance: 6.21, unit: "mile", goalSeconds: 3000 });
  });

  it("is private to each user", async () => {
    const first = await signUp();
    const second = await signUp();
    await putGoal(request("PUT", "/api/goal", { token: first.token, body: halfMarathon }));
    expect((await (await getGoal(request("GET", "/api/goal", { token: second.token }))).json()).goal).toBeNull();
  });

  it("can be cleared", async () => {
    const { token } = await signUp();
    await putGoal(request("PUT", "/api/goal", { token, body: halfMarathon }));
    expect((await deleteGoal(request("DELETE", "/api/goal", { token }))).status).toBe(204);
    expect((await (await getGoal(request("GET", "/api/goal", { token }))).json()).goal).toBeNull();
  });

  it.each([
    [{ ...halfMarathon, distance: 0 }],
    [{ ...halfMarathon, unit: "yards" }],
    [{ ...halfMarathon, goalSeconds: "7200" }],
    [{ distance: 10 }],
  ])("rejects an invalid goal %#", async (body) => {
    const { token } = await signUp();
    expect((await putGoal(request("PUT", "/api/goal", { token, body }))).status).toBe(400);
  });

  it("requires signing in", async () => {
    expect((await getGoal(request("GET", "/api/goal"))).status).toBe(401);
    expect((await putGoal(request("PUT", "/api/goal", { body: halfMarathon }))).status).toBe(401);
  });
});

describe("run history", () => {
  it("saves runs and lists them newest first", async () => {
    const { token } = await signUp();
    await createRun(request("POST", "/api/runs", { token, body: run }));
    const later = await createRun(
      request("POST", "/api/runs", {
        token,
        body: { ...run, startedAt: "2026-12-08T07:30:00.000Z", name: "Tempo", goalDistanceMeters: 21100, goalSeconds: 7200 },
      }),
    );
    expect(later.status).toBe(201);

    const { runs } = await (await listRuns(request("GET", "/api/runs", { token }))).json();
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatchObject({
      name: "Tempo",
      source: "app",
      startedAt: "2026-12-08T07:30:00.000Z",
      distanceMeters: 5012.4,
      durationSeconds: 1505,
      goalDistanceMeters: 21100,
      goalSeconds: 7200,
    });
    expect(runs[1]).toMatchObject({ name: null, goalSeconds: null });
  });

  it("does not duplicate a run that is sent twice with the same id", async () => {
    const { token } = await signUp();
    const body = { ...run, id: "0b0e6f0a-58c5-4f0e-9d0b-2f1d6d3c9a11" };
    await createRun(request("POST", "/api/runs", { token, body }));
    const retry = await createRun(request("POST", "/api/runs", { token, body }));

    expect(retry.status).toBe(201);
    expect((await (await listRuns(request("GET", "/api/runs", { token }))).json()).runs).toHaveLength(1);
  });

  it("does not let one user reuse or read another user's run", async () => {
    const owner = await signUp();
    const other = await signUp();
    const body = { ...run, id: "7d3b2a1c-9e8f-4a6b-8c7d-1e2f3a4b5c6d" };
    await createRun(request("POST", "/api/runs", { token: owner.token, body }));

    expect((await createRun(request("POST", "/api/runs", { token: other.token, body }))).status).toBe(409);
    expect((await (await listRuns(request("GET", "/api/runs", { token: other.token }))).json()).runs).toHaveLength(0);
    expect((await remove(body.id, other.token)).status).toBe(404);
  });

  it("deletes a run", async () => {
    const { token } = await signUp();
    const { run: saved } = await (await createRun(request("POST", "/api/runs", { token, body: run }))).json();

    expect((await remove(saved.id, token)).status).toBe(204);
    expect((await remove(saved.id, token)).status).toBe(404);
    expect((await remove("not-a-uuid", token)).status).toBe(404);
  });

  it.each([
    [{ ...run, startedAt: "yesterday" }],
    [{ ...run, distanceMeters: -5 }],
    [{ ...run, durationSeconds: 0 }],
    [{ ...run, id: "123" }],
  ])("rejects an invalid run %#", async (body) => {
    const { token } = await signUp();
    expect((await createRun(request("POST", "/api/runs", { token, body }))).status).toBe(400);
  });

  it("requires signing in", async () => {
    expect((await listRuns(request("GET", "/api/runs"))).status).toBe(401);
  });
});
