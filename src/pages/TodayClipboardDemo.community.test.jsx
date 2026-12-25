import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import TodayClipboardDemo, { TodayCommunityActions, TodayStoryLink } from "./TodayClipboardDemo";
import DailyStoryReel from "@/components/planner/today/DailyStoryReel";
import { isChapterRead, markChapterRead } from "@/components/lifestyle/dailyStory";
import Community from "./Community";
import { base44 } from "@/api/base44Client";
import { closeLogger, getLoggerState } from "@/components/loggerState";

vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: "owner" } }) }));
vi.mock("@/components/community/communityAnon", async original => ({
  ...await original(),
  communityHash: async userId => "fixture-" + userId,
}));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn() },
    functions: { invoke: vi.fn() },
    entities: new Proxy({}, { get: (_, name) => ({
      filter: name === "Echo" ? echoRead : name === "QotdResponse" ? readAnswers : name === "DailyStory" ? readChapters : vi.fn().mockResolvedValue([]),
      list: vi.fn().mockResolvedValue([]),
    }) }),
  },
}));
vi.mock("@/components/growth/GrowthLive", () => ({
  IntentionLive: () => null, LineOfDayLive: () => null, TinyMissionLive: () => null,
  DayOffLive: () => null, ResonanceLive: () => null,
}));

const echoRead = vi.hoisted(() => vi.fn().mockResolvedValue([]));
const readAnswers = vi.hoisted(() => vi.fn().mockResolvedValue([]));
const readChapters = vi.hoisted(() => vi.fn().mockResolvedValue([]));

beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  base44.auth.me.mockResolvedValue({ id: "owner" });
  echoRead.mockResolvedValue([]);
  readChapters.mockResolvedValue([]);
});

it("renders both links on the live card without fetching peer Echo content", async () => {
  localStorage.setItem("fw_demo6_intro_seen_v1:owner", "1");
  render(<MemoryRouter initialEntries={["/Today"]}><TodayClipboardDemo /></MemoryRouter>);
  const answer = await screen.findByRole("link", { name: "Answer today’s question" });
  expect(answer).toHaveAttribute("href", "/Community?view=qotd");
  expect(screen.getByRole("link", { name: "Leave an echo" })).toHaveAttribute("href", "/Community?view=echo");
  expect(echoRead).not.toHaveBeenCalled();
  expect(base44.functions.invoke).not.toHaveBeenCalledWith("postEcho", expect.anything());
  expect(base44.functions.invoke).not.toHaveBeenCalledWith("answerQotd", expect.anything());
});

function StoryJourney({ reel }) {
  const location = useLocation();
  const navigate = useNavigate();
  const active = location.pathname === "/Today";
  return <>
    {reel ? (active && <DailyStoryReel />) : <div id="t-section-track" hidden={!active}>
      <TodayStoryLink owner="owner" routeActive={active}
        action={{ href: "/Lifestyle?tab=daily_story&open=one%2Ftwo", label: "Read your chapter" }} />
    </div>}
    {!active && <button onClick={() => navigate(-1)}>{location.pathname + location.search}</button>}
  </>;
}

it("returns to the chapter link and the precise Today rail position", () => {
  render(<MemoryRouter initialEntries={["/Today"]}><StoryJourney /></MemoryRouter>);
  const opener = screen.getByRole("link", { name: "Read your chapter" });
  const track = document.getElementById("t-section-track");
  track.scrollLeft = 570;
  fireEvent.click(opener);
  track.scrollLeft = 0;
  fireEvent.click(screen.getByRole("button", { name: "/Lifestyle?tab=daily_story&open=one%2Ftwo" }));
  expect(opener).toHaveFocus();
  expect(track.scrollLeft).toBe(570);
});

it("takes the owner’s next chapter from the reel without marking it on preview", async () => {
  readChapters.mockResolvedValue([
    { id: "one/two", series_key: "garden", day_number: 1, segment_text: "The earlier chapter.", is_active: true },
    { id: "second", series_key: "garden", day_number: 2, segment_text: "The following chapter.", is_active: true },
  ]);
  markChapterRead("one/two", "other");
  render(<MemoryRouter initialEntries={["/Today"]}><StoryJourney reel /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: /Daily Story:/ }));
  fireEvent.click(await screen.findByRole("button", { name: "/Lifestyle?tab=daily_story&open=one%2Ftwo" }));
  expect(isChapterRead("one/two", "owner")).toBe(false);
  expect(localStorage.getItem("fw_read_chapter_one/two")).toBeNull();
  expect(await screen.findByRole("button", { name: /Daily Story:/ })).toHaveFocus();
});

function TrackJourney() {
  const location = useLocation();
  const navigate = useNavigate();
  const active = location.pathname !== "/Track";
  return <>
    <div hidden={!active}><TodayClipboardDemo routeActive={active} /></div>
    <button onClick={() => navigate(-1)}>{location.pathname + location.search}</button>
  </>;
}

it("restores the calendar month and period link after returning from Track", async () => {
  localStorage.setItem("fw_demo6_intro_seen_v1:owner", "1");
  render(<MemoryRouter initialEntries={["/Today"]}><TrackJourney /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Open your cycle calendar" }));
  fireEvent.click(await screen.findByRole("button", { name: "Previous month" }, { timeout: 10000 }));
  const month = screen.getByRole("region", { name: /Cycle ribbon/ }).getAttribute("aria-label");
  fireEvent.click(screen.getByRole("link", { name: /Log a period/ }));
  fireEvent.click(await screen.findByRole("button", { name: "/Track?focus=cycle" }));
  const opener = await screen.findByRole("link", { name: /Log a period/ });
  expect(screen.getByRole("region", { name: /Cycle ribbon/ })).toHaveAttribute("aria-label", month);
  await waitFor(() => expect(opener).toHaveFocus());
});

it("resolves the legacy Track alias only on live Today", async () => {
  localStorage.setItem("fw_demo6_intro_seen_v1:owner", "1");
  const path = "?tab=track&focus=symptoms&date=2025-03-29";
  const live = render(<MemoryRouter initialEntries={["/Today" + path]}><TrackJourney /></MemoryRouter>);
  expect(await screen.findByText("/Track?focus=symptoms&date=2025-03-29")).toBeVisible();
  live.unmount();
  render(<MemoryRouter initialEntries={["/TodayClipboardDemo" + path]}><TrackJourney /></MemoryRouter>);
  expect(await screen.findByRole("button", { name: "Open your cycle calendar" })).toBeVisible();
  expect(screen.getByText("/TodayClipboardDemo" + path)).toBeVisible();
});

it("consumes the old check-in handoff once, preserving the rest of the URL", async () => {
  localStorage.setItem("fw_demo6_intro_seen_v1:owner", "1");
  render(<MemoryRouter initialEntries={["/Today?open_log=1&source=reminder"]}><TrackJourney /></MemoryRouter>);
  await screen.findByText("/Today?source=reminder");
  expect(getLoggerState().open).toBe(true);
  closeLogger();
  expect(getLoggerState().open).toBe(false);
});

// Today stays mounted while the gated Community page owns the destination.
function Journey({ owner, gated = false }) {
  const location = useLocation();
  const navigate = useNavigate();
  const active = location.pathname === "/Today";
  return (
    <>
      <div id="t-section-track" hidden={!active}>
        <TodayCommunityActions owner={owner} view="qotd" routeActive={active} />
      </div>
      {!active && (gated ? <Community /> : (
        <button onClick={() => navigate(-1)}>
          {location.pathname + location.search} {location.state?.fromToday ? "from Today" : ""}
        </button>
      ))}
    </>
  );
}

it.each([
  ["Answer today’s question", "/Community?view=qotd"],
  ["Leave an echo", "/Community?view=echo"],
  ["Open Community", "/Community"],
])("opens %s through Community and restores the precise opener on Back", (name, path) => {
  render(<MemoryRouter initialEntries={["/Today"]}><Journey owner="owner" /></MemoryRouter>);
  expect(screen.queryByRole("textbox")).toBeNull();
  const opener = screen.getByRole("link", { name });
  const track = document.getElementById("t-section-track");
  track.scrollLeft = 600;
  fireEvent.click(opener);
  track.scrollLeft = 0;
  fireEvent.click(screen.getByRole("button", { name: path + " from Today" }));
  expect(opener).toHaveFocus();
  expect(track.scrollLeft).toBe(600);
});

it("keeps the draft after a failed answer and returns to the card only after confirmed sharing", async () => {
  render(<MemoryRouter initialEntries={["/Today"]}><Journey owner="owner" gated /></MemoryRouter>);
  const opener = screen.getByRole("link", { name: "Answer today’s question" });
  fireEvent.click(opener);
  expect(screen.getByRole("dialog", { name: /Adults only/ })).toBeVisible();
  expect(base44.functions.invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /18 or over/ }));
  const draft = await screen.findByRole("textbox", { name: "Your answer" });
  fireEvent.change(draft, { target: { value: "A kind word" } });
  const submit = screen.getByRole("button", { name: "Share, then see the room" });
  base44.functions.invoke.mockResolvedValueOnce({ data: { ok: false } });
  fireEvent.click(submit);
  expect(await screen.findByRole("alert")).toHaveTextContent(/still here/);
  expect(draft).toHaveValue("A kind word");
  base44.functions.invoke.mockImplementationOnce(async (_, payload) => {
    readAnswers.mockResolvedValueOnce([{ ...payload, id: "answer", hidden: false }]);
    return { data: { ok: true, response: { id: "answer" } } };
  });
  fireEvent.click(submit);
  expect(await screen.findByText(/You answered/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Back to Today" }));
  expect(opener).toHaveFocus();
});

it("opens the Echo composer only behind the age gate and returns to the same link", async () => {
  render(<MemoryRouter initialEntries={["/Today"]}><Journey owner="owner" gated /></MemoryRouter>);
  const opener = screen.getByRole("link", { name: "Leave an echo" });
  fireEvent.click(opener);
  expect(screen.getByRole("dialog", { name: /Adults only/ })).toBeVisible();
  expect(base44.functions.invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /18 or over/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Leave a line" }));
  const composer = screen.getByRole("dialog", { name: "Share as an echo" });
  expect(composer).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  fireEvent.click(screen.getByRole("button", { name: "Back to Today" }));
  expect(opener).toHaveFocus();
});

it("does not restore the previous account’s focus after an account switch", () => {
  const page = owner => <MemoryRouter initialEntries={["/Today"]}><Journey owner={owner} /></MemoryRouter>;
  const { rerender } = render(page("first"));
  const opener = screen.getByRole("link", { name: "Leave an echo" });
  fireEvent.click(opener);
  rerender(page("second"));
  fireEvent.click(screen.getByRole("button", { name: /from Today/ }));
  expect(opener).not.toHaveFocus();
});
