import { beforeEach, describe, expect, it, vi } from "vitest";
import { isShared, loadShareTier, optIntoSharedGarden, optOutOfSharedGarden } from "./companionShare";

const api = vi.hoisted(() => ({
  me: vi.fn(), filter: vi.fn(), update: vi.fn(), create: vi.fn(),
}));
vi.mock("@/api/base44Client", () => ({
  base44: { auth: { me: api.me }, entities: { CompanionShare: api } },
}));
vi.mock("@/components/community/communityAnon", () => ({
  communityHash: async owner => `fixture-${owner}`,
}));

beforeEach(() => {
  vi.resetAllMocks();
  api.me.mockResolvedValue({ id: "one" });
  api.filter.mockResolvedValue([]);
});

describe("Garden sharing", () => {
  it("keeps visibility and withdrawal scoped to the current account", async () => {
    const row = { id: "bloom", author_hash: "fixture-one", opted_in: true, display_name: "Iris" };
    api.filter.mockResolvedValue([row]);
    expect(await loadShareTier("one")).toBe("named");
    api.me.mockResolvedValue({ id: "two" });
    expect(isShared("two")).toBe(false);
    await expect(optOutOfSharedGarden("one")).rejects.toThrow();
    await expect(optOutOfSharedGarden("two")).rejects.toThrow();
    expect(api.update).not.toHaveBeenCalled();
    api.me.mockResolvedValue({ id: "one" });
    api.update.mockImplementation(async (id, patch) => Object.assign(row, patch));
    expect(await optOutOfSharedGarden("one")).toBe("veiled");
    expect(api.update).toHaveBeenCalledWith("bloom", { opted_in: false, display_name: "" });
    expect(isShared("one")).toBe(false);
  });

  it("keeps the flower private until the server confirms sharing", async () => {
    const snap = { display_name: "Iris", email: "private@example.test", form_key: "rose" };
    await loadShareTier("one");
    api.create.mockRejectedValueOnce(new Error("Offline"));
    await expect(optIntoSharedGarden("one", snap, false)).rejects.toThrow();
    await expect(optIntoSharedGarden("one", snap, false)).rejects.toThrow();
    expect(isShared("one")).toBe(false);
    api.create.mockImplementation(async body => api.filter.mockResolvedValue([{ ...body, id: "bloom" }]));
    expect(await optIntoSharedGarden("one", snap, false)).toBe("my-flower");
    expect(api.create.mock.lastCall[0]).toEqual({
      author_hash: "fixture-one", form_key: "rose", stage_key: "seed", accent: "#A8893F",
      season: "spring", display_name: "", opted_in: true,
    });
  });

  it("stops before writing if visibility is unavailable or the account changes", async () => {
    api.filter.mockRejectedValueOnce(new Error("Unavailable"));
    await expect(optIntoSharedGarden("one", {}, false)).rejects.toThrow();
    api.me.mockResolvedValueOnce({ id: "one" }).mockResolvedValueOnce({ id: "two" });
    await expect(optIntoSharedGarden("one", {}, false)).rejects.toThrow();
    expect(api.create).not.toHaveBeenCalled();
  });
});
