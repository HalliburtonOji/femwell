// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { expect, it, vi } from "vitest";

const source = transformSync(readFileSync("base44/functions/generateMenopauseWeeklySummary/entry.ts", "utf8")
  .replace(/^import .*;$/gm, ""), { loader: "ts", format: "cjs" }).code;
const user_id = "owner";
const week_start = "2026-10-05";
const request = { user_id, week_start };
const profile = { id: "profile", user_id, consent_ai_processing: true, consent_health_data: true };
const symptom = { id: "symptom", user_id, day_key: week_start, symptom_type: "Hot flush", severity_1_5: 3 };
const daily = { id: "daily", user_id, date: "2026-10-11", sleep_quality: 3, mood: 5, energy: 4 };
const report = {
  top_symptoms: ["Hot flush"], severity_trend: "One recorded entry.", suspected_triggers: [],
  questions_for_clinician: ["Could we discuss the diary?"], self_care_plan: ["Make some time for yourself."],
};
const previous = { id: "old", ...request, report_data: { ai_summary: "Earlier report." } };

function fixture(existing = null) {
  let row = existing;
  const me = vi.fn().mockResolvedValue({ id: user_id });
  const profiles = vi.fn().mockResolvedValue([profile]);
  const symptoms = vi.fn().mockResolvedValue([symptom]);
  const logs = vi.fn().mockResolvedValue([daily]);
  const filter = vi.fn(async () => row ? [{ ...row }] : []);
  const create = vi.fn(async payload => row = { ...payload, id: "new" });
  const update = vi.fn(async (id, payload) => row = { ...row, ...payload, id });
  const remove = vi.fn();
  const provider = vi.fn().mockResolvedValue({
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify(report) } }],
  });
  const entities = {
    UserProfile: { filter: profiles },
    MenopauseSymptomEntry: { filter: symptoms },
    MenopauseDailyLog: { filter: logs },
    MenopauseWeeklyReport: { filter, create, update, delete: remove },
  };
  let handler;
  runInNewContext(source, {
    createClientFromRequest: () => ({ auth: { me }, entities }),
    OpenAI: class { chat = { completions: { create: provider } }; },
    Deno: { serve: callback => { handler = callback; }, env: { get: () => "fixture" } },
    Response, setTimeout, clearTimeout,
  });
  const call = async (body = request) => {
    const response = await handler({ json: async () => body });
    expect(remove).not.toHaveBeenCalled();
    return { status: response.status, data: await response.json() };
  };
  return { call, me, profiles, symptoms, logs, filter, create, update, provider, row: () => row };
}

it("reads the exact cached report without generation or requiring new consent", async () => {
  const f = fixture(previous);
  f.profiles.mockResolvedValue([]);
  expect(await f.call()).toEqual({ status: 200, data: { success: true, cached: true, report: previous } });
  expect(f.provider).not.toHaveBeenCalled();
  expect(f.profiles).not.toHaveBeenCalled();
});

it("checks identity and week before any private reads", async () => {
  const f = fixture();
  expect((await f.call({ ...request, user_id: "other" })).status).toBe(403);
  expect((await f.call({ ...request, week_start: "2026-10-06" })).status).toBe(400);
  expect(f.filter).not.toHaveBeenCalled();
  expect(f.provider).not.toHaveBeenCalled();
});

it("rejects absent, conflicting and unverified permissions before reading diary data", async () => {
  const f = fixture(previous);
  for (const rows of [
    [], [profile, profile], [{ ...profile, user_id: "other" }],
    [{ ...profile, consent_health_data: false }], [{ ...profile, consent_ai_processing: "true" }],
    [profile, { ...profile, id: "second", consent_ai_processing: false }],
    Object.assign([profile], { partial: true }),
  ]) {
    f.profiles.mockResolvedValueOnce(rows);
    expect((await f.call({ ...request, force: true })).status).toBe(403);
  }
  expect(f.symptoms).not.toHaveBeenCalled();
  expect(f.provider).not.toHaveBeenCalled();
  expect(f.row()).toEqual(previous);
});

it("fails closed on failed, partial, duplicated, foreign and out-of-week entries", async () => {
  const f = fixture();
  for (const rows of [
    Object.assign([daily], { partial: true }), [daily, daily],
    [{ ...daily, user_id: "other" }], [{ ...daily, date: "2026-10-12" }],
  ]) {
    f.logs.mockResolvedValueOnce(rows);
    expect((await f.call()).status).toBe(503);
  }
  f.symptoms.mockRejectedValueOnce(new Error("Sensitive details"));
  const failed = await f.call();
  expect(failed.status).toBe(503);
  expect(JSON.stringify(failed.data)).not.toContain("Sensitive details");
  expect(f.provider).not.toHaveBeenCalled();
  expect(f.create).not.toHaveBeenCalled();
});

it("reads only the requested week and keeps identifiers, notes and unconsented mood out of the prompt", async () => {
  const f = fixture();
  f.logs.mockResolvedValue([{ ...daily, notes: "Private text" }]);
  const result = await f.call();
  expect(result.status).toBe(200);
  expect(result.data).toMatchObject({ success: true, confirmed: true, report: { ...request, ...report } });
  expect(f.symptoms).toHaveBeenCalledWith({ user_id, day_key: { $gte: week_start, $lt: "2026-10-12" } }, "day_key", 100);
  const prompt = f.provider.mock.calls[0][0].messages[1].content;
  expect(prompt).toContain("Hot flush");
  expect(prompt).not.toMatch(/Private text|owner|mood|energy/);
  expect(f.create).toHaveBeenCalledOnce();
  expect(f.update).not.toHaveBeenCalled();
});

it("refreshes the exact prior row in place and verifies the full replacement", async () => {
  const f = fixture(previous);
  const result = await f.call({ ...request, force: true, report_id: "old" });
  expect(result.data.report).toMatchObject({ id: "old", ...report, report_data: report });
  expect(f.update).toHaveBeenCalledExactlyOnceWith("old", expect.objectContaining(report));
  expect(f.create).not.toHaveBeenCalled();
});

it("discards generated content after consent withdrawal or identity change", async () => {
  const f = fixture(previous);
  f.provider.mockImplementationOnce(async () => {
    f.profiles.mockResolvedValue([{ ...profile, consent_ai_processing: false }]);
    return { choices: [{ finish_reason: "stop", message: { content: JSON.stringify(report) } }] };
  });
  expect((await f.call({ ...request, force: true })).status).toBe(403);
  f.profiles.mockResolvedValue([profile]);
  f.provider.mockImplementationOnce(async () => {
    f.me.mockResolvedValue({ id: "other" });
    return { choices: [{ finish_reason: "stop", message: { content: JSON.stringify(report) } }] };
  });
  expect((await f.call({ ...request, force: true })).status).toBe(403);
  expect(f.update).not.toHaveBeenCalled();
  expect(f.row()).toEqual(previous);
});

it("retains the previous report on provider failure, missing content and unconfirmed updates", async () => {
  const f = fixture(previous);
  const refresh = { ...request, force: true };
  f.provider.mockRejectedValueOnce(new Error("Private text")).mockResolvedValueOnce({ choices: [] });
  expect((await f.call(refresh)).status).toBe(503);
  expect((await f.call(refresh)).status).toBe(503);
  expect(f.update).not.toHaveBeenCalled();
  f.update.mockResolvedValueOnce({ ...previous, ...report });
  expect((await f.call(refresh)).status).toBe(503);
  expect(f.row()).toEqual(previous);
});
