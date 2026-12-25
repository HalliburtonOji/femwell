// JournalHub — the REAL Journal page reimagined as a calm Daily Hub home + a Hero
// Card Slider of surface cards, each opening the FULL existing (data-wired) Journal
// surface in a bottom sheet. The Journal analogue of NutritionHub.
//
// This is PRODUCTION code wired to real Base44 entities. The header reads REAL
// JournalEntries (entries this cycle, last entry, On-This-Day peek) and a live Jess
// prompt; the slider cards open the REAL Journal components (NewEntrySheet composer,
// EchoWall, EntryReader, JournalInsightsTab, CycleMirror, SealedLettersSection,
// ThreadView, WitnessInbox/AskForWitnessSheet, PhaseTwin, TonightReflection) — never
// mock data, never a rewritten write path. Every card's primary action OPENS the
// existing component, so the proven optimistic+guarded writes, the anonymity hashing
// (echoAnon/witnessAnon) and the crisis routing (echoConfig CRISIS_*) stay intact.
//
// Orchestration preserved from src/pages/Journal.jsx:
//   · auth.me() → Promise.all(JournalEntries / UserProfile)  (both .catch-guarded)
//   · ?compose=1&seed=…&type=…  → opens the composer seeded (same as Journal.jsx)
//   · ?open=witness | ?open=twin → opens that overlay (same as Journal.jsx)
//   · handleSaved (optimistic local merge) → FourLivesChooser → echo/seal/witness seeds
//   · handleDelete / handlePin (guarded, reused) for the EntryReader
//   · phase/cycleDay derived via the SAME computeCycleDay the live page uses
//
// Brand: Editorial cream/ink (Ephesis + Cormorant via Editorial constants), Lucide/SVG,
// NO EMOJI, gentle glances not scoreboards/streaks, Jess present, phone-first, UK voice.
import { lazy, memo, Suspense, useMemo, useState, useEffect, useRef } from "react";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { withTimeout } from "@/utils/safeEntity";
import { changeEntry, createEntry } from "@/components/journal/journalWrites";
import JournalDialog from "@/components/journal/JournalDialog";
import { base44 } from "@/api/base44Client";
import { pickProfile } from "@/utils/userProfile";
import { format, parseISO } from "date-fns";
import { useNavigate, useLocation } from "react-router-dom";
import { useExactJournalEntry } from "@/lib/lifestyleReturns";
import { computeCycleDay } from "@/hooks/useCycleDay";
import {
  Feather, Waves, Eye, Users, BarChart2, Lock, Hash, CalendarHeart, Moon,
  Sprout, X, Check, Mic,
} from "lucide-react";
import {
  T, UI, SERIF, Eyebrow, Rule, Hand, Heart, Script, useEditorialFonts,
} from "@/components/journal/Editorial";

import { VineMotifV2, floraKeyframes, Butterfly, SwayBloom } from "@/components/brand/flora";
import JumpToButton from "@/components/layout/JumpToButton";
import { collectThreads, entriesInThread } from "@/components/journal/threads";
import { relativeDate, entryDateObj, cycleDayForDate } from "@/components/journal/journalDates";
import { TWIN_ENABLED } from "@/components/journal/twin/twinConfig";

// The REAL surface components — reused exactly as Journal.jsx mounts them.
import NewEntrySheet from "@/components/journal/NewEntrySheet";
import EntryReader from "@/components/journal/EntryReader";
import FourLivesChooser from "@/components/journal/FourLivesChooser";
const EchoWall = lazy(() => import("@/components/journal/echo/EchoWall"));
const ShareAsEchoSheet = lazy(() => import("@/components/journal/echo/ShareAsEchoSheet"));
const AskForWitnessSheet = lazy(() => import("@/components/journal/witness/AskForWitnessSheet"));
const WitnessInbox = lazy(() => import("@/components/journal/witness/WitnessInbox"));
const PhaseTwin = lazy(() => import("@/components/journal/twin/PhaseTwin"));
const CycleMirror = lazy(() => import("@/components/journal/CycleMirror"));
const ThreadView = lazy(() => import("@/components/journal/ThreadView"));
const SealedLetterCompose = lazy(() => import("@/components/journal/sealed/SealedLetterCompose"));
const SealedLettersList = lazy(() => import("@/components/journal/sealed/SealedLettersSection"));
const JournalInsightsTab = lazy(() => import("@/components/journal/JournalInsightsTab"));
import JournalHubSheet from "@/components/journal/JournalHubSheet";
// v4 REDESIGN (approved 2026-06-21): flora hero + ONE summary card + the §6.10 clipboard slider + the §6.7.6 quick-line popup. Every surface (write/echo/witness/twin/threads/sealed letters/mirror/on-this-day/insights/tonight) opens its FULL real component via the kept sheets — no feature lost, no new function.
import { SpeciesBloom } from "@/components/brand/floraLibrary";
import { SummaryCard } from "@/components/brand/Card";
import { ClipboardSlider, Clipboard } from "@/components/brand/ClipboardSlider";


const COL = 430;     // phone column (matches NutritionHub)

// ── Phase → season (lifted verbatim from Journal.jsx so the framing is identical) ─
const PHASE_SEASON = {
  menstrual:  { name: "Inner Winter",  line: "Soft pace. The body is doing the work." },
  follicular: { name: "Inner Spring",  line: "Something new wants to begin." },
  ovulatory:  { name: "Inner Summer",  line: "Your voice carries today." },
  luteal:     { name: "Inner Autumn",  line: "Boundaries feel natural now." },
};

// Surface registry — drives the slider cards AND the sheets. Every live Journal
// feature is represented; "twin" only appears when TWIN_ENABLED (same gate the
// JournalHubSheet uses), so we never offer an absent surface.
const SURFACES = [
  { id: "write",    label: "Write",          eyebrow: "A line is enough",          accent: T.crimson, Icon: Feather },
  { id: "echo",     label: "Echo Wall",      eyebrow: "One line, anonymously",     accent: T.gold,    Icon: Waves },
  { id: "witness",  label: "Witness",        eyebrow: "Hold space, or be held",    accent: T.sage,    Icon: Eye },
  ...(TWIN_ENABLED
    ? [{ id: "twin", label: "Phase Twin",    eyebrow: "Twelve days, paired",       accent: T.sage,    Icon: Users }]
    : []),
  { id: "insights", label: "Insights",       eyebrow: "The shape of your writing", accent: T.gold,    Icon: BarChart2 },
  { id: "onthisday",label: "On This Day",    eyebrow: "Your mirror across cycles", accent: T.gold,    Icon: CalendarHeart },
  { id: "letters",  label: "Sealed Letters", eyebrow: "Notes to future you",       accent: T.gold,    Icon: Lock },
  { id: "threads",  label: "Threads",        eyebrow: "Series you are keeping",    accent: T.gold,    Icon: Hash },
  { id: "mirror",   label: "Cycle Mirror",   eyebrow: "Echoes from your phase",    accent: T.sage,    Icon: Moon },
  { id: "tonight",  label: "Tonight",        eyebrow: "Close the day, 90 seconds", accent: T.sage,    Icon: Moon },
];

// Time-of-day greeting (gentle, no emoji) — mirrors NutritionHub.
function greetingForNow(d = new Date()) {
  const h = d.getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

// The user's REAL first name, or null when we only have an account handle — copied
// verbatim from NutritionHub so a raw username like "ojihalliburton57" is never shown.
function firstNameOf(user) {
  const full = (user?.full_name || "").trim();
  if (!full) return null;
  const first = full.split(/\s+/)[0];
  const singleToken = full.split(/\s+/).length === 1;
  const emailLocal = ((user?.email || "").split("@")[0] || "").toLowerCase().replace(/[._-]+/g, "");
  const looksHandle =
    /\d/.test(first) ||
    first.length > 14 ||
    (singleToken && first.toLowerCase().replace(/[._-]+/g, "") === emailLocal);
  if (looksHandle) return null;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

// Entries-this-cycle rhythm — lifted from Journal.jsx (gentle count, never a streak).
function entriesThisCycle(entries, profile) {
  if (!entries.length || !profile?.last_period_start_date) {
    return { count: entries.length, label: "entries so far" };
  }
  try {
    const cycleStart = parseISO(profile.last_period_start_date);
    const today = new Date();
    if (cycleStart > today) return { count: entries.length, label: "entries so far" };
    const inCycle = entries.filter((e) => {
      const d = e.session_date ? parseISO(e.session_date) : e.created_date ? new Date(e.created_date) : null;
      return d && d >= cycleStart;
    });
    return { count: inCycle.length, label: "entries this cycle" };
  } catch {
    return { count: entries.length, label: "entries so far" };
  }
}

// A tidy one-line preview of an entry (same spirit as the Ledger's preview()).
function entryPreview(entry) {
  let t = (entry?.text || "").toString();
  if (entry?.card_type === "gratitude") t = t.split("\n").filter(Boolean).join(" · ");
  if (entry?.card_type === "todo" && (!t || !t.trim()) && Array.isArray(entry.todo_items)) {
    t = entry.todo_items.map((it) => it.text).filter(Boolean).join(" · ");
  }
  t = t.replace(/\s+/g, " ").trim();
  if (!t) return "(no words yet)";
  return t.length > 150 ? t.slice(0, 147).trimEnd() + "…" : t;
}

// "On this day" peek — past entries on the same cycle-day (±1) as today, else the
// same calendar date last year(s). Real, guarded, returns [] when nothing matches.
function onThisDayEntries(entries, profile, todayCycleDay) {
  const list = (entries || []).filter(Boolean);
  if (!list.length) return [];
  const now = new Date();
  if (profile?.last_period_start_date && todayCycleDay) {
    const matches = list.filter((e) => {
      const d = entryDateObj(e);
      if (!d) return false;
      if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) return false;
      const cd = cycleDayForDate(d, profile);
      return cd != null && Math.abs(cd - todayCycleDay) <= 1;
    });
    if (matches.length) return matches.slice(0, 3);
  }
  // calendar-date fallback (same month + day, a prior year)
  const cal = list.filter((e) => {
    const d = entryDateObj(e);
    return d && d.getMonth() === now.getMonth() && d.getDate() === now.getDate() && d.getFullYear() < now.getFullYear();
  });
  return cal.slice(0, 3);
}

export default function JournalHub() {
  useEditorialFonts();
  const navigate = useNavigate();
  const { search, state } = useLocation();
  const searchResult = state?.searchResult;
  const fromSearch = searchResult?.kind === "journal" && searchResult.id &&
    new URLSearchParams(search).get("entry") === searchResult.id;

  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [entryError, setEntryError] = useState(false);
  const [profileError, setProfileError] = useState(false);
  const [reload, setReload] = useState(0);
  const [savingEntry, setSavingEntry] = useState(false);
  const [readerError, setReaderError] = useState("");
  const pendingDelete = useRef(null);
  const pendingChoice = useRef(null);
  const updateLock = useRef(false);
  const active = useRef(false);
  const opener = useRef(null);
  const [threadReturnId, setThreadReturnId] = useState(null);
  const restoreFocus = () => opener.current?.focus({ preventScroll: true });


  // slider + sheets
  const [openSheet, setOpenSheet] = useState(null);    // surface id or null
  const [hubMenuOpen, setHubMenuOpen] = useState(false); // the "Jump to" switcher
  const [quickLine, setQuickLine] = useState(false);   // §6.7.6 quick-line popup

  // composer + the four-lives flow (reused, identical to Journal.jsx)
  const [showNewEntry, setShowNewEntry] = useState(false);
  const [composerMode, setComposerMode] = useState("Write"); // which mode the composer opens into (Voice from the hub mic)
  const [editEntry, setEditEntry] = useState(null);
  const [seedText, setSeedText] = useState("");
  const [seedType, setSeedType] = useState(null);
  const [seedThread, setSeedThread] = useState("");
  const [readEntry, setReadEntry] = useState(null);
  const [chooseEntry, setChooseEntry] = useState(null);
  const [echoSeed, setEchoSeed] = useState(null);
  const [sealSeed, setSealSeed] = useState(null);
  const [showShareEcho, setShowShareEcho] = useState(false);
  const [showAskWitness, setShowAskWitness] = useState(false);
  const [witnessEntry, setWitnessEntry] = useState(null);
  const [showWitnessInbox, setShowWitnessInbox] = useState(false);
  const [showTwin, setShowTwin] = useState(false);
  const [threadFilter, setThreadFilter] = useState(null);


  const linkedEntry = useExactJournalEntry({ entity: base44.entities.JournalEntries, userId: user?.id, authLoading: loading, search, onOpen: setReadEntry });


  useEffect(() => {
    active.current = true;
    let cancelled = false;
    setLoading(true);
    setUser(null);
    setEntries([]);
    setProfile(null);
    setReadEntry(null);
    setEditEntry(null);
    setChooseEntry(null);
    setOpenSheet(null);
    setThreadFilter(null);
    setThreadReturnId(null);
    setSeedText("");
    setSeedThread("");
    setSeedType(null);
    setEchoSeed(null);
    setSealSeed(null);
    setWitnessEntry(null);
    setShowShareEcho(false);
    setShowAskWitness(false);
    setShowWitnessInbox(false);
    setShowTwin(false);
    setShowNewEntry(false);
    setQuickLine(false);
    pendingChoice.current = null;
    pendingDelete.current = null;
    setEntryError(false);
    setProfileError(false);
    (async () => {
      try {
        const account = await withTimeout(base44.auth.me(), 3500, "Account");
        if (!account?.id || cancelled) return;
        const [data, profiles] = await Promise.allSettled([
          withTimeout(base44.entities.JournalEntries.filter({ user_id: account.id }, "-created_date", 200), 5000, "Journal"),
          withTimeout(base44.entities.UserProfile.filter({ user_id: account.id }), 5000, "Profile"),
        ]);
        if (cancelled) return;
        const verified = await withTimeout(base44.auth.me({ fresh: true }), 3500, "Account");
        if (cancelled || verified?.id !== account.id) return;
        setUser(account);
        const validEntries = Array.isArray(data.value);
        const validProfiles = Array.isArray(profiles.value);
        setEntryError(!validEntries);
        setProfileError(!validProfiles);
        setEntries(validEntries ? data.value.filter(entry => entry?.id && entry.user_id === account.id) : []);
        setProfile(validProfiles ? pickProfile(profiles.value.filter(row => row?.user_id === account.id)) : null);
      } catch {
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; active.current = false; };
  }, [reload]);
  const retryPage = () => setReload(value => value + 1);

  // ── deep-links: ?open=witness|twin and ?compose=1&seed=&type= (same as Journal.jsx)
  const composeSeedDone = useRef(false);
  useEffect(() => {
    if (!user || loading) return;
    try {
      const sp = new URLSearchParams(search);
      const open = sp.get("open");
      if (open === "witness") setShowWitnessInbox(true);
      else if (open === "twin" && TWIN_ENABLED) setShowTwin(true);
      if (!composeSeedDone.current && sp.get("compose") === "1") {
        composeSeedDone.current = true;
        const seed = sp.get("seed") || "";
        openSeeded(seed, sp.get("type") || null);
      }
    } catch { /* ignore */ }
  }, [search, user, loading]);

  // derived (real, guarded — null when there's no cycle data)
  const { phase, cycleDay } = useMemo(() => safeCycle(profile), [profile]);
  const season = phase ? PHASE_SEASON[phase] : null;
  const cycleCount = useMemo(() => entriesThisCycle(entries, profile), [entries, profile]);
  const threads = useMemo(() => collectThreads(entries), [entries]);
  const lastEntry = entries[0] || null;
  const onThisDay = useMemo(() => onThisDayEntries(entries, profile, cycleDay), [entries, profile, cycleDay]);
  const threadEntries = useMemo(() => {
    const matches = threadFilter ? entriesInThread(entries, threadFilter) : [];
    return [...matches.filter(entry => entry.is_pinned), ...matches.filter(entry => !entry.is_pinned)];
  }, [entries, threadFilter]);
  const weekCount = useMemo(() => entries.filter(entry => {
    const date = entryDateObj(entry);
    const elapsed = date && Date.now() - date.getTime();
    return date && elapsed >= 0 && elapsed < 7 * 86400000;
  }).length, [entries]);

  // ── seed helpers — verbatim from Journal.jsx so the composer behaves identically
  const openBlank = () => { setSeedText(""); setSeedType(null); setSeedThread(""); setComposerMode("Write"); setShowNewEntry(true); };
  const openVoice = () => { setSeedText(""); setSeedType(null); setSeedThread(""); setComposerMode("Voice"); setShowNewEntry(true); };  // hub mic → composer straight in Voice mode
  const openSeeded = (text, type = null) => { setComposerMode("Write"); setSeedText(text || ""); setSeedType(type); setSeedThread(""); setShowNewEntry(true); };
  const openInThread = (thread) => { setComposerMode("Write"); setSeedText(""); setSeedType(null); setSeedThread(thread || ""); setShowNewEntry(true); };
  const replyToPast = () => openSeeded("Replying to who I was…\n\n", "reflection");
  const closeComposer = saved => {
    setShowNewEntry(false);
    setEditEntry(null);
    setSeedText("");
    setSeedType(null);
    setSeedThread("");
    if (editEntry) setReadEntry(saved?.id ? saved : editEntry);
    if (pendingChoice.current) {
      setChooseEntry(pendingChoice.current);
      pendingChoice.current = null;
    }
  };

  const mergeEntry = entry => setEntries(previous => {
    const index = previous.findIndex(row => row.id === entry.id);
    if (index < 0) return [entry, ...previous];
    return previous.map(row => row.id === entry.id ? entry : row);
  });
  const handleSaved = entry => {
    if (!entry?.id || entry.user_id !== user?.id) return;
    if (editEntry) {
      setReadEntry(entry);
      setEditEntry(null);
      setShowNewEntry(false);
      if (entries.some(row => row.id === entry.id)) mergeEntry(entry);
      return;
    }
    mergeEntry(entry);
    if (entry.text?.trim()) pendingChoice.current = entry;
  };

  const changeFromReader = async (entry, patch) => {
    if (updateLock.current) return;
    updateLock.current = true;
    setReaderError("");
    setSavingEntry(true);
    try {
      const saved = await changeEntry(user?.id, entry, patch, pendingDelete);
      if (!active.current) return;
      if (saved && entries.some(row => row.id === saved.id)) mergeEntry(saved);
      if (!saved) setEntries(previous => previous.filter(row => row.id !== entry.id));
      setReadEntry(saved);
    } catch (error) {
      if (active.current) setReaderError(error.message === "Entry changed"
        ? "This entry changed elsewhere. Close it and reload your journal before trying again."
        : "We couldn’t confirm that change. Try again.");
    } finally {
      updateLock.current = false;
      if (active.current) setSavingEntry(false);
    }
  };
  const handleEditFromReader = entry => {
    setReadEntry(null);
    setReaderError("");
    setEditEntry(entry);
    setComposerMode("Write");
  };

  // ── open a surface by id. "write"/"tonight"/"onthisday"/"threads" route to the
  // composer or an in-page lens; the rest open their full surface in the HubSheet.
  const openSurface = (id) => {
    if (id === "write") { openBlank(); return; }
    if (id === "twin") { setShowTwin(true); return; }
    if (id === "tonight") { openSeeded(`${TONIGHT_LINE(phase)}\n\n`, "reflection"); return; }
    setOpenSheet(id);
  };

  // ── Jump-to switcher selection — same routing as Journal.jsx's handleHubSelect
  const handleHubSelect = id => {
    if (id === "doctor") { navigate("/DoctorExport"); return; }
    if (id.startsWith("thread:")) {
      setThreadFilter(id.slice("thread:".length));
      setOpenSheet("threads");
      return;
    }
    openSurface(id);
  };

  // ── the real surface for the open sheet ────────────────────────────────────
  const renderSurface = (id) => {
    if (!user) return null;
    if (entryError && ["mirror", "onthisday", "threads", "insights"].includes(id)) {
      return <p role="alert">Your entries couldn’t load. Close this sheet to try again.</p>;
    }
    switch (id) {
      case "echo":
        return <EchoWall user={user} profile={profile} phase={phase} lifeStage={profile?.life_stage || null} />;
      case "witness":
        return <WitnessInbox user={user} phase={phase} profile={profile} onClose={() => setOpenSheet(null)} />;
      case "insights":
        return <JournalInsightsTab user={user} entries={entries} />;
      case "letters":
        return <SealedLettersList user={user} profile={profile} />;
      case "mirror":
        return entries.length > 0
          ? <CycleMirror entries={entries} profile={profile} phase={phase} todayCycleDay={cycleDay} onReply={() => { setOpenSheet(null); replyToPast(); }} />
          : <p>Once you have written a few entries, your cycle mirror gathers here — what you wrote on this day, in this phase, before.</p>;
      case "onthisday":
        return entries.length > 0
          ? <CycleMirror entries={entries} profile={profile} phase={phase} todayCycleDay={cycleDay} onReply={() => { setOpenSheet(null); replyToPast(); }} />
          : <p>Nothing to look back on yet. As you keep writing, this is where past pages on the same day surface.</p>;
      case "threads":
        return threadFilter
          ? <ThreadView thread={threadFilter} entries={threadEntries} onBack={() => setThreadFilter(null)} onTap={entry => { setThreadReturnId(entry.id); setReadEntry(entry); }} onWrite={() => { setOpenSheet(null); openInThread(threadFilter); }} />
          : <ThreadsPicker threads={threads} onPick={(name) => setThreadFilter(name)} onWrite={() => { setOpenSheet(null); openBlank(); }} onNewThread={(name) => { setOpenSheet(null); openInThread(name); }} />;
      default:
        return null;
    }
  };

  const openMeta = openSheet ? SURFACES.find((s) => s.id === openSheet) : null;

  if (loading) {
    return (
      <div role="status" aria-label="Opening your journal" style={{ ...CLEAN_BG, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div className="w-8 h-8 rounded-full border-2 border-t-transparent animate-spin"
          style={{ borderColor: T.paperDeep, borderTopColor: T.gold }} />
      </div>
    );
  }

  if (!user) return (
    <div style={{ ...CLEAN_BG, padding: 24, minHeight: "100vh" }}>
      <p role="alert">Your journal couldn’t open. Sign in to your account and try again.</p>
      <button onClick={retryPage} style={{ minHeight: 44 }}>Try again</button>
    </div>
  );

  const greeting = greetingForNow();
  const firstName = firstNameOf(user);
  const phaseWord = phase ? phase.charAt(0).toUpperCase() + phase.slice(1) : null;

  return (
    <div className="fw-clean fw-journal" onClickCapture={event => {
      if (!event.target.closest('[role="dialog"]')) opener.current = event.target.closest("button");
    }} style={{ ...CLEAN_BG, minHeight: "100vh", fontFamily: SERIF, color: C.ink, paddingBottom: 120, position: "relative", overflowX: "hidden" }}
>
      <style>{CLEAN_CSS}{`
        .fw-journal button {min-height:44px;min-width:44px;overflow-wrap:anywhere;text-shadow:none!important}
        .fw-journal button:focus-visible {outline:2px solid ${C.ink};outline-offset:3px}
        .fw-journal .fw-clipboard-track section {background:${C.surface}!important;border-color:${C.hair}!important;box-shadow:${CLEAN_SHADOW}!important}
        .fw-journal .fw-clipboard-track section span {text-shadow:none!important}
        .fw-journal button[aria-label^="Board "] {min-width:20px;min-height:20px}
      `}</style>
      {["loading", "auth", "missing", "error"].includes(linkedEntry.status) && <div role={linkedEntry.status === "loading" ? "status" : "alert"} style={{ position: "relative", zIndex: 1, maxWidth: COL, margin: "18px auto", padding: "12px 18px", fontFamily: UI, fontSize: 13, lineHeight: 1.5 }}>
        {linkedEntry.status === "loading" ? "Opening your note…" : linkedEntry.status === "auth" ? "Your note couldn’t open. Sign in to your account and try again." : linkedEntry.status === "missing" ? "That note isn’t available in your journal. It may have been removed, or this link belongs to another account." : "Your note couldn’t load. Try again."}
        {linkedEntry.status === "error" && <button type="button" onClick={linkedEntry.retry} style={{ display: "block", minHeight: 44, color: T.ink, background: "transparent", border: 0, textDecoration: "underline" }}>Try again</button>}
      </div>}
      {/* botanical page texture — one low-opacity vine per fold, clipped (no horizontal scroll),
          behind content, never over text (BRAND_IDENTITY §4/§6.2). */}
      <div aria-hidden style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none", zIndex: 0 }}>
        <style>{floraKeyframes}</style>
        <div style={{ position: "absolute", top: 150, right: -26 }}><VineMotifV2 color={T.gold} color2={T.sage} opacity={0.1} w={150} /></div>
        <div style={{ position: "absolute", top: 720, left: -28 }}><VineMotifV2 color={T.sage} color2={T.gold} opacity={0.08} w={140} flip /></div>
        <div style={{ position: "absolute", top: 1320, right: -24 }}><VineMotifV2 color={T.gold} color2={T.sage} opacity={0.08} w={140} /></div>
      </div>

      {(entryError || profileError) && <div role="alert" style={{ maxWidth: COL, margin: "auto", padding: 16, fontFamily: UI }}>
        {entryError ? "Your entries couldn’t load." : "Your profile couldn’t load."} <button onClick={retryPage}>Try again</button>
      </div>}

      <div style={{ maxWidth: COL, margin: "0 auto", position: "relative", zIndex: 1 }}>

        {/* ── DAILY HUB header — rich summary, wired to real data ───────────── */}
        <JumpToButton pinned onClick={() => setHubMenuOpen(true)} />
        {/* ── v4 SIGNATURE TOP — the §6.8 flora hero (carved heart + bloom-in-ring) ── */}
        <header style={{ padding: "12px 18px 2px" }}>
          <div style={{ textAlign: "center" }}>
            <Eyebrow mb={4}>
              {firstName ? `${greeting}, ${firstName}` : greeting}{phaseWord ? ` · ${phaseWord}` : ""}{phaseWord && cycleDay ? ` · Day ${cycleDay}` : ""}{` · ${format(new Date(), "d MMMM").toUpperCase()}`}
            </Eyebrow>
          </div>
          <JournalHero season={season} />
        </header>

        {/* ── ONE summary card — signal-driven rows, each taps to the exact target (§6.8) ── */}
        <div style={{ padding: "16px 16px 0" }}>
          <SummaryCard eyebrow="Your pages, today" accent={T.gold} width="100%" rows={[
            lastEntry ? { Icon: Feather, label: `Last entry · ${relativeDate(lastEntry)}`, text: entryPreview(lastEntry), onClick: () => setReadEntry(lastEntry) } : null,
            onThisDay.length > 0 ? { Icon: CalendarHeart, label: "On this day", text: entryPreview(onThisDay[0]), onClick: () => openSurface("onthisday") } : null,
            { Icon: BarChart2, label: entryError ? "Entries unavailable" : weekCount > 0 ? `${weekCount} ${weekCount === 1 ? "entry" : "entries"} this week` : "A fresh page this week", text: entryError ? "Try again above." : cycleCount.count > 0 ? `${cycleCount.count} ${cycleCount.label} — you're building a pattern.` : "Whenever you're ready — a line is plenty.", onClick: () => openSurface("insights") },
          ].filter(Boolean)} />
        </div>

        {/* prominent PRIMARY ACTIONS — write OR speak, surfaced HIGH (right under the summary) so they're the
            first thing you reach. Voice is a co-equal, obvious mic affordance (Halli: voice-to-journal must
            not be buried in the composer); tapping the mic opens the composer straight in Voice mode. */}
        <div style={{ padding: "16px 16px 0", display: "flex", gap: 10 }}>
          <button onClick={openVoice} aria-label="Speak your journal entry (voice to text)" style={{ flex: 1, minWidth: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 9, background: T.sage, color: T.paper, border: "none", borderRadius: 16, padding: "16px 14px", fontFamily: UI, fontSize: 14, fontWeight: 700, letterSpacing: 0.6, textTransform: "uppercase", cursor: "pointer", boxShadow: "0 6px 18px rgba(143,175,143,0.32)" }}>
            <span aria-hidden style={{ display: "grid", placeItems: "center", width: 26, height: 26, borderRadius: 999, background: "rgba(255,255,255,0.22)", flexShrink: 0 }}><Mic size={16} /></span> Speak a page
          </button>
          <button onClick={openBlank} aria-label="Write a journal entry" style={{ flex: 1, minWidth: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 9, background: T.crimson, color: T.paper, border: "none", borderRadius: 16, padding: "16px 14px", fontFamily: UI, fontSize: 14, fontWeight: 700, letterSpacing: 0.6, textTransform: "uppercase", cursor: "pointer", boxShadow: "0 6px 18px rgba(188,46,39,0.25)" }}>
            <Feather size={18} /> Write a page
          </button>
        </div>
        <p style={{ textAlign: "center", fontFamily: UI, fontSize: 12, color: T.muted, margin: "8px 16px 0" }}>Tap the mic to speak your entry — it writes itself.</p>

        {/* ── COMPACT SPINE — a §6.10 CLIPBOARD SLIDER of journal spaces. Slide SIDEWAYS between boards
            instead of scrolling down a long list; every tile opens the FULL real surface, so every
            feature is preserved (write · echo · witness · twin · threads · sealed letters · mirror ·
            on-this-day · insights · tonight). Uniform 365×488 boards. */}
        <div style={{ padding: "18px 16px 0" }}>
          <Hand size={15} color={T.muted} style={{ display: "block", margin: "0 0 8px" }}>Your whole journal, gathered on a few boards — turn them sideways; each one opens in full.</Hand>
          <ClipboardSlider hint="Turn the page" accent={T.gold}>
            <Clipboard title="Write & reflect" sub="today's page" accent={T.crimson} flower="poppy" idx="cb-w">
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <SurfaceTile Icon={Feather} label="Leave a line" sub="a quick page" accent={T.crimson} onClick={() => setQuickLine(true)} />
                <SurfaceTile Icon={Moon} label="Tonight" sub="close the day" accent={T.sage} onClick={() => openSurface("tonight")} />
                <SurfaceTile Icon={CalendarHeart} label="On this day" sub="across cycles" accent={T.gold} onClick={() => openSurface("onthisday")} />
                <SurfaceTile Icon={Moon} label="Cycle Mirror" sub="your phase echoes" accent={T.sage} onClick={() => openSurface("mirror")} />
              </div>
            </Clipboard>
            <Clipboard title="Your circle" sub="held, anonymously" accent={T.gold} flower="cornflower" idx="cb-c">
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <SurfaceTile Icon={Waves} label="Echo Wall" sub="one line, anon" accent={T.gold} onClick={() => openSurface("echo")} />
                <SurfaceTile Icon={Eye} label="Witness" sub="hold or be held" accent={T.sage} onClick={() => openSurface("witness")} />
                {TWIN_ENABLED && <SurfaceTile Icon={Users} label="Phase Twin" sub="twelve days, paired" accent={T.sage} onClick={() => openSurface("twin")} />}
                <SurfaceTile Icon={Hash} label="Threads" sub="series you keep" accent={T.gold} onClick={() => openSurface("threads")} />
              </div>
            </Clipboard>
            <Clipboard title="Keep & see" sub="your archive" accent={T.sage} flower="lavender" idx="cb-k">
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <SurfaceTile Icon={BarChart2} label="Insights" sub="the shape of it" accent={T.gold} onClick={() => openSurface("insights")} />
                <SurfaceTile Icon={Lock} label="Sealed Letters" sub="notes to future you" accent={T.gold} onClick={() => openSurface("letters")} />
                <SurfaceTile Icon={Sprout} label="Your garden" sub="tend it" accent={T.sage} onClick={() => navigate("/Garden")} />
                <SurfaceTile Icon={Feather} label="Write a page" sub="the full composer" accent={T.crimson} onClick={openBlank} />
              </div>
            </Clipboard>
          </ClipboardSlider>
        </div>

        {/* (primary Write/Speak actions are surfaced HIGH, right under the summary — see above) */}

        {/* footer voice */}
        <footer style={{ textAlign: "center", padding: "30px 24px 0" }}>
          <Rule w={40} c={T.paperDeep} mb={12} />
          <div style={{ fontFamily: SERIF, fontSize: 13, color: T.muted, fontStyle: "italic" }}>
            A publication of one — locked to you, always.
          </div>
          <div style={{ fontFamily: UI, fontSize: 12, color: T.muted, marginTop: 8, letterSpacing: 0.3 }}>
            Gentle space for your stage — not medical advice.
          </div>
        </footer>

        {/* ── the universal "Jump to" switcher (reused JournalHubSheet) ───── */}
        <JournalHubSheet
          open={hubMenuOpen} restoreFocus={restoreFocus}
          onClose={() => setHubMenuOpen(false)}
          onSelect={handleHubSelect}
          threads={threads}
        />

        {/* ── the bottom sheet — the FULL real surface ───────────────────── */}
        <Suspense fallback={<div role="status" style={{ padding: 18 }}>Opening your journal…</div>}>
        {openMeta && !readEntry && !editEntry && !showNewEntry && !chooseEntry && (
          <JournalDialog title={openMeta.label} focusSelector={threadReturnId && `[data-journal-entry="${CSS.escape(threadReturnId)}"]`} restoreFocus={restoreFocus} onClose={() => { setOpenSheet(null); setThreadReturnId(null); if (openMeta.id === "threads") setThreadFilter(null); }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
              <h2 style={{ margin: 0, fontSize: 24 }}>{openMeta.label}</h2>
              <button aria-label="Close" onClick={() => { setOpenSheet(null); setThreadFilter(null); setThreadReturnId(null); }}><X size={18} /></button>
            </div>
            {renderSurface(openMeta.id)}
          </JournalDialog>
        )}

        {quickLine && <QuickLinePopup user={user} restoreFocus={restoreFocus} onClose={() => setQuickLine(false)} onSaved={mergeEntry} />}

        {/* ── Composer (reused NewEntrySheet — the proven write path) ─────── */}
        {(showNewEntry || editEntry) && user && (
          <NewEntrySheet
            restoreFocus={restoreFocus} user={user} phase={phase} cycleDay={cycleDay}
            editEntry={editEntry} seedText={seedText}
            seedCardType={seedType} seedThread={seedThread}
            threads={threads.map((t) => t.name)}
            initialMode={composerMode}
            onClose={closeComposer} onSaved={handleSaved}
          />
        )}

        {/* ── Entry reader (reused, with the proven delete/pin/share paths) ── */}
        <EntryReader key={readEntry?.id || "closed"}
          entry={readEntry} profile={profile} phase={phase}
          onClose={() => {
            setReaderError("");
            setReadEntry(null);
            if (fromSearch && readEntry?.id === searchResult.id) navigate(-1);
          }}
          onEdit={handleEditFromReader}
          managed busy={savingEntry} error={readerError} restoreFocus={restoreFocus}
          onDelete={entry => changeFromReader(entry, null)}
          onPin={entry => changeFromReader(entry, { is_pinned: !entry.is_pinned })}
          onShare={(entry) => { setChooseEntry(entry); setReadEntry(null); }}
        />

        {/* ── One entry, four lives (reused chooser → echo/seal/witness) ──── */}
        {chooseEntry && !showNewEntry && !editEntry && (
          <FourLivesChooser
            entry={chooseEntry} restoreFocus={restoreFocus}
            onClose={() => setChooseEntry(null)}
            onEcho={() => { setEchoSeed({ text: chooseEntry.text || "", sourceId: chooseEntry.id || null }); setShowShareEcho(true); setChooseEntry(null); }}
            onSeal={() => { setSealSeed(chooseEntry.text || ""); setChooseEntry(null); }}
            onWitness={() => { setWitnessEntry(chooseEntry); setShowAskWitness(true); setChooseEntry(null); }}
          />
        )}

        {/* ── Echo composer (reused — anonymity hashing + crisis intercept intact) ── */}
        {showShareEcho && user && (
          <ShareAsEchoSheet
            user={user} profile={profile} phase={phase}
            cycleDay={cycleDay} lifeStage={profile?.life_stage || null}
            seedText={echoSeed?.text || ""} sourceEntryId={echoSeed?.sourceId || null}
            onClose={() => { setShowShareEcho(false); setEchoSeed(null); }}
          />
        )}

        {/* ── Sealed-letter composer (reused — on-device AES, ciphertext only) ── */}
        {sealSeed !== null && user && (
          <SealedLetterCompose
            user={user} profile={profile} seedBody={sealSeed}
            onClose={() => setSealSeed(null)}
            onSealed={() => setSealSeed(null)}
          />
        )}

        {/* ── Witness Mode (reused) ── */}
        {showAskWitness && user && (
          <AskForWitnessSheet
            user={user} phase={phase} profile={profile} entry={witnessEntry}
            onClose={() => { setShowAskWitness(false); setWitnessEntry(null); }}
            onOpenInbox={() => { setShowAskWitness(false); setWitnessEntry(null); setShowWitnessInbox(true); }}
          />
        )}
        {showWitnessInbox && user && (
          <WitnessInbox
            user={user} phase={phase} profile={profile}
            onClose={() => setShowWitnessInbox(false)}
          />
        )}
        {showTwin && user && (
          <PhaseTwin
            user={user} phase={phase} profile={profile}
            onClose={() => setShowTwin(false)}
          />
        )}
        </Suspense>
      </div>
    </div>
  );
}

// Safe cycle compute — never throws; returns { phase: null, cycleDay: null } on error.
function safeCycle(profile) {
  try { const r = computeCycleDay(profile); return { phase: r.phase, cycleDay: r.cycleDay }; }
  catch { return { phase: null, cycleDay: null }; }
}

// Tonight's reflection prompt line (mirrors TonightReflection's copy) — used to seed
// the composer when the Tonight card's primary action is tapped (direct-on-card).
const TONIGHT_LINES = {
  menstrual:  "Before the day closes — what did your body ask for today, and did you listen?",
  follicular: "Before the day closes — name one small thing you let yourself begin today.",
  ovulatory:  "Before the day closes — where did you let yourself be seen today?",
  luteal:     "Before the day closes — name one thing today asked of you, and one thing you gave it.",
};
function TONIGHT_LINE(phase) {
  return TONIGHT_LINES[phase] || "Before the day closes — name one thing your body carried today. Name it, thank it, close the book.";
}

// ── SurfaceTile — a compact §6.10 clipboard mini-tile (icon + label + sub) that opens a full surface ─
function SurfaceTile({ Icon, label, sub, accent = T.gold, onClick }) {
  return (
    <button onClick={onClick} aria-label={label} style={{
      textAlign: "left", cursor: "pointer", minHeight: 98, display: "flex", flexDirection: "column",
      background: C.surface,
      border: `1px solid ${C.hair}`, borderLeft: `4px solid ${accent}`, borderRadius: 14, padding: "13px 12px",
      boxShadow: CLEAN_SHADOW,
    }}>
      <span style={{ width: 32, height: 32, borderRadius: 9, background: C.sunk, border: `1px solid ${C.hair}`, display: "grid", placeItems: "center", marginBottom: 8 }}>
        <Icon size={16} strokeWidth={1.7} color={accent} />
      </span>
      <span style={{ fontFamily: SERIF, fontSize: 16, fontWeight: 600, color: T.ink, lineHeight: 1.2 }}>{label}</span>
      <span style={{ fontFamily: UI, fontSize: 12, color: T.muted, marginTop: 2, lineHeight: 1.3 }}>{sub}</span>
    </button>
  );
}

function ThreadsPicker({ threads, onPick, onWrite, onNewThread }) {
  const [name, setName] = useState("");
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {threads.length === 0 && <p>A thread is a name that links a series of entries.</p>}
      {threads.map(thread => <button key={thread.name} onClick={() => onPick(thread.name)}
        style={{ textAlign: "left", padding: 12, background: C.sunk, borderRadius: 14, color: C.ink }}>
        {thread.name} · {thread.count} {thread.count === 1 ? "entry" : "entries"}
      </button>)}
      <button onClick={onWrite}>Write a page</button>
      <label htmlFor="journal-thread-name">Name a new thread</label>
      <input id="journal-thread-name" value={name} maxLength={80} onChange={event => setName(event.target.value)}
        style={{ width: "100%", padding: 12, border: `1px solid ${C.hair}` }} />
      <button disabled={!name.trim()} onClick={() => onNewThread(name.trim())}>Write in this thread</button>
    </div>
  );
}

function QuickLinePopup({ user, onClose, onSaved, restoreFocus }) {
  const [text, setText] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(null);
  const lock = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const save = async () => {
    if (!text.trim() || saved || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const entry = await createEntry(user.id, {
        text: text.trim(), tags: ["note"], prompt: "A quick line", card_type: "free", card_color: "lavender",
      }, pending);
      if (!active.current) return;
      onSaved(entry);
      setSaved(true);
    } catch {
      if (active.current) setError("We couldn’t confirm your line. Your words are still here. Try again.");
    } finally {
      lock.current = false;
      if (active.current) setBusy(false);
    }
  };
  return (
    <JournalDialog title="Leave a line" busy={busy} onClose={onClose} focusSelector="textarea" restoreFocus={restoreFocus}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
        <h2 style={{ fontFamily: SERIF, fontSize: 24, margin: 0 }}>Leave a line</h2>
        <button onClick={onClose} disabled={busy} aria-label="Close" style={{ color: C.ink }}><X size={18} /></button>
      </div>
      {saved ? (
        <div role="status" style={{ display: "grid", gap: 12, justifyItems: "center" }}>
          <SpeciesBloom name="camellia" size={42} />
          <span style={{ fontFamily: SERIF, fontSize: 19, color: C.ink }}>Kept in your journal.</span>
          <button onClick={onClose}>Done</button>
        </div>
      ) : (
        <>
          <label htmlFor="journal-quick-line" style={{ fontFamily: SERIF, fontSize: 19, color: C.ink }}>A line is enough.</label>
          <textarea id="journal-quick-line" value={text} onChange={event => setText(event.target.value)}
            disabled={busy} rows={4} maxLength={800} placeholder="Whatever it was today…"
            style={{ width: "100%", boxSizing: "border-box", background: C.sunk, border: `1px solid ${C.hair}`, padding: 12,
              marginTop: 8, resize: "vertical", fontFamily: SERIF, fontSize: 18, lineHeight: 1.5, color: C.ink }} />
          {error && <p role="alert">{error}</p>}
          <button onClick={save} disabled={busy || !text.trim()}
            style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%",
              marginTop: 14, background: C.crimson, color: C.surface, border: 0, borderRadius: 14, padding: 14,
              fontFamily: UI, fontSize: 15, fontWeight: 700, opacity: text.trim() ? 1 : 0.55 }}>
            <Check size={16} /> {busy ? "Saving…" : "Keep it"}
          </button>
        </>
      )}
    </JournalDialog>
  );
}

const JournalHero = memo(function JournalHero({ season }) {
  const ring = 214;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: 6 }}>
      <style>{floraKeyframes}</style>
      <div style={{ position: "relative", display: "flex", justifyContent: "center", width: "100%" }}>
        <div aria-hidden style={{ position: "absolute", top: "48%", left: "50%", width: ring + 56, height: ring + 56, transform: "translate(-50%,-50%)", borderRadius: "50%", background: `radial-gradient(circle, ${T.gold}33 0%, ${T.sage}1F 44%, transparent 70%)`, animation: "fwcGlow 7s ease-in-out infinite", pointerEvents: "none", zIndex: 0 }} />
        <div style={{ position: "absolute", top: "25%", left: "64%", transform: "translate(-50%,-50%)", zIndex: 3, pointerEvents: "none" }}><Butterfly size={38} color="#8E6E8E" color2={T.gold} pattern="bands" animate idx="jh-moth" /></div>
        <div style={{ position: "relative", zIndex: 1, width: ring, height: ring, display: "grid", placeItems: "center" }}>
          <svg width={ring} height={ring} viewBox={`0 0 ${ring} ${ring}`} aria-hidden style={{ position: "absolute", inset: 0 }}>
            <circle cx={ring / 2} cy={ring / 2} r={ring / 2 - 8} fill="none" stroke={T.gold} strokeWidth="1.5" opacity="0.5" strokeDasharray="2 9" strokeLinecap="round" />
            <circle cx={ring / 2} cy={ring / 2} r={ring / 2 - 20} fill="none" stroke={T.sage} strokeWidth="1" opacity="0.4" />
          </svg>
          <SwayBloom animate idx={3}><SpeciesBloom name="iris" size={150} /></SwayBloom>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 9, marginTop: -2, flexWrap: "wrap", justifyContent: "center" }}>
        <span style={{ lineHeight: 0 }}><SpeciesBloom name="forget-me-not" size={26} /></span>
        <Heart size={16} />
        <Script size={42} carve>your journal today</Script>
        <span style={{ lineHeight: 0 }}><SpeciesBloom name="camellia" size={26} /></span>
      </div>
      <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 16, color: T.muted, marginTop: 9, textAlign: "center", maxWidth: 332, lineHeight: 1.5 }}>
        {season ? `${season.name} · ${season.line}` : "Some days a single sentence is the whole harvest — set it down here, and watch it grow."}
      </div>
    </div>
  );
});
