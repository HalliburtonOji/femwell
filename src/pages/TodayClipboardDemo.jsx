import { storyScope } from "@/components/lifestyle/readStorySource";
import { readProgramRows } from "@/components/programs/programAccess";
// TodayClipboardDemo — the COMPACT Today (Halli-approved → now LIVE as /Today via pages.config lock+swap;
// also reachable at /TodayClipboardDemo as the demo/fallback). TodayDemo6 is kept as the one-line revert.
// The long vertical stack is moved into the §6.10 Clipboard Stack Slider; nothing stripped — every section
// + the Growth Phase-0 loop (intention · line of the day · tiny mission · a day for you · someone like you)
// is preserved. The loop board is a NESTED CardDeck you swipe through sideways. Masthead (date · hero
// bloom-in-ring · Jess paragraph) + the "Across your day" / "noticed" sliders are kept. Conforms to
// BRAND_IDENTITY.md. Forked from TodayDemo6 (diff = restructure only; all logic/writes identical).
//
// WIRED TO REAL DATA (all reads guarded + fail-open; the hang trap honoured — nothing awaited on a
// render path can wedge the page): cycle phase/day from UserProfile (computeCycleDay), today's
// meals + water (nutritionToday), journal state, recent symptoms, and the user's real companion
// bloom. The in-place log sheets WRITE for real (guarded, optimistic, fail-open) + tend the garden.
// Graceful empty/partial states everywhere (the test user's data may be sparse).
//
// Refinements: (1) real data; (2) Jess day-paragraph synthesised from real signals + refresh;
// (3) one-time first-open "bloom grows" ceremony; (4) the deck remembers the last-opened card;
// (5) the calendar peeks a day on tap + swipes month-to-month. Calm by default.

import { createContext, memo, useContext, useState, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import {
  T, SERIF, UI, Heart, Eyebrow, Script, Hand, InkFilter, useEditorialFonts,
  PHASE_COLORS, PHASE_LABEL,
} from "@/components/journal/Editorial";
import { base44 } from "@/api/base44Client";
import { format } from "date-fns";
import { useAuth } from "@/lib/AuthContext";
import { ownedRows, readSettingsProfile, settingsAccount } from "@/components/profile/profileData";
import { isReviewedEditorial } from "@/lib/editorialRelease";
import { eligibleCurrentRead } from "@/data/editorialNews";
import { firstPlayableEpisode } from "@/data/lifestyleMediaAvailability";
import { pickProfile, displayFirstName, readProfileRows } from "@/utils/userProfile";
import { storyPreview } from "@/utils/chapterProse";
import { fetchStoryChapters, chapterForDay, chapterForHer } from "@/components/lifestyle/dailyStory";
import { exactGutenbergId } from "@/components/lifestyle-elite/finishLifestyle";
import { useCycleDay } from "@/hooks/useCycleDay";
import { nutritionToday } from "@/utils/nutritionSummary";
import { inferMealTypeFromTime } from "@/utils/nutritionAiAnalysis";
import { habitDate } from "@/utils/habitStreaks";
import { habitCompletedOf, habitNameOf } from "@/components/planner/cycle/habitLogNormalise";
import { Bloom } from "@/components/nurture/Bloom";
import { RichBloomV2, SwayBloom, fingerprintColourway, floraKeyframes, CardCorner, VineMotifV2, SprigDivider, FleuronDivider, FlowerGlyph, Butterfly, cwOf, lighten } from "@/components/brand/flora";
import { qotdForDay } from "@/components/community/communityConfig";

import { FORM_LIST, getCompanion, tendedToday, loadCompanionState, readCompanionRow, saveGardenCompanion } from "@/components/nurture/companion";
import { useScrollLock } from "@/utils/useScrollLock";
import { withTimeout as bounded } from "@/utils/safeEntity";
import { changePlannerRow, scheduleTime, readDaySchedule } from "@/components/planner-elite/plannerDay";
import { getLoggerState, subscribeLoggerState, openLogger } from "@/components/loggerState";
import { useLocalDay } from "@/hooks/useLocalDay";
import { loggerReceipt, readWater, readManualDay, syncWater } from "@/components/manualLogger";
import { WaterNotice } from "@/components/WaterNotice";
// The per-section spine is the APPROVED "Option 2" single smart slider: ONE card per app
// section, the Journal slider's card size (CARD_W 365 · GAP 14, lifted verbatim), a segmented
// section rail (which doubles as the slider's jump-to), ‹ • • › nav, and an INLINE action on
// every card. Each card carries a REAL, glanceable synthesis of the user's own data (Health =
// a digestible read on recent symptoms × phase, Nutrition = today's intake snapshot, etc.) —
// not a generic prompt. The rest of Today (hero, day-paragraph, Your-Day, cycle, suggestions,
// closing) is unchanged.
import JumpToButton from "@/components/layout/JumpToButton";
// §6.10 Clipboard Stack Slider + the nested CardDeck (slide WITHIN a board) — the shared mechanics.
import { ClipboardSlider, Clipboard, CardDeck } from "@/components/brand/ClipboardSlider";
// THE OMEN ENGINE (§10.2–10.5, AGREED canon) — the flagship daily almanac moment.
import { OmenAlmanac } from "@/components/brand/OmenAlmanac";
import { buildOmenSignals } from "@/components/brand/floraOmen";
// Unified calendar: REUSE the Planner page's cycle calendar (MonthRibbon) + its hour-by-hour day view
// + day-actions (extracted to a shared module). One calendar across Today + Planner, not two designs.
import LazyTool from "@/components/common/LazyTool";
import {
  PenLine, Salad, Users, Stethoscope, Sparkles, BookOpen, Feather, Headphones, Star, CalendarDays,
  Activity, Sprout, TrendingUp, Leaf, Moon, Footprints, Droplet, Coffee, Check, Plus, ChevronRight,
  ChevronLeft, Sun, Sunrise, Sunset, X, Send, Minus,
  CalendarHeart, RefreshCw, Play, Pause,
} from "lucide-react";

const PEONY = FORM_LIST.find((f) => f.key === "peony") || { key: "peony", fern: false };
const CHECKS_KEY = "fw_demo6_checks_v2";
const SEEN_KEY = "fw_demo6_intro_seen_v1";
const TodayBloom = memo(RichBloomV2);

function TodayLoop({ userId, active, requested, onOpen }) {
  const [deck, setDeck] = useState(null);
  const [failed, setFailed] = useState(false);
  const panel = useRef(null);
  const restoreFocus = useRef(false);

  // Load at the first visit, then keep the deck mounted for drafts and swipe position.
  useEffect(() => {
    if (!requested || !active || deck || failed) return;
    let current = true;
    Promise.all([
      import("@/components/growth/GrowthLive"),
      import("@/components/demos/growthKit"),
    ]).then(([cards, { GrowthStyles }]) => {
      if (current) setDeck({ ...cards, GrowthStyles });
    }).catch(() => {
      if (current) setFailed(true);
    });
    return () => { current = false; };
  }, [active, requested, deck, failed]);

  useLayoutEffect(() => {
    if (!deck || !restoreFocus.current) return;
    restoreFocus.current = false;
    if (!active || document.activeElement !== document.body) return;
    const first = panel.current?.querySelector(".fw-deck-track > div");
    const target = first?.querySelector("button:not(:disabled)") || first?.querySelector('[tabindex="-1"]');
    (target || panel.current)?.focus();
  }, [active, deck]);

  if (deck) {
    const { GrowthStyles, IntentionLive, LineOfDayLive, TinyMissionLive, DayOffLive, ResonanceLive } = deck;
    return <div ref={panel} tabIndex={-1} aria-label="Today’s loop">
      <GrowthStyles />
      <CardDeck accent={T.gold}>
        <IntentionLive userId={userId} />
        <LineOfDayLive />
        <TinyMissionLive userId={userId} />
        <DayOffLive userId={userId} wide />
        <ResonanceLive wide />
      </CardDeck>
    </div>;
  }
  return <div ref={panel}>
    {failed && <p role="alert">Couldn’t open today’s loop.</p>}
    <button type="button" aria-disabled={requested && !failed} style={inlineBtn(T.gold)}
      onFocus={() => { restoreFocus.current = true; }}
      onBlur={() => { restoreFocus.current = false; }}
      onClick={() => {
        if (requested && !failed) return;
        if (failed) setFailed(false);
        else onOpen();
      }}>
      {failed ? "Try again" : requested ? "Opening today’s loop…" : "Open today’s loop"}
    </button>
  </div>;
}

async function loadTodayCalendar() {
  const [{ default: MonthRibbon }, { PlannerDayView, DayActionsSheet }] = await Promise.all([
    import("@/components/planner/cycle/MonthRibbon"),
    import("@/components/planner/schedule/PlannerDayView"),
  ]);
  return {
    default: props => <TodayCalendarSheet {...props} MonthRibbon={MonthRibbon}
      PlannerDayView={PlannerDayView} DayActionsSheet={DayActionsSheet} />,
  };
}
const SEASON = { menstrual: "Inner Winter", follicular: "Inner Spring", ovulatory: "Inner Summer", luteal: "Inner Autumn" };
const PHASE_SEGMENTS = [
  { key: "menstrual", from: 1, to: 5 }, { key: "follicular", from: 6, to: 13 },
  { key: "ovulatory", from: 14, to: 16 }, { key: "luteal", from: 17, to: 28 },
];

function todayKey() { return format(new Date(), "yyyy-MM-dd"); }
const TodaySession = createContext(null);

async function readTodayHabits(uid, day) {
  const rows = new Map();
  const size = 100;
  for (let skip = 0; skip < 500; skip += size) {
    const page = await base44.entities.HabitLogs.filter({ user_id: uid }, "-date", size, skip);
    if (!Array.isArray(page) || !loggerReceipt(page) || page.length > size) throw new Error("Checklist unavailable");
    for (const row of page) {
      if (!row?.id || row.user_id !== uid || !loggerReceipt(row) || rows.has(row.id)) {
        throw new Error("Unverified checklist");
      }
      rows.set(row.id, row);
    }
    if (page.length < size || page.every(row => row.date && habitDate(row) && habitDate(row) < day)) {
      return [...rows.values()].filter(row => habitDate(row) === day);
    }
  }
  throw new Error("Incomplete checklist");
}
function reduceMotion() { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } }

// ── cycle phase ring (encircles the bloom) — the centrepiece ───────────────────────────────────
function pt(cx, cy, r, deg) { const a = (deg - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; }
function arcPath(cx, cy, r, s, e) { const [x1, y1] = pt(cx, cy, r, s), [x2, y2] = pt(cx, cy, r, e); return `M ${x1} ${y1} A ${r} ${r} 0 ${e - s > 180 ? 1 : 0} 1 ${x2} ${y2}`; }
function PhaseRing({ phase, day, cycleLen, showMarker = true, size = 296, children }) {
  const c = size / 2, r = size / 2 - 20;
  const segs = PHASE_SEGMENTS.map((s) => ({ ...s, start: ((s.from - 1) / 28) * 360, end: (s.to / 28) * 360, color: PHASE_COLORS[s.key], active: s.key === phase }));
  const markerDeg = ((day - 0.5) / (cycleLen || 28)) * 360;
  const [mx, my] = pt(c, c, r, markerDeg);
  const pc = PHASE_COLORS[phase] || T.sage;
  return (
    <div style={{ position: "relative", width: size, height: size }}>
      <style>{`@keyframes fwMarker{0%,100%{opacity:.18;transform:scale(1)}50%{opacity:.3;transform:scale(1.12)}}@media (prefers-reduced-motion:reduce){.fw-marker-halo{animation:none!important}}`}</style>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ position: "absolute", inset: 0 }} aria-hidden>
        <defs>
          <radialGradient id="fwRing-wash" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={pc} stopOpacity="0.15" />
            <stop offset="60%" stopColor={pc} stopOpacity="0.05" />
            <stop offset="100%" stopColor={pc} stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx={c} cy={c} r={r - 4} fill="url(#fwRing-wash)" />
        <circle cx={c} cy={c} r={r} fill="none" stroke={T.paperDeep} strokeWidth="2" opacity="0.4" />
        {segs.map((s) => (
          <path key={s.key} d={arcPath(c, c, r, s.start + 2, s.end - 2)} fill="none" stroke={s.color}
            strokeWidth={s.active ? 8 : 4.5} strokeLinecap="round" opacity={s.active ? 1 : 0.4} />
        ))}
        {showMarker && <>
          <circle className="fw-marker-halo" cx={mx} cy={my} r="12" fill={pc} style={{ transformOrigin: `${mx}px ${my}px`, animation: "fwMarker 5.5s ease-in-out infinite" }} />
          <circle cx={mx} cy={my} r="7" fill={pc} stroke="#FFFDF7" strokeWidth="2.5" />
          <circle cx={mx} cy={my} r="2.4" fill="#FFFDF7" opacity="0.92" />
        </>}
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>{children}</div>
    </div>
  );
}

const ICON_DISC = (Icon, accent, clean = false) => (
  <span style={{ width: 32, height: 32, borderRadius: 9, background: clean ? C.sunk : T.wax, border: `1px solid ${clean ? C.hair : T.paperDeep}`, display: "grid", placeItems: "center", flexShrink: 0 }}>
    <Icon size={16} strokeWidth={1.7} color={accent} />
  </span>
);
function ActionBtn({ Icon, children, href, onClick, accent }) {
  const style = { display: "inline-flex", alignItems: "center", gap: 7, background: accent, color: "#fff", borderRadius: 12, padding: "11px 15px", minHeight: 44, fontFamily: UI, fontSize: 14, fontWeight: 700, textDecoration: "none", border: "none", cursor: "pointer", marginRight: 8, marginBottom: 8 };
  if (onClick) return <button type="button" onClick={onClick} style={style}><Icon size={15} /> {children}</button>;
  return <a href={href} style={style}><Icon size={15} /> {children}</a>;
}

// ── Jess day-paragraph — RULE-BASED synthesis from real signals (LLM optional, left off to avoid
//    a hang). Varies the closing nudge by `seed` so "refresh" feels alive. ────────────────────────
function buildDayParagraph({ name, tod, phase, day, season, nut, journalCount, lastJournalDays, first }, seed = 0) {
  const who = name ? `, ${name}` : "";
  if (first) return `Welcome${who}. This is your day — it begins quietly. Tell me where you are in your cycle and I'll shape it around you. Your garden starts as a seed and grows as you do; nothing here is owed.`;
  const ph = PHASE_LABEL[phase] ? PHASE_LABEL[phase].toLowerCase() : "your";
  const open = tod === "morning" ? `Here's your day${who}.` : tod === "evening" ? `How today went${who}.` : `Where you are today${who}:`;
  const cyc = day ? ` You're in your ${ph} phase — ${season} — day ${day}.` : ` We'll find your rhythm together.`;
  let food;
  if (!nut) {
    food = " Your nutrition log is unavailable. Try again to refresh it.";
  } else if (nut.hasData) {
    const macro = nut.keyMacro && nut.keyMacro.value ? `, ${nut.keyMacro.label.toLowerCase()} ${nut.keyMacro.value}${nut.keyMacro.unit}` : "";
    food = ` You've logged ${nut.mealCount} ${nut.mealCount === 1 ? "meal" : "meals"} (~${nut.kcal} kcal${macro}).`;
  } else {
    food = nut.hydrationMl ? ` You've logged ${nut.hydrationMl} ml of fluids so far.` : ` Nothing logged yet — a warm breakfast would be a kind start.`;
  }
  let jrn;
  if (journalCount == null) jrn = " Your journal is unavailable. Try again to refresh it.";
  else if (lastJournalDays === 0) jrn = ` You left a line today — thank you for telling me.`;
  else if (journalCount > 0 && lastJournalDays == null) jrn = " Your latest journal date is unavailable.";
  else if (journalCount > 0) jrn = ` It's been ${lastJournalDays === 1 ? "a day" : `${lastJournalDays} days`} since you wrote; a sentence is plenty if you fancy it.`;
  else jrn = ` Your journal's a fresh page whenever you want it.`;
  const NUDGES = {
    menstrual: ["Rest is productive this week — let the small things be enough.", "Warmth, iron and quiet suit today.", "Be soft with yourself; the tide is low and that's allowed."],
    follicular: ["Energy's returning — a good day to begin something small.", "Curiosity's rising; follow a thread that lights you up.", "A fuller walk or a fresh idea would land well today."],
    ovulatory: ["You're at your most outward — reach for connection if you fancy it.", "A bright, social day; say the thing, send the message.", "Energy's high — a fuller movement suits today."],
    luteal: ["Boundaries feel natural now — it's a fine day to do a little less.", "Tend the nest; an early wind-down would be kind.", "Slower is wiser this week — protect your evening."],
  };
  const list = NUDGES[phase] || NUDGES.follicular;
  const nudge = " " + list[seed % list.length];
  return `${open}${cyc}${food}${jrn}${nudge}`;
}

// ── the per-section slider geometry — lifted verbatim from JournalHub (do not re-derive) ───────────
const CARD_W = 365;  // ~85vw — the next card still peeks at the right edge
const GAP = 14;
const COL = 430;
const clip = (s, n) => (s && s.length > n ? s.slice(0, n).trim() + "…" : s || "");
function dayNumber() { try { return Math.floor(new Date(todayKey() + "T00:00:00").getTime() / 86400000); } catch { return 0; } }

const PHASE_PROMPT = {
  menstrual: "What would feel like rest today?",
  follicular: "What's one small thing you'd like to begin?",
  ovulatory: "Who do you want to reach out to today?",
  luteal: "What boundary would protect your evening?",
};
const PHASE_READ = {
  menstrual: "Your body's doing real work this week — warmth, iron and a slow pace are on your side.",
  follicular: "Energy usually climbs now — a good week to begin something or move a little more.",
  ovulatory: "You're near your most outward — mood and drive often peak around here.",
  luteal: "The wind-down phase — mood and energy can dip; earlier nights and magnesium help.",
};
const SYM_EASE = {
  cramps: "warmth and gentle movement ease it", "low mood": "daylight, omega-3 and a kind pace help",
  tired: "iron-rich food and an earlier night help", headache: "water and magnesium often help",
  tender: "it usually softens as your phase turns", bloated: "less salt, more water settles it",
  calm: "hold onto it — note what helped today",
};

// ── a little moon, drawn to the date's real illumination (the Lifestyle "your moon" suggestion) ─────
function moonInfo(dayNum) {
  const frac = (((dayNum - 10962) % 29.53059) + 29.53059) % 29.53059 / 29.53059; // 0=new … 0.5=full
  const names = [
    [0.03, "New moon", "a quiet day to set a small intention"], [0.22, "Waxing crescent", "a day for beginning something gently"],
    [0.28, "First quarter", "a day to push a little, then rest"], [0.47, "Waxing gibbous", "a day to finish things, softly"],
    [0.53, "Full moon", "a day to feel it all — and let some go"], [0.72, "Waning gibbous", "a day to share what you've gathered"],
    [0.78, "Last quarter", "a day to release, not to start"], [0.97, "Waning crescent", "a day to rest and tend the roots"],
    [1.01, "New moon", "a quiet day to set a small intention"],
  ];
  const m = names.find(([t]) => frac <= t) || names[names.length - 1];
  return { frac, name: m[1], line: m[2] };
}
function MoonGlyph({ frac = 0.5, size = 92 }) {
  const r = size / 2; const lit = "#F0E6C8", shadow = "#2A2A38";
  const offset = (frac < 0.5 ? 1 : -1) * (1 - Math.abs(frac - 0.5) / 0.5) * r * 1.05;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
      <defs>
        <radialGradient id="t6moonlit" cx="38%" cy="34%" r="72%"><stop offset="0%" stopColor="#FFF8E6" /><stop offset="100%" stopColor={lit} /></radialGradient>
        <clipPath id="t6moonclip"><circle cx={r} cy={r} r={r - 2} /></clipPath>
      </defs>
      <circle cx={r} cy={r} r={r - 2} fill="url(#t6moonlit)" />
      <g clipPath="url(#t6moonclip)"><circle cx={r + offset} cy={r} r={r - 2} fill={shadow} opacity={0.92} /></g>
      <circle cx={r} cy={r} r={r - 2} fill="none" stroke="#A8893F" strokeOpacity="0.45" strokeWidth="1.4" />
      <circle cx={r * 0.72} cy={r * 0.78} r={r * 0.1} fill="#E2D4A8" opacity="0.5" />
      <circle cx={r * 0.95} cy={r * 0.5} r={r * 0.06} fill="#E2D4A8" opacity="0.45" />
    </svg>
  );
}

// ── REAL per-section synthesis — a digestible read on the user's OWN data (the "do more" note) ──────
// Health: a 1–2 line read of recent symptoms × phase + "something to know today".
function buildHealthInsight({ phase, cycleDay, season, symptoms, hasCycle }) {
  const tk = todayKey();
  const recent = (symptoms || []).filter((s) => {
    const d = s.date || (s.created_date ? String(s.created_date).slice(0, 10) : null);
    if (!d) return false; const days = Math.round((new Date(tk) - new Date(d)) / 86400000); return days >= 0 && days <= 6;
  });
  const tally = {};
  recent.forEach((s) => { const n = String(s.symptom_name || s.symptom_type || "").toLowerCase(); if (n) tally[n] = (tally[n] || 0) + 1; });
  const top = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
  const phaseLine = hasCycle ? (PHASE_READ[phase] || "Your patterns build a picture over time.") : "Add your last period and I'll read your day against your phases.";
  if (top) {
    const [nm, count] = top;
    const ease = SYM_EASE[nm] || "your Health letter has gentle, phase-aware steps for it";
    return {
      hook: count > 1 ? `You've noted ${nm} ${count}× this week` : `You noted ${nm} this week`,
      line: hasCycle ? `Common in your ${PHASE_LABEL[phase] ? PHASE_LABEL[phase].toLowerCase() : "current"} phase — ${ease}.` : `${ease.charAt(0).toUpperCase() + ease.slice(1)}.`,
      inset: { eyebrow: "Something to know today", quote: phaseLine },
    };
  }
  return {
    hook: hasCycle ? `${PHASE_LABEL[phase]} · day ${cycleDay} · ${season}` : "Your body, when you're ready",
    line: phaseLine,
    inset: hasCycle ? { eyebrow: "Something to know today", quote: "Note anything you feel — it keeps your patterns honest, and your read sharper." } : null,
  };
}
function buildNutritionInsight(nut, phase) {
  if (!nut) return { hook: "Nutrition unavailable", line: "Try again to check today’s meals and water.", inset: null };
  if (!nut.hasData) return { hook: nut.hydrationMl ? `${nut.hydrationMl} ml of fluids today` : "Nothing logged yet today", line: "A warm, iron-friendly breakfast is a kind start — porridge with seeds and berries lands well.", inset: null };
  const glasses = nut.hydrationMl / 250;
  const target = nut.hydrationTargetMl / 250;
  const m = nut.keyMacro;
  const head = `${nut.mealCount} ${nut.mealCount === 1 ? "meal" : "meals"} · ~${nut.kcal} kcal${m && m.value ? ` · ${m.label.toLowerCase()} ${m.value}${m.unit}` : ""}`;
  let nudge;
  if (glasses < Math.min(4, target)) nudge = `You’ve logged ${glasses} of ${target} glasses — a glass now would round out today.`;
  else if (phase === "menstrual") nudge = "Worth topping up iron this week — lentils, spinach or a little red meat.";
  else if (phase === "luteal") nudge = "Magnesium (seeds, dark chocolate) can ease the luteal wind-down.";
  else if (m && m.label === "Protein" && m.value < 40) nudge = "A protein-rich snack would keep your energy steady into the afternoon.";
  else nudge = "A handful of greens or seeds would round today out nicely.";
  return { hook: head, line: nudge, inset: null };
}
function buildJournalInsight(journal, phase) {
  const prompt = PHASE_PROMPT[phase] || "What would feel like enough today?";
  if (!journal) return { hook: "Journal unavailable", line: "Try again to see your latest entry.", inset: null };
  if (journal.count === 0) return { hook: "A fresh page", line: `Your journal's quiet — a first line is plenty. Try: “${prompt}”`, inset: null };
  const jd = journal.lastDays;
  const recency = jd === null ? "The date of your latest entry is unavailable." : jd === 0 ? "You wrote today — thank you." : jd === 1 ? "Last line yesterday." : `It's been ${jd} days since you wrote.`;
  return { hook: `${journal.count} ${journal.count === 1 ? "entry" : "entries"} so far`, line: `${recency} A prompt for today: “${prompt}”`, inset: journal.lastText ? { eyebrow: "Your last line", quote: clip(journal.lastText, 80) } : null };
}
function buildScheduleInsight(planItems, planFocus) {
  if (!planItems) return { hook: "Schedule unavailable", line: "Try again to check today’s blocks.", inset: null, next: null };
  const next = planItems.find(it => it.is_completed !== true && it.completed !== true);
  if (!next && planItems.length) return { hook: "Today’s plan is complete", line: "Your completed items are in Planner.", inset: null, next: null };
  if (!next && !planFocus) return { hook: "Your day, open and unplanned", line: "Nothing scheduled yet — add today's first thing, or let it stay soft.", inset: null, next: null };
  if (next) {
    const time = scheduleTime(next);
    return { hook: `Next: ${clip(next.title, 40)}`, line: (time ? `${time} · ` : "") + (planFocus ? `Today's focus: ${clip(planFocus, 46)}` : "Keep it kind — you don't need all of it."), inset: null, next };
  }
  return { hook: clip(planFocus, 46), line: "Today's focus — keep it kind.", inset: null, next: null };
}
function buildPulseInsight(weekly, insights) {
  const line = weekly?.structured_summary?.your_pattern || weekly?.insight_text || insights?.[0]?.insight_text || insights?.[0]?.content || null;
  if (!line) return { hook: "Patterns build with time", line: "Log a few days and your weekly shape surfaces here — never scores, just patterns.", inset: null };
  return { hook: "Your week, gently read", line: clip(line, 96), inset: weekly?.top_symptoms?.length ? { eyebrow: "This week's signals", quote: weekly.top_symptoms.slice(0, 3).join(" · ") } : null };
}
function buildProgramsInsight(prog) {
  if (!prog) return { hook: "A kind rhythm", line: "No programme yet — start a short, gentle one that fits your phase, or do tonight's 10-minute body-scan.", inset: null };
  const title = prog.prog?.title || "Your programme"; const day = prog.up?.current_day || 1; const len = prog.prog?.duration_days;
  return { hook: clip(title, 38), line: (len ? `Day ${day} of ${len} · ` : `Day ${day} · `) + clip(prog.prog?.daily_activities_summary || prog.prog?.summary || "Tonight: a 10-minute body-scan to settle.", 64), inset: null };
}

function journalSnapshot(entries, day) {
  if (!entries) return null;
  const last = entries[0];
  const date = last?.session_date || String(last?.created_date || "").slice(0, 10);
  const age = date ? Math.round((new Date(day) - new Date(date)) / 86400000) : null;
  return { count: entries.length, lastDays: Number.isFinite(age) && age >= 0 ? age : null, lastText: last?.text || "" };
}

async function readTodayNutrition(ownerId, day, read, owned) {
  const [meals, hydration, targets] = await Promise.all([
    read("meals", () => readManualDay(ownerId, day, "MealLog")),
    read("water", () => readWater(ownerId, day)),
    read("nutrition preferences", async () => {
      const rows = await owned("NutritionProfile", {}, "-updated_at", 2);
      if (rows.length > 1) throw new Error("Multiple nutrition profiles");
      return rows;
    }),
  ]);
  return { meals, hydration, targets };
}

async function todayNutritionSnapshot(ownerId, day, profile, data) {
  const { meals, hydration, targets } = data;
  if (!meals || !hydration) return null;
  const hydrationTargetMl = [targets?.[0]?.hydration_target_ml, profile?.hydration_target_ml]
    .find(value => Number.isFinite(value) && value > 0) || 2000;
  const summary = await nutritionToday(ownerId, profile, day, { rows: { meals, hydration: [] }, hydrationTargetMl });
  return { ...summary, hydrationMl: hydration.total };
}

function todayReader(ownerId) {
  const query = { user_id: ownerId };
  const failures = [];
  const read = async (name, task) => {
    try {
      return await bounded(Promise.resolve().then(task), 6000, name);
    } catch {
      failures.push(name);
      return null;
    }
  };
  const confirmedRows = (rows, entity, fields = {}) => {
    const result = ownedRows(rows, ownerId);
    const unconfirmed = row => !loggerReceipt(row);
    if (unconfirmed(rows) || result.length !== rows.length || new Set(result.map(row => row.id)).size !== result.length ||
      result.some(row => typeof row.id !== "string" || !row.id.trim() || unconfirmed(row) ||
      Object.entries(fields).some(([key, value]) => row[key] !== value))) {
      throw new Error("Unverified " + entity);
    }
    return result;
  };
  const owned = async (entity, fields, sort, limit, skip) => {
    const rows = await base44.entities[entity].filter({ ...query, ...fields }, sort, limit, skip);
    return confirmedRows(rows, entity, fields);
  };
  const visible = rows => (Array.isArray(rows) ? rows : []).filter(row => {
    const scope = storyScope(row, ownerId);
    return scope === "public" || scope === "owned";
  });
  const activeProgram = async () => {
    const rows = await owned("UserPrograms", {}, "-last_activity_date", 8);
    const up = rows.find(row => row.status === "active") || rows.find(row => row.status !== "completed") || rows[0];
    if (!up) return null;
    const query = up.program_key ? { program_key: up.program_key } : up.program_id ? { id: up.program_id } : null;
    if (!query) return { up, prog: null };
    const matches = visible(await readProgramRows("Programs", query));
    const prog = matches.length === 1 ? matches[0] : null;
    if (!prog?.program_key?.trim() || (up.program_id && prog.id !== up.program_id)) return { up, prog: null };
    return { up, prog };
  };
  return { read, owned, confirmedRows, failures, visible, activeProgram };
}

export default function TodayClipboardDemo({ routeActive = true, startupProfiles }) {
  const { user } = useAuth();
  const firstProfileRequest = useRef(startupProfiles);
  const [day, setDay] = useState(todayKey);
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const redirect = routeActive && location.pathname.toLowerCase() === "/today" && params.get("tab") === "track";
  if (!user?.id) return <p role="status">Sign in to open Today.</p>;
  params.delete("tab");
  return <>
    <TodayBoard key={JSON.stringify([user.id, day])} day={day} openToday={() => setDay(todayKey())}
      ownerId={user.id} routeActive={routeActive && !redirect} firstProfileRequest={firstProfileRequest} />
    {redirect && <Navigate to={{ pathname: "/Track", search: params.toString() }} replace
      state={{ trackDirect: location.key === "default" }} />}
  </>;
}

function TodayBoard({ ownerId, routeActive, day, openToday, firstProfileRequest }) {
  useEditorialFonts();
  const [tod] = useState(() => { try { const h = new Date().getHours(); return h < 11 ? "morning" : h < 17 ? "afternoon" : "evening"; } catch { return "afternoon"; } });
  const [first] = useState(false);                    // the empty/first-day state (set by the first-open ceremony)
  const [habits, setHabits] = useState(null);
  const [custom, setCustom] = useState([]);
  const [draft, setDraft] = useState("");
  const [justFed, setJustFed] = useState(false);
  const [sheet, setSheet] = useState(null);
  const sheetOpener = useRef(null);
  const pending = useRef(new Map());
  const expired = useLocalDay() !== day;
  const [calOpen, setCalOpen] = useState(false);
  const [loggedCount, setLoggedCount] = useState(0);
  const [paraSeed, setParaSeed] = useState(0);        // (2) refresh the day-paragraph
  const [rollSeed, setRollSeed] = useState(0);        // re-roll the per-section suggestion rotation
  const [jumpOpen, setJumpOpen] = useState(false);    // central jump-to switcher
  const [pinned, setPinned] = useState(false);        // sticky Jump-to bar (appears on scroll-down)
  const pinSentinel = useRef(null);                   // IntersectionObserver sentinel for the sticky bar
  const [sActive, setSActive] = useState(0);          // per-section slider index
  const sTrackRef = useRef(null);
  const [showArtwork, setShowArtwork] = useState(typeof IntersectionObserver === "undefined");
  const [sectionsRequested, setSectionsRequested] = useState(typeof IntersectionObserver === "undefined");
  const [loopRequested, setLoopRequested] = useState(typeof IntersectionObserver === "undefined");
  const loopPanel = useRef(null);
  const pendingJump = useRef(null);                   // jump target, run AFTER the sheet closes (below)
  const programScroll = useRef(false);                // suppress onScroll's chip-sync during a programmatic jump

  // ── real data ────────────────────────────────────────────────────────────────────────────────
  const [uid, setUid] = useState(null);
  // the auth record was fetched in the loader and thrown away, so the greeting had no name
  // source at all once the profile's own name fields came back empty. Keep it.
  const [me, setMe] = useState(null);
  const [profile, setProfile] = useState(null);
  const [nut, setNut] = useState(null);
  const hydrationIds = useRef(new Set());
  const foodRequest = useRef(0);
  const foodReady = useRef(false);
  const mealRows = useRef([]);
  const [journal, setJournal] = useState(null);       // { count, lastDays, lastText }
  const [symptoms, setSymptoms] = useState([]);        // recent rows
  const [companion, setCompanion] = useState(null);
  const [content, setContent] = useState({});   // real content surfaces (story / foryou / book) — guarded, fail-open
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [needsVerification, setNeedsVerification] = useState(false);
  const refreshProfile = useRef(false);
  const wasAway = useRef(false);
  const verifiedActive = routeActive && !needsVerification;
  const sessionActive = useRef(false);
  useLayoutEffect(() => {
    sessionActive.current = verifiedActive;
    return () => { sessionActive.current = false; };
  }, [verifiedActive]);
  const active = () => sessionActive.current && todayKey() === day;
  const openSheet = (name, opener) => {
    sheetOpener.current = opener;
    setSheet(name);
  };
  useEffect(() => {
    if (routeActive && expired && !sheet && !draft && !pending.current.size) openToday();
  }, [expired, draft, sheet, openToday, routeActive]);
  // (3) first-open ceremony — fires once, persisted
  const [ceremony, setCeremony] = useState(false);
  const [growStage, setGrowStage] = useState(0);

  useLayoutEffect(() => {
    if (!routeActive) {
      wasAway.current = true;
      setNeedsVerification(true);
      setJumpOpen(false);
      setCalOpen(false);
      setSheet(null);
    }
  }, [routeActive]);

  useEffect(() => {
    const invalidate = event => {
      if (event.detail?.ownerId && event.detail.ownerId !== ownerId) return;
      refreshProfile.current = true;
      setNeedsVerification(true);
    };
    window.addEventListener("femwell:profile-updated", invalidate);
    return () => window.removeEventListener("femwell:profile-updated", invalidate);
  }, [ownerId]);

  // Keep every card and its controls mounted. Only draw the decorative SVGs
  // when the slider is nearby, and just for the active card and its neighbours.
  useEffect(() => {
    const track = sTrackRef.current;
    if (!uid || !track || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      setShowArtwork(entry.isIntersecting);
      if (entry.isIntersecting) setSectionsRequested(true);
    }, {
      rootMargin: "360px",
    });
    observer.observe(track);
    return () => observer.disconnect();
  }, [uid]);

  useEffect(() => {
    if (!uid || !verifiedActive || loopRequested || !loopPanel.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setLoopRequested(true);
    }, { rootMargin: "240px" });
    observer.observe(loopPanel.current);
    return () => observer.disconnect();
  }, [uid, verifiedActive, loopRequested]);

  useEffect(() => {
    if (!routeActive || !uid || !needsVerification) return;
    let alive = true;
    settingsAccount(ownerId).then(async () => {
      if (!alive) return;
      if (wasAway.current && todayKey() === day) {
        const { read, owned, failures } = todayReader(ownerId);
        const [items, entries, plans, checklist] = await Promise.all([
          read("schedule", () => readDaySchedule(ownerId, day, () => alive)),
          read("journal", () => owned("JournalEntries", {}, "-created_date", 80)),
          read("plan", () => owned("DailyPlan", { day_key: day }, null, 1)),
          read("checklist", () => readTodayHabits(ownerId, day)),
        ]);
        await settingsAccount(ownerId);
        if (!alive) return;
        setContent(previous => ({ ...previous, plan: plans?.[0], planItems: items }));
        setJournal(journalSnapshot(entries, day));
        setHabits(checklist);
        if (failures.length) setLoadError("Some details couldn’t load.");
        wasAway.current = false;
      }
      if (refreshProfile.current) {
        const current = await readSettingsProfile(ownerId);
        if (!alive) return;
        setProfile(current);
        refreshProfile.current = false;
      }
      setNeedsVerification(false);
    }).catch(() => {
      if (!alive) return;
      setDraft("");
      setLoadError("We couldn’t verify your account.");
      setUid(null);
    });
    return () => { alive = false; };
  }, [ownerId, routeActive, uid, needsVerification, day]);

  const location = useLocation();
  const navigate = useNavigate();
  const trackReturn = useRef(null);
  const calendarReturn = useRef(null);
  const logRequest = useRef(null);

  function rememberCycle(event, month, opener) {
    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    trackReturn.current = { key: location.key, month, owner: uid, opener };
  }

  useLayoutEffect(() => {
    if (!verifiedActive || !uid || !trackReturn.current) return;
    const source = trackReturn.current;
    trackReturn.current = null;
    if (source.key !== location.key || source.owner !== uid) return;
    calendarReturn.current = source;
    setCalOpen(true);
  }, [verifiedActive, uid, location.key]);

  useEffect(() => {
    if (!verifiedActive || !uid || location.pathname.toLowerCase() !== "/today" || logRequest.current === location.key) return;
    const query = new URLSearchParams(location.search);
    if (query.get("open_log") !== "1") return;
    logRequest.current = location.key;
    query.delete("open_log");
    navigate({ pathname: location.pathname, search: query.toString(), hash: location.hash }, { replace: true, state: location.state });
    openLogger();
  }, [verifiedActive, uid, location, navigate]);

  useEffect(() => {
    let alive = true;
    const { read, owned, confirmedRows, failures } = todayReader(ownerId);
    const readSchedule = () => readDaySchedule(ownerId, day, () => alive && !failures.includes("schedule"));

    async function load() {
      try {
        await settingsAccount(ownerId);
        if (!alive) return;
        // Launch together, but a slow catalogue or programme should not hold up her day.
        const essentials = Promise.all([
          read("profile", async () => {
            const startup = firstProfileRequest.current;
            firstProfileRequest.current = undefined;
            const rows = await (startup?.() || readProfileRows(ownerId));
            return confirmedRows(rows, "profile");
          }),
          read("companion", () => readCompanionRow(ownerId)),
          readTodayNutrition(ownerId, day, read, owned),
          read("journal", () => owned("JournalEntries", {}, "-created_date", 80)),
          read("symptoms", () => owned("SymptomLogs", {}, "-date", 40)),
          read("plan", () => owned("DailyPlan", { day_key: day }, null, 1)),
          read("schedule", readSchedule),
          read("checklist", () => readTodayHabits(ownerId, day)),
        ]);
        const [profiles, companionRow, nutrition, entries, recent, plans, items, checklist] = await essentials;
        if (!alive) return;
        const verified = await settingsAccount(ownerId);
        if (!alive) return;

        const prof = pickProfile(profiles);
        setProfile(prof);
        setMe(verified);
        setUid(ownerId);
        if (companionRow) loadCompanionState(ownerId, companionRow);
        try { setCompanion(getCompanion(ownerId)); } catch { setCompanion(null); }
        try { setCeremony(!localStorage.getItem(SEEN_KEY + ":" + ownerId)); } catch { /* local storage unavailable */ }

        const snapshot = await todayNutritionSnapshot(ownerId, day, prof, nutrition);
        if (!alive) return;
        setNut(snapshot);
        mealRows.current = nutrition.meals || [];
        hydrationIds.current = new Set(nutrition.hydration?.water.map(row => row.id));
        setHabits(checklist);
        setJournal(journalSnapshot(entries, day));
        setSymptoms(recent || []);
        setContent({
          plan: plans?.[0],
          planItems: items,
        });
        setLoadError(failures.length ? "Some details couldn’t load." : "");

      } catch {
        if (alive) {
          setUid(null);
          setLoadError("We couldn’t verify your account.");
        }
      }
    }
    load();
    return () => { alive = false; };
  }, [ownerId, day, attempt]);

  useEffect(() => {
    if (!uid || !verifiedActive) return;
    let alive = true;
    const refresh = async () => {
      const request = ++foodRequest.current;
      const { read, owned, failures } = todayReader(uid);
      try {
        const data = await readTodayNutrition(uid, day, read, owned);
        const snapshot = await todayNutritionSnapshot(uid, day, profile, data);
        await settingsAccount(uid);
        if (!alive || request !== foodRequest.current || day !== todayKey()) return;
        mealRows.current = data.meals || [];
        hydrationIds.current = new Set(data.hydration?.water.map(row => row.id));
        setNut(snapshot);
        if (failures.length) setLoadError("Some details couldn’t load.");
      } catch {
        if (!alive || request !== foodRequest.current) return;
        setUid(null);
        setLoadError("We couldn’t verify your account.");
      }
    };
    const logged = event => {
      if (event.detail?.ownerId === uid && event.detail.day === day) refresh();
    };
    if (foodReady.current) refresh();
    foodReady.current = true;
    window.addEventListener("femwell:meal-logged", logged);
    return () => {
      alive = false;
      window.removeEventListener("femwell:meal-logged", logged);
    };
  }, [uid, verifiedActive, day, profile]);

  useEffect(() => {
    if (!verifiedActive || !uid || !sectionsRequested || content.sectionsReady) return;
    let alive = true;
    const { read, owned, failures, visible, activeProgram } = todayReader(uid);
    async function loadSections() {
      try {
        await settingsAccount(uid);
        if (!alive) return;
        const extras = Promise.all([
          read("weekly insights", () => owned("WeeklyInsights", {}, "-week_start", 1)),
          read("insight cards", () => owned("InsightCards", {}, "-insight_date", 6)),
          read("sky", () => owned("HoroscopeReading", { reading_date: day }, "-created_date", 1)),
          read("programme", activeProgram),
          read("reading", () => owned("UserBook", { status: "reading" }, "-updated_at", 1)),
          read("story", fetchStoryChapters),
          read("book club", () => base44.entities.BookClubPick.filter({ active: true }, "-created_date", 1)),
          read("lifestyle", () => base44.entities.LifestyleItems.filter({ status: "PUBLISHED" }, "-published_at", 12)),
          read("editorial", () => base44.entities.LifestyleItems.filter({ provider: "FEMWELL_EDITORIAL", status: "PUBLISHED" }, "-published_at", 8)),
          read("listen", () => base44.entities.LifestyleItems.filter({ media_type: "PODCAST", status: "PUBLISHED" }, "-published_at", 6)),
        ]);
        const [weeks, insights, readings, program, books, chapters, picks, catalogue, editorial, episodes] = await extras;
        if (!alive) return;
        await settingsAccount(ownerId);
        if (!alive) return;
        const seen = new Set();
        const reads = [...visible(editorial), ...visible(catalogue)]
          .filter(row => eligibleCurrentRead(row) && !seen.has(row.id) && seen.add(row.id));
        const followed = new Set((Array.isArray(profile?.followed_categories) ? profile.followed_categories : [])
          .map(value => String(value).toLowerCase()));
        const reviewed = reads.filter(isReviewedEditorial);
        const preferred = reviewed.find(row => followed.has(String(row.category || "").toLowerCase())) || reviewed[0];
        setContent(current => ({
          ...current, sectionsReady: true,
          storyChapters: visible(chapters),
          foryou: preferred ? [preferred, ...reads.filter(row => row.id !== preferred.id)] : reads,
          book: visible(picks).find(row => row.active === true),
          continueRead: books?.[0],
          weekly: weeks?.[0],
          insights: (insights || []).filter(row => row.insight_text || row.content || row.title),
          horoscope: readings?.[0],
          listen: firstPlayableEpisode(visible(episodes).filter(row => row.status === "PUBLISHED" && row.media_type === "PODCAST")),
          program,
        }));
        if (failures.length) setLoadError("Some details couldn’t load.");
      } catch {
        if (alive) {
          setUid(null);
          setLoadError("We couldn’t verify your account.");
        }
      }
    }
    loadSections();
    return () => { alive = false; };
  }, [uid, verifiedActive, sectionsRequested, content.sectionsReady, ownerId, profile, day, attempt]);

  // sticky Jump-to: pin a slim bar once the masthead has scrolled past. An IntersectionObserver on a
  // sentinel (placed ~200px down) is robust to window-vs-container scrolling and needs no scrollY math
  // — the bar pins whenever the sentinel leaves the top of the viewport.
  useEffect(() => {
    const el = pinSentinel.current; if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([entry]) => { setPinned(!entry.isIntersecting && entry.boundingClientRect.top < 0); },
      { threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // run a pending Jump-to AFTER the sheet has closed (see onJump). The sheet's scroll-lock restore
  // (window.scrollTo(0, savedY)) fires ONCE at an unpredictable point after unmount and would clobber
  // a single deferred scroll (proven: a one-shot scroll lost the race). So RE-ASSERT the target across
  // several frames with INSTANT scrolls — whichever application runs last wins, beating the one restore.
  useEffect(() => {
    if (jumpOpen) return;
    const it = pendingJump.current;
    if (!it) return;
    pendingJump.current = null;
    if (it.kind === "section") programScroll.current = true;  // hold the chip we set; the track's onScroll won't override it
    const apply = () => {
      if (it.kind === "top") { try { window.scrollTo({ top: 0, behavior: "auto" }); } catch { window.scrollTo(0, 0); } return; }
      if (it.kind === "area") { try { document.getElementById(it.id)?.scrollIntoView({ behavior: "auto", block: "start" }); } catch { /* ignore */ } return; }
      try { document.getElementById("t-sections")?.scrollIntoView({ behavior: "auto", block: "start" }); } catch { /* ignore */ }
      setSActive(it.index);                                   // active rail chip + dot
      const tr = sTrackRef.current;
      if (tr) tr.scrollLeft = it.index * (CARD_W + GAP);      // drive the slider to that card
    };
    apply();
    const timers = [50, 130, 250, 420].map((ms) => setTimeout(apply, ms));
    const release = setTimeout(() => { programScroll.current = false; }, 620);   // re-enable onScroll once the scroll has settled
    return () => { timers.forEach(clearTimeout); clearTimeout(release); programScroll.current = false; };
  }, [jumpOpen]);

  // first-open ceremony animation: grow the bloom 0→4, then mark seen + dismiss.
  useEffect(() => {
    if (!ceremony || !verifiedActive || !uid) return;
    try { localStorage.setItem(SEEN_KEY + ":" + uid, "1"); } catch { /* ignore */ }
    if (reduceMotion()) { setGrowStage(4); const t = setTimeout(() => setCeremony(false), 1600); return () => clearTimeout(t); }
    let s = 0; setGrowStage(0);
    const iv = setInterval(() => { s += 1; setGrowStage(Math.min(4, s)); if (s >= 4) clearInterval(iv); }, 480);
    const done = setTimeout(() => setCeremony(false), 3000);
    return () => { clearInterval(iv); clearTimeout(done); };
  }, [ceremony, verifiedActive, uid]);

  // Older device-only ticks have no owner. Keep them intact and scope new
  // checklists to the verified account and day.
  const checklistKey = uid ? JSON.stringify([CHECKS_KEY, uid, day]) : null;
  const [loadedKey, setLoadedKey] = useState(null);
  useEffect(() => {
    if (!checklistKey) return;
    let saved;
    try { saved = JSON.parse(localStorage.getItem(checklistKey) || "{}"); } catch { saved = {}; }
    setCustom(Array.isArray(saved?.custom) ? saved.custom : []);
    setLoadedKey(checklistKey);
  }, [checklistKey]);
  useEffect(() => {
    if (!checklistKey || loadedKey !== checklistKey) return;
    try { localStorage.setItem(checklistKey, JSON.stringify({ custom })); } catch { /* storage unavailable */ }
  }, [custom, checklistKey, loadedKey]);

  // ── derived (real, with graceful fallbacks) ────────────────────────────────────────────────────
  const cycle = useCycleDay(profile);
  const hasCycle = cycle.hasCycle;
  const phase = cycle.phase;
  const phaseColor = PHASE_COLORS[phase] || T.sage;
  const season = SEASON[phase] || "your season";
  const name = useMemo(() => profileName(profile, me), [profile, me]);
  const cName = companion?.name || "your companion";
  const cForm = useMemo(() => FORM_LIST.find((f) => f.key === (companion?.form?.key || companion?.form)) || PEONY, [companion]);
  const cAccent = companion?.accent || T.blush;

  const record = async (kind, result, current) => {
    if (kind === "line") {
      setJournal(previous => previous && { count: previous.count + 1, lastDays: 0, lastText: result.text });
    } else if (kind === "symptom") {
      setSymptoms(previous => [...result, ...previous].slice(0, 40));
    } else if (kind === "water") {
      foodRequest.current++;
      if (!hydrationIds.current.has(result.id)) {
        hydrationIds.current.add(result.id);
        setNut(previous => previous && { ...previous, hydrationMl: previous.hydrationMl + result.amount_ml });
      }
      syncWater(uid, day, result);
    } else if (kind === "meal") {
      const meals = [result, ...mealRows.current.filter(row => row.id !== result.id)];
      const snapshot = await nutritionToday(uid, profile, day, { rows: { meals, hydration: [] } });
      if (!current()) return;
      mealRows.current = meals;
      setNut(previous => previous && { ...snapshot, hydrationMl: previous.hydrationMl, hydrationTargetMl: previous.hydrationTargetMl });
    }
  };
  const feedGarden = async (plannerItem, note = "Tended from Today", active, count = true) => {
    await verifyTodayOwner(uid);
    if (!active()) throw new Error("Closed");
    if (!await saveGardenCompanion(uid, "tend", note)) throw new Error("Companion unconfirmed");
    await verifyTodayOwner(uid);
    if (!active()) throw new Error("Closed");
    if (plannerItem?.id) {
      setContent(current => ({
        ...current,
        planItems: current.planItems?.map(row => row.id === plannerItem.id ? plannerItem : row),
      }));
    }
    if (count) setLoggedCount((n) => n + 1);
    setJustFed(true);
    setTimeout(() => setJustFed(false), 2200);
  };
  const [tickStatus, setTickStatus] = useState("");
  const tickPending = useRef(false);
  const tickAttempts = useRef(new Map());
  const pendingGarden = useRef(new Set());
  const almanacAttempts = useRef(new Map());
  const pressToJournal = async omen => {
    const fields = {
      session_date: day, text: omen.line, tags: ["almanac", "omen"],
      prompt: "From today's almanac", card_type: "free",
    };
    const key = JSON.stringify([uid, "JournalEntries", fields]);
    await verifyTodayOwner(uid);
    if (!active()) return false;
    if (!almanacAttempts.current.has(key)) {
      const query = { user_id: uid, session_date: fields.session_date, prompt: fields.prompt };
      const rows = await bounded(base44.entities.JournalEntries.filter(query, "-created_date", 20));
      await verifyTodayOwner(uid);
      if (!active() || !Array.isArray(rows) || !loggerReceipt(rows) || rows.some(row => !matchesTodayEntry(row, query))) {
        throw new Error("Journal unavailable");
      }
      if (rows.some(row => row.text === fields.text)) return true;
    }
    const saved = await createTodayEntry("JournalEntries", uid, fields, almanacAttempts.current, active);
    await feedGarden(null, "Pressed today’s almanac into the journal", active);
    if (!active()) return false;
    almanacAttempts.current.delete(key);
    setJournal(previous => previous && { count: previous.count + 1, lastDays: 0, lastText: saved.text });
    return true;
  };
  const toggle = async (item) => {
    if (tickPending.current || !uid || !active() || !habits) return;
    tickPending.current = true;
    setTickStatus("saving");
    const completed = !done[item.id];
    let confirmed = false;
    try {
      await verifyTodayOwner(uid);
      if (!active()) return;
      const rows = await bounded(readTodayHabits(uid, day), 6000, "Checklist");
      await verifyTodayOwner(uid);
      if (!active()) return;
      const matches = rows.filter(row => habitNameOf(row) === item.label);
      if (matches.length > 1) throw new Error("Habit changed");
      const previous = matches[0];
      let saved = previous;
      const fields = { date: day, habit_type: item.label, habit_category: "other", completed };
      const key = JSON.stringify([uid, "HabitLogs", fields]);
      if (completed && (!previous || tickAttempts.current.has(key))) {
        saved = await createTodayEntry("HabitLogs", uid, fields, tickAttempts.current, active);
        if (previous && previous.id !== saved.id) throw new Error("Habit changed");
        pendingGarden.current.add(item.label);
      } else if (previous && habitCompletedOf(previous) !== completed) {
        const patch = { completed, ...(previous.is_completed !== undefined ? { is_completed: completed } : {}) };
        const result = await bounded(base44.entities.HabitLogs.update(previous.id, patch));
        await verifyTodayOwner(uid);
        const identity = { user_id: uid, id: previous.id, ...patch };
        const exact = row => matchesTodayEntry(row, identity) && habitDate(row) === day && habitNameOf(row) === item.label;
        if (!active() || !exact(result)) throw new Error("Habit unconfirmed");
        const verified = await bounded(base44.entities.HabitLogs.filter({ user_id: uid, id: previous.id }, undefined, 2));
        await verifyTodayOwner(uid);
        if (!active() || !Array.isArray(verified) || !loggerReceipt(verified) || verified.length !== 1 || !exact(verified[0])) throw new Error("Habit unconfirmed");
        saved = verified[0];
        if (completed) pendingGarden.current.add(item.label);
      }
      if (!active()) return;
      confirmed = true;
      if (completed && pendingGarden.current.has(item.label)) await feedGarden(null, `Today: ${item.label}`, active, false);
      if (!active()) return;
      pendingGarden.current.delete(item.label);
      tickAttempts.current.delete(key);
      setHabits(saved ? [...rows.filter(row => row.id !== saved.id), saved] : rows);
      setTickStatus("");
    } catch {
      if (active()) setTickStatus(confirmed ? "garden" : "failed");
    } finally {
      tickPending.current = false;
      if (!active()) setTickStatus("");
    }
  };
  const addCustom = () => { const v = draft.trim(); if (!v || !active()) return; setCustom((prev) => [...prev, { id: "c" + Date.now(), label: v, kind: "outapp" }]); setDraft(""); };

  const ITEMS = [
    // the LIVE club pick — this file already fetches BookClubPick; it used to ignore it and ship a
    // hardcoded "Little Women"/514, so changing the club pick never changed Today.
    { id: "chapter", label: content.book?.title ? `Read today's chapter of ${content.book.title}` : "Read today's chapter", kind: "inapp", Icon: BookOpen,
      href: content.book?.gutenberg_id ? `/BookReader?gutenberg_id=${content.book.gutenberg_id}` : "/Lifestyle?tab=books" },
    { id: "qotd", label: "Answer the Question of the Day", kind: "inapp", Icon: Users, href: "/Community?view=qotd" },
    { id: "line", label: "Leave a line in your journal", kind: "inapp", Icon: PenLine, href: "/Journal" },
    { id: "breakfast", label: "Log breakfast", kind: "inapp", Icon: Coffee, href: "/Nutrition" },
    { id: "walk", label: "A gentle 20-minute walk", kind: "outapp", Icon: Footprints },
    { id: "water", label: "A glass of water now", kind: "outapp", Icon: Droplet },
    { id: "winddown", label: `An early wind-down tonight (${PHASE_LABEL[phase] ? PHASE_LABEL[phase].toLowerCase() : "tonight"})`, kind: "outapp", Icon: Moon },
  ];
  const allItems = [...ITEMS, ...custom.map((c) => ({ ...c, Icon: Sparkles }))];
  const completedNames = new Set((habits || []).filter(habitCompletedOf).map(habitNameOf));
  const done = Object.fromEntries(allItems.map(item => [item.id, completedNames.has(item.label)]));
  const tended = new Set(allItems.filter(item => done[item.id]).map(item => item.label)).size + loggedCount;

  const TODS = { morning: { Icon: Sunrise, label: "Morning" }, afternoon: { Icon: Sun, label: "Afternoon" }, evening: { Icon: Sunset, label: "Evening" } };
  const greeting = tod === "morning" ? "Good morning" : tod === "afternoon" ? "Good afternoon" : "Good evening";
  const paragraph = buildDayParagraph({
    name, tod, phase, day: hasCycle ? cycle.cycleDay : null, season, nut,
    journalCount: journal?.count, lastJournalDays: journal?.lastDays ?? null, first,
  }, paraSeed);

  // ── real content derivations the per-section cards + the smart-suggestions rail read ──────────────
  //    (deterministic QOTD + guarded entity reads; the synthesis is done in the build*Insight helpers).
  const qotd = qotdForDay(day);
  const lastStory = useRef(null);
  const story = useMemo(() => {
    if (!verifiedActive) return lastStory.current;
    const date = new Date();
    const chapters = content.storyChapters;
    return uid && chapters ? chapterForHer(chapters, chapterForDay(chapters, date), date, uid) : null;
  }, [content.storyChapters, uid, verifiedActive]);
  useLayoutEffect(() => {
    if (verifiedActive) lastStory.current = story;
  }, [verifiedActive, story]);
  const bookHref = content.book?.gutenberg_id ? `/BookReader?gutenberg_id=${content.book.gutenberg_id}` : "/Lifestyle?tab=books";
  // Device-wide reading offsets cannot establish ownership. Use the account’s current shelf.
  const continueRead = content.continueRead;
  const planItems = content.planItems;
  const planFocus = content.plan?.focus_for_today || null;
  const weekly = content.weekly;
  const insightCards = content.insights || [];
  const pulseLine = weekly?.structured_summary?.your_pattern || weekly?.insight_text || insightCards[0]?.insight_text || insightCards[0]?.content || null;
  const horo = content.horoscope;
  const listen = content.listen;
  const listenHref = listen?.id ? `/LifestyleDetail?id=${encodeURIComponent(listen.id)}&from=today` : "/Lifestyle?section=listen";
  const phaseWord = PHASE_LABEL[phase] ? PHASE_LABEL[phase].toLowerCase() : "";
  const foryouItems = (content.foryou || []).filter(eligibleCurrentRead);
  const prog = content.program;

  // ── THE PER-SECTION SMART CARDS — one card per app section, each a REAL glanceable synthesis of
  //    the user's own data + an inline action. The day-seed (+ a manual re-roll) rotates the modes
  //    that have real signal, so the card changes day to day but is never hollow. ──────────────────
  const daySeed = dayNumber() + rollSeed;
  const moon = moonInfo(daySeed);
  const pickMode = (modes, offset) => { const list = modes.filter(Boolean); if (!list.length) return null; return list[(((daySeed + offset) % list.length) + list.length) % list.length]; };
  const audioUrl = listen ? (listen.audio_url || listen.audio_file_url || listen.episode_url || listen.media_url || listen.content_url || null) : null;
  const foryouItem = foryouItems[0];
  const foryouHref = foryouItem?.id ? `/LifestyleDetail?id=${encodeURIComponent(foryouItem.id)}&from=today` : "/Lifestyle";

  const health = buildHealthInsight({ phase, cycleDay: cycle.cycleDay, season, symptoms, hasCycle });
  const nutI = buildNutritionInsight(nut, phase);
  const jrnI = buildJournalInsight(journal, phase);
  const schedI = buildScheduleInsight(planItems, planFocus);
  const pulseI = buildPulseInsight(weekly, insightCards);
  const progI = buildProgramsInsight(prog);
  const hydGlasses = (nut?.hydrationMl || 0) / 250;
  const targetGlasses = (nut?.hydrationTargetMl || 2000) / 250;

  const CARDS = [
    // HEALTH — a digestible read on the user's own recent symptoms × phase ("something to know today")
    (() => {
      const accent = phaseColor;
      const modes = [
        { ...health, flower: "dahlia", action: { type: "chips", Icon: Stethoscope, label: "Note how you feel", chips: ["Cramps", "Low mood", "Tired", "Headache", "Tender", "Bloated", "Calm"], doneLabel: "Noted, gently." } },
        { hook: hasCycle ? `Your ${phaseWord} letter` : "Your Health letters", line: PHASE_READ[phase] || "Gentle, phase-aware steps, written for you.", inset: health.inset, flower: "dahlia", action: { type: "deeplink", Icon: BookOpen, label: "Read your letter", href: "/Health" } },
      ];
      const m = pickMode(modes, 4) || modes[0];
      return { key: "health", section: "Health", accent, Icon: Stethoscope, tag: "Cycle & symptoms", open: { href: "/Health", label: "Open Health" }, ...m };
    })(),
    // NUTRITION — today's intake snapshot + a targeted nudge
    (() => {
      const accent = T.sage;
      const action = !nut ? { type: "deeplink", Icon: Salad, label: "View meals and water", href: "/Nutrition" }
        : (nut.hasData && hydGlasses < targetGlasses) ? { type: "water", Icon: Droplet, label: "+ a glass", startGlasses: hydGlasses, targetGlasses }
        : { type: "sheet", sheet: "meal", Icon: nut.hasData ? Salad : Coffee, label: nut.hasData ? "Log a meal" : "Log breakfast" };
      return { key: "nutrition", section: "Nutrition", accent, Icon: Salad, tag: "Nutrition", flower: "sunflower", open: { href: "/Nutrition", label: "Open Nutrition" }, ...nutI, action };
    })(),
    // SCHEDULE — the actual next thing on today's plan, with an inline check-off
    (() => {
      const accent = "#8E6E8E";
      const action = schedI.next ? { type: "check", plannerItem: schedI.next, Icon: Check, label: "Mark it done", note: `Planner: ${clip(schedI.next.title, 36)}`, doneLabel: "Done — nicely paced." }
        : { type: "deeplink", Icon: CalendarDays, label: "Plan your day", href: "/Planner" };
      return { key: "planner", section: "Schedule", accent, Icon: CalendarDays, tag: "Today's schedule", flower: "iris", open: { href: "/Planner", label: "Open Planner" }, ...schedI, action };
    })(),
    // Only Community can open peer content or submit a public contribution.
    (() => {
      const accent = T.crimson;
      const modes = [
        { hook: clip(qotd.text, 70), line: "Share an anonymous answer in Community, for ages 18 and over.", view: "qotd" },
        { hook: "Leave an echo", line: "An anonymous line that fades in two days. Community is for ages 18 and over.", view: "echo" },
      ];
      const m = pickMode(modes, 3) || modes[0];
      return { key: "community", section: "Community", accent, Icon: Users, tag: "Community", flower: "cornflower", ...m };
    })(),
    // JOURNAL — a prompt tied to their recent entries / recency
    (() => {
      const accent = T.gold;
      return { key: "journal", section: "Journal", accent, Icon: PenLine, tag: "Journal", flower: "camellia", open: { href: "/Journal", label: "Open Journal" }, ...jrnI,
        action: { type: "compose", kind: "line", Icon: PenLine, label: "Keep it", placeholder: "A line is plenty…", doneLabel: "Kept. Your companion felt that." } };
    })(),
    // LIFESTYLE — moon · podcast (inline play) · book (deep-link to reader) · daily story · for-you
    (() => {
      const accent = T.gold;
      const modes = [
        { tag: "Your moon", hook: `Tonight: ${moon.name.toLowerCase()}`, line: `${moon.line}. Your sky, read against where you are.`, visual: <MoonGlyph frac={moon.frac} size={92} />, flower: "violet", action: { type: "deeplink", Icon: Star, label: horo ? "Today's reading" : "Read your sky", href: "/Lifestyle?tab=horoscope" } },
        listen && { tag: "Listen", hook: clip(listen.title, 52), line: listen.source_name ? `${listen.source_name} · today’s episode` : "One for your ears today.", flower: "bluebell", action: { type: "audio", id: listen.id, url: audioUrl, title: listen.title, href: listenHref, Icon: Headphones } },
        content.book && { tag: "Book of the day", hook: clip(content.book.title, 46), line: content.book.author ? `${content.book.author} — opens straight in the reader, full screen.` : "Opens straight in the reader, full screen.", flower: "rose", action: { type: "deeplink", Icon: BookOpen, label: "Open in the reader", href: bookHref } },
        story && { tag: "Daily story", hook: clip(story.series_title || "Today's chapter", 44), line: clip(storyPreview(story.segment_text), 80), flower: "poppy",
          action: { type: "deeplink", Icon: Feather, label: "Read your chapter", href: "/Lifestyle?tab=daily_story&open=" + encodeURIComponent(story.id), internal: true, dailyStory: true } },
        foryouItem && { tag: foryouItem.provider === "FEMWELL_AI" ? "AI archive" : "Lifestyle", hook: clip(foryouItem.title, 50), line: foryouItem.provider === "FEMWELL_AI" ? "An older piece. Source check pending." : "From Lifestyle. Open if it grabs you.", flower: "primrose", action: { type: "deeplink", Icon: Sparkles, label: "Open this", href: foryouHref, internal: true } },
      ];
      const m = pickMode(modes, 0) || modes[0];
      return { key: "lifestyle", section: "Lifestyle", accent, Icon: Sparkles, open: { href: "/Lifestyle", label: "Open Lifestyle" }, ...m };
    })(),
    // PROGRAMS — real active programme / tonight's practice, inline begin
    (() => {
      const accent = T.sage;
      const href = prog?.prog ? "/ProgramsHub?program_key=" + encodeURIComponent(prog.prog.program_key) : "/ProgramsHub";
      const action = prog ? { type: "deeplink", Icon: Activity, label: "Continue programme", href, internal: true }
        : { type: "check", Icon: Moon, label: "Begin tonight's practice", note: "Tonight's practice · body-scan", doneLabel: "Begun. Rest is part of it." };
      return { key: "programs", section: "Programs", accent, Icon: Activity, tag: "Programs", flower: "lavender", open: { href: "/ProgramsHub", label: "Open Programs" }, ...progI, action };
    })(),
    // PULSE — the real weekly pattern
    (() => {
      const accent = "#8E6E8E";
      return { key: "pulse", section: "Pulse", accent, Icon: TrendingUp, tag: "This week", flower: "dahlia", open: { href: "/Pulse", label: "Open Pulse" }, ...pulseI,
        action: { type: "deeplink", Icon: TrendingUp, label: pulseLine ? "See the full shape" : "See your patterns", href: "/Pulse" } };
    })(),
    // GARDEN / COMPANION — her real bloom + inline tend
    (() => {
      const accent = T.sage;
      const bpCw = fingerprintColourway(uid);   // her Bloomprint signature colour (carries meaning)
      return { key: "garden", section: "Companion", accent, Icon: Sprout, tag: "Your garden", flower: "rose", open: { href: "/Garden", label: "Open your garden" },
        hook: cName, line: (tendedToday(uid) ? `Blooming — you've tended her today${tended > 0 ? ` (${tended})` : ""}.` : "Blooming — she grows from everything you already do.") + ` Your ${bpCw.label.toLowerCase()} ${(cForm?.name || "bloom").toLowerCase()} — ${bpCw.meaning}.`,
        bloom: { form: cForm?.key || "peony", color: cAccent },
        action: { type: "check", Icon: Feather, label: "Tend her", note: "Tended from Today", doneLabel: `${cName} felt that — a little more open.` } };
    })(),
  ];
  const sLast = CARDS.length - 1;
  const sGoTo = (i) => { const idx = Math.max(0, Math.min(sLast, i)); setSActive(idx); sTrackRef.current?.scrollTo({ left: idx * (CARD_W + GAP), behavior: "smooth" }); };

  // central jump-to destinations — the SAME app sections as the per-section slider (each entry
  // activates its real card in the slider), bookended by the two page areas. Built from CARDS so it
  // can never drift out of sync. Each section sub is a short, real descriptor.
  const JUMP_SUB = { health: "cycle & symptoms", nutrition: "today's intake", planner: "today's plan", community: "the room", journal: "leave a line", lifestyle: "reads & listens", programs: "tonight's practice", pulse: "your patterns", garden: "your companion" };
  const JUMP_ITEMS = [
    { kind: "top", Icon: Sun, label: "Top", sub: "your day at a glance", accent: T.gold },
    { kind: "area", id: "t-yourday", Icon: Check, label: "Your day", sub: "today's checklist", accent: T.sage },
    ...CARDS.map((c, i) => ({ kind: "section", index: i, Icon: c.Icon, label: c.section, sub: JUMP_SUB[c.key] || "open this section", accent: c.accent })),
    { kind: "area", id: "t-noticed", Icon: Sparkles, label: "Noticed", sub: "a few things", accent: T.crimson },
  ];
  // jump = land on the real target: top → page top; area → its anchor; section → scroll to the slider
  // AND drive the slider to that card. We DON'T navigate here — we stash the target and close the
  // sheet; the effect below runs the navigation. Why: the JumpSheet's scroll-lock (useScrollLock)
  // keeps body{position:fixed} while open and restores window scroll (scrollTo(0, savedY)) on close.
  // That restore is an unmount-DESTROY which React runs BEFORE this parent's effect-CREATE, so doing
  // the scroll in the effect is deterministically AFTER the restore — it can't be clobbered (a
  // timing-based setTimeout raced it and lost).
  const onJump = (it) => {
    // Set the active chip HERE, in the click handler — setState from an onClick reliably re-renders the
    // rail (the same path the rail chips/arrows use); driving it from the deferred effect did not stick.
    if (it.kind === "section") { programScroll.current = true; setSActive(it.index); }
    pendingJump.current = it;
    setJumpOpen(false);
  };

  // SMART SUGGESTIONS — driven from REAL signals (nutrition gap · journal recency · today's
  // symptom · real book pick · real weekly pattern · real horoscope · cycle phase).
  // Each card only appears when its signal is real; phase-movement is the always-on fallback.
  const SUGGESTIONS = (() => {
    const out = [];
    // nutrition — real (nothing logged / hydration gap / iron nudge)
    if (!nut) out.push({ Icon: Salad, accent: T.sage, text: "Check your meals and water in Nutrition.", href: "/Nutrition" });
    else if (!nut.hasData) out.push({ Icon: Coffee, accent: T.sage, text: "No meals logged yet — a warm, iron-friendly breakfast is a kind start.", href: "/Nutrition" });
    else if (nut.hydrationMl < Math.min(1000, nut.hydrationTargetMl)) out.push({ Icon: Droplet, accent: T.sage, text: `${hydGlasses} of ${targetGlasses} glasses so far — a little more water would round out today.`, href: "/Nutrition" });
    else out.push({ Icon: Leaf, accent: T.sage, text: "A few seeds or greens would lift today's iron — a 10-minute recipe is waiting.", href: "/Nutrition" });
    // journal recency — real
    const jd = journal?.lastDays;
    if (jd == null || jd >= 2) out.push({ Icon: PenLine, accent: T.gold, text: "A prompt is waiting in Journal. One line will do.", href: "/Journal" });
    // today's symptom — real
    const recentSym = (symptoms || [])[0];
    if (recentSym && recentSym.date === day) {
      const sname = String(recentSym.symptom_name || recentSym.symptom_type || "").toLowerCase();
      if (sname) out.push({ Icon: Stethoscope, accent: "#8E6E8E", text: `You noted ${sname} today — your Health letters have gentle, phase-aware steps for it.`, href: "/Health" });
    }
    // reading — real book pick
    // An owned reading choice can lead to its exact edition when one is available.
    if (continueRead) {
      const edition = exactGutenbergId(continueRead.gutenberg_id);
      out.push({ Icon: BookOpen, accent: T.crimson, text: "Pick up your current book.",
        href: edition ? `/BookReader?gutenberg_id=${edition}` : "/Lifestyle?tab=books" });
    }
    if (content.book?.title) out.push({ Icon: BookOpen, accent: T.crimson, text: `The book club is reading ${content.book.title} — read along.`, href: "/Community?view=bookclub" });
    // the Books circle link now actually goes to the circle
    if (content.book?.title) out.push({ Icon: BookOpen, accent: T.crimson, text: "The Books circle is talking about what everyone's reading.", href: "/Community?circle=books" });
    // weekly pattern — real
    if (pulseLine) out.push({ Icon: TrendingUp, accent: "#8E6E8E", text: clip(pulseLine, 92), href: "/Pulse" });
    // horoscope — real headline if present
    if (horo?.headline) out.push({ Icon: Star, accent: "#8E6E8E", text: clip(horo.headline, 92), href: "/Lifestyle?tab=horoscope" });
    // movement — phase-aware (real phase); always-on fallback so the rail is never empty
    out.push({ Icon: Activity, accent: T.sage, text: phase === "ovulatory" || phase === "follicular" ? "Energy's up — a fuller movement suits today." : "A calmer movement suits today — a fuller one next week.", href: "/ProgramsHub" });
    return out;
  })();

  const TodIcon = TODS[tod].Icon;
  const showFirst = first;   // empty/first-day state (set by the first-open ceremony, not a dev toggle)
  // Hero bloom reflects the user's REAL companion (its stored colour from CompanionState); the
  // fingerprint colourway is only the fallback before the companion resolves (BRAND_IDENTITY §5.1/§5.2).
  const heroCw = useMemo(() => (cAccent ? { petal: cAccent, tip: lighten(cAccent, 0.34) } : fingerprintColourway(uid)), [cAccent, uid]);

  if (!uid) return <div className="fw-clean" style={{ ...CLEAN_BG, padding: 24 }}>
    {loadError ? <>
      <p role="alert">{loadError}</p>
      <button style={{ minHeight: 44 }} onClick={() => { setLoadError(""); setAttempt(n => n + 1); }}>Try again</button>
    </> : <p role="status">Opening your day…</p>}
  </div>;

  // Keep the board in layout for scroll restoration while a warm return checks the owner.
  return (
    <TodaySession.Provider value={{ active, expired, day, openToday, pending: pending.current, record, hasMeals: !!nut?.hasData }}>
    {routeActive && needsVerification && <p role="status" style={{ position: "fixed", inset: "40% 0 auto", textAlign: "center", color: C.ink }}>Opening your day…</p>}
    <div className="fwc-anim" inert={verifiedActive ? undefined : ""} aria-hidden={!verifiedActive || undefined}
      style={{ ...CLEAN_BG, minHeight: "100vh", color: C.ink, paddingBottom: 96, position: "relative", overflow: "hidden",
        visibility: verifiedActive ? undefined : "hidden" }}>
      <InkFilter />
      <style>{CLEAN_CSS}</style>
      {expired && !sheet && <DayChanged />}
      <WaterNotice ownerId={uid} day={day} />
      {loadError && <div role="alert" style={{ padding: "12px 16px", color: C.ink }}>
        {loadError} <button style={{ minHeight: 44 }} onClick={() => setAttempt(n => n + 1)}>Try again</button>
      </div>}
      <style>{`@keyframes fwSheetIn{from{transform:translateY(100%)}to{transform:translateY(0)}}@keyframes fwScrimIn{from{opacity:0}to{opacity:1}}@keyframes fwFadeUp{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}.fw-hrow{scrollbar-width:none}.fw-hrow::-webkit-scrollbar{display:none}@media (prefers-reduced-motion:reduce){.fw-sheet-anim,.fw-scrim-anim,.fw-fade{animation:none!important}}${floraKeyframes}`}</style>

      {/* STICKY JUMP-TO — slides down once the masthead has scrolled away, then follows the scroll so
          the switcher stays reachable. Slim cream chrome bar (translucent + blur), hairline + soft
          shadow; never overlaps the greeting (that lives in the scrolled-away masthead) and reads as
          chrome rather than a blob over the cards. Below the sheets (z 200+), above page content. */}
      <div aria-hidden={!pinned} inert={pinned ? undefined : ""} style={{
        position: "fixed", top: 0, left: 0, right: 0, zIndex: 30,
        transform: pinned ? "translateY(0)" : "translateY(-100%)", opacity: pinned ? 1 : 0,
        transition: reduceMotion() ? "none" : "transform .28s cubic-bezier(.32,.72,.24,1), opacity .2s ease",
        pointerEvents: pinned ? "auto" : "none",
      }}>
        <div style={{ background: C.surface, borderBottom: `1px solid ${C.hair}`, boxShadow: pinned ? "0 2px 12px rgba(58,44,26,0.07)" : "none" }}>
          <div style={{ maxWidth: 430, margin: "0 auto", padding: "9px 16px", display: "flex", alignItems: "center", gap: 10 }}>
            <JumpToButton onClick={() => setJumpOpen(true)} style={{ minHeight: 44 }} />
            <span className="sr-only">Today{hasCycle ? ` · ${PHASE_LABEL[phase]}` : ""}</span>
          </div>
        </div>
      </div>
      {/* sticky-bar trigger: when this sentinel (≈200px down) leaves the top of the viewport, the bar pins */}
      <div ref={pinSentinel} aria-hidden style={{ position: "absolute", top: 200, left: 0, width: 1, height: 1, pointerEvents: "none" }} />

      {/* botanical brand texture — one low-opacity vine per fold, at the page edge, never behind text (BRAND_IDENTITY §4/§6.2) */}
      <div style={{ position: "absolute", top: 28, right: -22, pointerEvents: "none", zIndex: 0 }}><VineMotifV2 color={T.sage} color2={T.gold} opacity={0.1} w={162} /></div>
      <div style={{ position: "absolute", top: 760, left: -26, pointerEvents: "none", zIndex: 0 }}><VineMotifV2 color={T.gold} color2={T.sage} opacity={0.08} w={150} flip /></div>
      <div style={{ position: "absolute", top: 1520, right: -24, pointerEvents: "none", zIndex: 0 }}><VineMotifV2 color={T.sage} color2={T.gold} opacity={0.08} w={150} /></div>

      <div style={{ maxWidth: 430, margin: "0 auto", padding: "calc(54px + env(safe-area-inset-top, 0px)) 16px 0", position: "relative", zIndex: 1 }}>
        {/* date row — calendar icon (LEFT) · greeting+date (CENTER) · Jump-to (RIGHT).
            A 3-column flex (not absolute overlays) so neither control ever covers the greeting
            (Halli: swap Jump-to ↔ calendar, fix the overlap). The centre wraps before it truncates. */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 6 }}>
          <button onClick={() => setCalOpen(true)} aria-label="Open your cycle calendar" title="Cycle calendar"
            style={{ flexShrink: 0, width: 44, height: 44, borderRadius: 12, border: `1px solid ${C.hair}`, background: C.surface, display: "grid", placeItems: "center", cursor: "pointer" }}>
            <CalendarHeart size={19} color={phaseColor} strokeWidth={1.8} />
          </button>
          <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: 7 }}>
            <TodIcon size={14} color={T.muted} style={{ flexShrink: 0 }} />
            <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: T.muted, textAlign: "center", lineHeight: 1.3 }}>{TODS[tod].label} · {longDate()}</span>
          </div>
          <div style={{ flexShrink: 0 }}><JumpToButton onClick={() => setJumpOpen(true)} style={{ minHeight: 44 }} /></div>
        </div>

        {/* (1) HERO — real companion bloom inside the real cycle ring */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: 6 }}>
          {/* lush masthead: coloured glow + the crafted bloom-in-ring + a resting butterfly */}
          <div style={{ position: "relative", display: "flex", justifyContent: "center", width: "100%" }}>
            <div aria-hidden style={{ position: "absolute", top: "48%", left: "50%", width: 340, height: 340, transform: "translate(-50%,-50%)", borderRadius: "50%", background: `radial-gradient(circle, ${heroCw.petal}40 0%, ${phaseColor}24 42%, transparent 70%)`, animation: "fwcGlow 7s ease-in-out infinite", pointerEvents: "none", zIndex: 0 }} />
            <div style={{ position: "absolute", top: 10, right: 34, zIndex: 2, pointerEvents: "none" }}><Butterfly size={44} color={heroCw.petal} color2={heroCw.tip} pattern="eyes" animate idx="hero-bf" /></div>
            <div style={{ position: "relative", zIndex: 1 }}>
              <PhaseRing phase={phase} day={hasCycle && !showFirst ? cycle.cycleDay : 1} cycleLen={cycle.cycleLen} showMarker={hasCycle && !showFirst} size={248}>
                {/* the real crafted bloom (RichBloomV2), per-user unique via the fingerprint colourway */}
                <SwayBloom animate idx={2}>
                  <TodayBloom form={cForm?.key || "peony"} color={heroCw.petal} color2={heroCw.tip} accent={T.gold} size={164} animate soft idx="today-hero" />
                </SwayBloom>
              </PhaseRing>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 9, marginTop: -4 }}>
            <FlowerGlyph variant="camellia" size={26} color={cwOf("blush").petal} color2={cwOf("blush").tip} idx="hf-l" />
            <Heart size={17} />
            <Script size={44} color={T.ink}>{greeting}{name ? `, ${name}` : ""}</Script>
            <FlowerGlyph variant="rose" size={26} color={cwOf("plum").petal} color2={cwOf("plum").tip} idx="hf-r" />
          </div>
          {hasCycle && !showFirst ? (
            <div style={{ display: "inline-flex", alignItems: "center", gap: 8, marginTop: 6 }}>
              <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", color: T.paper, background: phaseColor, borderRadius: 999, padding: "3px 11px", textTransform: "uppercase" }}>Day {cycle.cycleDay} · {PHASE_LABEL[phase]}</span>
              <span style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 15, color: T.inkSoft }}>{season}</span>
            </div>
          ) : (
            <button onClick={() => setCalOpen(true)} style={{ marginTop: 8, background: "transparent", border: `1px solid ${T.paperDeep}`, borderRadius: 999, padding: "5px 13px", fontFamily: UI, fontSize: 13, fontWeight: 700, color: T.muted, cursor: "pointer" }}>Tell me where you are in your cycle</button>
          )}
          <Hand size={17} color={T.muted} style={{ marginTop: 9, textAlign: "center", maxWidth: 330, lineHeight: 1.5 }}>
            {showFirst ? `“Hello — I'm ${cName}. We'll grow at your pace.”` : `“I'm here with you today. We can rest, and still tend a little.”`}
          </Hand>
          {justFed && (
            <div className="fw-fade" style={{ fontFamily: UI, fontSize: 13, fontWeight: 600, color: T.sage, marginTop: 9, display: "inline-flex", alignItems: "center", gap: 6, animation: "fwFadeUp .3s ease both" }}><Leaf size={14} /> {cName} felt that — a little more open</div>
          )}
        </div>

        {/* (2) DAY PARAGRAPH — synthesised from real signals + refresh */}
        <div id="t-day" style={{ position: "relative", overflow: "hidden", marginTop: 18, background: "linear-gradient(160deg, #FBF4E1 0%, #F4E7C4 100%)", border: `1px solid ${T.paperDeep}`, borderLeft: `4px solid ${T.gold}`, borderRadius: 18, padding: "18px 19px", boxShadow: "0 8px 28px rgba(58,44,26,0.14), 0 2px 6px rgba(58,44,26,0.08)" }}>
          <div aria-hidden style={{ position: "absolute", right: -14, bottom: -18, opacity: 0.12, pointerEvents: "none" }}><FlowerGlyph variant="sunflower" size={120} color={T.gold} idx="wm-day" /></div>
          <Frame4 variant="carved" color={T.gold} size={54} opacity={0.66} />
          <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
            <Eyebrow color={T.gold} mb={0}>{showFirst ? "Your day begins" : tod === "evening" ? "How today went" : "Your day, in a few words"}</Eyebrow>
            <button onClick={() => setParaSeed((s) => s + 1)} aria-label="Refresh the day's words" title="A different turn of phrase" style={{ background: "transparent", border: "none", cursor: "pointer", color: T.muted, padding: 2, display: "inline-flex" }}><RefreshCw size={15} /></button>
          </div>
          <p key={paraSeed} className="fw-fade" style={{ fontFamily: SERIF, fontSize: 17, color: T.ink, lineHeight: 1.55, margin: 0, animation: "fwFadeUp .3s ease both" }}>{paragraph}</p>
          <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 15, color: T.muted, marginTop: 11 }}>— Jess</div>
        </div>

        {/* THE ALMANAC — ONE rationed, signal-driven omen a day (§10.2–10.4). Tap → 3-layer reveal;
            press to your journal rides JournalEntries.create (no new function). Hope-only. */}
        <div style={{ marginTop: 14 }}>
          <OmenAlmanac
            signals={buildOmenSignals({ phaseKey: hasCycle && !showFirst ? phase : null, cycleDay: cycle?.cycleDay, lifeStage: profile?.life_stage })}
            userId={uid}
            onPressToJournal={uid ? pressToJournal : undefined}
          />
        </div>

        {/* COMPACT — the day's doing rides a sideways §6.10 CLIPBOARD SLIDER (was a long vertical stack):
            Board 1 Your day · Board 2 Today's loop (Growth Phase-0) · Board 3 Cycle & body. Uniform board
            size; each board scrolls internally so NOTHING is stripped. */}
        <div id="t-yourday" style={{ scrollMarginTop: 60, marginTop: 16 }}>
        <ClipboardSlider hint="Slide through your day →" accent={T.gold}>

          {/* Board 1 — Your day checklist (garden-nourishing ticks) */}
          <Clipboard title="Your day" sub={tended > 0 ? `${tended} completed today` : "invitations, never a score"} accent={T.sage} flower="rose" idx="cb-day">
          <div className="fw-hrow" style={{ maxHeight: 396, overflowY: "auto", margin: "0 -4px", padding: "0 4px" }}>
          <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14.5, color: T.muted, margin: "0 0 10px", lineHeight: 1.5 }}>
            Tap a tick when you do one — your garden grows from what you actually do.
          </p>
          <SaveFeedback status={tickStatus} />
          {!habits && <p role="status">Checklist unavailable. Try again above.</p>}
          {allItems.map((it) => {
            const isDone = !!done[it.id]; const It = it.Icon;
            return (
              <div key={it.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 0", borderBottom: `1px solid ${T.paperDeep}77` }}>
                <button onClick={() => toggle(it)} disabled={!uid || !habits || expired || tickStatus === "saving"}
                  aria-pressed={isDone} aria-label={it.label}
                  style={{ flexShrink: 0, width: 44, height: 44, border: 0, background: "transparent", display: "grid", placeItems: "center", cursor: "pointer" }}>
                  <span style={{ width: 26, height: 26, borderRadius: 8, border: `1.5px solid ${isDone ? T.sage : T.paperDeep}`, background: isDone ? T.sage : "transparent", color: "#fff", display: "grid", placeItems: "center" }}>
                    {isDone && <Check size={16} strokeWidth={3} />}
                  </span>
                </button>
                <It size={16} color={T.muted} style={{ flexShrink: 0 }} />
                {it.kind === "inapp" && it.href
                  ? <a href={it.href} style={{ flex: 1, fontFamily: SERIF, fontSize: 16, color: isDone ? T.muted : T.ink, textDecoration: isDone ? "line-through" : "none", lineHeight: 1.4 }}>{it.label}</a>
                  : <span style={{ flex: 1, fontFamily: SERIF, fontSize: 16, color: isDone ? T.muted : T.ink, textDecoration: isDone ? "line-through" : "none", lineHeight: 1.4 }}>{it.label}</span>}
                {it.kind === "inapp" && <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: T.gold, border: `1px solid ${T.gold}66`, borderRadius: 99, padding: "2px 7px", flexShrink: 0 }}>in app</span>}
              </div>
            );
          })}
          <div style={{ display: "flex", gap: 9, marginTop: 13 }}>
            <input readOnly={expired} value={verifiedActive ? draft : ""} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addCustom(); }} placeholder="Add your own…" style={{ flex: 1, minWidth: 0, background: T.paper, border: `1px solid ${T.paperDeep}`, borderRadius: 10, padding: "11px 13px", fontFamily: SERIF, fontSize: 16, color: T.ink, outline: "none" }} />
            <button disabled={expired} onClick={addCustom} style={{ flexShrink: 0, background: T.ink, color: T.paper, border: "none", borderRadius: 10, padding: "0 15px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6, fontFamily: UI, fontSize: 14, fontWeight: 700 }}><Plus size={15} /> Add</button>
          </div>
          </div>
          </Clipboard>

          {/* Board 2 — Today's loop: a §6.10 NESTED CARD DECK. Swipe sideways INSIDE the board between the
              five loop items (intention · line of the day · tiny mission · a day for you · someone like
              you) — not a vertical stack. The deck's overscroll-contain keeps the inner swipe from fighting
              the outer board slide. Each item is the real GrowthLive component, so every write is preserved. */}
          <Clipboard title="Today's loop" sub="swipe through your loop →" accent={T.gold} flower="camellia" idx="cb-loop">
            <div ref={loopPanel}>
              <TodayLoop userId={uid} active={verifiedActive && !!uid} requested={loopRequested}
                onOpen={() => setLoopRequested(true)} />
            </div>
          </Clipboard>

          {/* Board 3 — Cycle & body */}
          <Clipboard title="Cycle & body" sub={hasCycle ? `${PHASE_LABEL[phase]} · day ${cycle.cycleDay} · ${season}` : "whenever you're ready"} accent={phaseColor} flower="poppy" idx="cb-cyc">
          <div className="fw-hrow" style={{ maxHeight: 412, overflowY: "auto" }}>
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
            <button onClick={() => setCalOpen(true)} style={{ display: "inline-flex", alignItems: "center", gap: 5, background: "transparent", border: "none", cursor: "pointer", fontFamily: UI, fontSize: 13, fontWeight: 700, color: phaseColor }}><CalendarHeart size={15} /> Calendar</button>
          </div>
          <h3 style={{ fontFamily: SERIF, fontSize: 18, fontWeight: 600, color: T.ink, margin: "0 0 6px", lineHeight: 1.3 }}>{hasCycle ? `${PHASE_LABEL[phase]} · day ${cycle.cycleDay} · ${season}` : "Your cycle, whenever you're ready"}</h3>
          <p style={{ fontFamily: SERIF, fontSize: 16, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>{hasCycle ? "Note anything your body's saying — it keeps your patterns honest." : "Add your last period and I'll shape your day around your phases."}</p>
          <div>
            <ActionBtn Icon={Stethoscope} onClick={event => openSheet("symptom", event.currentTarget)} accent={phaseColor}>Log a symptom</ActionBtn>
            <ActionBtn Icon={CalendarHeart} onClick={() => setCalOpen(true)} accent={phaseColor}>Cycle calendar</ActionBtn>
          </div>
          <a href="/Health" style={{ display: "inline-flex", alignItems: "center", gap: 4, marginTop: 4, fontFamily: UI, fontSize: 13, fontWeight: 700, color: T.muted, textDecoration: "none" }}>Open your Health letters <ChevronRight size={14} /></a>
          </div>
          </Clipboard>

        </ClipboardSlider>
        </div>

        {/* (4) PER-SECTION SMART SLIDER — the approved Option-2 spine: ONE card per app section,
            the Journal slider's card size, a segmented section rail (its own jump-to) + ‹ • • › nav.
            Each card is a REAL synthesis of the user's own data + an inline action. */}
        <SprigDivider color={T.gold} my={20} />
        <div id="t-sections" style={{ scrollMarginTop: 60 }}>
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 10 }}>
            <Script size={32} color={T.ink} style={{ display: "block", lineHeight: 1.1 }}>Across your day</Script>
            <button onClick={() => { setRollSeed((s) => s + 1); sGoTo(0); }} aria-label="Show different suggestions" title="A different turn"
              style={{ background: "transparent", border: "none", cursor: "pointer", color: T.muted, padding: 4, display: "inline-flex", flexShrink: 0 }}><RefreshCw size={16} /></button>
          </div>
          <p style={{ fontFamily: UI, fontSize: 13, color: T.muted, margin: "2px 0 12px" }}>each part of your app, one smart card · swipe sideways · every card has something to do</p>

          {/* segmented section rail — doubles as the slider's jump-to */}
          <div className="fw-hrow" style={{ display: "flex", gap: 7, overflowX: "auto", padding: "0 0 12px", WebkitOverflowScrolling: "touch" }}>
            {CARDS.map((c, i) => (
              <button key={c.key} onClick={() => sGoTo(i)} style={{
                flex: "none", background: i === sActive ? c.accent : "transparent", color: i === sActive ? T.paper : T.muted,
                border: `1px solid ${i === sActive ? c.accent : T.paperDeep}`, borderRadius: 999, padding: "6px 13px",
                fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6,
              }}><c.Icon size={13} /> {c.section}</button>
            ))}
          </div>

          {/* the single horizontal slider (Journal geometry: CARD_W 365 · GAP 14 · peek) */}
          <div ref={sTrackRef} id="t-section-track" className="fw-hrow"
            onScroll={(e) => { if (programScroll.current) return; const i = Math.round(e.currentTarget.scrollLeft / (CARD_W + GAP)); setSActive(Math.max(0, Math.min(sLast, i))); }}
            style={{ display: "flex", gap: GAP, overflowX: "auto", scrollSnapType: "x mandatory", padding: "0 0 4px", WebkitOverflowScrolling: "touch", margin: "0 -2px" }}>
            {CARDS.map((c, i) => (
              <TodayCard key={c.key} card={c} uid={uid} cycle={cycle} onSheet={openSheet} onTend={feedGarden}
                artwork={showArtwork && Math.abs(i - sActive) <= 1} routeActive={verifiedActive} />
            ))}
            <div style={{ flex: `0 0 ${Math.max(0, COL - CARD_W - 36)}px` }} aria-hidden />
          </div>

          {/* prev / dots / next */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 14, padding: "12px 0 0" }}>
            <button onClick={() => sGoTo(sActive - 1)} disabled={sActive === 0} aria-label="Previous section" style={sNavBtn(sActive === 0)}><ChevronLeft size={18} /></button>
            <div style={{ display: "flex", gap: 7 }}>
              {CARDS.map((c, i) => (
                <button key={c.key} onClick={() => sGoTo(i)} aria-label={c.section} style={{ width: i === sActive ? 18 : 7, height: 7, borderRadius: 999, border: "none", padding: 0, background: i === sActive ? c.accent : T.paperDeep, cursor: "pointer", transition: "width .2s" }} />
              ))}
            </div>
            <button onClick={() => sGoTo(sActive + 1)} disabled={sActive === sLast} aria-label="Next section" style={sNavBtn(sActive === sLast)}><ChevronRight size={18} /></button>
          </div>
        </div>

        <FleuronDivider color={T.gold} my={20} />

        {/* (5) CROSS-APP SMART SUGGESTIONS */}
        <div id="t-noticed" style={{ scrollMarginTop: 60 }}>
          <Script size={30} color={T.ink} style={{ display: "block", lineHeight: 1.1 }}>A few things I noticed</Script>
          <p style={{ fontFamily: UI, fontSize: 13, color: T.muted, margin: "2px 0 10px" }}>gentle, tuned to your {PHASE_LABEL[phase] ? PHASE_LABEL[phase].toLowerCase() : ""} phase · slide to see more</p>
          <div style={{ display: "flex", gap: 12, overflowX: "auto", scrollSnapType: "x mandatory", scrollbarWidth: "none", paddingBottom: 6 }}>
            {SUGGESTIONS.map((g, i) => { const Gi = g.Icon; return (
              <a key={i} href={g.href} style={{ position: "relative", overflow: "hidden", flex: "0 0 80%", scrollSnapAlign: "start", textDecoration: "none", background: `linear-gradient(165deg, ${T.paperHi} 0%, ${g.accent}14 100%)`, border: `1px solid ${T.paperDeep}`, borderLeft: `3px solid ${g.accent}`, borderRadius: 16, padding: "16px 16px", minHeight: 132, boxShadow: "0 8px 22px rgba(58,48,32,0.07)", boxSizing: "border-box", display: "flex", flexDirection: "column" }}>
                <Frame4 variant="sprig" color={g.accent} size={42} opacity={0.55} />
                <span style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 8 }}>{ICON_DISC(Gi, g.accent)}<span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: g.accent }}>For you</span></span>
                <span style={{ position: "relative", fontFamily: SERIF, fontSize: 17, color: T.ink, lineHeight: 1.5, margin: "11px 0 auto", ...CLAMP3 }}>{g.text}</span>
                <span style={{ position: "relative", fontFamily: UI, fontSize: 13, fontWeight: 700, color: g.accent, display: "inline-flex", alignItems: "center", gap: 3, marginTop: 10 }}>have a look <ChevronRight size={14} /></span>
              </a>
            ); })}
          </div>
        </div>

        {/* closing sign-off — framed + a meaning-bloom (no 2nd heart; §3 keeps one heart, in the hero) */}
        <div style={{ position: "relative", overflow: "hidden", marginTop: 24, background: `linear-gradient(165deg, ${T.paperHi} 0%, ${T.gold}10 100%)`, border: `1px solid ${T.paperDeep}`, borderRadius: 18, padding: "20px 20px 18px", textAlign: "center", boxShadow: "0 4px 20px rgba(58,44,26,0.10)" }}>
          <Frame4 variant="carved" color={T.gold} size={50} opacity={0.6} />
          <div style={{ position: "relative" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 6 }}><FlowerGlyph variant="camellia" size={30} color={cwOf("gold").petal} color2={cwOf("gold").tip} idx="close" /></div>
            <Hand size={16} color={T.inkSoft} style={{ display: "block", lineHeight: 1.5, maxWidth: 320, margin: "0 auto" }}>Calm by default. Everything's here when you want it, and nothing's owed.</Hand>
          </div>
        </div>
      </div>

      {verifiedActive && sheet && <ActionSheet key={sheet} sheetKey={sheet} uid={uid} cycle={cycle} opener={sheetOpener.current}
        onClose={() => setSheet(null)} onSaved={feedGarden} />}
      {verifiedActive && jumpOpen && <JumpSheet items={JUMP_ITEMS} onPick={onJump} onClose={() => setJumpOpen(false)} />}
      {verifiedActive && calOpen && <LazyTool loader={loadTodayCalendar} name="calendar"
        close={() => { calendarReturn.current = null; setCalOpen(false); }}
        launch={calendarReturn.current} profile={profile} cycle={cycle} uid={uid}
        onOpenCycle={rememberCycle} restore={calendarReturn.current}
        onClose={() => { calendarReturn.current = null; setCalOpen(false); }} />}
      {ceremony && verifiedActive && <FirstOpenCeremony cForm={cForm} cAccent={cAccent} cName={cName} growStage={growStage} onSkip={() => setCeremony(false)} />}
    </div>
    </TodaySession.Provider>
  );
}

// ── helpers for name + date ──────────────────────────────────────────────────────────────────────
function profileName(profile, me) {
  // display_name is the field UserProfile actually has — this checked first_name /
  // preferred_name / name (none of which exist on the schema) and then fell through to a
  // `me` that the call site was passing as null, so the greeting was permanently nameless.
  // displayFirstName owns the order + the handle guard for the whole app.
  const shared = displayFirstName(me, profile);
  if (shared) return shared;
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  // last resort: the email local-part, minus any digits/handle tail
  const fromEmail = me?.email ? String(me.email).split("@")[0].replace(/[._\-0-9].*$/, "") : "";
  return fromEmail && fromEmail.length <= 18 ? cap(fromEmail) : "";
}
function longDate() {
  try { return new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }); }
  catch { return "Today"; }
}

// ── (3) First-open ceremony — a one-time, calm "bloom grows" welcome ───────────────────────────────
function FirstOpenCeremony({ cForm, cAccent, cName, growStage, onSkip }) {
  useScrollLock(true);
  return (
    <div onClick={onSkip} role="dialog" aria-label="Welcome"
      style={{ position: "fixed", inset: 0, zIndex: 300, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, ...CLEAN_BG, animation: "fwScrimIn .4s ease both" }}>
      <div style={{ transition: "transform .5s ease" }}>
        <Bloom form={cForm} stageIdx={growStage} color={cAccent} accent={T.gold} bright size={210} />
      </div>
      <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
        <Heart size={14} />
        <Script size={34} color={C.ink} carve={false} style={{ textShadow: "none" }}>Meet {cName}</Script>
      </div>
      <Hand size={17} color={C.slate} carve={false} style={{ textAlign: "center", maxWidth: 300, lineHeight: 1.5 }}>She grows from everything you already do — a line, a meal, a kept evening. Rest is part of it.</Hand>
      <button onClick={onSkip} style={{ marginTop: 8, minHeight: 44, background: C.surface, border: `1px solid ${C.hair}`, borderRadius: 999, padding: "7px 16px", fontFamily: UI, fontSize: 13, fontWeight: 700, color: C.ink, cursor: "pointer" }}>Begin</button>
    </div>
  );
}

// ── In-place action sheet — logging happens ON Today + WRITES for real (guarded, fail-open) ────────
const SHEETS = {
  line:    { eyebrow: "Journal", accent: "#A8893F", title: "Leave a line", kind: "text", placeholder: "A line is plenty…", cta: "Keep it", full: "/Journal", done: "Kept. Your companion felt that." },
  meal:    { eyebrow: "Nutrition", accent: "#8FAF8F", title: "Log a meal", kind: "meal", cta: "Log it", full: "/Nutrition", done: "Logged. Your companion felt that." },
  water:   { eyebrow: "Nutrition", accent: "#8FAF8F", title: "A glass of water", kind: "water", cta: "Add water", full: "/Nutrition", done: "Noted — thank you for the water." },
  symptom: { eyebrow: "Cycle & Health", accent: "#8E6E8E", title: "Note a symptom", kind: "chips", chips: ["Cramps", "Low mood", "Tired", "Headache", "Tender", "Bloated", "Calm"], cta: "Save the note", full: "/Health", done: "Noted, gently. Your companion felt that." },
  practice:{ eyebrow: "Programs", accent: "#8FAF8F", title: "Tonight's practice", prompt: "A 10-minute body-scan to settle.", kind: "begin", cta: "Begin", full: "/ProgramsHub", done: "Begun. Rest is part of it." },
};
async function verifyTodayOwner(uid) {
  if (!uid) throw new Error("Account changed");
  await settingsAccount(uid);
}

function matchesTodayEntry(row, fields) {
  return typeof row?.id === "string" && !!row.id.trim() && loggerReceipt(row) &&
    Object.entries(fields).every(([key, value]) => JSON.stringify(row[key]) === JSON.stringify(value));
}

// Each attempted create keeps its original identity across a timeout, a lost
// response and a multi-symptom retry. Never submit the same draft twice.
async function createTodayEntry(entityName, uid, fields, attempts, active) {
  const key = JSON.stringify([uid, entityName, fields]);
  const entity = base44.entities[entityName];
  let attempt = attempts.get(key);
  if (attempt?.confirmed) return attempt.confirmed;
  await verifyTodayOwner(uid);
  if (!active()) throw new Error("Closed");
  if (!attempt) {
    const created_at = new Date().toISOString();
    attempt = { created_at };
    attempts.set(key, attempt);
    attempt.request = entity.create({ user_id: uid, ...fields, created_at }).then(row => {
      if (typeof row?.id === "string" && row.id.trim() && row.user_id === uid) attempt.id = row.id;
      return row;
    }).catch(() => {
      attempt.failed = true;
      return null;
    });
  }
  const receipt = await bounded(attempt.request, 6000, "Save");
  await verifyTodayOwner(uid);
  if (!active()) throw new Error("Closed");
  if (receipt?.user_id != null && receipt.user_id !== uid) throw new Error("Save unconfirmed");
  if (receipt && !loggerReceipt(receipt) && !attempt.recheck) {
    attempt.recheck = true;
    throw new Error("Save unconfirmed");
  }
  const identity = attempt.id ? { id: attempt.id } : {
    created_at: attempt.created_at,
    ...(entityName === "SymptomLogs" ? { symptom_type: fields.symptom_type } : {}),
  };
  const records = await bounded(entity.filter({ user_id: uid, ...identity }, undefined, 2));
  await verifyTodayOwner(uid);
  if (!active()) throw new Error("Closed");
  if (!Array.isArray(records) || !loggerReceipt(records) || records.length !== 1 ||
      !matchesTodayEntry(records[0], { user_id: uid, ...identity, ...fields })) {
    // A definite rejection with a successful empty read can be retried safely.
    if (attempt.failed && Array.isArray(records) && loggerReceipt(records) && records.length === 0) attempts.delete(key);
    throw new Error("Save unconfirmed");
  }
  attempt.confirmed = records[0];
  return attempt.confirmed;
}

async function doWrite(kind, { uid, text, picked, mealType, note, plannerItem, glasses = 1 }, attempts, active) {
  if (!uid || !active()) throw new Error("Account unavailable");
  const day = todayKey();
  const create = (entity, fields) => createTodayEntry(entity, uid, fields, attempts, active);
  if (kind === "meal") {
    const label = [...picked, text.trim()].filter(Boolean).join(", ");
    if (!label) throw new Error("Missing meal");
    return create("MealLog", { day_key: day, meal_type: mealType.toLowerCase(), method: "text", raw_text: label });
  }
  if (kind === "water") {
    if (!Number.isInteger(glasses) || glasses < 1 || glasses > 8) throw new Error("Invalid amount");
    return create("HydrationLog", { day_key: day, amount_ml: glasses * 250, source: "manual" });
  }
  if (kind === "symptom") {
    const rows = [];
    for (const symptom_type of picked) rows.push(await create("SymptomLogs", { date: day, symptom_type }));
    return rows;
  }
  if (kind === "line") {
    return create("JournalEntries", { session_date: day, text: text.trim(), tags: ["note"], prompt: "From Today", card_type: "free" });
  }
  if (kind === "check" || kind === "practice") {
    let planner;
    if (plannerItem) {
      if (plannerItem.user_id !== uid || !plannerItem.id || plannerItem.date !== day) throw new Error("Plan changed");
      await verifyTodayOwner(uid);
      planner = await changePlannerRow(plannerItem, { is_completed: true }, attempts, active);
      await verifyTodayOwner(uid);
      if (!planner?.is_completed || planner.id !== plannerItem.id || !active()) throw new Error("Plan unconfirmed");
    }
    await create("HabitLogs", {
      date: day, habit_type: note || "Tonight's practice", habit_category: kind === "practice" ? "mindfulness" : "other", completed: true,
    });
    return planner;
  }
  throw new Error("Unknown entry");
}

function useTodayWrite(uid, onSaved, scope) {
  const session = useContext(TodaySession);
  const [operation] = useState(() => session.pending.get(scope) || { attempts: new Map() });
  const [status, setStatus] = useState(operation.status || "ready");
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, [uid]);
  const save = async (kind, values) => {
    if (operation.busy || status === "saved" || !session.active()) return false;
    operation.busy = true;
    operation.draft = values;
    session.pending.set(scope, operation);
    setStatus("saving");
    const active = () => mounted.current && session.active();
    let confirmed = false;
    try {
      const result = await doWrite(kind, { ...values, uid }, operation.attempts, active);
      if (!active()) return false;
      await verifyTodayOwner(uid);
      if (!active()) return false;
      confirmed = true;
      await onSaved?.(kind === "check" ? result : null, values.note, active);
      if (!active()) return false;
      await session.record(kind, result, active);
      if (!active()) return false;
      operation.attempts.clear();
      session.pending.delete(scope);
      setStatus(kind === "water" && !onSaved ? "ready" : "saved");
      return true;
    } catch {
      operation.status = confirmed ? "garden" : "failed";
      if (active()) setStatus(operation.status);
      return false;
    } finally {
      operation.busy = false;
      if (mounted.current && !active()) setStatus("failed");
    }
  };
  const remember = values => {
    if (status === "saved" || operation.busy || operation.attempts.size) return;
    operation.draft = values;
    if (values) session.pending.set(scope, operation);
    else session.pending.delete(scope);
  };
  return { save, status, draft: operation.draft, remember, busy: status === "saving", expired: session.expired,
    locked: session.expired || status === "saving" || operation.attempts.size > 0 };
}

function DayChanged() {
  const { openToday, day } = useContext(TodaySession);
  return <p role="alert">A new day has started. Your draft belongs to {format(new Date(day + "T12:00:00"), "d MMMM yyyy")}.{" "}
    <button type="button" style={{ minHeight: 44 }} onClick={openToday}>Open today and discard this draft</button>
  </p>;
}

function SaveFeedback({ status }) {
  if (status === "garden") return <p role="alert">Your entry is saved. We couldn’t confirm the garden update. Try again to tend your garden.</p>;
  if (status === "failed") return <p role="alert">We couldn’t confirm this save. Please try again.</p>;
  if (status === "saving") return <p role="status">Saving…</p>;
  return null;
}

// Today's cached page can be hidden or animated while its sheet is open.
// A viewport portal keeps the sheet's focus and scroll boundary independent.
function TodaySheet({ title, onClose, children, nested, suspended = false, height = "86dvh", restoreCycle, returnTarget }) {
  useScrollLock(true);
  const opener = useRef(returnTarget || restoreCycle?.opener || document.activeElement);
  const panel = useRef(null);

  return <Dialog.Root open={!suspended} onOpenChange={open => { if (!open && !suspended) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Content className="fw-clean fw-scrim-anim" aria-describedby={undefined}
        onOpenAutoFocus={event => {
          if (!restoreCycle) return;
          const target = panel.current?.querySelector('a[href="/Track?focus=cycle"]');
          if (target) {
            event.preventDefault();
            target.focus();
          }
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (!suspended && opener.current?.isConnected) opener.current.focus({ preventScroll: true });
        }}
        onEscapeKeyDown={event => { if (nested) event.preventDefault(); }}
        onClick={event => { if (event.target === event.currentTarget) onClose(); }}
        style={{ position: "fixed", inset: 0, zIndex: 220, display: "flex", alignItems: "flex-end", justifyContent: "center", background: "rgba(25,21,16,0.38)", animation: "fwScrimIn .22s ease both" }}>
        <Dialog.Title className="sr-only">{title}</Dialog.Title>
        <div ref={panel} inert={nested ? "" : undefined} className="fw-sheet-anim fw-sheet-safe"
          style={{ ...CLEAN_BG, color: C.ink, width: "100%", maxWidth: 460, borderRadius: "22px 22px 0 0", padding: "18px", maxHeight: height, overflowY: "auto", overscrollBehavior: "contain", boxShadow: CLEAN_SHADOW, animation: "fwSheetIn .3s ease both" }}>
          {children}
        </div>
        {nested}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

const sheetCloseStyle = {
  background: C.surface, border: `1px solid ${C.hair}`, borderRadius: "50%",
  cursor: "pointer", color: C.ink, width: 44, height: 44, display: "grid", placeItems: "center",
};

// Keep the sheet and its draft open until the save and companion are confirmed.
function ActionSheet({ sheetKey, uid, cycle, onClose, onSaved, opener }) {
  const cfg = SHEETS[sheetKey] || SHEETS.line;
  const { expired, hasMeals } = useContext(TodaySession);
  const { save, status, busy, locked, draft, remember } = useTodayWrite(uid, onSaved, sheetKey);
  const [text, setText] = useState(draft?.text || "");
  const [picked, setPicked] = useState(draft?.picked || []);
  const [glasses, setGlasses] = useState(draft?.glasses || 1);
  const [mealType, setMealType] = useState(() => draft?.mealType || (hasMeals ? inferMealTypeFromTime() : "breakfast"));
  useLayoutEffect(() => {
    remember(text || picked.length ? { text, picked, mealType } : null);
  }, [text, picked, mealType]);
  const saved = status === "saved";
  const closeTimer = useRef(null);
  useEffect(() => () => clearTimeout(closeTimer.current), []);
  const canSave = !expired && !saved && !busy && (cfg.kind === "text" ? text.trim().length > 0 : cfg.kind === "chips" ? picked.length > 0 : cfg.kind === "meal" ? picked.length > 0 || text.trim().length > 0 : true);
  const submit = async () => {
    if (!canSave) return;
    if (await save(sheetKey, { cycle, text, picked, mealType, glasses })) closeTimer.current = setTimeout(onClose, 1400);
  };
  const toggleChip = (c) => setPicked((p) => p.includes(c) ? p.filter((x) => x !== c) : [...p, c]);
  const inputStyle = { width: "100%", boxSizing: "border-box", background: C.surface, border: `1px solid ${C.hair}`, borderRadius: 11, padding: "12px 13px", resize: "none", fontFamily: SERIF, fontSize: 16, lineHeight: 1.5, color: C.ink, outline: "none" };
  return (
    <TodaySheet title={cfg.title} returnTarget={opener} onClose={() => { if (!busy) onClose(); }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: C.slate }}>{cfg.eyebrow} · on Today</span>
        <button type="button" disabled={busy} onClick={onClose} aria-label="Close" style={sheetCloseStyle}><X size={18} /></button>
      </div>
      <h2 style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 20, fontWeight: 600, color: C.ink, margin: "0 0 12px", lineHeight: 1.2 }}>{cfg.title}</h2>

      {saved ? (
        <div className="fw-fade" style={{ display: "flex", alignItems: "center", gap: 9, padding: "8px 0 4px", animation: "fwFadeUp .3s ease both" }}>
          <span style={{ width: 30, height: 30, borderRadius: 99, background: T.sage, display: "grid", placeItems: "center", flexShrink: 0 }}><Check size={17} color="#fff" strokeWidth={3} /></span>
          <span style={{ fontFamily: SERIF, fontSize: 17, color: C.ink, lineHeight: 1.45 }}>{cfg.done}</span>
        </div>
      ) : (
        <>
          <fieldset disabled={locked} style={{ minWidth: 0, border: 0, padding: 0, margin: 0 }}>
          {cfg.prompt && <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 17, color: C.ink, margin: "0 0 12px", lineHeight: 1.45 }}>{cfg.prompt}</p>}
          {cfg.kind === "text" && <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={600} aria-label={cfg.title} placeholder={cfg.placeholder} style={inputStyle} autoFocus />}
          {cfg.kind === "meal" && (() => {
            const foods = ["Porridge with seeds & berries", "Greek yogurt & honey", "Spinach & lentil salad", "Katsu curry", "Banana"];
            return (
              <>
                <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
                  {["Breakfast", "Lunch", "Dinner", "Snack"].map(label => {
                    const type = label.toLowerCase();
                    const selected = mealType === type;
                    return <button key={type} type="button" aria-pressed={selected} onClick={() => setMealType(type)}
                      style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, minHeight: 44, padding: "7px 13px", borderRadius: 999, cursor: "pointer", border: `1px solid ${selected ? cfg.accent : C.hair}`, background: selected ? cfg.accent : "transparent", color: selected ? C.ink : C.slate }}>{label}</button>;
                  })}
                </div>
                <input value={text} maxLength={600} onChange={event => setText(event.target.value)} aria-label="Meal details"
                  placeholder="Describe your meal…" style={{ ...inputStyle, marginBottom: 12 }} />
                <div style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: C.slate, margin: "0 0 8px" }}>Quick add</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {foods.map(name => { const on = picked.includes(name); return (
                    <button key={name} type="button" aria-pressed={on} onClick={() => toggleChip(name)} style={{ display: "flex", alignItems: "center", gap: 11, textAlign: "left", background: on ? `${cfg.accent}12` : C.surface, border: `1px solid ${on ? cfg.accent : C.hair}`, borderRadius: 12, padding: "11px 13px", cursor: "pointer" }}>
                      <span style={{ flex: 1, fontFamily: SERIF, fontSize: 16, color: C.ink, lineHeight: 1.3 }}>{name}</span>
                      <span style={{ width: 28, height: 28, borderRadius: 99, flexShrink: 0, display: "grid", placeItems: "center", background: on ? cfg.accent : "transparent", border: `1.5px solid ${on ? cfg.accent : C.hair}`, color: C.ink }}>{on ? <Check size={15} strokeWidth={3} /> : <Plus size={15} color={C.slate} />}</span>
                    </button>); })}
                </div>
              </>
            );
          })()}
          {cfg.kind === "water" && (() => {
            const stepBtn = { width: 52, height: 52, borderRadius: 14, border: `1.5px solid ${cfg.accent}`, background: "transparent", color: cfg.accent, display: "grid", placeItems: "center", cursor: "pointer", flexShrink: 0 };
            return (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "4px 0 8px" }}>
                <button type="button" disabled={glasses <= 1} onClick={() => setGlasses((g) => Math.max(1, g - 1))} aria-label="One fewer glass" style={stepBtn}><Minus size={22} strokeWidth={2.5} /></button>
                <span style={{ flex: 1, textAlign: "center", fontFamily: SERIF, fontSize: 18, fontWeight: 600, color: C.ink }}><Droplet size={17} style={{ verticalAlign: "-3px", color: cfg.accent }} /> {glasses} {glasses === 1 ? "glass" : "glasses"} · {glasses * 250} ml</span>
                <button type="button" disabled={glasses >= 8} onClick={() => setGlasses((g) => Math.min(8, g + 1))} aria-label="One more glass" style={stepBtn}><Plus size={22} strokeWidth={2.5} /></button>
              </div>
            );
          })()}
          {cfg.kind === "chips" && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {cfg.chips.map((c) => { const on = picked.includes(c); return <button key={c} type="button" aria-pressed={on} onClick={() => toggleChip(c)} style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, minHeight: 44, padding: "8px 13px", borderRadius: 999, cursor: "pointer", border: `1px solid ${on ? cfg.accent : C.hair}`, background: on ? cfg.accent : "transparent", color: on ? C.ink : C.slate }}>{c}</button>; })}
            </div>
          )}
          {cfg.kind === "begin" && <p style={{ fontFamily: SERIF, fontSize: 16, color: C.ink, margin: 0, lineHeight: 1.5 }}>Find a comfortable spot. When you're ready, we'll move slowly from your toes to the crown of your head.</p>}

          </fieldset>
          {expired ? <DayChanged /> : <SaveFeedback status={status} />}
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 16 }}>
            <button type="button" onClick={submit} disabled={!canSave} style={{ display: "inline-flex", alignItems: "center", gap: 7, background: cfg.accent, color: cfg.accent === C.crimson ? C.surface : C.ink, border: "none", borderRadius: 12, padding: "12px 18px", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: canSave ? "pointer" : "default", opacity: canSave ? 1 : 0.5 }}><Send size={15} /> {cfg.cta}</button>
            {!busy && <Link to={cfg.full} style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, minHeight: 44, color: C.slate, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 3 }}>
              {cfg.kind === "meal" ? "Open Nutrition for Snap, Say, Scan, Search or Recents" : "or open the full page"} <ChevronRight size={14} />
            </Link>}
          </div>
        </>
      )}
    </TodaySheet>
  );
}

// Safe-text styles — wrap + clamp so NOTHING ever bleeds off a card/page at 390px.
const CLAMP2 = { minWidth: 0, overflow: "hidden", overflowWrap: "anywhere", wordBreak: "break-word", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" };
const CLAMP3 = { ...CLAMP2, WebkitLineClamp: 3 };
const CLAMP4 = { ...CLAMP2, WebkitLineClamp: 4 };

// The framed look — the §4.2 corner element in ALL FOUR corners (Halli relaxed §4.4 onto cards).
function Frame4({ variant = "sprig", color, opacity = 0.62, size = 50 }) {
  return <>{["tl", "tr", "br", "bl"].map((c) => <CardCorner key={c} variant={variant} color={color} corner={c} size={size} opacity={opacity} />)}</>;
}
function sNavBtn(disabled) {
  return { width: 34, height: 34, borderRadius: 999, border: `1px solid ${T.paperDeep}`, background: disabled ? "transparent" : T.paperHi, color: disabled ? T.paperDeep : T.muted, display: "grid", placeItems: "center", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1 };
}

// ── (8) THE PER-SECTION CARD — the approved Option-2 card (Journal slider size, CARD_W 365) carrying
//    a REAL synthesis of the user's own data + an INLINE action. ─────────────────────────────────────
function TodayCard({ card, uid, cycle, onSheet, onTend, routeActive, artwork }) {
  const a = card.accent;
  return (
    <section style={{
      scrollSnapAlign: "center", flex: `0 0 ${CARD_W}px`, width: CARD_W,
      position: "relative", overflow: "hidden",
      background: `linear-gradient(165deg, ${T.paperHi} 0%, ${a}14 100%)`,
      border: `1px solid ${T.paperDeep}`, borderLeft: `4px solid ${a}`, borderRadius: 20,
      padding: 20, display: "flex", flexDirection: "column", minHeight: 470,
      boxShadow: "0 4px 20px rgba(58,44,26,0.12), 0 1px 4px rgba(58,44,26,0.08)",
    }}>
      {artwork && <Frame4 variant="sprig" color={a} size={46} opacity={0.6} />}
      <div style={{ position: "relative", zIndex: 1, display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 12 }}>
          {ICON_DISC(card.Icon, a)}
          <Eyebrow color={a}>{card.tag || card.section}</Eyebrow>
          <span style={{ marginLeft: "auto", width: 30, minHeight: 30 }}>
            {artwork && <FlowerGlyph variant={card.flower || "camellia"} size={30} color={a} idx={`mb-${card.key}`} />}
          </span>
        </div>
        {card.visual && <div style={{ display: "flex", justifyContent: "center", margin: "2px 0 10px" }}>{card.visual}</div>}
        {card.bloom && (
          <div style={{ display: "flex", justifyContent: "center", margin: "0 0 6px", minHeight: Math.round(104 * 1.05) }}>
            {artwork && <TodayBloom form={card.bloom.form} color={card.bloom.color} color2={lighten(card.bloom.color, 0.34)} accent={T.gold} size={104} animate soft idx={`sb-${card.key}`} />}
          </div>
        )}
        <h3 style={{ fontFamily: SERIF, fontSize: 20, fontWeight: 600, color: T.ink, margin: "0 0 8px", lineHeight: 1.3, ...CLAMP3 }}>{card.hook}</h3>
        <p style={{ fontFamily: SERIF, fontSize: 16, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px", ...CLAMP4 }}>{card.line}</p>
        {card.inset && (
          <div style={{ marginBottom: 12, background: T.paper, border: `1px solid ${T.paperDeep}`, borderRadius: 11, padding: "9px 12px" }}>
            <div style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: a, marginBottom: 3 }}>{card.inset.eyebrow}</div>
            <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 15, color: T.inkSoft, margin: 0, lineHeight: 1.4, ...CLAMP2 }}>“{card.inset.quote}”</p>
          </div>
        )}
        <div style={{ marginTop: "auto", paddingTop: 6 }}>
          {card.key === "community" ? (
            <TodayCommunityActions view={card.view} routeActive={routeActive} owner={uid} />
          ) : (
            <>
              <InlineAction key={JSON.stringify([uid, card.action.type, card.action.plannerItem?.id])} action={card.action} accent={a} uid={uid} cycle={cycle} onSheet={onSheet} onTend={onTend} routeActive={routeActive} />
              <Link to={card.open.href} style={{ display: "inline-flex", alignItems: "center", gap: 4, marginTop: 12, fontFamily: UI, fontSize: 13, fontWeight: 700, color: T.muted, textDecoration: "none" }}>
                {card.open.label} <ChevronRight size={14} />
              </Link>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

export function TodayCommunityActions({ view, routeActive, owner }) {
  const { key } = useLocation();
  const returning = useRef(null);
  const links = useRef(null);
  useLayoutEffect(() => {
    if (!routeActive || !returning.current) return;
    const from = returning.current;
    returning.current = null;
    if (from.key !== key || from.owner !== owner) return;
    const link = links.current?.querySelector('[data-community-view="' + from.view + '"]');
    const track = link?.closest("#t-section-track");
    if (track) track.scrollLeft = from.scrollLeft;
    link?.focus({ preventScroll: true });
  }, [key, routeActive, owner]);

  function remember(event) {
    if (event.defaultPrevented || event.button || event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return;
    const link = event.currentTarget;
    returning.current = { owner, key, view: link.dataset.communityView, scrollLeft: link.closest("#t-section-track")?.scrollLeft };
  }

  const alternate = view === "qotd" ? "echo" : "qotd";
  return (
    <div ref={links} className="flex flex-col items-start gap-1">
      {[view, alternate, "home"].map(destination => {
        const primary = destination === view;
        const label = destination === "qotd" ? "Answer today’s question" : destination === "echo" ? "Leave an echo" : "Open Community";
        return (
          <Link key={destination} data-community-view={destination} onClick={remember}
            to={destination === "home" ? "/Community" : "/Community?view=" + destination}
            state={{ fromToday: true }} style={primary ? { ...inlineBtn(C.crimson), minHeight: 44 } :
              { color: C.ink, fontFamily: UI, fontSize: 14, display: "inline-flex", alignItems: "center", gap: 4, minHeight: 44 }}>
            {label} <ChevronRight size={15} aria-hidden />
          </Link>
        );
      })}
    </div>
  );
}

// ── inline actions — the card DOES the thing right here ─────────────────────────────────────────────
function inlineBtn(accent, disabled) {
  return { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%", boxSizing: "border-box", background: accent, color: "#fff", border: "none", borderRadius: 12, padding: "13px 16px", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.55 : 1, textDecoration: "none" };
}
function InlineAction({ action, accent, uid, cycle, onSheet, onTend, routeActive }) {
  const { type } = action || {};
  if (type === "deeplink") {
    if (action.internal) return <TodaySectionLink action={action} accent={accent} owner={uid} routeActive={routeActive} />;
    const Icon = action.Icon || ChevronRight;
    return <a href={action.href} style={inlineBtn(accent)}><Icon size={15} /> {action.label}</a>;
  }
  if (type === "sheet") { const A = action.Icon || Plus; return <button onClick={event => onSheet(action.sheet, event.currentTarget)} style={inlineBtn(accent)}><A size={15} /> {action.label}</button>; }
  if (type === "audio") return <AudioAction key={action.id} action={action} accent={accent} />;
  if (type === "water") return <WaterAction action={action} accent={accent} uid={uid} />;
  if (type === "check") return <CheckAction action={action} accent={accent} uid={uid} onTend={onTend} />;
  if (type === "compose") return <ComposeAction action={action} accent={accent} uid={uid} cycle={cycle} onTend={onTend} />;
  if (type === "chips") return <ChipsAction action={action} accent={accent} uid={uid} onTend={onTend} />;
  return null;
}
export function TodayStoryLink(props) {
  return <TodaySectionLink {...props} story />;
}

function TodaySectionLink({ action, accent, owner, routeActive, story = action.dailyStory }) {
  const { key } = useLocation();
  const opener = useRef(null);
  const returning = useRef(null);
  const Icon = action.Icon || Feather;
  useLayoutEffect(() => {
    if (!routeActive || !returning.current) return;
    const source = returning.current;
    returning.current = null;
    if (source.key !== key || source.owner !== owner || source.href !== action.href) return;
    const track = opener.current?.closest("#t-section-track");
    if (track) track.scrollLeft = source.left;
    opener.current?.focus({ preventScroll: true });
  }, [key, owner, routeActive, action.href]);
  function remember(event) {
    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    returning.current = { key, owner, href: action.href, left: event.currentTarget.closest("#t-section-track")?.scrollLeft || 0 };
  }
  return <Link ref={opener} onClick={remember} to={action.href} state={story ? { fromTodayStory: true } : undefined}
    style={inlineBtn(accent)}><Icon size={15} /> {action.label}</Link>;
}

function AudioAction({ action, accent }) {
  const ref = useRef(null); const playRef = useRef(null); const fallbackRef = useRef(null); const restoreFocus = useRef(false);
  const requested = useRef(false);
  const [playing, setPlaying] = useState(false); const [err, setErr] = useState(false);
  const fail = () => {
    if (!requested.current) return;
    requested.current = false;
    restoreFocus.current = document.activeElement === playRef.current;
    setErr(true);
  };
  useEffect(() => {
    if (!err || !fallbackRef.current) return;
    const { top, bottom, left, right } = fallbackRef.current.getBoundingClientRect();
    if (bottom <= 0 || top >= window.innerHeight || right <= 0 || left >= window.innerWidth) return;
    if (restoreFocus.current) { fallbackRef.current.focus({preventScroll:true}); restoreFocus.current = false; }
    const clearOfNav = window.innerHeight - 108;
    if (bottom > clearOfNav) window.scrollBy({top:bottom - clearOfNav + 8,behavior:"auto"});
  }, [err]);
  const toggle = () => {
    const el = ref.current;
    if (!el) return;
    if (el.paused) {
      playRef.current?.focus({ preventScroll: true });
      requested.current = true;
      if (!el.getAttribute("src")) el.src = action.url;
      el.play().then(() => { if (requested.current) setPlaying(true); }).catch(fail);
    } else {
      requested.current = false;
      el.pause();
      setPlaying(false);
    }
  };
  if (err || !action.url) return (
    <div>
      <Link ref={fallbackRef} to={action.href} style={{...inlineBtn(accent),color:T.ink}}><Headphones size={15} /> Open episode</Link>
      {err && <p role="status" style={{ fontFamily: UI, fontSize: 12, color: T.muted, margin: "7px 0 0" }}>This clip won{"'"}t stream here. Open its episode page for more.</p>}
    </div>
  );
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, background: C.surface, border: `1px solid ${C.hair}`, borderRadius: 12, padding: "11px 13px" }}>
      <button ref={playRef} onClick={toggle} aria-label={playing ? "Pause" : "Play"} style={{ flexShrink: 0, width: 46, height: 46, borderRadius: 999, background: accent, color: T.ink, border: "none", display: "grid", placeItems: "center", cursor: "pointer" }}>
        {playing ? <Pause size={20} /> : <Play size={20} style={{ marginLeft: 2 }} />}
      </button>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, color: C.slate, letterSpacing: "0.04em" }}>{playing ? "Playing — right here" : "Play inline"}</div>
        <div style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, ...CLAMP2 }}>{clip(action.title, 40)}</div>
      </div>
      <audio ref={ref} preload="none" onEnded={() => { requested.current = false; setPlaying(false); }} onError={fail} />
    </div>
  );
}
function WaterAction({ action, accent, uid }) {
  const [adjustment, setAdjustment] = useState(0);
  const glasses = Math.max(0, action.startGlasses + adjustment);
  const { save, status, busy: saving, expired } = useTodayWrite(uid, null, "water");
  const busy = saving || expired;
  const add = async () => {
    if (glasses < action.targetGlasses) await save("water", {});
  };
  return (
    <><div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, background: T.paper, border: `1px solid ${T.paperDeep}`, borderLeft: `3px solid ${accent}`, borderRadius: 12, padding: "10px 13px" }}>
      <button onClick={() => setAdjustment(value => value - 1)} aria-label="One fewer" disabled={busy || glasses === 0} style={{ width: 44, height: 44, borderRadius: 12, border: `1.5px solid ${accent}`, background: "transparent", color: accent, display: "grid", placeItems: "center", cursor: "pointer", flexShrink: 0 }}><Minus size={20} strokeWidth={2.5} /></button>
      <span style={{ flex: 1, textAlign: "center", fontFamily: SERIF, fontSize: 17, fontWeight: 600, color: T.ink }}><Droplet size={16} style={{ verticalAlign: "-3px", color: accent }} /> {glasses} of {action.targetGlasses} glasses</span>
      <button onClick={add} aria-label="Add a glass" disabled={busy || glasses >= action.targetGlasses} style={{ width: 44, height: 44, borderRadius: 12, border: "none", background: accent, color: "#fff", display: "grid", placeItems: "center", cursor: "pointer", flexShrink: 0 }}><Plus size={20} strokeWidth={2.5} /></button>
    </div>
    <p style={{ fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: T.ink, margin: "6px 0 0" }}>
      Minus adjusts this display only. Saved drinks stay in Nutrition.
    </p>
    <SaveFeedback status={status} /></>
  );
}
function CheckAction({ action, accent, uid, onTend }) {
  const A = action.Icon || Check;
  const { save, status, busy: saving, expired } = useTodayWrite(uid, onTend, action.plannerItem?.id || action.note);
  const busy = saving || expired;
  if (status === "saved") return <DoneRow accent={accent} label={action.doneLabel || "Done."} />;
  return <>
    <button onClick={() => save("check", action)} disabled={busy} style={inlineBtn(accent, busy)}><A size={15} /> {action.label}</button>
    <SaveFeedback status={status} />
  </>;
}
function ComposeAction({ action, accent, uid, cycle, onTend }) {
  const { save, status, busy, locked, draft, remember, expired } = useTodayWrite(uid, onTend, "inline-line");
  const [text, setText] = useState(draft?.text || "");
  useLayoutEffect(() => { remember(text ? { text } : null); }, [text]);
  const A = action.Icon || Send;
  const can = text.trim().length > 0 && !busy && !expired;
  const post = () => { if (can) save(action.kind, { cycle, text, note: "Left a line from Today" }); };
  if (status === "saved") return <DoneRow accent={accent} label={action.doneLabel || "Kept."} />;
  return (
    <div>
      <textarea disabled={locked && !expired} readOnly={expired} value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={600} placeholder={action.placeholder}
        style={{ width: "100%", boxSizing: "border-box", background: T.paper, border: `1px solid ${T.paperDeep}`, borderRadius: 11, padding: "11px 13px", resize: "none", fontFamily: SERIF, fontSize: 16, lineHeight: 1.5, color: T.ink, outline: "none", marginBottom: 10 }} />
      <SaveFeedback status={status} />
      <button onClick={post} disabled={!can} style={inlineBtn(accent, !can)}><A size={15} /> {action.label}</button>
    </div>
  );
}
function ChipsAction({ action, accent, uid, onTend }) {
  const { save, status, busy: saving, expired, locked, draft, remember } = useTodayWrite(uid, onTend, "inline-symptom");
  const busy = saving || expired;
  const [picked, setPicked] = useState(draft?.picked || []);
  useLayoutEffect(() => { remember(picked.length ? { picked } : null); }, [picked]);
  const toggle = (c) => setPicked((p) => p.includes(c) ? p.filter((x) => x !== c) : [...p, c]);
  if (status === "saved") return <DoneRow accent={accent} label={action.doneLabel || "Noted, gently."} />;
  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 11 }}>
        {action.chips.map((c) => { const on = picked.includes(c); return (
          <button key={c} disabled={locked} aria-pressed={on} onClick={() => toggle(c)} style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, minHeight: 44, padding: "8px 13px", borderRadius: 999, cursor: "pointer", border: `1px solid ${on ? accent : T.paperDeep}`, background: on ? accent : "transparent", color: on ? "#fff" : T.muted }}>{c}</button>
        ); })}
      </div>
      <SaveFeedback status={status} />
      <button onClick={() => save("symptom", { picked, note: "Noted a symptom from Today" })} disabled={!picked.length || busy} style={inlineBtn(accent, !picked.length || busy)}><Stethoscope size={15} /> {action.label}</button>
    </div>
  );
}
function DoneRow({ accent, label }) {
  return (
    <div className="fw-fade" style={{ display: "flex", alignItems: "center", gap: 10, background: T.paper, border: `1px solid ${T.paperDeep}`, borderLeft: `3px solid ${accent}`, borderRadius: 12, padding: "12px 13px", animation: "fwFadeUp .3s ease both" }}>
      <span style={{ width: 30, height: 30, borderRadius: 99, background: accent, display: "grid", placeItems: "center", flexShrink: 0 }}><Check size={17} color="#fff" strokeWidth={3} /></span>
      <span style={{ fontFamily: SERIF, fontSize: 16, color: T.ink, lineHeight: 1.4 }}>{label}</span>
    </div>
  );
}

// ── the central JUMP-TO switcher — the canonical bottom-sheet (JournalHubSheet pattern). Lists the
//    SAME app sections as the per-section slider (each lands on its real card) + the two page areas. ──
function JumpSheet({ items, onPick, onClose }) {
  return (
    <TodaySheet title="Jump to" onClose={onClose}>
      <div style={{ width: 40, height: 4, borderRadius: 999, background: C.hair, margin: "0 auto 12px" }} />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <Script size={30} color={C.ink} carve={false} style={{ textShadow: "none" }}>Jump to</Script>
        <button onClick={onClose} aria-label="Close" style={sheetCloseStyle}><X size={18} /></button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
        {items.map((it, i) => (
          <button key={it.kind === "section" ? `s-${it.index}` : (it.id || `k-${i}`)} onClick={() => onPick(it)}
            style={{ display: "flex", alignItems: "center", gap: 11, textAlign: "left", minWidth: 0, background: C.surface, border: `1px solid ${C.hair}`, borderRadius: 14, padding: "12px 13px", cursor: "pointer" }}>
            {ICON_DISC(it.Icon, it.accent || T.gold, true)}
            <span style={{ minWidth: 0 }}>
              <span style={{ display: "block", fontFamily: SERIF, fontSize: 16, fontWeight: 600, color: C.ink, lineHeight: 1.2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{it.label}</span>
              <span style={{ display: "block", fontFamily: UI, fontSize: 12, color: C.slate, marginTop: 1, lineHeight: 1.35 }}>{it.sub}</span>
            </span>
          </button>
        ))}
      </div>
    </TodaySheet>
  );
}

// ── (7) UNIFIED CALENDAR — REUSES the Planner page's cycle calendar (MonthRibbon) in a bottom sheet;
// tapping a day opens the shared Day-Actions sheet; "Plan this day" opens the shared hour-by-hour
// Planner day view. One calendar + day view across Today and Planner (not two designs).
function TodayCalendarSheet({ profile, cycle, uid, onClose, onOpenCycle, restore, MonthRibbon, PlannerDayView, DayActionsSheet }) {
  const opener = useRef(restore?.opener || document.activeElement);
  const [dayActions, setDayActions] = useState(null);   // dateISO → the day-actions sheet
  const [planDay, setPlanDay] = useState(null);          // dateISO → the hour-by-hour day view
  const selectedDate = useRef(null);
  const activeDay = planDay || dayActions;
  useEffect(() => {
    if (activeDay || !selectedDate.current) return;
    const frame = requestAnimationFrame(() => {
      document.querySelector(`[data-calendar-day="${selectedDate.current}"]`)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [activeDay]);
  // The global logger is a sibling portal. Release the calendar's modal focus
  // while it is open, retaining the selected date and the control that opened it.
  const logger = useSyncExternalStore(subscribeLoggerState, getLoggerState);
  const suspended = logger.open && logger.ctx?.scope === "today-calendar";
  const returnTarget = useRef(null);
  const [scheduleTarget, setScheduleTarget] = useState(null);
  useEffect(() => {
    if (suspended) {
      returnTarget.current = { type: logger.type, time: logger.ctx.time };
      setScheduleTarget(null);
      return;
    }
    if (!returnTarget.current) return;
    const { type, time } = returnTarget.current;
    if (logger.savedEvent?.date) selectedDate.current = logger.savedEvent.date;
    returnTarget.current = null;
    const hour = time && Number(time.split(":")[0]);
    if (planDay) {
      const saved = logger.savedEvent;
      if (saved?.date) setPlanDay(saved.date);
      setScheduleTarget({ hour, blockId: saved?.id });
      return;
    }
    if (logger.savedEvent?.date) setDayActions(logger.savedEvent.date);
    const frame = requestAnimationFrame(() => {
      const action = document.querySelector(`[data-day-action="${type}"]`);
      action?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [suspended, logger, planDay]);
  // ALWAYS render the real Planner calendar grid — MonthRibbon shows a tappable month grid even with no
  // period data (it draws its own faded preview + "Log a period" CTA as the empty state). Never hide the grid.
  const ribbonProfile = {
    last_period_start_date: profile?.last_period_start_date || null,
    cycle_avg_length: profile?.cycle_avg_length || cycle?.cycleLen || 28,
    period_length: profile?.period_length || cycle?.periodLen || 5,
  };
  return (
    <TodaySheet title="Your calendar" onClose={onClose} suspended={suspended} height="92dvh"
      restoreCycle={restore} nested={(dayActions || planDay) && <>
      {dayActions && <DayActionsSheet dateISO={dayActions} cycle={cycle} onPlanDay={() => { setPlanDay(dayActions); setDayActions(null); }} onClose={() => setDayActions(null)} />}
      {planDay && <PlannerDayView dateISO={planDay} userId={uid} returnTarget={scheduleTarget} onClose={() => { setScheduleTarget(null); setPlanDay(null); }} />}
    </>}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <Heart size={15} />
          <Script size={32} color={C.ink} carve={false} style={{ textShadow: "none" }}>Your calendar</Script>
        </div>
        <button onClick={onClose} aria-label="Close" style={sheetCloseStyle}><X size={20} /></button>
      </div>
      <MonthRibbon profile={ribbonProfile} habitLogs={[]}
        initialMonth={selectedDate.current ? new Date(selectedDate.current + "T12:00:00") : restore?.month}
        onOpenCycle={(event, month) => onOpenCycle(event, month, opener.current)}
        onNavigateToToday={iso => { selectedDate.current = iso; setDayActions(iso); }} />
      <p style={{ fontFamily: UI, fontSize: 12, color: C.slate, textAlign: "center", margin: "12px 8px 0", lineHeight: 1.5 }}>Tap any day to plan it or log for it — the same calendar + day view as your Planner.</p>
    </TodaySheet>
  );
}
