import { beforeEach, expect, it, vi } from "vitest";
const api = vi.hoisted(() => ({ picks: vi.fn(), checkpoints: vi.fn() }));
vi.mock("@/api/base44Client", () => ({ base44: { entities: { BookClubPick: { filter: api.picks }, ClubCheckpoint: { filter: api.checkpoints } } } }));
import { clubReached, setClubReached, loadBookClubPick, SEED_PICK } from "./bookClubConfig";
import { writeMembership } from "./membershipStorage";
beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); api.picks.mockResolvedValue([]); api.checkpoints.mockResolvedValue([]); });
it("keeps checkpoints monotonic and specific to the owner and exact book", () => {
  localStorage.setItem("fw_club_first", "9");
  expect(clubReached("first", "alice")).toBe(-1);
  expect(setClubReached("first", 0, "alice")).toBe(0);
  expect(setClubReached("first", 3, "alice")).toBe(3);
  expect(setClubReached("first", 1, "alice")).toBe(3);
  expect(clubReached("first", "bob")).toBe(-1);
  expect(clubReached("second", "alice")).toBe(-1);
  expect(clubReached("first", "alice")).toBe(3);
  expect(localStorage.getItem("fw_club_first")).toBe("9");
});
it("keeps unowned, malformed or unconfirmed checkpoints locked", () => {
  expect(setClubReached("first", 1)).toBe(-1);
  expect(setClubReached("first", 1, " ")).toBe(-1);
  expect(setClubReached("first", 1.5, "alice")).toBe(-1);
  expect(setClubReached("a/b", 1, "alice")).toBe(-1);
  for (const value of ["", " ", "1.5", "1e4", "-1", "Infinity", "9007199254740992"]) {
    writeMembership("alice", "checkpoint", "first", value);
    expect(clubReached("first", "alice")).toBe(-1);
  }
  const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Full"); });
  try {
    expect(setClubReached("first", 1, "alice")).toBe(-1);
    expect(clubReached("first", "alice")).toBe(-1);
  } finally {
    spy.mockRestore();
  }
});
it("uses actual live book and only its sorted, unique checkpoints", async () => {
  api.picks.mockResolvedValue([{ pick_key: "persuasion", title: "Persuasion", gutenberg_id: 105, active: true }]);
  api.checkpoints.mockResolvedValue([{ pick_key: "persuasion", index: 2, label: "End" }, { pick_key: "foreign", index: 0, label: "Other book" }, { pick_key: "persuasion", index: 0, label: "Start" }, { pick_key: "persuasion", index: 2, label: "Duplicate" }]);
  const pick = await loadBookClubPick(); expect(pick.title).toBe("Persuasion"); expect(pick.gutenberg_id).toBe("105"); expect(pick.checkpoints.map(cp => cp.label)).toEqual(["Start", "End"]);
});
it("uses authored seed only after a successful empty active query", async () => {
  expect(await loadBookClubPick()).toEqual({ ...SEED_PICK, _origin: "seed" }); expect(api.checkpoints).not.toHaveBeenCalled();
});
it.each(["partial", "failed", "partialFailure", "truncated", "has_more", "hasMore"])(
  "fails closed on %s at both club read boundaries", async flag => {
    const pick = { pick_key: "current", title: "Current book", active: true };
    const checkpoint = { pick_key: "current", index: 0, label: "First part" };
    api.picks.mockResolvedValue(Object.assign([], { [flag]: true }));
    await expect(loadBookClubPick()).rejects.toThrow(/book club/);
    await expect(loadBookClubPick(SEED_PICK.pick_key)).rejects.toThrow(/book club/);
    api.picks.mockResolvedValue([{ ...pick, [flag]: true }]);
    await expect(loadBookClubPick()).rejects.toThrow(/book club/);
    expect(api.checkpoints).not.toHaveBeenCalled();
    api.picks.mockResolvedValue([pick]);
    api.checkpoints.mockResolvedValue(Object.assign([], { [flag]: true }));
    await expect(loadBookClubPick()).rejects.toThrow(/checkpoints/);
    api.checkpoints.mockResolvedValue([checkpoint, { ...checkpoint, index: 1, [flag]: true }]);
    await expect(loadBookClubPick()).rejects.toThrow(/checkpoints/);
  },
);
it("rejects an incomplete page even when it contains a valid book or checkpoint", async () => {
  const pick = { pick_key: "current", title: "Current book" };
  api.picks.mockResolvedValue([pick, pick]);
  await expect(loadBookClubPick()).rejects.toThrow(/book club/);
  api.picks.mockResolvedValue(Array(1));
  await expect(loadBookClubPick()).rejects.toThrow(/book club/);
  api.picks.mockResolvedValue(Object.assign([], { confirmed: false }));
  await expect(loadBookClubPick()).rejects.toThrow(/book club/);
  api.picks.mockResolvedValue(Object.assign([], { status: "partial" }));
  await expect(loadBookClubPick()).rejects.toThrow(/book club/);
  api.picks.mockResolvedValue([pick]);
  api.checkpoints.mockResolvedValue(Array(1));
  await expect(loadBookClubPick()).rejects.toThrow(/checkpoints/);
  api.checkpoints.mockResolvedValue([{ ...pick, index: 0, label: "First", saved: false }]);
  await expect(loadBookClubPick()).rejects.toThrow(/checkpoints/);
  api.checkpoints.mockResolvedValue(Object.assign([], { total: 1 }));
  await expect(loadBookClubPick()).rejects.toThrow(/checkpoints/);
  api.checkpoints.mockResolvedValue([]);
  expect((await loadBookClubPick()).checkpoints).toEqual([]);
});
it("does not borrow the seed checkpoints when live pick has none", async () => {
  api.picks.mockResolvedValue([{ pick_key: "new", title: "New", active: true }]);
  expect((await loadBookClubPick()).checkpoints).toEqual([]);
});
it("rejects pick and checkpoint errors rather than silently substituting another book", async () => {
  api.picks.mockRejectedValueOnce(new Error("offline")); await expect(loadBookClubPick()).rejects.toThrow("offline");
  api.picks.mockResolvedValue([{ pick_key: "new", title: "New", active: true }]); api.checkpoints.mockRejectedValue(new Error("missing")); await expect(loadBookClubPick()).rejects.toThrow("missing");
});
it("rejects malformed active records rather than presenting a misleading seed", async () => {
  api.picks.mockResolvedValue([{id:"invalid",active:true}]); await expect(loadBookClubPick()).rejects.toThrow(/identify/);
});
it("loads an inactive exact pick and only its own checkpoints without an archive scan", async () => {
  api.picks.mockResolvedValue([{ pick_key: "past-read", title: "An earlier book", active: false, gutenberg_id: 105 }]);
  api.checkpoints.mockResolvedValue([{pick_key:"past-read",index:0,label:"Its first part"}]);
  expect((await loadBookClubPick("past-read")).title).toBe("An earlier book");
  expect(api.picks).toHaveBeenCalledExactlyOnceWith({pick_key:"past-read"},"-created_date",1);
  expect(api.checkpoints).toHaveBeenCalledExactlyOnceWith({pick_key:"past-read"},"index",150);
});
it("a missing requested pick stays missing and never substitutes the active or seed book", async () => {
  expect(await loadBookClubPick("removed-pick")).toBeNull();
  expect(api.checkpoints).not.toHaveBeenCalled();
  expect((await loadBookClubPick(SEED_PICK.pick_key)).pick_key).toBe(SEED_PICK.pick_key);
});
it.each(["", "../other", "pick?other", "x".repeat(161)])("invalid exact key %s makes no query", async key => {
  expect(await loadBookClubPick(key)).toBeNull(); expect(api.picks).not.toHaveBeenCalled();
});
it("foreign exact response and failed seed lookup are errors, never successful fallback", async () => {
  api.picks.mockResolvedValue([{pick_key:"current",title:"Other book",active:true}]);
  await expect(loadBookClubPick("past")).rejects.toThrow(/identify/);
  expect(api.checkpoints).not.toHaveBeenCalled();
  api.picks.mockRejectedValue(new Error("offline"));
  await expect(loadBookClubPick(SEED_PICK.pick_key)).rejects.toThrow("offline");
});
