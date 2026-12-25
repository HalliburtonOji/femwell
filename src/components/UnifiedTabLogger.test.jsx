import React from "react";
import { format } from "date-fns";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import UnifiedTabLogger from "./UnifiedTabLogger";
import { closeLogger, getLoggerState, openLogger, subscribeLoggerState } from "./loggerState";
import { openLogger as legacyOpen } from "./UniversalLogger";
import { base44 } from "@/api/base44Client";
import CheckinModal from "./today/CheckinModal";

const api = vi.hoisted(() => ({
  me: vi.fn(), create: vi.fn(), filter: vi.fn(), meal: vi.fn(), symptom: vi.fn(), drink: vi.fn(),
  checkin: vi.fn(), readCheckin: vi.fn(), updateCheckin: vi.fn(), ownerId: "owner",
  med: vi.fn(), journal: vi.fn(), task: vi.fn(), water: vi.fn(), habitCreate: vi.fn(), habitUpdate: vi.fn(),
}));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: api.ownerId } }) }));
vi.mock("@/api/base44Client", () => ({ base44: {
  auth: { me: api.me },
  entities: {
    PlannerItems: { create: api.create, filter: api.filter },
    UserProfile: { filter: api.filter },
    PregnancyProfile: { filter: async () => [] },
    MenopauseProfile: { filter: async () => [] },
    PregnancyDailyLog: { filter: async () => [] },
    MenopauseDailyLog: { filter: async () => [] },
    MealLog: { create: api.meal, filter: api.filter },
    DrinkLog: { create: api.drink, filter: api.filter },
    SymptomLogs: { create: api.symptom },
    DailyCheckins: { filter: api.readCheckin, create: api.checkin, update: api.updateCheckin },
    NutritionProfile: { filter: api.filter },
    HydrationLog: { filter: api.filter, create: api.water },
    MedicationLogs: { filter: api.filter, create: api.med },
    JournalEntries: { filter: api.filter, create: api.journal },
    PersonalTasks: { filter: api.filter, create: api.task },
    HabitLogs: { filter: api.filter, update: api.habitUpdate, create: api.habitCreate },
    CycleEvents: { filter: api.filter, create: api.create },
  },
  functions: { invoke: vi.fn(async () => ({})) },
} }));

const day = "2025-03-30";
const context = { date: day, time: "14:00", scope: "today-calendar" };
const open = (type, ctx = context) => act(() => openLogger(type, ctx));
const click = name => fireEvent.click(screen.getByRole("button", { name }));
const fillName = () => fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "Meet Jo" } });
let view;

beforeEach(() => {
  vi.resetAllMocks();
  api.ownerId = "owner";
  localStorage.removeItem("femwell_pending_queue");
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  api.me.mockResolvedValue({ id: "owner" });
  api.filter.mockResolvedValue([]);
  api.readCheckin.mockResolvedValue([]);
  for (const create of [api.create, api.meal, api.symptom, api.drink]) {
    create.mockImplementation(async row => ({ id: "new-row", ...row }));
  }
  view = render(<UnifiedTabLogger />);
});

afterEach(() => {
  act(() => closeLogger());
  vi.restoreAllMocks();
});

it("shows afternoon rituals and waits for exact readback before marking a completion", async () => {
  const date = format(new Date(), "yyyy-MM-dd");
  const entry = { user_id: "owner", id: "ritual", date, habit_name: "Tea", time_of_day: "afternoon", is_completed: false };
  api.filter.mockImplementation(async query => query.id === entry.id || Object.keys(query).length === 1 ? [entry] : []);
  api.habitUpdate.mockResolvedValue({ ...entry, completed: true, is_completed: true });
  act(() => openLogger());
  fireEvent.click(await screen.findByRole("button", { name: "Rituals" }));
  const button = (await screen.findByText("Tea", { selector: "span" })).closest("button");
  fireEvent.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(button).toHaveAttribute("aria-pressed", "false");
  api.habitUpdate.mockImplementation(async (_, patch) => Object.assign(entry, patch));
  fireEvent.click(button);
  await waitFor(() => expect(button).toHaveAttribute("aria-pressed", "true"));
  expect(api.habitUpdate).toHaveBeenCalledTimes(2);
});

it.each([["pregnancy", "pregnant-t1"], ["menopause", "menopause"]])(
  "opens the precise %s setup from the daily log and check-in", async (stage, life_stage) => {
    api.ownerId = "new-owner";
    api.me.mockResolvedValue({ id: api.ownerId });
    api.filter.mockResolvedValue([{ id: "profile", user_id: api.ownerId, life_stage }]);
    view.rerender(<UnifiedTabLogger />);
    act(() => openLogger());
    fireEvent.click(await screen.findByRole("button", { name: new RegExp("^" + stage + "$", "i") }));
    const name = new RegExp("Set up " + stage + " support", "i");
    const href = "/LifeStageCare?tab=" + stage + "&section=setup";
    expect(await screen.findByRole("link", { name })).toHaveAttribute("href", href);
    act(() => closeLogger());
    view.rerender(<CheckinModal initialTab={stage} userId={api.ownerId} onClose={vi.fn()} />);
    expect(await screen.findByRole("link", { name })).toHaveAttribute("href", href);
  },
);

it("retains the latest request before the logger mounts and shares legacy callers", () => {
  view.unmount();
  api.me.mockClear();
  const first = getLoggerState().sequence;
  legacyOpen("symptom", context);
  openLogger("event", { ...context, time: "16:30" });
  expect(getLoggerState().sequence).toBe(first + 2);
  expect(api.me).not.toHaveBeenCalled();
  render(<UnifiedTabLogger />);
  expect(screen.getByRole("dialog", { name: "Event" })).toBeVisible();
  expect(screen.getByLabelText("Start time")).toHaveValue("16:30");
  expect(screen.getByLabelText("Event name")).toHaveFocus();
  click("Cancel");
  expect(getLoggerState().open).toBe(false);
  expect(api.create).not.toHaveBeenCalled();
});

it("respects an early cancellation before the logger mounts", () => {
  view.unmount();
  openLogger("event", context);
  closeLogger();
  render(<UnifiedTabLogger />);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(getLoggerState().ctx).toBeNull();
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
  await waitFor(() => expect(api.filter).toHaveBeenCalledWith({ user_id: "owner", day_key: day }, "-logged_at", 500));
  click("Log Water");
  await waitFor(() => expect(api.water).toHaveBeenCalledWith(expect.objectContaining({ day_key: day, amount_ml: 250 })));
  expect(api.drink).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Toast" } });
  click("Log meal");
  await waitFor(() => expect(getLoggerState().open).toBe(false));
  expect(api.meal).toHaveBeenCalledWith(expect.objectContaining({ day_key: day, raw_text: "Toast" }));
  expect(getLoggerState().savedType).toBe("meal");
});

it.each([false, true])("keeps Nourish manual logging independent of AI consent %s", async consent_ai_processing => {
  api.filter.mockImplementation(async query => query.day_key ? [] : [{ id: "profile", user_id: "owner", consent_ai_processing }]);
  act(() => openLogger());
  fireEvent.click(await screen.findByRole("button", { name: "Nourish" }));
  const text = await screen.findByPlaceholderText("What did you eat? Describe naturally…");
  fireEvent.change(text, { target: { value: "A small sandwich" } });
  await waitFor(() => expect(screen.getByRole("button", { name: "Log meal" })).toBeEnabled());
  click("Log meal");
  await waitFor(() => expect(text).toHaveValue(""));
  expect(api.meal).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ raw_text: "A small sandwich", user_id: "owner" }));
  expect(base44.functions.invoke).not.toHaveBeenCalled();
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

it("does not create after an unavailable day lookup or send the saved pulse", async () => {
  act(() => openLogger());
  api.readCheckin.mockRejectedValueOnce(new Error("offline"));
  const pulse = vi.fn();
  window.addEventListener("femwell:checkin-saved", pulse);
  try {
    await act(async () => click("Calm"));
    expect(api.checkin).not.toHaveBeenCalled();
    expect(api.updateCheckin).not.toHaveBeenCalled();
    expect(pulse).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("We couldn’t confirm your check-in.");
    expect(screen.getByRole("status").querySelector("svg")).toBeNull();
  } finally {
    window.removeEventListener("femwell:checkin-saved", pulse);
  }
});

it("records a start only when explicitly selected, with the chosen flow", async () => {
  const entry = { id: "daily", user_id: "owner", date: new Date().toISOString().slice(0, 10) };
  api.readCheckin.mockResolvedValue([entry]);
  api.updateCheckin.mockImplementation(async (_id, patch) => Object.assign(entry, patch));
  act(() => openLogger());
  await act(async () => click("Light"));
  expect(api.create).not.toHaveBeenCalled();
  await act(async () => click("Period started today"));
  expect(api.create).toHaveBeenCalledExactlyOnceWith({
    user_id: "owner", date: entry.date, type: "PeriodStart", flow_level: "light",
  });
});

it("loads the current check-in and preserves existing tags when logging a new one", async () => {
  const record = { id: "day", date: format(new Date(), "yyyy-MM-dd"), user_id: "owner",
    mood_tags: ["Calm"], symptoms: ["Cramps", "Bloating"], bloating: 5, sleep_hours: 6.5 };
  api.readCheckin.mockResolvedValue([record]);
  api.updateCheckin.mockImplementation(async (_, fields) => Object.assign(record, fields));
  act(() => openLogger());
  await waitFor(() => expect(screen.getByRole("button", { name: "Calm" })).toHaveAttribute("aria-pressed", "true"));
  click("Happy");
  await waitFor(() => expect(record.mood_tags).toEqual(["Calm", "Happy"]));
  click("Body");
  await waitFor(() => expect(screen.getByRole("button", { name: "Cramps" })).toHaveAttribute("aria-pressed", "true"));
  click("Headache");
  await waitFor(() => expect(record.symptoms).toEqual(["Cramps", "Bloating", "Headache"]));
  expect(record.bloating).toBe(5);
  expect(record.sleep_hours).toBe(6.5);
  expect(record.headache).toBe(3);
});

it("restores the latest queued tags and merges a later tap before reconnecting", async () => {
  const date = format(new Date(), "yyyy-MM-dd");
  const record = { user_id: "owner", id: "day", date, mood_tags: ["Calm"] };
  api.readCheckin.mockResolvedValue([record]);
  api.updateCheckin.mockRejectedValueOnce(new Error("offline"));
  act(() => openLogger());
  await act(async () => click("Happy"));
  act(() => closeLogger());
  act(() => openLogger());
  await waitFor(() => expect(screen.getByRole("button", { name: "Happy" })).toHaveAttribute("aria-pressed", "true"));
  await act(async () => click("Energetic"));
  const entries = JSON.parse(localStorage.getItem("femwell_pending_queue"));
  expect(entries.at(-1).data.patch.mood_tags).toEqual(["Calm", "Happy", "Energetic"]);
  expect(api.updateCheckin).toHaveBeenCalledOnce();
});

it("serialises rapid taps into one daily row and confirms each change before the pulse", async () => {
  let current;
  api.readCheckin.mockImplementation(async () => current ? [current] : []);
  api.checkin.mockImplementation(async data => {
    current = { id: "today", ...data };
    return current;
  });
  api.updateCheckin.mockImplementation(async (_id, patch) => {
    current = { ...current, ...patch };
    return current;
  });
  const pulse = vi.fn();
  window.addEventListener("femwell:checkin-saved", pulse);
  try {
    act(() => openLogger());
    click("Calm");
    click("Happy");
    await waitFor(() => expect(pulse).toHaveBeenCalledTimes(2));
    expect(api.checkin).toHaveBeenCalledTimes(1);
    expect(api.updateCheckin).toHaveBeenCalledExactlyOnceWith("today", expect.objectContaining({ mood_tags: ["Calm", "Happy"] }));
    expect(pulse.mock.calls[1][0].detail.ownerId).toBe("owner");
  } finally {
    window.removeEventListener("femwell:checkin-saved", pulse);
  }
});

it("rejects stale or unconfirmed receipts without pulsing", async () => {
  act(() => openLogger());
  const pulse = vi.fn();
  window.addEventListener("femwell:checkin-saved", pulse);
  try {
    api.checkin.mockImplementationOnce(async data => ({ id: "today", ...data, user_id: "other" }));
    await act(async () => click("Calm"));
    await act(async () => click("Happy"));
    expect(api.checkin).toHaveBeenCalledTimes(1);
    api.readCheckin.mockResolvedValue([{ id: "today", user_id: "owner", date: new Date().toISOString().slice(0, 10) }]);
    api.updateCheckin.mockImplementationOnce(async (_, data) => ({ id: "today", ...data, user_id: "owner", date: new Date().toISOString().slice(0, 10) }));
    await act(async () => click("Energetic"));
    expect(api.updateCheckin).toHaveBeenCalledTimes(1);
    expect(pulse).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("femwell:checkin-saved", pulse);
  }
});

it("does not queue a stale account’s check-in after a failed write", async () => {
  act(() => openLogger());
  api.checkin.mockImplementationOnce(async () => {
    api.me.mockResolvedValue({ id: "different-account" });
    throw new Error("offline");
  });
  await act(async () => click("Calm"));
  expect(api.checkin).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem("femwell_pending_queue")).toBeNull();
  api.me.mockResolvedValue({ id: "owner" });
  api.readCheckin.mockResolvedValue([{ id: "today", user_id: "owner", date: new Date().toISOString().slice(0, 10) }]);
  await act(async () => click("Happy"));
});

it("queues a failed create for the verified owner and retains the exact day", async () => {
  act(() => openLogger());
  api.checkin.mockRejectedValueOnce(new Error("offline"));
  await act(async () => click("Calm"));
  const [entry] = JSON.parse(localStorage.getItem("femwell_pending_queue"));
  expect(entry).toMatchObject({
    entityType: "DailyCheckins", action: "create",
    data: { user_id: "owner", date: new Date().toISOString().slice(0, 10), mood_tags: ["Calm"] },
  });
});

it("retains an already verified check-in when the network drops and retries it once", async () => {
  act(() => openLogger());
  api.checkin.mockImplementationOnce(async () => {
    api.me.mockRejectedValue(new Error("offline"));
    throw new Error("offline");
  });
  await act(async () => click("Calm"));
  expect(screen.getByText("Kept on this device. Waiting to sync.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Retry sync" })).toBeVisible();
  api.me.mockResolvedValue({ id: "owner" });
  let record;
  api.readCheckin.mockImplementation(async () => record ? [record] : []);
  api.checkin.mockImplementation(async fields => {
    record = { id: "day", ...fields };
    return record;
  });
  await act(async () => click("Happy"));
  expect(api.checkin).toHaveBeenCalledOnce();
  await act(async () => click("Retry sync"));
  expect(api.checkin).toHaveBeenCalledTimes(2);
  expect(record.mood_tags).toEqual(["Calm", "Happy"]);
  expect(screen.getByText("Your queued entries are confirmed.")).toBeVisible();
  expect(JSON.parse(localStorage.getItem("femwell_pending_queue"))).toEqual([]);
});

it("retries only the newest choice when two edits share a verified original value", async () => {
  const record = { id: "row", user_id: "owner", date: new Date().toISOString().slice(0, 10), mood_tags: [] };
  api.readCheckin.mockResolvedValue([record]);
  api.updateCheckin.mockRejectedValueOnce(new Error("offline"))
    .mockImplementation(async (_, patch) => Object.assign(record, patch));
  act(() => openLogger());
  await act(async () => click("Happy"));
  await act(async () => click("Calm"));
  expect(api.updateCheckin).toHaveBeenCalledOnce();
  await act(async () => click("Retry sync"));
  expect(api.updateCheckin).toHaveBeenCalledTimes(2);
  expect(record.mood_tags).toEqual(["Happy", "Calm"]);
  expect(JSON.parse(localStorage.getItem("femwell_pending_queue"))).toEqual([]);
});

it("retains a failed edit for its original row and refuses to overwrite a newer value", async () => {
  const record = { id: "row", user_id: "owner", date: new Date().toISOString().slice(0, 10), mood_tags: [] };
  api.readCheckin.mockResolvedValue([record]);
  api.updateCheckin.mockRejectedValueOnce(new Error("offline"));
  act(() => openLogger());
  await act(async () => click("Happy"));
  expect(screen.getByRole("button", { name: "Retry sync" })).toBeVisible();
  record.mood_tags = ["Sad"];
  await act(async () => click("Retry sync"));
  expect(api.updateCheckin).toHaveBeenCalledOnce();
  expect(screen.getByText(/still waiting/)).toBeVisible();
  expect(JSON.parse(localStorage.getItem("femwell_pending_queue"))).toHaveLength(1);
});

it("does not announce a queued save when the device refuses storage", async () => {
  act(() => openLogger());
  const queued = vi.fn();
  window.addEventListener("femwell:offline-queued", queued);
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
  try {
    api.checkin.mockRejectedValueOnce(new Error("offline"));
    await act(async () => click("Calm"));
    expect(screen.getByRole("status")).toHaveTextContent("We couldn’t confirm your check-in.");
    expect(queued).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Retry sync" })).toBeNull();
  } finally {
    write.mockRestore();
    window.removeEventListener("femwell:offline-queued", queued);
  }
});

it("keeps a failed medication draft and only marks a confirmed medication taken", async () => {
  const records = [];
  api.filter.mockImplementation(async query => records.filter(row => Object.entries(query).every(([key, value]) => row[key] === value)));
  api.med.mockRejectedValueOnce(new Error("offline"));
  act(() => openLogger());
  click("Health");
  await screen.findByText("Vitamin D");
  click("Add medication");
  fireEvent.change(screen.getByPlaceholderText("Med name"), { target: { value: "Test entry" } });
  await act(async () => click("Save"));
  expect(screen.getByPlaceholderText("Med name")).toHaveValue("Test entry");
  expect(screen.queryByText("Test entry added")).toBeNull();
  api.med.mockImplementation(async data => {
    const row = { ...data, id: "med-" + records.length };
    records.push(row);
    return row;
  });
  click("Try again");
  await screen.findByText("Vitamin D");
  await act(async () => click("Save"));
  expect(screen.getByText("Test entry added")).toBeVisible();
  api.med.mockResolvedValueOnce({ id: "med", user_id: "other" });
  await act(async () => fireEvent.click(screen.getByText("Vitamin D")));
  expect(screen.queryByText("Taken")).toBeNull();
  click("Try again");
  await screen.findByText("Vitamin D");
  await act(async () => fireEvent.click(screen.getByText("Vitamin D")));
  await waitFor(() => expect(screen.getByText("Vitamin D").closest("button")).toHaveAttribute("aria-pressed", "true"));
});

it("restores a note closed before autosave without submitting it on reopen", async () => {
  act(() => openLogger());
  click("Mind & Life");
  click("Gratitude");
  fireEvent.change(screen.getByPlaceholderText("Write freely…"), { target: { value: "My quiet moment" } });
  click("Close sheet");
  act(() => openLogger());
  click("Mind & Life");
  expect(await screen.findByDisplayValue("My quiet moment")).toBeVisible();
  expect(screen.getByRole("button", { name: "Gratitude" })).toHaveAttribute("aria-pressed", "true");
  expect(api.journal).not.toHaveBeenCalled();
  expect(JSON.stringify(localStorage)).not.toContain("My quiet moment");
  expect(JSON.stringify(sessionStorage)).not.toContain("My quiet moment");
  api.journal.mockImplementation(async data => {
    const row = { ...data, id: "note" };
    api.filter.mockImplementation(async query => query.id === row.id ? [row] : []);
    return row;
  });
  click("Save note");
  await screen.findByText("Journal saved");
  expect(api.journal).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    user_id: "owner", text: "My quiet moment", tags: ["gratitude"],
  }));
  click("Close sheet");
  act(() => openLogger());
  click("Mind & Life");
  expect(screen.getByPlaceholderText("Write freely…")).toHaveValue("");
});

it("stops a note waiting for account verification when the sheet closes", async () => {
  act(() => openLogger());
  click("Mind & Life");
  let release;
  const verification = new Promise(resolve => { release = resolve; });
  api.me.mockReturnValue(verification);
  const count = api.me.mock.calls.length;
  fireEvent.change(screen.getByPlaceholderText("Write freely…"), { target: { value: "A note" } });
  click("Save note");
  await waitFor(() => expect(api.me.mock.calls.length).toBeGreaterThan(count));
  expect(api.journal).not.toHaveBeenCalled();
  click("Close sheet");
  await act(async () => release({ id: "owner" }));
  expect(api.journal).not.toHaveBeenCalled();
  act(() => openLogger());
  click("Mind & Life");
  expect(await screen.findByDisplayValue("A note")).toBeVisible();
});

it("never restores a private note under another account", async () => {
  act(() => openLogger());
  click("Mind & Life");
  fireEvent.change(screen.getByPlaceholderText("Write freely…"), { target: { value: "My words" } });
  click("Close sheet");
  api.ownerId = "other";
  api.me.mockResolvedValue({ id: "other" });
  view.rerender(<UnifiedTabLogger />);
  act(() => openLogger());
  click("Mind & Life");
  expect(screen.getByPlaceholderText("Write freely…")).toHaveValue("");
  expect(api.journal).not.toHaveBeenCalled();
});

it("keeps the task and journal drafts when a save fails", async () => {
  api.task.mockRejectedValueOnce(new Error("offline"));
  api.journal.mockRejectedValueOnce(new Error("offline"));
  act(() => openLogger());
  click("Mind & Life");
  const task = screen.getByPlaceholderText("What needs doing?");
  fireEvent.change(task, { target: { value: "Call Jo" } });
  await act(async () => click("Add"));
  expect(task).toHaveValue("Call Jo");
  expect(screen.queryByText("Task added")).toBeNull();
  const journal = screen.getByPlaceholderText("Write freely…");
  fireEvent.change(journal, { target: { value: "Today" } });
  await screen.findByText("We couldn’t confirm this note.", {}, { timeout: 2200 });
  expect(journal).toHaveValue("Today");
  expect(screen.queryByText("Journal saved")).toBeNull();
  click("Close sheet");
  act(() => openLogger());
  click("Mind & Life");
  expect(await screen.findByDisplayValue("Today")).toBeVisible();
  expect(api.journal).toHaveBeenCalledOnce();
});

it("increments water only for a confirmed receipt", async () => {
  api.water.mockRejectedValueOnce(new Error("offline"));
  act(() => openLogger());
  const water = screen.getByText("Water — 0 of 8 glasses").parentElement;
  const plus = water.querySelectorAll("button")[1];
  await act(async () => fireEvent.click(plus));
  expect(screen.getByText("Water — 0 of 8 glasses")).toBeVisible();
  api.water.mockImplementationOnce(async data => ({ ...data, id: "water" }));
  await act(async () => fireEvent.click(plus));
  expect(screen.getByText("Water — 1 of 8 glasses")).toBeVisible();
  click("Reduce displayed glasses only");
  expect(screen.getByText("Display only. Your log still shows 250 ml.")).toBeVisible();
  expect(screen.getByText("Water — 0 of 8 glasses")).toBeVisible();
  expect(api.water).toHaveBeenCalledTimes(2);
});
