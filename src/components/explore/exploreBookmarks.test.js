import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadExploreBookmarks, saveExploreBookmark } from "./exploreBookmarks";

const api = vi.hoisted(() => ({
  auth: { me: vi.fn() },
  entities: {
    ContentBookmarks: { filter: vi.fn(), delete: vi.fn() },
    SavedItems: { filter: vi.fn(), delete: vi.fn(), create: vi.fn() },
  },
}));
vi.mock("@/api/base44Client", () => ({ base44: api }));

const { ContentBookmarks, SavedItems } = api.entities;
const legacy = (id, content_id, user_id = "a") => ({ id, content_id, user_id });
const saved = (id, item_id, user_id = "a") => ({ id, item_id, user_id, item_type: "CONTENT" });
let owner;
let oldRows;
let newRows;

function mockStore(entity, rows) {
  entity.filter.mockReset().mockImplementation(async (query, _sort, limit, skip) =>
    rows.filter(row => Object.entries(query).every(([key, value]) => row[key] === value))
      .slice(skip, skip + limit));
  entity.delete.mockReset().mockImplementation(async id => {
    const index = rows.findIndex(row => row.id === id);
    if (index >= 0) rows.splice(index, 1);
  });
}

beforeEach(() => {
  owner = "a";
  oldRows = [];
  newRows = [];
  api.auth.me.mockReset().mockImplementation(async () => ({ id: owner }));
  mockStore(ContentBookmarks, oldRows);
  mockStore(SavedItems, newRows);
  SavedItems.create.mockReset().mockImplementation(async item => {
    const row = { ...item, id: "created" };
    newRows.push(row);
    return row;
  });
});

describe("Explore bookmarks", () => {
  it("merges every page from both stores, keeping only this account's content IDs", async () => {
    const expected = new Set();
    for (let index = 0; index < 205; index++) {
      oldRows.push(legacy("old" + index, "article" + index));
      newRows.push(saved("new" + index, "video" + index));
      expected.add("article" + index);
      expected.add("video" + index);
    }
    newRows.push(saved("duplicate", "article1"), saved("foreign", "other", "b"),
      { ...saved("programme", "unrelated"), item_type: "PROGRAM" });
    oldRows.push(legacy("foreign", "private", "b"));
    expect(await loadExploreBookmarks("a")).toEqual(expected);
    expect(api.auth.me).toHaveBeenCalledWith({ fresh: true });
  });

  it("refuses an absent or stale account before any private read", async () => {
    await expect(loadExploreBookmarks("")).rejects.toThrow();
    await expect(saveExploreBookmark("b", "article", true)).rejects.toThrow();
    expect(ContentBookmarks.filter).not.toHaveBeenCalled();
    expect(SavedItems.filter).not.toHaveBeenCalled();
  });

  it("rejects an account change during a read and blocks the write", async () => {
    SavedItems.filter.mockImplementation(async () => {
      owner = "b";
      return [];
    });
    await expect(saveExploreBookmark("a", "article", true)).rejects.toThrow();
    expect(SavedItems.create).not.toHaveBeenCalled();
    owner = "a";
    await expect(loadExploreBookmarks("a")).rejects.toThrow();
  });

  it("rejects failed or malformed pages instead of treating them as empty", async () => {
    ContentBookmarks.filter.mockRejectedValueOnce(new Error("Unavailable"));
    await expect(saveExploreBookmark("a", "article", true)).rejects.toThrow();
    expect(SavedItems.create).not.toHaveBeenCalled();
    SavedItems.filter.mockResolvedValueOnce(null);
    await expect(loadExploreBookmarks("a")).rejects.toThrow();
    const page = Array.from({ length: 100 }, (_, i) => legacy("old" + i, "article" + i));
    ContentBookmarks.filter.mockResolvedValue(page);
    await expect(loadExploreBookmarks("a")).rejects.toThrow();
  });

  it("validates both stores before deleting any rows", async () => {
    oldRows.push(legacy("old", "article"));
    for (const row of [
      saved("foreign", "article", "b"),
      saved("other", "different"),
      { ...saved("programme", "article"), item_type: "PROGRAM" },
      saved("", "article"),
    ]) {
      SavedItems.filter.mockResolvedValueOnce([row]);
      await expect(saveExploreBookmark("a", "article", false)).rejects.toThrow();
    }
    expect(ContentBookmarks.delete).not.toHaveBeenCalled();
    expect(SavedItems.delete).not.toHaveBeenCalled();
  });

  it("recognises a legacy save and serialises repeated saves of a new item", async () => {
    oldRows.push(legacy("old", "article"));
    expect(await saveExploreBookmark("a", "article", true)).toBe(true);
    const item = { id: "new", title: "A walk", summary: "A short guide" };
    expect(await Promise.all([
      saveExploreBookmark("a", item, true),
      saveExploreBookmark("a", item, true),
    ])).toEqual([true, true]);
    expect(SavedItems.create).toHaveBeenCalledTimes(1);
    expect(newRows[0]).toMatchObject({
      user_id: "a", item_type: "CONTENT", item_id: "new",
      title: item.title, preview_text: item.summary,
    });
    expect(JSON.parse(newRows[0].meta_json).route).toBe("/ContentPlayer?id=new");
  });

  it("checks for a completed save before retrying a lost response", async () => {
    SavedItems.create.mockImplementationOnce(async item => {
      newRows.push({ ...item, id: "created" });
      throw new Error("Response lost");
    });
    await expect(saveExploreBookmark("a", "youtube:video", true)).rejects.toThrow();
    expect(await saveExploreBookmark("a", "youtube:video", true)).toBe(true);
    expect(SavedItems.create).toHaveBeenCalledTimes(1);
  });

  it("requires readback for both creation and removal", async () => {
    SavedItems.create.mockResolvedValueOnce(saved("new", "article"));
    await expect(saveExploreBookmark("a", "article", true)).rejects.toThrow();
    newRows.push(saved("new", "article"));
    SavedItems.delete.mockResolvedValueOnce(undefined);
    await expect(saveExploreBookmark("a", "article", false)).rejects.toThrow();
  });

  it("removes every matching duplicate and leaves other accounts and types alone", async () => {
    oldRows.push(legacy("one", "article"), legacy("two", "article"), legacy("other", "article", "b"));
    const unrelated = [saved("foreign", "article", "b"), { ...saved("event", "article"), item_type: "EVENT" }];
    newRows.push(saved("three", "article"), saved("four", "article"), ...unrelated);
    expect(await saveExploreBookmark("a", "article", false)).toBe(false);
    expect(oldRows).toEqual([legacy("other", "article", "b")]);
    expect(newRows).toEqual(unrelated);
  });

  it("stops a partial removal on account change and lets the original owner retry", async () => {
    oldRows.push(legacy("old", "article"));
    newRows.push(saved("new", "article"));
    ContentBookmarks.delete.mockImplementationOnce(async () => {
      oldRows.pop();
      owner = "b";
    });
    await expect(saveExploreBookmark("a", "article", false)).rejects.toThrow();
    expect(SavedItems.delete).not.toHaveBeenCalled();
    owner = "a";
    expect(await saveExploreBookmark("a", "article", false)).toBe(false);
    expect(ContentBookmarks.delete).toHaveBeenCalledTimes(1);
    expect(SavedItems.delete).toHaveBeenCalledTimes(1);
  });
});
