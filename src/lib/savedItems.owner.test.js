import { beforeEach, describe, expect, it, vi } from "vitest";
import { findSavedItem, removeSavedItem, saveItem, toggleSavedItem } from "./savedItems";

const mock = vi.hoisted(() => ({ owner: "a", rows: [], me: vi.fn(), filter: vi.fn(), create: vi.fn(), remove: vi.fn() }));
vi.mock("@/api/base44Client", () => ({ base44: {
  auth: { me: mock.me },
  entities: { SavedItems: { filter: mock.filter, create: mock.create, delete: mock.remove } },
} }));

const row = (owner, id = `keep-${owner}`) => ({ id, user_id: owner, item_type: "LIFESTYLE", item_id: "sky-lesson:earthshine:v1" });

beforeEach(() => {
  mock.owner = "a";
  mock.rows = [row("a"), row("b")];
  mock.me.mockReset().mockImplementation(async () => ({ id: mock.owner }));
  mock.filter.mockReset().mockImplementation(async ({ user_id, item_type, item_id }, _sort, limit, skip = 0) =>
    mock.rows.filter(item => item.user_id === user_id && item.item_type === item_type && item.item_id === item_id).slice(skip, limit ? skip + limit : undefined));
  mock.create.mockReset().mockImplementation(async item => {
    const created = { id: "new", ...item };
    mock.rows.push(created);
    return created;
  });
  mock.remove.mockReset().mockImplementation(async id => { mock.rows = mock.rows.filter(item => item.id !== id); });
});

describe("an expected owner's saved collection", () => {
  it.each([
    { partial: true }, { failed: true }, { success: false }, { ok: false },
    { confirmed: false }, { saved: false }, { status: "partial" },
  ])("rejects incomplete authority %o", async failure => {
    mock.filter.mockResolvedValueOnce(Object.assign([], failure));
    await expect(saveItem({ itemType: "LIFESTYLE", itemId: row("a").item_id, expectedOwnerId: "a" })).rejects.toThrow();
    expect(mock.create).not.toHaveBeenCalled();
    mock.me.mockResolvedValueOnce({ id: "a", ...failure });
    await expect(removeSavedItem("LIFESTYLE", row("a").item_id, "a")).rejects.toThrow();
    expect(mock.remove).not.toHaveBeenCalled();
  });
  it("refuses a stale mounted owner before it touches the current account", async () => {
    mock.owner = "b";
    await expect(removeSavedItem("LIFESTYLE", row("a").item_id, "a")).rejects.toThrow("account changed");
    await expect(saveItem({ itemType: "LIFESTYLE", itemId: row("a").item_id, title: "Earthshine", expectedOwnerId: "a" })).rejects.toThrow("account changed");
    expect(mock.filter).not.toHaveBeenCalled();
    expect(mock.remove).not.toHaveBeenCalled();
    expect(mock.create).not.toHaveBeenCalled();
    expect(mock.rows).toHaveLength(2);
  });

  it("stops before deletion if the account changes during the matching lookup", async () => {
    mock.filter.mockImplementationOnce(async () => { mock.owner = "b"; return [row("a")]; });
    await expect(removeSavedItem("LIFESTYLE", row("a").item_id, "a")).rejects.toThrow("account changed");
    expect(mock.remove).not.toHaveBeenCalled();
    expect(mock.rows).toHaveLength(2);
  });

  it("removes only the expected exact row and confirms its absence", async () => {
    const removed = await removeSavedItem("LIFESTYLE", row("a").item_id, "a");
    expect(removed?.id).toBe("keep-a");
    expect(mock.rows.map(item => item.id)).toEqual(["keep-b"]);
    expect(await removeSavedItem("LIFESTYLE", row("a").item_id, "a")).toBeNull();
  });

  it("does not create a keep after the account changes during duplicate lookup", async () => {
    mock.rows = [];
    mock.filter.mockImplementationOnce(async () => { mock.owner = "b"; return []; });
    await expect(saveItem({ itemType: "LIFESTYLE", itemId: row("a").item_id, title: "Earthshine", expectedOwnerId: "a" })).rejects.toThrow("account changed");
    expect(mock.create).not.toHaveBeenCalled();
  });
});

describe("confirmed event saves", () => {
  const event = {
    itemType: "EVENT", itemId: "event-1", expectedOwnerId: "a",
    title: "Book club", meta: { route: "/Events?event=event-1" },
  };

  it("shares simultaneous submissions and verifies the persisted route", async () => {
    const [first, second] = await Promise.all([saveItem(event), saveItem(event)]);
    expect(mock.create).toHaveBeenCalledTimes(1);
    expect(first).toEqual(second);
    expect(JSON.parse(first.meta_json)).toEqual(event.meta);
    expect(mock.filter).toHaveBeenCalledTimes(2);
    expect(mock.me).toHaveBeenLastCalledWith({ fresh: true });
  });

  it("shares a timed-out write until the underlying request settles", async () => {
    vi.useFakeTimers();
    try {
      let finish;
      mock.create.mockImplementationOnce(data => new Promise(resolve => {
        finish = () => {
          const created = { id: "late", ...data };
          mock.rows.push(created);
          resolve(created);
        };
      }));
      const expired = expect(saveItem(event)).rejects.toThrow("timed out");
      await vi.advanceTimersByTimeAsync(18000);
      await expired;
      const retry = saveItem(event);
      await expect(removeSavedItem("EVENT", event.itemId, "a")).rejects.toThrow("still pending");
      finish();
      expect(await retry).toMatchObject({ id: "late" });
      expect(mock.create).toHaveBeenCalledTimes(1);
      expect(mock.remove).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects matching IDs with different saved metadata", async () => {
    mock.filter.mockResolvedValueOnce([]).mockImplementationOnce(async () => [{
      ...mock.rows.find(item => item.id === "new"), meta_json: JSON.stringify({ route: "/Events?event=other" }),
    }]);
    await expect(saveItem(event)).rejects.toThrow("Save unconfirmed");
  });

  it.each(["user_id", "item_id", "item_type", "id"])("rejects a mismatched %s receipt", async field => {
    mock.create.mockImplementationOnce(async data => ({ id: "new", ...data, [field]: null }));
    await expect(saveItem(event)).rejects.toThrow("receipt mismatch");
  });

  it("does not claim a save with no matching read-back and retries without duplicating it", async () => {
    mock.filter.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    await expect(saveItem(event)).rejects.toThrow("Save unconfirmed");
    expect(await saveItem(event)).toMatchObject({ id: "new" });
    expect(mock.create).toHaveBeenCalledTimes(1);
  });

  it("rejects an unrelated row and never deletes or creates on the wrong account", async () => {
    mock.filter.mockResolvedValue([row("b")]);
    await expect(findSavedItem("EVENT", "event-1", "a")).rejects.toThrow();
    await expect(saveItem(event)).rejects.toThrow();
    await expect(removeSavedItem("EVENT", "event-1", "a")).rejects.toThrow();
    expect(mock.remove).not.toHaveBeenCalled();
    expect(mock.create).not.toHaveBeenCalled();
  });

  it("removes every matching duplicate and leaves other accounts untouched", async () => {
    const first = await saveItem(event);
    mock.rows.push({ ...first, id: "duplicate" }, { ...first, id: "other", user_id: "b" });
    expect(await toggleSavedItem(event)).toEqual({ saved: false, item: first });
    expect(mock.remove.mock.calls).toEqual([["new"], ["duplicate"]]);
    expect(mock.rows.some(item => item.id === "other")).toBe(true);
  });

  it("rejects a late account switch after the matching read-back", async () => {
    mock.filter.mockResolvedValueOnce([]).mockImplementationOnce(async () => {
      mock.owner = "b";
      return mock.rows.filter(item => item.id === "new");
    });
    await expect(saveItem(event)).rejects.toThrow("account changed");
  });
});
