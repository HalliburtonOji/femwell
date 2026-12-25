import { beforeEach, describe, expect, it, vi } from "vitest";
import { programMembership, readProgramRows, requireProgramOwner, saveProgramme } from "./programAccess";

const api = vi.hoisted(() => ({
  me: vi.fn(), filter: vi.fn(), create: vi.fn(), update: vi.fn(),
}));
vi.mock("@/api/base44Client", () => ({
  base44: { auth: { me: api.me }, entities: { UserPrograms: api, Programs: api } },
}));

const userId = "alice";
const program = { id: "p1", program_key: "sleep" };
const query = { user_id: userId, program_id: program.id };
const start = { status: "active", current_day: 1 };
const row = { id: "up1", ...query, program_key: program.program_key, ...start };
let records;

beforeEach(() => {
  vi.resetAllMocks();
  records = [];
  api.me.mockResolvedValue({ id: userId });
  api.filter.mockImplementation(async (_, sort, limit, skip) => records.slice(skip, skip + limit));
  api.create.mockImplementation(async payload => {
    const created = { ...payload, id: row.id };
    records.push(created);
    return created;
  });
  api.update.mockImplementation(async (id, patch) => {
    records[0] = { ...records[0], ...patch };
    return records[0];
  });
});

describe("programme reads", () => {
  it("checks the fresh account and rejects an account switch during a read", async () => {
    await expect(requireProgramOwner("other")).rejects.toThrow();
    expect(api.me).toHaveBeenCalledWith({ fresh: true });
    api.me.mockResolvedValueOnce({ id: userId }).mockResolvedValueOnce({ id: "other" });
    await expect(readProgramRows("UserPrograms", query)).rejects.toThrow();
  });

  it("requires an owner for private reads and pages through exact matches", async () => {
    await expect(readProgramRows("UserPrograms", {})).rejects.toThrow();
    expect(api.filter).not.toHaveBeenCalled();
    records = Array.from({ length: 201 }, (_, index) => ({ ...row, id: String(index) }));
    await expect(readProgramRows("UserPrograms", query)).resolves.toEqual(records);
    expect(api.filter).toHaveBeenCalledWith(query, "-created_date", 100, 200);
    expect(api.filter).toHaveBeenCalledTimes(3);
  });

  it("rejects a repeated page instead of returning a partial list", async () => {
    api.filter.mockResolvedValue(Array.from({ length: 100 }, (_, index) => ({ ...row, id: String(index) })));
    await expect(readProgramRows("UserPrograms", query)).rejects.toThrow();
  });

  it("supports a scoped public catalogue lookup and rejects unrelated results", async () => {
    records = [program];
    const lookup = { program_key: program.program_key };
    await expect(readProgramRows("Programs", lookup, "title")).resolves.toEqual([program]);
    expect(api.filter).toHaveBeenCalledWith(lookup, "title", 100, 0);
    records = [{ ...program, program_key: "other" }];
    await expect(readProgramRows("Programs", lookup)).rejects.toThrow();
  });
});

describe("confirmed programme membership", () => {
  it("saves the canonical identity once for concurrent enrolments", async () => {
    const enrol = () => saveProgramme(userId, program, null, start);
    await expect(Promise.all([enrol(), enrol()])).resolves.toEqual([row, row]);
    expect(api.create).toHaveBeenCalledWith({ ...query, program_key: program.program_key, ...start });
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(api.update).not.toHaveBeenCalled();
  });

  it("recovers a lost create response on a retry without creating a duplicate", async () => {
    const created = { ...row, started_at: "2026-12-25T09:00:00Z" };
    api.create.mockImplementationOnce(async () => {
      records.push(created);
      throw new Error("Connection lost");
    });
    await expect(saveProgramme(userId, program, null, { ...start, started_at: created.started_at })).rejects.toThrow();
    const retry = { ...start, started_at: "2026-12-25T09:01:00Z" };
    await expect(saveProgramme(userId, program, null, retry)).resolves.toEqual(created);
    expect(api.create).toHaveBeenCalledTimes(1);
  });

  it("confirms an existing journey without writing when continuing", async () => {
    records = [{ ...row, current_day: 4 }];
    await expect(saveProgramme(userId, program, row, {})).resolves.toEqual(records[0]);
    await expect(saveProgramme(userId, program, null, start)).rejects.toThrow();
    expect(api.update).not.toHaveBeenCalled();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("updates a legacy row and recognises an already applied retry", async () => {
    const legacy = { ...row, program_key: undefined };
    records = [legacy];
    expect(programMembership(records, userId, program)).toEqual(legacy);
    const patch = { reminder_time: "08:00" };
    const save = () => saveProgramme(userId, program, legacy, patch);
    await expect(save()).resolves.toEqual({ ...legacy, ...patch });
    await expect(save()).resolves.toEqual({ ...legacy, ...patch });
    expect(api.update).toHaveBeenCalledExactlyOnceWith(legacy.id, patch);
    expect(api.create).not.toHaveBeenCalled();
  });

  it("rejects failed and malformed reads before any write", async () => {
    api.filter.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce(null);
    await expect(saveProgramme(userId, program, null, start)).rejects.toThrow();
    await expect(saveProgramme(userId, program, null, start)).rejects.toThrow();
    expect(api.create).not.toHaveBeenCalled();
    expect(api.update).not.toHaveBeenCalled();
  });

  it("rejects partial records and failed receipts even when readback contains a matching row", async () => {
    api.filter.mockResolvedValueOnce([{ ...row, partial: true }]);
    await expect(readProgramRows("UserPrograms", query)).rejects.toThrow();
    api.filter.mockResolvedValueOnce(Object.assign([], { truncated: true }));
    await expect(readProgramRows("UserPrograms", query)).rejects.toThrow();
    api.create.mockImplementationOnce(async payload => {
      records.push({ ...payload, id: row.id });
      return { ...records[0], ok: false };
    });
    await expect(saveProgramme(userId, program, null, start)).rejects.toThrow();
    await expect(saveProgramme(userId, program, null, start)).resolves.toEqual(row);
    expect(api.create).toHaveBeenCalledTimes(1);
  });

  it("keeps a delayed enrolment in the queue through a timeout and retries without duplication", async () => {
    vi.useFakeTimers();
    try {
      let resolve;
      api.create.mockImplementationOnce(payload => new Promise(done => {
        resolve = () => {
          records.push({ ...payload, id: row.id });
          done(records[0]);
        };
      }));
      const first = expect(saveProgramme(userId, program, null, start)).rejects.toThrow("timed out");
      await vi.advanceTimersByTimeAsync(18000);
      await first;
      const retry = saveProgramme(userId, program, null, start);
      resolve();
      await expect(retry).resolves.toEqual(row);
      expect(api.create).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["wrong account", [{ ...row, user_id: "other" }]],
    ["wrong programme", [{ ...row, program_id: "other" }]],
    ["wrong key", [{ ...row, program_key: "other" }]],
    ["duplicate", [row, { ...row, id: "up2" }]],
    ["missing row", []],
    ["replaced row", [{ ...row, id: "up2" }]],
    ["changed progress", [{ ...row, current_day: 4 }]],
  ])("refuses a stale update with %s", async (_, stored) => {
    records = stored;
    await expect(saveProgramme(userId, program, row, { current_day: 2 })).rejects.toThrow();
    expect(api.update).not.toHaveBeenCalled();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("rejects foreign originals and ownership changes in a patch", async () => {
    await expect(saveProgramme(userId, program, { ...row, user_id: "other" }, start)).rejects.toThrow();
    await expect(saveProgramme(userId, program, null, { ...start, user_id: "other" })).rejects.toThrow();
    expect(api.filter).not.toHaveBeenCalled();
  });

  it("rejects an incorrect write receipt or a missing change on readback", async () => {
    records = [row];
    const patch = { current_day: 2 };
    api.update.mockResolvedValueOnce({ ...row, ...patch, user_id: "other" });
    await expect(saveProgramme(userId, program, row, patch)).rejects.toThrow();
    api.update.mockResolvedValueOnce({ ...row, ...patch });
    await expect(saveProgramme(userId, program, row, patch)).rejects.toThrow();
  });
});
