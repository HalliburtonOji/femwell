import { beforeEach, expect, it, vi } from "vitest";
import { createTrackEntry, changeTrackEntry, readTrackDay } from "./trackData";

const api = vi.hoisted(() => ({ filter: vi.fn(), me: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.me },
    entities: new Proxy({}, { get: () => ({ filter: api.filter, create: api.create, update: api.update, delete: api.remove }) }),
  },
}));

const owner = "first";
const day = "2026-03-29";
const fields = { user_id: owner, date: day, habit_type: "Read", completed: false };
const original = { ...fields, id: "habit" };
const active = () => true;
beforeEach(() => {
  vi.resetAllMocks();
  api.me.mockResolvedValue({ id: owner });
  api.filter.mockResolvedValue([]);
});

it("does not replace an existing habit or duplicate concurrent creates", async () => {
  let rows = [];
  api.filter.mockImplementation(async () => rows);
  api.create.mockImplementation(async payload => {
    const saved = { ...payload, id: original.id };
    rows = [saved];
    return saved;
  });
  const save = () => createTrackEntry("HabitLogs", fields, new Map(), active);
  const both = await Promise.all([save(), save()]);
  expect(both[1]).toEqual(both[0]);
  expect(api.create).toHaveBeenCalledOnce();
  await expect(createTrackEntry("HabitLogs", { ...fields, completed: true }, new Map(), active)).rejects.toThrow("changed");
  expect(api.create).toHaveBeenCalledOnce();
});

it("rejects a stale row even when its new completion flag matches", async () => {
  api.filter.mockResolvedValue([{ ...original, completed: true, habit_type: "Other" }]);
  await expect(changeTrackEntry("HabitLogs", original, { completed: true }, new Map(), active)).rejects.toThrow("changed");
  expect(api.update).not.toHaveBeenCalled();
});

it("rejects partial responses and does not confirm deletion from a failed read", async () => {
  api.filter.mockResolvedValue(Object.assign([], { partial: true }));
  expect((await readTrackDay(owner, day, "Habits")).Habits).toBeNull();
  api.filter.mockResolvedValueOnce([original]);
  api.remove.mockResolvedValue({ id: original.id });
  await expect(changeTrackEntry("HabitLogs", original, null, new Map(), active)).rejects.toThrow("Incomplete history");
});

it("refuses partial account receipts before any private read", async () => {
  api.me.mockResolvedValue({ id: owner, partial: true });
  await expect(readTrackDay(owner, day, "Habits")).rejects.toThrow("Account changed");
  expect(api.filter).not.toHaveBeenCalled();
});
