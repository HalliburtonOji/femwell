import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const entities = {};
  for (const name of ["MealLog", "HydrationLog", "DailyCheckins", "SymptomLogs", "JournalEntries", "HabitLogs", "MedicationLogs", "PlannerItems", "CycleEvents", "UserProfile", "PersonalTasks"]) {
    entities[name] = { create: vi.fn(), filter: vi.fn(), update: vi.fn(), get: vi.fn() };
  }
  return { entities, invoke: vi.fn(), me: vi.fn() };
});

vi.mock("@/api/base44Client", () => ({ base44: { auth: { me: mocks.me }, entities: mocks.entities, functions: { invoke: mocks.invoke } } }));

import { commitEntries, loadMonthEntries, writePeriod } from "./loggerWrites";

beforeEach(() => {
  let count = 0;
  for (const entity of Object.values(mocks.entities)) {
    entity.create.mockReset().mockImplementation(async (body) => ({ id: `row-${++count}`, ...body }));
    entity.filter.mockReset().mockResolvedValue([]);
    entity.update.mockReset().mockImplementation(async (id, body) => ({ id, ...body }));
    entity.get.mockReset().mockResolvedValue(null);
  }
  mocks.invoke.mockReset().mockResolvedValue({});
  mocks.me.mockReset().mockResolvedValue({ id: "owner" });
});

describe("calendar write acknowledgement and plan semantics", () => {
  it("keeps available calendar entries and reports a partial read when a source fails", async () => {
    const partial = vi.fn();
    mocks.entities.MealLog.filter.mockRejectedValueOnce(new Error("offline"));
    mocks.entities.PlannerItems.filter.mockResolvedValueOnce([{ user_id: "owner", date: "2099-01-02" }]);
    const entries = await loadMonthEntries("owner", partial);
    expect(partial).toHaveBeenCalledOnce();
    expect(entries["2099-01-02"]).toEqual([{ type: "event", plan: true }]);
  });
  it("refuses an unauthenticated save without creating a row", async () => {
    expect(await commitEntries(null, [{ date: "2026-10-17", type: "note", text: "A thought" }])).toMatchObject({ saved: 0, error: "Sign in before saving" });
    expect(mocks.entities.JournalEntries.create).not.toHaveBeenCalled();
  });

  it("puts future medicine, meals and water in plans, never taken logs or food analysis", async () => {
    const entries = [
      { date: "2099-01-02", type: "med", title: "Vitamin D", plan: true },
      { date: "2099-01-02", type: "meal", title: "Lunch", plan: true },
      { date: "2099-01-02", type: "water", plan: true },
    ];
    expect(await commitEntries("owner", entries)).toMatchObject({ saved: 3, attempted: 3 });
    expect(mocks.entities.PlannerItems.create).toHaveBeenCalledTimes(3);
    expect(mocks.entities.PlannerItems.create).toHaveBeenCalledWith(expect.objectContaining({ user_id: "owner", title: "Medication: Vitamin D", category: "health", is_completed: false }));
    expect(mocks.entities.MedicationLogs.create).not.toHaveBeenCalled();
    expect(mocks.entities.MealLog.create).not.toHaveBeenCalled();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("stops at an unconfirmed row without replaying or advancing to later rows", async () => {
    mocks.entities.JournalEntries.create.mockRejectedValueOnce(new Error("offline"));
    const result = await commitEntries("owner", [
      { date: "2026-10-17", type: "task", title: "One" },
      { date: "2026-10-17", type: "note", text: "Two" },
      { date: "2026-10-17", type: "task", title: "Three" },
    ]);
    expect(result).toMatchObject({ saved: 1, attempted: 2, error: "offline" });
    expect(mocks.entities.PersonalTasks.create).toHaveBeenCalledTimes(1);
    expect(mocks.entities.JournalEntries.create).toHaveBeenCalledTimes(1);
  });

  it("does not count a returned void as a confirmed save", async () => {
    mocks.entities.JournalEntries.create.mockResolvedValueOnce(undefined);
    expect(await commitEntries("owner", [{ date: "2026-10-17", type: "note", text: "Keep this" }])).toMatchObject({ saved: 0, attempted: 1, error: "Note was not confirmed" });
  });

  it("does not count a foreign-owner receipt as a save", async () => {
    mocks.entities.JournalEntries.create.mockResolvedValueOnce({ id: "foreign", user_id: "someone-else", session_date: "2026-10-17" });
    expect(await commitEntries("owner", [{ date: "2026-10-17", type: "note", text: "Keep this" }])).toMatchObject({ saved: 0, attempted: 1, error: "Note could not be read back for this account and day" });
  });

  it("does not count a row returned for the wrong day", async () => {
    mocks.entities.PlannerItems.create.mockResolvedValueOnce({ id: "wrong-day", user_id: "owner", date: "2099-01-03" });
    expect(await commitEntries("owner", [{ date: "2099-01-02", type: "med", title: "Vitamin D", plan: true }])).toMatchObject({ saved: 0, attempted: 1, error: "Plan could not be read back for this account and day" });
  });

  it("stops a batch when its owner changes while a row is awaiting acknowledgement", async () => {
    let sameOwner = true;
    mocks.entities.PersonalTasks.create.mockImplementationOnce(async (body) => { sameOwner = false; return { id: "first", ...body }; });
    const result = await commitEntries("owner", [
      { date: "2026-10-17", type: "task", title: "First" },
      { date: "2026-10-17", type: "task", title: "Second" },
    ], () => sameOwner);
    expect(result).toMatchObject({ saved: 0, attempted: 1, error: "Account changed during save" });
    expect(mocks.entities.PersonalTasks.create).toHaveBeenCalledTimes(1);
  });

  it("uses the user's local day at the UK midnight boundary", async () => {
    const before = process.env.TZ;
    process.env.TZ = "Europe/London";
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-17T23:15:00Z"));
    try {
      expect(new Date().getDate()).toBe(18);
      expect(await commitEntries("owner", [{ date: "2026-10-18", type: "mood", mood: 4 }])).toMatchObject({ saved: 1 });
      expect(mocks.entities.DailyCheckins.create).toHaveBeenCalledTimes(1);
      expect(mocks.entities.PlannerItems.create).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      process.env.TZ = before;
    }
  });

  it("passes selected symptom and reviewed note text to their actual entities", async () => {
    await commitEntries("owner", [
      { date: "2026-10-17", type: "symptom", symptoms: ["Headache"], title: "My head", notes: "after lunch" },
      { date: "2026-10-17", type: "note", title: "At the park", text: "At the park — I saw a fox" },
    ]);
    expect(mocks.entities.SymptomLogs.create).toHaveBeenCalledWith(expect.objectContaining({ symptom_type: "Headache", notes: "after lunch" }));
    expect(mocks.entities.JournalEntries.create).toHaveBeenCalledWith(expect.objectContaining({ text: "At the park — I saw a fox" }));
  });

  it("reports the cycle anchor failure after the event row instead of claiming a full update", async () => {
    mocks.entities.UserProfile.filter.mockResolvedValueOnce([{ id: "profile", user_id: "owner" }]);
    mocks.entities.UserProfile.update.mockRejectedValueOnce(new Error("profile write failed"));
    await expect(writePeriod("owner", "2026-10-17", { type: "PeriodStart" })).rejects.toThrow("profile write failed");
    expect(mocks.entities.CycleEvents.create).toHaveBeenCalledTimes(1);
  });

  it("records a historical period start without moving a newer cycle anchor backwards", async () => {
    mocks.entities.UserProfile.filter.mockResolvedValueOnce([{ id: "profile", user_id: "owner", last_period_start_date: "2026-10-10" }]);
    const result = await writePeriod("owner", "2026-09-09", { type: "PeriodStart", flow: "light" });
    expect(result).toMatchObject({ anchorUpdated: false, date: "2026-09-09", flow_level: "light" });
    expect(mocks.entities.CycleEvents.create).toHaveBeenCalledTimes(1);
    expect(mocks.entities.UserProfile.update).not.toHaveBeenCalled();
  });

  it("updates the cycle anchor for a later confirmed start", async () => {
    mocks.entities.UserProfile.filter.mockResolvedValueOnce([{ id: "profile", user_id: "owner", last_period_start_date: "2026-09-09" }]);
    mocks.entities.UserProfile.update.mockImplementationOnce(async (id, body) => ({ id, user_id: "owner", ...body }));
    const result = await writePeriod("owner", "2026-10-10", { type: "PeriodStart" });
    expect(result.anchorUpdated).toBe(true);
    expect(mocks.entities.UserProfile.update).toHaveBeenCalledWith("profile", { last_period_start_date: "2026-10-10" });
  });

  it.each([
    { mood: 2 }, { user_id: "foreign" }, { date: "2026-10-17T00:00:00Z" },
    { ok: false }, { success: false }, { confirmed: false }, { failed: true },
    { partial: true }, { error: "failed" }, { status: 503 },
  ])("rejects a mood acknowledgement containing %o", async patch => {
    const mood = { type: "mood", mood: 4, date: "2026-10-17" };
    mocks.entities.DailyCheckins.create.mockImplementationOnce(async body => ({ id: "m", ...body, ...patch }));
    expect(await commitEntries("owner", [mood])).toMatchObject({ saved: 0, attempted: 1 });
  });

  it.each([
    { id: "other", user_id: "reader", date: "2026-10-17" },
    { id: "other", user_id: "owner", date: "2026-10-16" },
    { id: "other", user_id: "owner", date: "2026-10-17", error: "failed" },
  ])("never updates a mismatched existing mood row", async row => {
    mocks.entities.DailyCheckins.filter.mockResolvedValueOnce([row]);
    expect(await commitEntries("owner", [{ type: "mood", mood: 4, date: "2026-10-17" }])).toMatchObject({ saved: 0, attempted: 0 });
    expect(mocks.entities.DailyCheckins.update).not.toHaveBeenCalled();
    expect(mocks.entities.DailyCheckins.create).not.toHaveBeenCalled();
  });

  it("checks for a second same-day check-in before any mood write", async () => {
    const date = "2026-10-17";
    const checkins = mocks.entities.DailyCheckins;
    checkins.filter.mockImplementation(async (_, sort, limit) => [
      { id: "one", user_id: "owner", date }, { id: "two", user_id: "owner", date },
    ].slice(0, limit));
    expect(await commitEntries("owner", [{ type: "mood", mood: 5, date }])).toMatchObject({ saved: 0, attempted: 0 });
    expect(checkins.filter).toHaveBeenCalledWith({ user_id: "owner", date }, "-updated_at", 2);
    expect(checkins.update).not.toHaveBeenCalled();
    expect(checkins.create).not.toHaveBeenCalled();
  });

  it("serializes overlapping check-ins for the same owner and date", async () => {
    const date = "2026-10-17";
    const checkins = mocks.entities.DailyCheckins;
    let row;
    checkins.filter.mockImplementation(async () => row ? [row] : []);
    checkins.create.mockImplementation(async body => { row = { id: "one", ...body }; return row; });
    checkins.update.mockImplementation(async (_, patch) => Object.assign(row, patch));
    const results = await Promise.all([2, 5].map(mood => commitEntries("owner", [{ type: "mood", mood, date }])));
    expect(results).toEqual([{ saved: 1, attempted: 1 }, { saved: 1, attempted: 1 }]);
    expect(checkins.create).toHaveBeenCalledOnce();
    expect(checkins.update).toHaveBeenCalledOnce();
    expect(row.mood).toBe(5);
  });

  it("prevents a duplicate same-day cycle event and rejects conflicting entries", async () => {
    const date = "2026-10-17";
    const events = mocks.entities.CycleEvents;
    const row = { id: "existing", user_id: "owner", date, type: "Spotting" };
    events.filter.mockResolvedValueOnce([row]).mockResolvedValueOnce([row, { ...row, id: "duplicate" }]);
    expect(await writePeriod("owner", date, { type: "Spotting" })).toEqual(row);
    await expect(writePeriod("owner", date, { type: "Spotting" })).rejects.toThrow("existing period");
    expect(events.create).not.toHaveBeenCalled();
  });

  it("does not create a new mood while the day has an offline entry to replay", async () => {
    const date = "2026-10-17";
    localStorage.setItem("femwell_pending_queue", JSON.stringify([
      { id: "pending", entityType: "DailyCheckins", action: "create", data: { user_id: "owner", date, mood: 2 } },
    ]));
    try {
      expect(await commitEntries("owner", [{ type: "mood", mood: 5, date }])).toMatchObject({ saved: 0, attempted: 0 });
      expect(mocks.entities.DailyCheckins.create).not.toHaveBeenCalled();
    } finally {
      localStorage.removeItem("femwell_pending_queue");
    }
  });

  it("checks the owner again after reading the existing mood", async () => {
    mocks.me.mockResolvedValueOnce({ id: "owner" }).mockResolvedValueOnce({ id: "other" });
    mocks.entities.DailyCheckins.filter.mockResolvedValueOnce([{ id: "row", user_id: "owner", date: "2026-10-17" }]);
    const result = await commitEntries("owner", [{ type: "mood", mood: 3, date: "2026-10-17" }]);
    expect(result).toMatchObject({ saved: 0, attempted: 0 });
    expect(mocks.me).toHaveBeenCalledWith({ fresh: true });
    expect(mocks.entities.DailyCheckins.update).not.toHaveBeenCalled();
  });

  it("rejects a bad day before creating any rows in the batch", async () => {
    const result = await commitEntries("owner", [
      { type: "water", date: "2026-10-17" }, { type: "water", date: "2026-02-30" },
    ]);
    expect(result).toMatchObject({ saved: 0, attempted: 0 });
    expect(mocks.entities.HydrationLog.create).not.toHaveBeenCalled();
  });

  it("reads back a sparse mood update for its exact original ID and rejects stale values", async () => {
    const row = { id: "mood", user_id: "owner", date: "2026-10-17", mood: 2 };
    mocks.entities.DailyCheckins.filter.mockResolvedValueOnce([row]);
    mocks.entities.DailyCheckins.update.mockResolvedValueOnce({ id: row.id });
    mocks.entities.DailyCheckins.get.mockResolvedValueOnce(row);
    const result = await commitEntries("owner", [{ type: "mood", mood: 5, date: row.date }]);
    expect(result).toMatchObject({ saved: 0, attempted: 1 });
    expect(mocks.entities.DailyCheckins.get).toHaveBeenCalledWith(row.id);
  });

  it("reconciles an uncertain glass once and continues the remaining DayRun selection", async () => {
    const attempt = {};
    const entries = ["water", "water", "water"].map(type => ({ type, date: "2026-10-17" }));
    const water = mocks.entities.HydrationLog;
    water.create.mockImplementationOnce(async body => ({ id: "first", ...body }))
      .mockImplementationOnce(async body => ({ id: "second", ...body, amount_ml: 100 }));
    expect(await commitEntries("owner", entries, undefined, attempt)).toMatchObject({ saved: 1, attempted: 2 });
    expect(await commitEntries("owner", entries.slice(1), undefined, attempt)).toHaveProperty("error");
    water.get.mockResolvedValueOnce({ id: "second", ...water.create.mock.calls[1][0] });
    expect(await commitEntries("owner", entries, undefined, attempt)).toEqual({ saved: 3, attempted: 3 });
    expect(water.create).toHaveBeenCalledTimes(3);
    expect(water.get).toHaveBeenCalledWith("second");
  });

  it("never replays an uncertain write with no ID", async () => {
    const attempt = {};
    const entries = [{ type: "water", date: "2026-10-17" }];
    mocks.entities.HydrationLog.create.mockRejectedValueOnce(new Error("offline"));
    await commitEntries("owner", entries, undefined, attempt);
    expect(await commitEntries("owner", entries, undefined, attempt)).toMatchObject({ saved: 0, attempted: 1 });
    expect(mocks.entities.HydrationLog.create).toHaveBeenCalledOnce();
  });

  it("does not recreate the period when a retry needs only the anchor", async () => {
    const attempt = {};
    const date = "2026-10-17";
    const profile = { id: "profile", user_id: "owner" };
    mocks.entities.UserProfile.filter.mockResolvedValue([profile]);
    mocks.entities.UserProfile.update.mockRejectedValueOnce(new Error("offline"));
    await expect(writePeriod("owner", date, {}, undefined, attempt)).rejects.toThrow("offline");
    mocks.entities.UserProfile.get.mockResolvedValueOnce({ ...profile, last_period_start_date: date });
    expect(await writePeriod("owner", date, {}, undefined, attempt)).toMatchObject({ anchorUpdated: true });
    expect(mocks.entities.CycleEvents.create).toHaveBeenCalledOnce();
    expect(mocks.entities.UserProfile.update).toHaveBeenCalledOnce();
  });

  it("saves whole-day meal slots and actual foods without automatic AI analysis", async () => {
    mocks.entities.UserProfile.filter.mockResolvedValue([{ id: "profile", user_id: "owner", consent_ai_processing: true }]);
    const day = "2026-10-17";
    const result = await commitEntries("owner", [
      { date: day, type: "meal", title: "Breakfast", meal_type: "breakfast" },
      { date: day, type: "meal", title: "Lunch", meal_type: "lunch" },
      { date: day, type: "meal", title: "Dinner", meal_type: "dinner" },
    ]);
    expect(result).toMatchObject({ saved: 3 });
    expect(mocks.entities.MealLog.create).toHaveBeenCalledTimes(3);
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(await commitEntries("owner", [{ date: day, type: "meal", title: "Salmon and greens", meal_type: "dinner" }])).toMatchObject({ saved: 1 });
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it.each([false, undefined, "true"])("keeps manual meals without analysis when consent is %s", async value => {
    mocks.entities.UserProfile.filter.mockResolvedValue([{ id: "profile", user_id: "owner", consent_ai_processing: value }]);
    const result = await commitEntries("owner", [{ date: "2026-03-29", type: "meal", title: "Soup" }]);
    expect(result).toMatchObject({ saved: 1 });
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});
