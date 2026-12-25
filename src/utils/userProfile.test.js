import { expect, it, vi } from "vitest";
import { readProfileRows } from "./userProfile";

const filter = vi.hoisted(() => vi.fn());
vi.mock("@/api/base44Client", () => ({ base44: { entities: { UserProfile: { filter } } } }));

it("shares only simultaneous reads for the same owner, then refreshes", async () => {
  filter.mockImplementation(async ({ user_id }) => [{ user_id }]);
  const results = await Promise.all([readProfileRows("one"), readProfileRows("one"), readProfileRows("two")]);
  expect(results).toEqual([[{ user_id: "one" }], [{ user_id: "one" }], [{ user_id: "two" }]]);
  expect(filter).toHaveBeenCalledTimes(2);
  await readProfileRows("one");
  expect(filter).toHaveBeenCalledTimes(3);
});

it("clears a rejected request for the next retry", async () => {
  filter.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([]);
  await expect(readProfileRows("owner")).rejects.toThrow("offline");
  await expect(readProfileRows("owner")).resolves.toEqual([]);
});
