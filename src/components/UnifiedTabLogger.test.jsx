import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import UnifiedTabLogger from "./UnifiedTabLogger";
import { closeLogger, getLoggerState, openLogger, subscribeLoggerState } from "./UniversalLogger";

const api = vi.hoisted(() => ({
  me: vi.fn(), create: vi.fn(), filter: vi.fn(), meal: vi.fn(), symptom: vi.fn(), drink: vi.fn(),
}));
vi.mock("@/api/base44Client", () => ({ base44: {
  auth: { me: api.me },
  entities: {
    PlannerItems: { create: api.create, filter: api.filter },
    UserProfile: { filter: api.filter },
    MealLog: { create: api.meal, filter: api.filter },
    DrinkLog: { create: api.drink, filter: api.filter },
    SymptomLogs: { create: api.symptom },
  },
  functions: { invoke: vi.fn(async () => ({})) },
} }));

const day = "2025-03-30";
const context = { date: day, time: "14:00", scope: "today-calendar" };
const open = (type, ctx = context) => act(() => openLogger(type, ctx));
const click = name => fireEvent.click(screen.getByRole("button", { name }));
const fillName = () => fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "Meet Jo" } });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  api.me.mockResolvedValue({ id: "owner" });
  api.filter.mockResolvedValue([]);
  for (const create of [api.create, api.meal, api.symptom, api.drink]) {
    create.mockImplementation(async row => ({ id: "new-row", ...row }));
  }
  render(<UnifiedTabLogger />);
});

afterEach(() => {
  act(() => closeLogger());
  vi.restoreAllMocks();
});

it.each([["event", "Event name"], ["meal", "What did you eat? Describe naturally…"], ["symptom", "Cramps"]])(
  "repairs focus after the portal closes for %s without overriding the next user action",
  async (type, label) => {
    open(type);
    const target = type === "event" ? screen.getByLabelText(label) :
      type === "meal" ? screen.getByPlaceholderText(label) : screen.getByRole("button", { name: label });
    expect(target).toHaveFocus();
    target.blur();
    await waitFor(() => expect(target).toHaveFocus());
    const close = screen.getByRole("button", { name: "Close sheet" });
    target.blur();
    close.focus();
    await act(() => new Promise(resolve => setTimeout(resolve, 5)));
    expect(close).toHaveFocus();
    target.focus();
    fireEvent.pointerDown(target);
    target.blur();
    await act(() => new Promise(resolve => setTimeout(resolve, 5)));
    expect(document.body).toHaveFocus();
  },
);

it.each(["today-calendar", "planner-calendar"])("%s prefills the chosen slot, honours edits and returns only the confirmed event", async scope => {
  const snapshots = [];
  const unsubscribe = subscribeLoggerState(() => snapshots.push(getLoggerState()));
  try {
    open("event", { ...context, scope });
    expect(screen.getByRole("dialog", { name: "Event" })).toBeVisible();
    expect(screen.getByLabelText("Event name")).toHaveFocus();
    expect(screen.getByLabelText("Date")).toHaveValue(day);
    expect(screen.getByLabelText("Start time")).toHaveValue("14:00");
    fillName();
    click("1h");
    fireEvent.change(screen.getByLabelText("Start time"), { target: { value: "14:30" } });
    click("Save");
    await screen.findByText("Event added to your plan");
    const event = { user_id: "owner", title: "Meet Jo", date: day, time: "14:30", notes: "t:event;d:60" };
    expect(api.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(event));
    expect(snapshots).toHaveLength(2);
    expect(snapshots[1]).toMatchObject({ open: false, ctx: null, savedType: "event", savedEvent: { ...event, id: "new-row" } });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  } finally { unsubscribe(); }
});

it("keeps the draft after a failed write and lets the user retry", async () => {
  api.create.mockRejectedValueOnce(new Error("offline"));
  open("event");
  fillName();
  click("Save");
  expect(await screen.findByRole("alert")).toHaveTextContent("Your draft is still here");
  expect(screen.getByLabelText("Event name")).toHaveValue("Meet Jo");
  expect(screen.getByLabelText("Date")).toHaveValue(day);
  expect(getLoggerState().open).toBe(true);
  click("Save");
  await screen.findByText("Event added to your plan");
  expect(api.create).toHaveBeenCalledTimes(2);
});

it("waits for an earlier timed-out event request instead of creating a duplicate", async () => {
  vi.useFakeTimers();
  try {
    let finish;
    api.create.mockImplementationOnce(row => new Promise(resolve => {
      finish = () => resolve({ id: "late", ...row });
    }));
    open("event", { ...context, scope: "planner-calendar" });
    fillName();
    click("Save");
    await act(async () => { await vi.advanceTimersByTimeAsync(6001); });
    expect(screen.getByRole("alert")).toHaveTextContent("Your draft is still here");
    expect(screen.getByLabelText("Event name")).toBeDisabled();
    click("Save");
    await act(async () => { finish(); });
    expect(api.create).toHaveBeenCalledOnce();
    expect(getLoggerState().savedEvent?.id).toBe("late");
  } finally {
    vi.useRealTimers();
  }
});

it("checks a sparse event receipt by exact ID and retries only the read", async () => {
  api.create.mockResolvedValue({ id: "created" });
  open("event");
  fillName();
  click("Save");
  await screen.findByRole("alert");
  api.filter.mockResolvedValue([{ id: "created", user_id: "owner", title: "Meet Jo", date: day, time: "14:00", notes: "t:event;d:30" }]);
  click("Save");
  await screen.findByText("Event added to your plan");
  expect(api.create).toHaveBeenCalledTimes(1);
  expect(api.filter).toHaveBeenCalledWith({ user_id: "owner", id: "created" }, undefined, 1);
});

it("does not announce or repeat an event if the account changes before confirmation", async () => {
  open("event");
  fillName();
  api.create.mockImplementation(async row => {
    api.me.mockResolvedValue({ id: "new-owner" });
    return { id: "new-row", ...row };
  });
  click("Save");
  await screen.findByRole("alert");
  expect(getLoggerState().savedEvent).toBeNull();
  expect(screen.queryByText("Event added to your plan")).not.toBeInTheDocument();
  click("Save");
  await screen.findByRole("alert");
  expect(api.create).toHaveBeenCalledTimes(1);
  expect(getLoggerState().open).toBe(true);
});

it("keeps the form open on missing identity and does not write", async () => {
  open("event");
  fillName();
  api.me.mockResolvedValue(null);
  click("Save");
  expect(await screen.findByRole("alert")).toHaveTextContent("Sign in");
  expect(api.create).not.toHaveBeenCalled();
  expect(getLoggerState().open).toBe(true);
});

it("consumes Escape, cancels without a save and resets the next invocation", () => {
  const parentKey = vi.fn();
  window.addEventListener("keydown", parentKey);
  try {
    open("event");
    fillName();
    fireEvent.keyDown(screen.getByLabelText("Event name"), { key: "Escape" });
    expect(parentKey).not.toHaveBeenCalled();
    expect(getLoggerState()).toMatchObject({ open: false, ctx: null, savedType: null, savedEvent: null });
    open("event", { ...context, date: "2025-04-01", time: undefined });
    expect(screen.getByLabelText("Event name")).toHaveValue("");
    expect(screen.getByLabelText("Date")).toHaveValue("2025-04-01");
    expect(screen.getByLabelText("Start time")).toHaveValue("09:00");
    click("Cancel");
    expect(api.create).not.toHaveBeenCalled();
    expect(getLoggerState().open).toBe(false);
    act(() => openLogger("event"));
    expect(screen.getByLabelText("Date")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Add tab" })).toBeVisible();
  } finally { window.removeEventListener("keydown", parentKey); }
});

it("uses the selected day for meal totals, drinks and meal writes", async () => {
  open("meal");
  await waitFor(() => expect(api.filter).toHaveBeenCalledWith({ user_id: "owner", day_key: day }));
  click("Log Water");
  await waitFor(() => expect(api.drink).toHaveBeenCalledWith(expect.objectContaining({ day_key: day })));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Toast" } });
  click("Log meal");
  await waitFor(() => expect(getLoggerState().open).toBe(false));
  expect(api.meal).toHaveBeenCalledWith(expect.objectContaining({ day_key: day, raw_text: "Toast" }));
  expect(getLoggerState().savedType).toBe("meal");
});

it("retries only the remaining symptom on the chosen date", async () => {
  open("symptom");
  click("Cramps");
  click("Fatigue");
  api.symptom.mockImplementationOnce(async row => ({ id: "one", ...row })).mockRejectedValueOnce(new Error("offline"));
  click("Save");
  expect(await screen.findByRole("alert")).toHaveTextContent("Some symptoms were saved");
  click("Save");
  await waitFor(() => expect(getLoggerState().open).toBe(false));
  expect(api.symptom.mock.calls.map(([row]) => [row.symptom_type, row.date])).toEqual([
    ["Cramps", day], ["Fatigue", day], ["Fatigue", day],
  ]);
});
