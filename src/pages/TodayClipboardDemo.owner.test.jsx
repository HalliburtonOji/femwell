import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { format } from "date-fns";
import TodayClipboardDemo from "./TodayClipboardDemo";
import { nutritionToday } from "@/utils/nutritionSummary";

const mocks = vi.hoisted(() => ({
  owner: "a", auth: vi.fn(), rows: vi.fn(), loadLoop: vi.fn(),
}));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: mocks.owner } }) }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: mocks.auth },
    entities: new Proxy({}, { get: (_, name) => ({ filter: (...args) => mocks.rows(name, ...args) }) }),
    functions: { invoke: vi.fn() },
  },
}));
vi.mock("@/components/growth/GrowthLive", () => {
  mocks.loadLoop();
  return {
    IntentionLive: ({ userId }) => <button>Intention for {userId}</button>,
    LineOfDayLive: () => null, TinyMissionLive: () => null, DayOffLive: () => null, ResonanceLive: () => null,
  };
});
vi.mock("@/components/brand/OmenAlmanac", () => ({ OmenAlmanac: () => null }));
vi.mock("@/components/demos/growthKit", () => ({ GrowthStyles: () => null }));

const view = active => <MemoryRouter initialEntries={["/Today"]}>
  <TodayClipboardDemo routeActive={active} />
</MemoryRouter>;
const day = format(new Date(), "yyyy-MM-dd");
const record = (user_id, fields = {}) => ({ id: "row:" + user_id, user_id, ...fields });
const ready = async () => screen.findByRole("button", { name: "Open your cycle calendar" });
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.owner = "a";
  mocks.auth.mockImplementation(async () => ({ id: mocks.owner }));
  mocks.rows.mockImplementation(async (name, { user_id }) => name === "UserProfile"
    ? [record(user_id, { display_name: user_id === "a" ? "Audrey" : "Beth" })] : []);
});

it("keeps every section usable while deferring offscreen data and artwork", async () => {
  const observers = new Map();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback) { this.callback = callback; }
    observe(target) { observers.set(target, this.callback); }
    disconnect() {}
  });
  try {
    localStorage.setItem("fw_demo6_intro_seen_v1:a", "1");
    const { container, unmount } = render(view(true));
    await ready();
    const track = container.querySelector("#t-section-track");
    const cards = track.querySelectorAll("section");
    const corners = card => card.querySelectorAll('svg[width="46"]').length;
    expect(cards).toHaveLength(9);
    expect(track.querySelector('a[href="/Garden"]')).toBeVisible();
    expect(corners(cards[0])).toBe(0);
    expect(mocks.rows.mock.calls.some(([name]) => name === "WeeklyInsights")).toBe(false);
    act(() => observers.get(track)([{ isIntersecting: true }]));
    await waitFor(() => expect(mocks.rows.mock.calls.filter(([name]) => name === "WeeklyInsights")).toHaveLength(1));
    expect(corners(cards[0])).toBe(4);
    expect(corners(cards[8])).toBe(0);
    fireEvent.click(screen.getAllByRole("button", { name: "Companion" })[0]);
    expect(corners(cards[8])).toBe(4);
    expect(corners(cards[0])).toBe(0);
    expect(track.querySelector('a[href="/Garden"]')).toBeVisible();
    expect(mocks.loadLoop).not.toHaveBeenCalled();
    const openLoop = screen.getByRole("button", { name: "Open today’s loop" });
    openLoop.focus();
    fireEvent.click(openLoop);
    const intention = await screen.findByRole("button", { name: "Intention for a" }, { timeout: 3000 });
    expect(intention).toHaveFocus();
    expect(mocks.loadLoop).toHaveBeenCalledTimes(1);
    unmount();
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each([
  ["exact active programme", "plan-1", "plan-1", "/ProgramsHub?program_key=rest%20%26%20reset"],
  ["mismatched programme", "plan-1", "plan-2", "/ProgramsHub"],
  ["older membership without key", "plan-1", "plan-1", "/ProgramsHub?program_key=rest%20%26%20reset"],
])("routes Today to the verified programme for %s", async (caseName, memberId, programmeId, expected) => {
  localStorage.setItem("fw_demo6_intro_seen_v1:a", "1");
  const key = "rest & reset";
  mocks.rows.mockImplementation(async (name, { user_id }) => {
    if (name === "UserProfile") return [record(user_id, { display_name: "Audrey" })];
    if (name === "UserPrograms") return [record(user_id, {
      program_id: memberId, program_key: caseName.startsWith("older") ? undefined : key, status: "active",
    })];
    if (name === "Programs") return [{ id: programmeId, program_key: key, title: "Rest and reset" }];
    return [];
  });
  function Journey() {
    const location = useLocation();
    const navigate = useNavigate();
    const active = location.pathname === "/Today";
    return <>
      <TodayClipboardDemo routeActive={active} />
      {!active && <button onClick={() => navigate(-1)}>Back to Today</button>}
    </>;
  }
  render(<MemoryRouter initialEntries={["/Today"]}><Journey /></MemoryRouter>);
  const link = await screen.findByRole("link", { name: "Continue programme" }, { timeout: 8000 });
  expect(link).toHaveAttribute("href", expected);
  const rail = link.closest("#t-section-track");
  rail.scrollLeft = 720;
  fireEvent.click(link);
  rail.scrollLeft = 0;
  fireEvent.click(screen.getByRole("button", { name: "Back to Today" }));
  await waitFor(() => expect(link).toHaveFocus());
  expect(rail.scrollLeft).toBe(720);
});

it("rejects an invalid startup profile and uses a fresh read on retry", async () => {
  localStorage.setItem("fw_demo6_intro_seen_v1:a", "1");
  const startupProfiles = vi.fn().mockResolvedValue([record("a", { display_name: "Invalid", ok: false })]);
  render(<MemoryRouter initialEntries={["/Today"]}><TodayClipboardDemo startupProfiles={startupProfiles} /></MemoryRouter>);
  await ready();
  expect(screen.queryByText(/Good .*Invalid/)).toBeNull();
  expect(mocks.rows.mock.calls.filter(([name]) => name === "UserProfile")).toHaveLength(0);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByText(/Good .*Audrey/)).toBeVisible();
  expect(startupProfiles).toHaveBeenCalledTimes(1);
  expect(mocks.rows.mock.calls.filter(([name]) => name === "UserProfile")).toHaveLength(1);
});

it("checks ownership again after the last private request and before showing Today", async () => {
  let finish;
  mocks.rows.mockImplementation(async name => name === "JournalEntries"
    ? new Promise(resolve => { finish = resolve; }) : []);
  render(view(true));
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  mocks.auth.mockResolvedValue({ id: "b" });
  await act(async () => finish([record("a", { text: "Previous account's journal" })]));
  expect(await screen.findByRole("alert")).toHaveTextContent("verify your account");
  expect(screen.queryByText(/Previous account's journal/)).toBeNull();
  expect(localStorage.getItem("fw_demo6_intro_seen_v1:a")).toBeNull();
  expect(mocks.auth).toHaveBeenLastCalledWith({ fresh: true });
});

it("opens the day while a secondary source is pending, then drops an account switch", async () => {
  localStorage.setItem("fw_demo6_intro_seen_v1:a", "1");
  let finish;
  mocks.rows.mockImplementation(async name => name === "WeeklyInsights"
    ? new Promise(resolve => { finish = resolve; }) : []);
  render(view(true));
  await ready();
  mocks.auth.mockResolvedValue({ id: "b" });
  await act(async () => finish([record("a", { insight_text: "Private pattern" })]));
  expect(await screen.findByRole("alert")).toHaveTextContent("verify your account");
  expect(screen.queryByText(/Private pattern/)).toBeNull();
});

it("drops mixed owner and wrong-day results, and never imports ownerless reading positions", async () => {
  localStorage.setItem("fw_demo6_intro_seen_v1:a", "1");
  localStorage.setItem("fw_reader_pos_514", JSON.stringify({ ts: Date.now(), chapterIndex: 1 }));
  mocks.rows.mockImplementation(async name => ({
    JournalEntries: [record("a", { text: "A valid note" }), record("b", { text: "Private note" })],
    PlannerItems: [record("a", { date: "2001-02-03", title: "Old appointment" })],
    WeeklyInsights: [record("b", { insight_text: "Foreign insight" })],
    SymptomLogs: [record("b", { date: day, symptom_type: "foreign symptom" })],
    LifestyleItems: [{ id: "read", provider: "FEMWELL_FICTION_PERSONAL", title: "Other read", tags: ["user:b"], status: "PUBLISHED" }],
    UserPrograms: [record("b", { program_key: "other" })],
  }[name] || []));
  render(view(true));
  await ready();
  expect(await screen.findByRole("alert")).toHaveTextContent("Some details couldn’t load");
  expect(document.body.textContent).not.toMatch(/Private note|Old appointment|Foreign insight|foreign symptom|Other read|Pick up your current book/);
  expect(mocks.rows.mock.calls.filter(([entity]) => entity === "Programs")).toHaveLength(0);
});

it("refreshes drinks on a warm return without replacing the rest of Today", async () => {
  localStorage.setItem("fw_demo6_intro_seen_v1:a", "1");
  let amount = 240;
  mocks.rows.mockImplementation(async name => {
    if (name === "UserProfile") return [record("a", { display_name: "Audrey", hydration_target_ml: 1800 })];
    if (name === "DrinkLog") return [record("a", { day_key: day, drink_type: "tea", amount_ml: amount })];
    return [];
  });
  const rendered = render(view(true));
  expect(await screen.findByText("240 ml of fluids today")).toBeVisible();
  const reads = mocks.rows.mock.calls.filter(([name]) => name === "UserProfile").length;
  rendered.rerender(view(false));
  amount = 480;
  rendered.rerender(view(true));
  expect(await screen.findByText("480 ml of fluids today")).toBeVisible();
  expect(mocks.rows.mock.calls.filter(([name]) => name === "UserProfile")).toHaveLength(reads);
});

it("updates the next block and journal after a warm return and keeps an inline draft", async () => {
  localStorage.setItem("fw_demo6_intro_seen_v1:a", "1");
  let completed = false;
  mocks.rows.mockImplementation(async name => {
    if (name === "UserProfile") return [record("a", { display_name: "Audrey" })];
    if (name === "PlannerItems") return [record("a", { id: "first", title: "Walk to school", date: day,
      time: "09:00", is_completed: completed })];
    if (name === "JournalEntries" && completed) return [record("a", { id: "line", session_date: day, text: "So glad we went" })];
    return [];
  });
  const rendered = render(view(true));
  expect(await screen.findByText("Next: Walk to school")).toBeVisible();
  fireEvent.change(screen.getByPlaceholderText("A line is plenty…"), { target: { value: "Unfinished words" } });
  rendered.rerender(view(false));
  completed = true;
  rendered.rerender(view(true));
  expect(await screen.findByText("Today’s plan is complete")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Mark it done" })).toBeNull();
  expect(screen.getByText(/So glad we went/)).toBeVisible();
  expect(screen.getByPlaceholderText("A line is plenty…")).toHaveValue("Unfinished words");
  expect(mocks.rows.mock.calls.filter(([name]) => name === "PlannerItems")).toHaveLength(2);
  expect(mocks.rows.mock.calls.filter(([name]) => name === "JournalEntries")).toHaveLength(2);
  expect(mocks.rows.mock.calls.filter(([name]) => name === "UserProfile")).toHaveLength(1);
});

it("keeps an unfinished line on the original date and bars its save after midnight", async () => {
  localStorage.setItem("fw_demo6_intro_seen_v1:a", "1");
  const original = new Date();
  const rendered = render(view(true));
  await ready();
  const field = screen.getByPlaceholderText("A line is plenty…");
  fireEvent.change(field, { target: { value: "Before midnight" } });
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const tomorrow = new Date(original);
    tomorrow.setDate(tomorrow.getDate() + 1);
    vi.setSystemTime(tomorrow);
    act(() => window.dispatchEvent(new Event("focus")));
    expect(field).toHaveValue("Before midnight");
    expect(field).toHaveAttribute("readonly");
    expect(screen.getByRole("button", { name: "Keep it" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(format(original, "d MMMM yyyy"));
    expect(screen.getByRole("button", { name: "Open today and discard this draft" })).toBeEnabled();
  } finally {
    rendered.unmount();
    vi.useRealTimers();
  }
});

it.each(["a", "b"])("guards warm returns while verifying the owner, then resolves for %s", async owner => {
  localStorage.setItem("fw_demo6_intro_seen_v1:a", "1");
  const rendered = render(view(true));
  await ready();
  const draft = screen.getByPlaceholderText("Add your own…");
  const track = document.getElementById("t-section-track");
  track.scrollLeft = 320;
  fireEvent.change(draft, { target: { value: "Private checklist draft" } });
  rendered.rerender(view(false));
  let finish;
  mocks.auth.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  rendered.rerender(view(true));
  expect(screen.getByRole("status")).toHaveTextContent("Opening your day");
  expect(screen.getByText(/Good .*Audrey/)).not.toBeVisible();
  expect(draft.closest("[inert]")).toBeTruthy();
  expect(draft).toHaveValue("");
  await act(async () => finish({ id: owner }));
  if (owner === "a") {
    expect(screen.getByText(/Good .*Audrey/)).toBeVisible();
    expect(draft).toHaveValue("Private checklist draft");
    expect(track.scrollLeft).toBe(320);
    expect(track).toBe(document.getElementById("t-section-track"));
  } else {
    expect(screen.getByRole("alert")).toHaveTextContent("verify your account");
    expect(screen.queryByText(/Good .*Audrey/)).toBeNull();
    expect(screen.queryByPlaceholderText("Add your own…")).toBeNull();
  }
});

it("shows a first-open ceremony once per owner and discards a previous owner’s mounted state", async () => {
  localStorage.setItem("fw_demo6_intro_seen_v1:a", "1");
  const rendered = render(view(true));
  await ready();
  expect(screen.getByText(/Good .*Audrey/)).toBeVisible();
  expect(screen.queryByRole("dialog", { name: "Welcome" })).toBeNull();
  mocks.owner = "b";
  rendered.rerender(view(true));
  expect(screen.queryByText(/Good .*Audrey/)).toBeNull();
  expect(await screen.findByRole("dialog", { name: "Welcome" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Begin" }));
  expect(screen.getByText(/Good .*Beth/)).toBeVisible();
  expect(localStorage.getItem("fw_demo6_intro_seen_v1:b")).toBe("1");
  rendered.rerender(view(false));
  mocks.auth.mockResolvedValue({ id: "c" });
  rendered.rerender(view(true));
  expect(await screen.findByRole("alert")).toHaveTextContent("verify your account");
  expect(screen.queryByText(/Good .*Beth/)).toBeNull();
});

it("refreshes the confirmed cycle on return without reloading unrelated sources", async () => {
  localStorage.setItem("fw_demo6_intro_seen_v1:a", "1");
  const rendered = render(view(true));
  await ready();
  rendered.rerender(view(false));
  mocks.rows.mockImplementation(async name => name === "UserProfile"
    ? [record("a", { last_period_start_date: day, display_name: "Audrey" })] : []);
  act(() => window.dispatchEvent(new Event("femwell:profile-updated")));
  rendered.rerender(view(true));
  await ready();
  expect(screen.getByText("Day 1 · Menstrual")).toBeVisible();
  expect(mocks.rows.mock.calls.filter(([name]) => name === "UserProfile")).toHaveLength(2);
  expect(mocks.rows.mock.calls.filter(([name]) => name === "JournalEntries")).toHaveLength(2);
  expect(mocks.auth).toHaveBeenLastCalledWith({ fresh: true });
});

it("does not reveal a former owner’s cycle after a changed account during refresh", async () => {
  localStorage.setItem("fw_demo6_intro_seen_v1:a", "1");
  const rendered = render(view(true));
  await ready();
  rendered.rerender(view(false));
  mocks.rows.mockImplementation(async name => {
    if (name !== "UserProfile") return [];
    mocks.auth.mockResolvedValue({ id: "b" });
    return [record("a", { last_period_start_date: day, display_name: "Audrey" })];
  });
  act(() => window.dispatchEvent(new Event("femwell:profile-updated")));
  rendered.rerender(view(true));
  expect(await screen.findByRole("alert")).toHaveTextContent("verify your account");
  expect(screen.queryByText("Day 1 · Menstrual")).toBeNull();
  expect(screen.queryByText(/Good .*Audrey/)).toBeNull();
});

it("uses only owned meals and drinks on the requested day, without repeating the batch", async () => {
  const rows = [record("a", { day_key: day, amount_ml: 250 }),
    record("b", { day_key: day, amount_ml: 500 }), record("a", { day_key: "2021-02-03", amount_ml: 750 })];
  const summary = await nutritionToday("a", null, day, { rows: { meals: rows, hydration: rows } });
  expect(summary).toMatchObject({ mealCount: 1, hydrationMl: 250 });
  expect(mocks.rows).not.toHaveBeenCalled();
});
