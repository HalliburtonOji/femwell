import { beforeEach, expect, it, vi } from "vitest";
import { keepMoneyIntention, readMoneyIntentions } from "./moneyIntention";

const api = vi.hoisted(() => ({ me: vi.fn(), filter: vi.fn(), create: vi.fn() }));
vi.mock("@/api/base44Client", () => ({ base44: { auth: { me: api.me }, entities: { Goal: api } } }));
const owner = "member";
const row = { id: "exact", user_id: owner, title: "A gentle intention", domain: "Money" };
const save = (title = row.title) => keepMoneyIntention(owner, title, "#8FAF8F", () => true);

beforeEach(() => {
  vi.resetAllMocks();
  api.me.mockResolvedValue({ id: owner });
  api.filter.mockResolvedValue([]);
  api.create.mockResolvedValue(row);
});

it.each([{ partial: true }, { failed: true }, { success: false }, { ok: false }])("rejects an incomplete list and any affected rows %o", async flags => {
  api.filter.mockResolvedValueOnce(Object.assign([], flags));
  await expect(save()).rejects.toThrow();
  api.filter.mockResolvedValueOnce([{ ...row, ...flags }]);
  await expect(readMoneyIntentions(owner, () => true)).rejects.toThrow();
  expect(api.create).not.toHaveBeenCalled();
});

it("never creates again after losing the receipt and confirms only a matching ID", async () => {
  api.filter.mockResolvedValueOnce([]).mockResolvedValueOnce([{ ...row, partial: true }]);
  await expect(save()).rejects.toThrow();
  api.filter.mockResolvedValue([{ ...row, id: "wrong" }]);
  await expect(save()).rejects.toThrow();
  api.filter.mockResolvedValue([row]);
  expect(await save()).toEqual(row);
  expect(api.create).toHaveBeenCalledOnce();
});

it("requires a complete read after a flagged create and keeps the pending key owner-scoped", async () => {
  api.create.mockResolvedValueOnce({ ...row, failed: true });
  await expect(save()).rejects.toThrow();
  await expect(save()).rejects.toThrow();
  expect(api.create).toHaveBeenCalledOnce();
  api.filter.mockResolvedValue([row]);
  expect(await save()).toEqual(row);
  expect(api.create).toHaveBeenCalledOnce();
});

it("does not overwrite or accept duplicate or unrelated goals", async () => {
  for (const rows of [[row, { ...row, id: "second" }], [{ ...row, user_id: "foreign" }],
    [{ ...row, domain: "Health" }], [{ ...row, title: "Other" }]]) {
    api.filter.mockResolvedValueOnce(rows);
    await expect(save()).rejects.toThrow();
  }
  expect(api.create).not.toHaveBeenCalled();
});
