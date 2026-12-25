import React, { useContext, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { base44 } from "@/api/base44Client";
import { confirmAdult } from "@/components/safety/ageAssurance";
import JournalDialog from "@/components/journal/JournalDialog";
import JournalHub from "@/pages/JournalHub";
import { CommunitySafetyContext } from "./CommunitySafetyContext";
import PeerBoundary from "./PeerBoundary";

vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn() },
    entities: {
      ConnectionPref: { filter: vi.fn() },
      JournalEntries: { filter: vi.fn() },
      UserProfile: { filter: vi.fn() },
    },
  },
}));

const prefs = { id: "settings", user_id: "first", blocked_hashes: ["hidden"] };
const read = base44.entities.ConnectionPref.filter;

beforeEach(() => {
  vi.resetAllMocks();
  window.scrollTo = vi.fn();
  localStorage.clear();
  base44.auth.me.mockResolvedValue({ id: "first" });
  read.mockResolvedValue([prefs]);
  base44.entities.UserProfile.filter.mockResolvedValue([]);
  base44.entities.JournalEntries.filter.mockResolvedValue([{
    id: "entry", user_id: "first", text: "A private line", card_type: "reflection", session_date: "2026-01-05",
  }]);
});

it("returns from the live Journal sharing gate to the exact chooser action without reading peer settings", async () => {
  render(<MemoryRouter initialEntries={["/Journal?entry=entry"]}><JournalHub /></MemoryRouter>);
  const share = await screen.findByRole("button", { name: "Share or seal…" });
  fireEvent.click(share);
  const opener = screen.getByRole("button", { name: /Share one line/ });
  opener.focus();
  fireEvent.click(opener);
  const gate = screen.getByRole("dialog", { name: /Adults only/ });
  expect(Number(gate.style.zIndex)).toBeGreaterThan(10001);
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  await waitFor(() => expect(opener).toHaveFocus());
  expect(screen.getByRole("button", { name: /Keep it private/ })).toBeVisible();
  expect(read).not.toHaveBeenCalled();
});

function NestedJournal() {
  const [opening, setOpening] = useState(false);
  return (
    <JournalDialog full title="New journal entry" onClose={vi.fn()}>
      <button onClick={() => setOpening(true)}>Share one line</button>
      {opening && (
        <PeerBoundary nested clean ownerId="first" onDecline={() => setOpening(false)}>
          <Room />
        </PeerBoundary>
      )}
    </JournalDialog>
  );
}

it("keeps the age check above the journal editor and returns focus on Escape", async () => {
  render(<NestedJournal />);
  const opener = screen.getByRole("button", { name: "Share one line" });
  opener.focus();
  fireEvent.click(opener);
  const gate = screen.getByRole("dialog", { name: /Adults only/ });
  expect(Number(gate.style.zIndex)).toBeGreaterThan(10001);
  const first = screen.getByRole("button", { name: /18 or over/ });
  const last = screen.getByRole("button", { name: "Not now" });
  last.focus();
  fireEvent.keyDown(last, { key: "Tab" });
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: "Escape" });
  await waitFor(() => expect(opener).toHaveFocus());
  expect(read).not.toHaveBeenCalled();
});

it("keeps the nested recovery above the journal editor and restores its opener on Back", async () => {
  confirmAdult();
  read.mockRejectedValueOnce(new Error("Offline"));
  render(<NestedJournal />);
  const opener = screen.getByRole("button", { name: "Share one line" });
  opener.focus();
  fireEvent.click(opener);
  const failure = await screen.findByRole("dialog", { name: "Community settings" });
  expect(Number(failure.style.zIndex)).toBeGreaterThan(10001);
  expect(await screen.findByRole("alert")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() => expect(opener).toHaveFocus());
});

function Room() {
  const { ownerId, ready, blocked, refresh } = useContext(CommunitySafetyContext);
  return (
    <button type="button" onClick={refresh}>
      {ready && ownerId} · {blocked.has("hidden") ? "filtered" : "open"}
    </button>
  );
}

function Journal() {
  const [show, setShow] = useState(false);
  return (
    <>
      <p>Private entry</p>
      <button onClick={() => setShow(true)}>Open the wall</button>
      {show && (
        <PeerBoundary ownerId="first" onDecline={() => setShow(false)}>
          <Room />
        </PeerBoundary>
      )}
    </>
  );
}

it("leaves the private entry available and makes no peer reads before age confirmation", async () => {
  render(<Journal />);
  fireEvent.click(screen.getByRole("button", { name: "Open the wall" }));
  expect(screen.getByRole("dialog", { name: /Adults only/ })).toBeVisible();
  expect(base44.auth.me).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  expect(screen.getByText("Private entry")).toBeVisible();
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Open the wall" }));
  fireEvent.click(screen.getByRole("button", { name: /18 or over/ }));
  expect(await screen.findByRole("button", { name: "first · filtered" })).toBeVisible();
  expect(read).toHaveBeenCalledWith({ user_id: "first" }, "-created_date", 1);
});

it.each([
  [{ ...prefs, user_id: "another" }],
  [{ ...prefs, blocked_hashes: [null] }],
  [{ ...prefs, error: "offline" }],
  [{ ...prefs, success: false }],
])("withholds every peer child on unverified preferences, then retries", async row => {
  confirmAdult();
  read.mockResolvedValueOnce([row]);
  const child = vi.fn(({ blocked }) => <p>{blocked.has("hidden") ? "filtered" : "open"}</p>);
  render(<PeerBoundary ownerId="first" onDecline={vi.fn()}>{child}</PeerBoundary>);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(child).not.toHaveBeenCalled();
  const retry = screen.getByRole("button", { name: "Try again" });
  expect(retry).toHaveFocus();
  fireEvent.click(retry);
  expect(await screen.findByText("filtered")).toBeVisible();
});

it("requires a fresh account after a delayed read and allows an empty settings result", async () => {
  confirmAdult();
  base44.auth.me.mockResolvedValueOnce({ id: "first" }).mockResolvedValueOnce({ id: "another" });
  render(<PeerBoundary ownerId="first" onDecline={vi.fn()}><Room /></PeerBoundary>);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText(/first ·/)).toBeNull();
  read.mockResolvedValueOnce([]);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("first · open")).toBeVisible();
});

it("drops a late refresh from the former account when the owner changes", async () => {
  confirmAdult();
  const page = ownerId => <PeerBoundary ownerId={ownerId} onDecline={vi.fn()}><Room /></PeerBoundary>;
  const { rerender } = render(page("first"));
  const first = await screen.findByText("first · filtered");
  let finish;
  read.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await act(async () => { fireEvent.click(first); });
  expect(screen.queryByText("first · filtered")).toBeNull();
  base44.auth.me.mockResolvedValue({ id: "second" });
  read.mockResolvedValue([{ ...prefs, user_id: "second", blocked_hashes: [] }]);
  rerender(page("second"));
  expect(await screen.findByText("second · open")).toBeVisible();
  await act(async () => { finish([prefs]); });
  expect(screen.getByText("second · open")).toBeVisible();
  expect(screen.queryByText("first · filtered")).toBeNull();
});
