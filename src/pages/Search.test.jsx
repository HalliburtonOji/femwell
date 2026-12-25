import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import Search from "./Search";
import ExploreDemo from "./ExploreDemo";

vi.mock("@/lib/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn() },
    entities: {
      ContentItems: { list: vi.fn() },
      JournalEntries: { filter: vi.fn() },
      SymptomLogs: { filter: vi.fn() },
      MealLog: { filter: vi.fn() },
      PersonalTasks: { filter: vi.fn() },
    },
  },
}));

const sources = [
  {
    entity: "JournalEntries", kind: "journal", label: "Journal", path: "/Journal",
    dateField: "session_date", field: "text", title: "Walk in the rain",
  },
  {
    entity: "SymptomLogs", kind: "symptoms", label: "Symptoms", path: "/Track",
    dateField: "date", field: "symptom_name", title: "Tired after a walk",
  },
  {
    entity: "MealLog", kind: "meals", label: "Meals", path: "/Nutrition",
    dateField: "day_key", field: "raw_text", title: "Walk picnic",
  },
  {
    entity: "PersonalTasks", kind: "tasks", label: "Tasks", path: "/Planner",
    dateField: "date", field: "title", title: "Walk the dog",
  },
];
const owner = { id: "owner" };
const date = "2026-12-24";

function row(source, overrides = {}) {
  return {
    id: source.kind + "-2",
    user_id: owner.id,
    [source.dateField]: date,
    [source.field]: source.title,
    ...overrides,
  };
}

function renderSearch(entry = "/Search") {
  const router = createMemoryRouter([
    { path: "/Search", element: <Search /> },
    { path: "*", element: <h1>Destination</h1> },
  ], { initialEntries: ["/Explore", entry] });
  render(<RouterProvider router={router} />);
  return router;
}

function searchFor(value) {
  fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
}

function result(source) {
  return screen.findByRole("link", { name: new RegExp(source.title, "i") });
}

beforeEach(() => {
  vi.resetAllMocks();
  useAuth.mockReturnValue({ user: owner, isAuthenticated: true, isLoadingAuth: false });
  base44.auth.me.mockResolvedValue(owner);
  for (const source of sources) {
    base44.entities[source.entity].filter.mockResolvedValue([row(source)]);
  }
});

describe("Private search", () => {
  it("searches only the current owner's records in each bounded source", async () => {
    for (const source of sources) {
      base44.entities[source.entity].filter.mockResolvedValue([
        row(source),
        row(source, { id: "foreign", user_id: "owner-2", [source.field]: "Walk foreign" }),
        row(source, { id: "missing", user_id: undefined, [source.field]: "Walk missing" }),
      ]);
    }
    const router = renderSearch();
    expect(screen.getByRole("searchbox")).toHaveFocus();
    searchFor("  WALK  ");
    for (const source of sources) {
      expect(await result(source)).toBeVisible();
      expect(base44.entities[source.entity].filter).toHaveBeenCalledWith(
        { user_id: owner.id }, "-" + source.dateField, 400,
      );
    }
    expect(screen.queryByText(/walk foreign|walk missing/i)).not.toBeInTheDocument();
    expect(router.state.location.search).toBe("");
    searchFor("");
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });

  it("passes Explore's query through account-scoped router state and returns directly", async () => {
    base44.entities.ContentItems.list.mockResolvedValue([]);
    const router = createMemoryRouter([
      { path: "/ExploreDemo", element: <ExploreDemo /> },
      { path: "/Search", element: <Search /> },
    ], { initialEntries: ["/ExploreDemo"] });
    render(<RouterProvider router={router} />);
    const input = await screen.findByPlaceholderText(/search anything/i);
    fireEvent.change(input, { target: { value: " Walk in the rain " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await result(sources[0])).toBeVisible();
    expect(screen.getByRole("searchbox")).toHaveValue("Walk in the rain");
    expect(router.state.location.search).toBe("");
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe("/ExploreDemo");
  });

  it("removes a legacy query from history and returns directly to Explore", async () => {
    const router = renderSearch("/Search?q=Walk%20in%20the%20rain");
    expect(await result(sources[0])).toBeVisible();
    expect(screen.getByRole("searchbox")).toHaveValue("Walk in the rain");
    expect(router.state.location.search).toBe("");
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe("/Explore");
  });

  it("limits matches per section and explains the search limits", async () => {
    base44.entities.PersonalTasks.filter.mockResolvedValue(
      Array.from({ length: 21 }, (_, id) => row(sources[3], { id: "task-" + id })),
    );
    renderSearch();
    searchFor("Walk");
    expect(await screen.findAllByRole("link", { name: /walk the dog/i })).toHaveLength(20);
    expect(await result(sources[0])).toBeVisible();
    expect(screen.getByText(/400 entries.*20 matches/i)).toBeVisible();
  });

  it.each(sources)("opens the exact $label row and restores it on browser back", async source => {
    const records = base44.entities[source.entity].filter;
    const first = row(source, { id: "first" });
    const target = row(source);
    records.mockResolvedValueOnce([first, target]).mockResolvedValue([target, first]);
    const router = renderSearch();
    searchFor("Walk");
    const links = await screen.findAllByRole("link", { name: new RegExp(source.title, "i") });
    expect(links).toHaveLength(2);
    fireEvent.click(links[1]);
    await screen.findByRole("heading", { name: "Destination" });
    const location = router.state.location;
    expect(location.pathname).toBe(source.path);
    expect(location.state.searchResult).toEqual({ kind: source.kind, id: target.id, date });
    if (source.kind === "journal") {
      expect(new URLSearchParams(location.search).get("entry")).toBe(target.id);
    }
    expect(location.search).not.toMatch(/walk/i);
    await act(() => router.navigate(-1));
    expect(router.state.location.search).toBe("");
    expect(await screen.findByRole("searchbox")).toHaveValue("Walk");
    await waitFor(() => {
      const restored = screen.getAllByRole("link", { name: new RegExp(source.title, "i") });
      expect(restored[0]).toHaveFocus();
    });
  });

  it("keeps successful sources available and retries only the failed source", async () => {
    const symptoms = base44.entities.SymptomLogs.filter;
    symptoms.mockRejectedValueOnce(new Error("Unavailable"));
    renderSearch();
    searchFor("Walk");
    const retry = await screen.findByRole("button", { name: /retry symptoms/i });
    expect(await result(sources[0])).toBeVisible();
    fireEvent.click(retry);
    expect(await result(sources[1])).toBeVisible();
    expect(screen.queryByRole("button", { name: /retry symptoms/i })).not.toBeInTheDocument();
    expect(symptoms).toHaveBeenCalledTimes(2);
    for (const source of sources.filter(item => item.kind !== "symptoms")) {
      expect(base44.entities[source.entity].filter).toHaveBeenCalledTimes(1);
      expect(await result(source)).toBeVisible();
    }
  });

  it("requires a matching account before reading any records and can recover", async () => {
    base44.auth.me.mockResolvedValueOnce({ id: "other" });
    renderSearch();
    searchFor("Walk");
    const retry = await screen.findByRole("button", { name: /retry account/i });
    for (const source of sources) {
      expect(base44.entities[source.entity].filter).not.toHaveBeenCalled();
    }
    fireEvent.click(retry);
    expect(await result(sources[0])).toBeVisible();
  });

  it("checks the account once after the batch and discards all rows if the owner changed", async () => {
    base44.auth.me.mockResolvedValueOnce(owner).mockResolvedValueOnce({ id: "other" });
    renderSearch();
    searchFor("Walk");
    expect(await screen.findByRole("button", { name: /retry account/i })).toBeVisible();
    expect(base44.auth.me).toHaveBeenCalledTimes(2);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    for (const source of sources) {
      expect(base44.entities[source.entity].filter).toHaveBeenCalledTimes(1);
    }
  });

  it("clears earlier results if the account changes during a source retry", async () => {
    base44.entities.MealLog.filter.mockRejectedValueOnce(new Error("Unavailable"));
    renderSearch();
    searchFor("Walk");
    const retry = await screen.findByRole("button", { name: /retry meals/i });
    expect(await result(sources[0])).toBeVisible();
    base44.auth.me.mockResolvedValueOnce(owner).mockResolvedValueOnce(null);
    fireEvent.click(retry);
    expect(await screen.findByRole("button", { name: /retry account/i })).toBeVisible();
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(screen.getByRole("searchbox")).toHaveFocus();
  });

  it("does not restore a previous account's private query or results on back", async () => {
    const router = renderSearch();
    searchFor("Walk in the rain");
    fireEvent.click(await result(sources[0]));
    await screen.findByRole("heading", { name: "Destination" });
    const nextOwner = { id: "next-owner" };
    useAuth.mockReturnValue({ user: nextOwner, isAuthenticated: true, isLoadingAuth: false });
    base44.auth.me.mockResolvedValue(nextOwner);
    await act(() => router.navigate(-1));
    expect(await screen.findByRole("searchbox")).toHaveValue("");
    expect(screen.queryByRole("link", { name: /walk in the rain/i })).not.toBeInTheDocument();
  });

  it("uses the latest query when a previous search's records arrive late", async () => {
    const journal = base44.entities.JournalEntries.filter;
    let resolve;
    journal.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    renderSearch();
    searchFor("Walk");
    await waitFor(() => expect(journal).toHaveBeenCalled());
    searchFor("Rain");
    await act(async () => resolve([row(sources[0])]));
    expect(await result(sources[0])).toBeVisible();
    expect(screen.queryByRole("link", { name: /walk the dog/i })).not.toBeInTheDocument();
  });
});
