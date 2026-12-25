import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import SearchResultTarget from "./SearchResultTarget";

const mock = vi.hoisted(() => ({ me: vi.fn(), symptoms: vi.fn(), tasks: vi.fn(), meals: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: mock.me },
    entities: {
      SymptomLogs: { filter: mock.symptoms },
      PersonalTasks: { filter: mock.tasks },
      MealLog: { filter: mock.meals },
    },
  },
}));

const date = "2026-03-03";
const owned = { id: "record", user_id: "owner" };
const records = {
  symptoms: { ...owned, date, symptom_type: "Headache", severity: 2, duration_minutes: 45, notes: "Since breakfast" },
  tasks: { ...owned, date, title: "Take the book back", completed: false, source: "books", ref: "gutenberg:1342" },
  meals: { ...owned, day_key: date, raw_text: "Pea soup", meal_type: "lunch", notes: "With a roll" },
};
const routes = { symptoms: "/Track", tasks: "/Planner", meals: "/Nutrition" };
function Search({ kind }) {
  const navigate = useNavigate();
  return <button onClick={() => navigate(routes[kind], {
    state: { searchResult: { kind, id: "record", date } },
  })}>Open result</button>;
}
function openResult(kind) {
  render(<MemoryRouter initialEntries={["/Search"]}>
    <Routes>
      <Route path="/Search" element={<Search kind={kind} />} />
      <Route path={routes[kind]} element={<SearchResultTarget kind={kind}><p>Home page</p></SearchResultTarget>} />
    </Routes>
  </MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Open result" }));
}

beforeEach(() => {
  vi.resetAllMocks();
  mock.me.mockResolvedValue({ id: "owner" });
  Object.entries(records).forEach(([kind, record]) => mock[kind].mockResolvedValue([record]));
});

describe("Exact Search result", () => {
  it.each([
    ["symptoms", "Headache", "Since breakfast"],
    ["tasks", "Take the book back", "Open"],
    ["meals", "Pea soup", "With a roll"],
  ])("opens the owned %s record and returns to the previous entry", async (kind, title, details) => {
    openResult(kind);
    expect(await screen.findByRole("heading", { name: title })).toBeVisible();
    expect(screen.getByText(details)).toBeVisible();
    expect(screen.getByText("3 March 2026")).toBeVisible();
    expect(mock[kind]).toHaveBeenCalledWith({ user_id: "owner", id: "record" }, "-created_date", 2);
    expect(screen.queryByText("Home page")).not.toBeInTheDocument();
    if (kind === "tasks") {
      expect(screen.getByRole("link", { name: "Open this book" })).toHaveAttribute("href", "/BookReader?gutenberg_id=1342");
    }
    fireEvent.click(screen.getByRole("button", { name: "Back to search" }));
    expect(await screen.findByRole("button", { name: "Open result" })).toBeVisible();
  });

  it.each([{ user_id: "other" }, { date: "2026-03-04" }, { id: "another" }])(
    "does not show a mismatched result %j", async fields => {
      mock.tasks.mockResolvedValue([{ ...records.tasks, ...fields }]);
      openResult("tasks");
      expect(await screen.findByRole("alert")).toHaveTextContent("isn’t available");
      expect(screen.queryByText(records.tasks.title)).not.toBeInTheDocument();
    },
  );

  it("does not reveal a selected row when the account has changed during the read", async () => {
    mock.me.mockResolvedValueOnce({ id: "owner" }).mockResolvedValueOnce({ id: "different" });
    openResult("meals");
    expect(await screen.findByRole("alert")).toHaveTextContent("account couldn’t be confirmed");
    expect(screen.queryByText("Pea soup")).not.toBeInTheDocument();
  });

  it("allows a failed read to be retried and Escape returns to Search", async () => {
    mock.symptoms.mockRejectedValueOnce(new Error("offline"));
    openResult("symptoms");
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Headache")).toBeVisible();
    fireEvent.keyDown(document.activeElement, { key: "Escape" });
    expect(await screen.findByRole("button", { name: "Open result" })).toBeVisible();
  });

  it("ignores a result that resolves after leaving the page", async () => {
    let complete;
    mock.meals.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    openResult("meals");
    await waitFor(() => expect(complete).toBeTypeOf("function"));
    fireEvent.click(screen.getByRole("button", { name: "Back to search" }));
    await act(async () => complete([records.meals]));
    expect(screen.queryByText("Pea soup")).not.toBeInTheDocument();
  });

  it("preserves the ordinary destination without doing a result read", () => {
    render(<MemoryRouter initialEntries={["/Planner"]}>
      <SearchResultTarget kind="tasks"><p>Planner home</p></SearchResultTarget>
    </MemoryRouter>);
    expect(screen.getByText("Planner home")).toBeVisible();
    expect(mock.me).not.toHaveBeenCalled();
  });
});
