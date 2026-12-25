import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import Events from "./Events";

vi.mock("@/lib/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn() },
    entities: {
      EventsItems: { list: vi.fn(), filter: vi.fn() },
      SavedItems: { filter: vi.fn(), create: vi.fn(), delete: vi.fn() },
    },
  },
}));

const owner = { id: "member" };
const event = {
  id: "walk", title: "A walk in the park", date: "2027-02-02", city: "Bristol",
  tags: ["social"], is_free: true, ticket_platform: "Meetup", link: "https://example.org/walk", verified: true,
};
const talk = {
  id: "talk", title: "A talk online", date: "2027-02-03", is_online: true,
  tags: ["social", "culture"], price: "£7", source_name: "Time Out", link: "https://example.org/talk", verified: false,
};
const saved = { id: "s1", user_id: owner.id, item_type: "EVENT", item_id: event.id };
const store = base44.entities.SavedItems;
const list = base44.entities.EventsItems;
let records;

function open(path = "/Events") {
  const router = createMemoryRouter([
    { path: "/Events", element: <Events /> },
    { path: "/Community", element: <p>Community</p> },
    { path: "/Saved", element: <p>Saved events</p> },
    { path: "/Lifestyle", element: <p>Lifestyle</p> },
  ], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

const button = name => screen.getByRole("button", { name });
const save = () => button("Save " + event.title);
const remove = () => button("Remove from Saved " + event.title);

beforeEach(() => {
  vi.resetAllMocks();
  records = [];
  useAuth.mockReturnValue({ isAuthenticated: true, user: owner });
  base44.auth.me.mockResolvedValue(owner);
  list.list.mockResolvedValue([event, talk]);
  list.filter.mockImplementation(async ({ id }) => [event, talk].filter(item => item.id === id));
  store.filter.mockImplementation(async (scope, sort, limit, skip) =>
    records.filter(row => Object.entries(scope).every(([key, value]) => row[key] === value)).slice(skip, skip + limit));
  store.create.mockImplementation(async data => {
    const row = { ...data, id: "s1" };
    records.push(row);
    return row;
  });
  store.delete.mockImplementation(async id => {
    records = records.filter(row => row.id !== id);
  });
});

describe("Events", () => {
  it("filters explicit drafts and elapsed dates while retaining today and recurring events", async () => {
    const today = new Date().toLocaleDateString("sv-SE");
    list.list.mockResolvedValue([
      { ...event, id: "old", title: "Past", date: "2021-01-21" },
      { ...event, id: "draft", title: "Draft", status: "DRAFT" },
      { ...event, id: "active", title: "On today", date: today },
      { ...event, id: "weekly", title: "Weekly", date: "Weekly · online" },
    ]);
    open();
    await screen.findByText("On today");
    expect(screen.getByText("Weekly")).toBeVisible();
    expect(screen.queryByText("Past")).toBeNull();
    expect(screen.queryByText("Draft")).toBeNull();
  });

  it("does not surface an expired event through a saved exact link", async () => {
    list.filter.mockResolvedValue([{ ...event, date: "12 January 2021" }]);
    open("/Events?event=walk");
    await screen.findByText("This event is no longer available.");
    expect(screen.queryByText(event.title)).toBeNull();
  });

  it("recognises Resident Advisor without matching unrelated words containing ra", async () => {
    list.list.mockResolvedValue([
      { ...event, ticket_platform: "Resident Advisor" },
      { ...talk, ticket_platform: "Travel club" },
    ]);
    open("/Events?platform=RA");
    await screen.findByText(event.title);
    expect(screen.queryByText(talk.title)).toBeNull();
  });

  it("applies each filter immediately and returns to the same discussion entry", async () => {
    const router = open();
    await screen.findByText(event.title);
    fireEvent.change(screen.getByLabelText("Ticket source"), { target: { value: "Time Out" } });
    expect(screen.queryByText(event.title)).toBeNull();
    fireEvent.change(screen.getByLabelText("Topic"), { target: { value: "culture" } });
    fireEvent.click(button("Online events only"));
    fireEvent.click(button("Paid"));
    expect(screen.getByText(talk.title)).toBeVisible();
    fireEvent.click(screen.getByRole("link", { name: "Discuss in Community" }));
    await screen.findByText("Community");
    let settle;
    store.filter.mockImplementationOnce(() => new Promise(resolve => { settle = resolve; }));
    await act(() => router.navigate(-1));
    await screen.findByText(talk.title);
    expect(screen.getByRole("link", { name: "Discuss in Community" })).not.toHaveFocus();
    await act(() => settle([]));
    await waitFor(() => expect(screen.getByRole("link", { name: "Discuss in Community" })).toHaveFocus());
    expect(button("Paid")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Ticket source")).toHaveValue("Time Out");
    expect(screen.getByLabelText("Topic")).toHaveValue("culture");
    expect(button("Online events only")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(button("Free"));
    expect(screen.getByText("No events match these filters.")).toBeVisible();
    fireEvent.click(button("Clear filters"));
    expect(screen.getByText(event.title)).toBeVisible();
    fireEvent.click(button("Back"));
    await screen.findByText("Lifestyle");
    expect(router.state.location.search).toBe("?section=good");
  });

  it("distinguishes a failed catalogue from an empty list and retries in place", async () => {
    list.list.mockRejectedValueOnce(new Error("Offline"));
    open("/Events?price=free");
    await screen.findByRole("alert");
    expect(screen.queryByText("No events listed yet.")).toBeNull();
    fireEvent.click(button("Try again"));
    await screen.findByText(event.title);
    expect(screen.queryByText(talk.title)).toBeNull();
  });

  it("opens only the exact saved event and retains the source when returning", async () => {
    const router = open("/Saved?tab=EVENT");
    await act(() => router.navigate("/Events?event=walk"));
    await screen.findByText(event.title);
    expect(list.list).not.toHaveBeenCalled();
    expect(list.filter).toHaveBeenCalledWith({ id: event.id }, undefined, 1);
    expect(screen.queryByText(talk.title)).toBeNull();
    fireEvent.click(button("Back"));
    await screen.findByText("Saved events");
    expect(router.state.location.search).toBe("?tab=EVENT");
  });

  it("keeps a missing event distinct from a wrong-target response", async () => {
    list.filter.mockResolvedValueOnce([talk]);
    open("/Events?event=missing");
    await screen.findByRole("alert");
    expect(screen.queryByText(talk.title)).toBeNull();
    fireEvent.click(button("Try again"));
    await screen.findByText("This event is no longer available.");
    fireEvent.click(screen.getByRole("link", { name: "Browse all events" }));
    await screen.findByText(talk.title);
  });

  it("retains verification and WhatsApp actions only for valid ticket links", async () => {
    list.list.mockResolvedValue([event, { ...talk, link: "javascript:alert(1)" }]);
    open();
    await screen.findByText("Verified");
    expect(screen.getByText("Link unverified")).toBeVisible();
    expect(screen.getByRole("link", { name: "View event " + event.title })).toHaveAttribute("href", event.link);
    expect(screen.getByRole("link", { name: "Share " + event.title + " on WhatsApp" })).toHaveAttribute(
      "href", "https://wa.me/?text=" + encodeURIComponent(event.title + " " + event.link),
    );
    expect(screen.queryByRole("link", { name: "View event " + talk.title })).toBeNull();
    expect(screen.queryByRole("link", { name: "Share " + talk.title + " on WhatsApp" })).toBeNull();
    expect(screen.getByText("Ticket link unavailable.")).toBeVisible();
  });

  it("confirms save and removal and preserves the exact event destination", async () => {
    open();
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());
    await screen.findByRole("button", { name: "Remove from Saved " + event.title });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ ...saved, title: event.title, preview_text: "2027-02-02 · Bristol · Free" });
    expect(JSON.parse(records[0].meta_json)).toEqual({ route: "/Events?event=walk", url: event.link });
    fireEvent.click(remove());
    await screen.findByRole("button", { name: "Save " + event.title });
    expect(records).toHaveLength(0);
  });

  it("does not acknowledge a rejected save or stale delete and supports retry", async () => {
    store.create.mockRejectedValueOnce(new Error("Offline"));
    open();
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());
    await screen.findByRole("alert");
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());
    await screen.findByRole("button", { name: "Remove from Saved " + event.title });
    store.delete.mockResolvedValueOnce(undefined);
    fireEvent.click(remove());
    await screen.findByRole("alert");
    await waitFor(() => expect(remove()).toBeEnabled());
    fireEvent.click(remove());
    await screen.findByRole("button", { name: "Save " + event.title });
    expect(records).toHaveLength(0);
  });

  it("withholds saved markers after a late account switch and retries", async () => {
    records = [saved];
    base44.auth.me.mockResolvedValueOnce(owner).mockResolvedValueOnce({ id: "new-account" });
    open();
    await screen.findByText("We couldn’t check your saved events.");
    expect(save()).toBeDisabled();
    expect(store.create).not.toHaveBeenCalled();
    fireEvent.click(button("Retry saved events"));
    await screen.findByRole("button", { name: "Remove from Saved " + event.title });
    expect(remove()).toBeEnabled();
  });

  it("blocks repeated taps and clears private markers when the account changes during a write", async () => {
    records = [{ ...saved, item_id: talk.id }];
    open();
    await waitFor(() => expect(save()).toBeEnabled());
    let finish;
    store.create.mockImplementation(data => new Promise(resolve => {
      finish = () => resolve({ ...data, id: "s2" });
    }));
    fireEvent.click(save());
    fireEvent.click(save());
    await waitFor(() => expect(store.create).toHaveBeenCalledTimes(1));
    expect(button("Remove from Saved " + talk.title)).toBeDisabled();
    base44.auth.me.mockResolvedValue({ id: "new-account" });
    await act(() => finish());
    await screen.findByText("We couldn’t check your saved events.");
    expect(save()).toBeDisabled();
    expect(button("Save " + talk.title)).toBeDisabled();
  });

  it("loads saved event IDs beyond the first page", async () => {
    records = Array.from({ length: 100 }, (_, index) => ({ ...saved, id: "r" + index, item_id: "e" + index }));
    records.push(saved);
    open();
    await screen.findByRole("button", { name: "Remove from Saved " + event.title });
    expect(store.filter).toHaveBeenCalledWith({ user_id: owner.id, item_type: "EVENT" }, "-created_date", 100, 100);
  });
});
