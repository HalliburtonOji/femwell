import { beforeEach, describe, expect, it, vi } from "vitest";
import { addToPending, flushPending, getPending, pendingCount, removePending } from "./pendingQueue";

const owner = "fixture-a";
const checkin = { user_id: owner, date: "2026-12-25", energy: 3, updated_at: "2026-12-25T08:00:00Z" };
const symptom = { user_id: owner, date: checkin.date, symptom_type: "tired", created_at: checkin.updated_at, severity: 2 };
const enqueue = data => addToPending("pending", "DailyCheckins", "create", data);
let rows, entity, sdk;

beforeEach(() => {
  localStorage.removeItem("femwell_pending_queue");
  rows = [];
  entity = {
    filter: vi.fn(async query => rows.filter(row => Object.entries(query).every(([field, value]) => row[field] === value))),
    create: vi.fn(async data => {
      const row = { ...data, id: "record", updated_at: "2026-12-25T10:00:00Z" };
      rows.push(row);
      return row;
    }),
    update: vi.fn(async (id, patch) => {
      const row = rows.find(item => item.id === id);
      Object.assign(row, patch);
      return row;
    }),
  };
  sdk = { auth: { me: vi.fn(async () => ({ id: owner })) }, entities: { DailyCheckins: entity, SymptomLogs: entity } };
});

describe("offline replay", () => {
  it("only reports durable local queuing and keeps corrupt storage visible as unavailable", () => {
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {});
    try {
      expect(enqueue(checkin)).toBe(false);
      expect(pendingCount(owner)).toBe(0);
    } finally { write.mockRestore(); }
    localStorage.setItem("femwell_pending_queue", "corrupt");
    expect(enqueue(checkin)).toBe(false);
    expect(pendingCount(owner)).toBeNull();
  });

  it("keeps same-ID entries from a different owner and anonymous rows out of active status", () => {
    enqueue(checkin);
    enqueue({ ...checkin, user_id: "different" });
    enqueue({ date: checkin.date });
    expect(pendingCount(owner)).toBe(1);
    expect(removePending("pending")).toBe(false);
    expect(removePending("pending", owner)).toBe(true);
    expect(getPending().map(item => item.data.user_id)).toEqual(["different", undefined]);
  });

  it("does not attach a new account to an existing owner’s in-flight flush", async () => {
    enqueue(checkin);
    let release;
    entity.filter.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const first = flushPending(sdk, owner);
    await vi.waitFor(() => expect(release).toBeDefined());
    enqueue({ ...checkin, user_id: "different" });
    const second = expect(flushPending(sdk, "different")).rejects.toThrow("Account changed");
    release([]);
    await first;
    await second;
    expect(entity.create).toHaveBeenCalledOnce();
  });

  it("does not apply fields that could transfer ownership or move a record to another date", async () => {
    rows.push({ ...checkin, id: "record" });
    addToPending("invalid", "DailyCheckins", "update", { user_id: owner, id: "record",
      baseline: { date: checkin.date }, patch: { date: "2026-12-26" } });
    expect(await flushPending(sdk, owner)).toEqual({ flushed: 0, failed: 1 });
    expect(entity.update).not.toHaveBeenCalled();
    expect(getPending()).toHaveLength(1);
  });
  it("rejects replay when the current session belongs to a different account", async () => {
    enqueue(checkin);
    await expect(flushPending(sdk, "fixture-b")).rejects.toThrow("Account changed");
    expect(entity.create).not.toHaveBeenCalled();
    expect(getPending()).toHaveLength(1);
  });

  it("skips foreign and unowned rows, retaining both even when a current save is confirmed", async () => {
    enqueue({ ...checkin, user_id: "fixture-b" });
    enqueue({ date: checkin.date });
    enqueue(checkin);
    expect(await flushPending(sdk)).toMatchObject({ flushed: 1 });
    expect(entity.create).toHaveBeenCalledExactlyOnceWith(checkin);
    expect(getPending().map(item => item.data.user_id)).toEqual(["fixture-b", undefined]);
    expect(sdk.auth.me).toHaveBeenLastCalledWith({ fresh: true });
  });

  it("never sends a request under the wrong owner if the account changes during lookup", async () => {
    enqueue(checkin);
    entity.filter.mockImplementationOnce(async () => {
      sdk.auth.me.mockResolvedValue({ id: "fixture-b" });
      return [];
    });
    expect(await flushPending(sdk)).toMatchObject({ flushed: 0, failed: 1 });
    expect(entity.create).not.toHaveBeenCalled();
    expect(getPending()).toHaveLength(1);
  });

  it("leaves a pending row for the original account after a switch during the write", async () => {
    enqueue(checkin);
    entity.create.mockImplementationOnce(async data => {
      sdk.auth.me.mockResolvedValue({ id: "fixture-b" });
      const row = { ...data, id: "record" };
      rows.push(row);
      return row;
    });
    await flushPending(sdk);
    expect(getPending()).toHaveLength(1);
    await flushPending(sdk);
    expect(getPending()).toHaveLength(1);
    sdk.auth.me.mockResolvedValue({ id: owner });
    expect(await flushPending(sdk)).toMatchObject({ flushed: 1 });
    expect(entity.create).toHaveBeenCalledTimes(1);
  });

  it("shares simultaneous flushes and preserves entries added while sending", async () => {
    enqueue(checkin);
    entity.create.mockImplementationOnce(async data => {
      addToPending("other", "SymptomLogs", "create", symptom);
      const row = { ...data, id: "record" };
      rows.push(row);
      return row;
    });
    await Promise.all([flushPending(sdk), flushPending(sdk)]);
    expect(entity.create).toHaveBeenCalledTimes(1);
    expect(getPending().map(item => item.id)).toEqual(["other"]);
  });

  it("combines repeated offline check-ins for the same day, keeping each latest choice", async () => {
    enqueue(checkin);
    addToPending("second", "DailyCheckins", "create", { ...checkin, energy: 4, mood_tags: ["quiet"] });
    addToPending("third", "DailyCheckins", "create", { user_id: owner, date: checkin.date, stress: 2 });
    expect(await flushPending(sdk)).toEqual({ flushed: 3, failed: 0 });
    expect(entity.create).toHaveBeenCalledExactlyOnceWith({ ...checkin, energy: 4, mood_tags: ["quiet"], stress: 2 });
    expect(getPending()).toEqual([]);
  });

  it("does not duplicate a timed-out write while the underlying request is pending", async () => {
    vi.useFakeTimers();
    try {
      enqueue(checkin);
      let finish;
      entity.create.mockImplementationOnce(data => new Promise(resolve => {
        finish = () => {
          const row = { ...data, id: "late" };
          rows.push(row);
          resolve(row);
        };
      }));
      const expired = expect(flushPending(sdk)).rejects.toThrow("timed out");
      await vi.advanceTimersByTimeAsync(18000);
      await expired;
      expect(getPending()).toHaveLength(1);
      const retry = flushPending(sdk);
      finish();
      expect(await retry).toEqual({ flushed: 1, failed: 0 });
      expect(entity.create).toHaveBeenCalledTimes(1);
      expect(getPending()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reconciles a lost receipt before replaying a symptom and distinguishes another occurrence", async () => {
    addToPending("symptom", "SymptomLogs", "create", symptom);
    entity.create.mockImplementationOnce(async data => {
      rows.push({ ...data, id: "record" });
      throw new Error("Disconnected");
    });
    await flushPending(sdk);
    expect(getPending()).toHaveLength(1);
    await flushPending(sdk);
    expect(getPending()).toEqual([]);
    expect(entity.create).toHaveBeenCalledTimes(1);
    const later = { ...symptom, created_at: "2026-12-25T12:00:00Z" };
    addToPending("later", "SymptomLogs", "create", later);
    await flushPending(sdk);
    expect(entity.create).toHaveBeenLastCalledWith(later);
    expect(getPending()).toEqual([]);
  });

  it("does not overwrite a conflicting check-in or create another row", async () => {
    enqueue(checkin);
    rows.push({ ...checkin, id: "current", energy: 5 });
    await flushPending(sdk);
    expect(entity.create).not.toHaveBeenCalled();
    expect(entity.update).not.toHaveBeenCalled();
    expect(getPending()).toHaveLength(1);
  });

  it.each([null, { ...checkin, id: "record", user_id: "other" }, { ...checkin, id: "record", error: "failed" },
    { ...checkin, id: "record", failed: true }, { ...checkin, id: "record", partial: true },
    { ...checkin, id: "record", confirmed: false }, { ...checkin, id: "record", status: "failed" }])(
    "keeps an unconfirmed create receipt %j", async receipt => {
      enqueue(checkin);
      entity.create.mockResolvedValueOnce(receipt);
      await flushPending(sdk);
      expect(getPending()).toHaveLength(1);
    },
  );

  it("requires a persisted matching row after a successful receipt", async () => {
    enqueue(checkin);
    entity.create.mockResolvedValueOnce({ ...checkin, id: "record" });
    await flushPending(sdk);
    expect(getPending()).toHaveLength(1);
  });

  it("verifies the target of an owned update before writing, then reads the patch back", async () => {
    rows.push({ ...checkin, id: "record" });
    addToPending("edit", "DailyCheckins", "update", { user_id: owner, id: "record", baseline: { energy: 3 }, patch: { energy: 4 } });
    await flushPending(sdk);
    expect(entity.update).toHaveBeenCalledExactlyOnceWith("record", { energy: 4 });
    expect(getPending()).toEqual([]);
  });

  it("preserves the latest tap across overlapping field sets and emits one scoped confirmation", async () => {
    rows.push({ ...checkin, id: "record", stress: 2 });
    const original = { user_id: owner, date: checkin.date, id: "record" };
    addToPending("one", "DailyCheckins", "update", { ...original, baseline: { energy: 3 }, patch: { energy: 4 } });
    addToPending("two", "DailyCheckins", "update", {
      ...original, baseline: { energy: 3, stress: 2 }, patch: { energy: 2, stress: 1 },
    });
    addToPending("three", "DailyCheckins", "update", { ...original, baseline: { energy: 3 }, patch: { energy: 5 } });
    const confirmed = vi.fn();
    window.addEventListener("femwell:offline-confirmed", confirmed);
    try {
      expect(await flushPending(sdk, owner)).toEqual({ flushed: 3, failed: 0 });
      expect(entity.update).toHaveBeenCalledExactlyOnceWith("record", { energy: 5, stress: 1 });
      expect(confirmed).toHaveBeenCalledOnce();
      expect(confirmed.mock.calls[0][0].detail).toEqual({ ownerId: owner, entities: ["DailyCheckins"] });
      expect(getPending()).toEqual([]);
    } finally {
      window.removeEventListener("femwell:offline-confirmed", confirmed);
    }
  });

  it("retains a queued item when a partial read or changed day makes the target uncertain", async () => {
    rows.push({ ...checkin, id: "record", date: "2026-12-26" });
    addToPending("edit", "DailyCheckins", "update", {
      user_id: owner, date: checkin.date, id: "record", baseline: { energy: 3 }, patch: { energy: 4 },
    });
    entity.filter.mockResolvedValueOnce(Object.assign([], { partial: true }));
    expect(await flushPending(sdk, owner)).toEqual({ flushed: 0, failed: 1 });
    expect(await flushPending(sdk, owner)).toEqual({ flushed: 0, failed: 1 });
    expect(entity.update).not.toHaveBeenCalled();
    expect(getPending()).toHaveLength(1);
  });

  it.each([undefined, { energy: 1 }, { mood: 1 }])("retains an edit with absent or stale baseline %j", async baseline => {
    rows.push({ ...checkin, id: "record", mood: 1 });
    addToPending("edit", "DailyCheckins", "update", { user_id: owner, id: "record", baseline, patch: { energy: 4 } });
    await flushPending(sdk);
    expect(entity.update).not.toHaveBeenCalled();
    expect(getPending()).toHaveLength(1);
  });

  it("never edits a foreign record, even if the SDK returns it to an owned query", async () => {
    entity.filter.mockResolvedValueOnce([{ ...checkin, id: "record", user_id: "fixture-b" }]);
    addToPending("edit", "DailyCheckins", "update", { user_id: owner, id: "record", baseline: { energy: 3 }, patch: { energy: 4 } });
    await flushPending(sdk);
    expect(entity.update).not.toHaveBeenCalled();
    expect(getPending()).toHaveLength(1);
  });

  it("does not discard an unreadable local queue", async () => {
    localStorage.setItem("femwell_pending_queue", "invalid");
    enqueue(checkin);
    await flushPending(sdk);
    expect(localStorage.getItem("femwell_pending_queue")).toBe("invalid");
    expect(entity.create).not.toHaveBeenCalled();
  });
});
