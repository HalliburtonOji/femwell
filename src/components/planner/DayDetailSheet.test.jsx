import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { format, addDays } from "date-fns";
import DayDetailSheet from "./DayDetailSheet";

const api = vi.hoisted(() => ({ auth: { me: vi.fn() }, entities: {} }));
vi.mock("@/api/base44Client", () => ({ base44: api }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
import { toast } from "sonner";

const userId = "owner";
const date = new Date(2024, 5, 3);
const fields = { user_id: userId, date: format(date, "yyyy-MM-dd") };
const original = { ...fields, id: "checkin", sleep_hours: 0, mood: 3, notes: "Original" };
const changed = vi.fn();
let records;
beforeEach(() => {
  vi.resetAllMocks();
  changed.mockReset();
  records = { DailyCheckins: [original], UserProfile: [{ id: "profile", user_id: userId }] };
  api.auth.me.mockResolvedValue({ id: userId });
  const names = ["DailyCheckins", "SymptomLogs", "HabitLogs", "CycleEvents", "MedicationLogs", "PersonalTasks", "UserProfile"];
  api.entities = Object.fromEntries(names.map(name => [name, {
    filter: vi.fn(async query => (records[name] || []).filter(row =>
      Object.entries(query).every(([key, value]) => row[key] === value))),
    create: vi.fn(async data => {
      const row = { ...data, id: "new-" + name };
      records[name] = [...(records[name] || []), row];
      return row;
    }),
    update: vi.fn(async (id, patch) => {
      records[name] = records[name].map(row => row.id === id ? { ...row, ...patch } : row);
      return records[name].find(row => row.id === id);
    }),
    delete: vi.fn(async id => { records[name] = records[name].filter(row => row.id !== id); }),
  }]));
});

const button = name => screen.getByRole("button", { name });
const click = name => fireEvent.click(button(name));
const open = (day = date) => render(<DayDetailSheet date={day} userId={userId} onDataChanged={changed} onClose={vi.fn()} />);
async function tab(name) {
  await waitFor(() => expect(screen.queryByText("Checking this day…")).toBeNull());
  click(name);
}

it("keeps zero hours, rejects a foreign receipt and retries without clearing the draft", async () => {
  api.entities.DailyCheckins.update.mockResolvedValueOnce({ id: "wrong", user_id: "foreign" });
  open();
  await tab("Check-in");
  expect(screen.getByLabelText("Sleep (hours)")).toHaveValue(0);
  const notes = screen.getByLabelText("Notes");
  fireEvent.change(notes, { target: { value: "Revised" } });
  click("Update Check-in");
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(notes).toHaveValue("Revised");
  expect(changed).not.toHaveBeenCalled();
  expect(toast.success).not.toHaveBeenCalled();
  click("Update Check-in");
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
  expect(records.DailyCheckins[0]).toMatchObject({ notes: "Revised", sleep_hours: 0 });
  expect(api.entities.HabitLogs.filter).toHaveBeenCalledOnce();
});

it("does not create another check-in when the day changes after the initial read", async () => {
  records.DailyCheckins = [];
  open();
  await tab("Check-in");
  records.DailyCheckins = [original];
  click("Save Check-in");
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(api.entities.DailyCheckins.create).not.toHaveBeenCalled();
});

it("retries a failed day read and refuses to edit a duplicate check-in", async () => {
  records.DailyCheckins = [original, { ...original, id: "extra" }];
  open();
  expect(await screen.findByRole("alert")).toHaveTextContent("verify this day");
  records.DailyCheckins = [original];
  click("Try again");
  await tab("Check-in");
  expect(screen.getByLabelText("Notes")).toHaveValue("Original");
});

it("unlocks the original day’s check-in at midnight without reloading its data", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date(2024, 5, 2, 23, 55));
    open();
    await tab("Check-in");
    expect(screen.queryByLabelText("Notes")).toBeNull();
    vi.setSystemTime(new Date(2024, 5, 3));
    act(() => window.dispatchEvent(new Event("focus")));
    expect(screen.getByLabelText("Notes")).toHaveValue("Original");
    expect(api.entities.DailyCheckins.filter).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it("blocks health logs on a future date while allowing tasks", async () => {
  open(addDays(new Date(), 2));
  await tab("Meds");
  expect(screen.queryByText("Log medication")).toBeNull();
  click("Check-in");
  expect(screen.queryByText("Save Check-in")).toBeNull();
  click("Tasks");
  click("Add task");
  fireEvent.change(screen.getByPlaceholderText("Task title..."), { target: { value: "Call" } });
  click("Save task");
  expect(await screen.findByText("Call")).toBeVisible();
  expect(records.PersonalTasks[0].completed).toBe(false);
  expect(api.entities.MedicationLogs.create).not.toHaveBeenCalled();
});

it("only confirms the period after the profile anchor has been updated", async () => {
  open();
  await tab("Cycle");
  click("Log cycle event");
  click("Save");
  await waitFor(() => expect(records.UserProfile[0].last_period_start_date).toBe(fields.date));
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
  expect(records.CycleEvents[0]).toMatchObject({ type: "PeriodStart", flow_level: "medium", ...fields });
});

it("checks the account again before confirming removal", async () => {
  records.MedicationLogs = [{ ...fields, id: "one", item_name: "Example", taken: true }];
  open();
  await tab("Meds");
  click("Remove Example");
  api.auth.me.mockResolvedValue({ id: "foreign" });
  click("Confirm removal");
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(api.entities.MedicationLogs.delete).not.toHaveBeenCalled();
  expect(changed).not.toHaveBeenCalled();
});
