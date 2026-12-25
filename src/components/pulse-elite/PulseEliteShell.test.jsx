import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { format, subDays } from "date-fns";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import PulseEliteShell from "./PulseEliteShell";
import Pulse from "@/pages/Pulse";
import { loadPulse } from "@/components/pulse/pulseData";
import { closeLogger, openLogger } from "@/components/loggerState";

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
afterEach(() => vi.useRealTimers());

beforeEach(() => {
  vi.resetAllMocks();
  useAuth.mockReturnValue({ user: owner, isAuthenticated: true });
  base44.auth.me.mockResolvedValue(owner);
  Object.values(entities).forEach(entity => entity.filter.mockResolvedValue([]));
  entities.UserProfile.filter.mockResolvedValue([item("profile", { display_name: "Alex" })]);
  entities.DailyCheckins.filter.mockResolvedValue([item("check", { date: day(0), mood: 3 })]);
});

describe("Pulse reading boundaries", () => {
  it.each(["/Pulse", "/PulseHub"])("refreshes %s after midnight while retaining the selected metrics and week", async path => {
    vi.setSystemTime(new Date(2026, 9, 25, 23, 59, 30));
    const classic = path === "/PulseHub";
    entities.DailyCheckins.filter.mockResolvedValue([item("older", { date: day(6), mood: 3 })]);
    entities.WeeklyInsights.filter.mockResolvedValue([item("one", { week_start: day(0), insight_text: "Newest" }),
      item("two", { week_start: day(7), insight_text: "Earlier" })].slice(0, classic ? 12 : 1));
    render(<MemoryRouter initialEntries={[path]}>{classic ? <Pulse /> : <PulseEliteShell />}</MemoryRouter>);
    await screen.findByRole("button", { name: "Generate smart insight" });
    if (classic) fireEvent.click(screen.getByRole("button", { name: "Older summary" }));
    else expect(screen.getByText("0 reflections · 1 check-ins this week")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "6 months" }));
    fireEvent.click(screen.getByRole("button", { name: "Energy" }));
    vi.setSystemTime(new Date(2026, 9, 26, 0, 1));
    entities.WeeklyInsights.filter.mockResolvedValue([item("new", { week_start: day(0), insight_text: "A new week" }),
      item("one", { week_start: day(1), insight_text: "Newest" }), item("two", { week_start: day(8), insight_text: "Earlier" })].slice(0, classic ? 12 : 1));
    act(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await waitFor(() => expect(entities.DailyCheckins.filter).toHaveBeenCalledTimes(2));
    await screen.findByRole("button", { name: "Generate smart insight" });
    if (classic) expect(screen.getByText("Earlier")).toBeVisible();
    else expect(screen.getByText("0 reflections · 0 check-ins this week")).toBeVisible();
    expect(screen.getByRole("button", { name: "Energy" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "6 months" })).toHaveAttribute("aria-pressed", "true");
    expect(entities.DailyCheckins.filter.mock.calls.at(-1)[0].date.$lte).toBe("2026-10-26");
  });

  it("rechecks the same day on a restored page and ignores an earlier owner’s changes", async () => {
    render(page());
    await screen.findByText("0 reflections · 1 check-ins this week");
    entities.DailyCheckins.filter.mockResolvedValue([]);
    act(() => window.dispatchEvent(new CustomEvent("femwell:offline-confirmed", {
      detail: { ownerId: "different", entities: ["DailyCheckins"] },
    })));
    expect(entities.DailyCheckins.filter).toHaveBeenCalledOnce();
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 260)); });
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
    expect(await screen.findByText("0 reflections · 0 check-ins this week")).toBeVisible();
    expect(entities.DailyCheckins.filter).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["UserProfile", "failed", "profiles"], ["DailyCheckins", "partial", "checkins"],
    ["SymptomLogs", "truncated", "symptoms"], ["HabitLogs", "failed", "habits"],
    ["CycleEvents", "partial", "events"], ["MealLog", "has_more", "meals"],
    ["JournalEntries", "failed", "journals"], ["WeeklyInsights", "partial", "weekly"],
  ])("rejects flagged %s pages and records", async (name, flag, source) => {
    const row = item("row", { date: day(0), day_key: day(0), session_date: day(0) });
    for (const rows of [Object.assign([row], { [flag]: true }), [{ ...row, [flag]: true }]]) {
      entities[name].filter.mockResolvedValue(rows);
      expect((await loadPulse(owner.id))[source]).toBeNull();
    }
  });

  it("uses one latest check-in per day while retaining distinct habit and symptom observations", async () => {
    const old = item("earlier", { date: day(1), updated_at: "2026-01-01", mood: 1 });
    const latest = item("latest", { date: day(1), updated_at: "2026-01-02", mood: 4 });
    const today = item("today", { date: day(0), mood: 2 });
    entities.DailyCheckins.filter.mockResolvedValue([latest, old, today, item("future", { date: day(-1) })]);
    entities.HabitLogs.filter.mockResolvedValue([old, latest]);
    entities.SymptomLogs.filter.mockResolvedValue([old, latest]);
    const data = await loadPulse(owner.id);
    expect(data.checkins).toEqual([latest, today]);
    expect(data.symptoms).toHaveLength(2);
    expect(data.habits).toHaveLength(2);
  });

  it("withholds an incomplete check-in page even when its listed rows look valid", async () => {
    entities.DailyCheckins.filter.mockResolvedValue(Object.assign([item("check", { date: day(0) })], { total: 2 }));
    render(page());
    await screen.findByText(unavailable);
    expect(screen.queryByText(/1 check-ins this week/)).toBeNull();
  });

  it("discards a late report after an owned check-in save and ignores foreign events", async () => {
    let finish;
    entities.DailyCheckins.filter.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    render(page());
    await waitFor(() => expect(entities.DailyCheckins.filter).toHaveBeenCalledOnce());
    const save = ownerId => window.dispatchEvent(new CustomEvent("femwell:checkin-saved", { detail: { ownerId } }));
    act(() => save("other"));
    expect(entities.DailyCheckins.filter).toHaveBeenCalledOnce();
    act(() => save(owner.id));
    await screen.findByText("0 reflections · 1 check-ins this week");
    await act(async () => finish([]));
    expect(screen.getByText("0 reflections · 1 check-ins this week")).toBeVisible();
    expect(entities.DailyCheckins.filter).toHaveBeenCalledTimes(2);
    expect(base44.integrations.Core.InvokeLLM).not.toHaveBeenCalled();
  });

  it.each(["/Pulse", "/PulseHub"])("keeps failed readings unavailable on %s until retry", async path => {
    entities.DailyCheckins.filter.mockResolvedValueOnce([{ ...item("check", { date: day(0) }), failed: true }]);
    render(<MemoryRouter initialEntries={[path]}>{path === "/Pulse" ? <PulseEliteShell /> : <Pulse />}</MemoryRouter>);
    expect(await screen.findByText(/Some Pulse details couldn/)).toBeVisible();
    expect(summary()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("button", { name: "Generate smart insight" });
  });

  it.each(["/Pulse", "/PulseHub"])("refreshes %s after an owned acknowledgement but not on logger cancellation", async path => {
    render(<MemoryRouter initialEntries={[path]}>{path === "/Pulse" ? <PulseEliteShell /> : <Pulse />}</MemoryRouter>);
    await screen.findByRole("button", { name: "Generate smart insight" });
    fireEvent.click(screen.getByRole("button", { name: "6 months" }));
    fireEvent.click(screen.getByRole("button", { name: "Energy" }));
    act(() => {
      openLogger("checkin");
      closeLogger();
    });
    expect(entities.DailyCheckins.filter).toHaveBeenCalledOnce();
    act(() => window.dispatchEvent(new CustomEvent("femwell:checkin-saved", { detail: { ownerId: owner.id } })));
    await waitFor(() => expect(entities.DailyCheckins.filter).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("button", { name: "Generate smart insight" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "6 months" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Energy" })).toHaveAttribute("aria-pressed", "true");
    expect(base44.integrations.Core.InvokeLLM).not.toHaveBeenCalled();
  });

  it("opens the Books section from the follicular reading and ignores a malformed cycle date", async () => {
    entities.UserProfile.filter.mockResolvedValue([item("profile", { last_period_start_date: day(7) })]);
    const mounted = render(page());
    expect(await screen.findByRole("link", { name: "This week's books" })).toHaveAttribute("href", "/Lifestyle?section=books");
    mounted.unmount();
    entities.UserProfile.filter.mockResolvedValue([item("profile", { last_period_start_date: "not-a-date" })]);
    render(page());
    expect(await screen.findByRole("button", { name: "Log cycle data" })).toBeVisible();
  });

  it.each([["/Pulse?view=sleep", "Sleep quality"], ["/Pulse?view=energy", "Energy"], ["/PulseHub?view=mood", "Mood"]])(
    "selects the requested check-in on %s", async (url, name) => {
      render(<MemoryRouter initialEntries={[url]}>{url.includes("Hub") ? <Pulse /> : <PulseEliteShell />}</MemoryRouter>);
      expect(await screen.findByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
    },
  );

  it.each(["/Pulse", "/PulseHub"])("opens the real book shelf and calendar from %s", async path => {
    entities.WeeklyInsights.filter.mockResolvedValue([item("week", { week_start: day(0), insight_text: "A note", ai_suggestion: "Read" })]);
    const router = createMemoryRouter([
      { path, element: path === "/Pulse" ? <PulseEliteShell /> : <Pulse /> },
      { path: "/Lifestyle", element: <p>Books</p> },
    ], { initialEntries: [path] });
    const log = vi.fn();
    window.addEventListener("fw_open_calendar", log);
    try {
      render(<RouterProvider router={router} />);
      await screen.findByText("A note");
      fireEvent.click(screen.getAllByText("Log today")[0]);
      expect(log.mock.calls[0][0].detail).toEqual({ logToday: true });
      fireEvent.click(screen.getByText("Find a book"));
      await screen.findByText("Books");
      expect(router.state.location.search).toBe("?section=books");
      await act(() => router.navigate(-1));
      const link = await screen.findByText("Find a book");
      await waitFor(() => expect(link).toHaveFocus());
    } finally {
      window.removeEventListener("fw_open_calendar", log);
    }
  });

  it("restores the classic report and selected week when returning from the dedicated tracker", async () => {
    entities.JournalEntries.filter.mockResolvedValue([item("entry", { session_date: day(1) })]);
    entities.WeeklyInsights.filter.mockResolvedValue([item("one", { week_start: day(0), insight_text: "Newer" }),
      item("two", { week_start: day(7), insight_text: "Earlier" })]);
    const router = createMemoryRouter([
      { path: "/PulseHub", element: <Pulse /> },
      { path: "/SkinHairLegacy", element: <p>Tracker</p> },
    ], { initialEntries: ["/PulseHub?view=mood#week"] });
    render(<RouterProvider router={router} />);
    fireEvent.click(await screen.findByRole("button", { name: "Older summary" }));
    fireEvent.click(screen.getByRole("button", { name: "6 months" }));
    fireEvent.click(screen.getByRole("button", { name: "Energy" }));
    expect(screen.getByRole("link", { name: "Full skin & hair trends" })).toBeVisible();
    fireEvent.click(screen.getByRole("link", { name: "View skin and hair tracker" }));
    await screen.findByText("Tracker");
    await act(() => router.navigate(-1));
    await screen.findByText("Earlier");
    expect(entities.WeeklyInsights.filter).toHaveBeenCalledWith({ user_id: owner.id }, "-week_start", 12);
    expect(screen.getByRole("button", { name: "6 months" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Energy" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(screen.getByRole("link", { name: "View skin and hair tracker" })).toHaveFocus());
  });

  it("drops stale classic reports on sign-out and never uses a foreign weekly record", async () => {
    entities.WeeklyInsights.filter.mockResolvedValue([item("week", { user_id: "other", insight_text: "Private" })]);
    const classic = () => <MemoryRouter><Pulse /></MemoryRouter>;
    const mounted = render(classic());
    await screen.findByText("Weekly summaries are unavailable.");
    expect(screen.queryByText("Private")).toBeNull();
    expect(summary()).toBeNull();
    useAuth.mockReturnValue({ user: owner, isAuthenticated: false });
    mounted.rerender(classic());
    expect(screen.getByRole("status")).toHaveTextContent("Sign in");
    expect(screen.queryByText("Weekly summary")).toBeNull();
  });

  it("does not expose an unverified classic account or trigger a read after a mismatch", async () => {
    base44.auth.me.mockResolvedValue({ id: "other" });
    render(<MemoryRouter><Pulse /></MemoryRouter>);
    expect(await screen.findByRole("alert")).toHaveTextContent("verify your account");
    expect(entities.DailyCheckins.filter).not.toHaveBeenCalled();
    expect(base44.integrations.Core.InvokeLLM).not.toHaveBeenCalled();
  });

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
