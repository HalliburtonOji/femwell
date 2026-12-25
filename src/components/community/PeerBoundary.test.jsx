import React, { useContext, useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { base44 } from "@/api/base44Client";
import { confirmAdult } from "@/components/safety/ageAssurance";
import { CommunitySafetyContext } from "./CommunitySafetyContext";
import PeerBoundary from "./PeerBoundary";

vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn() },
    entities: { ConnectionPref: { filter: vi.fn() } },
  },
}));

const prefs = { id: "settings", user_id: "first", blocked_hashes: ["hidden"] };
const read = base44.entities.ConnectionPref.filter;

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  base44.auth.me.mockResolvedValue({ id: "first" });
  read.mockResolvedValue([prefs]);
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
