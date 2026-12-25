import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import CycleSettings from "./CycleSettings";
import { computeCycleDay } from "@/hooks/useCycleDay";

const api = vi.hoisted(() => ({
  owner: "owner",
  auth: { me: vi.fn() },
  entities: { UserProfile: { filter: vi.fn(), update: vi.fn() } },
}));
vi.mock("@/api/base44Client", () => ({ base44: api }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: api.owner } }) }));

const { me } = api.auth;
const { filter, update } = api.entities.UserProfile;
const profile = {
  user_id: "owner", id: "profile", life_stage: "teen",
  cycle_avg_length: 30, period_length: 6, last_period_start_date: "2026-01-02",
};
const save = () => screen.getByRole("button", { name: "Save changes" });
const cycle = () => screen.getByRole("slider", { name: "Average cycle length" });

function CurrentRoute() {
  const { pathname, search, hash } = useLocation();
  return <span>{pathname + search + hash}</span>;
}

function open(entries = ["/CycleSettings"]) {
  render(
    <MemoryRouter initialEntries={entries}>
      <CycleSettings />
      <CurrentRoute />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  api.owner = "owner";
  me.mockResolvedValue({ id: "owner" });
  filter.mockResolvedValue([profile]);
});

it("uses defaults and keeps the original limits and accessible controls", async () => {
  filter.mockResolvedValue([{ id: "empty", user_id: "owner" }]);
  open();
  await screen.findByRole("button", { name: "Save changes" });
  expect(cycle()).toHaveValue("28");
  expect(cycle()).toHaveAttribute("min", "21");
  expect(cycle()).toHaveAttribute("max", "40");
  const period = screen.getByRole("slider", { name: "Period duration" });
  expect(period).toHaveValue("5");
  expect(period).toHaveAttribute("min", "2");
  expect(period).toHaveAttribute("max", "10");
  expect(screen.getByLabelText("Last period start date")).toHaveValue("");
});

it("hides settings after failed reads and retries with the richest owned profile", async () => {
  filter.mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce([{ ...profile, user_id: "other" }])
    .mockResolvedValueOnce([{ id: "empty", user_id: "owner" }, profile]);
  open();
  for (let attempt = 0; attempt < 2; attempt++) {
    await screen.findByRole("alert");
    expect(screen.queryByRole("slider")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  }
  expect(await screen.findByRole("note")).toBeInTheDocument();
  expect(cycle()).toHaveValue("30");
  expect(me).toHaveBeenCalledWith({ fresh: true });
  expect(update).not.toHaveBeenCalled();
});

it("withholds private data if the account changes during a read", async () => {
  me.mockResolvedValueOnce({ id: "owner" }).mockResolvedValue({ id: "other" });
  open();
  await screen.findByRole("alert");
  expect(screen.queryByLabelText("Last period start date")).toBeNull();
});

it.each(["account", "profile"])("blocks writes and clears the draft when the %s changes", async kind => {
  open();
  await screen.findByRole("button", { name: "Save changes" });
  fireEvent.change(cycle(), { target: { value: "32" } });
  if (kind === "account") me.mockResolvedValue({ id: "other" });
  else filter.mockResolvedValue([{ ...profile, id: "replacement" }]);
  fireEvent.click(save());
  await screen.findByRole("alert");
  expect(update).not.toHaveBeenCalled();
  expect(screen.queryByRole("slider")).toBeNull();
});

it("keeps a draft on failure and confirms the saved values on retry", async () => {
  update.mockRejectedValueOnce(new Error("Offline"));
  open();
  await screen.findByRole("button", { name: "Save changes" });
  fireEvent.change(cycle(), { target: { value: "32" } });
  fireEvent.change(screen.getByLabelText("Last period start date"), { target: { value: "" } });
  fireEvent.click(save());
  await screen.findByRole("alert");
  expect(cycle()).toHaveValue("32");
  const patch = { cycle_avg_length: 32, period_length: 6, last_period_start_date: null };
  update.mockImplementationOnce(async () => filter.mockResolvedValue([{ ...profile, ...patch }]));
  fireEvent.click(save());
  await screen.findByText("Saved");
  expect(update).toHaveBeenCalledWith("profile", patch);
});

it("requires a matching readback and avoids rewriting a confirmed retry", async () => {
  const changed = { ...profile, cycle_avg_length: 32 };
  update.mockResolvedValue(changed);
  open();
  await screen.findByRole("button", { name: "Save changes" });
  fireEvent.change(cycle(), { target: { value: "32" } });
  fireEvent.click(save());
  await screen.findByRole("alert");
  expect(screen.queryByText("Saved")).toBeNull();
  filter.mockResolvedValue([changed]);
  fireEvent.click(save());
  await screen.findByText("Saved");
  expect(update).toHaveBeenCalledTimes(1);
});

it("clears the draft when the account changes after a write", async () => {
  const changed = { ...profile, cycle_avg_length: 32 };
  update.mockImplementationOnce(async () => {
    filter.mockResolvedValue([changed]);
    me.mockResolvedValue({ id: "other" });
    return changed;
  });
  open();
  await screen.findByRole("button", { name: "Save changes" });
  fireEvent.change(cycle(), { target: { value: "32" } });
  fireEvent.click(save());
  await screen.findByRole("alert");
  expect(screen.queryByText("Saved")).toBeNull();
  expect(screen.queryByRole("slider")).toBeNull();
});

it("returns to the exact previous route, including its query and fragment", async () => {
  const source = "/Profile?section=settings#cycle";
  const previousState = window.history.state;
  window.history.replaceState({ idx: 1 }, "");
  try {
    open([source, "/CycleSettings"]);
    await screen.findByRole("button", { name: "Save changes" });
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getByText(source)).toBeInTheDocument());
  } finally {
    window.history.replaceState(previousState, "");
  }
});

it("prevents a future anchor and saves the exact selected local date", async () => {
  open();
  await screen.findByRole("button", { name: "Save changes" });
  const date = screen.getByLabelText("Last period start date");
  fireEvent.change(date, { target: { value: "2099-04-05" } });
  expect(save()).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("earlier date");
  expect(update).not.toHaveBeenCalled();
  const changed = { ...profile, last_period_start_date: "2025-03-31" };
  update.mockImplementationOnce(async () => {
    filter.mockResolvedValue([changed]);
    return changed;
  });
  const event = vi.fn();
  window.addEventListener("femwell:profile-updated", event);
  try {
    fireEvent.change(date, { target: { value: changed.last_period_start_date } });
    fireEvent.click(save());
    await screen.findByText("Saved");
    expect(update).toHaveBeenCalledWith(profile.id, expect.objectContaining({
      last_period_start_date: changed.last_period_start_date,
    }));
    expect(event).toHaveBeenCalledOnce();
  } finally {
    window.removeEventListener("femwell:profile-updated", event);
  }
});

it("clears the private form and abandons an in-flight save on account switch", async () => {
  const show = () => <MemoryRouter><CycleSettings /></MemoryRouter>;
  const view = render(show());
  await screen.findByRole("button", { name: "Save changes" });
  fireEvent.change(cycle(), { target: { value: "32" } });
  let finish;
  update.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  fireEvent.click(save());
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  api.owner = "other";
  me.mockResolvedValue({ id: "other" });
  view.rerender(show());
  expect(screen.queryByRole("slider")).toBeNull();
  await act(async () => finish({ ...profile, cycle_avg_length: 32 }));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText("Saved")).toBeNull();
});

it("uses local calendar days across daylight saving and never predicts from a future anchor", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2026, 2, 30, 0, 15));
    expect(computeCycleDay({ ...profile, last_period_start_date: "2026-03-28" })).toMatchObject({
      cycleDay: 3, daysUntilPeriod: 28, phase: "menstrual",
    });
    expect(computeCycleDay({ ...profile, last_period_start_date: "2026-03-31" })).toMatchObject({
      hasCycle: false, cycleDay: null, phase: null,
    });
    expect(computeCycleDay({ ...profile, last_period_start_date: "2026-02-30" }).hasCycle).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
