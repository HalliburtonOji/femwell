// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { expect, it, vi } from "vitest";

const source = transformSync(readFileSync("base44/functions/generateProgramRecommendations/entry.ts", "utf8")
  .replace(/^import .*;$/gm, ""), { loader: "ts", format: "cjs" }).code;
const user = { id: "owner" };
const scope = { user_id: user.id };
const previous = { ...scope, id: "old", program_id: "previous", reason: "Previous choice", priority: 10 };
const ranked = [
  { program_id: "one", score: 130, reason: "Matched to your luteal phase" },
  { program_id: "two", score: 40, reason: "Matched to your luteal phase" },
  { program_id: "three", score: 10, reason: "Recommended for you" },
];

function fixture() {
  const me = vi.fn().mockResolvedValue(user);
  const owned = (id, fields) => ({ ...scope, id, ...fields });
  const table = rows => ({ filter: vi.fn().mockResolvedValue(rows) });
  let saved = [previous];
  const recommendations = {
    filter: vi.fn(async () => [...saved]),
    create: vi.fn(async data => {
      const row = { ...data, id: "pick-" + saved.length };
      saved.push(row);
      return row;
    }),
    delete: vi.fn(async id => { saved = saved.filter(row => row.id !== id); }),
  };
  const entities = {
    UserProfile: table([owned("profile", { goals: ["sleep"], condition_flags: ["condition"],
      consent_health_data: true, consent_mood_data: true, consent_cycle_data: true })]),
    UserPreferences: table([]),
    DailyCheckins: table([owned("check", { date: "2026-12-23", mood: 2, stress: 4 })]),
    PhaseHistory: table([owned("phase", { date: "2026-12-24", phase: "luteal" })]),
    UserPrograms: table([owned("active", { program_id: "joined", status: "active" })]),
    Programs: { list: vi.fn().mockResolvedValue([
      { id: "joined", trigger_phase: "luteal", goal_tags: ["sleep", "mood", "stress"] },
      { id: "inactive", is_active: false, trigger_phase: "luteal", goal_tags: ["sleep", "mood", "stress"] },
      { id: "three", trigger_phase: "follicular" },
      { id: "two", trigger_phase: "any" },
      { id: "one", trigger_phase: "luteal", goal_tags: ["sleep", "mood", "stress"],
        trigger_condition: "condition", is_featured: true },
    ]) },
    ProgramRecommendations: recommendations,
  };
  let handler;
  runInNewContext(source, {
    createClientFromRequest: () => ({ auth: { me }, entities }),
    Deno: { serve: callback => { handler = callback; } },
    Response, setTimeout, clearTimeout,
  });
  const call = async (body = {}) => {
    const result = await handler({ json: async () => body });
    return { status: result.status, data: await result.json() };
  };
  return { call, entities, recommendations, me, saved: () => saved };
}

it("rejects malformed or conflicting identities before reading private rows", async () => {
  const f = fixture();
  expect((await f.call({ user_id: "someone-else" })).status).toBe(403);
  expect((await f.call({ user_id: null })).status).toBe(403);
  expect((await f.call([])).status).toBe(400);
  f.me.mockResolvedValueOnce({ ...user, failed: true });
  expect((await f.call()).status).toBe(401);
  expect(f.entities.UserProfile.filter).not.toHaveBeenCalled();
  expect(f.recommendations.create).not.toHaveBeenCalled();
  expect(f.recommendations.delete).not.toHaveBeenCalled();
});

it("keeps the original scoring, excludes joined programmes and verifies storage before cleanup", async () => {
  const f = fixture();
  expect(await f.call()).toEqual({
    status: 200, data: { success: true, count: 3, recommendations: ranked },
  });
  expect(f.recommendations.delete).toHaveBeenCalledExactlyOnceWith(previous.id);
  expect(f.recommendations.filter.mock.invocationCallOrder[1]).toBeLessThan(f.recommendations.delete.mock.invocationCallOrder[0]);
  expect(f.saved()).toHaveLength(3);
  for (const row of f.saved()) {
    expect(row.user_id).toBe(user.id);
    expect(ranked).toContainEqual({ program_id: row.program_id, reason: row.reason, score: row.priority });
  }
  expect((await f.call(scope)).status).toBe(200);
  expect(f.recommendations.create).toHaveBeenCalledTimes(3);
  expect(f.recommendations.delete).toHaveBeenCalledOnce();
});

it.each(["UserProfile", "UserPreferences", "DailyCheckins", "PhaseHistory", "UserPrograms", "Programs", "ProgramRecommendations"])(
  "keeps earlier choices after a failed or partial %s read", async name => {
    const f = fixture();
    const read = f.entities[name].filter || f.entities[name].list;
    read.mockRejectedValueOnce(new Error("Private diagnostic")).mockResolvedValueOnce(Object.assign([], { partial: true }));
    const failed = await f.call();
    expect(failed.status).toBe(503);
    expect(JSON.stringify(failed.data)).not.toContain("Private diagnostic");
    expect((await f.call()).status).toBe(503);
    expect(f.recommendations.create).not.toHaveBeenCalled();
    expect(f.recommendations.delete).not.toHaveBeenCalled();
    expect(f.saved()).toEqual([previous]);
  },
);

it("suggests general programmes without reading sensitive logs when consent is absent or denied", async () => {
  const f = fixture();
  f.entities.UserProfile.filter.mockResolvedValue([{ ...scope, id: "profile", goals: ["sleep"],
    condition_flags: ["condition"], consent_health_data: false, consent_cycle_data: "true" }]);
  const result = await f.call();
  expect(result.status).toBe(200);
  expect(result.data.recommendations).toEqual([
    { program_id: "two", score: 40, reason: "Recommended for you" },
    { program_id: "one", score: 15, reason: "Recommended for you" },
    { program_id: "three", score: 10, reason: "Recommended for you" },
  ]);
  expect(f.entities.PhaseHistory.filter).not.toHaveBeenCalled();
  expect(f.entities.UserPreferences.filter).not.toHaveBeenCalled();
  expect(f.entities.DailyCheckins.filter).not.toHaveBeenCalled();
});

it("honours the owner's disabled cycle preference even with profile consent", async () => {
  const f = fixture();
  f.entities.UserPreferences.filter.mockResolvedValue([{ ...scope, id: "prefs", cycle_tracking_enabled: false }]);
  const result = await f.call();
  expect(result.status).toBe(200);
  expect(f.entities.UserPreferences.filter).toHaveBeenCalledWith(scope, "-updated_at", 2);
  expect(f.entities.PhaseHistory.filter).not.toHaveBeenCalled();
  expect(result.data.recommendations[0]).toEqual({ program_id: "one", score: 100, reason: "Aligned with your goals" });
  expect(result.data.recommendations[1].reason).toBe("Recommended for you");
});

it.each([1, 2])("rechecks cycle preferences before write batch %i", async batch => {
  const f = fixture();
  const read = f.entities.UserPreferences.filter;
  for (let i = 0; i < batch; i++) read.mockResolvedValueOnce([]);
  read.mockResolvedValue([{ ...scope, id: "prefs", cycle_tracking_enabled: false }]);
  expect((await f.call()).status).toBe(503);
  expect(f.recommendations.create).toHaveBeenCalledTimes(batch === 1 ? 0 : 3);
  expect(f.recommendations.delete).not.toHaveBeenCalled();
  expect(f.saved()).toContainEqual(previous);
});

it("rejects a partialFailure flag on a collection or otherwise matching write", async () => {
  const f = fixture();
  f.entities.UserPreferences.filter.mockResolvedValueOnce(Object.assign([], { partialFailure: true }));
  expect((await f.call()).status).toBe(503);
  expect(f.entities.PhaseHistory.filter).not.toHaveBeenCalled();
  expect(f.recommendations.create).not.toHaveBeenCalled();
  const create = f.recommendations.create.getMockImplementation();
  f.recommendations.create.mockImplementationOnce(async data => ({ ...await create(data), partialFailure: true }));
  expect((await f.call()).status).toBe(503);
  expect(f.recommendations.delete).not.toHaveBeenCalled();
  expect(f.saved()).toContainEqual(previous);
});

it("checks for permission withdrawal before saving or retiring previous rows", async () => {
  const f = fixture();
  const read = f.entities.UserProfile.filter;
  const profile = (await read())[0];
  read.mockResolvedValueOnce([profile]).mockResolvedValueOnce([{ ...profile, consent_cycle_data: false }]);
  expect((await f.call()).status).toBe(503);
  expect(f.recommendations.create).not.toHaveBeenCalled();
  expect(f.recommendations.delete).not.toHaveBeenCalled();
  expect(f.saved()).toEqual([previous]);
});

it("rejects a foreign row and a changed account before writing", async () => {
  const f = fixture();
  f.recommendations.filter.mockResolvedValueOnce([{ ...previous, user_id: "other" }]);
  expect((await f.call()).status).toBe(503);
  f.me.mockResolvedValueOnce(user).mockResolvedValueOnce({ id: "other" });
  expect((await f.call()).status).toBe(503);
  expect(f.recommendations.create).not.toHaveBeenCalled();
  expect(f.recommendations.delete).not.toHaveBeenCalled();
});

it("preserves earlier choices and reuses confirmed replacements after a lost response", async () => {
  const f = fixture();
  const write = f.recommendations.create.getMockImplementation();
  f.recommendations.create.mockImplementationOnce(async data => {
    await write(data);
    throw new Error("Lost response");
  });
  expect((await f.call()).status).toBe(503);
  expect(f.saved()).toContainEqual(previous);
  expect(f.recommendations.delete).not.toHaveBeenCalled();
  expect((await f.call()).status).toBe(200);
  expect(f.recommendations.create).toHaveBeenCalledTimes(3);
  expect(f.saved()).toHaveLength(3);
});

it("preserves earlier rows on invalid receipts or a missing persisted replacement", async () => {
  const f = fixture();
  f.recommendations.create.mockImplementationOnce(async data => ({ ...data, id: "bad", failed: true }));
  expect((await f.call()).status).toBe(503);
  expect(f.recommendations.delete).not.toHaveBeenCalled();
  f.recommendations.create.mockImplementationOnce(async data => ({ ...data, id: "missing" }));
  expect((await f.call()).status).toBe(503);
  expect(f.recommendations.delete).not.toHaveBeenCalled();
  expect(f.saved()).toContainEqual(previous);
});

it("refuses to prune on an owner change during a write or a concurrent refresh", async () => {
  const f = fixture();
  const write = f.recommendations.create.getMockImplementation();
  let finish;
  f.recommendations.create.mockImplementationOnce(data => new Promise(resolve => {
    finish = async () => resolve(await write(data));
  }));
  const first = f.call();
  await vi.waitFor(() => expect(finish).toBeDefined());
  expect((await f.call()).status).toBe(409);
  f.me.mockResolvedValue({ id: "other" });
  await finish();
  expect((await first).status).toBe(503);
  expect(f.recommendations.delete).not.toHaveBeenCalled();
  expect(f.saved()).toContainEqual(previous);
});

it("does not report success if a retired record is still present", async () => {
  const f = fixture();
  f.recommendations.delete.mockResolvedValue({ success: true });
  expect((await f.call()).status).toBe(503);
  expect(f.saved()).toContainEqual(previous);
});
