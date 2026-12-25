import { lazy, Suspense, useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { CalendarDays } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import { PageLoader } from "./components/common/LoadingSpinner";
import AssistantOverlay from "./components/assistant/AssistantOverlay";
import MobileBottomNav from "./components/layout/MobileBottomNav";
import LazyTool from "./components/common/LazyTool";
import ErrorBoundary from "./components/common/ErrorBoundary";

import { PodcastPlayerProvider } from "./components/lifestyle/listen/PodcastPlayerProvider";
import { PAPER_BG, InkFilter, Heart as BrandHeart } from "./components/journal/Editorial";
import { C, CLEAN_BG } from "./components/brand/cleanTokens";
import { resolveJessHandoff } from "@/components/assistant/jessHandoff";
import MiniPlayer from "./components/lifestyle/listen/MiniPlayer";
import ExpandedPlayer from "./components/lifestyle/listen/ExpandedPlayer";

const HIDE_NAV = ["Onboarding", "ContentPlayer", "CycleSettings"];
const LITE_NAV = ["ProgramDay", "ProgramDetail"];
const FloatingSidebar = lazy(() => import("./components/layout/FloatingSidebar"));

async function loadQuickLog(launch) {
  const [{ default: CheckinModal }, { quickDay, readQuickCheckin, saveQuickCheckin }] = await Promise.all([
    import("./components/today/CheckinModal"),
    import("./components/today/quickCheckin"),
  ]);
  const date = quickDay();
  const existing = await readQuickCheckin(launch.owner, date);
  return { default: function QuickLog() {
    return <CheckinModal existing={existing} userId={launch.owner} initialTab={launch.tab} dateStr={date}
      onClose={launch.close} onSave={async (_, patch) => {
        const saved = await saveQuickCheckin({ ...launch, date }, existing, patch);
        if (saved && launch.active()) toast.success("Check-in saved");
      }} />;
  } };
}

export default function Layout({ children, currentPageName }) {
  const { user } = useAuth();
  const cleanPreview = [
    "Journal", "Garden", "GardenElite", "Profile", "Settings", "Search", "Community",
    "Explore", "ContentPlayer", "ProgramsHub", "ProgramsElite", "ProgramDetail", "ProgramDay",
    "CycleSettings", "PartnerSettings", "Upgrade",
    "Events", "Deals", "PartnerSync", "ProgramsHubClassic",
    "DoctorExport", "Trends", "Insights", "WeeklyInsights", "Onboarding",
    "SkinHair",
    "Today", "TodayClipboardDemo", "Planner", "PlannerElite", "PlannerLiveTest", "Health", "Pulse", "PulseElite", "PulseHub", "Nutrition", "NutritionElite",
    "Lifestyle", "LifestyleElite", "LifestyleDetail", "Saved", "WatchListen",
    "BookReader", "FictionReader", "FocusedLifestyleDemo", "CalmLifestyleDemo", "HouseWorldDemo",
    "Becoming", "Mirror", "Move", "Kindred", "Curious", "Delight", "Nest", "Tonight", "Make", "Outside", "Money",
  ].includes(currentPageName);
  const navPageName = [
    "SkyWorldsDemo", "FocusedLifestyleDemo", "CalmLifestyleDemo",
    "LifestyleDetail", "Saved", "WatchListen", "BookReader", "FictionReader",
  ].includes(currentPageName) ? "Lifestyle" : currentPageName;
  const showNav = !HIDE_NAV.includes(currentPageName);
  const hasProgrammeDrawer = LITE_NAV.includes(currentPageName);

  const [quickLog, setQuickLog] = useState(null);
  const activeQuickLog = useRef(null);
  const [assistant, setAssistant] = useState(null);

  useEffect(() => {
    let sequence = 0;
    const openHandler = async event => {
      const request = ++sequence;
      setAssistant(null);
      try {
        const handoff = await resolveJessHandoff(user?.id, event.detail);
        if (request === sequence) setAssistant(handoff);
      } catch {
        if (request === sequence) setAssistant({ error: true });
      }
    };
    const closeHandler = () => { sequence++; setAssistant(null); };
    window.addEventListener("fw_open_assistant", openHandler);
    window.addEventListener("fw_close_assistant", closeHandler);
    return () => {
      sequence++;
      window.removeEventListener("fw_open_assistant", openHandler);
      window.removeEventListener("fw_close_assistant", closeHandler);
    };
  }, [user?.id]);
  useEffect(() => {
    if (!hasProgrammeDrawer) return;
    const leave = () => { activeQuickLog.current = null; setQuickLog(null); };
    leave();
    window.addEventListener("popstate", leave);
    return () => {
      activeQuickLog.current = null;
      window.removeEventListener("popstate", leave);
    };
  }, [currentPageName, user?.id, hasProgrammeDrawer]);

  const openQuickLog = (tabId = "cycle", trigger) => {
    if (!user?.id || activeQuickLog.current) return;
    const opener = trigger?.isConnected ? trigger : document.activeElement;
    const close = () => {
      if (activeQuickLog.current !== launch) return;
      activeQuickLog.current = null;
      setQuickLog(null);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
    const launch = { tab: tabId, owner: user.id, opener, close, active: () => activeQuickLog.current === launch };
    activeQuickLog.current = launch;
    setQuickLog(launch);
  };

  return (
    <PodcastPlayerProvider>
    {/* Match the shell to each page so the ground stays continuous at the edges. */}
    <div className="min-h-screen" style={{ ...(cleanPreview ? CLEAN_BG : PAPER_BG) }}>
      {/* Global SVG <filter> defs (#inkCarve / #inkCarveSm) — supplies the metallic
          3D carve that tier-1 .fw-display headings reference via filter:url(#inkCarve),
          so every production page title matches the journal demo's <Script carve>.
          Mounted once at the shell root; the 0x0 svg is invisible/aria-hidden. */}
      <InkFilter />
      <style>{`@media print { .no-print { display: none !important; } .print-only { display: block !important; } }`}</style>
      {/* GO-LIVE 2026-07: the persistent CALENDAR ICON — the single logging entry
          (replaces the retired "+" FAB). Top-right, on every nav page; opens the
          universal calendar (CalendarOverlay listens for "fw_open_calendar"). */}
      {showNav && currentPageName !== "HouseWorldDemo" && (
        <button
          onClick={event => window.dispatchEvent(new CustomEvent("fw_open_calendar", { detail: { opener: event.currentTarget } }))}
          aria-label="Open calendar — log or plan"
          className="no-print"
          style={{
            position: "fixed",
            top: "calc(env(safe-area-inset-top, 0px) + 10px)",
            right: 12,
            zIndex: 70,
            width: 44, height: 44, borderRadius: 13,
            border: cleanPreview ? `1px solid ${C.hair}` : "1px solid var(--border, #D8CFBC)",
            background: cleanPreview ? C.surface : "var(--surface, #F4EFE3)",
            display: "grid", placeItems: "center", cursor: "pointer",
            boxShadow: "0 2px 10px rgba(11,8,5,0.16)",
          }}
        >
          <CalendarDays size={20} color="#7A1A12" strokeWidth={1.9} />
        </button>
      )}
      {/* Reveal programme controls together with their drawer listener. */}
      <ErrorBoundary>
        <Suspense fallback={<PageLoader />}>
          {hasProgrammeDrawer && <FloatingSidebar currentPageName={navPageName} mode="lite" openQuickLog={openQuickLog} />}
          <main
            id="main-content"
            data-clean-ground={cleanPreview || undefined}
            role="main"
            className={showNav ? "pb-36" : ""}
          >
            {children}
          </main>
        </Suspense>
      </ErrorBoundary>
      {showNav && currentPageName !== "Today" && (
        <footer
          role="contentinfo"
          className={showNav ? "pb-24 no-print" : "no-print"}
          style={{
            textAlign: "center",
            padding: "16px",
            fontSize: 12,
            color: "var(--mauve)",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 5,
            width: "100%",
          }}
        >
          Made with
          <BrandHeart size={24} style={{ margin: "0 2px" }} />
          <span className="sr-only">love</span> in 2026
          <span aria-hidden style={{ margin: "0 6px", color: "#9B8B7A" }}>·</span>
          {/* Sprint 12 batch 1 — small muted legal links on every page footer. */}
          <a href="/Privacy" style={{ color: "#9B8B7A", textDecoration: "none", fontSize: 12 }}>Privacy</a>
          <span aria-hidden style={{ margin: "0 4px", color: "#9B8B7A" }}>·</span>
          <a href="/Terms" style={{ color: "#9B8B7A", textDecoration: "none", fontSize: 12 }}>Terms</a>
        </footer>
      )}
      {showNav && !["Ideas", "HouseWorldDemo", "AssistantClassic"].includes(currentPageName) && (
        <Link
          to="/Ideas"
          aria-label="Open Ideas (Design Lab — dev only)"
          style={{
            position: "fixed",
            right: 14,
            bottom: "calc(96px + env(safe-area-inset-bottom, 0px))",
            zIndex: 60,
            padding: "8px 14px",
            background: "#3A2C1A",
            color: "#F4EDDB",
            borderRadius: 9999,
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            textDecoration: "none",
            boxShadow: "0 6px 18px rgba(0,0,0,0.22)",
            border: "1px solid rgba(244,237,219,0.18)",
          }}
        >
          Ideas · dev
        </Link>
      )}
      {showNav && <MobileBottomNav currentPageName={navPageName} />}
      {assistant?.error && <div role="alert" className="fixed inset-x-4 bottom-28 z-[300] rounded-2xl bg-white p-4 shadow-lg">
        We couldn’t verify your account. Open Jess again to retry.
        <button className="ml-3 min-h-11" onClick={() => window.dispatchEvent(new CustomEvent("fw_close_assistant"))}>Dismiss</button>
      </div>}
      <AssistantOverlay
        open={!!assistant && assistant.expectedOwnerId === user?.id && !assistant.error}
        onClose={() => {
          // Broadcast so the bottom nav clears the Jess active-pill on close.
          window.dispatchEvent(new CustomEvent("fw_close_assistant"));
        }}
        expectedOwnerId={assistant?.expectedOwnerId}
        initialPrompt={assistant?.initialPrompt}
        initialDraft={assistant?.initialDraft}
        initialView={assistant?.initialView}
      />
      {hasProgrammeDrawer && quickLog && quickLog.owner === user?.id && (
        <LazyTool loader={() => loadQuickLog(quickLog)} name="quick log" close={quickLog.close} launch={quickLog} />
      )}
      <MiniPlayer />
      <ExpandedPlayer />
    </div>
    </PodcastPlayerProvider>
  );
}
