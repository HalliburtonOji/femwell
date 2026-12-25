import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import Track from "./Track";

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
