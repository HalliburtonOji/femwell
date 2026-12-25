// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { describe, expect, it, vi } from "vitest";

const owner = { id: "member" };
const admin = { id: "admin", role: "admin" };
const scope = { user_id: owner.id };
const profile = { id: "profile", ...scope, consent_health_data: true, consent_mood_data: true };

function table(initial = []) {
  let rows = initial;
  const filter = vi.fn(async query => rows.filter(row =>
    Object.entries(query).every(([field, value]) => row[field] === value)));
  const create = vi.fn(async data => {
    const row = { ...data, id: "new-" + rows.length };
    rows = [...rows, row];
    return row;
  });
  const update = vi.fn(async (id, patch) => {
    rows = rows.map(row => row.id === id ? { ...row, ...patch } : row);
    return rows.find(row => row.id === id);
  });
  return { filter, create, update, list: vi.fn(async () => rows) };
}

function fixture(name, actor = owner) {
  const source = readFileSync("base44/functions/" + name + "/entry.ts", "utf8").replace(/^import .*;$/gm, "");
  const me = vi.fn(async () => actor);
  const entities = {
    UserProfile: table([profile]), DailyCheckins: table(), SymptomLogs: table(),
    Correlations: table(), NotificationLog: table(), InsightCards: table(),
    PersonalTasks: table([{ id: "task", ...scope, estimated_effort: 2 }]),
    UserPrograms: table(), HabitLogs: table(), CapacityTaxLog: table(), UserPreferences: table(),
  };
  let handler;
  runInNewContext(transformSync(source, { loader: "ts", format: "cjs" }).code, {
    createClientFromRequest: () => ({
      auth: { me, isAuthenticated: async () => true }, asServiceRole: { entities },
    }),
    Deno: { serve: fn => { handler = fn; } }, Response,
  });
  const call = async (body = scope) => {
    const response = await handler({ json: async () => body });
    return { status: response.status, data: await response.json() };
  };
  return { me, call, entities };
}

function datedRows(days, fields) {
  return Array.from({ length: days }, (_, index) => ({
    ...scope, id: "day-" + index, date: new Date(Date.now() - index * 86400000).toISOString().slice(0, 10),
    ...fields(index),
  }));
}

describe.each(["computeCorrelations", "checkSymptomPatterns"])("%s", name => {
  it("denies unrelated identities before reading a profile", async () => {
    const f = fixture(name);
    expect((await f.call({ user_id: "different" })).status).toBe(403);
    f.me.mockResolvedValueOnce(null);
    expect((await f.call()).status).toBe(401);
    expect(f.entities.UserProfile.filter).not.toHaveBeenCalled();
  });
  it("refuses missing health consent and flagged or foreign data", async () => {
    const f = fixture(name);
    f.entities.UserProfile.filter.mockResolvedValueOnce([{ ...profile, consent_health_data: false }]);
    expect((await f.call()).status).toBe(403);
    expect(f.entities.DailyCheckins.filter).not.toHaveBeenCalled();
    f.entities.DailyCheckins.filter.mockResolvedValueOnce([{ id: "day", user_id: "different" }]);
    expect((await f.call()).status).toBe(503);
    f.entities.DailyCheckins.filter.mockResolvedValueOnce(Object.assign([], { partial: true }));
    expect((await f.call()).status).toBe(503);
    expect(f.entities.InsightCards.create).not.toHaveBeenCalled();
    expect(f.entities.Correlations.create).not.toHaveBeenCalled();
  });
});

it("only confirms sustained alerts once and checks the notification preference", async () => {
  const f = fixture("checkSymptomPatterns");
  f.entities.UserProfile = table([{ ...profile, notification_preferences: { symptom_alert: false } }]);
  f.entities.DailyCheckins = table(datedRows(3, () => ({ pain: 4 })));
  expect((await f.call()).status).toBe(200);
  expect((await f.call()).status).toBe(200);
  expect(f.entities.InsightCards.create).toHaveBeenCalledTimes(1);
  expect(f.entities.NotificationLog.create).not.toHaveBeenCalled();
});

it("does not count duplicate days or a future log towards a persistent symptom", async () => {
  const f = fixture("checkSymptomPatterns");
  const [today, yesterday] = datedRows(2, () => ({ pain: 4 }));
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  f.entities.DailyCheckins = table([today, yesterday, { ...today, id: "again" }, { ...today, id: "future", date: tomorrow }]);
  expect((await f.call()).data.alerts).toEqual([]);
  expect(f.entities.InsightCards.create).not.toHaveBeenCalled();
});

it("rechecks notification permission after reading previous notifications", async () => {
  const f = fixture("checkSymptomPatterns");
  f.entities.DailyCheckins = table(datedRows(3, () => ({ pain: 4 })));
  f.entities.NotificationLog.filter.mockImplementationOnce(async () => {
    f.entities.UserProfile = table([{ ...profile, notification_preferences: { symptom_alert: false } }]);
    return [];
  });
  expect((await f.call()).status).toBe(200);
  expect(f.entities.NotificationLog.create).not.toHaveBeenCalled();
});

it("does not send an alert on the strength of a mismatched existing card", async () => {
  const f = fixture("checkSymptomPatterns");
  f.entities.DailyCheckins = table(datedRows(3, () => ({ pain: 4 })));
  f.entities.InsightCards.create.mockImplementationOnce(async data => ({ ...data, id: "old", type: "other" }));
  expect((await f.call()).status).toBe(503);
  const original = f.entities.InsightCards.create.mock.calls[0][0];
  f.entities.InsightCards = table([{ ...original, id: "old", type: "other" }]);
  expect((await f.call()).status).toBe(503);
  expect(f.entities.NotificationLog.create).not.toHaveBeenCalled();
});

it("preserves the correlation sample and refuses a bulk run by a member", async () => {
  const f = fixture("computeCorrelations");
  expect((await f.call({})).status).toBe(403);
  f.entities.DailyCheckins = table(datedRows(8, i => ({ mood: i, pain: i })));
  expect((await f.call()).data.correlations_written).toBe(1);
  expect(f.entities.Correlations.create).toHaveBeenCalledWith(expect.objectContaining({
    ...scope, metric_a: "pain", metric_b: "mood", sample_size: 8,
  }));
  f.entities.Correlations.update.mockResolvedValueOnce({ id: "new-0", ...scope, confirmed: false });
  expect((await f.call()).status).toBe(503);
});

it("processes only consenting owners on an admin sweep and keeps unknown exercise values out", async () => {
  const f = fixture("computeCorrelations", admin);
  f.entities.UserProfile = table([profile, { ...profile, id: "other", user_id: "other", consent_health_data: false }]);
  f.entities.DailyCheckins = table(datedRows(8, i => ({ mood: i % 2, exercise_done: i === 1 ? null : i % 2 === 0 })));
  const result = await f.call({});
  expect(result.data.correlations_written).toBe(1);
  expect(f.entities.DailyCheckins.filter).toHaveBeenCalledTimes(1);
  expect(f.entities.Correlations.create).toHaveBeenCalledWith(expect.objectContaining({
    ...scope, metric_a: "exercise_done", sample_size: 6,
  }));
});

describe("capacity snapshots", () => {
  it("requires an authenticated admin and rejects a malformed sweep", async () => {
    const f = fixture("computeCapacityTax", admin);
    f.me.mockResolvedValueOnce(null).mockResolvedValueOnce(owner);
    expect((await f.call({})).status).toBe(403);
    expect((await f.call({})).status).toBe(403);
    expect((await f.call({ user_id: null })).status).toBe(400);
    expect(f.entities.UserProfile.filter).not.toHaveBeenCalled();
  });
  it("honours dry runs and verifies a single weekly row on retry", async () => {
    const f = fixture("computeCapacityTax", admin);
    expect((await f.call({ ...scope, dry_run: true })).data.written).toBe(0);
    expect(f.entities.CapacityTaxLog.create).not.toHaveBeenCalled();
    expect((await f.call()).data.written).toBe(1);
    expect((await f.call()).data.written).toBe(1);
    expect(f.entities.CapacityTaxLog.create).toHaveBeenCalledWith(expect.objectContaining({
      ...scope, predicted_load: 2, phase_capacity: 10, pct_of_capacity: 20,
    }));
    expect(f.entities.CapacityTaxLog.create).toHaveBeenCalledTimes(1);
    expect(f.entities.CapacityTaxLog.update).toHaveBeenCalledTimes(1);
  });
  it("respects the cycle setting and stops if tracking is switched off before writing", async () => {
    const f = fixture("computeCapacityTax", admin);
    const today = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    f.entities.UserProfile = table([{ ...profile, consent_cycle_data: true, last_period_start_date: today }]);
    const prefs = { id: "settings", ...scope, cycle_tracking_enabled: false };
    f.entities.UserPreferences = table([prefs]);
    expect((await f.call()).status).toBe(200);
    expect(f.entities.CapacityTaxLog.create).toHaveBeenCalledWith(expect.objectContaining({ phase_capacity: 10 }));
    f.entities.UserPreferences.filter.mockResolvedValueOnce([{ ...prefs, cycle_tracking_enabled: true }]);
    expect((await f.call()).status).toBe(503);
    expect(f.entities.CapacityTaxLog.update).not.toHaveBeenCalled();
  });
  it("never replaces a snapshot with failed inputs or claims a rejected write", async () => {
    const f = fixture("computeCapacityTax", admin);
    f.entities.PersonalTasks.filter.mockRejectedValueOnce(new Error("offline"));
    expect((await f.call()).status).toBe(503);
    expect(f.entities.CapacityTaxLog.create).not.toHaveBeenCalled();
    f.entities.CapacityTaxLog.create.mockResolvedValueOnce({ ...scope, id: "bad", partial: true });
    const result = await f.call();
    expect(result.status).toBe(503);
    expect(result.data.written).toBe(0);
  });
});
