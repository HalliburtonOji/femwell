import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const api = vi.hoisted(() => ({
  me: vi.fn(), checkinsFilter: vi.fn(), checkinsCreate: vi.fn(), checkinsUpdate: vi.fn(),
  plansFilter: vi.fn(), mealsFilter: vi.fn(),
}));
vi.mock("@/api/base44Client", () => ({ base44: {
  auth: { me: api.me },
  entities: {
    DailyCheckins: { filter: api.checkinsFilter, create: api.checkinsCreate, update: api.checkinsUpdate },
    PlannerItems: { filter: api.plansFilter },
    MealLog: { filter: api.mealsFilter },
  },
} }));
vi.mock("@/hooks/useCycleDay", () => ({ useCycleDay: () => ({ phase: "unknown" }) }));
vi.mock("@/utils/userProfile", () => ({ displayFirstName: () => "Jess" }));
import MorningBriefSheet from "./MorningBriefSheet";

it("loads the ordered full schedule and owner meal only when the glance opens", async () => {
  api.plansFilter.mockResolvedValue([
    row("owner-A", { id: "evening", title: "Dinner", time: "19:00" }),
    row("owner-A", { id: "morning", title: "Breakfast", start_time: "08:00" }),
  ]);
  api.mealsFilter.mockResolvedValue([{ id: "meal", user_id: "owner-A", day_key: date(), meal_type: "breakfast" }]);
  render(<MorningBriefSheet user={{ id: "owner-A" }} profile={{}} onDismiss={vi.fn()} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Mood: Good" })).toBeEnabled());
  expect(api.plansFilter).not.toHaveBeenCalled();
  expect(api.mealsFilter).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(/Today, at a glance/));
  await screen.findByText("Breakfast · 08:00");
  expect(api.plansFilter).toHaveBeenCalledWith({ user_id: "owner-A", date: date() }, "-created_date", 50, 0);
  expect(screen.getByText("breakfast logged")).toBeInTheDocument();
});

it("withdraws an unverified glance and retries without showing a foreign item", async () => {
  api.plansFilter.mockResolvedValueOnce([row("other", { title: "Private appointment" })]);
  render(<MorningBriefSheet user={{ id: "owner-A" }} profile={{}} onDismiss={vi.fn()} />);
  fireEvent.click(screen.getByText(/Today, at a glance/));
  await screen.findByText(/Today’s details couldn’t load/);
  expect(screen.queryByText(/Private appointment/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Nothing in today’s notes yet.")).toBeInTheDocument();
});

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const date = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const row = (uid, values = {}) => ({ id: `row-${uid}`, user_id: uid, date: date(), ...values });

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  api.me.mockResolvedValue({ id: "owner-A" });
  let saved = null;
  api.checkinsFilter.mockImplementation(async ({ user_id }) => saved?.user_id === user_id ? [saved] : []);
  api.plansFilter.mockResolvedValue([]);
  api.mealsFilter.mockResolvedValue([]);
  api.checkinsCreate.mockImplementation(async (payload) => {
    saved = row(payload.user_id, payload);
    return saved;
  });
  api.checkinsUpdate.mockImplementation(async (id, payload) => {
    saved = { ...saved, id, ...payload };
    return saved;
  });
});
afterEach(() => { vi.clearAllMocks(); });

it("serialises rapid mood and energy into one owned row with acknowledged values", async () => {
  const first = deferred();
  api.checkinsCreate.mockReturnValueOnce(first.promise);
  render(<MorningBriefSheet user={{ id: "owner-A" }} profile={{}} onDismiss={vi.fn()} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Mood: Good" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Mood: Good" }));
  await waitFor(() => expect(api.checkinsCreate).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole("button", { name: /Energy & sleep/ }));
  fireEvent.click(screen.getByRole("button", { name: "Energy: 3 of 5" }));
  expect(api.checkinsUpdate).not.toHaveBeenCalled();
  const saved = row("owner-A", api.checkinsCreate.mock.calls[0][0]);
  api.checkinsFilter.mockResolvedValueOnce([saved]).mockResolvedValueOnce([saved])
    .mockResolvedValueOnce([{ ...saved, energy: 3, energy_level: 3 }]);
  api.checkinsUpdate.mockResolvedValueOnce({ ...saved, energy: 3, energy_level: 3 });
  await act(async () => first.resolve(saved));
  await waitFor(() => expect(api.checkinsUpdate).toHaveBeenCalledTimes(1));
  expect(api.checkinsUpdate.mock.calls[0][0]).toBe("row-owner-A");
  expect(api.checkinsCreate.mock.calls[0][0]).toEqual(expect.objectContaining({ mood: 4, mood_score: 4 }));
  expect(api.checkinsUpdate.mock.calls[0][1]).toEqual(expect.objectContaining({ energy: 3, energy_level: 3 }));
  await waitFor(() => expect(screen.getByText("Saved")).toBeInTheDocument());
});

it("never writes the previous owner's row after an account change", async () => {
  api.checkinsFilter.mockImplementation(async ({ user_id }) => user_id === "owner-A" ? [row("owner-A", { mood: 2 })] : []);
  const { rerender } = render(<MorningBriefSheet user={{ id: "owner-A" }} profile={{}} onDismiss={vi.fn()} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Mood: Low" })).toHaveAttribute("aria-pressed", "true"));
  api.me.mockResolvedValue({ id: "owner-B" });
  rerender(<MorningBriefSheet user={{ id: "owner-B" }} profile={{}} onDismiss={vi.fn()} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Mood: Good" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Mood: Good" }));
  await waitFor(() => expect(api.checkinsCreate).toHaveBeenCalledTimes(1));
  expect(api.checkinsCreate.mock.calls[0][0].user_id).toBe("owner-B");
  expect(api.checkinsUpdate).not.toHaveBeenCalled();
});

it("does not overwrite a newer energy value when only mood is changed", async () => {
  const original = row("owner-A", { mood: 2, energy: 1 });
  const updated = { ...original, mood: 4, mood_score: 4, energy: 5 };
  api.checkinsFilter.mockResolvedValueOnce([original]).mockResolvedValueOnce([{ ...original, energy: 5 }])
    .mockResolvedValue([updated]);
  api.checkinsUpdate.mockResolvedValueOnce(updated);
  render(<MorningBriefSheet user={{ id: "owner-A" }} profile={{}} onDismiss={vi.fn()} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Mood: Low" })).toHaveAttribute("aria-pressed", "true"));
  fireEvent.click(screen.getByRole("button", { name: "Mood: Good" }));
  await waitFor(() => expect(api.checkinsUpdate).toHaveBeenCalledTimes(1));
  expect(api.checkinsUpdate.mock.calls[0][1]).toEqual(expect.objectContaining({ mood: 4, mood_score: 4 }));
  expect(api.checkinsUpdate.mock.calls[0][1]).not.toHaveProperty("energy");
  expect(api.checkinsUpdate.mock.calls[0][1]).not.toHaveProperty("energy_level");
});

it("does not accept a partial check-in or confirm a flagged update", async () => {
  const initial = row("owner-A", { mood: 4, energy: 3 });
  api.checkinsFilter.mockResolvedValueOnce([{ ...initial, partial: true }]).mockResolvedValue([initial]);
  render(<MorningBriefSheet user={{ id: "owner-A" }} profile={{}} onDismiss={vi.fn()} />);
  const choice = screen.getByRole("button", { name: "Mood: Very good" });
  await screen.findByText(/Couldn’t confirm this check-in/);
  expect(choice).toBeDisabled();
  expect(api.checkinsUpdate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(choice).toBeEnabled());
  expect(screen.getByRole("button", { name: "Mood: Good" })).toHaveAttribute("aria-pressed", "true");
  const updated = { ...initial, mood: 5, mood_score: 5 };
  api.checkinsUpdate.mockResolvedValueOnce({ ...updated, failed: true });
  fireEvent.click(choice);
  await screen.findByText(/Couldn’t confirm this check-in/);
  expect(screen.queryByText("Saved")).toBeNull();
  api.checkinsFilter.mockResolvedValue([updated]);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await screen.findByText("Saved");
  expect(api.checkinsUpdate).toHaveBeenCalledTimes(1);
});

it("does not report saved if the signed-in owner changes during a pending write", async () => {
  const pending = deferred();
  api.checkinsCreate.mockReturnValueOnce(pending.promise);
  render(<MorningBriefSheet user={{ id: "owner-A" }} profile={{}} onDismiss={vi.fn()} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Mood: Good" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Mood: Good" }));
  await waitFor(() => expect(api.checkinsCreate).toHaveBeenCalledTimes(1));
  api.me.mockResolvedValue({ id: "owner-B" });
  await act(async () => pending.resolve(row("owner-A", { mood: 4, mood_score: 4 })));
  await waitFor(() => expect(screen.getByText(/Couldn’t confirm this check-in/)).toBeInTheDocument());
  expect(screen.queryByText("Saved")).not.toBeInTheDocument();
});

it("does not create on a failed initial read and offers a real retry", async () => {
  api.checkinsFilter.mockRejectedValueOnce(new Error("offline")).mockResolvedValue([]);
  render(<MorningBriefSheet user={{ id: "owner-A" }} profile={{}} onDismiss={vi.fn()} />);
  await waitFor(() => expect(screen.getByText(/Couldn’t confirm this check-in/)).toBeInTheDocument());
  expect(screen.getByRole("button", { name: "Mood: Good" })).toBeDisabled();
  expect(api.checkinsCreate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Mood: Good" })).toBeEnabled());
  expect(screen.queryByText("Saved")).not.toBeInTheDocument();
});

it("reconciles an uncertain create before a retry, without a duplicate", async () => {
  const owner = "owner-retry";
  api.me.mockResolvedValue({ id: owner });
  api.checkinsFilter.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([row(owner, { mood: 4, mood_score: 4 })]);
  api.checkinsCreate.mockRejectedValueOnce(new Error("timeout"));
  render(<MorningBriefSheet user={{ id: owner }} profile={{}} onDismiss={vi.fn()} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Mood: Good" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Mood: Good" }));
  await waitFor(() => expect(screen.getByText(/Couldn’t confirm this check-in/)).toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(screen.getByText("Saved")).toBeInTheDocument());
  expect(api.checkinsCreate).toHaveBeenCalledTimes(1);
});

it("opens a proper dialog, labels choices and dismisses with Escape", async () => {
  const dismiss = vi.fn();
  render(<MorningBriefSheet user={{ id: "owner-A" }} profile={{}} onDismiss={dismiss} />);
  const dialog = screen.getByRole("dialog", { name: /Good .*Jess/ });
  expect(dialog).toHaveAttribute("open");
  expect(screen.getByRole("button", { name: "Not now, close morning brief" })).toHaveFocus();
  expect(screen.getByRole("button", { name: "Mood: Very low" })).toHaveAttribute("aria-pressed", "false");
  fireEvent(dialog, new Event("cancel", { bubbles: true, cancelable: true }));
  expect(dismiss).toHaveBeenCalledTimes(1);
});
