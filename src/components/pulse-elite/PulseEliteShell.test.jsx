import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { format, subDays } from "date-fns";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import PulseEliteShell from "./PulseEliteShell";

vi.mock("@/lib/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn() },
    entities: Object.fromEntries([
      "UserProfile", "CycleEvents", "DailyCheckins", "SymptomLogs", "HabitLogs", "JournalEntries",
      "MealLog", "WeeklyInsights", "InsightCards", "WearableSync",
    ].map(name => [name, { filter: vi.fn() }])),
    integrations: { Core: { InvokeLLM: vi.fn() } },
  },
}));

// Keep the actual panel contents and summary while avoiding chart layout work in jsdom.
vi.mock("@/components/brand/SliderKit", () => ({
  lbl: {}, subCard: () => ({}), focusPill: () => ({}),
  Panel: ({ children }) => <div>{children}</div>,
  StackedCard: ({ top, bottom }) => <>{top}{bottom}</>,
  BoardBody: ({ children }) => <>{children}</>,
  TopChrome: () => null, JumpSheet: () => null, SliderArrows: () => null,
  makeCalendarOverlay: () => () => null,
}));
vi.mock("@/components/brand/ClipboardSlider", () => ({
  Clipboard: ({ children }) => <>{children}</>, ClipboardSlider: ({ children }) => <>{children}</>,
}));
vi.mock("@/components/brand/PageTop", () => ({ FwFloraHero: ({ title }) => <h1>{title}</h1> }));
vi.mock("@/components/brand/Card", () => ({ SummaryCard: ({ rows }) => <p>{rows[0].text}</p> }));
vi.mock("@/components/brand/flora", () => ({ cwOf: () => ({}), floraKeyframes: "", Bouquet: () => null, Pollinator: () => null }));
vi.mock("@/components/planner/MonthlyCalendarCard", () => ({ default: () => null }));
vi.mock("@/components/planner/DayDetailSheet", () => ({ default: () => null }));
vi.mock("@/components/common/ContentActionBar", () => ({ default: () => null }));
vi.mock("@/components/conditions/ConditionPulseCards", () => ({ default: () => null, periodStartDates: () => [] }));

const owner = { id: "owner" };
const entities = base44.entities;
const day = n => format(subDays(new Date(), n), "yyyy-MM-dd");
const item = (id, fields) => ({ user_id: owner.id, id, ...fields });
const page = () => <MemoryRouter><PulseEliteShell /></MemoryRouter>;
const summary = () => screen.queryByRole("button", { name: "Generate smart insight" });
const unavailable = /Smart insights need a verified account/;

beforeEach(() => {
  vi.resetAllMocks();
  useAuth.mockReturnValue({ user: owner, isAuthenticated: true });
  base44.auth.me.mockResolvedValue(owner);
  Object.values(entities).forEach(entity => entity.filter.mockResolvedValue([]));
  entities.UserProfile.filter.mockResolvedValue([item("profile", { display_name: "Alex" })]);
  entities.DailyCheckins.filter.mockResolvedValue([item("check", { date: day(0), mood: 3 })]);
});

describe("Pulse reading boundaries", () => {
  it("restores the exact account’s selected metric and focus after returning from the tracker", async () => {
    entities.SymptomLogs.filter.mockResolvedValue([
      item("sym-1", { date: day(0), symptom_type: "Cramps", severity: 1 }),
      item("sym-2", { date: day(1), symptom_type: "Fatigue", severity: 2 }),
    ]);
    const router = createMemoryRouter([
      { path: "/Pulse", element: <PulseEliteShell /> },
      { path: "/SkinHairLegacy", element: <p>Tracker</p> },
    ], { initialEntries: ["/Pulse"] });
    render(<RouterProvider router={router} />);
    const trigger = await screen.findByRole("button", { name: "Open Skin & Hair" });
    fireEvent.click(screen.getByRole("button", { name: "6 months" }));
    fireEvent.click(screen.getByRole("button", { name: "Symptoms" }));
    fireEvent.click(screen.getByRole("button", { name: "Fatigue" }));
    fireEvent.click(trigger);
    await screen.findByText("Tracker");
    await act(() => router.navigate(-1));
    const back = await screen.findByRole("button", { name: "Open Skin & Hair" });
    expect(screen.getByRole("button", { name: "6 months" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Fatigue" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(back).toHaveFocus());
  });

  it("ignores a return from another account", async () => {
    render(<MemoryRouter initialEntries={[{ pathname: "/Pulse", state: {
      pulseTrackerReturn: { owner: "other", months: 6, source: "symptoms", metric: "Private label" },
    } }]}><PulseEliteShell /></MemoryRouter>);
    expect(await screen.findByRole("button", { name: "3 months" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("Private label")).toBeNull();
  });

  it("loads all weekly records, includes legacy dates and excludes future or stale entries", async () => {
    const records = (name, count, fields) => Array.from({ length: count }, (_, i) => item(name + i, fields));
    const journals = [...records("j", 101, { session_date: day(6) }),
      item("old", { created_date: day(0), session_date: day(7) }), item("legacy", { created_date: day(1) + "T12:00:00Z" })];
    const meals = [...records("m", 103, { day_key: day(0) }), item("future", { day_key: day(-1) })];
    const habits = records("h", 251, { date: day(2), completed: true, habit_type: "Rest" });
    for (const [entity, rows] of [[entities.JournalEntries, journals], [entities.MealLog, meals], [entities.HabitLogs, habits]]) {
      entity.filter.mockImplementation(async (query, sort, limit, offset) => rows.slice(offset, offset + limit));
    }
    render(page());
    expect(await screen.findByText("102 reflections · 1 check-ins this week")).toBeVisible();
    expect(screen.getByText("103")).toBeVisible();
    expect(screen.getByText("251")).toBeVisible();
    expect(entities.JournalEntries.filter).toHaveBeenLastCalledWith(
      expect.objectContaining({ user_id: owner.id }), "-created_date", 100, 100,
    );
    expect(entities.HabitLogs.filter).toHaveBeenCalledTimes(3);
    expect(summary()).toBeEnabled();
    expect(base44.integrations.Core.InvokeLLM).not.toHaveBeenCalled();
  });

  it.each(["UserProfile", "DailyCheckins", "SymptomLogs", "HabitLogs", "JournalEntries", "MealLog", "WeeklyInsights", "CycleEvents"])(
    "keeps AI unavailable while %s is incomplete and restores it after retry", async name => {
      entities[name].filter.mockRejectedValueOnce(new Error("Offline"));
      render(page());
      await screen.findByText(unavailable);
      expect(summary()).toBeNull();
      expect(base44.integrations.Core.InvokeLLM).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await screen.findByRole("button", { name: "Generate smart insight" });
      expect(summary()).toBeEnabled();
    },
  );

  it("withholds a weekly count if a page repeats instead of returning a complete total", async () => {
    entities.MealLog.filter.mockResolvedValue(Array.from({ length: 100 }, (_, i) =>
      item("meal" + i, { day_key: day(0) })));
    render(page());
    await screen.findByText(unavailable);
    expect(screen.getByText("Unavailable")).toBeVisible();
    expect(screen.queryByText("100")).toBeNull();
    expect(entities.MealLog.filter).toHaveBeenCalledTimes(2);
  });

  it("rejects mixed ownership instead of showing partial results", async () => {
    entities.DailyCheckins.filter.mockResolvedValue([item("check", { date: day(0) }),
      item("foreign", { user_id: "other", date: day(0) })]);
    render(page());
    await screen.findByText(unavailable);
    expect(screen.getByText("Unavailable")).toBeVisible();
    expect(screen.queryByText("1 check-ins this week", { exact: false })).toBeNull();
  });

  it("rejects an account switch during reads before publishing private results", async () => {
    base44.auth.me.mockResolvedValueOnce(owner).mockResolvedValueOnce({ id: "other" });
    render(page());
    expect(await screen.findByRole("alert")).toHaveTextContent("verify your account");
    expect(screen.queryByText(/Alex/)).toBeNull();
    expect(summary()).toBeNull();
  });

  it("removes the previous account’s data when the session ends", async () => {
    const { rerender } = render(page());
    await screen.findByText("Alex's pulse");
    useAuth.mockReturnValue({ isAuthenticated: false, user: owner });
    rerender(page());
    expect(screen.getByText("Sign in to see your Pulse.")).toBeVisible();
    expect(screen.queryByText(/Alex/)).toBeNull();
    expect(summary()).toBeNull();
  });
});
