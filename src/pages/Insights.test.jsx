import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { format, subDays } from "date-fns";
import Insights from "./Insights";
import WeeklyInsights from "./WeeklyInsights";

const api = vi.hoisted(() => ({
  owner: "one", me: vi.fn(), checkins: vi.fn(), profiles: vi.fn(),
}));
vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ user: { id: api.owner }, isAuthenticated: !!api.owner }),
}));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.me },
    entities: { DailyCheckins: { filter: api.checkins }, UserProfile: { filter: api.profiles } },
  },
}));
vi.mock("@/components/common/ContentActionBar", () => ({ default: () => null }));

const date = days => format(subDays(new Date(), days), "yyyy-MM-dd");
const row = (days, fields = {}) => ({ id: "day-" + days, user_id: "one", date: date(days), ...fields });
const button = name => screen.getByRole("button", { name });

function Destination() {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>{pathname + search + hash + (state?.source || "")}</button>;
}

function page(entries = ["/Insights"]) {
  return <MemoryRouter initialEntries={entries}>
    <Routes>
      <Route path="/Insights" element={<Insights />} />
      <Route path="/WeeklyInsights" element={<WeeklyInsights />} />
      <Route path="*" element={<Destination />} />
    </Routes>
  </MemoryRouter>;
}

beforeEach(() => {
  vi.resetAllMocks();
  api.owner = "one";
  api.me.mockImplementation(async () => ({ id: api.owner }));
  api.profiles.mockResolvedValue([]);
  api.checkins.mockResolvedValue([]);
});

it("uses exact local windows, the latest check-in per day and valid recorded values only", async () => {
  api.checkins.mockResolvedValue([
    row(-1, { mood: 5 }), row(0, { mood: 1, created_date: "2024-01-01" }),
    row(0, { id: "newer", mood_score: 4, energy_level: 0, symptoms: ["fatigue", "fatigue"],
      created_date: "2024-01-02", notes: "Private detail" }),
    row(29, { mood: 2, energy: 12 }), row(30, { mood: 1 }), row(59, { mood: 3 }), row(60, { mood: 5 }),
  ]);
  render(page());
  expect(await screen.findByText(/2 days logged/)).toBeVisible();
  expect(screen.getByText("6.0/10")).toBeVisible();
  expect(screen.getByText("Previous 30 days 4.0/10")).toBeVisible();
  expect(screen.getByText(/Fatigue on 1 day/)).toBeVisible();
  expect(screen.getByTitle(/Unrated/)).toHaveTextContent("·");
  expect(screen.queryByText("3.0/5")).toBeNull();
  expect(api.checkins).toHaveBeenCalledWith({
    user_id: "one", date: { $gte: date(59), $lte: date(0) },
  }, "date", 100, 0);
  expect(api.me).toHaveBeenCalledWith({ fresh: true });
  const trigger = button(/check-in$/);
  trigger.focus();
  fireEvent.click(trigger);
  expect(await screen.findByRole("dialog")).toHaveTextContent("Private detail");
  expect(screen.getByRole("dialog")).not.toHaveTextContent("Energy");
  fireEvent.keyDown(document.activeElement, { key: "Escape" });
  await waitFor(() => expect(trigger).toHaveFocus());
});

it("requires recorded cycle lengths and actual readings for the phase overlay", async () => {
  const profile = { id: "profile", user_id: "one", last_period_start_date: date(4) };
  api.profiles.mockResolvedValue([profile]);
  api.checkins.mockResolvedValue([row(0, { mood: 4 })]);
  const view = render(page());
  await screen.findByText("8.0/10");
  expect(screen.queryByRole("group", { name: /phase overlay/ })).toBeNull();
  view.unmount();
  api.profiles.mockResolvedValue([{ ...profile, period_length: 5, cycle_avg_length: 28 }]);
  render(page());
  expect(await screen.findByRole("group", { name: /phase overlay/ })).toBeVisible();
});

it.each(["profile", "check-in", "foreign", "invalid", "account"])("offers retry after a failed %s read", async failure => {
  if (failure === "profile") api.profiles.mockRejectedValueOnce(new Error());
  if (failure === "check-in") api.checkins.mockRejectedValueOnce(new Error());
  if (failure === "foreign") api.checkins.mockResolvedValueOnce([row(0, { user_id: "other" })]);
  if (failure === "invalid") api.checkins.mockResolvedValueOnce([row(0, { date: "bad" })]);
  if (failure === "account") api.me.mockResolvedValueOnce({ id: "one" }).mockResolvedValueOnce({ id: "other" });
  render(page());
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText("Start logging")).toBeNull();
  fireEvent.click(button("Try again"));
  expect(await screen.findByText("Start logging")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Insights" })).toHaveFocus();
});

it("discards a pending read and resets the account on sign-out", async () => {
  let resolve;
  api.checkins.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const view = render(page());
  await waitFor(() => expect(api.checkins).toHaveBeenCalled());
  api.owner = "two";
  view.rerender(page());
  await screen.findByText("Start logging");
  await act(async () => resolve([row(0, { mood: 4 })]));
  expect(screen.queryByText("8.0/10")).toBeNull();
  api.owner = null;
  view.rerender(page());
  expect(screen.getByText("Sign in to view your insights.")).toBeVisible();
  expect(screen.queryByText("Start logging")).toBeNull();
});

it("uses the previous page for Back and Today on direct entry", async () => {
  const view = render(page(["/Pulse", "/Insights"]));
  fireEvent.click(button("Back"));
  expect(await screen.findByText("/Pulse")).toBeVisible();
  view.unmount();
  render(page());
  fireEvent.click(button("Back"));
  expect(await screen.findByText("/Today")).toBeVisible();
});

it("preserves the weekly alias and replaces its entry with Pulse", async () => {
  render(page(["/Today", { pathname: "/WeeklyInsights", search: "?week=1", hash: "#week", state: { source: "origin" } }]));
  fireEvent.click(await screen.findByText("/Pulse?week=1#weekorigin"));
  expect(await screen.findByText("/Today")).toBeVisible();
});
