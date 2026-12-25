import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import CheckinModal from "./CheckinModal";
import { quickDay, readQuickCheckin, saveQuickCheckin } from "./quickCheckin";

const api = vi.hoisted(() => ({
  me: vi.fn(), filter: vi.fn(), create: vi.fn(), update: vi.fn(),
  water: vi.fn(), readWater: vi.fn(), drink: vi.fn(), readDrink: vi.fn(),
}));
vi.mock("@/api/base44Client", () => ({ base44: { auth: { me: api.me }, entities: {
  DailyCheckins: api,
  HydrationLog: { create: api.water, filter: api.readWater },
  DrinkLog: { create: api.drink, filter: api.readDrink },
} } }));

const owner = "fixture";
const launch = { owner, date: quickDay(), active: () => true };
const row = { user_id: owner, date: launch.date, id: "today", mood_tags: ["Calm"], sleep_hours: 8 };
let stored;
beforeEach(() => {
  vi.resetAllMocks();
  localStorage.removeItem("femwell_pending_queue");
  stored = null;
  api.me.mockResolvedValue({ id: owner });
  api.filter.mockImplementation(async () => stored ? [stored] : []);
  api.create.mockImplementation(async body => stored = { ...body, id: "today" });
  api.update.mockImplementation(async (_, body) => stored = { ...stored, ...body });
  api.readWater.mockResolvedValue([]);
  api.readDrink.mockResolvedValue([]);
});

it("retries a water entry by ID, then retries only its check-in if the mirror fails", async () => {
  const day = "2026-12-17";
  render(<CheckinModal userId={owner} initialTab="nutrition" dateStr={day} onClose={vi.fn()} />);
  const add = screen.getByRole("button", { name: "+500ml" });
  api.water.mockImplementationOnce(async data => ({ ...data, id: "glass", failed: true }));
  fireEvent.click(add);
  fireEvent.click(add);
  await screen.findByRole("alert");
  expect(api.water).toHaveBeenCalledOnce();
  expect(api.create).not.toHaveBeenCalled();
  api.readWater.mockResolvedValue([{ id: "glass", ...api.water.mock.calls[0][0] }]);
  api.filter.mockRejectedValueOnce(new Error("Offline"));
  fireEvent.click(add);
  const retry = await screen.findByRole("button", { name: "Retry check-in" });
  fireEvent.click(retry);
  await waitFor(() => expect(stored).toMatchObject({ user_id: owner, date: day, hydration_glasses: 2 }));
  expect(api.water).toHaveBeenCalledOnce();
  expect(api.drink).not.toHaveBeenCalled();
  expect(api.create).toHaveBeenCalledOnce();
});

it("keeps a custom drink draft if ownership changes and never sends it to the next account", async () => {
  render(<CheckinModal userId={owner} initialTab="nutrition" dateStr="2026-12-18" onClose={vi.fn()} />);
  await waitFor(() => expect(api.readDrink).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "+ Custom drink" }));
  const input = screen.getByPlaceholderText(/Drink name/);
  fireEvent.change(input, { target: { value: "Lemon cordial" } });
  api.me.mockResolvedValue({ id: "other" });
  fireEvent.click(screen.getByRole("button", { name: "Log drink" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(input).toHaveValue("Lemon cordial");
  expect(api.drink).not.toHaveBeenCalled();
});

it("loads the day and writes only explicitly changed values, without defaults", async () => {
  const onClose = vi.fn();
  render(<CheckinModal existing={await readQuickCheckin(owner, launch.date)} userId={owner}
    onClose={onClose} onSave={(_, patch) => saveQuickCheckin(launch, null, patch)} />);
  fireEvent.click(screen.getByRole("button", { name: "Calm" }));
  const save = screen.getByRole("button", { name: "Save check-in" });
  fireEvent.click(save);
  fireEvent.click(save);
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.create).toHaveBeenCalledExactlyOnceWith({
    user_id: owner, date: launch.date, mood_tags: ["Calm"], updated_at: expect.any(String),
  });
});

it("preserves stored values and keeps an unconfirmed draft open", async () => {
  stored = row;
  api.update.mockResolvedValueOnce({ ...row, user_id: "other" });
  const onClose = vi.fn();
  render(<CheckinModal existing={row} userId={owner} onClose={onClose}
    onSave={(_, patch) => saveQuickCheckin(launch, row, patch)} />);
  fireEvent.click(screen.getByRole("button", { name: "Happy" }));
  fireEvent.click(screen.getByRole("button", { name: "Save check-in" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Save check-in" }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(stored).toMatchObject({ sleep_hours: 8, mood_tags: ["Calm", "Happy"] });
});

it("reconciles a lost receipt without creating a second day", async () => {
  const patch = { notes: "A short walk" };
  api.create.mockImplementationOnce(async body => {
    stored = { ...body, id: "today" };
    throw new Error("Lost receipt");
  });
  await expect(saveQuickCheckin(launch, null, patch)).rejects.toThrow();
  await expect(saveQuickCheckin(launch, null, patch)).resolves.toMatchObject(patch);
  expect(api.create).toHaveBeenCalledOnce();
});

it("keeps an unrelated newer change and refuses a conflicting edit", async () => {
  stored = { ...row, mood_tags: ["Sad"] };
  await expect(saveQuickCheckin(launch, row, { mood_tags: ["Calm", "Happy"] })).rejects.toThrow();
  expect(api.update).not.toHaveBeenCalled();
  await saveQuickCheckin(launch, row, { notes: "A quiet day" });
  expect(stored.mood_tags).toEqual(["Sad"]);
});

it("keeps a hydration mirror created after opening and refuses a competing field", async () => {
  stored = { id: row.id, user_id: owner, date: launch.date, hydration_glasses: 1.5 };
  await saveQuickCheckin(launch, null, { energy: 4 });
  expect(stored).toMatchObject({ hydration_glasses: 1.5, energy: 4 });
  await expect(saveQuickCheckin(launch, null, { energy: 2 })).rejects.toThrow("Check-in changed");
  expect(api.update).toHaveBeenCalledOnce();
  expect(api.create).not.toHaveBeenCalled();
});

it("rechecks a late edit before a retry can send another write", async () => {
  vi.useFakeTimers();
  try {
    stored = row;
    let finish;
    api.update.mockImplementationOnce((_, body) => new Promise(resolve => {
      finish = () => resolve(stored = { ...row, ...body });
    }));
    const patch = { energy: 4 };
    const expired = expect(saveQuickCheckin(launch, row, patch)).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(8000);
    await expired;
    const retry = saveQuickCheckin(launch, row, patch);
    await vi.advanceTimersByTimeAsync(100);
    expect(api.update).toHaveBeenCalledOnce();
    finish();
    await expect(retry).resolves.toMatchObject(patch);
    expect(api.update).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it("refuses a foreign or duplicate day or an unverified account", async () => {
  api.filter.mockResolvedValueOnce([{ ...row, user_id: "other" }]).mockResolvedValueOnce([row, row]);
  await expect(readQuickCheckin(owner, launch.date)).rejects.toThrow();
  await expect(readQuickCheckin(owner, launch.date)).rejects.toThrow();
  api.me.mockResolvedValueOnce({ id: owner }).mockResolvedValueOnce({ id: "new" });
  await expect(saveQuickCheckin(launch, null, { mood: 3 })).rejects.toThrow();
  expect(api.create).not.toHaveBeenCalled();
});

it("keeps the draft private if the launcher closes during lookup", async () => {
  let active = true;
  api.filter.mockImplementationOnce(async () => { active = false; return []; });
  await expect(saveQuickCheckin({ ...launch, active: () => active }, null, { mood: 4 })).rejects.toThrow();
  expect(api.create).not.toHaveBeenCalled();
});

it("does not write on an unchanged check-in or cancellation", async () => {
  const close = vi.fn();
  render(<CheckinModal existing={row} userId={owner} onClose={close}
    onSave={(_, patch) => saveQuickCheckin(launch, row, patch)} />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save check-in" })));
  expect(close).toHaveBeenCalledOnce();
  expect(api.filter).not.toHaveBeenCalled();
  expect(api.update).not.toHaveBeenCalled();
});
