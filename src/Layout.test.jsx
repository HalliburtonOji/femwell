import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import Layout from "./Layout";

vi.mock("@/api/base44Client", () => ({ base44: {
  auth: { me: vi.fn(async () => ({ id: "owner" })) },
  entities: { DailyCheckins: { filter: vi.fn(async () => []) } },
} }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: "owner" } }) }));
vi.mock("./components/layout/FloatingSidebar", () => ({ default: ({ openQuickLog }) =>
  <button onClick={() => openQuickLog()}>Log today</button> }));
vi.mock("./components/layout/MobileBottomNav", () => ({ default: ({ currentPageName }) => <nav aria-label={currentPageName} /> }));
vi.mock("./components/today/CheckinModal", () => ({ default: ({ userId, onClose }) =>
  <button onClick={onClose}>Close log for {userId}</button> }));
vi.mock("./components/programs/MilestoneCelebrationModal", () => ({ MilestoneEventListener: () => null }));
vi.mock("./components/lifestyle/listen/PodcastPlayerProvider", () => ({ PodcastPlayerProvider: ({ children }) => children }));
vi.mock("./components/lifestyle/listen/MiniPlayer", () => ({ default: () => null }));
vi.mock("./components/lifestyle/listen/ExpandedPlayer", () => ({ default: () => null }));
vi.mock("./components/journal/Editorial", () => ({ PAPER_BG: { backgroundColor: "#ece7da" }, InkFilter: () => null, Heart: () => null }));
vi.mock("./components/brand/cleanTokens", () => ({ C: { surface: "#fff", hair: "#eae7e0" }, CLEAN_BG: { backgroundColor: "#f5f4f1" } }));
vi.mock("./components/common/ErrorBoundary", () => ({ default: ({ children }) => children }));
vi.mock("./components/assistant/AssistantOverlay", () => ({ default: ({ open, initialPrompt, initialDraft }) => open ? <output data-testid="jess-handoff">{JSON.stringify({ initialPrompt, initialDraft })}</output> : null }));

describe("Lifestyle article shell and Jess handoff", () => {
  it("mounts the programme drawer only on pages that provide its trigger", async () => {
    const page = name => <MemoryRouter><Layout currentPageName={name}><p>Page</p></Layout></MemoryRouter>;
    const { rerender } = render(page("Today"));
    expect(screen.queryByRole("button", { name: "Log today" })).toBeNull();
    rerender(page("ProgramDay"));
    expect(await screen.findByRole("button", { name: "Log today" })).toBeVisible();
    rerender(page("Lifestyle"));
    expect(screen.queryByRole("button", { name: "Log today" })).toBeNull();
  });

  it("loads Quick Log for the verified owner and returns focus to the opener", async () => {
    const { base44 } = await import("@/api/base44Client");
    base44.auth.me.mockResolvedValue({ id: "owner" });
    render(<MemoryRouter><Layout currentPageName="ProgramDetail"><p>Programme</p></Layout></MemoryRouter>);
    const opener = await screen.findByRole("button", { name: "Log today" });
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByRole("status")).toHaveTextContent("Opening quick log");
    const close = await screen.findByRole("button", { name: "Close log for owner" }, { timeout: 8000 });
    expect(base44.auth.me).toHaveBeenCalledWith({ fresh: true });
    close.focus();
    fireEvent.click(close);
    expect(opener).toHaveFocus();
  });

  it.each([
    "Today", "TodayClipboardDemo", "Planner", "PlannerLiveTest", "Saved", "WatchListen", "Health", "Pulse",
    "Nutrition", "Journal", "Garden", "GardenElite", "Profile", "Settings", "Search", "Community",
    "Explore", "ContentPlayer", "ProgramsHub", "ProgramsElite", "ProgramDetail", "ProgramDay",
    "CycleSettings", "PartnerSettings", "Upgrade",
    "Events", "Deals", "PartnerSync", "ProgramsHubClassic",
    "DoctorExport", "Trends", "Insights", "WeeklyInsights", "Onboarding",
    "SkinHair",
  ])("uses the clean ground for %s", page => {
    const { container } = render(<MemoryRouter><Layout currentPageName={page}><p>Today</p></Layout></MemoryRouter>);
    expect(container.querySelector(".min-h-screen")).toHaveStyle({ backgroundColor: "#f5f4f1" });
    expect(screen.getByRole("main")).toHaveAttribute("data-clean-ground", "true");
  });
  it("retains the existing paper treatment on legacy routes", () => {
    render(<MemoryRouter><Layout currentPageName="JournalDemo1"><p>Journal</p></Layout></MemoryRouter>);
    expect(screen.getByRole("main")).not.toHaveAttribute("data-clean-ground");
  });
  it.each(["LifestyleDetail", "Saved", "WatchListen", "BookReader", "FictionReader"])("keeps Lifestyle selected on %s", page => {
    render(<MemoryRouter><Layout currentPageName={page}><p>Item</p></Layout></MemoryRouter>);
    expect(screen.getByRole("navigation", { name: "Lifestyle" })).toBeInTheDocument();
  });
  it("puts a clean base under direct article links without an appearance flag", () => {
    const { container } = render(<MemoryRouter><Layout currentPageName="LifestyleDetail"><p>Article</p></Layout></MemoryRouter>);
    expect(container.querySelector(".min-h-screen")).toHaveStyle({ backgroundColor: "#f5f4f1" });
  });
  it("puts the same clean base under a direct book link without an appearance flag", () => {
    const { container } = render(<MemoryRouter><Layout currentPageName="BookReader"><p>Book</p></Layout></MemoryRouter>);
    expect(container.querySelector(".min-h-screen")).toHaveStyle({ backgroundColor: "#f5f4f1" });
  });
  it("puts clean ground under an older direct fiction link too", () => {
    const { container } = render(<MemoryRouter><Layout currentPageName="FictionReader"><p>Story</p></Layout></MemoryRouter>);
    expect(container.querySelector(".min-h-screen")).toHaveStyle({ backgroundColor: "#f5f4f1" });
  });
  it("prefills article context without converting it to an auto-sent prompt", async () => {
    render(<MemoryRouter><Layout currentPageName="LifestyleDetail"><p>Article</p></Layout></MemoryRouter>);
    fireEvent(window, new CustomEvent("fw_open_assistant", { detail: { context: "A place to begin again" } }));
    expect(JSON.parse((await screen.findByTestId("jess-handoff")).textContent)).toEqual({ initialPrompt: null, initialDraft: "Can we talk about “A place to begin again”?" });
  });
  it("keeps intentional initialPrompt requests as prompts, without a stale context draft", async () => {
    render(<MemoryRouter><Layout currentPageName="LifestyleDetail"><p>Article</p></Layout></MemoryRouter>);
    fireEvent(window, new CustomEvent("fw_open_assistant", { detail: { context: "A place to begin again" } }));
    fireEvent(window, new CustomEvent("fw_open_assistant", { detail: { initialPrompt: "A chosen question" } }));
    expect(JSON.parse((await screen.findByTestId("jess-handoff")).textContent)).toEqual({ initialPrompt: "A chosen question", initialDraft: null });
  });
});
