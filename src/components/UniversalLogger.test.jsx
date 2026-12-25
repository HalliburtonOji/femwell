import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { base44 } from "@/api/base44Client";
import { DetailForm, TypeGrid, TYPES } from "./UniversalLogger";

vi.mock("@/api/base44Client", () => {
  const entities = {};
  for (const key of ["DailyCheckins", "SymptomLogs", "PersonalTasks", "HabitLogs", "MedicationLogs",
    "JournalEntries", "HydrationLog", "MealLog", "DrinkLog", "UserProfile"]) {
    entities[key] = { create: vi.fn(), filter: vi.fn(), update: vi.fn() };
  }
  return { base44: {
    auth: { me: vi.fn() }, entities, functions: { invoke: vi.fn() },
    integrations: { Core: { InvokeLLM: vi.fn() } },
  } };
});

const owner = "owner";
const date = "2026-03-30";
const { entities } = base44;
const button = name => screen.getByRole("button", { name });
const click = name => fireEvent.click(button(name));
const change = (input, value) => fireEvent.change(input, { target: { value } });
const saved = vi.fn();
const open = (id, ctx) => render(
  <DetailForm type={TYPES.find(entry => entry.id === id)} onSaved={saved} ownerId={owner} ctx={ctx} />,
);

beforeEach(() => {
  vi.resetAllMocks();
  base44.auth.me.mockResolvedValue({ id: owner });
  for (const entity of Object.values(entities)) {
    entity.filter.mockResolvedValue([]);
    entity.create.mockImplementation(async row => ({ id: "new", ...row }));
    entity.update.mockImplementation(async (id, row) => ({ id, ...row }));
  }
});
afterEach(() => vi.unstubAllGlobals());

it.each([{ failed: true }, { partial: true }, { confirmed: false }, { success: false }])(
  "retains an unconfirmed habit and retries only its receipt with %o", async flags => {
    open("habit");
    const name = screen.getByLabelText("Name");
    change(name, "Stretch");
    entities.HabitLogs.create.mockImplementationOnce(async body => ({ id: "habit", ...body, ...flags }));
    click("Save");
    await screen.findByRole("alert");
    expect(saved).not.toHaveBeenCalled();
    expect(name).toHaveValue("Stretch");
    const row = { id: "habit", ...entities.HabitLogs.create.mock.calls[0][0] };
    entities.HabitLogs.filter.mockResolvedValueOnce(Object.assign([row], { partial: true })).mockResolvedValueOnce([row]);
    click("Save");
    await screen.findByRole("alert");
    expect(saved).not.toHaveBeenCalled();
    click("Save");
    await waitFor(() => expect(saved).toHaveBeenCalledOnce());
    expect(entities.HabitLogs.create).toHaveBeenCalledOnce();
    expect(entities.HabitLogs.filter).toHaveBeenLastCalledWith({ user_id: owner, id: "habit" }, undefined, 1);
  },
);

it("does not start a daily check-in after a partial account or lookup", async () => {
  open("checkin");
  click("Good");
  base44.auth.me.mockResolvedValueOnce({ id: owner, partial: true });
  click("Save");
  await screen.findByRole("alert");
  expect(entities.DailyCheckins.filter).not.toHaveBeenCalled();
  entities.DailyCheckins.filter.mockResolvedValueOnce(Object.assign([], { partial: true }));
  click("Save");
  await screen.findByRole("alert");
  expect(entities.DailyCheckins.create).not.toHaveBeenCalled();
  expect(saved).not.toHaveBeenCalled();
});

it("keeps an unsigned task draft rather than claiming a save", async () => {
  open("task");
  base44.auth.me.mockResolvedValue(null);
  change(screen.getByLabelText("Task name"), "Book a ticket");
  click("Save");
  expect(await screen.findByRole("alert")).toHaveTextContent("Sign in");
  expect(saved).not.toHaveBeenCalled();
  expect(entities.PersonalTasks.create).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Task name")).toHaveValue("Book a ticket");
});

it("rechecks an incomplete symptom receipt by ID instead of creating it again", async () => {
  open("symptom", { scope: "today-calendar", date });
  click("Cramps");
  entities.SymptomLogs.create.mockResolvedValueOnce({ id: "existing" });
  click("Save");
  await screen.findByRole("alert");
  expect(saved).not.toHaveBeenCalled();
  entities.SymptomLogs.filter.mockResolvedValue([{ id: "existing", user_id: owner, date, symptom_type: "Cramps", notes: "", severity: 1 }]);
  click("Save");
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(entities.SymptomLogs.create).toHaveBeenCalledOnce();
  expect(entities.SymptomLogs.filter).toHaveBeenLastCalledWith({ user_id: owner, id: "existing" }, undefined, 1);
});

it("reconciles a missing-ID acknowledgement against the original timestamp before retrying", async () => {
  open("hydration");
  entities.HydrationLog.create.mockResolvedValueOnce({});
  click("Save");
  await screen.findByRole("alert");
  const row = entities.HydrationLog.create.mock.calls[0][0];
  expect(row.amount_ml).toBe(250);
  entities.HydrationLog.filter.mockResolvedValue([{ id: "landed", ...row }]);
  entities.DailyCheckins.create.mockImplementation(async patch => {
    const record = { id: "day", ...patch };
    entities.DailyCheckins.filter.mockResolvedValue([record]);
    return record;
  });
  click("Save");
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(entities.HydrationLog.create).toHaveBeenCalledOnce();
  expect(entities.HydrationLog.filter).toHaveBeenCalledWith(
    { user_id: owner, created_at: row.created_at }, undefined, 2,
  );
  expect(entities.DailyCheckins.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    user_id: owner, date: row.day_key, hydration_glasses: 1,
  }));
});

it("stops a symptom batch and refuses a retry under another account", async () => {
  open("symptom");
  click("Cramps");
  click("Fatigue");
  entities.SymptomLogs.create.mockImplementationOnce(async row => {
    base44.auth.me.mockResolvedValue({ id: "other" });
    return { id: "new", ...row };
  });
  click("Save");
  await screen.findByRole("alert");
  click("Save");
  await screen.findByRole("alert");
  expect(entities.SymptomLogs.create).toHaveBeenCalledOnce();
  expect(saved).not.toHaveBeenCalled();
});

it("rejects failed, foreign and malformed check-in lookups before an exact-day update", async () => {
  open("checkin", { scope: "planner-calendar", date });
  expect(button("Save")).toBeDisabled();
  click("Good");
  entities.DailyCheckins.filter.mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce([{ id: "foreign", user_id: "other", date }])
    .mockResolvedValueOnce([{ id: "wrong-day", user_id: owner, date: "2026-04-01" }])
    .mockResolvedValueOnce([{ id: "current", user_id: owner, date }])
    .mockResolvedValueOnce([{ id: "current", user_id: owner, date, mood: 4 }]);
  for (let attempt = 0; attempt < 3; attempt++) {
    click("Save");
    await screen.findByRole("alert");
    expect(saved).not.toHaveBeenCalled();
    expect(entities.DailyCheckins.create).not.toHaveBeenCalled();
    expect(entities.DailyCheckins.update).not.toHaveBeenCalled();
  }
  click("Save");
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(entities.DailyCheckins.update).toHaveBeenCalledExactlyOnceWith("current", expect.objectContaining({ mood: 4 }));
});

it.each(["Taken", "Not taken"])("records the selected medication status %s and dose units", async status => {
  open("med");
  change(screen.getByLabelText("Name"), "My medication");
  change(screen.getByPlaceholderText("Dose"), "25");
  expect(button("Save")).toBeDisabled();
  click(status);
  click("Save");
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(entities.MedicationLogs.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    user_id: owner, taken: status === "Taken", dose: "25 mg",
  }));
});

it("does not claim a private export exclusion or discard the note", async () => {
  open("note");
  change(screen.getByRole("textbox"), "My words");
  fireEvent.click(screen.getByRole("checkbox"));
  click("Save");
  expect(await screen.findByRole("alert")).toHaveTextContent("excluded from exports");
  expect(entities.JournalEntries.create).not.toHaveBeenCalled();
  expect(saved).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox")).toHaveValue("My words");
});

it("retries only unconfirmed ritual steps and ignores blank rows", async () => {
  open("ritual");
  change(screen.getByLabelText("Ritual name"), "Evening");
  expect(button("Save")).toBeDisabled();
  change(screen.getByPlaceholderText("Add a step or item…"), "Read");
  click("Add item");
  click("Add item");
  change(screen.getAllByPlaceholderText("Add a step or item…")[2], "Stretch");
  entities.HabitLogs.create.mockImplementationOnce(async row => ({ id: "first", ...row }))
    .mockRejectedValueOnce(new Error("Offline"));
  click("Save");
  expect(await screen.findByRole("alert")).toHaveTextContent("Some steps were saved");
  click("Save");
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(entities.HabitLogs.create.mock.calls.map(([row]) => row.habit_type)).toEqual(["Read", "Stretch", "Stretch"]);
});

it("keeps a drink failure visible and confirms only the matching retry", async () => {
  open("meal", { scope: "today-calendar", date });
  entities.HydrationLog.create.mockRejectedValueOnce(new Error("Offline"));
  click("Log Water");
  await screen.findByRole("alert");
  expect(screen.queryByText("+1")).toBeNull();
  click("Log Water");
  expect(await screen.findByText("+1")).toBeVisible();
  expect(entities.DrinkLog.create).not.toHaveBeenCalled();
  expect(entities.HydrationLog.create).toHaveBeenCalledTimes(2);
  expect(entities.HydrationLog.create).toHaveBeenLastCalledWith(expect.objectContaining({
    user_id: owner, day_key: date, amount_ml: 250, source: "manual",
  }));
});

it("does not let an old write close a new form", async () => {
  let finish;
  entities.HydrationLog.create.mockImplementationOnce(row => new Promise(resolve => {
    finish = () => resolve({ id: "old", ...row });
  }));
  const form = open("hydration");
  click("Save");
  await waitFor(() => expect(entities.HydrationLog.create).toHaveBeenCalledOnce());
  form.unmount();
  open("hydration");
  await act(() => finish());
  expect(saved).not.toHaveBeenCalled();
});

it("retries only the check-in after a confirmed water entry and counts legacy drinks once", async () => {
  const selected = "2026-03-29";
  open("hydration", { scope: "today-calendar", date: selected });
  const historic = { id: "tea", user_id: owner, day_key: selected, drink_type: "tea", amount_ml: 240 };
  entities.DrinkLog.filter.mockResolvedValue([
    historic, { ...historic, id: "water", drink_type: "water", amount_ml: 100 },
    { ...historic, id: "alcohol", drink_type: "alcohol", amount_ml: 250 },
  ]);
  entities.DailyCheckins.filter.mockRejectedValueOnce(new Error("Offline"));
  entities.HydrationLog.create.mockImplementation(async data => {
    const record = { ...data, id: "glass" };
    entities.HydrationLog.filter.mockResolvedValue([record]);
    return record;
  });
  click("Save");
  await screen.findByRole("button", { name: "Retry check-in" });
  expect(button("Save")).toBeDisabled();
  expect(saved).not.toHaveBeenCalled();
  entities.DailyCheckins.create.mockImplementation(async data => {
    const record = { ...data, id: "day" };
    entities.DailyCheckins.filter.mockResolvedValue([record]);
    return record;
  });
  click("Retry check-in");
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(entities.HydrationLog.create).toHaveBeenCalledOnce();
  expect(entities.DailyCheckins.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    user_id: owner, date: selected, hydration_glasses: 590 / 250,
  }));
});

it("recovers a meal that landed despite a lost response without creating it twice", async () => {
  const draft = open("meal", { scope: "today-calendar", date });
  entities.MealLog.create.mockImplementationOnce(async data => {
    entities.MealLog.filter.mockResolvedValue([{ id: "landed", ...data }]);
    throw new Error("Lost response");
  });
  click("Morning");
  change(screen.getByPlaceholderText("What did you eat? Describe naturally…"), "Coffee and a pear");
  click("Log meal");
  await screen.findByRole("alert");
  expect(saved).not.toHaveBeenCalled();
  draft.unmount();
  open("meal", { scope: "today-calendar", date });
  click("Morning");
  change(screen.getByPlaceholderText("What did you eat? Describe naturally…"), "Coffee and a pear");
  click("Log meal");
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(entities.MealLog.create).toHaveBeenCalledOnce();
});

it("requires explicit medication status even when the voice parser supplies one", async () => {
  entities.UserProfile.filter.mockResolvedValue([{ id: "profile", user_id: owner, consent_ai_processing: true }]);
  let speech;
  vi.stubGlobal("SpeechRecognition", class {
    start() { speech = this; }
  });
  base44.integrations.Core.InvokeLLM.mockResolvedValue('{"intent":"log_medication","title":"My medicine","taken":true}');
  render(<TypeGrid ownerId={owner} onPick={vi.fn()} />);
  fireEvent.click(screen.getAllByRole("button")[0]);
  await act(async () => {
    speech.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "My medicine" } }] });
    await speech.onend();
  });
  expect(button("Save")).toBeDisabled();
  click("Not taken");
  click("Save");
  await screen.findByText("Saved");
  expect(entities.MedicationLogs.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ taken: false }));
});

it("keeps manual meal logging available without sending food details when consent is absent", async () => {
  open("meal", { scope: "today-calendar", date });
  change(screen.getByPlaceholderText("What did you eat? Describe naturally…"), "A pear");
  click("Log meal");
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(entities.UserProfile.filter).not.toHaveBeenCalled();
  expect(entities.MealLog.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ raw_text: "A pear", day_key: date }));
  expect(base44.functions.invoke).not.toHaveBeenCalled();
});

it("does not send spoken words to the parser without verified AI consent", async () => {
  let speech;
  vi.stubGlobal("SpeechRecognition", class { start() { speech = this; } });
  render(<TypeGrid ownerId={owner} onPick={vi.fn()} />);
  fireEvent.click(screen.getAllByRole("button")[0]);
  await act(async () => {
    speech.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "A private meal" } }] });
    await speech.onend();
  });
  expect(screen.getByText(/Voice needs AI insights/)).toBeVisible();
  expect(base44.integrations.Core.InvokeLLM).not.toHaveBeenCalled();
});

it("keeps manual meals separate from AI and cycle data even with AI enabled", async () => {
  entities.UserProfile.filter.mockResolvedValue([{
    id: "profile", user_id: owner, consent_ai_processing: true, consent_cycle_data: false, last_period_start_date: date,
  }]);
  open("meal", { scope: "today-calendar", date });
  change(screen.getByPlaceholderText("What did you eat? Describe naturally…"), "Fruit");
  click("Log meal");
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(base44.functions.invoke).not.toHaveBeenCalled();
  expect(entities.MealLog.create.mock.calls[0][0]).not.toHaveProperty("cycle_phase_at_log");
  expect(entities.MealLog.update).not.toHaveBeenCalled();
});
