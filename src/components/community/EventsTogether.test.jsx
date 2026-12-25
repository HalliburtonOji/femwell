import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import EventsTogether from "./EventsTogether";
import { CommunitySafetyContext } from "./CommunitySafetyContext";

const api = vi.hoisted(() => ({
  me: vi.fn(), events: vi.fn(), attend: vi.fn(), create: vi.fn(), remove: vi.fn(), pod: vi.fn(),
}));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.me },
    entities: {
      EventsItems: { list: api.events },
      EventRSVP: { filter: api.attend, create: api.create, delete: api.remove },
      SavedItems: { filter: async () => [] },
      EventPod: { filter: api.pod },
    },
  },
}));
vi.mock("./communityAnon", async original => ({ ...await original(), communityHash: async () => "mine" }));

const user = { id: "member" };
const event = { id: "walk", title: "Weekend walk", date: "Weekly", link: "https://example.invalid/tickets" };
let attendance;
beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  attendance = [];
  api.me.mockResolvedValue(user);
  api.events.mockResolvedValue([event]);
  api.attend.mockImplementation(async query => attendance.filter(row =>
    Object.entries(query).every(([field, value]) => row[field] === value)));
  api.create.mockImplementation(async payload => {
    const row = { ...payload, id: "rsvp" };
    attendance.push(row);
    return row;
  });
  api.remove.mockImplementation(async id => { attendance = attendance.filter(row => row.id !== id); });
});

async function open() {
  render(<CommunitySafetyContext.Provider value={{ ownerId: user.id, ready: true, blocked: new Set(["blocked"]) }}>
    <EventsTogether user={user} />
  </CommunitySafetyContext.Provider>);
  const card = within(await screen.findByLabelText(event.title));
  await waitFor(() => expect(card.getByRole("button", { name: "I'm going" })).toBeEnabled());
  return name => card.getByRole("button", { name });
}

it("confirms private attendance against the exact account and event before showing going", async () => {
  const button = await open();
  fireEvent.click(button("I'm going"));
  await waitFor(() => expect(button("You're going")).toBeEnabled());
  expect(api.attend).toHaveBeenLastCalledWith({ user_id: "member", event_id: "walk" }, "-created_date", 200, 0);
  fireEvent.click(button("You're going"));
  await waitFor(() => expect(button("I'm going")).toBeEnabled());
  expect(api.remove).toHaveBeenCalledWith("rsvp");
  expect(attendance).toEqual([]);
});

it("does not mark private attendance on a receipt without matching storage", async () => {
  const button = await open();
  api.create.mockImplementationOnce(async payload => ({ ...payload, id: "ghost" }));
  fireEvent.click(button("I'm going"));
  await screen.findByText(/Couldn't confirm your attendance/);
  await waitFor(() => expect(button("I'm going")).toBeEnabled());
  expect(localStorage.getItem("fw_ev_account:member")).toBeNull();
  fireEvent.click(button("I'm going"));
  await waitFor(() => expect(button("You're going")).toBeEnabled());
  expect(attendance).toHaveLength(1);
});

it("filters blocked members before rendering pod notes and preserves the external ticket warning", async () => {
  const button = await open();
  fireEvent.click(button("Tickets"));
  expect(await screen.findByText(/double-check the organiser/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  api.pod.mockResolvedValue([
    { id: "one", author_hash: "blocked", event_id: "walk", hidden: false, note: "Blocked note" },
    { id: "two", author_hash: "friend", event_id: "walk", hidden: false, note: "Visible note" },
  ]);
  fireEvent.click(button("Go together"));
  await screen.findByText("Visible note");
  expect(screen.queryByText("Blocked note")).toBeNull();
});
