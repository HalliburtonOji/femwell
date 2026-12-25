import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { format, subDays, subMonths } from "date-fns";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import Trends from "./Trends";

vi.mock("@/lib/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn() },
    entities: Object.fromEntries(["UserProfile", "CycleEvents", "DailyCheckins", "SymptomLogs", "HabitLogs", "Correlations"]
      .map(name => [name, { filter: vi.fn() }])),
    integrations: { Core: { InvokeLLM: vi.fn() } },
  },
}));

const user = { id: "member" };
const rows = base44.entities;
const generate = base44.integrations.Core.InvokeLLM;
const day = n => format(subDays(new Date(), n), "yyyy-MM-dd");
const row = (id, date, fields) => ({ id, date, user_id: user.id, ...fields });
const checkins = Array.from({ length: 10 }, (_, index) =>
  row("check-" + index, day(index), { mood: 4, sleep_quality: 3, stress: 2, energy: index % 5 }));
const symptoms = [row("sym", day(2), { symptom_type: "brain_fog", severity: 3 })];
const button = name => screen.getByRole("button", { name });
const click = name => fireEvent.click(button(name));

function open(path = "/Trends") {
  const router = createMemoryRouter([
    { path: "/Trends", element: <Trends /> },
    { path: "/Profile", element: <p>Profile</p> },
    { path: "/SkinHairLegacy", element: <p>Skin and hair</p> },
    { path: "/Journal", element: <p>Journal</p> },
  ], { initialEntries: [path] });
  const view = render(<RouterProvider router={router} />);
  return { ...view, router };
}

beforeEach(() => {
  vi.resetAllMocks();
  useAuth.mockReturnValue({ user, isAuthenticated: true });
  base44.auth.me.mockResolvedValue(user);
  Object.values(rows).forEach(entity => entity.filter.mockResolvedValue([]));
  rows.DailyCheckins.filter.mockResolvedValue(checkins);
  rows.SymptomLogs.filter.mockResolvedValue(symptoms);
  rows.UserProfile.filter.mockResolvedValue([{ id: "profile", user_id: user.id, consent_ai_processing: true }]);
  generate.mockResolvedValue("## Recorded patterns\nA brief readout.");
});

describe("Trends", () => {
  it("clears private results when authentication ends even if the previous user object remains", async () => {
    const { rerender } = render(<MemoryRouter><Trends /></MemoryRouter>);
    await screen.findByText("brain fog · 1 entry");
    useAuth.mockReturnValue({ user, isAuthenticated: false });
    rerender(<MemoryRouter><Trends /></MemoryRouter>);
    expect(screen.getByText("Sign in to view your trends.")).toBeVisible();
    expect(screen.queryByText("brain fog · 1 entry")).toBeNull();
    expect(screen.queryByRole("button", { name: "Generate smart insight" })).toBeNull();
    expect(rows.DailyCheckins.filter).toHaveBeenCalledOnce();
  });

  it("loads scoped history once, preserves 3–6 month filters on return, and never generates on mount", async () => {
    const { router } = open();
    await screen.findByRole("heading", { name: "Your last 3 months" });
    expect(rows.DailyCheckins.filter).toHaveBeenCalledWith({
      user_id: user.id, date: { $gte: format(subMonths(new Date(), 6), "yyyy-MM-dd"), $lte: day(0) },
    }, "date", 100, 0);
    click("6 months");
    click("Symptom logs");
    expect(screen.getByRole("combobox")).toHaveValue("brain_fog");
    expect(rows.DailyCheckins.filter).toHaveBeenCalledOnce();
    expect(generate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link", { name: "View skin and hair trends" }));
    await screen.findByText("Skin and hair");
    await act(() => router.navigate(-1));
    await screen.findByRole("heading", { name: "Your last 6 months" });
    expect(screen.getByRole("combobox")).toHaveValue("brain_fog");
    await waitFor(() => expect(screen.getByRole("link", { name: "View skin and hair trends" })).toHaveFocus());
  });

  it("uses current and historical period starts, ignores future values, and labels missing phases", async () => {
    rows.CycleEvents.filter.mockResolvedValue([
      row("older", day(24), { event_type: "period_start" }), row("current", day(2), { type: "PeriodStart" }),
    ]);
    rows.DailyCheckins.filter.mockResolvedValue([
      row("prior", day(18), { cramps: 4 }), row("new", day(2), { cramps: 1 }), row("future", day(-1), { cramps: 10 }),
    ]);
    open();
    const phases = (await screen.findByRole("heading", { name: "Cramps by cycle phase" })).closest("section");
    expect(within(phases).getByText("1 · 1 day")).toBeVisible();
    expect(within(phases).getByText("4 · 1 day")).toBeVisible();
    expect(within(phases).getAllByText("—")).toHaveLength(2);
    expect(within(phases).getByText(/highest average was 4/)).toBeVisible();
  });

  it("does not invent a pattern from tied readings or count duplicate habit dates twice", async () => {
    rows.CycleEvents.filter.mockResolvedValue([row("cycle", day(9), { type: "PeriodStart" })]);
    rows.DailyCheckins.filter.mockResolvedValue([row("a", day(9), { cramps: 2 }), row("b", day(2), { cramps: 2 })]);
    rows.HabitLogs.filter.mockResolvedValue([
      row("h1", day(1), { habit_type: "Walk", completed: true }),
      row("h2", day(1), { habit_type: "Walk", completed: true }),
      row("h3", day(2), { habit_type: "Walk", completed: false }),
    ]);
    open();
    expect(await screen.findByText("50%")).toBeVisible();
    expect(screen.queryByText(/highest average/)).toBeNull();
    expect(screen.queryByText(/200%/)).toBeNull();
  });

  it("supports day-level reading tables, stress heatmap and comparison with no false score for missing energy", async () => {
    rows.DailyCheckins.filter.mockResolvedValue(checkins.map(({ energy, ...rest }) => rest));
    open();
    const comparison = (await screen.findByRole("heading", { name: "Sleep quality, mood and energy" })).closest("section");
    expect(screen.getByRole("heading", { name: "Stress heatmap" })).toBeVisible();
    fireEvent.click(within(comparison).getByText("View daily readings"));
    expect(await within(comparison).findAllByText("—")).toHaveLength(10);
    expect(within(comparison).getAllByRole("row")).toHaveLength(11);
  });

  it("does not show private rows from another account and does not send partially loaded data", async () => {
    rows.SymptomLogs.filter.mockResolvedValueOnce([{ ...symptoms[0], user_id: "other", symptom_type: "private" }]);
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("symptoms");
    expect(screen.queryByText("private")).toBeNull();
    expect(screen.queryByRole("button", { name: "Generate smart insight" })).toBeNull();
    click("Try again");
    expect(await screen.findByText("brain fog · 1 entry")).toBeVisible();
    expect(generate).not.toHaveBeenCalled();
  });

  it("withholds every private result if the account changes before the final read settles", async () => {
    base44.auth.me.mockResolvedValueOnce(user).mockResolvedValueOnce({ id: "other" });
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("verify your account");
    expect(screen.queryByText("brain fog · 1 entry")).toBeNull();
    click("Try again");
    expect(await screen.findByText("brain fog · 1 entry")).toBeVisible();
  });

  it("does not call AI without affirmative consent", async () => {
    rows.UserProfile.filter.mockResolvedValue([{ id: "profile", user_id: user.id, consent_ai_processing: false }]);
    open();
    await screen.findByRole("button", { name: "Generate smart insight" });
    click("Generate smart insight");
    expect(await screen.findByRole("alert")).toHaveTextContent("need your permission");
    expect(generate).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Review consent" })).toHaveAttribute("href", "/Settings?section=privacy");
  });

  it("withholds a summary after the account changes while generation is pending", async () => {
    let finish;
    generate.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    open();
    await screen.findByRole("button", { name: "Generate smart insight" });
    click("Generate smart insight");
    await waitFor(() => expect(generate).toHaveBeenCalledOnce());
    base44.auth.me.mockResolvedValue({ id: "another" });
    await act(() => finish("Previous account summary"));
    expect(screen.queryByText("Previous account summary")).toBeNull();
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  });

  it("checks every paginated response and refuses repeated or foreign records", async () => {
    const first = Array.from({ length: 100 }, (_, i) => row("row-" + i, day(i), { stress: 2 }));
    rows.DailyCheckins.filter.mockResolvedValueOnce(first).mockResolvedValueOnce([first[0]]);
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("check-ins");
    expect(screen.queryByRole("heading", { name: "Stress heatmap" })).toBeNull();
    expect(rows.DailyCheckins.filter).toHaveBeenLastCalledWith(expect.any(Object), "date", 100, 100);
    click("Try again");
    expect(await screen.findByRole("heading", { name: "Stress heatmap" })).toBeVisible();
  });

  it("keeps smart insight available for explicit retry and discards stale results after a range change", async () => {
    let finish;
    generate.mockRejectedValueOnce(new Error("Offline")).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    open();
    await screen.findByRole("button", { name: "Generate smart insight" });
    click("Generate smart insight");
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
    click("Try again");
    await waitFor(() => expect(generate).toHaveBeenCalledTimes(2));
    click("6 months");
    await act(() => finish("Old summary"));
    expect(screen.queryByText("Old summary")).toBeNull();
    expect(generate).toHaveBeenCalledTimes(2);
    click("Generate smart insight");
    expect(await screen.findByText("A brief readout.")).toBeVisible();
    expect(screen.getByText(/This is not medical advice/)).toBeVisible();
  });

  it("returns to Profile on direct entries and never opens AI on empty records", async () => {
    rows.DailyCheckins.filter.mockResolvedValue([]);
    rows.SymptomLogs.filter.mockResolvedValue([]);
    open();
    expect(await screen.findByRole("button", { name: "Generate smart insight" })).toBeDisabled();
    expect(generate).not.toHaveBeenCalled();
    click("Back");
    await screen.findByText("Profile");
  });
});
