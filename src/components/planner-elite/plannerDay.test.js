import { beforeEach, expect, it, vi } from "vitest";
import { changePlannerRow, confirmCreate, createPlannerRow, readDaySchedule, readPlannerDay } from "./plannerDay";

const api = vi.hoisted(() => ({
  auth: { me: vi.fn() },
  entities: { PlannerItems: { filter: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() } },
}));
vi.mock("@/api/base44Client", () => ({ base44: api }));
vi.mock("@/hooks/useCycleDay", () => ({ phaseForDay: vi.fn() }));

const plans = api.entities.PlannerItems;
const date = "2026-12-24";
const block = { user_id: "owner", date, id: "block", title: "Walk", is_completed: false };
const active = () => true;
const schedule = () => readDaySchedule("owner", date, active);
const day = () => readPlannerDay("owner", date);

beforeEach(() => {
  vi.resetAllMocks();
  api.auth.me.mockResolvedValue({ id: "owner" });
  plans.filter.mockResolvedValue([block]);
});

it.each(["failed", "partial", "truncated", "has_more", "hasMore"])("rejects %s on pages and rows", async flag => {
  for (const rows of [Object.assign([block], { [flag]: true }), [{ ...block, [flag]: true }]]) {
    plans.filter.mockResolvedValue(rows);
    await expect(schedule()).rejects.toThrow();
    await expect(day()).rejects.toThrow();
  }
});

it("rejects short pages with outstanding rows, including empty exact lookup", async () => {
  plans.filter.mockResolvedValue(Object.assign([], { total: 1 }));
  await expect(schedule()).rejects.toThrow();
  await expect(readPlannerDay("owner", date, "block")).rejects.toThrow();
});

it.each([{ id: " " }, { date: "2026-12-25" }, { is_completed: "false" }, { title: "" }])(
  "rejects malformed owned rows mixed into valid blocks", async fields => {
    plans.filter.mockResolvedValue([block, { ...block, id: "other", ...fields }]);
    await expect(schedule()).rejects.toThrow();
    await expect(day()).rejects.toThrow();
  },
);

it("does not accept mixed ownership in a schedule or an exact lookup", async () => {
  plans.filter.mockResolvedValue([block, { ...block, user_id: "other", id: "other" }]);
  await expect(schedule()).rejects.toThrow();
  await expect(readPlannerDay("owner", date, block.id)).rejects.toThrow();
  await expect(day()).resolves.toEqual([block]);
});

it("never widens an invalid day or empty exact ID into a list", async () => {
  await expect(readPlannerDay("owner", "2026-02-30")).rejects.toThrow();
  await expect(readPlannerDay("owner", date, "")).rejects.toThrow();
  await expect(readDaySchedule(" ", date, active)).rejects.toThrow();
  expect(plans.filter).not.toHaveBeenCalled();
});

it("rejects a late schedule after its surface closes", async () => {
  let open = true;
  plans.filter.mockImplementationOnce(async () => {
    open = false;
    return [block];
  });
  await expect(readDaySchedule("owner", date, () => open)).rejects.toThrow();
});

it("withdraws a late day after the account changes", async () => {
  api.auth.me.mockResolvedValueOnce({ id: "owner" }).mockResolvedValueOnce({ id: "other" });
  await expect(day()).rejects.toThrow("Account changed");
});

it.each([{ failed: true }, { partial: true }, { id: "other" }, { date: "2026-12-25" }, { user_id: "other" }])(
  "does not confirm a bad change receipt and only reconciles a verified retry", async receipt => {
    const pending = new Set();
    const patch = { is_completed: true };
    plans.update.mockResolvedValue(receipt);
    await expect(changePlannerRow(block, patch, pending, active)).rejects.toThrow();
    plans.filter.mockResolvedValue([{ ...block, ...patch }]);
    await expect(changePlannerRow(block, patch, pending, active)).resolves.toEqual({ ...block, ...patch });
    expect(plans.update).toHaveBeenCalledTimes(1);
  },
);

it("does not confirm deletion on an incomplete read or a different owner's retry", async () => {
  const pending = new Set();
  plans.delete.mockResolvedValue(undefined);
  plans.filter.mockResolvedValueOnce([block]).mockResolvedValueOnce(Object.assign([], { failed: true }));
  await expect(changePlannerRow(block, null, pending, active)).rejects.toThrow();
  plans.filter.mockResolvedValue([]);
  api.auth.me.mockResolvedValue({ id: "other" });
  await expect(changePlannerRow({ ...block, user_id: "other" }, null, pending, active)).rejects.toThrow();
  api.auth.me.mockResolvedValue({ id: "owner" });
  await expect(changePlannerRow(block, null, pending, active)).resolves.toBeNull();
  expect(plans.delete).toHaveBeenCalledTimes(1);
});

it("does not mistake an existing unstamped block for an ambiguous creation", async () => {
  plans.create.mockResolvedValue({});
  const pending = new Map();
  await expect(createPlannerRow(block, pending, active)).rejects.toThrow();
  await expect(createPlannerRow(block, pending, active)).rejects.toThrow();
  expect(plans.create).toHaveBeenCalledTimes(1);
});

it("rejects a partial readback when a separate plan sheet uses the shared create helper", async () => {
  plans.create.mockResolvedValue({ id: block.id });
  const pending = new Map();
  const read = vi.fn().mockResolvedValueOnce(Object.assign([block], { partial: true })).mockResolvedValue([block]);
  const save = () => confirmCreate("PlannerItems", block, "key", pending, read, row => row.title === block.title);
  await expect(save()).rejects.toThrow();
  await expect(save()).resolves.toEqual(block);
  expect(plans.create).toHaveBeenCalledTimes(1);
});
