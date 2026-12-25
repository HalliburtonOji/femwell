import { beforeEach, expect, it, vi } from "vitest";
import { buddiesFor, joinBuddyRead, reportBuddy } from "./libraryExtras";

const api = vi.hoisted(() => ({ filter: vi.fn(), invoke: vi.fn(), owner: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: { entities: { BuddyRead: { filter: api.filter } }, functions: { invoke: api.invoke } },
}));
vi.mock("./communityRooms", () => ({
  checkCommunityOwner: api.owner, communityAuthor: async id => "hash-" + id,
}));

const user = { id: "alice" };
const alias = { hash: "hash-alice" };
const row = { id: "buddy", book_key: "g:105", hidden: false, author_hash: alias.hash, note: "[20%] First chapter" };
const join = receipt => joinBuddyRead(user, row.book_key, "Persuasion", alias, "First chapter", 20, receipt);
const read = () => buddiesFor(row.book_key, user.id);

beforeEach(() => {
  vi.resetAllMocks();
  api.invoke.mockResolvedValue({ data: { ok: true, row } });
  api.filter.mockResolvedValue([row]);
});

it.each(["partial", "failed", "partialFailure", "truncated", "has_more", "hasMore"])(
  "rejects %s pages and rows before exposing or confirming buddy entries", async flag => {
    for (const page of [Object.assign([row], { [flag]: true }), [{ ...row, [flag]: true }]]) {
      api.filter.mockResolvedValue(page);
      await expect(read()).rejects.toThrow(/unavailable/);
      const result = await join();
      expect(result).toMatchObject({ error: true, receipt: { id: row.id, held: false } });
      api.filter.mockResolvedValue([row]);
      await expect(join(result.receipt)).resolves.toMatchObject({ ok: true, row });
    }
    expect(api.invoke).toHaveBeenCalledTimes(2);
  },
);

it.each([
  { failed: true, data: { ok: true, row } },
  { data: { ok: true, partial: true, row } },
  { data: { ok: true, row: { ...row, failed: true } } },
  { data: { ok: true, confirmed: false, row } },
  { data: { ok: true, row: { ...row, saved: false } } },
  { data: { ok: true, status: "error", row } },
])("preserves a retry identity after a flagged acknowledgement", async reply => {
  api.invoke.mockResolvedValue(reply);
  const result = await join();
  expect(result.error).toBe(true);
  expect(api.filter).not.toHaveBeenCalled();
  await expect(join(result.receipt)).resolves.toMatchObject({ ok: true, row });
  expect(api.invoke).toHaveBeenCalledOnce();
});

it("keeps held notes private while confirming a verified join", async () => {
  const held = { ...row, note: "" };
  api.invoke.mockResolvedValue({ data: { ok: true, row: held, note_held: true } });
  api.filter.mockResolvedValue([held]);
  await expect(join()).resolves.toMatchObject({ ok: true, row: held, note_held: true });
});

it("rejects duplicate buddy IDs, incomplete replies and wrong receipt ownership", async () => {
  api.filter.mockResolvedValue([row, row]);
  await expect(read()).rejects.toThrow(/unavailable/);
  api.filter.mockResolvedValue(Array(1));
  await expect(read()).rejects.toThrow(/unavailable/);
  api.filter.mockResolvedValue(Object.assign([], { saved: false }));
  await expect(read()).rejects.toThrow(/unavailable/);
  api.filter.mockResolvedValue(Object.assign([], { total: 1 }));
  await expect(read()).rejects.toThrow(/unavailable/);
  api.filter.mockResolvedValue([{ ...row, author_hash: "other" }]);
  expect((await join()).error).toBe(true);
  api.filter.mockResolvedValue([]);
  await expect(read()).resolves.toEqual([]);
});

it("never confirms a report when its outer reply failed", async () => {
  api.invoke.mockResolvedValue({ failed: true, data: { ok: true, reported: true, confirmed: true, target_id: row.id } });
  await expect(reportBuddy(user, row.id)).resolves.toEqual({ error: true });
});
