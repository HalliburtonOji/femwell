import { beforeEach, expect, it, vi } from "vitest";
import { requireAiConsent } from "./aiConsent";

const api = vi.hoisted(() => ({ me: vi.fn(), filter: vi.fn() }));
vi.mock("@/api/base44Client", () => ({ base44: {
  auth: { me: api.me }, entities: { UserProfile: { filter: api.filter } },
} }));

const profile = { id: "profile", user_id: "owner", consent_ai_processing: true };
beforeEach(() => {
  vi.resetAllMocks();
  api.me.mockResolvedValue({ id: "owner" });
  api.filter.mockResolvedValue([profile]);
});

it("checks the exact current account before and after reading its explicit permission", async () => {
  expect(await requireAiConsent("owner")).toEqual(profile);
  expect(api.filter).toHaveBeenCalledExactlyOnceWith({ user_id: "owner" });
  expect(api.me.mock.calls).toEqual([[{ fresh: true }], [{ fresh: true }]]);
});

it.each([
  ["empty", []],
  ["malformed", null],
  ["wrong account", [{ ...profile, user_id: "other" }]],
  ["missing identifier", [{ ...profile, id: null }]],
  ["repeated identifier", [profile, profile]],
  ["unknown consent", [profile, { id: "old", user_id: "owner" }]],
  ["conflicting consent", [profile, { ...profile, id: "other", consent_ai_processing: false }]],
  ["string consent", [{ ...profile, consent_ai_processing: "true" }]],
  ["failed profile receipt", [{ ...profile, error: "Unavailable" }]],
  ["partial result", Object.assign([profile], { partial: true })],
  ["partially returned row", [{ ...profile, partial: true }]],
  ["unknown page completeness", Array.from({ length: 100 }, (_, i) => ({ ...profile, id: String(i) }))],
])("denies %s", async (_, rows) => {
  api.filter.mockResolvedValue(rows);
  await expect(requireAiConsent("owner")).rejects.toThrow();
});

it("rejects a partial account receipt", async () => {
  api.me.mockResolvedValue({ id: "owner", failed: true });
  await expect(requireAiConsent("owner")).rejects.toThrow("Account unavailable");
  expect(api.filter).not.toHaveBeenCalled();
});

it("rejects a switched account or closed session while checking consent", async () => {
  api.me.mockResolvedValueOnce({ id: "owner" }).mockResolvedValueOnce({ id: "other" });
  await expect(requireAiConsent("owner")).rejects.toThrow("Account changed");
  const active = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(true).mockReturnValueOnce(false);
  await expect(requireAiConsent("owner", active)).rejects.toThrow("Account changed");
});
