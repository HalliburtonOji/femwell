import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { submitReport } from "./communityReport";
import EventsTogether from "./EventsTogether";
import MentorshipView from "./MentorshipView";
import MultiplayerArcade from "./MultiplayerArcade";
import LibraryTogether from "./LibraryTogether";
import { CommunitySafetyContext } from "./CommunitySafetyContext";
import { confirmAdult } from "@/components/safety/ageAssurance";

const api = vi.hoisted(() => ({
  me: vi.fn(), invoke: vi.fn(), events: vi.fn(), pod: vi.fn(), buddies: vi.fn(), shelf: vi.fn(),
}));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.me },
    functions: { invoke: api.invoke },
    entities: {
      EventRSVP: { filter: async () => [] },
      SavedItems: { filter: async () => [] },
      ConnectionPref: { filter: async () => [] },
      EventsItems: { list: api.events },
      EventPod: { filter: api.pod },
      BuddyRead: { filter: api.buddies },
    },
  },
}));
vi.mock("./communityAnon", async original => ({
  ...await original(),
  communityHash: async () => "my-hash",
  communitySecret: () => "fixture",
}));
vi.mock("./bookClubConfig", () => ({ loadBookClubPick: async () => null, clubReached: () => -1 }));
vi.mock("./bookshelf", async original => ({
  ...await original(), loadShelf: api.shelf, readLocal: () => [],
}));

const user = { id: "owner" };
const receipt = { ok: true, confirmed: true, reported: true, target_id: "target" };
const match = {
  id: "target", game: "tictactoe", board: "000000000", status: "active",
  iAm: "a", myTurn: true, opponent_alias: "Quiet Fern",
};
const note = { id: "target", hidden: false, author_hash: "friend", alias: "Quiet Fern", note: "Original note" };
const button = name => screen.getByRole("button", { name });
const click = name => fireEvent.click(button(name));

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  api.me.mockResolvedValue(user);
  api.events.mockResolvedValue([{ id: "event", title: "A local gathering" }]);
  api.pod.mockResolvedValue([{ ...note, event_id: "event" }]);
  api.buddies.mockResolvedValue([{ ...note, book_key: "book" }]);
  api.shelf.mockResolvedValue([{ key: "book", title: "A book", status: "reading" }]);
  api.invoke.mockImplementation(async (_, { action }) => {
    const responses = {
      "mentor.mine": { ok: true, pair: { id: "target", my_role: "mentor", status: "active" } },
      "game.mine": { ok: true, matches: [match] },
      "game.state": { ok: true, match },
      "game.chat": { ok: true, conversation_id: "target", other_hash: "friend" },
      "dm.messages": { ok: true, conversation: { id: "target", status: "active", other_hash: "friend" }, messages: [] },
      "game.forfeit": { ok: true },
    };
    return { data: responses[action] ?? { ...receipt, confirmed: false } };
  });
});

it.each([
  { ok: false }, { reported: false }, { confirmed: false }, { confirmed: 1 },
  { target_id: "other" }, { target_id: undefined }, { error: "Failed" }, { success: false },
])("rejects an incomplete or contradictory receipt %o", async override => {
  await expect(submitReport(user, "post", "target", async () => ({ ...receipt, ...override }))).rejects.toThrow();
});

it("shares an in-flight report, verifies the owner again and permits a retry", async () => {
  let finish;
  const send = vi.fn(() => new Promise(resolve => { finish = resolve; }));
  const first = submitReport(user, "post", "target", send);
  const second = submitReport(user, "post", "target", send);
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  api.me.mockResolvedValueOnce({ id: "other" });
  finish(receipt);
  await expect(first).rejects.toThrow("Account changed");
  await expect(second).rejects.toThrow("Account changed");
  await expect(submitReport(user, "post", "target", send)).resolves.toEqual(receipt);
  expect(send).toHaveBeenCalledTimes(1);
});

it("keeps a timed-out request shared while the original network call is still pending", async () => {
  vi.useFakeTimers();
  try {
    let finish;
    const send = vi.fn(() => new Promise(resolve => { finish = resolve; }));
    const timeout = expect(submitReport(user, "post", "target", send)).rejects.toThrow("Report timed out");
    await vi.advanceTimersByTimeAsync(18000);
    await timeout;
    const retry = submitReport(user, "post", "target", send);
    expect(send).toHaveBeenCalledTimes(1);
    finish(receipt);
    await expect(retry).resolves.toEqual(receipt);
  } finally {
    vi.useRealTimers();
  }
});

it("reuses a late receipt only for the same account, report type and target", async () => {
  vi.useFakeTimers();
  try {
    let finish;
    const send = vi.fn(() => new Promise(resolve => { finish = resolve; }));
    const timeout = expect(submitReport(user, "post", "target", send)).rejects.toThrow("Report timed out");
    await vi.advanceTimersByTimeAsync(18000);
    await timeout;
    finish(receipt);
    await vi.advanceTimersByTimeAsync(1);

    const other = { id: "other" };
    api.me.mockResolvedValue(other);
    const submitOther = vi.fn(async () => receipt);
    await expect(submitReport(other, "post", "target", submitOther)).resolves.toEqual(receipt);
    expect(submitOther).toHaveBeenCalledTimes(1);
    await expect(submitReport(user, "post", "target", send)).rejects.toThrow("Account changed");

    api.me.mockResolvedValue(user);
    await expect(submitReport(user, "comment", "target", submitOther)).resolves.toEqual(receipt);
    expect(submitOther).toHaveBeenCalledTimes(2);
    await expect(submitReport(user, "post", "target", send)).resolves.toEqual(receipt);
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps the mentorship pairing and offers retry after an unconfirmed report", async () => {
  render(<MentorshipView user={user} />);
  fireEvent.click(await screen.findByRole("button", { name: "Report" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/confirm your report/);
  expect(button("End pairing")).toBeVisible();
  api.invoke.mockResolvedValueOnce({ data: receipt });
  click("Report");
  expect(await screen.findByText("Your report request was received.")).toBeVisible();
});

it("does not forfeit a match until the selected match report is confirmed", async () => {
  render(<MultiplayerArcade user={user} />);
  fireEvent.click(await screen.findByRole("button", { name: /your turn/i }));
  fireEvent.click(await screen.findByRole("button", { name: "Match options" }));
  click("Report & leave");
  expect(await screen.findByRole("alert")).toHaveTextContent(/confirm your report/);
  expect(button("cell 0")).toBeVisible();
  expect(api.invoke).not.toHaveBeenCalledWith("createCommunityPost", expect.objectContaining({ action: "game.forfeit" }));
  api.invoke.mockResolvedValueOnce({ data: receipt });
  click("Try again");
  expect(await screen.findByRole("button", { name: "Play someone" })).toBeVisible();
  expect(api.invoke).toHaveBeenCalledWith("createCommunityPost", expect.objectContaining({ action: "game.forfeit", match_id: "target" }));
});

it("retries only leaving the match if its report was already confirmed", async () => {
  render(<MultiplayerArcade user={user} />);
  fireEvent.click(await screen.findByRole("button", { name: /your turn/i }));
  fireEvent.click(await screen.findByRole("button", { name: "Match options" }));
  api.invoke.mockResolvedValueOnce({ data: receipt }).mockRejectedValueOnce(new Error("Offline"));
  click("Report & leave");
  expect(await screen.findByRole("alert")).toHaveTextContent(/report was received.*left the match/);
  click("Try again");
  expect(await screen.findByRole("button", { name: "Play someone" })).toBeVisible();
  expect(api.invoke.mock.calls.filter(([, payload]) => payload.action === "game.report")).toHaveLength(1);
  expect(api.invoke.mock.calls.filter(([, payload]) => payload.action === "game.forfeit")).toHaveLength(2);
});

it("retains the game chat on rejection and sends only one report while pending", async () => {
  confirmAdult(user.id);
  render(<CommunitySafetyContext.Provider value={{ ownerId: user.id, ready: true, blocked: new Set() }}>
    <MultiplayerArcade user={user} />
  </CommunitySafetyContext.Provider>);
  fireEvent.click(await screen.findByRole("button", { name: /your turn/i }));
  fireEvent.click(await screen.findByRole("button", { name: "Open existing chat" }));
  fireEvent.click(await screen.findByRole("button", { name: "Chat options" }));
  click("Report");
  expect(await screen.findByRole("status")).toHaveTextContent(/confirm your report/);
  click("Chat options");
  let finish;
  api.invoke.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  click("Report");
  expect(button("Chat options")).toBeDisabled();
  await waitFor(() => expect(api.invoke).toHaveBeenCalledWith("createCommunityPost", expect.objectContaining({ action: "dm.report", conversation_id: "target" })));
  await act(async () => finish({ data: receipt }));
  expect(await screen.findByRole("status")).toHaveTextContent(/report was received/);
  expect(api.invoke.mock.calls.filter(([, payload]) => payload.action === "dm.report")).toHaveLength(2);
});

it("does not show a different opponent’s messages after a mismatched chat receipt", async () => {
  confirmAdult(user.id);
  render(<CommunitySafetyContext.Provider value={{ ownerId: user.id, ready: true, blocked: new Set() }}>
    <MultiplayerArcade user={user} />
  </CommunitySafetyContext.Provider>);
  fireEvent.click(await screen.findByRole("button", { name: /your turn/i }));
  await screen.findByRole("button", { name: "Open existing chat" });
  api.invoke.mockResolvedValueOnce({ data: { ok: true, conversation_id: "target", other_hash: "friend" } })
    .mockResolvedValueOnce({ data: { ok: true, conversation: { id: "target", status: "active", other_hash: "other" },
      messages: [{ id: "private", sender_hash: "other", body: "A separate chat" }] } });
  click("Open existing chat");
  expect(await screen.findByRole("alert")).toHaveTextContent(/confirm access/);
  expect(screen.queryByText("A separate chat")).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("leaves preset emotes active when an unaccepted game chat cannot open", async () => {
  confirmAdult(user.id);
  render(<CommunitySafetyContext.Provider value={{ ownerId: user.id, ready: true, blocked: new Set() }}>
    <MultiplayerArcade user={user} />
  </CommunitySafetyContext.Provider>);
  fireEvent.click(await screen.findByRole("button", { name: /your turn/i }));
  await screen.findByRole("button", { name: "Open existing chat" });
  api.invoke.mockResolvedValueOnce({ data: { ok: false, blocked: true } });
  click("Open existing chat");
  expect(await screen.findByRole("status")).toHaveTextContent(/accepted conversations/);
  expect(screen.queryByRole("textbox")).toBeNull();
  click("Close");
  expect(await screen.findByRole("button", { name: "Good move" })).toBeEnabled();
});

it.each(["pod", "buddy"])("retains the original %s note and reports only after confirmation", async kind => {
  if (kind === "pod") {
    render(
      <CommunitySafetyContext.Provider value={{ ownerId: user.id, ready: true, blocked: new Set() }}>
        <EventsTogether user={user} />
      </CommunitySafetyContext.Provider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Go together" }));
  } else {
    render(
      <MemoryRouter>
        <CommunitySafetyContext.Provider value={{ ownerId: user.id, ready: true, blocked: new Set() }}>
          <LibraryTogether user={user} />
        </CommunitySafetyContext.Provider>
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Buddy read" }));
  }
  fireEvent.click(await screen.findByRole("button", { name: "Report" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/confirm your report/);
  expect(screen.getByText("Original note")).toBeVisible();
  api.invoke.mockResolvedValueOnce({ data: receipt });
  click(/^(Retry report|Report)$/);
  if (kind === "buddy") {
    expect(await screen.findByText(/Your report was saved/)).toBeVisible();
    expect(screen.queryByText("Original note")).toBeNull();
  } else {
    expect(await screen.findByRole("button", { name: "Reported" })).toBeDisabled();
  }
  expect(api.invoke).toHaveBeenCalledWith("createCommunityPost", {
    user_id: "owner", action: "note.report", note_kind: kind, row_id: "target",
  });
});
