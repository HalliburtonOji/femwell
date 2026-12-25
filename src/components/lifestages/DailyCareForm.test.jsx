import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import CheckinModal from "../today/CheckinModal";
import DailyCareForm from "./DailyCareForm";
import { careAverage, careDate, recentCareDays } from "./dailyCare";
import { format, subDays } from "date-fns";

const api = vi.hoisted(() => ({
  auth: { me: vi.fn() },
  entities: Object.fromEntries(["UserProfile", "PregnancyProfile", "PregnancyDailyLog", "MenopauseProfile", "MenopauseDailyLog"]
    .map(name => [name, { filter: vi.fn(), create: vi.fn(), update: vi.fn() }])),
}));
vi.mock("@/api/base44Client", () => ({ base44: api }));
const { UserProfile, PregnancyProfile, PregnancyDailyLog, MenopauseProfile, MenopauseDailyLog } = api.entities;
const owner = "owner";
const profile = { id: "profile", user_id: owner };
const date = "2025-03-30";
const modal = () => <CheckinModal initialTab="pregnancy" userId={owner} dateStr={date} onClose={vi.fn()} />;
const note = () => screen.getByLabelText("Pregnancy notes");
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save pregnancy log" }));

beforeEach(() => {
  vi.resetAllMocks();
  api.auth.me.mockResolvedValue({ id: owner });
  for (const entity of [UserProfile, PregnancyProfile, MenopauseProfile]) entity.filter.mockResolvedValue([profile]);
  for (const entity of [PregnancyDailyLog, MenopauseDailyLog]) {
    let rows = [];
    entity.filter.mockImplementation(async query => rows.filter(row =>
      Object.entries(query).every(([key, value]) => row[key] === value)));
    entity.create.mockImplementation(async fields => {
      const row = { ...fields, id: "log" };
      rows.push(row);
      return row;
    });
    entity.update.mockImplementation(async (id, patch) => {
      rows = rows.map(row => row.id === id ? { ...row, ...patch } : row);
      return rows.find(row => row.id === id);
    });
  }
});

it("loads only the selected date and stage and retains drafts on a tab switch", async () => {
  render(modal());
  await screen.findByLabelText("Pregnancy notes");
  expect(PregnancyDailyLog.filter).toHaveBeenCalledWith({ user_id: owner, date }, "-date", 2);
  expect(MenopauseProfile.filter).not.toHaveBeenCalled();
  fireEvent.change(note(), { target: { value: "Draft" } });
  fireEvent.click(screen.getByRole("button", { name: "Menopause" }));
  await screen.findByLabelText("Menopause notes");
  fireEvent.click(screen.getByRole("button", { name: "Pregnancy" }));
  expect(note()).toHaveValue("Draft");
  save();
  await screen.findByText("Saved");
  expect(PregnancyDailyLog.create).toHaveBeenCalledWith(expect.objectContaining({ user_id: owner, date, notes: "Draft" }));
  expect(MenopauseDailyLog.create).not.toHaveBeenCalled();
});

it("blocks unverified and duplicate loads without creating replacement rows", async () => {
  PregnancyDailyLog.filter.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce([
    { id: "a", user_id: owner, date }, { id: "b", user_id: owner, date },
  ]);
  render(modal());
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByRole("alert");
  expect(screen.queryByLabelText("Pregnancy notes")).toBeNull();
  expect(PregnancyDailyLog.create).not.toHaveBeenCalled();
});

it("pauses denied health access and rechecks it before saving", async () => {
  render(modal());
  await screen.findByLabelText("Pregnancy notes");
  UserProfile.filter.mockResolvedValue([{ ...profile, consent_health_data: false }]);
  save();
  expect(await screen.findByText(/Health logging is paused/)).toBeVisible();
  expect(note()).toBeDisabled();
  expect(PregnancyDailyLog.create).not.toHaveBeenCalled();
});

it("omits declined mood metrics and confirms only the submitted values", async () => {
  UserProfile.filter.mockResolvedValue([{ ...profile, consent_mood_data: false }]);
  render(modal());
  await screen.findByLabelText("Pregnancy notes");
  expect(screen.getByRole("slider", { name: "Mood" })).toBeDisabled();
  save();
  await screen.findByText("Saved");
  expect(PregnancyDailyLog.create.mock.calls[0][0]).not.toHaveProperty("mood");
  expect(PregnancyDailyLog.create.mock.calls[0][0]).not.toHaveProperty("energy");
});

it("reconciles an interrupted create without a duplicate", async () => {
  const create = PregnancyDailyLog.create.getMockImplementation();
  PregnancyDailyLog.create.mockImplementationOnce(async fields => {
    await create(fields);
    throw new Error("offline");
  });
  render(modal());
  await screen.findByLabelText("Pregnancy notes");
  fireEvent.change(note(), { target: { value: "First" } });
  save();
  await screen.findByRole("alert");
  expect(note()).toHaveValue("First");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("Saved");
  expect(PregnancyDailyLog.create).toHaveBeenCalledOnce();
});

it("keeps a changed note when the returned update belongs to a different record", async () => {
  await PregnancyDailyLog.create({ user_id: owner, date, notes: "Before" });
  PregnancyDailyLog.update.mockResolvedValueOnce({ id: "other", user_id: owner });
  render(modal());
  await screen.findByDisplayValue("Before");
  fireEvent.change(note(), { target: { value: "After" } });
  save();
  await screen.findByRole("alert");
  expect(note()).toHaveValue("After");
  expect(screen.queryByText("Saved")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("Saved");
  expect(PregnancyDailyLog.update).toHaveBeenCalledTimes(2);
});

it("never treats a partial daily read as a new day", async () => {
  PregnancyDailyLog.filter.mockResolvedValueOnce(Object.assign([], { partial: true }));
  render(modal());
  await screen.findByRole("alert");
  expect(screen.queryByLabelText("Pregnancy notes")).toBeNull();
  expect(PregnancyDailyLog.create).not.toHaveBeenCalled();
});

it("coalesces rapid slider changes into one owner-scoped autosave", async () => {
  render(<DailyCareForm name="Pregnancy" owner={owner} autosave />);
  const energy = await screen.findByRole("slider", { name: "Energy" });
  fireEvent.change(energy, { target: { value: "4" } });
  fireEvent.change(energy, { target: { value: "5" } });
  await screen.findByText("Saved");
  expect(PregnancyDailyLog.create).toHaveBeenCalledOnce();
  expect(PregnancyDailyLog.create).toHaveBeenCalledWith(expect.objectContaining({ date: careDate(), energy: 5 }));
  expect(PregnancyDailyLog.create.mock.calls[0][0]).not.toHaveProperty("mood");
});

it("discards a delayed daily read after account replacement", async () => {
  let finish;
  PregnancyDailyLog.filter.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const view = render(modal());
  await waitFor(() => expect(finish).toBeDefined());
  api.auth.me.mockResolvedValue({ id: "other" });
  view.rerender(<CheckinModal initialTab="pregnancy" userId="other" dateStr={date} onClose={vi.fn()} />);
  await act(async () => finish([{ id: "old", user_id: owner, date, notes: "Private" }]));
  expect(screen.queryByDisplayValue("Private")).toBeNull();
  expect(PregnancyDailyLog.create).not.toHaveBeenCalled();
});

it("counts only actual ratings in the local date window", () => {
  const logs = [0, 1, 2, 7].map((offset, index) => ({
    date: format(subDays(new Date(), offset), "yyyy-MM-dd"), energy: [4, undefined, 2, 5][index],
  }));
  expect(careAverage(recentCareDays(logs, 7), "energy")).toBe("3.0");
  expect(careAverage(logs, "mood")).toBeNull();
});
