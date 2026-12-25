import { beforeEach, describe, expect, it, vi } from "vitest";
import { queryClientInstance } from "@/lib/query-client";
import { goodLifeCatalogPage, goodLifePublishedCatalog } from "./goodLifeCatalog";

const mock = vi.hoisted(() => ({ filter: vi.fn() }));
vi.mock("@/api/base44Client", () => ({ base44: { entities: { LifestyleItems: { filter: mock.filter } } } }));

beforeEach(() => { queryClientInstance.clear(); mock.filter.mockReset(); vi.useRealTimers(); });

describe("shared Good life published catalogue", () => {
  it("shares the exact 500-row edition across nearby rooms without changing its query", async () => {
    const rows = [{ id: "published", title: "A public story" }];
    mock.filter.mockResolvedValue(rows);
    const [first, second] = await Promise.all([goodLifePublishedCatalog(), goodLifePublishedCatalog()]);
    expect(first).toEqual(rows);
    expect(second).toBe(first);
    expect(await goodLifePublishedCatalog()).toBe(first);
    expect(mock.filter).toHaveBeenCalledExactlyOnceWith({ status: "PUBLISHED" }, "-engagement_score", 500);
  });
  it("shares only public sources across room visits", async () => {
    const publicRow = { id: "public", status: "PUBLISHED", title: "A public story" };
    mock.filter.mockResolvedValue([publicRow, { ...publicRow, id: "hidden", hidden: true },
      { ...publicRow, id: "private", is_private: true }, { ...publicRow, id: "personal", user_id: "somebody" },
      { ...publicRow, id: "partial", partial: true }, { ...publicRow, id: "failed", success: false },
      { ...publicRow, id: "private-uppercase", visibility: "PRIVATE" },
      { ...publicRow, id: "tagged", tags: ["user:somebody"] }, { ...publicRow, id: "malformed", title: null }]);
    expect(await goodLifePublishedCatalog()).toEqual([publicRow]);
    expect(await goodLifePublishedCatalog()).toEqual([publicRow]);
    expect(mock.filter).toHaveBeenCalledOnce();
  });
  it("retries a failed source on the next visit instead of caching an empty shelf", async () => {
    const recovered = { id: "recovered", title: "A public story" };
    mock.filter.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([recovered]);
    await expect(goodLifePublishedCatalog()).rejects.toThrow("offline");
    expect(await goodLifePublishedCatalog()).toEqual([recovered]);
    expect(mock.filter).toHaveBeenCalledTimes(2);
  });
  it("does not cache a partial response or a repeated identity", async () => {
    const item = { id: "one", title: "One" };
    mock.filter.mockResolvedValueOnce(Object.assign([item], { partial: true }))
      .mockResolvedValueOnce([item, item]).mockResolvedValueOnce([item]);
    await expect(goodLifePublishedCatalog()).rejects.toThrow();
    await expect(goodLifePublishedCatalog()).rejects.toThrow();
    expect(await goodLifePublishedCatalog()).toEqual([item]);
    expect(mock.filter).toHaveBeenCalledTimes(3);
  });
  it("counts the original page without retaining private rows in the cache", async () => {
    const rows = Array.from({ length: 500 }, (_, id) => ({ id: String(id), title: "One", hidden: id > 0 }));
    mock.filter.mockResolvedValueOnce(rows);
    expect(await goodLifeCatalogPage()).toEqual({ rows: [rows[0]], count: 500, hasMore: true });
  });
});
