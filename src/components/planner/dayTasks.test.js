import { beforeEach, expect, it, vi } from "vitest";
import { changeDayTask, createDayTask, readDayTasks } from "./dayTasks";

const tasks = vi.hoisted(() => ({ filter: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() }));
const me = vi.hoisted(() => vi.fn());
vi.mock("@/api/base44Client", () => ({ base44: { auth: { me }, entities: { PersonalTasks: tasks } } }));

const date = "2027-02-28";
const draft = { title: " Get outside ", time: "15:40", category: "wellness" };
const task = { id: "task", user_id: "owner", date, title: "Walk", completed: false, updated_date: "first" };
let rows;
beforeEach(() => {
  vi.resetAllMocks();
  rows = [];
  me.mockResolvedValue({ id: "owner" });
  tasks.filter.mockImplementation(async query => rows.filter(row =>
    Object.entries(query).every(([field, value]) => row[field] === value)));
  tasks.create.mockImplementation(async payload => {
    const row = { id: "new", ...payload };
    rows.push(row);
    return row;
  });
  tasks.update.mockImplementation(async (id, patch) => {
    const row = rows.find(item => item.id === id);
    Object.assign(row, patch, { updated_date: "second" });
    return row;
  });
  tasks.delete.mockImplementation(async id => {
    rows = rows.filter(row => row.id !== id);
    return { success: true };
  });
});

it("adds the exact dated task once, then toggles and removes only the selected row", async () => {
  rows = [{ ...task }];
  const saved = await createDayTask("owner", date, draft);
  expect(saved).toMatchObject({ ...draft, title: "Get outside", user_id: "owner", date, completed: false });
  expect(tasks.filter).toHaveBeenCalledWith({ user_id: "owner", date, id: "new" }, "-created_date", 2, 0);
  const completed = await changeDayTask("owner", date, { ...saved }, true);
  expect(completed.completed).toBe(true);
  expect(await changeDayTask("owner", date, completed, null)).toBeNull();
  expect(await readDayTasks("owner", date)).toEqual([task]);
  expect(me).toHaveBeenCalledWith({ fresh: true });
});

it("rejects invalid date and unowned, stale or mixed rows before issuing writes", async () => {
  await expect(createDayTask("owner", "2027-02-29", draft)).rejects.toThrow();
  await expect(changeDayTask("owner", date, { ...task, user_id: "other" }, null)).rejects.toThrow();
  rows = [{ ...task, updated_date: "later" }];
  await expect(changeDayTask("owner", date, task, true)).rejects.toThrow();
  tasks.filter.mockResolvedValueOnce([task, { ...task, id: "other", user_id: "other" }]);
  await expect(changeDayTask("owner", date, task, null)).rejects.toThrow();
  expect(tasks.create).not.toHaveBeenCalled();
  expect(tasks.update).not.toHaveBeenCalled();
  expect(tasks.delete).not.toHaveBeenCalled();
});

it.each([
  { error: true }, { partial: true }, { success: false }, { ok: false }, { truncated: true }, { failed: true },
])("rejects failed or partial task lists and individual rows %j", async failure => {
  tasks.filter.mockResolvedValueOnce(Object.assign([], failure));
  await expect(readDayTasks("owner", date)).rejects.toThrow();
  tasks.filter.mockResolvedValueOnce([{ ...task, ...failure }]);
  await expect(readDayTasks("owner", date)).rejects.toThrow();
});

it("recovers a lost add acknowledgement by exact created_at without another write", async () => {
  tasks.create.mockImplementationOnce(async payload => {
    rows.push({ ...payload, id: "lost" });
    throw new Error("Lost response");
  });
  await expect(createDayTask("owner", date, draft)).rejects.toThrow();
  expect((await createDayTask("owner", date, draft)).id).toBe("lost");
  expect(tasks.create).toHaveBeenCalledTimes(1);
});

it("retains the original operation on an unconfirmed toggle or removal and verifies upon retry", async () => {
  rows = [{ ...task }];
  tasks.update.mockImplementationOnce(async (id, patch) => {
    Object.assign(rows[0], patch);
    return { error: true };
  });
  await expect(changeDayTask("owner", date, task, true)).rejects.toThrow();
  const confirmed = await changeDayTask("owner", date, task, true);
  tasks.delete.mockImplementationOnce(async () => {
    rows = [];
    tasks.filter.mockRejectedValueOnce(new Error("Offline"));
  });
  await expect(changeDayTask("owner", date, confirmed, null)).rejects.toThrow();
  expect(await changeDayTask("owner", date, confirmed, null)).toBeNull();
  expect(tasks.update).toHaveBeenCalledTimes(1);
  expect(tasks.delete).toHaveBeenCalledTimes(1);
});

it("checks ownership again before returning a late read or writing to a closed day", async () => {
  rows = [{ ...task }];
  me.mockResolvedValueOnce({ id: "owner" }).mockResolvedValueOnce({ id: "other" });
  await expect(readDayTasks("owner", date)).rejects.toThrow();
  let active = true;
  tasks.filter.mockImplementationOnce(async () => { active = false; return rows; });
  await expect(changeDayTask("owner", date, task, null, () => active)).rejects.toThrow();
  expect(tasks.delete).not.toHaveBeenCalled();
});
