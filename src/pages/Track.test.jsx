import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import Track from "./Track";
import { format } from "date-fns";

const api = vi.hoisted(() => ({ auth: vi.fn(), filter: vi.fn(), create: vi.fn(), update: vi.fn(), rows: {} }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: "owner" } }) }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.auth },
    entities: new Proxy({}, { get: (_, entity) => ({
      filter: (...args) => api.filter(entity, ...args),
      create: fields => api.create(entity, fields),
      update: (id, patch) => api.update(entity, id, patch),
    }) }),
  },
}));
vi.mock("@/components/loggerState", () => ({
  subscribeLoggerState: () => () => {}, getLoggerState: () => null, openLogger: vi.fn(),
}));

const day = "2026-03-29";
const row = (id, fields) => ({ user_id: "owner", date: day, id, ...fields });
const click = name => fireEvent.click(screen.getByRole("button", { name }));
const Location = () => {
  const location = useLocation();
  return <p>{location.pathname + location.search}</p>;
};
function open(path, state, prior = false) {
  const entries = prior ? ["/Today?section=day", { pathname: "/Track", search: path, state }] : ["/Track" + path];
  render(<MemoryRouter initialEntries={entries}>
    <Routes>
      <Route path="/Track" element={<Track />} />
      <Route path="/Today" element={<Location />} />
    </Routes>
  </MemoryRouter>);
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  api.auth.mockResolvedValue({ id: "owner" });
  api.rows = { UserProfile: [row("profile", { last_period_start_date: "2026-01-08" })] };
  api.filter.mockImplementation(async (name, query, sort, limit, skip = 0) =>
    (api.rows[name] || []).filter(entry => Object.entries(query).every(([key, value]) => entry[key] === value))
      .slice(skip, limit ? skip + limit : undefined));
  api.create.mockImplementation(async (entity, fields) => {
    const created = { ...fields, id: entity + "1" };
    (api.rows[entity] ||= []).push(created);
    return created;
  });
  api.update.mockImplementation(async (entity, id, changes) =>
    Object.assign(api.rows[entity].find(entry => entry.id === id), changes));
});

it("opens cycle logging for the requested day and confirms the event and anchor before closing", async () => {
  open("?focus=cycle&date=" + day);
  expect(await screen.findByText("Log cycle event")).toBeVisible();
  click("Save");
  await screen.findByText("Period Start");
  expect(api.rows.CycleEvents).toHaveLength(1);
  expect(api.rows.CycleEvents[0]).toMatchObject({ user_id: "owner", type: "PeriodStart", date: day });
  expect(api.rows.UserProfile[0].last_period_start_date).toBe(day);
});

it("counts each local day once and opens the selected day’s actual calendar", async () => {
  api.rows.HabitLogs = [
    row("one", { habit_name: "Read", is_completed: true }),
    row("two", { habit_type: "Read", date: day + "T23:59:00Z", completed: true }),
    row("three", { habit_type: "Read", date: "2026-03-28", completed: true }),
    row("four", { habit_type: "Read", date: "2026-03-27", completed: false, is_completed: true }),
  ];
  open("?focus=habits&date=" + day);
  expect(await screen.findByText("2 days in a row")).toBeVisible();
  expect(screen.getByText("1 habit done")).toBeVisible();
  click("Show Read history");
  expect(screen.getByTitle("29 March 2026 completed")).toBeVisible();
  expect(screen.getByTitle("27 March 2026 no completion logged")).toBeVisible();
  expect(screen.getByRole("button", { name: "Read completed" })).toBeDisabled();
});

it("keeps a failed habit draft for retry and confirms both completion fields", async () => {
  const today = format(new Date(), "yyyy-MM-dd");
  api.create.mockRejectedValueOnce(Object.assign(new Error("Rejected"), { status: 422 }));
  open("?focus=habits");
  fireEvent.click(await screen.findByRole("button", { name: "Add a habit" }));
  fireEvent.change(screen.getByLabelText("Habit name"), { target: { value: "Read" } });
  click("Add Habit");
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(screen.getByLabelText("Habit name")).toHaveValue("Read");
  click("Add Habit");
  fireEvent.click(await screen.findByRole("button", { name: "Complete Read" }));
  expect(await screen.findByRole("button", { name: "Read completed" })).toBeDisabled();
  expect(api.rows.HabitLogs).toHaveLength(1);
  expect(api.rows.HabitLogs[0]).toMatchObject({ user_id: "owner", date: today, completed: true, is_completed: true });
});

it("recovers an unacknowledged habit without duplicating the saved row", async () => {
  api.create.mockImplementationOnce(async (entity, fields) => {
    api.rows[entity] = [{ ...fields, id: "saved" }];
    throw new Error("Missing receipt");
  });
  open("?focus=habits");
  fireEvent.click(await screen.findByRole("button", { name: "Add a habit" }));
  fireEvent.change(screen.getByLabelText("Habit name"), { target: { value: "Read" } });
  click("Add Habit");
  await screen.findByRole("alert");
  click("Add Habit");
  expect(await screen.findByRole("button", { name: "Complete Read" })).toBeVisible();
  expect(api.create).toHaveBeenCalledOnce();
});

it("saves a local ritual only after readback and restores the opening control", async () => {
  const key = "femwell_custom_rituals_owner";
  localStorage.setItem(key, JSON.stringify([{ id: "inactive", name: "Old", is_active: false }]));
  open("?focus=habits");
  const opener = await screen.findByRole("button", { name: "Build a ritual" });
  fireEvent.click(opener);
  fireEvent.change(screen.getByLabelText("Ritual name"), { target: { value: "Evening walk" } });
  click("Next"); click("Evening"); click("Next"); click("Next");
  const save = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {});
  click("Create ritual");
  expect(await screen.findByRole("alert")).toHaveTextContent("still here");
  expect(screen.getByText("Evening walk")).toBeVisible();
  click("Create ritual");
  expect(await screen.findByText("Saved on this device.")).toBeVisible();
  save.mockRestore();
  click("Close");
  expect(opener).toHaveFocus();
  expect(JSON.parse(localStorage.getItem(key))).toMatchObject([
    { id: "inactive" }, { user_id: "owner", name: "Evening walk", time_of_day: "evening" },
  ]);
  expect(screen.getByText("Saved rituals on this device")).toBeVisible();
  expect(localStorage.getItem("femwell_custom_rituals_anon")).toBeNull();
});

it("rejects a ritual save for a different account and preserves the entered schedule", async () => {
  open("?focus=habits");
  fireEvent.click(await screen.findByRole("button", { name: "Build a ritual" }));
  fireEvent.change(screen.getByLabelText("Ritual name"), { target: { value: "Reflection" } });
  click("Next"); click("Next"); click("Next");
  api.auth.mockResolvedValue({ id: "other" });
  click("Create ritual");
  expect(await screen.findByRole("alert")).toHaveTextContent("still here");
  expect(screen.getByText("Reflection")).toBeVisible();
  expect(localStorage.getItem("femwell_custom_rituals_owner")).toBeNull();
  expect(localStorage.getItem("femwell_custom_rituals_other")).toBeNull();
});

it("keeps the exact selected day, focus and caller when changing sections", async () => {
  api.rows.SymptomLogs = [row("symptom", { symptom_type: "Lower back pain" })];
  open("?focus=symptom&date=" + day, {}, true);
  expect(await screen.findByText("Lower back pain")).toBeVisible();
  click("Previous day");
  expect(await screen.findByText("28 March 2026")).toBeVisible();
  click("Meds");
  expect(await screen.findByText("Medication log")).toBeVisible();
  click("Back");
  expect(await screen.findByText("/Today?section=day")).toBeVisible();
});

it("refreshes confirmed replayed symptoms without losing a separate draft", async () => {
  open("?focus=symptoms&date=" + day);
  fireEvent.click(await screen.findByRole("button", { name: "Log a symptom" }));
  const draft = screen.getAllByRole("textbox").at(-1);
  fireEvent.change(draft, { target: { value: "Keep this" } });
  api.rows.SymptomLogs = [row("replayed", { symptom_type: "A new symptom" })];
  window.dispatchEvent(new CustomEvent("femwell:offline-confirmed", {
    detail: { ownerId: "owner", entities: ["SymptomLogs"] },
  }));
  expect(await screen.findByText("A new symptom")).toBeVisible();
  expect(screen.getAllByRole("textbox").at(-1)).toHaveValue("Keep this");
});

it("withdraws a stale day on return under a different account", async () => {
  api.rows.SymptomLogs = [row("symptom", { symptom_type: "A private symptom" })];
  open("?focus=symptoms&date=" + day);
  expect(await screen.findByText("A private symptom")).toBeVisible();
  api.auth.mockResolvedValue({ id: "other" });
  window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t load");
  expect(screen.queryByText("A private symptom")).toBeNull();
  expect(api.update).not.toHaveBeenCalled();
});

it("retries an unconfirmed anchor update without creating a second period", async () => {
  api.update.mockRejectedValueOnce(new Error("Offline"));
  open("?focus=cycle&date=" + day);
  await screen.findByText("Log cycle event");
  click("Save");
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  click("Save");
  await screen.findByText("Period Start");
  expect(api.create).toHaveBeenCalledTimes(1);
  expect(api.rows.UserProfile[0].last_period_start_date).toBe(day);
});

it("returns direct visits to Today after a tab replacement and rejects malformed dates", async () => {
  open("?focus=medications&date=2026-02-30");
  expect(await screen.findByText("Today")).toBeVisible();
  expect(await screen.findByText("Medication log")).toBeVisible();
  click("Symptoms");
  await screen.findByRole("button", { name: "Log a symptom" });
  click("Back");
  expect(await screen.findByText("/Today")).toBeVisible();
});

it("keeps Search results on their exact symptom without loading tracker tabs", async () => {
  api.rows.SymptomLogs = [row("s1", { symptom_type: "headache" })];
  open("", { searchResult: { id: "s1", kind: "symptoms", date: day } }, true);
  expect(await screen.findByText("Headache")).toBeVisible();
  expect(api.filter).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Track")).toBeNull();
});

it("rejects a foreign read and retries without exposing an empty state", async () => {
  api.filter.mockImplementationOnce(async () => [row("other", { user_id: "other", type: "PeriodStart" })]);
  open("?focus=cycle&date=" + day);
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t load");
  expect(screen.queryByText("Nothing logged yet")).toBeNull();
  click("Try again");
  expect(await screen.findByText("Log cycle event")).toBeVisible();
});

it("keeps a failed draft and reconciles an uncertain create before retrying", async () => {
  open("?focus=symptoms&date=" + day);
  await screen.findByRole("button", { name: "Log a symptom" });
  click("Log a symptom");
  fireEvent.change(screen.getByPlaceholderText("Or describe your own…"), { target: { value: "Private note" } });
  api.create.mockImplementationOnce(async (entity, fields) => {
    api.rows[entity] = [{ ...fields, id: "saved" }];
    throw new Error("Uncertain receipt");
  });
  click("Save");
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(screen.getByDisplayValue("Private note")).toBeVisible();
  click("Save");
  await waitFor(() => expect(screen.getByText("Private note")).toBeVisible());
  expect(api.create).toHaveBeenCalledTimes(1);
});
