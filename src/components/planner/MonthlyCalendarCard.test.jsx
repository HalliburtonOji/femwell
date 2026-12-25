import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import MonthlyCalendarCard from "./MonthlyCalendarCard";

const api = vi.hoisted(() => ({ me: vi.fn(), filter: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.me },
    entities: new Proxy({}, { get: (_, name) => ({ filter: (...args) => api.filter(name, ...args) }) }),
  },
}));

const date = new Date(2027, 0, 31);
const press = vi.fn();
const calendar = (userId = "owner", refreshKey = 0) => (
  <MonthlyCalendarCard userId={userId} initialDate={date} onDayPress={press} refreshKey={refreshKey} />
);
const day = () => screen.getByRole("button", { name: "31 January 2027" });
const row = { user_id: "owner", date: "2027-01-31", id: "same-day" };

beforeEach(() => {
  vi.resetAllMocks();
  api.me.mockResolvedValue({ id: "owner" });
  api.filter.mockResolvedValue([]);
});

it("reads only the current month’s three marker entities, with the exact pressed date", async () => {
  api.filter.mockImplementation(async entity => [{ ...row, id: entity }]);
  render(calendar());
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  expect(api.filter.mock.calls.map(([entity]) => entity)).toEqual(["DailyCheckins", "SymptomLogs", "CycleEvents"]);
  expect(api.filter).toHaveBeenCalledWith("CycleEvents", {
    user_id: "owner", date: { $gte: "2027-01-01", $lte: "2027-01-31" },
  }, "-date", 200, 0);
  fireEvent.click(day());
  expect(press).toHaveBeenCalledWith(date, {
    ds: row.date, checkin: { ...row, id: "DailyCheckins" },
    symptoms: [{ ...row, id: "SymptomLogs" }], cycleEvents: [{ ...row, id: "CycleEvents" }],
    habitLogs: [], tasks: [], meds: [],
  });
});

it("keeps the selected date mounted during refresh and rejects a partial month until retry", async () => {
  const view = render(calendar());
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  const target = day();
  target.focus();
  api.filter.mockResolvedValueOnce([{ ...row, partial: true }]);
  view.rerender(calendar("owner", 1));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(day()).toBe(target);
  expect(target).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  expect(screen.queryByRole("alert")).toBeNull();
});

it("discards an old account’s delayed result before exposing any markers", async () => {
  let resolve;
  api.filter.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const view = render(calendar());
  await waitFor(() => expect(resolve).toBeTypeOf("function"));
  api.me.mockResolvedValue({ id: "other" });
  view.rerender(calendar("other"));
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  await act(async () => resolve([row]));
  fireEvent.click(day());
  expect(press).toHaveBeenCalledWith(date, expect.objectContaining({ checkin: null }));
});
