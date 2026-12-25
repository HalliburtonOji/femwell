import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { format } from "date-fns";
import TodayClipboardDemo from "./TodayClipboardDemo";

const fixture = vi.hoisted(() => ({
  me: vi.fn(), create: vi.fn(), update: vi.fn(), filter: vi.fn(), garden: vi.fn(), rows: {},
}));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: "owner" } }) }));
vi.mock("@/components/nurture/companion", async original => ({
  ...await original(), saveGardenCompanion: fixture.garden,
}));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: fixture.me },
    functions: { invoke: vi.fn() },
    entities: new Proxy({}, { get: (_, entity) => ({
      filter: (...args) => fixture.filter(entity, ...args),
      list: () => [],
      create: payload => fixture.create(entity, payload),
      update: (id, payload) => fixture.update(entity, id, payload),
    }) }),
  },
}));

const day = format(new Date(), "yyyy-MM-dd");
const click = (name, target = screen) => fireEvent.click(target.getByRole("button", { name }));
const show = async () => {
  render(<MemoryRouter initialEntries={["/Today"]}><TodayClipboardDemo /></MemoryRouter>);
  await waitFor(() => expect(screen.getByRole("button", { name: "A gentle 20-minute walk" })).toBeEnabled());
};

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  localStorage.setItem("fw_demo6_intro_seen_v1:owner", "1");
  fixture.rows = {};
  fixture.me.mockResolvedValue({ id: "owner" });
  fixture.garden.mockResolvedValue(true);
  fixture.filter.mockImplementation(async (entity, query, sort, limit, skip = 0) => (fixture.rows[entity] || [])
    .filter(row => Object.entries(query).every(([field, value]) => row[field] === value))
    .slice(skip, limit ? skip + limit : undefined));
  fixture.create.mockImplementation(async (entity, data) => {
    const rows = fixture.rows[entity] ||= [];
    const record = { ...data, id: entity + rows.length };
    rows.push(record);
    return record;
  });
  fixture.update.mockImplementation(async (entity, id, data) => {
    const row = fixture.rows[entity].find(candidate => candidate.id === id);
    Object.assign(row, data);
    return row;
  });
});

it("does not mark a flagged habit finished or tend the garden until an exact retry", async () => {
  await show();
  const habit = screen.getByRole("button", { name: "A gentle 20-minute walk" });
  fixture.create.mockImplementationOnce(async (entity, data) => {
    const row = { id: "attempt", ...data };
    fixture.rows[entity] = [row];
    return { ...row, failed: true };
  });
  fireEvent.click(habit);
  await screen.findByRole("alert");
  expect(habit).toHaveAttribute("aria-pressed", "false");
  expect(fixture.garden).not.toHaveBeenCalled();
  fireEvent.click(habit);
  await waitFor(() => expect(habit).toHaveAttribute("aria-pressed", "true"));
  expect(fixture.create).toHaveBeenCalledOnce();
  expect(fixture.garden).toHaveBeenCalledOnce();
});

it("keeps the note and never tends the garden after a partial readback", async () => {
  await show();
  const field = screen.getByPlaceholderText("A line is plenty…");
  fireEvent.change(field, { target: { value: "A private draft" } });
  const read = fixture.filter.getMockImplementation();
  fixture.filter.mockImplementation(async (...args) => {
    const rows = await read(...args);
    if (args[0] === "JournalEntries" && args[1].id) return Object.assign(rows, { partial: true });
    return rows;
  });
  click("Keep it");
  await screen.findByRole("alert");
  expect(field).toHaveValue("A private draft");
  expect(fixture.garden).not.toHaveBeenCalled();
  fixture.filter.mockImplementation(read);
  click("Keep it");
  await screen.findByText("Kept. Your companion felt that.");
  expect(fixture.rows.JournalEntries).toHaveLength(1);
});

it("retains the journal draft after failure and only tends the garden on a confirmed retry", async () => {
  await show();
  const field = screen.getByPlaceholderText("A line is plenty…");
  fireEvent.change(field, { target: { value: "One small line" } });
  fixture.create.mockRejectedValueOnce(new Error("Offline"));
  click("Keep it");
  expect(await screen.findByRole("alert")).toHaveTextContent("We couldn’t confirm this save");
  expect(field).toHaveValue("One small line");
  expect(fixture.garden).not.toHaveBeenCalled();
  click("Keep it");
  await screen.findByText("Kept. Your companion felt that.");
  expect(fixture.rows.JournalEntries).toHaveLength(1);
  expect(fixture.garden).toHaveBeenCalledTimes(1);
});

it("presses the exact almanac once and retries a failed garden acknowledgement without a second journal post", async () => {
  await show();
  click("Read today's almanac");
  const dialog = within(screen.getByRole("dialog", { name: "Today's almanac" }));
  fixture.garden.mockRejectedValueOnce(new Error("Unavailable"));
  click("Press to your journal", dialog);
  await dialog.findByRole("alert");
  expect(dialog.queryByText("Pressed into your journal")).toBeNull();
  expect(fixture.rows.JournalEntries).toHaveLength(1);
  const [entry] = fixture.rows.JournalEntries;
  expect(dialog.getByText(entry.text)).toBeVisible();
  expect(entry).toMatchObject({ user_id: "owner", session_date: day, tags: ["almanac", "omen"] });
  click("Press to your journal", dialog);
  await dialog.findByText("Pressed into your journal");
  click("Close", dialog);
  await waitFor(() => expect(screen.getByRole("button", { name: "Read today's almanac" })).toHaveFocus());
  click("Read today's almanac");
  expect(screen.getByText("Pressed into your journal")).toBeVisible();
  expect(fixture.rows.JournalEntries).toHaveLength(1);
});

it("keeps the almanac open and never tends after a foreign journal receipt", async () => {
  await show();
  click("Read today's almanac");
  const dialog = within(screen.getByRole("dialog", { name: "Today's almanac" }));
  fixture.create.mockResolvedValueOnce({ id: "foreign", user_id: "different" });
  click("Press to your journal", dialog);
  await dialog.findByRole("alert");
  expect(dialog.queryByText("Pressed into your journal")).toBeNull();
  expect(fixture.garden).not.toHaveBeenCalled();
});

it("keeps the original journal receipt for a garden retry and rejects stale ownership", async () => {
  await show();
  fireEvent.change(screen.getByPlaceholderText("A line is plenty…"), { target: { value: "One small line" } });
  fixture.garden.mockRejectedValueOnce(new Error("Unavailable"));
  click("Keep it");
  await screen.findByRole("alert");
  expect(fixture.rows.JournalEntries).toHaveLength(1);
  fixture.me.mockResolvedValue({ id: "different" });
  click("Keep it");
  await screen.findByRole("alert");
  expect(fixture.garden).toHaveBeenCalledTimes(1);
  fixture.me.mockResolvedValue({ id: "owner" });
  click("Keep it");
  await screen.findByText("Kept. Your companion felt that.");
  expect(fixture.rows.JournalEntries).toHaveLength(1);
  expect(fixture.garden).toHaveBeenCalledTimes(2);
});

it("retries only the unsaved symptom in a two-item sheet", async () => {
  await show();
  click("Log a symptom");
  const sheet = within(screen.getByRole("dialog", { name: "Note a symptom" }));
  click("Cramps", sheet);
  click("Tired", sheet);
  fixture.create.mockImplementationOnce(async (entity, data) => {
    const row = { id: "first", ...data };
    fixture.rows[entity] = [row];
    return row;
  }).mockRejectedValueOnce(new Error("Offline"));
  click("Save the note", sheet);
  await sheet.findByRole("alert");
  expect(fixture.garden).not.toHaveBeenCalled();
  click("Save the note", sheet);
  await sheet.findByText("Noted, gently. Your companion felt that.");
  expect(fixture.rows.SymptomLogs.map(row => row.symptom_type)).toEqual(["Cramps", "Tired"]);
  expect(fixture.garden).toHaveBeenCalledTimes(1);
});

it("never increments water on a rejected receipt", async () => {
  fixture.rows.HydrationLog = [{ user_id: "owner", day_key: day, amount_ml: 250, id: "initial" }];
  fixture.rows.MealLog = [{ user_id: "owner", day_key: day, raw_text: "An apple", id: "meal" }];
  await show();
  await screen.findByRole("button", { name: "Add a glass" });
  fixture.create.mockRejectedValueOnce(new Error("Offline"));
  click("Add a glass");
  await screen.findByRole("alert");
  expect(screen.getByText("1 of 8 glasses")).toBeVisible();
  click("Add a glass");
  await screen.findByText("2 of 8 glasses");
  expect(fixture.rows.HydrationLog).toHaveLength(2);
  expect(screen.getByText(/Minus adjusts this display only/)).toBeVisible();
  click("One fewer");
  expect(screen.getByText("1 of 8 glasses")).toBeVisible();
  expect(fixture.rows.HydrationLog).toHaveLength(2);
  expect(fixture.create.mock.calls.filter(([entity]) => entity === "HydrationLog")).toHaveLength(2);
  await waitFor(() => expect(fixture.rows.DailyCheckins?.[0]).toMatchObject({ user_id: "owner", date: day, hydration_glasses: 2 }));
});

it("shows the chosen target, counts hydrating drinks and refreshes only this owner and day", async () => {
  fixture.rows.UserProfile = [{ id: "profile", user_id: "owner", hydration_target_ml: 1800 }];
  fixture.rows.NutritionProfile = [{ id: "nut", user_id: "owner", hydration_target_ml: 1500 }];
  const entry = { user_id: "owner", day_key: day };
  fixture.rows.HydrationLog = [{ ...entry, id: "glass", amount_ml: 250 }];
  fixture.rows.MealLog = [{ ...entry, id: "meal", raw_text: "An apple" }];
  fixture.rows.DrinkLog = [
    { ...entry, id: "tea", drink_type: "tea", amount_ml: 240 },
    { ...entry, id: "wine", drink_type: "alcohol", amount_ml: 250 },
    { ...entry, id: "foreign", user_id: "other", drink_type: "water", amount_ml: 500 },
  ];
  await show();
  expect(await screen.findByText("1.96 of 6 glasses")).toBeVisible();
  fixture.rows.DrinkLog.push({ ...entry, id: "coffee", drink_type: "coffee", amount_ml: 240 });
  const notify = (ownerId, date) => window.dispatchEvent(new CustomEvent("femwell:meal-logged", {
    detail: { ownerId, day: date },
  }));
  await act(async () => { notify("other", day); notify("owner", "2020-01-01"); });
  expect(screen.getByText("1.96 of 6 glasses")).toBeVisible();
  await act(async () => notify("owner", day));
  expect(await screen.findByText("2.92 of 6 glasses")).toBeVisible();
  click("Add a glass");
  await screen.findByText("3.92 of 6 glasses");
  await waitFor(() => expect(fixture.rows.DailyCheckins?.[0]?.hydration_glasses).toBe(3.92));
  expect(fixture.rows.HydrationLog).toHaveLength(2);
});

const fullPage = () => Array.from({ length: 50 }, (_, index) => ({
  id: "block" + index, user_id: "owner", date: day, title: "Block " + index, is_completed: true,
}));

it("finds the first unfinished timed block across pages before untimed blocks", async () => {
  const blocks = fullPage();
  blocks[0].is_completed = false;
  fixture.rows.PlannerItems = [
    ...blocks,
    { ...blocks[0], id: "later", title: "Later", time: "10:20" },
    { ...blocks[0], id: "early", title: "Early", time: "18:00", start_time: "9:35" },
  ];
  await show();
  expect(screen.getByText("Next: Early")).toBeVisible();
  expect(screen.getByText(/09:35 ·/)).toBeVisible();
  click("Mark it done");
  await screen.findByText("Next: Later");
  expect(fixture.update).toHaveBeenCalledExactlyOnceWith("PlannerItems", "early", { is_completed: true });
});

it("never declares a partial day complete and retries the missing page", async () => {
  fixture.rows.PlannerItems = [...fullPage(), {
    id: "old", user_id: "owner", date: day, title: "Earlier block", is_completed: false,
  }];
  const read = fixture.filter.getMockImplementation();
  let offline = true;
  fixture.filter.mockImplementation(async (...args) => {
    if (offline && args[0] === "PlannerItems" && args[4] > 0) throw new Error("Offline");
    return read(...args);
  });
  await show();
  expect(screen.getByText("Schedule unavailable")).toBeVisible();
  expect(screen.queryByText("Today’s plan is complete")).toBeNull();
  expect(screen.queryByRole("button", { name: "Mark it done" })).toBeNull();
  offline = false;
  click("Try again");
  await screen.findByText("Next: Earlier block");
});

it("rejects overlapping pages instead of reporting completion from repeated rows", async () => {
  const blocks = fullPage();
  fixture.rows.PlannerItems = [...blocks, blocks[0]];
  await show();
  expect(screen.getByText("Schedule unavailable")).toBeVisible();
  expect(screen.queryByText("Today’s plan is complete")).toBeNull();
  expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
});

it.each(["MealLog", "HydrationLog", "DrinkLog"])("shows retry instead of a false empty state when %s fails", async entity => {
  const read = fixture.filter.getMockImplementation();
  let offline = true;
  fixture.filter.mockImplementation(async (...args) => {
    if (offline && args[0] === entity) throw new Error("Offline");
    return read(...args);
  });
  await show();
  expect(screen.getByText("Nutrition unavailable")).toBeVisible();
  expect(screen.queryByText(/Nothing logged yet/)).toBeNull();
  offline = false;
  click("Try again");
  await screen.findByText("Nothing logged yet today");
});

it("completes the exact selected planner row before tending and advances to the next one", async () => {
  fixture.rows.PlannerItems = ["Walk", "Call"].map((title, i) =>
    ({ id: "plan" + i, user_id: "owner", title, date: day, is_completed: false }));
  await show();
  click("Mark it done");
  await screen.findByText("Next: Call");
  expect(fixture.update).toHaveBeenCalledExactlyOnceWith("PlannerItems", "plan0", { is_completed: true });
  expect(fixture.rows.PlannerItems[1].is_completed).toBe(false);
  expect(fixture.garden).toHaveBeenCalledTimes(1);
});

it("keeps the tick clear on failed saves and confirms undo against the same row", async () => {
  await show();
  const tick = screen.getByRole("button", { name: "A gentle 20-minute walk" });
  fixture.create.mockRejectedValueOnce(new Error("Offline"));
  fireEvent.click(tick);
  await screen.findByRole("alert");
  expect(tick).toHaveAttribute("aria-pressed", "false");
  expect(fixture.garden).not.toHaveBeenCalled();
  fireEvent.click(tick);
  await waitFor(() => expect(tick).toHaveAttribute("aria-pressed", "true"));
  fireEvent.click(tick);
  await waitFor(() => expect(tick).toHaveAttribute("aria-pressed", "false"));
  expect(fixture.rows.HabitLogs).toHaveLength(1);
  expect(fixture.rows.HabitLogs[0].completed).toBe(false);
  expect(fixture.garden).toHaveBeenCalledTimes(1);
});
