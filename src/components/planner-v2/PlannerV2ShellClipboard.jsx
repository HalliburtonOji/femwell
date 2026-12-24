// ─────────────────────────────────────────────────────────────────────────────
// PlannerV2ShellClipboard — the REAL Planner shell, RE-LAID-OUT to the approved
// /PlannerClipboardDemo layout (clipboard boards + nested CardDeck + signature
// top + Today/Cycle toggle + prominent voice-to-plan). This is a full copy of
// PlannerV2Shell: every sub-component, state hook, handler and base44 write is
// IDENTICAL — ONLY the top-level component's return JSX is re-arranged into the
// clipboard spine. The original PlannerV2Shell.jsx stays untouched and is the
// ONE-LINE REVERT (Planner.jsx import) until this variant is verified + flipped.
//
// PlannerV2Shell — production Planner page (mounted by Planner.jsx, was
// originally /Ideas "Unified" demo; promoted to production).
//
// STRUCTURE (one long scrollable page, horizontal swipe rows):
//   · Header (greeting only — no icon buttons)
//   · My Lists chip row
//   · SCHEDULE & CYCLE row — 2 cards. Each is a compact preview that
//     expands to a full overlay (editable schedule + gradient calendar
//     with day-tap detail).
//   · YOUR DAY row — 3 cards (Morning · Afternoon · Evening) the user
//     swipes between. Each shows what's relevant for that time of day.
//   · YOUR BODY TODAY row — Body Today / Smart View / Cycle Zone
//   · MORNING STACK row — Stack / Consistency
//   · RITUALS row — Create-your-own + 3 prebuilt
//   · PLANNING row — Plan a day / Week strip
//   · MIND & INSIGHT row — Intention / Astra
//   · NOURISHMENT row — Meals / Eat for phase
//   · CARE row — Medications / Supplements
//   · TONIGHT row — Reflection / Sleep target
//   · RECORDS row — GP Report
//   · Floating gold + FAB (voice scheduling + 10 manual-add cards)
//
// Brand rule: NO emoji codepoints — all glyphs are Lucide icons.
// ─────────────────────────────────────────────────────────────────────────────

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
// QA Fix 2 (2026-05-24) — GPReportCardSmall navigates to /DoctorExport
// via the router rather than a full-page reload via window.location.
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  Sun, Moon, Zap, Calendar, Activity, X, Plus, ChevronLeft, ChevronRight,
  ChevronDown, ChevronUp, Sparkles, CalendarCheck, Check, Edit3, Trash2,
  Heart, Droplets, Footprints, CircleDot, Pill, BedDouble, FileText, Smile, Mic, Utensils, CalendarClock,
  StickyNote, Stethoscope, ListChecks, ArrowLeft,
  Maximize2, Search as SearchIcon,
} from "lucide-react";
// Real production cycle calendar — same component Planner.jsx mounts on the
// Cycle tab. Imported so the demo doesn't drift from production visuals.
import MonthRibbon from "@/components/planner/cycle/MonthRibbon";
// Universal logger — replaces the demo's inline FAB + Quick Add. The FAB
// is now mounted at the app root, so the demo just calls openLogger() from
// every "+ Add" affordance instead of rendering its own.
import { openLogger, getLoggerState, subscribeLoggerState } from "@/components/UniversalLogger";
import { C as Clean, CLEAN_BG, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { changePlannerRow, checkPlannerOwner, createPlannerRow, readPlannerDay, plannerCycle } from "../planner-elite/plannerDay";
import { withTimeout } from "@/utils/safeEntity";
import { parseISO } from "date-fns";
import { base44 } from "@/api/base44Client";
import { plannerItemToBlock, plannerItemToPlanRow, plannerBlockPatch } from "./plannerItems";
import PlannerSourceLink from "./PlannerSourceLink";
import StageRow from "@/components/planner-v2/StageRows";
import ConditionRow from "@/components/planner-v2/ConditionRows";
import CardStack from "@/components/planner-v2/CardStack";
// Coach-mark tour — kept (feature preserved). Self-guards: with no `data-tour`
// anchors on this re-layout it no-ops (never spotlights nothing, never crashes).
import PlannerTour from "@/components/planner-v2/PlannerTour";
// Brand-P2 lush layer (BRAND_IDENTITY §3 heart · §4 botanicals · §5.3 — Planner char = plum/gold).
import { Heart as BrandHeart } from "@/components/journal/Editorial";
import { FlowerGlyph, floraKeyframes, cwOf } from "@/components/brand/flora";
import AiDisclaimer from "@/components/compliance/AiDisclaimer";
import { computeStreaks } from "@/utils/habitStreaks";
// P1-5 — shared cycle-day derivation. `derivePlannerPhase` is now an
// alias-import of the pure helper so existing call sites keep working;
// the Hero useMemo at line ~525 swaps to the `useCycleDay` hook.
import {
  computeCycleDay as derivePlannerPhase,
  useCycleDay,
} from "@/hooks/useCycleDay";
// P2-4 — Body Today phase chips read PHASE_RECS (movement + rest slices).
import { PHASE_RECS } from "@/data/phaseRecs";
// Phase 3 — new feature components.
// MorningCheckinCard removed from the Planner per Halli 2026-05-23 —
// the app's central check-in surface already covers this need. The
// component file itself stays at src/components/planner/MorningCheckinCard.jsx
// in case we want to mount it elsewhere later.
// ContextualFAB removed from the Planner per Halli 2026-05-23 — the
// global UnifiedTabLogger FAB is the single source of truth for
// logging across the app, so two FABs stacking on the Planner was
// confusing. The component file stays at
// src/components/planner/ContextualFAB.jsx but is no longer imported
// or mounted anywhere.
import PlannerSettingsSheet, {
  loadPlannerSettings,
  DEFAULT_PLANNER_SETTINGS,
  PLANNER_ROW_DEFINITIONS,
} from "@/components/planner/PlannerSettingsSheet";
import RitualBuilder, {
  listRitualsForContext,
  iconFor as ritualIconFor,
} from "@/components/planner/RitualBuilder";
import VoiceScheduler, { VoiceMicButton } from "@/components/planner/VoiceScheduler";
// Sprint 2 S2-2 — JessDailyOpener removed from the Planner. The
// canonical first-open greeting now lives in MorningBriefOverlay
// (Sprint 8) so users don't see two competing daily greetings (and
// don't pay two agent calls for the same one). JessDailyOpener.jsx
// still exists for any historical mount; we just don't mount it here.
import JessPatternNudge from "@/components/jess/JessPatternNudge";
import JessPhasePrep from "@/components/jess/JessPhasePrep";
import JessWeeklySummary from "@/components/jess/JessWeeklySummary";
import JessErrorBoundary from "@/components/jess/JessErrorBoundary";
import { Settings as SettingsIcon } from "lucide-react";

// Layers + X imported separately so the DEV pill below can use them
// without colliding with the demo's existing import list above.
import { Layers as DevLayersIcon, X as DevXIcon } from "lucide-react";

// ── Clipboard re-layout imports (approved /PlannerClipboardDemo layout) ──
// Signature top + clipboard spine + nested CardDeck. All content-agnostic brand
// components — no new backend. CapacityTaxBar is the real cycle component.
import { T as TT, SCRIPT, SERIF, UI as UIFONT, Hand } from "@/components/journal/Editorial";
import { FwFloraHero } from "@/components/brand/PageTop";
import { SummaryCard } from "@/components/brand/Card";
import { ClipboardSlider, Clipboard, CardDeck } from "@/components/brand/ClipboardSlider";
import { RichBloomV2 } from "@/components/brand/flora";
import CapacityTaxBar from "@/components/planner/cycle/CapacityTaxBar";
import {
  CalendarDays as CalDaysIcon, SlidersHorizontal as SlidersIcon, ChevronRight as ChevR2,
} from "lucide-react";
// Tile icons for the faithful clipboard boards (demo's design, real wiring).
import {
  Droplet, Feather, Wind, Brain, Baby, Star, TrendingUp, Salad, ScanLine,
  ShieldCheck, Gauge, Thermometer, FileHeart, BellRing, Sprout,
} from "lucide-react";

// ── Tokens ─────────────────────────────────────────────────────────────────
const C = {
  // Editorial token remap — values now inherit the global design system.
  cream:    "var(--ivory)",
  paper:    "var(--ivory)",
  paperHi:  "var(--surface)",
  surface:  "var(--surface)",
  card:     "var(--surface)",
  espresso: "var(--plum)",
  ink:      "var(--plum)",
  espressoDk:"var(--plum)",
  blush:    "var(--rose-dust)",
  sage:     "var(--sage)",
  muted:    "var(--mauve)",
  border:   "var(--border)",
  gold:     "var(--gold)",
  goldDeep: "#A6862B",
  rose:     "var(--rose-dust)",
  // Phase encodings — literal colours (data/chart strokes), left intact
  // Updated to match the reference cycle calendar image
  pMenstrual:  "#8B2635",
  pFollicular: "#C17B4E",
  pOvulatory:  "#C4933F",
  pLuteal:     "#5B4A8A",
  // Soft pastel tints for hero gradient backgrounds
  softMenstrual:  "#F0D4D8",
  softFollicular: "#EBC9B5",
  softOvulatory:  "#F0E0B0",
  softLuteal:     "#C4B5D4",
  faint:    "rgba(58,44,26,0.10)",
};
const PHASE_LIGHT = {
  menstrual:  C.blush,
  follicular: C.sage,
  ovulatory:  C.gold,
  luteal:     C.muted,
};
const PHASE_DEEP = {
  menstrual:  C.pMenstrual,
  follicular: C.pFollicular,
  ovulatory:  C.pOvulatory,
  luteal:     C.pLuteal,
};

// ── Mock ──────────────────────────────────────────────────────────────────
const profile = { name: "there", phase: null, cycleDay: null, cycleLen: 28 };
const PHASE_SOFT = {
  menstrual:  C.softMenstrual,
  follicular: C.softFollicular,
  ovulatory:  C.softOvulatory,
  luteal:     C.softLuteal,
};

// ── Real-phase derivation ─────────────────────────────────────────────────
// Mirrors Nutrition page's deriveCyclePhase: computes day-in-cycle from
// last_period_start_date + cycle_avg_length, then bucket-classifies into
// menstrual / follicular / ovulatory / luteal. Returns phase + dayInCycle
// + daysUntilPeriod so the phase-keyed copy maps can present cycle-accurate
// content (instead of the original demo's hardcoded luteal strings).
// P1-5: derivation moved to src/hooks/useCycleDay.js. The
// `derivePlannerPhase` symbol is now an alias-import (see top of file)
// pointing at the same algorithm, so every previous call site stays
// behaviourally identical.

// ── Phase-keyed copy ──────────────────────────────────────────────────────
const PHASE_LABEL = {
  menstrual: "Menstrual", follicular: "Follicular",
  ovulatory: "Ovulatory", luteal:     "Luteal",
};
// P1-4 — phase-aware guidance for empty Your Day time-of-day slots.
// Rendered only when the slot's bucket has no habits/tasks/meals/meds.
const PHASE_DAY_TIPS = {
  menstrual: {
    morning:   "Lower the bar this morning — gentler movement is enough.",
    afternoon: "Warm food and a short walk make luteal-week mornings easier.",
    evening:   "Hot water bottle + early bed beats screens tonight.",
  },
  follicular: {
    morning:   "Great time to tackle focused work — your brain is sharpest now.",
    afternoon: "Strength training and new ideas land best in this window.",
    evening:   "Sleep is shorter this week — wind down by 10 to stay rested.",
  },
  ovulatory: {
    morning:   "Lead the meeting, send the bold message — peak window is open.",
    afternoon: "Social plans and big asks fit naturally this afternoon.",
    evening:   "Protect tonight's sleep — your peak energy needs 7–8 hrs.",
  },
  luteal: {
    morning:   "Batch admin tasks now while you've still got steady energy.",
    afternoon: "Pilates, swim or walk — match the pace your body's setting.",
    evening:   "Earlier bed by 30 mins — luteal sleep need is genuinely higher.",
  },
};

const ASTRA_READINGS = {
  menstrual:  { eyebrow: "ASTRA · MENSTRUAL INSIGHT",  title: "Rest is the strategy right now",     body: "Day 1 energy is lowest — warmth, gentle movement and iron-rich food support your body today." },
  follicular: { eyebrow: "ASTRA · FOLLICULAR INSIGHT", title: "Your energy is building",             body: "Oestrogen is rising. A great time to start new habits, social plans and strength work." },
  ovulatory:  { eyebrow: "ASTRA · OVULATORY INSIGHT",  title: "Your peak window is open",            body: "LH surge detected — communication, visibility and high-output work land best right now." },
  luteal:     { eyebrow: "ASTRA · LUTEAL INSIGHT",     title: "Your body is finishing the cycle",    body: "Progesterone is doing the heavy lifting. Magnesium, early bed and warm food make luteal kinder." },
};
const RECOVERY_NOTES = {
  menstrual:  { title: "Sleep is medicine today",         body: "Bed by 10pm protects day 1 & 2 energy. Heat, magnesium and a slow morning matter most." },
  follicular: { title: "Use the energy surge wisely",     body: "Sleep quality improves with oestrogen. Late nights are fine — your body recovers faster now." },
  ovulatory:  { title: "Peak output needs peak recovery", body: "Match your high-output days with 7–8 hrs. Recovery fuels the next follicular sprint." },
  luteal:     { title: "Sleep is the work this week",     body: "Progesterone is doing the heavy lifting. Bed by 10:30 protects tomorrow's mood." },
};
const SMART_VIEW_BULLETS = {
  menstrual:  ["Rest is an active strategy — protect your energy today", "Warm cooked food and iron support replenishment", "Gentle heat, slow movement and early rest"],
  follicular: ["Rising oestrogen means new habits land well — start something", "Higher-intensity workouts and social plans are energetically aligned", "Fresh, lighter foods and hydration support the building phase"],
  ovulatory:  ["Your communication and output capacity is at its peak", "High-protein, anti-inflammatory foods fuel the surge", "Match peak output with adequate recovery tonight"],
  luteal:     ["Lower the activity bar — your body is finishing the cycle", "Magnesium and warm cooked food make luteal kinder", "Bed by 10:30 protects tomorrow's mood"],
};
// CycleZone (chips + subline) derived in component since they reference dayInCycle/daysUntilPeriod.
const phaseChapter = { menstrual: "I", follicular: "II", ovulatory: "III", luteal: "IV" };
const phaseInsights = {
  menstrual:  { title: "A week to soften", body: "Your body is doing important work. Lower the bar, lower the lights, and let this week be small." },
  follicular: { title: "Your spring has arrived", body: "Energy is rising. New things will catch your eye — let yourself follow one or two of them." },
  ovulatory:  { title: "Your peak window opened", body: "Visibility, bold asks, and creative output land easily this week. Spend the energy you have." },
  luteal:     { title: "Your habits eased back this week", body: "This luteal week might invite gentler rhythms and smaller wins; you might find rest and lower activity feel more nourishing, with options left to follow your own pace." },
};
// Module-level `today` / `todayISO` are mutable so PlannerV2Shell can refresh
// them on every render. The demo's many consumers read these as if they were
// constants; this lets us keep that pattern while still reflecting the real
// wall-clock date after midnight rolls over.
let today = new Date();
let todayISO = today.toLocaleDateString("sv-SE");

const initialLists = [
  { id: "work",     name: "Work",     colour: "#3A2C1A", tasks: [
    { id: "t1", text: "Team standup",          done: false, due: todayISO },
    { id: "t2", text: "Draft investor update", done: false, due: todayISO },
    { id: "t3", text: "Review press list",     done: false, due: null },
  ]},
  { id: "personal", name: "Personal", colour: "#D4AF37", tasks: [
    { id: "p1", text: "Call pharmacy",         done: true,  due: todayISO },
    { id: "p2", text: "Pick up dry cleaning",  done: false, due: null },
  ]},
  { id: "health",   name: "Health",   colour: "#8FAF8F", tasks: [
    { id: "h1", text: "Book GP follow-up",     done: false, due: null },
  ]},
];

const initialStack = {
  habits: [
    { id: "h1", text: "Morning movement",  done: true,  streak: 28 },
    { id: "h2", text: "Hydration check",   done: false, streak: 6  },
    { id: "h3", text: "Supplements",       done: false, streak: 12 },
    { id: "h4", text: "Evening wind-down", done: false, streak: 4  },
    { id: "h5", text: "Gratitude journal", done: true,  streak: 35 },
  ],
  meals: [
    { id: "m1", text: "Breakfast — Avocado toast + eggs", done: true,  note: "380 cal · P:18g C:32g F:22g" },
    { id: "m2", text: "Lunch — Salmon + greens",          done: false, note: "planned" },
    { id: "m3", text: "Dinner — Not planned",             done: false, note: null },
  ],
  meds: [],
};

const ritualBundles = [
  { id: "ovu",  title: "Ovulatory Power Hour", count: 5, time: "Morning", duration: "20 min", phase: "ovulatory", accent: C.gold,  rituals: ["Sunlight + walk", "Strength · 25m", "Cold water", "High-protein breakfast", "Speak one bold thing"] },
  { id: "rest", title: "Rest & Restore",       count: 4, time: "Evening", duration: "15 min", phase: "luteal",    accent: C.muted, rituals: ["Yin yoga · 10m", "Magnesium", "Warm bath", "Read 10 pages"] },
  { id: "sync", title: "Cycle Sync Stretch",   count: 3, time: "Any",     duration: "10 min", phase: "any",       accent: C.sage,  rituals: ["Hip openers", "Spinal twist", "Legs up the wall"] },
];

const weekStrip = [
  { d: "M", date: 18, phase: "luteal",    energy: "medium", today: true },
  { d: "T", date: 19, phase: "luteal",    energy: "medium" },
  { d: "W", date: 20, phase: "luteal",    energy: "low"    },
  { d: "T", date: 21, phase: "luteal",    energy: "low"    },
  { d: "F", date: 22, phase: "menstrual", energy: "low"    },
  { d: "S", date: 23, phase: "menstrual", energy: "low"    },
  { d: "S", date: 24, phase: "menstrual", energy: "low"    },
];
const ENERGY_TONE = { high: C.gold, medium: C.sage, low: C.blush };

const intentionPrompts = {
  ovulatory:  "What does your body need you to honour today?",
  follicular: "What's calling you to start?",
  luteal:     "What can you let go of this week?",
  menstrual:  "How can you slow down today?",
};
const astraReading = {
  title: "Your Luteal Reading",
  short: "Your peak window is closing — the bold output of the last fortnight has done its work. This week wants softness, not push.",
  full:
    "Day 25. Progesterone is doing the heavy lifting. Your body is winding the cycle down — and the work you did at ovulation is now consolidating. This is a finishing week, not a starting week. Close loops you've left open. Say no to one thing that doesn't need you. The rooms you walk into this week want you softer, not louder.",
};

const initialBlocks = [
  { id: "b1", hour: 7,  duration: 15, title: "Morning stretch",    type: "habit", anchor: true,  done: true },
  { id: "b2", hour: 8,  duration: 5,  title: "Folic acid",         type: "med",   anchor: true,  done: true },
  { id: "b3", hour: 9,  duration: 90, title: "Investor update — deep work", type: "task", anchor: false, done: false },
  { id: "b4", hour: 11, duration: 25, title: "Strength · 25m",     type: "habit", anchor: false, done: false },
  { id: "b5", hour: 13, duration: 30, title: "Lunch + walk",       type: "habit", anchor: false, done: false },
  { id: "b6", hour: 14, duration: 60, title: "Antenatal class",    type: "event", anchor: true,  done: false },
  { id: "b7", hour: 16, duration: 30, title: "Pharmacy call",      type: "task",  anchor: false, done: false },
  { id: "b8", hour: 19, duration: 30, title: "Wind-down · journal", type: "habit", anchor: false, done: false },
];
const TYPE_TONES = {
  habit: { bg: `${C.sage}1F`,  bar: C.sage  },
  task:  { bg: "rgba(58,44,26,0.07)", bar: C.espresso },
  med:   { bg: `${C.blush}1F`, bar: C.blush },
  event: { bg: `${C.gold}1F`,  bar: C.gold  },
};
function bandFor(h) {
  if (h >= 9 && h <= 11) return C.gold;
  if (h >= 12 && h <= 15) return C.sage;
  if (h >= 16 && h <= 18) return C.blush;
  return C.muted;
}

function buildMonth(year, month) {
  const first = new Date(year, month, 1);
  const startDow = (first.getDay() + 6) % 7;
  const lastDay = new Date(year, month + 1, 0).getDate();
  const weeks = [];
  let week = [];
  for (let i = 0; i < startDow; i++) week.push({ blank: true });
  for (let d = 1; d <= lastDay; d++) {
    week.push({ day: d, date: new Date(year, month, d), phase: plannerCycle(profile.cycleProfile, new Date(year, month, d).toLocaleDateString("sv-SE"))?.phase });
    if (week.length === 7) { weeks.push(week); week = []; }
  }
  if (week.length) {
    while (week.length < 7) week.push({ blank: true });
    weeks.push(week);
  }
  return weeks;
}
// ─────────────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────────────
// ── DEV pill ──────────────────────────────────────────────────────────────
// Lightweight stage + conditions override (writes to localStorage). The StageRow
// and ConditionRow mounted below read these to switch their per-stage / per-
// condition card sets. Visible when ?dev=1 is set or Vite is in dev mode.
const DEV_STAGES = [
  { id: "",                label: "Use real" },
  { id: "reproductive",    label: "Reproductive" },
  { id: "teen",            label: "Teen" },
  { id: "pre-ttc",         label: "Pre-TTC" },
  { id: "ttc",             label: "TTC" },
  { id: "pregnant-t1",     label: "Pregnant · T1" },
  { id: "pregnant-t2",     label: "Pregnant · T2" },
  { id: "pregnant-t3",     label: "Pregnant · T3" },
  { id: "postpartum",      label: "Postpartum" },
  { id: "perimenopause",   label: "Perimenopause" },
  { id: "menopause",       label: "Menopause" },
  { id: "post-menopause",  label: "Post-menopause" },
];
const DEV_CONDITIONS = [
  { key: "pmdd",                label: "PMDD" },
  { key: "pcos",                label: "PCOS" },
  { key: "endo",                label: "Endometriosis" },
  { key: "fibroids",            label: "Fibroids" },
  { key: "thyroid",             label: "Thyroid" },
  { key: "adenomyosis",         label: "Adenomyosis" },
  { key: "anxiety-depression",  label: "Anxiety / Depression" },
  { key: "me-cfs",              label: "ME / CFS" },
];
function shouldShowDev() {
  try {
    if (import.meta.env && import.meta.env.DEV) return true;
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("dev") === "1";
  } catch { return false; }
}
function readDevStage() {
  try { return localStorage.getItem("femwell_dev_stage") || ""; } catch { return ""; }
}
function readDevConditions() {
  try {
    const raw = localStorage.getItem("femwell_dev_conditions");
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}
// DevPill — memoized so toggling a condition doesn't trigger a re-render
// from this component. Condition toggles previously caused a ~30s freeze
// because every parent re-render rebuilt the entire Planner subtree from
// scratch; now DevPill only re-renders when its own props actually change
// (and the inline callbacks below are stable across renders via the
// useCallback hooks at the shell level).
const DevPill = React.memo(function DevPill({ devStage, devConditions, onChangeStage, onChangeConditions }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  useEffect(() => {
    if (!open) return;
    function onDocClick(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);
  const overrideActive = !!devStage;
  const condCount = devConditions.length;
  const shortStage = overrideActive
    ? (DEV_STAGES.find((s) => s.id === devStage)?.label || devStage)
    : "Real";
  function pickStage(id) {
    try { id ? localStorage.setItem("femwell_dev_stage", id) : localStorage.removeItem("femwell_dev_stage"); } catch {}
    onChangeStage(id);
  }
  function toggleCondition(key) {
    const next = devConditions.includes(key)
      ? devConditions.filter((c) => c !== key)
      : [...devConditions, key];
    try {
      next.length > 0
        ? localStorage.setItem("femwell_dev_conditions", JSON.stringify(next))
        : localStorage.removeItem("femwell_dev_conditions");
    } catch {}
    onChangeConditions(next);
  }
  return (
    <div ref={wrapRef} style={{ position: "fixed", top: 12, right: 12, zIndex: 1000 }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Open dev controls"
        style={{
          display: "inline-flex", alignItems: "center", gap: 5,
          padding: "5px 11px", borderRadius: 9999,
          border: "1px solid rgba(58,44,26,0.18)",
          background: overrideActive || condCount > 0 ? C.espresso : "rgba(251,246,230,0.95)",
          color: overrideActive || condCount > 0 ? C.cream : C.espresso,
          cursor: "pointer", minHeight: 28,
          boxShadow: "0 2px 8px rgba(58,44,26,0.16)",
        }}
      >
        <DevLayersIcon size={11} strokeWidth={2.2} />
        <span style={{ fontSize: 8.5, fontWeight: 700, letterSpacing: "0.16em", opacity: 0.7 }}>DEV</span>
        <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: "0.04em" }}>
          {shortStage}{condCount > 0 ? ` · ${condCount}c` : ""}
        </span>
      </button>
      {open && (
        <div role="dialog" aria-label="Dev controls" style={{
          position: "absolute", top: "calc(100% + 8px)", right: 0,
          background: C.paper, border: "1px solid rgba(58,44,26,0.12)",
          borderRadius: 14, boxShadow: "0 8px 24px rgba(58,44,26,0.16)",
          padding: 14, minWidth: 280, maxWidth: "calc(100vw - 32px)",
        }}>
          <header style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10, marginBottom: 10 }}>
            <div>
              <div style={{ fontSize: 9, letterSpacing: "0.20em", textTransform: "uppercase", color: C.goldDeep, fontWeight: 700 }}>DEV ONLY</div>
              <div style={{ fontSize: 16, fontWeight: 500, color: C.espresso }}>Preview stage + conditions</div>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" style={{
              width: 26, height: 26, borderRadius: 9999, background: "rgba(58,44,26,0.08)", border: "none",
              color: C.espresso, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0,
            }}>
              <DevXIcon size={13} strokeWidth={2.2} />
            </button>
          </header>
          <div style={{ fontSize: 10, letterSpacing: "0.18em", textTransform: "uppercase", color: C.muted, fontWeight: 700, marginBottom: 6 }}>STAGE</div>
          <div role="list" style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 14 }}>
            {DEV_STAGES.map((s) => {
              const active = s.id === devStage || (!devStage && s.id === "");
              return (
                <button key={s.id || "__real__"} role="listitem" type="button" onClick={() => pickStage(s.id)} style={{
                  padding: "5px 11px", borderRadius: 9999,
                  fontSize: 11, fontWeight: 600, cursor: "pointer",
                  border: active ? `1px solid ${C.espresso}` : "1px solid rgba(58,44,26,0.16)",
                  background: active ? C.espresso : "transparent",
                  color: active ? C.cream : C.espresso,
                }}>{s.label}</button>
              );
            })}
          </div>
          <div style={{ fontSize: 10, letterSpacing: "0.18em", textTransform: "uppercase", color: C.muted, fontWeight: 700, marginBottom: 6, paddingTop: 6, borderTop: "1px dashed rgba(58,44,26,0.10)" }}>CONDITIONS</div>
          <div role="list" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {DEV_CONDITIONS.map((c) => {
              const on = devConditions.includes(c.key);
              return (
                <button key={c.key} role="listitem" type="button" aria-pressed={on} onClick={() => toggleCondition(c.key)} style={{
                  display: "flex", alignItems: "center", gap: 8,
                  padding: "7px 10px", borderRadius: 10,
                  border: `1px solid ${on ? C.goldDeep : "rgba(58,44,26,0.10)"}`,
                  background: on ? "rgba(166,134,43,0.16)" : "transparent",
                  color: C.espresso, fontSize: 12, fontWeight: 600, cursor: "pointer", textAlign: "left",
                }}>
                  <span style={{
                    width: 16, height: 16, borderRadius: 4,
                    background: on ? C.goldDeep : "transparent",
                    border: `1.5px solid ${on ? C.goldDeep : "rgba(58,44,26,0.22)"}`,
                    display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                  }}>{on && <Check size={11} style={{ color: "#fff" }} />}</span>
                  <span style={{ flex: 1 }}>{c.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
});

// ── Main shell ─────────────────────────────────────────────────────────────
// Wrapped so Planner.jsx can mount this with its real (user, profile, ...)
// props. The legacy demo composition is preserved exactly as it was; this
// wrapper just plumbs in StageRow, ConditionRow, and the DEV pill.
//
// Mock → real entity wiring is a follow-up commit. The visual must match the
// approved 3,651-line UnifiedPlannerDemo reference byte-for-byte until that
// follow-up lands.
export default function PlannerV2ShellClipboard({
  user,
  profile: profileProp,
  effectiveLifeStage: effectiveLifeStageProp,
  effectiveConditions: effectiveConditionsProp,
  selectedPhase,
  selectedCycleDay,
  // Passed by Planner.jsx — used by the Cycle-view CapacityTaxBar (real load).
  personalTasks: personalTasksProp,
  activeProgram: activeProgramProp,
} = {}) {
  // DEV state — mirrors localStorage so re-renders stay in sync with the pill.
  const [devStage, setDevStage]           = useState(() => readDevStage());
  const [devConditions, setDevConditions] = useState(() => readDevConditions());

  // Effective stage + conditions for StageRow / ConditionRow mounts.
  const effectiveLifeStage = useMemo(
    () => devStage || effectiveLifeStageProp || profileProp?.life_stage || "reproductive",
    [devStage, effectiveLifeStageProp, profileProp?.life_stage],
  );
  const effectiveConditions = useMemo(
    () => devConditions.length > 0
      ? devConditions
      : (Array.isArray(effectiveConditionsProp) && effectiveConditionsProp.length > 0
          ? effectiveConditionsProp
          : (Array.isArray(profileProp?.conditions) ? profileProp.conditions : [])),
    [devConditions, effectiveConditionsProp, profileProp?.conditions],
  );

  // Phase + cycle day used by StageRow / ConditionRow.
  // Prefer derived-from-last-period over stored fields so the entire page
  // stays internally consistent (greeting "Menstrual Day 1" was inconsistent
  // with hardcoded "Luteal week" / "OVULATORY READING" strings throughout).
  // P1-5: shared `useCycleDay` hook now owns the derivation — same algorithm,
  // single source of truth across the Hero, AstraCard and TomorrowPreviewCard.
  const derived = useCycleDay(profileProp);
  const phase    = selectedPhase || derived.phase || null;
  const cycleDay = selectedCycleDay || derived.dayInCycle || null;
  const daysUntilPeriod = derived.daysUntilPeriod;
  const periodLen = derived.periodLen;

  // ── Phase B1: real profile + greeting wiring ──────────────────────────────
  // The demo's many child components read from the module-level `profile`
  // const. We don't refactor 30+ call sites; instead we sync that const's
  // fields with real values once per render. The const's binding stays
  // immutable; only its properties are mutated (legal JS, and React doesn't
  // observe these so there's no concurrent-mode hazard).
  const realDisplayName = useMemo(() => {
    // display_name is used WHOLE (no split), even if it contains a space.
    if (profileProp?.display_name) return profileProp.display_name;
    // full_name is also kept whole — splitting on space and taking [0] was
    // wrong for names like "Test Halli" where the chosen given name is
    // already the second token.
    if (user?.full_name) return user.full_name;
    if (user?.email) {
      const prefix = String(user.email).split("@")[0];
      const words = prefix.split(/[0-9_.\-]+/).filter(Boolean);
      if (words[0]) return words[0].charAt(0).toUpperCase() + words[0].slice(1).toLowerCase();
    }
    return profile.name; // mock fallback so visual stays intact
  }, [profileProp?.display_name, user?.full_name, user?.email]);
  const realCycleLen = profileProp?.cycle_avg_length || 28;
  const realLifeStage = effectiveLifeStage; // already merged with DEV pill + props

  // Side-effect on every render: keep the module-level mocks in sync with
  // real values so downstream cards (Header, JessHero, MonthRibbon, etc.)
  // pick them up without any change.
  profile.name     = realDisplayName;
  profile.phase    = phase;
  profile.cycleDay = cycleDay;
  profile.cycleLen = realCycleLen;
  profile.cycleProfile = profileProp;
  // Refresh today/todayISO so any consumer that reads them after midnight
  // sees the new date instead of the value frozen at app-load time.
  today    = new Date();
  todayISO = today.toLocaleDateString("sv-SE");

  // ── Original demo state (unchanged from the approved 3,651-line reference) ──
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleDate, setScheduleDate] = useState(null);
  const [reload, setReload] = useState(0);
  const [returnTarget, setReturnTarget] = useState(null);
  const logger = useSyncExternalStore(subscribeLoggerState, getLoggerState);
  const opener = useRef(null);
  const pendingRemove = useRef(new Set());
  const selectedDate = scheduleDate || todayISO;
  const launch = (type, date, hour) => {
    opener.current = { hour, type, date };
    openLogger(type, { scope: "planner-calendar", date, ...(hour != null ? { time: `${String(hour).padStart(2, "0")}:00` } : {}) });
  };
  useEffect(() => {
    if (logger.open || !opener.current || !user?.id) return;
    const target = opener.current;
    opener.current = null;
    if (logger.savedEvent?.user_id === user.id) {
      if (scheduleOpen) setScheduleDate(logger.savedEvent.date);
      setReload(value => value + 1);
      setReturnTarget({ ...target, id: logger.savedEvent.id });
    } else {
      setReturnTarget(target);
      if (logger.savedType === "symptom") setReload(value => value + 1);
    }
  }, [logger, user?.id, scheduleOpen]);
  const [cycleOpen, setCycleOpen] = useState(false);
  const [dayDetail, setDayDetail] = useState(null);
  const [blockEdit, setBlockEdit] = useState(null);
  const [planOpen, setPlanOpen] = useState(false);
  // Phase B3 — `blocks` (schedule timeline items) is now backed by
  // PlannerItems for today. Each PlannerItem maps to a block:
  //   id        ← PlannerItems.id
  //   title     ← PlannerItems.title
  //   hour      ← parsed from PlannerItems.time ("HH:MM"); falls back to 9
  //   duration  ← PlannerItems.duration_minutes (legacy field); falls back to 30
  //   type      ← "med" if category=="reminder" or "medication", "habit" if
  //                category=="habit" or "wellbeing", "event" if "appointment",
  //                otherwise "task"
  //   anchor    ← PlannerItems.is_anchor or PlannerItems.anchor
  //   done      ← PlannerItems.is_completed
  // The local edit handlers below stay — they now persist to base44.
  const [dayRows, setDayRows] = useState({ key: null, blocks: [] });
  const key = `${user?.id}:${selectedDate}:${reload}`;
  const blocks = key === dayRows.key ? dayRows.blocks : [];
  const activeDay = useRef(key);
  activeDay.current = key;
  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    readPlannerDay(user.id, selectedDate).then(rows => {
      if (active) setDayRows({ key, blocks: rows.map(plannerItemToBlock).filter(Boolean) });
    }).catch(() => {
      if (active) setDayRows({ key, blocks: [], failed: true });
    });
    return () => { active = false; };
  }, [user?.id, selectedDate, key]);

  useEffect(() => {
    if (!returnTarget || logger.open || key !== dayRows.key || dayRows.failed) return;
    const nodes = [...document.querySelectorAll("[data-planner-block]")];
    const button = nodes.find(node => node.dataset.plannerBlock === String(returnTarget.id))
      || document.querySelector(`[data-planner-hour="${returnTarget.hour}"]`)
      || document.querySelector(`[data-day-action="${returnTarget.type}"]`);
    button?.focus();
    setReturnTarget(null);
  }, [returnTarget, logger.open, key, dayRows]);

  const changeBlock = async (id, patch) => {
    const original = blocks.find(row => row.id === id)?._raw;
    if (!original) throw new Error("Block unavailable");
    const current = () => activeDay.current === key;
    const confirmed = await changePlannerRow(original, patch, pendingRemove.current, current);
    if (!current()) return;
    setDayRows(previous => ({ ...previous, blocks: previous.blocks.flatMap(block =>
      block.id !== id ? [block] : confirmed ? [plannerItemToBlock(confirmed)] : []) }));
    setBlockEdit(null);
  };

  // Greeting reads the real wall-clock hour each render (the module-level
  // `today` is evaluated once at app load and would otherwise stay stuck).
  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 5)  return "Resting well";
    if (h < 12) return "Good morning";
    if (h < 17) return "Good afternoon";
    if (h < 21) return "Good evening";
    return "Resting well";
   
  }, []);

  // Note: The vertical sticky "deck" wrappers that previously surrounded
  // each section have been removed. The 3D card-deck illusion now lives
  // inside each horizontal Row's slider (rowSlot / rowSlotActive), where
  // it actually belongs — the next horizontal card peeks in from the
  // right edge with a subtle scale + opacity falloff.

  // ── Phase 3 — feature state ────────────────────────────────────────────
  // P3-3 planner settings (row visibility + order) — loaded from
  // localStorage on mount, optionally from UserProfile.plannerSettings.
  const [plannerSettings, setPlannerSettings] = useState(DEFAULT_PLANNER_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // P3-4 ritual builder open state + custom-rituals refresh tick.
  const [ritualBuilderOpen, setRitualBuilderOpen] = useState(false);
  const [customRitualsTick, setCustomRitualsTick] = useState(0);
  // Sprint 7 — Voice-to-schedule sheet open state. Tick bumps when a
  // PlannerItem is saved so downstream readers (SchedulePreviewCard
  // and Your Day) can pick it up on the next refresh cycle.
  const [voiceOpen, setVoiceOpen] = useState(false);
   
  const [voiceSavedTick, setVoiceSavedTick] = useState(0);

  // ── Clipboard re-layout UI state ──────────────────────────────────────────
  // Today/Cycle view toggle (the approved layout splits the boards into two
  // views); the omen header is tap-to-reveal; a tiny toast confirms the Defer
  // action on the real CapacityTaxBar.
  const [clipView, setClipView] = useState("today");
  const [omenOpen, setOmenOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const flashToast = (msg) => { setToast(msg); setTimeout(() => setToast(null), 2400); };
  // A tile can slide up the REAL card component (with its real writes) in a clean
  // bottom sheet — `cardSheet` holds { title, node }. This keeps the demo's tile-grid
  // LOOK on every board while every action runs the real handler/write.
  const [cardSheet, setCardSheet] = useState(null);
  const openCard = (title, node) => setCardSheet({ title, node });
  const openStage = () => openCard("Stage & fertility", (
    <StageRow stage={effectiveLifeStage} profile={profileProp} phase={phase} cycleDay={cycleDay} user={user} />
  ));
  // Compose sheets — explicit-Save free-text flows that write the REAL entity
  // (JournalEntries, tagged so the matching card reads them back).
  const [compose, setCompose] = useState(null);
  const saveJournalLine = async (text, tag) => {
    if (!user?.id) throw new Error("no user");
    await base44.entities.JournalEntries.create({
      user_id: user.id, session_date: todayISO, text,
      tags: [tag], created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    });
  };
  const openLine = () => setCompose({
    title: "Leave a line", cw: "crimson", saving: "Save the line",
    placeholder: "A line for today — three true words are plenty…",
    onSave: (t) => saveJournalLine(t, "planner_line").then(() => flashToast("Saved to your journal")),
  });
  const openEod = () => setCompose({
    title: "End-of-day note", cw: "plum", saving: "Save",
    placeholder: "One thing that went well today…",
    onSave: (t) => saveJournalLine(t, "end_of_day").then(() => flashToast("Saved")),
  });
  const openIntention = () => setCompose({
    title: "Today's intention", cw: "crimson", saving: "Set intention",
    placeholder: "What do you want to hold today?",
    onSave: (t) => saveJournalLine(t, "daily_intention").then(() => flashToast("Intention set")),
  });
  const navOmen = useMemo(() => {
    const empty = { title: "Cycle not logged", body: "Log your period to see phase insights." };
    return {
      jess: phaseInsights[phase] || empty,
      astra: ASTRA_READINGS[phase] || empty,
      recovery: RECOVERY_NOTES[phase] || empty,
    };
  }, [phase]);

  // ── Real capacity inputs for <CapacityTaxBar> (Cycle view, first board) ──
  // Sourced live: today's PersonalTasks → predicted load vs phase capacity; the
  // user's context rituals supply ritualHabits. Safe fallbacks so the board
  // never crashes when reads fail or return nothing.
  const [capTasks, setCapTasks] = useState([]);
  useEffect(() => {
    let cancelled = false;
    if (!user?.id) { setCapTasks([]); return; }
    (async () => {
      try {
        const rows = await base44.entities.PersonalTasks.filter(
          { user_id: user.id }, "-created_date", 60,
        );
        if (!cancelled) setCapTasks(Array.isArray(rows) ? rows : []);
      } catch {
        if (!cancelled) setCapTasks([]);
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  // Monday-start week containing today, with real dates, for the top week strip.
  const weekStrip = useMemo(() => {
    const base = new Date();
    const dow = (base.getDay() + 6) % 7; // 0 = Monday
    const mon = new Date(base); mon.setDate(base.getDate() - dow);
    const labels = ["M", "T", "W", "T", "F", "S", "S"];
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(mon); d.setDate(mon.getDate() + i);
      return { iso: d.toISOString().split("T")[0], d: labels[i], n: d.getDate(), today: d.toDateString() === base.toDateString() };
    });
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    // Prefer the server-side UserProfile blob when available; localStorage
    // is the fallback / mirror.
    const fromProfile = profileProp?.plannerSettings;
    if (fromProfile && typeof fromProfile === "object") {
      setPlannerSettings({
        hidden: Array.isArray(fromProfile.hidden) ? fromProfile.hidden : [],
        order:  Array.isArray(fromProfile.order)  ? fromProfile.order  : DEFAULT_PLANNER_SETTINGS.order,
      });
    } else {
      setPlannerSettings(loadPlannerSettings(user?.id));
    }
  }, [profileProp?.plannerSettings, user?.id]);

  // P3-4 — custom rituals matching current context, refreshed when the
  // tick bumps (after a save) or the phase / lifeStage changes.
  const customRituals = useMemo(
    () => listRitualsForContext(user?.id, { phase, lifeStage: effectiveLifeStage }),
     
    [user?.id, phase, effectiveLifeStage, customRitualsTick],
  );
  // Real ritualHabits for <CapacityTaxBar> (declared after customRituals to
  // avoid a temporal-dead-zone reference).
  const capRitualHabits = useMemo(
    () => (customRituals || []).map((r) => ({ habit_name: r.name || r.title || "ritual" })),
    [customRituals],
  );

  // Build the row nodes by key. Each key here lines up with the
  // `PLANNER_ROW_DEFINITIONS` table in PlannerSettingsSheet.
  const stageConditionNode = (() => {
    const PREGNANCY_STAGES = ["pregnant-t1", "pregnant-t2", "pregnant-t3", "postpartum"];
    const CYCLE_CONDITIONS = ["pmdd", "pcos", "endometriosis", "fibroids"];
    const isPregOrPP = PREGNANCY_STAGES.includes(String(effectiveLifeStage || "").toLowerCase());
    const conds = (effectiveConditions || []).map((c) => String(c || "").toLowerCase());
    const suppressed = isPregOrPP ? conds.filter((c) => CYCLE_CONDITIONS.includes(c)) : [];
    const visible    = conds.filter((c) => !suppressed.includes(c));
    return {
      suppressedNotice: suppressed.length > 0 ? (
        <div style={{
          padding: "8px 16px", margin: "8px 16px 0",
          background: "rgba(58,44,26,0.04)", borderRadius: 10,
          fontSize: 12, color: C.muted, fontStyle: "italic",
        }}>
          Cycle-linked conditions ({suppressed.map((c) => c.toUpperCase()).join(", ")}) are paused during pregnancy.
        </div>
      ) : null,
      conditionRowVisible: visible,
    };
  })();

  // CLIPBOARD RE-LAYOUT — the per-section nodes (formerly NODES_BY_KEY) are now
  // arranged inline inside the clipboard boards below (Today/Cycle views). Each
  // board mounts the SAME real card components with the SAME props, so every
  // base44 write/handler is preserved verbatim. `plannerSettings` is still kept
  // + persisted by PlannerSettingsSheet (board show/hide is queued for the new
  // fixed-order layout). `PLANNER_ROW_DEFINITIONS` import retained for the sheet.
  void PLANNER_ROW_DEFINITIONS; void realLifeStage;

  return (
    <div className="fw-clean fw-planner-preview" style={{ ...CLEAN_BG, minHeight: "100vh", fontFamily: SERIF, color: Clean.ink, paddingBottom: 120, position: "relative", overflowX: "hidden" }}>
      <style>{floraKeyframes}{CLEAN_CSS}{`
        .fw-planner-preview [role=dialog] button { min-height:44px; }
        .fw-planner-preview [role=dialog] button:focus-visible { outline:2px solid ${Clean.ink};outline-offset:2px; }
        .fw-planner-preview [role=dialog] select,.fw-planner-preview [role=dialog] input {background:${Clean.sunk}!important;color:${Clean.ink}!important;border-color:${Clean.hair}!important}
      `}</style>
      {/* content wrapper — sheets render AFTER this wrapper as root children so they
          stack above the bottom nav (not trapped). */}
      <div style={{ position: "relative", zIndex: 1 }}>
      {shouldShowDev() && (
        <DevPill
          devStage={devStage}
          devConditions={devConditions}
          onChangeStage={setDevStage}
          onChangeConditions={setDevConditions}
        />
      )}

      {/* Coach-mark tour — self-guards to a no-op when no data-tour anchors exist. */}
      <PlannerTour name={realDisplayName} />

      {/* ── SIGNATURE TOP (approved /PlannerClipboardDemo layout) ── */}
      <FwFloraHero
        title="Planner" bloom="cosmos" colorway="plum" flankL="clover" flankR="chamomile" creature="butterfly"
        line="Your week, gently — your whole planner on a few boards. Slide sideways; each card does its thing."
        ringSize={184} bloomSize={116}
      />

      <div style={{ maxWidth: 600, margin: "0 auto", padding: "0 16px" }}>
        {/* ONE summary intent card — rows open the real overlays */}
        <div style={{ marginTop: 6 }}>
          <SummaryCard eyebrow={`${greeting}, ${realDisplayName}`} accent={C.gold} rows={[
            { Icon: Calendar, label: "First", text: "Lay out the day before it grabs you", onClick: () => setPlanOpen(true) },
            { Icon: ListChecks, label: "Today", text: "Your schedule and small things", onClick: () => setScheduleOpen(true) },
            { Icon: Heart, label: "Tonight", text: "Close the day — reflect and plan tomorrow", onClick: () => setClipView("today") },
          ]} />
        </div>

        {/* rotating omen header (tap-to-reveal) */}
        <button onClick={() => setOmenOpen((o) => !o)} style={{
          width: "100%", textAlign: "left", cursor: "pointer", marginTop: 12,
          background: `linear-gradient(165deg, var(--surface) 0%, rgba(142,110,142,0.08) 100%)`,
          border: `1px solid var(--border)`, borderLeft: `4px solid #8E6E8E`, borderRadius: 16,
          padding: "11px 13px", display: "flex", alignItems: "center", gap: 11,
        }}>
          <FlowerGlyph variant="cosmos" size={32} color="#8E6E8E" idx="cb-omen" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: UIFONT, fontSize: 11, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: "#8E6E8E" }}>Today's almanac</div>
            <div style={{ fontFamily: SCRIPT, fontSize: 18, color: C.ink, lineHeight: 1.1 }}>The cosmos keeps its own time</div>
            {omenOpen && (
              <div style={{ marginTop: 5 }}>
                <p style={{ fontFamily: SERIF, fontSize: 13.5, color: C.muted, margin: "3px 0 0", lineHeight: 1.4 }}><b>Floriography ·</b> cosmos = order out of chaos; a calm, balanced day.</p>
                <p style={{ fontFamily: SERIF, fontSize: 13.5, color: C.muted, margin: "3px 0 0", lineHeight: 1.4 }}><b>They say ·</b> a flower that blooms late still blooms on time. No rush — light the kettle.</p>
              </div>
            )}
          </div>
          <ChevR2 size={15} style={{ color: C.muted, transform: omenOpen ? "rotate(90deg)" : "none" }} />
        </button>

        {/* week strip (real dates) */}
        <div style={{ display: "flex", gap: 5, justifyContent: "space-between", marginTop: 12 }}>
          {weekStrip.map((w) => (
            <div key={w.iso} style={{
              flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3, padding: "7px 0",
              borderRadius: 12, background: w.today ? "#8E6E8E" : "var(--surface)",
              border: `1px solid ${w.today ? "#8E6E8E" : "var(--border)"}`,
            }}>
              <span style={{ fontFamily: UIFONT, fontSize: 11, fontWeight: 700, color: w.today ? "#fff" : C.muted }}>{w.d}</span>
              <span style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: w.today ? "#fff" : C.ink }}>{w.n}</span>
            </div>
          ))}
        </div>

        {/* Today / Cycle toggle */}
        <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
          {[["today", "Today"], ["cycle", "Cycle"]].map(([k, l]) => (
            <button key={k} onClick={() => setClipView(k)} style={{
              flex: 1, cursor: "pointer", fontFamily: UIFONT, fontSize: 13, fontWeight: 700, padding: "8px 0",
              borderRadius: 999, border: `1px solid ${clipView === k ? C.ink : "var(--border)"}`,
              background: clipView === k ? C.ink : "transparent", color: clipView === k ? "var(--ivory)" : C.muted,
            }}>{l}</button>
          ))}
        </div>

        {/* PRIMARY ACTIONS — voice-to-plan (real VoiceScheduler) beside Plan-a-day (real PlanADaySheet) */}
        <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
          <button onClick={() => setVoiceOpen(true)} aria-label="Speak your plan (voice to schedule)" style={{
            flex: 1, minWidth: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 9,
            background: TT.sage, color: TT.paper, border: "none", borderRadius: 16, padding: "16px 14px",
            fontFamily: UIFONT, fontSize: 14, fontWeight: 700, letterSpacing: 0.6, textTransform: "uppercase",
            cursor: "pointer", boxShadow: "0 6px 18px rgba(143,175,143,0.32)",
          }}>
            <span aria-hidden style={{ display: "grid", placeItems: "center", width: 26, height: 26, borderRadius: 999, background: "rgba(255,255,255,0.22)", flexShrink: 0 }}><Mic size={16} /></span>
            Speak your plan
          </button>
          <button onClick={() => setPlanOpen(true)} aria-label="Plan a day (morning brief)" style={{
            flex: 1, minWidth: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 9,
            background: TT.gold, color: TT.paper, border: "none", borderRadius: 16, padding: "16px 14px",
            fontFamily: UIFONT, fontSize: 14, fontWeight: 700, letterSpacing: 0.6, textTransform: "uppercase",
            cursor: "pointer", boxShadow: "0 6px 18px rgba(168,137,63,0.32)",
          }}>
            <CalDaysIcon size={18} /> Plan a day
          </button>
        </div>
        <p style={{ textAlign: "center", fontFamily: UIFONT, fontSize: 12, color: C.muted, margin: "8px 6px 0" }}>
          Tap the mic and say it — “walk at 1, call Mum after lunch, magnesium tonight”.
        </p>

        <div style={{ display: "flex", justifyContent: "center", marginTop: 10 }}>
          <button onClick={() => setSettingsOpen(true)} aria-label="Customise boards" style={{
            display: "inline-flex", alignItems: "center", gap: 6, background: "transparent",
            border: `1px solid var(--border)`, borderRadius: 999, padding: "6px 13px", cursor: "pointer",
            fontFamily: UIFONT, fontSize: 12, fontWeight: 700, color: C.muted,
          }}><SlidersIcon size={13} /> Customise</button>
        </div>

        <Hand size={14} color={C.muted} style={{ display: "block", margin: "12px 0 0", textAlign: "center" }}>
          Your whole planner on a few boards — slide each sideways; every card does the real thing.
        </Hand>
      </div>

      {/* Jess v2 J2-1 — Daily Opening Card REMOVED here.
          Sprint 2 S2-2: MorningBriefOverlay (Sprint 8) is the single
          first-open greeting surface; rendering JessDailyOpener here
          duplicated the same agent call + UI on the same day. */}

      {/* Sprint 3 S3-3 — each passive Jess card is wrapped in a quiet
          error boundary. A crash in one card never breaks the row
          stack around it; the user sees a small "Jess is taking a
          moment — Try again" placeholder for that card only. */}

      {/* Jess v2 J2-4 — Pattern Nudge. */}
      <JessErrorBoundary variant="quiet" label="JessPatternNudge">
        <JessPatternNudge user={user} profile={profileProp} />
      </JessErrorBoundary>

      {/* Jess v2 J2-6 — Predictive Phase Prep. */}
      <JessErrorBoundary variant="quiet" label="JessPhasePrep">
        <JessPhasePrep user={user} profile={profileProp} />
      </JessErrorBoundary>

      {/* Jess v2 J2-8 — Weekly Health Summary. */}
      <JessErrorBoundary variant="quiet" label="JessWeeklySummary">
        <JessWeeklySummary user={user} profile={profileProp} />
      </JessErrorBoundary>

      {/* ── THE CLIPBOARD SPINE — real cards arranged into boards + nested CardDeck ──
          Every board mounts the SAME production card components with the SAME props,
          so all base44 writes/handlers are preserved verbatim. */}
      <div style={{ position: "relative", zIndex: 1, padding: "8px 16px 0", maxWidth: 600, margin: "0 auto" }}>
        {clipView === "today" ? (
          <>
            <ClipboardSlider hint="Slide your day" accent={C.gold}>
              <Clipboard title="Your day" sub="TAP TO DO IT — IT OPENS THE REAL THING" accent={cwOf("plum").petal} flower="violet" idx="cb-day">
                <CbGrid cols={3}>
                  <CbTile icon={ListChecks} label="Your day" sub="see & tick your plate" cw="plum" onTap={() => openCard("Your day", <YourDayRow user={user} phase={phase} />)} />
                  <CbTile icon={Utensils} label="Log a meal" sub="breakfast · lunch" cw="gold" onTap={() => openLogger("meal")} />
                  <CbTile icon={Footprints} label="Log a habit" sub="move · water" cw="sage" onTap={() => openLogger("habit")} />
                  <CbTile icon={Plus} label="Add a task" sub="a to-do" cw="sage" onTap={() => openLogger("task")} />
                  <CbTile icon={Heart} label="How you feel" sub="mood · energy" cw="crimson" onTap={() => openCard("How you feel", <BodyTodayCard user={user} />)} />
                  <CbTile icon={Feather} label="Leave a line" sub="→ your journal" cw="blush" onTap={openLine} />
                </CbGrid>
              </Clipboard>
              <Clipboard title="Insights" sub="JESS · YOUR SKY · RECOVERY — SWIPE INSIDE" accent={cwOf("plum").petal} flower="cosmos" idx="cb-ins">
                <CardDeck accent={cwOf("plum").petal}>
                  <CbInsight eyebrow="From Jess" Icon={Sparkles} cw="plum" title={navOmen.jess.title} line={navOmen.jess.body} />
                  <CbInsight eyebrow="Your sky · Astra" Icon={Star} cw="gold" title={navOmen.astra.title} line={navOmen.astra.body} />
                  <CbInsight eyebrow="Recovery" Icon={Heart} cw="crimson" title={navOmen.recovery.title} line={navOmen.recovery.body} />
                </CardDeck>
                <div style={{ marginTop: 12 }}>
                  <CbTile icon={Sparkles} label="Open full insights" sub="Jess · your sky · recovery" cw="plum" onTap={() => openCard("Insights", <InsightsHeroRow phase={phase} dayInCycle={cycleDay} profile={profileProp} user={user} />)} />
                </div>
              </Clipboard>
              <Clipboard title="Schedule & plan" sub="THE HOUR-BY-HOUR DAY + THE MONTH" accent={cwOf("gold").petal} flower="iris" idx="cb-sched">
                <CbGrid cols={3}>
                  <CbTile icon={CalendarClock} label="Hour by hour" sub="the day view" cw="gold" onTap={() => setScheduleOpen(true)} />
                  <CbTile icon={CalDaysIcon} label="Cycle calendar" sub="the month" cw="plum" onTap={() => setCycleOpen(true)} />
                  <CbTile icon={Sparkles} label="Insights" sub="today's signals" cw="plum" onTap={() => openCard("Insights", <InsightsHeroRow phase={phase} dayInCycle={cycleDay} profile={profileProp} user={user} />)} />
                  <CbTile icon={CalDaysIcon} label="Plan a day" sub="morning brief" cw="gold" onTap={() => setPlanOpen(true)} />
                  <CbTile icon={Gauge} label="Capacity" sub="load vs phase" cw="crimson" onTap={() => setClipView("cycle")} />
                  <CbTile icon={SlidersIcon} label="Customise" sub="reorder · hide" cw="sage" onTap={() => setSettingsOpen(true)} />
                </CbGrid>
              </Clipboard>
              <Clipboard title="Lists" sub="THINGS NOT TIED TO A TIME" accent={cwOf("gold").petal} flower="sunflower" idx="cb-lists">
                <CbBoardFill accent="gold" line="The things not tied to a time. They keep — tend them when you can.">
                  <CbGrid>
                    <CbTile icon={ListChecks} label="Your lists" sub="work · personal · health" cw="gold" onTap={() => openCard("Lists", <ListsSection user={user} />)} />
                    <CbTile icon={Plus} label="Add to a list" sub="new item" cw="gold" onTap={() => openLogger("task")} />
                  </CbGrid>
                </CbBoardFill>
              </Clipboard>
              <Clipboard title="Your body" sub="WHERE YOU ARE, AND WHAT HELPS" accent={cwOf("plum").petal} flower="dahlia" idx="cb-body">
                <CbBoardFill accent="plum" line="Where you are this week, and what tends to help. Lower the bar kindly.">
                  <CbGrid>
                    <CbTile icon={Activity} label="Body today" sub="energy · symptoms" cw="plum" onTap={() => openCard("Body today", <BodyTodayCard user={user} />)} />
                    <CbTile icon={Brain} label="Smart view" sub="what helps now" cw="gold" onTap={() => openCard("Smart view", <SmartViewCard phase={phase} />)} />
                    <CbTile icon={CalDaysIcon} label="Cycle zone" sub="where you are" cw="crimson" onTap={() => setCycleOpen(true)} />
                    <CbTile icon={Baby} label="Life stage" sub="adapts to you" cw="sage" onTap={() => { setClipView("cycle"); }} />
                  </CbGrid>
                </CbBoardFill>
              </Clipboard>
              <Clipboard title="Care" sub="MEDS · SYMPTOMS · SCREENING · EXPORT" accent={TT.crimson} flower="anemone" idx="cb-care">
                <CbGrid cols={3}>
                  <CbTile icon={Pill} label="Meds & supps" sub="tick today's" cw="crimson" onTap={() => openCard("Meds & supplements", <MedsAndSuppsCard user={user} />)} />
                  <CbTile icon={ShieldCheck} label="Contraception" sub="daily" cw="plum" onTap={() => openCard("Meds & supplements", <MedsAndSuppsCard user={user} />)} />
                  <CbTile icon={Heart} label="Symptom log" sub="builds export" cw="plum" onTap={() => openCard("Symptom log", <SymptomLogCard user={user} />)} />
                  <CbTile icon={ScanLine} label="Body scan" sub="60 seconds" cw="sage" onTap={() => openCard("Body scan", <BodyScanCard user={user} />)} />
                  <CbTile icon={Stethoscope} label="GP export" sub="ready to share" cw="gold" onTap={() => link("DoctorExport")} />
                  <CbTile icon={FileHeart} label="Conditions" sub="PMDD · PCOS" cw="crimson" onTap={() => setClipView("cycle")} />
                </CbGrid>
              </Clipboard>
            </ClipboardSlider>

            <div style={{ height: 18 }} />

            <ClipboardSlider hint="Slide your tending" accent={TT.sage}>
              <Clipboard title="Rituals" sub="THE DAILY TENDING" accent={cwOf("plum").petal} flower="violet" idx="cb-rit">
                <CbBoardFill accent="plum" line="The daily tending. Small and repeated beats big and rare.">
                  <CbGrid>
                    <CbTile icon={Moon} label="Morning stack" sub="rest · water · lines" cw="plum" onTap={() => openCard("Morning ritual", <MorningStackCard user={user} />)} />
                    <CbTile icon={Check} label="Consistency" sub="your streak" cw="sage" onTap={() => openCard("Consistency", <ConsistencyCard />)} />
                    <CbTile icon={Star} label="Wind-down" sub="evening bundle" cw="gold" onTap={() => openCard("Morning ritual", <MorningStackCard user={user} />)} />
                    <CbTile icon={Sprout} label="What's unfinished" sub="revive a habit" cw="crimson" onTap={() => openCard("Consistency", <ConsistencyCard />)} />
                    <CbTile icon={Plus} label="Ritual builder" sub="compose a set" cw="sage" onTap={() => setRitualBuilderOpen(true)} />
                    <CbTile icon={BellRing} label="Add a ritual" sub="new tending" cw="gold" onTap={() => openLogger("ritual")} />
                  </CbGrid>
                </CbBoardFill>
              </Clipboard>
              <Clipboard title="Nourishment" sub="KIND, PHASE-AWARE FUEL" accent={cwOf("gold").petal} flower="marigold" idx="cb-nour">
                <CbBoardFill accent="gold" line="Kind, phase-aware fuel — a guide for the week, never a cap.">
                  <CbGrid>
                    <CbTile icon={TrendingUp} label="Macros" sub="protein · fibre" cw="gold" onTap={() => openCard("Nourishment", <MacroTrackerCard user={user} profile={profileProp} />)} />
                    <CbTile icon={Droplet} label="Hydration" sub="glasses today" cw="sky" onTap={() => openCard("Hydration", <HydrationCard user={user} phase={phase} />)} />
                    <CbTile icon={Salad} label="AI meal plan" sub="for your phase" cw="sage" onTap={() => link("Nutrition")} />
                    <CbTile icon={Utensils} label="Phase recipes" sub="iron-rich week" cw="gold" onTap={() => openCard("Phase recipes", <PhaseRecipesCard phase={phase} />)} />
                    <CbTile icon={Utensils} label="Log a meal" sub="quick add" cw="crimson" onTap={() => openLogger("meal")} />
                    <CbTile icon={Salad} label="Full nutrition" sub="open the hub" cw="sage" onTap={() => link("Nutrition")} />
                  </CbGrid>
                </CbBoardFill>
              </Clipboard>
              <Clipboard title="Mind & insight" sub="INTENTION · YOUR SKY · MOOD · BREATH" accent={cwOf("plum").petal} flower="iris" idx="cb-mind">
                <CbBoardFill accent="plum" line="A moment for the inner weather — name it, then let it move.">
                  <CbGrid>
                    <CbTile icon={Sparkles} label="Intention" sub="set today's" cw="crimson" onTap={openIntention} />
                    <CbTile icon={Star} label="Astra · your sky" sub="moon in…" cw="plum" onTap={() => openCard("Astra · your sky", <AstraCard profile={profileProp} />)} />
                    <CbTile icon={Heart} label="Mood & mind" sub="how are you?" cw="plum" onTap={() => openCard("Mood & mind", <MoodMentalHealthCard user={user} phase={phase} />)} />
                    <CbTile icon={Wind} label="Breathwork" sub="box breath" cw="sky" onTap={() => openCard("Breathwork", <BreathworkCard phase={phase} />)} />
                    <CbTile icon={Brain} label="Cycle psychology" sub="the hormone tide" cw="gold" onTap={() => openCard("Cycle psychology", <CyclePsychologyCard />)} />
                    <CbTile icon={Sparkles} label="From Jess" sub="today's read" cw="sage" onTap={() => openCard("Insights", <InsightsHeroRow phase={phase} dayInCycle={cycleDay} profile={profileProp} user={user} />)} />
                  </CbGrid>
                </CbBoardFill>
              </Clipboard>
              <Clipboard title="Tonight & Jess" sub="CLOSE THE DAY" accent={cwOf("plum").petal} flower="primrose" idx="cb-tonight">
                <CbBoardFill accent="plum" line="Close the day softly. Tomorrow can wait until tomorrow.">
                  <CbGrid>
                    <CbTile icon={Moon} label="Reflection" sub="how did today land?" cw="plum" onTap={() => openCard("Tonight's reflection", <TonightReflectionCard user={user} />)} />
                    <CbTile icon={CalendarClock} label="Tomorrow" sub="one first kindness" cw="gold" onTap={() => openCard("Tomorrow", <TomorrowPreviewCard user={user} phase={phase} cycleDay={cycleDay} profile={profileProp} />)} />
                    <CbTile icon={Feather} label="End-of-day note" sub="→ your journal" cw="crimson" onTap={openEod} />
                    <CbTile icon={BedDouble} label="Sleep" sub="log last night" cw="plum" onTap={() => openLogger("checkin")} />
                    <CbTile icon={Sparkles} label="Weekly summary" sub="from Jess" cw="gold" onTap={() => openCard("Insights", <InsightsHeroRow phase={phase} dayInCycle={cycleDay} profile={profileProp} user={user} />)} />
                    <CbTile icon={Plus} label="Add anything" sub="task · event" cw="sage" onTap={() => openLogger("task")} />
                  </CbGrid>
                </CbBoardFill>
              </Clipboard>
            </ClipboardSlider>
          </>
        ) : (
          <ClipboardSlider hint="Slide your cycle" accent="#8E6E8E">
            <Clipboard title="Capacity" sub="YOUR LOAD vs YOUR PHASE — DEFER WHEN OVER" accent={TT.crimson} flower="anemone" idx="cb-cap">
              <CapacityTaxBar phase={phase}
                personalTasks={(Array.isArray(personalTasksProp) && personalTasksProp.length > 0) ? personalTasksProp : capTasks}
                activeProgram={activeProgramProp} ritualHabits={capRitualHabits}
                onDefer={(n) => flashToast(`Deferred ${n} non-anchor task${n === 1 ? "" : "s"} to a steadier window`)} />
            </Clipboard>
            <Clipboard title="Your cycle" sub="THE MONTH AT A GLANCE" accent={cwOf("plum").petal} flower="dahlia" idx="cb-cyc">
              <CbGrid cols={3}>
                <CbTile icon={CalDaysIcon} label="Cycle calendar" sub="the month" cw="plum" onTap={() => setCycleOpen(true)} />
                <CbTile icon={Heart} label="Period soon" sub={daysUntilPeriod != null ? `in ~${daysUntilPeriod} days` : "this cycle"} cw="crimson" onTap={() => setCycleOpen(true)} />
                <CbTile icon={Sparkles} label="Energy ahead" sub="this week" cw="gold" onTap={() => setCycleOpen(true)} />
                <CbTile icon={Gauge} label="Confidence" sub="prediction" cw="sage" onTap={() => setCycleOpen(true)} />
                <CbTile icon={CalendarClock} label="Week ahead" sub="forecast" cw="plum" onTap={() => setCycleOpen(true)} />
                <CbTile icon={Star} label="Plan next cycle" sub="lay it out" cw="gold" onTap={() => setPlanOpen(true)} />
              </CbGrid>
            </Clipboard>
            <Clipboard title="Rhythms & habits" sub="ROUTINES · STREAKS · STUCK HABITS" accent={TT.sage} flower="clover" idx="cb-rhythm">
              <CbGrid cols={3}>
                <CbTile icon={Star} label="Saved rhythms" sub="phase routines" cw="gold" onTap={() => openCard("Morning ritual", <MorningStackCard user={user} />)} />
                <CbTile icon={Check} label="Consistency" sub="your streak" cw="sage" onTap={() => openCard("Consistency", <ConsistencyCard />)} />
                <CbTile icon={Sprout} label="What's unfinished" sub="revive a habit" cw="crimson" onTap={() => openCard("Consistency", <ConsistencyCard />)} />
                <CbTile icon={Moon} label="Cycle mirror" sub={PHASE_LABEL[phase] || "your rhythm"} cw="plum" onTap={() => openCard("Morning ritual", <MorningStackCard user={user} />)} />
                <CbTile icon={BellRing} label="Quiet mode" sub="hide non-anchors" cw="sage" onTap={() => setSettingsOpen(true)} />
                <CbTile icon={Plus} label="Ritual builder" sub="compose a set" cw="sage" onTap={() => setRitualBuilderOpen(true)} />
              </CbGrid>
            </Clipboard>
            <Clipboard title="Care & clinical" sub="MEDS · CONTRACEPTION · SYMPTOMS · HRT · EXPORT" accent={TT.crimson} flower="anemone" idx="cb-clin">
              <CbGrid cols={3}>
                <CbTile icon={ShieldCheck} label="Contraception" sub="daily" cw="plum" onTap={() => openCard("Meds & supplements", <MedsAndSuppsCard user={user} />)} />
                <CbTile icon={Heart} label="Symptom ribbon" sub="log · export" cw="crimson" onTap={() => openCard("Symptom log", <SymptomLogCard user={user} />)} />
                <CbTile icon={Thermometer} label="HRT log" sub="adherence" cw="plum" onTap={() => openCard("Meds & supplements", <MedsAndSuppsCard user={user} />)} />
                <CbTile icon={FileHeart} label="Doctor diary" sub="GP summary" cw="gold" onTap={() => link("DoctorExport")} />
                <CbTile icon={Stethoscope} label="GP export" sub="ready" cw="sage" onTap={() => link("DoctorExport")} />
                <CbTile icon={ScanLine} label="Body scan" sub="60 seconds" cw="sage" onTap={() => openCard("Body scan", <BodyScanCard user={user} />)} />
              </CbGrid>
            </Clipboard>
            <Clipboard title="Stage & fertility" sub="ADAPTS TO YOUR LIFE STAGE" accent={cwOf("gold").petal} flower="marigold" idx="cb-stage">
              {stageConditionNode.suppressedNotice}
              <CbGrid cols={3}>
                <CbTile icon={Baby} label="Life stage" sub="adapts" cw="sage" onTap={openStage} />
                <CbTile icon={Pill} label="Pre-TTC stack" sub="folic · supps" cw="gold" onTap={openStage} />
                <CbTile icon={Thermometer} label="Fertile window" sub="BBT · OPK" cw="crimson" onTap={openStage} />
                <CbTile icon={Baby} label="Pregnancy" sub="40-wk milestones" cw="blush" onTap={openStage} />
                <CbTile icon={Activity} label="Kick counter" sub="T2–T3" cw="plum" onTap={openStage} />
                <CbTile icon={Heart} label="EPDS / annual" sub="wellbeing" cw="crimson" onTap={openStage} />
              </CbGrid>
              {stageConditionNode.conditionRowVisible.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <ConditionRow conditions={stageConditionNode.conditionRowVisible} profile={profileProp} phase={phase} cycleDay={cycleDay} />
                </div>
              )}
            </Clipboard>
            <Clipboard title="Your body & sky" sub="WHAT HELPS · YOUR SKY" accent={cwOf("plum").petal} flower="violet" idx="cb-cbody">
              <CbBoardFill accent="plum" line="What helps now, and a little wonder from your sky.">
                <CbGrid>
                  <CbTile icon={Brain} label="Smart view" sub="what helps now" cw="gold" onTap={() => openCard("Smart view", <SmartViewCard phase={phase} />)} />
                  <CbTile icon={Wind} label="Breathwork" sub="box breath" cw="sky" onTap={() => openCard("Breathwork", <BreathworkCard phase={phase} />)} />
                  <CbTile icon={Brain} label="Cycle psychology" sub="the hormone tide" cw="plum" onTap={() => openCard("Cycle psychology", <CyclePsychologyCard />)} />
                  <CbTile icon={Star} label="Astra · your sky" sub="moon in…" cw="gold" onTap={() => openCard("Astra · your sky", <AstraCard profile={profileProp} />)} />
                  <CbTile icon={Heart} label="Mood & mind" sub="how are you?" cw="crimson" onTap={() => openCard("Mood & mind", <MoodMentalHealthCard user={user} phase={phase} />)} />
                  <CbTile icon={Activity} label="Body today" sub="energy · symptoms" cw="sage" onTap={() => openCard("Body today", <BodyTodayCard user={user} />)} />
                </CbGrid>
              </CbBoardFill>
            </Clipboard>
            <Clipboard title="What's growing" sub="YOUR WEEK, READ BACK GENTLY" accent={TT.sage} flower="fern" idx="cb-grow">
              <div style={{ display: "grid", placeItems: "center", paddingTop: 8 }}>
                <RichBloomV2 form="cosmos" color={cwOf("sage").petal} color2={cwOf("sage").tip} accent={C.gold} size={140} idx="grow-bloom" />
                <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13.5, color: C.muted, textAlign: "center", marginTop: 8 }}>Your rituals this week — the garden noticed. They say a tended garden grows true.</p>
              </div>
            </Clipboard>
          </ClipboardSlider>
        )}
      </div>
      </div>{/* /content wrapper — sheets below render above the nav */}

      {/* ContextualFAB removed 2026-05-23 — global UnifiedTabLogger FAB
          is the single source of truth for logging app-wide. */}

      <PlannerSettingsSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        userId={user?.id}
        profileId={profileProp?.id}
        settings={plannerSettings}
        onChange={(next) => setPlannerSettings(next)}
      />
      <RitualBuilder
        open={ritualBuilderOpen}
        onClose={() => setRitualBuilderOpen(false)}
        userId={user?.id}
        onSaved={() => setCustomRitualsTick((t) => t + 1)}
      />
      {/* Sprint 7 — Voice to Schedule. Mic in header opens; on save
          we bump voiceSavedTick so future readers can re-filter. */}
      <VoiceScheduler
        open={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        userId={user?.id}
        onSaved={() => setVoiceSavedTick((t) => t + 1)}
      />

      <PlanADaySheet onChanged={() => setReload(value => value + 1)} realProfile={profileProp} open={planOpen} onClose={() => setPlanOpen(false)} user={user} />

      <FullScheduleOverlay
        open={scheduleOpen && !logger.open}
        onClose={() => {
          setScheduleOpen(false);
          setScheduleDate(null);
          if (dayDetail) requestAnimationFrame(() => document.querySelector("[data-open-schedule]")?.focus());
        }}
        blocks={blocks} date={selectedDate}
        failed={dayRows.key === key && dayRows.failed}
        loading={dayRows.key !== key}
        onRetry={() => setReload(value => value + 1)}
        onAdd={hour => launch("event", selectedDate, hour)}
        onBlockTap={(id) => setBlockEdit(id)}
      />
      <FullCycleOverlay
        open={cycleOpen}
        hidden={!!dayDetail || scheduleOpen || logger.open}
        onClose={() => setCycleOpen(false)}
        onDayTap={setDayDetail}
        realProfile={profileProp}
      />
      {dayDetail && !scheduleOpen && !logger.open && <DayDetailSheet iso={dayDetail} userId={user?.id} realProfile={profileProp}
        onClose={() => {
          setDayDetail(null);
          requestAnimationFrame(() => document.querySelector(`[data-calendar-day="${dayDetail}"]`)?.focus());
        }}
        onSchedule={() => { setScheduleDate(dayDetail); setScheduleOpen(true); }}
        onLog={type => launch(type, dayDetail)}
      />}
      <BlockEditSheet
        block={blockEdit ? blocks.find((b) => b.id === blockEdit) : null}
        onClose={() => setBlockEdit(null)}
        onSave={next => changeBlock(next.id, plannerBlockPatch(next))}
        onDelete={id => changeBlock(id, null)}
      />

      {/* A tile opened a real card — mount it (with its real writes) in a bottom sheet. */}
      {cardSheet && (
        <CardSheet title={cardSheet.title} onClose={() => setCardSheet(null)}>
          {cardSheet.node}
        </CardSheet>
      )}
      {/* Free-text compose with an explicit Save (leave a line · end-of-day · intention). */}
      {compose && (
        <ComposeSheet {...compose} onClose={() => setCompose(null)} />
      )}

      {toast && (
        <div role="status" style={{
          position: "fixed", left: "50%", bottom: "calc(var(--fw-nav-h, 76px) + 18px)", transform: "translateX(-50%)",
          zIndex: 10000, background: C.ink, color: "var(--ivory)", fontFamily: UIFONT, fontSize: 13, fontWeight: 700,
          padding: "10px 16px", borderRadius: 999, boxShadow: "0 6px 20px rgba(11,8,5,0.3)", maxWidth: "88vw", textAlign: "center",
        }}>{toast}</div>
      )}
    </div>
  );
}

// ── Clipboard board primitives (the approved /PlannerClipboardDemo's ACTUAL design) ──
// Uniform mini-tile + 2/3-col grid + full-width insight card + a bottom sheet that mounts
// the REAL card component (so the board shows the demo's tile grid, and tapping a tile slides
// up the real, functional card with its real writes). "The demo's look, the shell's wiring."
function CbTile({ icon: Icon, label, sub, cw = "sage", onTap, done }) {
  const c = cwOf(cw);
  return (
    <button onClick={onTap} aria-label={label} style={{
      textAlign: "left", cursor: "pointer", minHeight: 104, display: "flex", flexDirection: "column",
      background: `linear-gradient(165deg, ${TT.paperHi} 0%, ${c.petal}14 100%)`,
      border: `1px solid ${TT.paperDeep}`, borderLeft: `4px solid ${c.petal}`, borderRadius: 14, padding: "12px 11px",
      boxShadow: "0 3px 12px rgba(11,8,5,0.06)", opacity: done ? 0.6 : 1,
    }}>
      <span style={{ width: 30, height: 30, borderRadius: 9, background: TT.paper, border: `1px solid ${TT.paperDeep}`, display: "grid", placeItems: "center", marginBottom: 7 }}>
        {done ? <Check size={15} color={c.petal} /> : <Icon size={15} strokeWidth={1.7} color={c.petal} />}
      </span>
      <span style={{ fontFamily: SERIF, fontSize: 14.5, fontWeight: 600, color: TT.ink, lineHeight: 1.2 }}>{label}</span>
      <span style={{ fontFamily: UIFONT, fontSize: 11, color: TT.muted, marginTop: 2, lineHeight: 1.3 }}>{sub}</span>
    </button>
  );
}
const CbGrid = ({ children, cols = 2 }) => <div style={{ display: "grid", gridTemplateColumns: cols === 3 ? "1fr 1fr 1fr" : "1fr 1fr", gap: 9 }}>{children}</div>;
// Fills a board to its full height so sparse boards never read as dead space — the
// grid sits at the top, a small botanical flourish + soulful line is pinned to the
// bottom (the demo's own "What's growing" language). minHeight ≈ the Clipboard's
// inner content height so every board feels full and intentional, not half-blank.
function CbBoardFill({ accent = "gold", line, children }) {
  const c = cwOf(accent);
  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 398 }}>
      <div>{children}</div>
      <div style={{ marginTop: "auto", paddingTop: 18, display: "flex", flexDirection: "column", alignItems: "center", gap: 7 }}>
        <FlowerGlyph variant="cosmos" size={26} color={c.petal} color2={c.tip} idx={`bf-${accent}`} />
        <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13, color: TT.muted, textAlign: "center", margin: 0, maxWidth: 264, lineHeight: 1.5 }}>{line}</p>
      </div>
    </div>
  );
}
function CbInsight({ eyebrow, Icon, title, line, cw = "plum" }) {
  const c = cwOf(cw);
  return (
    <div style={{ position: "relative", minHeight: 188, display: "flex", flexDirection: "column", background: `linear-gradient(165deg, ${TT.paperHi} 0%, ${c.petal}16 100%)`, border: `1px solid ${TT.paperDeep}`, borderLeft: `4px solid ${c.petal}`, borderRadius: 16, padding: "16px 16px 14px", boxShadow: "0 3px 12px rgba(11,8,5,0.06)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 8 }}>
        <span style={{ width: 32, height: 32, borderRadius: 9, background: TT.paper, border: `1px solid ${TT.paperDeep}`, display: "grid", placeItems: "center" }}><Icon size={16} color={c.petal} /></span>
        <span style={{ fontFamily: UIFONT, fontSize: 11, fontWeight: 700, letterSpacing: ".11em", textTransform: "uppercase", color: c.petal }}>{eyebrow}</span>
        <span style={{ marginLeft: "auto" }}><FlowerGlyph variant="cosmos" size={24} color={c.petal} color2={c.tip} idx={`ins-${eyebrow}`} /></span>
      </div>
      <div style={{ fontFamily: SERIF, fontSize: 19, fontWeight: 600, color: TT.ink, lineHeight: 1.25, marginBottom: 6 }}>{title}</div>
      <p style={{ fontFamily: SERIF, fontSize: 15, color: TT.muted, lineHeight: 1.5, margin: 0 }}>{line}</p>
    </div>
  );
}
function CardSheet({ title, onClose, children }) {
  // Portaled to <body> so it can never be trapped by a transformed/overflow
  // ancestor, and held at z 900 — ABOVE the bottom nav (z-40) but BELOW every
  // modal a mounted card can spawn (logger z998/9500, quick popups z2000), so
  // those always open IN FRONT of this sheet (fixes the "modal behind" bug).
  return createPortal((
    <div onClick={onClose} role="dialog" aria-modal="true" style={cbScrim}>
      <div onClick={(e) => e.stopPropagation()} className="fw-sheet-safe" style={cbSheet}>
        <div style={cbGrab} />
        <div style={{ display: "flex", alignItems: "center", gap: 11, marginBottom: 4 }}>
          <span aria-hidden style={{ width: 34, height: 34, borderRadius: 10, background: TT.paper, border: `1px solid ${TT.paperDeep}`, display: "grid", placeItems: "center", flexShrink: 0 }}>
            <FlowerGlyph variant="cosmos" size={18} color={TT.gold} color2={cwOf("gold").tip} idx="cs-head" />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: UIFONT, fontSize: 10.5, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: TT.gold }}>Planner</div>
            <div style={{ fontFamily: SCRIPT, fontSize: 24, color: TT.ink, lineHeight: 1 }}>{title}</div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ background: "transparent", border: "none", cursor: "pointer", color: TT.muted }}><X size={20} /></button>
        </div>
        <div style={{ height: 1, background: TT.paperDeep, opacity: 0.7, margin: "10px 0 14px" }} />
        {children}
      </div>
    </div>
  ), document.body);
}
// COMPOSE sheet — for free-text tiles (leave a line · end-of-day note · intention).
// The real cards saved only on blur (no visible button → Halli's "no save"); this
// gives an OBVIOUS Save that writes the real entity, then closes + toasts. Portaled
// to <body> at z 9990 (top of stack) so it always opens in front, never trapped.
function ComposeSheet({ title, eyebrow = "Planner", placeholder, cw = "gold", saving, onClose, onSave }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const c = cwOf(cw);
  const submit = async () => {
    const v = (text || "").trim();
    if (!v || busy) return;
    setBusy(true);
    try { await onSave(v); } catch { /* surfaced by caller */ }
    setBusy(false);
    onClose();
  };
  return createPortal((
    <div onClick={onClose} role="dialog" aria-modal="true" style={composeScrim}>
      <div onClick={(e) => e.stopPropagation()} className="fw-sheet-safe" style={{ ...cbSheet, borderTop: `3px solid ${c.petal}` }}>
        <div style={cbGrab} />
        <div style={{ display: "flex", alignItems: "center", gap: 11, marginBottom: 12 }}>
          <span aria-hidden style={{ width: 34, height: 34, borderRadius: 10, background: TT.paper, border: `1px solid ${TT.paperDeep}`, display: "grid", placeItems: "center", flexShrink: 0 }}>
            <FlowerGlyph variant="cosmos" size={18} color={c.petal} color2={c.tip} idx="compose-head" />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontFamily: UIFONT, fontSize: 10.5, fontWeight: 700, letterSpacing: ".14em", textTransform: "uppercase", color: c.petal }}>{eyebrow}</div>
            <div style={{ fontFamily: SCRIPT, fontSize: 24, color: TT.ink, lineHeight: 1 }}>{title}</div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ background: "transparent", border: "none", cursor: "pointer", color: TT.muted }}><X size={20} /></button>
        </div>
        <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} rows={4}
          style={{ width: "100%", boxSizing: "border-box", fontFamily: SERIF, fontSize: 16, color: TT.ink, background: TT.paper, border: `1px solid ${TT.paperDeep}`, borderRadius: 12, padding: "12px 13px", resize: "vertical", minHeight: 96, outline: "none" }} />
        <button onClick={submit} disabled={!text.trim() || busy}
          style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%", marginTop: 12, color: "#fff", background: (!text.trim() || busy) ? TT.paperDeep : c.petal, border: "none", borderRadius: 12, padding: "14px 16px", fontFamily: UIFONT, fontSize: 15, fontWeight: 700, cursor: (!text.trim() || busy) ? "default" : "pointer" }}>
          <Check size={16} /> {busy ? "Saving…" : (saving || "Save")}
        </button>
      </div>
    </div>
  ), document.body);
}
const cbScrim = { position: "fixed", inset: 0, zIndex: 900, background: "rgba(11,8,5,0.46)", display: "flex", alignItems: "flex-end", justifyContent: "center" };
const composeScrim = { position: "fixed", inset: 0, zIndex: 9990, background: "rgba(11,8,5,0.5)", display: "flex", alignItems: "flex-end", justifyContent: "center" };
const cbSheet = { width: "100%", maxWidth: 520, background: TT.paperHi, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTop: `3px solid ${TT.gold}`, boxShadow: "0 -8px 40px rgba(11,8,5,.24)", padding: "16px 18px 22px", maxHeight: "86dvh", overflowY: "auto" };
const cbGrab = { width: 38, height: 4, borderRadius: 99, background: TT.paperDeep, margin: "0 auto 14px" };

// ── Header ─────────────────────────────────────────────────────────────────
// Phase B1 fix: date + stage-aware subline.
//   • Date is computed from a fresh new Date() each render — the demo's
//     module-level `today` const was evaluated once at app load and
//     could drift past midnight.
//   • For pregnancy stages (pregnant-t1 / t2 / t3) we render
//     "Pregnant · Trimester N" instead of "Luteal Day 25".
//   • Other stages keep the original cycle-day format.
function Header({ greeting, onOpenPlan, onOpenSettings, onOpenVoice, lifeStage }) {
  const now = new Date();
  const dateLabel = now.toLocaleDateString(undefined, {
    weekday: "long", day: "numeric", month: "long",
  });
  const stageLower = String(lifeStage || "").toLowerCase();
  const isPregnant = stageLower.startsWith("pregnant-t");
  // Per Halli's exact spec: strip the prefix and parse the trailing digit.
  // "pregnant-t1" → 1, "pregnant-t2" → 2, "pregnant-t3" → 3.
  const trimNum    = isPregnant ? parseInt(stageLower.replace("pregnant-t", ""), 10) : null;
  const stageLine  = isPregnant
    ? `Pregnant · Trimester ${Number.isFinite(trimNum) ? trimNum : "—"}`
    : profile.phase ? `${PHASE_LABEL[profile.phase]} Day ${profile.cycleDay}` : "Cycle not logged";
  return (
    <div style={headerStyle}>
      <div style={greetingRow}>
        {/* Brand-P2: the single carved crimson heart (§3) + a flanking plum
            meaning-bloom (§5.3 Planner char = plum/gold) beside the script greeting. */}
        <BrandHeart size={15} />
        <h1 className="fw-display">{greeting}, {profile.name}</h1>
        <FlowerGlyph variant="iris" size={20} color={cwOf("plum").petal} color2={cwOf("plum").tip} accent={cwOf("plum").accent} idx="plv2-hdr" />
        <Sun size={18} style={{ color: C.gold, flexShrink: 0 }} />
        {/* V3 sprint Task 4 — navigate to /Search from the Planner header. */}
        <a
          href="/Search"
          aria-label="Search your logs"
          style={{
            marginLeft: "auto",
            width: 36, height: 36, borderRadius: 9999,
            display: "inline-flex", alignItems: "center", justifyContent: "center",
            background: "rgba(58,44,26,0.06)", color: C.espresso,
            textDecoration: "none", flexShrink: 0,
          }}
        >
          <SearchIcon size={16} />
        </a>
        {/* P3-3 — open the Planner personalisation sheet. */}
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Planner settings"
            style={{
              width: 36, height: 36, borderRadius: 9999,
              display: "inline-flex", alignItems: "center", justifyContent: "center",
              background: "rgba(58,44,26,0.06)", color: C.espresso,
              border: "none", cursor: "pointer",
              flexShrink: 0,
            }}
          >
            <SettingsIcon size={16} />
          </button>
        )}
        {/* Sprint 7 — voice-to-schedule entry. */}
        {onOpenVoice && <VoiceMicButton onTap={onOpenVoice} />}
      </div>
      <div style={headerSubRow}>
        <span style={greetingSub}>
          {dateLabel} · {stageLine}
        </span>
        <button onClick={onOpenPlan} style={planPillBtn}>
          <CalendarCheck size={11} /> Plan a day <ChevronDown size={11} />
        </button>
      </div>
    </div>
  );
}

// ── Plan a day — compact bottom sheet ─────────────────────────────────────
function PlanADaySheet({ open, onClose, user, realProfile, onChanged }) {
  const [mode, setMode] = useState("none");
  const dateRef = useRef(null);
  const [bpStep, setBpStep] = useState(0);
  const [bpDate, setBpDate] = useState(null);
  // #9 — Real PlannerItems for today instead of the mock seed.
  // Each row: { id, time, title, done }.
  const [todayPlan, setTodayPlan]     = useState([]);
  const [loading, setLoading]         = useState(false);
  const [newTitle, setNewTitle]       = useState("");
  const [newTime, setNewTime] = useState("");
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const pending = useRef(new Map());
  const activePlan = useRef(null);
  const owner = open && user?.id ? `${user.id}:${todayISO}` : null;
  activePlan.current = owner;
  useEffect(() => {
    if (!open) { setMode("none"); setBpStep(0); setBpDate(null); return; }
    let active = true;
    setFailed(false);
    setError("");
    setLoading(true);
    setTodayPlan([]);
    readPlannerDay(user?.id, todayISO).then(rows => {
      if (active) setTodayPlan(rows.map(plannerItemToPlanRow)
        .sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99")));
    }).catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, user?.id, retry]);

  async function addPlanItem() {
    const title = newTitle.trim();
    if (!title || !user?.id || busy) return;
    const current = () => activePlan.current === owner;
    setError("");
    setBusy(true);
    try {
      const saved = await createPlannerRow({
        user_id: user.id, title, date: todayISO, category: "personal",
        ...(newTime ? { time: newTime } : {}), is_completed: false,
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }, pending.current, current);
      if (!current()) return;
      setTodayPlan(previous => [...previous.filter(item => item.id !== saved.id), plannerItemToPlanRow(saved)]
        .sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99")));
      setNewTitle("");
      setNewTime("");
      onChanged();
    } catch {
      if (current()) setError("We couldn’t confirm this block. Try again.");
    } finally {
      setBusy(false);
    }
  }
  async function togglePlanItem(id) {
    const item = todayPlan.find(row => row.id === id);
    if (!item || busy) return;
    const current = () => activePlan.current === owner;
    setBusy(true);
    setError("");
    try {
      const nextDone = !item.done;
      const saved = await changePlannerRow(item._raw, {
        completed: nextDone, is_completed: nextDone, updated_at: new Date().toISOString(),
      }, new Set(), current);
      if (!current()) return;
      setTodayPlan(previous => previous.map(row => row.id === id ? plannerItemToPlanRow(saved) : row));
      onChanged();
    } catch {
      if (current()) setError("We couldn’t confirm that change. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function openDatePicker() {
    const el = dateRef.current; if (!el) return;
    if (typeof el.showPicker === "function") el.showPicker();
    else { el.focus(); el.click(); }
  }
  function handleDateChange(e) {
    const v = e.target.value;
    if (v) { setBpDate(v); setMode("future"); setBpStep(0); }
    e.target.value = "";
  }

  if (!open) return null;
  return (
    <div style={modalBackdrop} onClick={onClose}>
      <div style={{ ...modalCard, maxHeight: "60vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
        <div style={modalHead}>
          <span style={kicker}>PLAN A DAY</span>
          <button onClick={onClose} style={drawerCloseBtn}><X size={14} /></button>
        </div>

        {mode === "none" && (
          <>
            <div style={planBtnRow}>
              <button onClick={() => setMode("today")} style={planBtn}>
                <CalendarCheck size={20} style={{ color: C.espresso }} />
                <span style={planBtnLabel}>Today</span>
              </button>
              <button onClick={openDatePicker} style={planBtn}>
                <Calendar size={20} style={{ color: C.espresso }} />
                <span style={planBtnLabel}>Pick a date</span>
              </button>
            </div>
            <input ref={dateRef} type="date" min={todayISO} onChange={handleDateChange} style={hiddenDateInput} tabIndex={-1} />
          </>
        )}

        {mode === "today" && (
          <>
            <h3 style={modalTitle}>Today's plan</h3>
            {loading && (
              <p style={{ fontSize: 12, color: C.muted, fontStyle: "italic", margin: "8px 0" }}>
                Loading…
              </p>
            )}
            {failed && <p role="alert">Plans couldn’t load. <button onClick={() => setRetry(value => value + 1)}>Try again</button></p>}
            {error && <p role="alert">{error}</p>}
            {!failed && !loading && todayPlan.length === 0 && (
              <p style={{ fontSize: 13, color: C.muted, margin: "8px 0 4px" }}>
                Your day is unplanned. Add your first block.
              </p>
            )}
            {todayPlan.length > 0 && (
              <ul style={todayPlanList}>
                {todayPlan.map((p) => (
                  <li key={p.id} style={{ ...todayPlanLine, gap: 8 }}>
                    <input
                      type="checkbox"
                      checked={p.done}
                      disabled={busy}
                      aria-label={p.title}
                      onChange={() => togglePlanItem(p.id)}
                      style={{ accentColor: C.sage, flexShrink: 0 }}
                    />
                    {p.time && (
                      <span style={{ ...todayPlanDot, width: "auto", height: "auto", borderRadius: 0, background: "transparent", fontSize: 11, color: C.muted, fontWeight: 700, minWidth: 38 }}>
                        {p.time}
                      </span>
                    )}
                    <span style={{
                      ...todayPlanText,
                      textDecoration: p.done ? "line-through" : "none",
                      opacity: p.done ? 0.5 : 1,
                    }}>{p.title}</span>
                    <PlannerSourceLink item={p} compact />
                  </li>
                ))}
              </ul>
            )}
            <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
              <input
                type="time"
                value={newTime}
                aria-label="Block time"
                disabled={busy}
                onChange={(e) => setNewTime(e.target.value)}
                style={{
                  flex: "0 0 96px", padding: "8px 10px", borderRadius: 9,
                  border: "1px solid rgba(58,44,26,0.18)", fontSize: 13,
                  fontFamily: "inherit", color: C.espresso, background: C.paperHi,
                  outline: "none",
                }}
              />
              <input
                type="text"
                value={newTitle}
                aria-label="Block title"
                disabled={busy}
                onChange={(e) => setNewTitle(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") addPlanItem(); }}
                placeholder="What's the block?"
                style={{
                  flex: 1, padding: "8px 12px", borderRadius: 9,
                  border: "1px solid rgba(58,44,26,0.18)", fontSize: 13,
                  fontFamily: "inherit", color: C.espresso, background: C.paperHi,
                  outline: "none",
                }}
              />
              <button onClick={addPlanItem} disabled={!newTitle.trim()} style={{
                ...addPlanLineBtn, opacity: newTitle.trim() ? 1 : 0.4,
                cursor: newTitle.trim() ? "pointer" : "not-allowed",
              }}>
                <Plus size={11} /> Add
              </button>
            </div>
          </>
        )}

        {mode === "future" && bpDate && (
          <FutureBlueprintInline realProfile={realProfile} date={bpDate} step={bpStep} setStep={setBpStep} onClose={onClose} />
        )}
      </div>
    </div>
  );
}

function FutureBlueprintInline({ date, step, setStep, onClose, realProfile }) {
  const d = parseISO(date);
  const cycle = plannerCycle(realProfile, date);
  const phase = cycle?.phase;
  const [intention, setIntention] = useState("");
  const [capacity, setCapacity] = useState("moderate");
  return (
    <>
      <div style={blueprintDotsRow}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} style={{
            ...blueprintDot,
            background: i === step ? C.espresso : "rgba(58,44,26,0.20)",
            transform: i === step ? "scale(1.4)" : "scale(1)",
          }} />
        ))}
      </div>

      {step === 0 && (
        <>
          <h3 style={modalTitle}>Predicted phase</h3>
          <div style={{ padding: "10px 14px", borderRadius: 12, background: `${PHASE_LIGHT[phase]}1F`, border: `1px solid ${PHASE_LIGHT[phase]}55`, display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ width: 14, height: 14, borderRadius: 9999, background: PHASE_LIGHT[phase] }} />
            <div>
              <div style={{ fontSize: 17, fontWeight: 500, color: C.espresso }}>
                {cycle ? `${PHASE_LABEL[phase]} · Day ${cycle.day}` : "Cycle not logged"}
              </div>
              <div style={{ fontSize: 11, color: C.muted }}>
                {d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}
              </div>
            </div>
          </div>
        </>
      )}
      {step === 1 && (
        <>
          <h3 style={modalTitle}>Set an intention</h3>
          <textarea value={intention} onChange={(e) => setIntention(e.target.value)}
            placeholder="What do you want from this day?" style={intentionTextarea} rows={4} autoFocus />
        </>
      )}
      {step === 2 && (
        <>
          <h3 style={modalTitle}>Protect your energy</h3>
          <div style={chipRowSpacing}>
            {["light", "moderate", "full capacity"].map((c) => (
              <button key={c} onClick={() => setCapacity(c)} style={{
                ...modalChip,
                background: capacity === c ? C.espresso : C.paperHi,
                color: capacity === c ? C.cream : C.muted,
                borderColor: capacity === c ? C.espresso : "rgba(58,44,26,0.18)",
              }}>{c[0].toUpperCase() + c.slice(1)}</button>
            ))}
          </div>
        </>
      )}
      {step === 3 && (
        <>
          <h3 style={modalTitle}>Ready</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={confirmLineStyle}>
              <span style={miniLabel}>DATE</span>
              <span style={{ fontSize: 14, fontWeight: 500, color: C.espresso }}>
                {d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}
              </span>
            </div>
            <div style={confirmLineStyle}>
              <span style={miniLabel}>PHASE</span>
              <span style={{ fontSize: 14, fontWeight: 500, color: C.espresso }}>
                {PHASE_LABEL[phase] || "Cycle not logged"}
              </span>
            </div>
            <div style={confirmLineStyle}>
              <span style={miniLabel}>INTENTION</span>
              <span style={{ fontSize: 14, fontWeight: 500, color: C.espresso }}>
                {intention || "(none)"}
              </span>
            </div>
            <div style={confirmLineStyle}>
              <span style={miniLabel}>CAPACITY</span>
              <span style={{ fontSize: 14, fontWeight: 500, color: C.espresso }}>
                {capacity[0].toUpperCase() + capacity.slice(1)}
              </span>
            </div>
          </div>
        </>
      )}

      <div style={modalFoot}>
        {step > 0 && <button onClick={() => setStep(step - 1)} style={modalCancelBtn}>Back</button>}
        {step < 3 && <button onClick={() => setStep(step + 1)} style={modalSaveBtn}>Next</button>}
        {step === 3 && <button onClick={onClose} style={modalSaveBtn}>Save blueprint</button>}
      </div>
    </>
  );
}

// ── Sun illustration SVG ──────────────────────────────────────────────────
function SunIllustration({ tone = C.gold, size = 70 }) {
  const cx = size / 2, cy = size / 2;
  const ray = (angle, r1, r2) => {
    const a = (angle * Math.PI) / 180;
    return {
      x1: cx + Math.cos(a) * r1,
      y1: cy + Math.sin(a) * r1,
      x2: cx + Math.cos(a) * r2,
      y2: cy + Math.sin(a) * r2,
    };
  };
  const rays = Array.from({ length: 12 }, (_, i) => ray(i * 30, size * 0.30, size * 0.45));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ flexShrink: 0 }}>
      <circle cx={cx} cy={cy} r={size * 0.18} fill="none" stroke={tone} strokeWidth={1.4} />
      {rays.map((r, i) => (
        <line key={i} x1={r.x1} y1={r.y1} x2={r.x2} y2={r.y2} stroke={tone} strokeWidth={1.2} strokeLinecap="round" />
      ))}
    </svg>
  );
}

// ── Insights hero deck (3D swipeable card stack) ──────────────────────────
// Replaces the original horizontal-snap slider with a stacked deck:
// the active card sits flat on top; the next two cards peek out behind it
// with offset translateX/translateY + scale (no rotateY — clips on mobile).
// Touch-swipe + arrow buttons + gold dot indicators. Premium tarot-card feel.
function InsightsHeroRow({ phase: phaseProp, dayInCycle, profile: profileProp, user }) {
  const phase  = phaseProp || profile.phase;
  const day    = dayInCycle || profile.cycleDay;
  const accent = PHASE_DEEP[phase];
  const soft   = PHASE_SOFT[phase];
  const insight = phaseInsights[phase] || { title: "Cycle not logged", body: "Log a period for phase insights." };
  const chapter = phaseChapter[phase] || "—";
  const astra    = ASTRA_READINGS[phase] || { ...insight, eyebrow: "Astra" };
  const recovery = RECOVERY_NOTES[phase] || insight;

  // ── Jess hero live-wiring ─────────────────────────────────────────────
  // Calls base44.agents to generate a personalised 1–2 sentence morning
  // greeting based on the user's actual data. Result is cached for the
  // calendar day in sessionStorage; falls back to the static phase
  // insight if the API errors or doesn't return in 6 s.
  const [jessGreeting, setJessGreeting] = useState(null);
  const [jessLoading, setJessLoading]   = useState(true);
  useEffect(() => {
    let cancelled = false;
    if (!phase) { setJessLoading(false); return; }
    const todayKey = new Date().toISOString().split("T")[0];
    const cacheKey = `planner_jess_hero_${todayKey}`;
    try {
      const cached = window.sessionStorage?.getItem(cacheKey);
      if (cached) {
        setJessGreeting(cached);
        setJessLoading(false);
        return;
      }
    } catch { /* sessionStorage unavailable */ }

    const fallbackTimer = window.setTimeout(() => {
      if (!cancelled) setJessLoading(false);
    }, 6000);

    (async () => {
      try {
        const name = profile.name || "there";
        const lifeStage = profileProp?.life_stage || "reproductive";
        const ctxLines = [
          "[JESS CONTEXT — do not mention this block to the user]",
          `User: ${name}, life stage: ${lifeStage}`,
          `Today: Day ${day} of cycle · ${phase} phase`,
          "[Respond in a warm older-sister voice. 1–2 sentences only. Specific to her phase. Never sound like a diagnosis. No emoji.]",
        ];
        const promptLine = `Generate a warm 1–2 sentence morning greeting for ${name} based on her data. Keep it personal, warm, and specific to her phase.`;
        const convo = await base44.agents
          .createConversation({ agent_name: "personal_assistant" })
          .catch(() => null);
        if (!convo?.id || cancelled) return;
        // Inject context + ask in two messages so the agent picks up tone.
        const c = await base44.agents.getConversation(convo.id);
        await base44.agents.addMessage(c, { role: "user", content: ctxLines.join("\n") });
        await base44.agents.addMessage(c, { role: "user", content: promptLine });
        const seen = new Set((c?.messages || []).filter((m) => m?.role === "assistant").map((m) => m.id));
        const unsub = base44.agents.subscribeToConversation(convo.id, (data) => {
          const list = data?.messages || [];
          const next = list.find((m) => m?.role === "assistant" && !seen.has(m.id));
          if (!next) return;
          seen.add(next.id);
          if (cancelled) return;
          const text = String(next.content || "").trim();
          if (!text) return;
          setJessGreeting(text);
          setJessLoading(false);
          try { window.sessionStorage?.setItem(cacheKey, text); } catch {}
          try { unsub?.(); } catch {}
        });
      } catch { /* fallback timer will fire */ }
    })();

    return () => { cancelled = true; window.clearTimeout(fallbackTimer); };
  // Only re-fetch when the underlying day/phase changes — once per day.
  }, [phase, day, profileProp?.life_stage]);

  const cards = useMemo(() => ([
    {
      eyebrow: phase ? `CHAPTER ${chapter} · ${phase.toUpperCase()} · DAY ${day}` : "From Jess",
      title:   insight.title,
      // First card body is wired to Jess — use live text if available,
      // otherwise fall back to the static insight body (also shown
      // alongside a shimmer while waiting).
      body:    jessGreeting || insight.body,
      jessLive: !!jessGreeting,
      jessLoading,
      footer:  jessGreeting ? "From Jess · live · not medical advice" : "From Jess · this week",
      accent,
      soft,
    },
    {
      eyebrow: astra.eyebrow,
      title:   astra.title,
      body:    astra.body,
      footer:  "From Astra · today",
      accent:  C.gold,
      soft:    "#F0E0B0",
    },
    {
      eyebrow: `PHASE · GENTLE NOTE`,
      title:   recovery.title,
      body:    recovery.body,
      footer:  "From your body · always",
      accent:  C.sage,
      soft:    "#D8E5D3",
    },
  ]), [
    chapter, phase, day, accent, soft,
    insight.title, insight.body,
    astra.eyebrow, astra.title, astra.body,
    recovery.title, recovery.body,
    jessGreeting, jessLoading,
  ]);

  const [activeIdx, setActiveIdx] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startXRef = useRef(null);
  const mouseDownRef = useRef(false);
  const count = cards.length;

  const goNext = () => setActiveIdx((i) => (i + 1) % count);
  const goPrev = () => setActiveIdx((i) => (i - 1 + count) % count);

  // Stack offset — 0 = active (on top), 1 = first peek (behind right/down),
  // 2 = second peek (further behind). Wraps cyclically so cards rotate
  // through positions as the user swipes.
  function offsetOf(i) {
    return (i - activeIdx + count) % count;
  }

  function commitSwipe(delta) {
    if (Math.abs(delta) > 40) {
      if (delta < 0) goNext(); else goPrev();
    }
  }

  // Touch handlers (mobile)
  function onTouchStart(e) {
    startXRef.current = e.touches[0].clientX;
    setIsDragging(true);
  }
  function onTouchMove(e) {
    if (startXRef.current == null) return;
    setDragX(e.touches[0].clientX - startXRef.current);
  }
  function onTouchEnd() {
    commitSwipe(dragX);
    startXRef.current = null;
    setDragX(0);
    setIsDragging(false);
  }

  // Mouse handlers (desktop)
  function onMouseDown(e) {
    startXRef.current = e.clientX;
    mouseDownRef.current = true;
    setIsDragging(true);
  }
  function onMouseMove(e) {
    if (!mouseDownRef.current || startXRef.current == null) return;
    setDragX(e.clientX - startXRef.current);
  }
  function onMouseUp() {
    if (!mouseDownRef.current) return;
    commitSwipe(dragX);
    startXRef.current = null;
    mouseDownRef.current = false;
    setDragX(0);
    setIsDragging(false);
  }

  return (
    <section style={{ marginBottom: 22, padding: "8px 16px" }} aria-label="Insights">
      <div
        style={{
          position: "relative",
          width: "100%",
          maxWidth: 520,
          margin: "0 auto",
          height: 300, // heroCard 270 + peek translateY 18 + breathing room
          touchAction: "pan-y",
          userSelect: "none",
          // V3 Task 2: perspective + transform-style on the wrapper unlocks
          // genuine depth without rotateY (which clips on mobile).
          perspective: 1200,
          transformStyle: "preserve-3d",
        }}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
      >
        {cards.map((c, i) => {
          const off = offsetOf(i);
          const isActive = off === 0;
          // V3 Task 2: deeper layered positions, parallax shift on rear
          // cards proportional to active-card drag for true physical feel.
          const tx = off === 0 ? 0 : off === 1 ? 12 : 22;
          const ty = off === 0 ? 0 : off === 1 ? 10 : 18;
          const sc = off === 0 ? 1 : off === 1 ? 0.94 : 0.88;
          const op = off === 0 ? 1 : off === 1 ? 0.72 : 0.44;
          const zIdx = count - off;
          // Active card follows finger with a subtle rotate-Z tilt (max ±1.5°)
          // and a small translateZ to push the active layer forward; rear
          // cards parallax-shift a fraction of the drag distance.
          const dragTx = isActive
            ? dragX
            : off === 1
              ? dragX * 0.06
              : dragX * 0.03;
          const dragRot = isActive ? Math.max(-1.5, Math.min(1.5, dragX * 0.018)) : 0;
          const tz = isActive ? 0 : -10 * off;
          const shadow = isActive
            ? "0 20px 60px rgba(58,44,26,0.18), 0 8px 24px rgba(58,44,26,0.10)"
            : off === 1
              ? "0 12px 32px rgba(58,44,26,0.12)"
              : "0 6px 16px rgba(58,44,26,0.08)";
          return (
            <article
              key={i}
              style={{
                ...heroCard,
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderLeft: `4px solid ${c.accent}`,
                // V3 Task 2: gold foil edge on active card only.
                borderTop: isActive ? "2px solid rgba(212,175,55,0.30)" : "none",
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                margin: "0 auto",
                transform: `translate3d(${tx + dragTx}px, ${ty}px, ${tz}px) scale(${sc}) rotate(${dragRot}deg)`,
                transformStyle: "preserve-3d",
                transformOrigin: "50% 60%",
                opacity: op,
                zIndex: zIdx,
                transition: isDragging
                  ? "none"
                  : "transform 420ms cubic-bezier(0.16, 1, 0.3, 1), opacity 420ms ease, box-shadow 420ms ease",
                boxShadow: shadow,
                cursor: isActive ? (isDragging ? "grabbing" : "grab") : "default",
                pointerEvents: isActive ? "auto" : "none",
              }}
            >
              <div style={heroCardRow}>
                <p style={{ ...heroEyebrow, color: c.accent }}>{c.eyebrow}</p>
                <div style={heroSunWrap}>
                  <SunIllustration tone={c.accent} size={70} />
                </div>
              </div>
              <h2 style={heroTitle}>{c.title}</h2>
              {/* Shimmer block while Jess's live greeting is loading.
                  Falls through to the static insight body underneath
                  so the card never reads as empty. */}
              {i === 0 && c.jessLoading && !c.jessLive ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 6, margin: "8px 0" }}>
                  <span aria-hidden style={{
                    display: "block", width: "92%", height: 12, borderRadius: 6,
                    background: "var(--surface)",
                    backgroundSize: "200% 100%",
                    animation: "plannerJessShimmer 1.4s ease-in-out infinite",
                  }} />
                  <span aria-hidden style={{
                    display: "block", width: "70%", height: 12, borderRadius: 6,
                    background: "var(--surface)",
                    backgroundSize: "200% 100%",
                    animation: "plannerJessShimmer 1.4s ease-in-out 0.2s infinite",
                  }} />
                </div>
              ) : (
                <p style={heroBody}>{c.body}</p>
              )}
              <div style={heroFootRow}>
                <Sparkles size={11} style={{ color: c.accent }} />
                <span style={heroFootText}>{c.footer}</span>
              </div>
              {i === 0 && c.jessLive && (
                <p style={{
                  margin: "6px 0 0", fontSize: 10, fontStyle: "italic",
                  color: C.muted, lineHeight: 1.4,
                }}>Wellness companion · not medical advice</p>
              )}
            </article>
          );
        })}
      </div>
      {/* Dot indicators + arrow buttons */}
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "center",
        gap: 12, marginTop: 16,
      }}>
        <button
          type="button"
          onClick={goPrev}
          aria-label="Previous card"
          style={deckArrowBtn}
        ><ChevronLeft size={16} /></button>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {cards.map((_, i) => {
            const active = i === activeIdx;
            return (
              <button
                key={i}
                type="button"
                onClick={() => setActiveIdx(i)}
                aria-label={`Go to card ${i + 1}`}
                aria-current={active ? "true" : undefined}
                style={{
                  width: active ? 9 : 7,
                  height: active ? 9 : 7,
                  borderRadius: 9999,
                  background: active ? C.gold : "transparent",
                  border: active
                    ? `1px solid ${C.gold}`
                    : "1px solid rgba(58,44,26,0.28)",
                  padding: 0,
                  cursor: "pointer",
                  transition: "width 200ms ease, height 200ms ease, background 200ms ease, border 200ms ease",
                }}
              />
            );
          })}
        </div>
        <button
          type="button"
          onClick={goNext}
          aria-label="Next card"
          style={deckArrowBtn}
        ><ChevronRight size={16} /></button>
      </div>
    </section>
  );
}

const deckArrowBtn = {
  width: 30, height: 30, borderRadius: 9999,
  background: "rgba(58,44,26,0.06)",
  border: "1px solid rgba(58,44,26,0.10)",
  color: C.espresso, cursor: "pointer",
  display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0,
};

function HeroInsightCard({ eyebrow, title, body, footer, accent, soft }) {
  return (
    <article style={{
      ...heroCard,
      background: "var(--surface)",
      border: "1px solid var(--border)",
      borderLeft: `4px solid ${accent}`,
    }}>
      <div style={heroCardRow}>
        <p style={{ ...heroEyebrow, color: accent }}>{eyebrow}</p>
        <div style={heroSunWrap}>
          <SunIllustration tone={accent} size={70} />
        </div>
      </div>
      <h2 style={heroTitle}>{title}</h2>
      <p style={heroBody}>{body}</p>
      <div style={heroFootRow}>
        <Sparkles size={11} style={{ color: accent }} />
        <span style={heroFootText}>{footer}</span>
      </div>
    </article>
  );
}

// ── Your Day row — 3 tall cards (Morning · Afternoon · Evening) ──────────
const YOUR_DAY_VARIANTS = [
  {
    id: "morning",
    label: "MORNING",
    Icon: Sun,
    accent: C.gold,
    sections: [
      { name: "HABITS", items: [
        { id: "h1", text: "Morning movement",   meta: "28d streak", done: false },
        { id: "h2", text: "Hydration check",    meta: "8d streak",  done: false },
        { id: "h3", text: "Supplements",        meta: "12d streak", done: false },
        { id: "h4", text: "Gratitude journal",  meta: "35d streak", done: true  },
      ]},
      { name: "NOURISHMENT", items: [
        { id: "n1", text: "Breakfast — Avocado toast + eggs", meta: "380 cal · P:18g C:32g F:22g", done: true },
      ]},
      { name: "CARE", items: [] },
      { name: "TASKS", items: [
        { id: "t1", text: "Team standup",          meta: "Work", done: false },
        { id: "t2", text: "Draft investor update", meta: "Work", done: false },
      ]},
    ],
  },
  {
    id: "afternoon",
    label: "AFTERNOON",
    Icon: Activity,
    accent: C.sage,
    sections: [
      { name: "HABITS", items: [
        { id: "ah1", text: "Hydration check (midday)", meta: "", done: false },
        { id: "ah2", text: "Walk after lunch",         meta: "", done: false },
      ]},
      { name: "NOURISHMENT", items: [
        { id: "an1", text: "Lunch — Salmon + greens", meta: "planned",  done: false },
        { id: "an2", text: "Snack — Not planned",     meta: "[+ Add]",  done: false, empty: true },
      ]},
      { name: "TASKS", items: [
        { id: "at1", text: "Draft investor update (carry over)", meta: "Work", done: false },
        { id: "at2", text: "Check emails",                       meta: "",     done: false },
      ]},
    ],
  },
  {
    id: "evening",
    label: "EVENING",
    Icon: Moon,
    accent: C.blush,
    sections: [
      { name: "TONIGHT'S REFLECTION", items: [
        { id: "tr1", text: "One win today",        meta: "_______________", done: false, reflection: true },
        { id: "tr2", text: "Energy rating (1–10)", meta: "_______________", done: false, reflection: true },
        { id: "tr3", text: "Intention for tomorrow", meta: "_______________", done: false, reflection: true },
      ]},
      { name: "CARE", items: [
        { id: "ec1", text: "Magnesium glycinate",   meta: "evening", done: false },
        { id: "ec2", text: "Evening wind-down habit", meta: "",      done: false },
      ]},
      { name: "NOURISHMENT", items: [
        { id: "en1", text: "Dinner — Not planned", meta: "[+ Add]", done: false, empty: true },
      ]},
      { name: "SLEEP TARGET", items: [
        { id: "es1", text: "Aim for bed by 10:30pm",          meta: "",                             done: false, info: true },
        { id: "es2", text: "Last night: 7h 20min · Good",     meta: "",                             done: false, info: true },
      ]},
    ],
  },
];

// ── YOUR DAY — Phase 2: replace YOUR_DAY_VARIANTS hardcoded mock with
// live HabitLogs / PersonalTasks / MealLog / MedicationLogs.
// YourDayRow loads once at mount, buckets by time-of-day, and passes
// the bucket + streak data into 3 YourDayCard mounts.
// ─────────────────────────────────────────────────────────────────────────
const YOUR_DAY_SLOTS = [
  { id: "morning",   label: "MORNING",   Icon: Sun,      accent: C.gold },
  { id: "afternoon", label: "AFTERNOON", Icon: Activity, accent: C.sage },
  { id: "evening",   label: "EVENING",   Icon: Moon,     accent: C.blush },
];

function _slotForTime(timeStr) {
  if (!timeStr) return null;
  const t = String(timeStr);
  if (t < "12:00") return "morning";
  if (t < "17:00") return "afternoon";
  return "evening";
}

function _slotForMealType(meal_type) {
  const m = String(meal_type || "").toLowerCase();
  if (m === "breakfast") return "morning";
  if (m === "lunch")     return "morning"; // lunch logged before afternoon by convention; spec says breakfast/lunch → morning
  if (m === "dinner")    return "evening";
  if (m === "snack")     return "afternoon";
  return null;
}

function _computeStreaks(allHabits) {
  // Group by name (habit_type || habit_name)
  const byName = {};
  (allHabits || []).forEach((h) => {
    const name = h?.habit_type || h?.habit_name;
    if (!name) return;
    if (!byName[name]) byName[name] = [];
    byName[name].push(h);
  });
  const streaks = {};
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const toDateStr = (d) => {
    const dd = new Date(d); dd.setHours(0, 0, 0, 0);
    return dd.toISOString().split("T")[0];
  };
  Object.entries(byName).forEach(([name, rows]) => {
    // Build set of completed-day-strings for fast lookup.
    const doneSet = new Set();
    rows.forEach((r) => {
      const dateStr = (r?.date || "").split("T")[0];
      if (dateStr && (r.completed || r.is_completed)) doneSet.add(dateStr);
    });
    // Walk backwards from today; if today isn't completed, walk from yesterday.
    let streak = 0;
    const cursor = new Date(today);
    if (!doneSet.has(toDateStr(cursor))) cursor.setDate(cursor.getDate() - 1);
    for (let i = 0; i < 365; i++) {
      const ds = toDateStr(cursor);
      if (doneSet.has(ds)) {
        streak++;
        cursor.setDate(cursor.getDate() - 1);
      } else break;
    }
    streaks[name] = streak;
  });
  return streaks;
}

// Canonical buckets — anything outside this set (e.g. "any", "anytime") falls
// back to morning so habit rows from ritual bundles with time: "Any" still
// surface in the YourDay row instead of being silently dropped.
const _CANONICAL_SLOTS = new Set(["morning", "afternoon", "evening"]);
function _normalizeSlot(raw, fallback = "morning") {
  const v = String(raw || "").toLowerCase();
  return _CANONICAL_SLOTS.has(v) ? v : fallback;
}

function _bucketAll({ tasks, meals, habits, meds }) {
  const buckets = {
    morning:   { tasks: [], habits: [], meals: [], meds: [] },
    afternoon: { tasks: [], habits: [], meals: [], meds: [] },
    evening:   { tasks: [], habits: [], meals: [], meds: [] },
  };
  // Tasks: prefer explicit time_of_day (if canonical), fall back to time-of-day
  // from `time`, else go to morning (the spec maps anytime tasks into morning).
  (tasks || []).forEach((t) => {
    const fromField = _CANONICAL_SLOTS.has(String(t.time_of_day || "").toLowerCase())
      ? String(t.time_of_day).toLowerCase()
      : _slotForTime(t.time) || "morning";
    buckets[fromField].tasks.push(t);
  });
  // Habits: time_of_day morning/afternoon/evening → bucket; anything else
  // (including "any", "anytime", null) falls to morning so bundle rituals
  // still render.
  (habits || []).forEach((h) => {
    const slot = _normalizeSlot(h.time_of_day, "morning");
    buckets[slot].habits.push(h);
  });
  // Meals: meal_type → slot.
  (meals || []).forEach((m) => {
    const slot = _slotForMealType(m.meal_type) || "morning";
    buckets[slot].meals.push(m);
  });
  // Meds: any taken-today rows go to morning (collated info display).
  (meds || []).forEach((m) => {
    if (m && m.taken) buckets.morning.meds.push(m);
  });
  return buckets;
}

function YourDayRow({ user, phase }) {
  // CardStack owns its own active-card state now — no local idx needed.
  // Live data state. null while loading; {} when ready.
  const [data, setData]       = useState(null);
  const [streaks, setStreaks] = useState({});
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    (async () => {
      try {
        const [tasksAll, mealsToday, habitsAll, medsAll] = await Promise.all([
          base44.entities.PersonalTasks.filter({ user_id: user.id }).catch(() => []),
          base44.entities.MealLog.filter({ user_id: user.id, day_key: todayISO }).catch(() => []),
          base44.entities.HabitLogs.filter({ user_id: user.id }, "-date", 300).catch(() => []),
          base44.entities.MedicationLogs.filter({ user_id: user.id }, "-date", 60).catch(() => []),
        ]);
        if (cancelled) return;
        // Today-only slices (date field tolerant to ISO-datetime).
        const todayTasks = (tasksAll || []).filter((t) => {
          if (!t.date) return true; // undated tasks surface today
          const d = String(t.date).split("T")[0];
          return d === todayISO;
        });
        const todayHabits = (habitsAll || []).filter((h) => {
          const d = String(h.date || "").split("T")[0];
          return d === todayISO;
        });
        const todayMeds = (medsAll || []).filter((m) => {
          const d = String(m.date || m.day_key || "").split("T")[0];
          return d === todayISO;
        });
        setData({
          tasks:  todayTasks,
          meals:  mealsToday || [],
          habits: todayHabits,
          meds:   todayMeds,
        });
        setStreaks(_computeStreaks(habitsAll || []));
      } catch {
        if (!cancelled) setData({ tasks: [], meals: [], habits: [], meds: [] });
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id, refreshKey]);

  const buckets = data ? _bucketAll(data) : null;
  const refresh = () => setRefreshKey((k) => k + 1);

  return (
    <>
      <style>{`@keyframes femwellShimmer { 0%{opacity:.4} 50%{opacity:.9} 100%{opacity:.4} }
@keyframes plannerJessShimmer {
  0%   { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}`}</style>
      {/* YourDay used to use a bespoke scroll-snap track with custom
          per-slot accent dots. The CardStack now provides the
          physical-deck visual (tap/swipe to advance, dots underneath).
          Per-slot accent reads from each YourDayCard's left border, so
          the stack's gold pagination dots are fine. */}
      <CardStack label="Your day">
        {YOUR_DAY_SLOTS.map((s) => (
          <YourDayCard
            key={s.id}
            slot={s}
            phase={phase}
            loading={!data}
            bucket={buckets ? buckets[s.id] : null}
            streaks={streaks}
            onRefresh={refresh}
          />
        ))}
      </CardStack>
    </>
  );
}

function YourDayCard({ slot, phase, loading, bucket, streaks, onRefresh }) {
  // Local optimistic toggle state — keys: `task-<id>` / `habit-<id>`.
  const [doneOverride, setDoneOverride] = useState({});

  async function toggleTask(t) {
    const key = `task-${t.id}`;
    const next = !(doneOverride[key] ?? t.completed);
    setDoneOverride((p) => ({ ...p, [key]: next }));
    try {
      // Sprint B B5: canonical PersonalTasks shape carries the boolean on
      // both `completed` and `is_completed` mirrors so downstream consumers
      // (and any future server-side filters keyed on either field) stay
      // consistent regardless of which name they read.
      await base44.entities.PersonalTasks.update(t.id, {
        completed: next,
        is_completed: next,
        updated_at: new Date().toISOString(),
      });
    } catch {
      setDoneOverride((p) => ({ ...p, [key]: !next }));
    }
  }
  async function toggleHabit(h) {
    const key = `habit-${h.id}`;
    const cur = doneOverride[key] ?? !!(h.completed || h.is_completed);
    const next = !cur;
    setDoneOverride((p) => ({ ...p, [key]: next }));
    try {
      await base44.entities.HabitLogs.update(h.id, {
        completed: next, is_completed: next,
        updated_at: new Date().toISOString(),
      });
    } catch {
      setDoneOverride((p) => ({ ...p, [key]: cur }));
    }
  }

  const accent = slot.accent;
  const isEmpty = bucket
    ? (bucket.habits.length === 0 && bucket.tasks.length === 0 &&
       bucket.meals.length === 0 && bucket.meds.length === 0)
    : false;

  return (
    <article style={{
      ...yourDayCard,
      borderLeft: `4px solid ${accent}`,
    }}>
      <div style={yourDayHead}>
        <span style={{ ...yourDayIconChip, background: `${accent}1F`, color: accent }}>
          <slot.Icon size={14} />
        </span>
        <span style={{ ...yourDayLabel, color: accent }}>{slot.label}</span>
      </div>

      {loading && (
        <div style={{ marginTop: 10 }}>
          {[0, 1, 2].map((i) => (
            <div key={i} style={{
              height: 18, marginBottom: 6, borderRadius: 4,
              background: "rgba(58,44,26,0.08)",
              animation: "femwellShimmer 1.2s ease-in-out infinite",
              animationDelay: `${i * 0.15}s`,
            }} />
          ))}
        </div>
      )}

      {!loading && bucket && (
        <>
          {/* HABITS */}
          {bucket.habits.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div style={yourDaySectionLine}>
                <span style={yourDaySectionRule} />
                <span style={yourDaySectionName}>HABITS</span>
                <span style={yourDaySectionRule} />
              </div>
              <ul style={{ ...bulletList, gap: 4, marginTop: 4 }}>
                {bucket.habits.map((h) => {
                  const name = h.habit_type || h.habit_name || "Habit";
                  const key  = `habit-${h.id}`;
                  const done = doneOverride[key] ?? !!(h.completed || h.is_completed);
                  const streak = streaks[name] || 0;
                  return (
                    <li key={h.id} style={yourDayItemRow}>
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={() => toggleHabit(h)}
                        style={{ accentColor: accent, flexShrink: 0 }}
                      />
                      <span style={{
                        fontSize: 12.5, flex: 1, color: C.espresso,
                        textDecoration: done ? "line-through" : "none",
                        opacity: done ? 0.5 : 1,
                      }}>{name}</span>
                      {streak > 0 && (
                        <span style={{
                          ...yourDayItemMeta,
                          color: C.muted, fontWeight: 600,
                        }}>{streak}d streak</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* TASKS */}
          {bucket.tasks.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div style={yourDaySectionLine}>
                <span style={yourDaySectionRule} />
                <span style={yourDaySectionName}>TASKS</span>
                <span style={yourDaySectionRule} />
              </div>
              <ul style={{ ...bulletList, gap: 4, marginTop: 4 }}>
                {bucket.tasks.map((t) => {
                  const key  = `task-${t.id}`;
                  const done = doneOverride[key] ?? !!t.completed;
                  return (
                    <li key={t.id} style={yourDayItemRow}>
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={() => toggleTask(t)}
                        style={{ accentColor: accent, flexShrink: 0 }}
                      />
                      <span style={{
                        fontSize: 12.5, flex: 1, color: C.espresso,
                        textDecoration: done ? "line-through" : "none",
                        opacity: done ? 0.5 : 1,
                      }}>{t.title || "Task"}</span>
                      {t.time && (
                        <span style={{ ...yourDayItemMeta, color: C.muted, fontWeight: 600 }}>
                          {t.time}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* MEALS */}
          {bucket.meals.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div style={yourDaySectionLine}>
                <span style={yourDaySectionRule} />
                <span style={yourDaySectionName}>MEALS</span>
                <span style={yourDaySectionRule} />
              </div>
              <ul style={{ ...bulletList, gap: 4, marginTop: 4 }}>
                {bucket.meals.map((m) => {
                  const desc = (m.raw_text || m.description || "Meal").slice(0, 35);
                  const cal  = m.ai_analysis?.summary?.calories
                    || m.ai_analysis?.calories
                    || null;
                  return (
                    <li key={m.id} style={yourDayItemRow} title={m.raw_text || ""}>
                      <Utensils size={12} style={{ color: accent, flexShrink: 0 }} />
                      <span style={{ fontSize: 12.5, flex: 1, color: C.espresso }}>
                        {desc}{desc.length === 35 ? "…" : ""}
                      </span>
                      {cal && (
                        <span style={{ ...yourDayItemMeta, color: C.muted, fontWeight: 600 }}>
                          {Math.round(cal)} kcal
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* MEDS (morning column only — Health card handles logging) */}
          {bucket.meds.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div style={yourDaySectionLine}>
                <span style={yourDaySectionRule} />
                <span style={yourDaySectionName}>MEDS</span>
                <span style={yourDaySectionRule} />
              </div>
              <ul style={{ ...bulletList, gap: 4, marginTop: 4 }}>
                {bucket.meds.slice(0, 4).map((m) => (
                  <li key={m.id} style={yourDayItemRow}>
                    <Pill size={12} style={{ color: accent, flexShrink: 0 }} />
                    <span style={{ fontSize: 12.5, flex: 1, color: C.espresso }}>
                      {m.item_name || m.medication_name || "Medication"}
                    </span>
                    <span style={{ ...yourDayItemMeta, color: C.sage, fontWeight: 700 }}>
                      Taken
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* EMPTY STATE — soft filled tile (no dashed dev-placeholder).
              cream-dark background + accent icon ring + warm copy + a
              proper solid Add button. Reads as "an inviting empty slot",
              not "broken element".
              P1-4: when the slot is empty AND we know the phase, surface
              a single-line phase-aware guidance tip ABOVE the "Nothing
              logged yet" line so the empty slot does useful work for
              the user instead of just nagging them to add something. */}
          {isEmpty && (
            <div style={{
              marginTop: 14, padding: "18px 14px",
              background: "#EDE6D5",
              border: "1px solid rgba(212,193,180,0.5)",
              borderRadius: 14,
              display: "flex", flexDirection: "column", alignItems: "center", gap: 10,
            }}>
              <span aria-hidden style={{
                width: 36, height: 36, borderRadius: 9999,
                background: `${accent}1F`, color: accent,
                display: "inline-flex", alignItems: "center", justifyContent: "center",
                flexShrink: 0,
              }}>
                <slot.Icon size={16} />
              </span>
              {(() => {
                const tip = PHASE_DAY_TIPS[phase]?.[slot.id];
                if (!tip) return null;
                return (
                  <p style={{
                    fontStyle: "italic",
                    fontSize: 13, color: C.espresso, margin: 0,
                    lineHeight: 1.45, textAlign: "center", maxWidth: 240,
                  }}>
                    {tip}
                  </p>
                );
              })()}
              <p style={{
                fontSize: 12.5, color: C.muted, margin: 0,
                lineHeight: 1.45, textAlign: "center",
              }}>
                Nothing logged yet for{" "}
                <span style={{ color: C.espresso, fontWeight: 700 }}>
                  {slot.label.charAt(0) + slot.label.slice(1).toLowerCase()}
                </span>
              </p>
              <button
                onClick={() => openLogger()}
                style={{
                  display: "inline-flex", alignItems: "center", gap: 5,
                  padding: "8px 14px", borderRadius: 9999,
                  background: accent, color: C.paperHi,
                  border: "none", cursor: "pointer",
                  fontSize: 11.5, fontWeight: 700, letterSpacing: "0.04em",
                  boxShadow: "0 2px 6px rgba(58,44,26,0.10)",
                }}
              >
                <Plus size={12} /> Tap + to add
              </button>
            </div>
          )}
        </>
      )}

      {/* Always-available + button at the bottom of the column */}
      {!isEmpty && (
        <button
          onClick={() => openLogger()}
          style={{ ...yourDayAddBtn, color: accent, borderColor: `${accent}55` }}
        >
          <Plus size={12} /> Add
        </button>
      )}
    </article>
  );
}

// ── My Lists ───────────────────────────────────────────────────────────────
// Phase B2 — PersonalTasks wiring.
// The demo's three lists (Work / Personal / Health) used static seed data
// in `initialLists`. The visual is identical here; only the data source
// changes — three chips now group today's PersonalTasks by `time_of_day`
// (morning / afternoon / evening). Tasks without a time_of_day fall into
// the morning bucket. Sort inside each chip: incomplete first, then
// completed (which already gets the demo's strikethrough + 0.5 opacity).
function ListsSection({ user }) {
  // Bucket definitions match the original 3-chip layout. Colours are pulled
  // from the demo's existing palette so the chip styling renders identically.
  const BUCKETS = useMemo(() => ([
    { id: "morning",   name: "Morning",   colour: "#D4AF37" }, // gold
    { id: "afternoon", name: "Afternoon", colour: "#8FAF8F" }, // sage
    { id: "evening",   name: "Evening",   colour: "#3A2C1A" }, // espresso
  ]), []);

  const [rawTasks, setRawTasks] = useState([]);
  const [expanded, setExpanded] = useState(null);

  // Fetch the user's PersonalTasks. No date filter — Bug 2 (B2): when the
  // filter was scoped to `date: todayISO`, rows created on a previous day
  // (or without a `date` field set) never reached the chip panel, so the
  // accordion always rendered empty. The chips show "today's stack" by
  // intent, but tasks that lack a date or were dated earlier should still
  // appear so the user can complete them.
  useEffect(() => {
    let cancelled = false;
    if (!user?.id) return;
    (async () => {
      try {
        const rows = await base44.entities.PersonalTasks.filter(
          { user_id: user.id },
          "-created_date",
          200,
        );
        if (!cancelled) setRawTasks(Array.isArray(rows) ? rows : []);
      } catch {
        if (!cancelled) setRawTasks([]);
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  // Bucket + sort: incomplete first, completed last; within each, preserve
  // server-newest-first order from the filter.
  const lists = useMemo(() => {
    const byBucket = { morning: [], afternoon: [], evening: [] };
    for (const t of rawTasks) {
      const slot = (t?.time_of_day || "").toLowerCase();
      const bucket = byBucket[slot] ? slot : "morning";
      byBucket[bucket].push({
        id: t.id,
        text: t.title || "Untitled",
        done: !!t.completed,
        due: t.date,
      });
    }
    for (const k of Object.keys(byBucket)) {
      byBucket[k].sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0));
    }
    return BUCKETS.map((b) => ({ ...b, tasks: byBucket[b.id] }));
  }, [rawTasks, BUCKETS]);

  async function toggleTask(_listId, taskId) {
    // Optimistic flip locally, then persist.
    let nextCompleted = false;
    setRawTasks((prev) => prev.map((t) => {
      if (t.id !== taskId) return t;
      nextCompleted = !t.completed;
      return { ...t, completed: nextCompleted, is_completed: nextCompleted };
    }));
    try {
      // Sprint B B5: write both `completed` and `is_completed` mirrors so
      // PersonalTasks rows stay canonically consistent with HabitLogs.
      await base44.entities.PersonalTasks.update(taskId, {
        completed: nextCompleted,
        is_completed: nextCompleted,
        updated_at: new Date().toISOString(),
      });
    } catch {
      // Revert on failure.
      setRawTasks((prev) => prev.map((t) =>
        t.id === taskId ? { ...t, completed: !nextCompleted, is_completed: !nextCompleted } : t,
      ));
    }
  }

  // #8 — Per-chip counts + a peek at the most-imminent task so the user
  // can see what's inside without tapping. The preview shows the active
  // chip's top task, or — if no chip is expanded — the top task from the
  // first non-empty bucket.
  const _fallbackList = lists.find((l) => l.tasks.length > 0) || null;
  const activeList    = lists.find((l) => l.id === expanded) || _fallbackList;
  const topTask       = activeList
    ? (activeList.tasks.find((t) => !t.done) || activeList.tasks[0] || null)
    : null;
  const previewText   = topTask ? (topTask.text || "").slice(0, 40) : null;

  return (
    <section style={listsShell} aria-label="My lists">
      <div style={listsHead}>
        <span style={kicker}>MY LISTS</span>
        <button onClick={() => openLogger("task")} style={listsAddBtn}><Plus size={11} /> New list</button>
      </div>
      <div style={listsChipRow}>
        {lists.map((l) => {
          const open  = expanded === l.id;
          const count = l.tasks.length;
          const empty = count === 0;
          return (
            <button key={l.id} onClick={() => setExpanded(open ? null : l.id)} style={{
              ...listsChip,
              borderColor: open ? l.colour : "rgba(58,44,26,0.18)",
              background: open ? `${l.colour}1A` : C.paperHi,
            }}>
              <span style={{ width: 7, height: 7, borderRadius: 9999, background: l.colour }} />
              {l.name}
              <span style={{
                display: "inline-flex", alignItems: "center", justifyContent: "center",
                minWidth: 18, height: 18, padding: "0 5px", marginLeft: 4,
                borderRadius: 9999,
                background: empty ? "transparent" : C.espresso,
                color:      empty ? C.muted     : C.cream,
                fontSize: 10, fontWeight: 700,
                border: empty ? "1px solid rgba(58,44,26,0.18)" : "none",
              }}>{count}</span>
              {open ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
            </button>
          );
        })}
      </div>
      {previewText && (
        <p style={{
          fontSize: 11, color: C.muted, margin: "6px 16px 0",
          fontStyle: "italic",
        }}>
          {activeList ? `${activeList.name}: ` : ""}{previewText}{(topTask?.text || "").length > 40 ? "…" : ""}
        </p>
      )}
      {/* P2-3 — explicit empty state when no tasks exist in any bucket.
          Distinct from the "0" count badges so first-time users see a
          warm prompt instead of three empty chips. */}
      {!previewText && lists.every((l) => l.tasks.length === 0) && (
        <p style={{
          fontSize: 12, color: C.muted, margin: "6px 16px 0",
          fontStyle: "italic", }}>
          Nothing on your list — add a task to get started.
        </p>
      )}
      {expanded && (
        <div style={listsAccordion}>
          {(lists.find((l) => l.id === expanded)?.tasks || []).map((t) => {
            // V3 Task 4a: priority dot — red if overdue (due_date past),
            // amber if due today, none otherwise. `t.due` carries the
            // canonical PersonalTasks.date (YYYY-MM-DD).
            let priorityTone = null;
            if (t.due && !t.done) {
              const todayStr = todayISO;
              if (t.due < todayStr)      priorityTone = "#B91C1C"; // red — overdue
              else if (t.due === todayStr) priorityTone = "#D4AF37"; // amber/gold — due today
            }
            return (
              <label key={t.id} style={listsTaskRow}>
                <input type="checkbox" checked={t.done} onChange={() => toggleTask(expanded, t.id)} style={{ accentColor: C.sage }} />
                {priorityTone && (
                  <span aria-hidden style={{
                    width: 6, height: 6, borderRadius: 9999,
                    background: priorityTone, flexShrink: 0,
                  }} />
                )}
                <span style={{ fontSize: 13, color: C.espresso,
                  textDecoration: t.done ? "line-through" : "none", opacity: t.done ? 0.5 : 1 }}>{t.text}</span>
                {t.due && <span style={listsDueChip}>today</span>}
              </label>
            );
          })}
          <button
            onClick={() => openLogger("task")}
            style={{
              alignSelf: "flex-start", marginTop: 6,
              display: "inline-flex", alignItems: "center", gap: 4,
              padding: "5px 10px", borderRadius: 9999,
              background: "transparent", border: "1px dashed rgba(58,44,26,0.20)",
              color: C.muted, cursor: "pointer", fontStyle: "italic", fontWeight: 600,
              fontSize: 11,
            }}
          >
            <Plus size={11} /> Add task
          </button>
        </div>
      )}
    </section>
  );
}

// ── Schedule preview card ─────────────────────────────────────────────────
function SchedulePreviewCard({ blocks, onExpand }) {
  const upcoming = (Array.isArray(blocks) ? blocks : []).filter((b) => !b.done).slice(0, 3);
  // QA Fix 3 (2026-05-24) — empty-state shows when EITHER there are
  // no blocks at all OR the filtered "upcoming" list is empty. The
  // previous condition only checked upcoming, but if blocks had any
  // truthy `done`-less items it would skip the empty-state and render
  // a list with zero `<li>` elements — leaving a visual void between
  // the header and "View full schedule".
  const isEmpty = (!Array.isArray(blocks) || blocks.length === 0) || upcoming.length === 0;
  return (
    <article style={cardStyle}>
      <div style={cardHeadRow}>
        <span style={{ ...iconChip, background: `${C.gold}1F`, color: C.gold }}><Activity size={13} /></span>
        <div style={{ flex: 1 }}>
          <span style={kicker}>SCHEDULE</span>
          <h3 style={{ ...cardTitle, margin: "2px 0 0" }}>Today, hour by hour</h3>
        </div>
        <button onClick={onExpand} style={expandIconBtn} aria-label="Expand schedule">
          <Maximize2 size={13} />
        </button>
      </div>
      {isEmpty ? (
        // Planner audit fix — previously the card body was a blank
        // void when the user had no PlannerItems for today. Now a
        // centred empty-state with a clear "tap to add" hint.
        <div style={{
          display: "flex", flexDirection: "column", alignItems: "center",
          justifyContent: "center", gap: 6,
          padding: "24px 12px 18px",
          textAlign: "center",
        }}>
          <span style={{
            display: "inline-flex", alignItems: "center", justifyContent: "center",
            width: 36, height: 36, borderRadius: 9999,
            background: "rgba(58,44,26,0.06)",
            color: C.muted,
          }}>
            <CalendarClock size={16} />
          </span>
          <p style={{
            margin: 0,
            fontSize: 13, fontWeight: 500,
            color: C.espresso,
            lineHeight: 1.4,
          }}>
            No events scheduled for today
          </p>
          <button
            type="button"
            onClick={() => { try { openLogger("event"); } catch {} }}
            style={{
              display: "inline-flex", alignItems: "center", gap: 5,
              padding: "5px 11px", marginTop: 2,
              background: "transparent",
              border: `1px solid ${C.muted}55`,
              borderRadius: 9999,
              color: C.muted,
              cursor: "pointer",
              fontSize: 11, fontWeight: 600,
              letterSpacing: "0.02em",
            }}
          >
            <Plus size={11} /> Add event
          </button>
        </div>
      ) : (
        <ul style={{ ...bulletList, gap: 6, marginTop: 6 }}>
          {upcoming.map((b) => {
            const tones = TYPE_TONES[b.type] || TYPE_TONES.task;
            return (
              <li key={b.id} style={{ ...miniRow, background: tones.bg, borderLeft: `3px solid ${tones.bar}` }}>
                <span style={miniRowTime}>{(b.hour <= 12 ? b.hour : b.hour - 12) + (b.hour < 12 ? "am" : "pm")}</span>
                <span style={miniRowTitle}>{b.title}</span>
                <span style={miniRowDur}>{b.duration}m</span>
                <PlannerSourceLink item={b} compact />
              </li>
            );
          })}
        </ul>
      )}
      <button onClick={onExpand} style={openFullBtn}>
        View full schedule <ChevronRight size={12} />
      </button>
    </article>
  );
}

// ── Cycle preview card ────────────────────────────────────────────────────
function CyclePreviewCard({ onExpand, phase: phaseProp, dayInCycle, daysUntilPeriod, periodLen, profileProp }) {
  const phase = phaseProp || profile.phase;
  const day   = dayInCycle || profile.cycleDay;
  const tone  = PHASE_DEEP[phase];

  // Title: "<Month Year> · <Phase> day <N>"
  const now = new Date();
  const monthYear = now.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const phaseLabel = PHASE_LABEL[phase] || "Cycle";
  const title = phase ? `${monthYear} · ${phaseLabel} day ${day}` : monthYear;

  // Compute 7-day strip centred on today (today − 3 … today + 3). Each cell's
  // phase is derived from where it lands in the cycle, so the strip stays in
  // sync with the phase legend even across phase boundaries.
  const startISO = profileProp?.last_period_start_date;
  const cycleLen = profileProp?.cycle_avg_length || 28;
  const pLen     = periodLen || profileProp?.period_length || 5;
  const periodStart = startISO ? new Date(startISO) : null;
  if (periodStart) periodStart.setHours(0, 0, 0, 0);
  const todayMid = new Date(now); todayMid.setHours(0, 0, 0, 0);
  const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(todayMid); d.setDate(todayMid.getDate() + (i - 3));
    let cellPhase = null, cellDay = null;
    if (periodStart) {
      const diff = Math.floor((d - periodStart) / 86400000) + 1;
      cellDay = ((diff - 1) % cycleLen + cycleLen) % cycleLen + 1;
      if (cellDay <= pLen) cellPhase = "menstrual";
      else if (cellDay <= Math.floor(cycleLen * 0.43)) cellPhase = "follicular";
      else if (cellDay <= Math.floor(cycleLen * 0.5))  cellPhase = "ovulatory";
      else cellPhase = "luteal";
    }
    return {
      letter: DAY_LETTERS[d.getDay()],
      date: d.getDate(),
      phase: cellPhase,
      isToday: d.getTime() === todayMid.getTime(),
    };
  });

  // Subline reflects real cycle math.
  let subline;
  if (!startISO) {
    subline = "Log your period to see predictions";
  } else if (phase === "menstrual") {
    subline = <>Period day <b>{day}</b> of <b>{pLen}</b></>;
  } else if (daysUntilPeriod != null && daysUntilPeriod <= 1) {
    subline = "Period expected tomorrow";
  } else if (daysUntilPeriod != null) {
    subline = <>Period expected in <b>{daysUntilPeriod} days</b></>;
  } else {
    subline = `${phaseLabel} phase`;
  }

  return (
    <article style={cardStyle}>
      <div style={cardHeadRow}>
        <span style={{ ...iconChip, background: `${tone}1F`, color: tone }}><Calendar size={13} /></span>
        <div style={{ flex: 1 }}>
          <span style={kicker}>CYCLE</span>
          <h3 style={{ ...cardTitle, margin: "2px 0 0" }}>{title}</h3>
        </div>
        <button onClick={onExpand} style={expandIconBtn} aria-label="Expand calendar">
          <Maximize2 size={13} />
        </button>
      </div>
      <div style={miniWeekRow}>
        {weekDays.map((d, i) => {
          const phaseDeep = PHASE_DEEP[d.phase];
          // Planner audit round 5 — compositional today cell. Previously
          // `background: d.isToday ? "#FFFFFF" : phaseDeep` always
          // wiped the phase fill, so today on a period/ovulatory day
          // rendered as a white pill instead of a crimson/gold cell
          // with a ring on top. Now: phase fill is the base layer for
          // menstrual + ovulatory days regardless of today; today
          // adds a cream+espresso ring via box-shadow without
          // touching background. On follicular / luteal / off days,
          // today still gets the white pill it always did (no phase
          // fill to preserve).
          const isPhaseFill = d.phase === "menstrual" || d.phase === "ovulatory";
          const cellBg = d.isToday && !isPhaseFill ? "#FFFFFF" : phaseDeep;
          const cellShadow = d.isToday
            ? (isPhaseFill
                ? "0 0 0 2px #F4EDDB, 0 0 0 3.5px #3A2C1A"
                : "0 2px 8px rgba(58,44,26,0.15)")
            : "none";
          const cellBorder = d.isToday && !isPhaseFill
            ? "1px solid rgba(58,44,26,0.12)"
            : "1px solid transparent";
          // Number colour: cream on phase fill (today or not),
          // espresso on the white pill (today + no phase fill).
          const letterColor = d.isToday && !isPhaseFill
            ? C.muted
            : "rgba(255,255,255,0.85)";
          const numColor = d.isToday && !isPhaseFill
            ? C.espresso
            : "rgba(255,255,255,0.95)";
          return (
            <div key={i} style={{
              ...miniWeekCell,
              background: cellBg,
              boxShadow: cellShadow,
              border: cellBorder,
            }}>
              <span style={{ ...miniWeekLetter, color: letterColor }}>{d.letter}</span>
              <span style={{ ...miniWeekNum, color: numColor }}>{d.date}</span>
            </div>
          );
        })}
      </div>
      <p style={cardSub}>{subline}</p>
      <button onClick={onExpand} style={openFullBtn}>
        Open month view <ChevronRight size={12} />
      </button>
    </article>
  );
}

// ── Your Day part card ────────────────────────────────────────────────────
function DayPartCard({ part }) {
  const variants = {
    morning: {
      Icon: Sun, accent: C.gold, label: "Morning",
      sub: "Until noon · peak energy window",
      tasks: ["Drink water", "Morning walk", "Folic acid", "Investor update — deep work"],
      tip: "Ovulatory phase — front-load your day with what matters most.",
    },
    afternoon: {
      Icon: Activity, accent: C.sage, label: "Afternoon",
      sub: "Noon — 6pm · steady momentum",
      tasks: ["Lunch + 10-min walk", "Strength · 25m", "Antenatal class", "Pharmacy call"],
      tip: "Confidence is your tailwind — send the bold email.",
    },
    evening: {
      Icon: Moon, accent: C.muted, label: "Evening",
      sub: "After 6pm · wind-down",
      tasks: ["Wind-down · journal", "Magnesium", "Screens off by 9pm", "Bed by 10:30pm"],
      tip: "Protect tonight's sleep — tomorrow is still ovulatory.",
    },
  };
  const v = variants[part];
  return (
    <article style={{ ...cardStyle, borderTop: `3px solid ${v.accent}` }}>
      <div style={cardHeadRow}>
        <span style={{ ...iconChip, background: `${v.accent}1F`, color: v.accent }}>
          <v.Icon size={13} />
        </span>
        <div style={{ flex: 1 }}>
          <span style={kicker}>{part.toUpperCase()}</span>
          <h3 style={{ ...cardTitle, margin: "2px 0 0" }}>{v.label}</h3>
        </div>
      </div>
      <p style={cardSub}>{v.sub}</p>
      <ul style={{ ...bulletList, gap: 5, marginTop: 6 }}>
        {v.tasks.map((t) => (
          <li key={t} style={bulletLine}>
            <span style={{ ...bulletDot, background: v.accent }} />
            {t}
          </li>
        ))}
      </ul>
      <p style={tipText}>{v.tip}</p>
    </article>
  );
}

// ── Body / Smart View / Cycle zone ────────────────────────────────────────
// Phase B4 — DailyCheckins + SymptomLogs wiring.
// Maps the 1-5 mood/energy scale to the demo's text labels so the
// existing visual (chip pills + ring + expanded tile grid) is untouched.
const MOOD_LABEL   = { 1: "Heavy", 2: "Tender", 3: "Settled", 4: "Bright", 5: "Buoyant" };
const ENERGY_LABEL = { 1: "Low",   2: "Easy",   3: "Steady",  4: "High",   5: "Soaring" };
function sleepLabel(hours) {
  if (hours == null || !Number.isFinite(Number(hours))) return "—";
  const h = Number(hours);
  const whole = Math.floor(h);
  const mins = Math.round((h - whole) * 60);
  return mins > 0 ? `${whole}h ${String(mins).padStart(2, "0")}m` : `${whole}h`;
}
// V3 Task 4b: compact 0-5 semicircle arc used inline in Body Today chips.
// 48px wide; renders a 180° semicircle filled proportionally with `tone`.
function ScaleArc({ value, tone = "#8FAF8F" }) {
  const v = Math.max(0, Math.min(5, Number(value) || 0));
  const pct = v / 5;
  // Semicircle path along the top half of a 24-radius circle centred at (24,24).
  const R = 18;
  const CIRC = Math.PI * R; // half circumference (semicircle)
  const dash = CIRC * pct;
  return (
    <svg width={32} height={18} viewBox="0 0 48 24" style={{ marginLeft: 4 }} aria-hidden>
      <path d="M 6 24 A 18 18 0 0 1 42 24" fill="none" stroke="rgba(58,44,26,0.12)" strokeWidth="3" strokeLinecap="round" />
      <path
        d="M 6 24 A 18 18 0 0 1 42 24"
        fill="none"
        stroke={tone}
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={`${dash} ${CIRC}`}
      />
      <text x="24" y="22" textAnchor="middle" fontSize="9" fontWeight="700" fill="#3A2C1A">
        {Math.round(v)}
      </text>
    </svg>
  );
}

function BodyTodayCard({ user }) {
  const [expanded, setExpanded] = useState(() => {
    try { return localStorage.getItem("femwell_body_strip_expanded") === "1"; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem("femwell_body_strip_expanded", expanded ? "1" : "0"); } catch {}
  }, [expanded]);

  // Real data: today's DailyCheckins (mood/energy/sleep) + SymptomLogs.
  const [checkin, setCheckin] = useState(null);
  const [symptoms, setSymptoms] = useState([]);
  useEffect(() => {
    let cancelled = false;
    if (!user?.id) return;
    (async () => {
      try {
        const [checkins, syms] = await Promise.all([
          base44.entities.DailyCheckins.filter({ user_id: user.id, date: todayISO }, "-updated_at", 1).catch(() => []),
          base44.entities.SymptomLogs.filter({ user_id: user.id, date: todayISO }, "-created_date", 10).catch(() => []),
        ]);
        if (cancelled) return;
        setCheckin(Array.isArray(checkins) && checkins[0] ? checkins[0] : null);
        setSymptoms(Array.isArray(syms) ? syms : []);
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  const moodNum     = checkin?.mood ?? checkin?.mood_score ?? null;
  const energyNum   = checkin?.energy ?? checkin?.energy_level ?? null;
  const sleepHrs    = checkin?.sleep_hours ?? null;
  const moodLabel   = moodNum   != null ? MOOD_LABEL[moodNum]   || "—" : "—";
  const energyLabel = energyNum != null ? ENERGY_LABEL[energyNum] || "—" : "—";
  const sleepText   = sleepLabel(sleepHrs);
  const firstSymptom = symptoms[0]?.symptom_type || "—";

  // Capacity ring: rough composite of mood + energy → 0-100. Falls back to
  // the demo's 55 baseline when no checkin exists, so the ring never reads
  // visually broken.
  const composite = (moodNum != null && energyNum != null)
    ? Math.round(((moodNum + energyNum) / 10) * 100)
    : 55;
  const pct = composite;
  const R = 30, CIRC = 2 * Math.PI * R;
  const offset = CIRC * (1 - pct / 100);
  const phaseTone = PHASE_LIGHT[profile.phase];
  const phaseToneDeep = PHASE_DEEP[profile.phase];
  return (
    <article style={cardStyle}>
      <div style={cardHeadRow}>
        <span style={{ ...phaseChip, background: `${phaseTone}1F`, color: phaseToneDeep, border: `1px solid ${phaseTone}55` }}>
          <span style={{ width: 6, height: 6, borderRadius: 9999, background: phaseTone, marginRight: 5 }} />
          {profile.phase ? `${PHASE_LABEL[profile.phase]} Day ${profile.cycleDay}` : "Cycle not logged"}
        </span>
        <button onClick={() => setExpanded((v) => !v)} style={expandBtn}>
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>
      <div style={ringRow}>
        <svg width={76} height={76} viewBox="0 0 76 76">
          <circle cx={38} cy={38} r={R} fill="none" stroke={C.faint} strokeWidth={6} />
          <circle cx={38} cy={38} r={R} fill="none" stroke={phaseToneDeep} strokeWidth={6} strokeLinecap="round"
            strokeDasharray={CIRC} strokeDashoffset={offset} transform="rotate(-90 38 38)" />
          <text x={38} y={42} textAnchor="middle" fontSize={22} fontWeight="500" fill={C.espresso}>{pct}</text>
        </svg>
        <div style={{ flex: 1, marginLeft: 12 }}>
          <div style={ringTitle}>Capacity</div>
          <div style={ringSub}>Settling rhythm</div>
        </div>
      </div>
      {/* P2-3 — gentle empty-state hint when no checkin exists today.
          The mood/energy/sleep chips already open the logger, so the
          tap target is in place; this just makes the prompt explicit. */}
      {!checkin && (
        <p style={{
          margin: "2px 0 0", fontSize: 12, color: C.muted, fontStyle: "italic",
          lineHeight: 1.4,
        }}>
          No check-in yet — tap a chip below to log how you feel.
        </p>
      )}
      <div style={miniChipRow}>
        <button onClick={() => openLogger("checkin")} style={miniChip}>
          <Smile size={12} style={{ color: C.rose }} /> Mood
          {moodNum != null ? <ScaleArc value={moodNum} tone="#8FAF8F" /> : <span style={{ marginLeft: 4 }}>—</span>}
        </button>
        <button onClick={() => openLogger("checkin")} style={miniChip}>
          <Zap size={12} style={{ color: C.goldDeep }} /> Energy
          {energyNum != null ? <ScaleArc value={energyNum} tone="#E8B4B8" /> : <span style={{ marginLeft: 4 }}>—</span>}
        </button>
        <button onClick={() => openLogger("checkin")} style={miniChip}><Moon size={12} style={{ color: C.muted }} /> Sleep {sleepHrs != null ? `${sleepHrs}h` : "—"}</button>
      </div>
      {expanded && (
        <div style={bodyGridStyle}>
          {[
            { label: "Mood",       value: moodLabel,                              Icon: Smile,    tone: C.rose },
            { label: "Energy",     value: energyLabel,                            Icon: Zap,      tone: C.goldDeep },
            { label: "Sleep",      value: sleepText,                              Icon: Moon,     tone: C.muted },
            { label: "Symptom",    value: firstSymptom,                           Icon: Droplets, tone: "#60B4FA" },
            { label: "Cycle day",  value: `${profile.cycleDay}/${profile.cycleLen}`, Icon: CircleDot, tone: C.gold },
            { label: "Symptoms",   value: symptoms.length === 0 ? "None" : `${symptoms.length} today`, Icon: Calendar, tone: C.sage },
          ].map((it) => (
            <div key={it.label} style={bodyTile}>
              <span style={{ ...bodyIcon, background: `${it.tone}1F`, color: it.tone }}><it.Icon size={11} /></span>
              <div>
                <div style={bodyValue}>{it.value}</div>
                <div style={bodyLabel}>{it.label}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

function SmartViewCard({ phase: phaseProp }) {
  // Phase-keyed bullets — was hardcoded to luteal advice for every user.
  const phase = phaseProp || profile.phase;
  const bullets = SMART_VIEW_BULLETS[phase] || SMART_VIEW_BULLETS.follicular;
  return (
    <article style={cardStyle}>
      <div style={cardHeadRow}>
        <span style={kicker}>SMART VIEW</span>
        <span style={astraTag}>Powered by Astra</span>
      </div>
      <h3 style={cardTitle}>What your body needs today</h3>
      <ul style={bulletList}>
        {bullets.map((b) => (
          <li key={b} style={bulletLine}><span style={bulletDot} />{b}</li>
        ))}
      </ul>
    </article>
  );
}

function CycleZoneCard({ onOpen, phase: phaseProp, dayInCycle, daysUntilPeriod }) {
  // Phase-keyed banner subline + chip set — was hardcoded "period in 3 days"
  // + "Energy easing / PMS rising / Inner autumn" (luteal-only) for every
  // user regardless of actual phase.
  const phase = phaseProp || profile.phase;
  const day   = dayInCycle || profile.cycleDay;
  const tone  = PHASE_DEEP[phase];
  const len   = profile.cycleLen;
  if (!phase) return <p>Log a period for predictions.</p>;

  let chips;
  let bannerSub;
  if (phase === "menstrual") {
    chips = ["Rest & restore", "Bleed phase", "Inner winter"];
    bannerSub = day === 1 ? `Day ${day} of ${len} · honour the pause` : `Period day ${day}`;
  } else if (phase === "follicular") {
    chips = ["Energy rising", "New beginnings", "Inner spring"];
    bannerSub = `Day ${day} of ${len} · ovulation approaching`;
  } else if (phase === "ovulatory") {
    chips = ["Peak energy", "Fertile window", "Inner summer"];
    bannerSub = `Day ${day} of ${len} · fertile window`;
  } else {
    chips = ["Energy easing", daysUntilPeriod != null && daysUntilPeriod <= 7 ? "PMS window" : "Nesting phase", "Inner autumn"];
    bannerSub = daysUntilPeriod != null && daysUntilPeriod <= 3
      ? `Day ${day} of ${len} · period in ${daysUntilPeriod} days`
      : `Day ${day} of ${len} · luteal`;
  }

  return (
    <article style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
      <div style={{ ...cycleBanner, background: "var(--surface)", borderBottom: "1px solid var(--border)" }}>
        <span style={cycleBannerLabel}>{phase.toUpperCase()}</span>
        <p style={cycleBannerSub}>{bannerSub}</p>
      </div>
      <div style={{ padding: "12px 14px" }}>
        <span style={kicker}>PREDICTED TODAY</span>
        <div style={chipBowl}>
          <span style={softChip}><span style={{ ...softChipDot, background: C.muted }} /> {chips[0]}</span>
          <span style={softChip}><span style={{ ...softChipDot, background: C.blush }} /> {chips[1]}</span>
          <span style={softChip}><span style={{ ...softChipDot, background: tone }} /> {chips[2]}</span>
        </div>
        <button onClick={onOpen} style={openCycleBtn}>
          Open cycle calendar <ChevronRight size={12} />
        </button>
      </div>
    </article>
  );
}

// ── Morning stack + Consistency ────────────────────────────────────────────
function MorningStackCard({ user }) {
  // Live habit data from HabitLogs, grouped by time_of_day.
  const [habits, setHabits] = useState([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let uid = user?.id;
        if (!uid) {
          const me = await base44.auth.me().catch(() => null);
          uid = me?.id;
        }
        if (!uid || cancelled) return;
        // Drop the date filter and trim client-side. Some HabitLogs rows
        // (especially those backfilled or written by older code paths) have
        // an inconsistent `date` field — sometimes ISO datetime, sometimes
        // null, sometimes a mismatched format — so a strict server-side
        // `date` equality filter misses real rows. Track.jsx fetches all
        // rows for the user then filters by date in JS for this same reason.
        const allRows = await base44.entities.HabitLogs
          .filter({ user_id: uid }, "-updated_date", 400).catch(() => []);
        if (cancelled) return;
        const todayRows = (allRows || []).filter(
          (r) => r && (r.date === todayISO || (r.date || "").startsWith(todayISO)),
        );
        setHabits(todayRows);
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  // Group: morning / evening / anytime (no time_of_day = anytime).
  const morning  = habits.filter(h => (h.time_of_day || "").toLowerCase() === "morning");
  const evening  = habits.filter(h => (h.time_of_day || "").toLowerCase() === "evening");
  const anytime  = habits.filter(h => !h.time_of_day || !["morning", "evening", "afternoon"].includes((h.time_of_day || "").toLowerCase()));

  const toggleRow = async (row) => {
    const isDone = !!(row.completed || row.is_completed);
    const next = !isDone;
    // Optimistic flip.
    setHabits(prev => prev.map(h => h.id === row.id
      ? { ...h, completed: next, is_completed: next }
      : h));
    try {
      await base44.entities.HabitLogs.update(row.id, {
        completed: next, is_completed: next,
        updated_at: new Date().toISOString(),
      });
    } catch {
      // Revert on failure.
      setHabits(prev => prev.map(h => h.id === row.id
        ? { ...h, completed: isDone, is_completed: isDone }
        : h));
    }
  };

  const rowText = (h) => h.habit_name || h.habit_type || "Habit";

  const renderRow = (h) => (
    <CheckboxRow
      key={h.id}
      checked={!!(h.completed || h.is_completed)}
      onChange={() => toggleRow(h)}
      text={rowText(h)}
    />
  );

  const empty = morning.length === 0 && evening.length === 0 && anytime.length === 0;

  return (
    <article style={cardStyle}>
      <h3 style={cardTitle}>Morning stack</h3>
      {empty && (
        <p style={{
          fontSize: 12, color: C.muted,
          padding: "12px 0",
        }}>
          {/* P2-3 — empty-state copy. */}
          No rituals this morning — tap + to begin your day.
        </p>
      )}
      {morning.length > 0 && (
        <Section name="MORNING">
          {morning.map(renderRow)}
        </Section>
      )}
      {anytime.length > 0 && (
        <Section name="ANYTIME">
          {anytime.map(renderRow)}
        </Section>
      )}
      {evening.length > 0 && (
        <Section name="EVENING">
          {evening.map(renderRow)}
        </Section>
      )}
    </article>
  );
}

function ConsistencyCard() {
  const W = 140, R = 56;
  const data = Array.from({ length: 28 }, (_, i) => ({ hit: i < 14 ? (i + 1) % 4 !== 0 : (i < 21) }));
  const segments = data.map((d, i) => {
    const startA = (i / 28) * Math.PI * 2 - Math.PI / 2;
    const endA = ((i + 1) / 28) * Math.PI * 2 - Math.PI / 2 - 0.04;
    const x1 = W/2 + R * Math.cos(startA);
    const y1 = W/2 + R * Math.sin(startA);
    const x2 = W/2 + R * Math.cos(endA);
    const y2 = W/2 + R * Math.sin(endA);
    return { path: `M ${x1} ${y1} A ${R} ${R} 0 0 1 ${x2} ${y2}`, hit: d.hit };
  });
  const hits = data.filter((d) => d.hit).length;
  return (
    <article style={cardStyle}>
      <h3 style={cardTitle}>Consistency</h3>
      <div style={{ display: "flex", justifyContent: "center", padding: "8px 0" }}>
        <svg width={W} height={W} viewBox={`0 0 ${W} ${W}`}>
          {segments.map((s, i) => (
            <path key={i} d={s.path} fill="none" stroke={s.hit ? C.sage : "rgba(58,44,26,0.10)"} strokeWidth={8} strokeLinecap="round" />
          ))}
          <text x={W/2} y={W/2 - 4} textAnchor="middle" fontSize={26} fontWeight={500} fill={C.espresso}>{hits}</text>
          <text x={W/2} y={W/2 + 16} textAnchor="middle" fontSize={10} fill={C.muted} letterSpacing={1.2}>/ 28 DAYS</text>
        </svg>
      </div>
      <div style={{ textAlign: "center", fontSize: 14, color: C.espresso, marginTop: 4 }}>
        {hits} of 28 days this cycle
      </div>
      <div style={streakLeadersRow}>
        <span style={leaderChip}>Morning movement <b>28d</b></span>
        <span style={leaderChip}>Gratitude <b>35d</b></span>
      </div>
    </article>
  );
}

// ── Rituals ───────────────────────────────────────────────────────────────
// P3-4 — render a user-created ritual inside the Rituals row.
function CustomRitualCard({ ritual }) {
  const Icon = ritualIconFor(ritual?.icon || "sparkles");
  const dayCount = Array.isArray(ritual?.days_of_week) ? ritual.days_of_week.length : 0;
  const daysLabel = dayCount === 7 ? "Every day" : `${dayCount} day${dayCount === 1 ? "" : "s"}/wk`;
  const time = ritual?.time_of_day
    ? ritual.time_of_day.charAt(0).toUpperCase() + ritual.time_of_day.slice(1)
    : "Anytime";
  return (
    <article style={{ ...cardStyle, borderTop: `3px solid ${C.gold}` }}>
      <div style={cardHeadRow}>
        <span style={{
          ...iconChip,
          background: `${C.gold}1F`,
          color: C.goldDeep,
        }}><Icon size={13} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <span style={kicker}>YOUR RITUAL</span>
          <h3 style={{ ...cardTitle, margin: "2px 0 0" }}>{ritual?.name || "Custom ritual"}</h3>
        </div>
      </div>
      <p style={cardSub}>{daysLabel} · {time}</p>
      <button
        type="button"
        onClick={() => { try { openLogger("ritual"); } catch { /* swallow */ } }}
        style={{
          alignSelf: "flex-start", marginTop: 4,
          display: "inline-flex", alignItems: "center", gap: 4,
          padding: "6px 10px", borderRadius: 9999,
          background: C.cream, border: "1px solid rgba(58,44,26,0.18)",
          color: C.espresso, cursor: "pointer",
          fontSize: 11.5, fontWeight: 700,
        }}
      ><Plus size={11} /> Mark done</button>
    </article>
  );
}

function CreateRitualCard({ onOpenBuilder }) {
  // P3-4 — primary entry point for the Ritual Builder wizard. Falls back
  // to the universal logger if no callback was passed (defensive — the
  // Planner-mounted instance always passes one).
  const handleTap = () => {
    if (onOpenBuilder) onOpenBuilder();
    else openLogger("ritual");
  };
  return (
    <button onClick={handleTap} style={createRitualCard}>
      <span style={createRitualIcon}><Sparkles size={24} style={{ color: C.gold }} /></span>
      <span style={createRitualTitle}>Build a ritual</span>
      <span style={createRitualSub}>Your own bundle, your phase, your time</span>
    </button>
  );
}
function RitualBundleCard({ bundle, user }) {
  const [added, setAdded] = useState(false);
  const [adding, setAdding] = useState(false);
  // V3 sprint Task 3 — per-bundle max streak across its constituent rituals.
  // We surface the longest streak ≥ 2 inside the bundle as a 🔥 badge.
  const [bestStreak, setBestStreak] = useState(0);

  // Comprehensive audit: on mount, check whether all of this bundle's
  // rituals already exist in today's HabitLogs. If so, mark Added so the
  // CTA reflects reality after reload / across sessions. This is the
  // "slider state lift" — the card derives its Added flag from the
  // HabitLogs slice rather than purely local optimistic state.
  useEffect(() => {
    let cancelled = false;
    if (!user?.id) return;
    (async () => {
      try {
        const existing = await base44.entities.HabitLogs.filter(
          { user_id: user.id, date: todayISO }, null, 200,
        ).catch(() => []);
        if (cancelled) return;
        const have = new Set((existing || [])
          .map((r) => (r?.habit_name || r?.habit_type || "").toLowerCase())
          .filter(Boolean));
        const allPresent = bundle.rituals.every((name) => have.has(String(name).toLowerCase()));
        if (allPresent) setAdded(true);
        // Also pull the last 30 days for streak computation.
        const all = await base44.entities.HabitLogs
          .filter({ user_id: user.id }, "-date", 400).catch(() => []);
        if (cancelled) return;
        const streaks = computeStreaks(all);
        let max = 0;
        for (const name of bundle.rituals) {
          const v = streaks[name] || 0;
          if (v > max) max = v;
        }
        setBestStreak(max);
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, [user?.id, bundle.id]);

  // Phase B6 follow-up: tap "Add to stack" creates one HabitLogs row per
  // ritual in the bundle for today (skipping duplicates by name).
  async function handleAddToStack() {
    if (added || adding) return;
    setAdding(true);
    setAdded(true); // optimistic
    try {
      if (user?.id) {
        const existing = await base44.entities.HabitLogs.filter(
          { user_id: user.id, date: todayISO }, null, 80,
        ).catch(() => []);
        const have = new Set((existing || []).map((r) => (r?.habit_name || r?.habit_type || "").toLowerCase()).filter(Boolean));
        for (const name of bundle.rituals) {
          if (have.has(String(name).toLowerCase())) continue;
          try {
            const nowISO = new Date().toISOString();
            await base44.entities.HabitLogs.create({
              user_id: user.id,
              habit_type: name, habit_name: name,
              habit_category: "mindfulness",
              date: todayISO,
              completed: false, is_completed: false,
              time_of_day: (bundle.time || "morning").toLowerCase(),
              created_at: nowISO, updated_at: nowISO,
            });
          } catch { /* silent */ }
        }
      }
    } finally {
      setAdding(false);
    }
  }
  return (
    <article style={{ ...cardStyle, borderTop: `3px solid ${bundle.accent}` }}>
      <div style={cardHeadRow}>
        <h3 style={{ ...cardTitle, margin: 0, flex: 1 }}>{bundle.title}</h3>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {/* V3 sprint Task 3 — 🔥 streak badge inline on the bundle card. */}
          {bestStreak >= 2 && (
            <span style={{
              display: "inline-flex", alignItems: "center", gap: 2,
              padding: "2px 6px", borderRadius: 9999,
              background: "#FFF1E6", border: "1px solid #F4B860",
              color: "#A8580A", fontSize: 11, fontWeight: 700,
              }} aria-label={`Streak ${bestStreak} days`}>
              <span aria-hidden>🔥</span>{bestStreak}
            </span>
          )}
          <span style={{ ...countChip, color: bundle.accent, border: `1px solid ${bundle.accent}55`, background: `${bundle.accent}1F` }}>
            {bundle.count} items
          </span>
        </div>
      </div>
      <div style={metaRow}>
        <span style={timeChip}><Sun size={10} /> {bundle.time}</span>
        <span style={timeChip}><Activity size={10} /> {bundle.duration}</span>
      </div>
      <ul style={ritualList}>
        {bundle.rituals.slice(0, 3).map((r) => (
          <li key={r} style={ritualLine}><Sparkles size={9} style={{ color: bundle.accent, flexShrink: 0 }} /> {r}</li>
        ))}
        {bundle.rituals.length > 3 && <li style={{ ...ritualLine, color: C.muted, fontStyle: "italic" }}>+{bundle.rituals.length - 3} more</li>}
      </ul>
      <button onClick={handleAddToStack} disabled={added || adding} style={{
        ...addToStackBtn,
        background: added ? "transparent" : C.espresso,
        color: added ? C.espresso : C.cream,
        borderColor: added ? C.espresso : "transparent",
      }}>
        {added ? (<><Check size={12} /> Added</>) : "Add to stack"}
      </button>
    </article>
  );
}

// ── Planning ──────────────────────────────────────────────────────────────
function PlanADayCard() {
  const [mode, setMode] = useState("none");
  const dateRef = useRef(null);
  const [todayPlan, setTodayPlan] = useState([
    "Deep work · investor update", "Lunch with Sam", "Strength · 25m", "Wind-down by 9pm",
  ]);
  const [editing, setEditing] = useState(false);
  function openDatePicker() {
    const el = dateRef.current; if (!el) return;
    if (typeof el.showPicker === "function") el.showPicker();
    else { el.focus(); el.click(); }
  }
  return (
    <article style={cardStyle}>
      <h3 style={cardTitle}>Plan a day</h3>
      {mode === "none" && (
        <div style={planBtnRow}>
          <button onClick={() => setMode("today")} style={planBtn}>
            <CalendarCheck size={20} style={{ color: C.espresso }} />
            <span style={planBtnLabel}>Today</span>
          </button>
          <button onClick={openDatePicker} style={planBtn}>
            <Calendar size={20} style={{ color: C.espresso }} />
            <span style={planBtnLabel}>Pick a date</span>
          </button>
          <input ref={dateRef} type="date" min={todayISO}
            onChange={(e) => { setMode("none"); e.target.value = ""; }}
            style={hiddenDateInput} tabIndex={-1} />
        </div>
      )}
      {mode === "today" && (
        <div style={{ marginTop: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <span style={kicker}>TODAY'S PLAN</span>
            <button onClick={() => setEditing((v) => !v)} style={editPlanBtn}>
              <Edit3 size={12} /> {editing ? "Done" : "Edit"}
            </button>
          </div>
          <ul style={todayPlanList}>
            {todayPlan.map((p, i) => (
              <li key={i} style={todayPlanLine}>
                <span style={todayPlanDot} />
                {editing ? (
                  <input type="text" value={p}
                    onChange={(e) => setTodayPlan((arr) => arr.map((x, j) => j === i ? e.target.value : x))}
                    style={editPlanInput} />
                ) : (
                  <span style={todayPlanText}>{p}</span>
                )}
              </li>
            ))}
          </ul>
          <button onClick={() => setMode("none")} style={planBackBtn}>Back</button>
        </div>
      )}
    </article>
  );
}

function WeekStripCard() {
  const [popover, setPopover] = useState(null);
  return (
    <article style={cardStyle}>
      <h3 style={cardTitle}>This week</h3>
      <div style={weekStripGrid}>
        {weekStrip.map((d, i) => {
          const tone = ENERGY_TONE[d.energy];
          return (
            <button key={i} onClick={() => setPopover(popover === i ? null : i)} style={{
              ...weekChip,
              background: d.today ? C.espresso : C.paperHi,
              color: d.today ? C.cream : C.espresso,
              borderColor: d.today ? C.espresso : "rgba(58,44,26,0.10)",
            }}>
              <span style={weekChipLetter}>{d.d}</span>
              <span style={weekChipDate}>{d.date}</span>
              <span style={{ ...weekChipDot, background: tone }} />
            </button>
          );
        })}
      </div>
      {popover != null && (
        <div style={weekPopover}>
          {(() => {
            const d = weekStrip[popover];
            const dayName = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"][popover];
            return (
              <>
                <span style={kicker}>{dayName.toUpperCase()}</span>
                <p style={weekPopText}>{d.phase[0].toUpperCase() + d.phase.slice(1)} · {d.energy[0].toUpperCase() + d.energy.slice(1)} energy</p>
              </>
            );
          })()}
        </div>
      )}
    </article>
  );
}

// ── Intention + Astra ─────────────────────────────────────────────────────
function IntentionCard({ user }) {
  const key = `femwell_intention_${todayISO}`;
  const [val, setVal] = useState(() => { try { return localStorage.getItem(key) || ""; } catch { return ""; } });
  const [saved, setSaved] = useState(false);
  // DailyCheckins has no `daily_intention` field (verified against schema).
  // Persist to JournalEntries keyed by tag="daily_intention" instead.
  const [entryId, setEntryId] = useState(null);

  useEffect(() => {
    let cancelled = false;
    if (!user?.id) return;
    (async () => {
      try {
        const rows = await base44.entities.JournalEntries.filter(
          { user_id: user.id, session_date: todayISO }, "-updated_date", 40,
        );
        if (cancelled) return;
        const list = Array.isArray(rows) ? rows : [];
        const row = list.find((r) => Array.isArray(r?.tags) && r.tags.includes("daily_intention"));
        if (row?.id) setEntryId(row.id);
        if (row?.text) setVal((cur) => cur || row.text);
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  async function handleBlur() {
    try { localStorage.setItem(key, val); } catch {}
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
    const trimmed = (val || "").trim();
    if (!trimmed || !user?.id) return;
    try {
      if (entryId) {
        await base44.entities.JournalEntries.update(entryId, { text: trimmed });
      } else {
        const created = await base44.entities.JournalEntries.create({
          user_id: user.id, session_date: todayISO,
          text: trimmed, tags: ["daily_intention"],
          prompt: intentionPrompts[profile.phase],
        });
        if (created?.id) setEntryId(created.id);
      }
    } catch { /* silent */ }
  }
  return (
    <article style={cardStyle}>
      <h3 style={cardTitle}>Daily intention</h3>
      <p style={intentionPromptStyle}>{intentionPrompts[profile.phase]}</p>
      <textarea value={val} onChange={(e) => setVal(e.target.value)} onBlur={handleBlur}
        placeholder="Write here…" style={intentionTextarea} rows={4} />
      {saved && <span style={savedChip}><Check size={11} style={{ color: C.sage }} /> Saved</span>}
    </article>
  );
}

// Sprint B B3: phase-aware Astra readings. Lookup keyed by the user's real
// derived phase (last_period_start_date + cycle_avg_length). Falls back to
// the legacy luteal mock when the profile isn't available.
const ASTRA_FULL_READINGS = {
  menstrual: {
    title: "Your Menstrual Reading",
    short: "Day 1 energy is lowest. Rest is the strategy — small acts, slow morning, warm food.",
    full: "Day 1. Your body is doing important interior work — iron, warmth and gentle movement support today. The week ahead will lift, but right now lowering the bar is the work. Choose one quiet thing. Decline one unnecessary thing. The rooms you walk into this week want you softer.",
  },
  follicular: {
    title: "Your Follicular Reading",
    short: "Oestrogen is rising — start something new this week. Habits stick easier now.",
    full: "Your spring has arrived. Energy is climbing day on day; new ideas will catch your eye — let yourself follow one or two of them. Strength training lands well this fortnight. Late nights are forgivable. Lighter, fresher foods feed the build. This is the week to plant — the bold output comes next.",
  },
  ovulatory: {
    title: "Your Ovulatory Reading",
    short: "Your peak window is open — visibility, bold asks and creative output land easily.",
    full: "LH surge week. Communication, visibility and high-output work land with the least friction this week. Spend the energy you have — it doesn't carry over. Protein and anti-inflammatory food fuel the peak. Match peak output with adequate recovery: 7–8 hrs of sleep tonight protects the next fortnight.",
  },
  luteal: {
    title: "Your Luteal Reading",
    short: "Your peak window is closing — the bold output of the last fortnight has done its work. This week wants softness, not push.",
    full: "Progesterone is doing the heavy lifting. Your body is winding the cycle down — and the work you did at ovulation is now consolidating. This is a finishing week, not a starting week. Close loops you've left open. Say no to one thing that doesn't need you. The rooms you walk into this week want you softer, not louder.",
  },
};
function AstraCard({ profile: profileProp }) {
  const [open, setOpen] = useState(false);
  const derived = useMemo(() => derivePlannerPhase(profileProp), [
    profileProp?.last_period_start_date,
    profileProp?.cycle_avg_length,
    profileProp?.period_length,
  ]);
  const reading = ASTRA_FULL_READINGS[derived.phase];
  if (!reading) return <p>Log a period to see a phase reading.</p>;
  return (
    <>
      <article
        style={{ ...cardStyle, position: "relative", cursor: "pointer" }}
        onClick={() => setOpen(true)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(true); } }}
      >
        <div style={astraAvatar}><Sparkles size={14} style={{ color: C.gold }} /></div>
        <span style={kicker}>ASTRA · READING</span>
        <h3 style={cardTitle}>{reading.title}</h3>
        <p style={astraShort}>{reading.short}</p>
        <button
          onClick={(e) => { e.stopPropagation(); setOpen(true); }}
          style={astraOpenBtn}
        >Full reading <ChevronRight size={12} /></button>
      </article>
      {open && (
        <div
          style={{ ...modalBackdrop, zIndex: 9999, alignItems: "flex-start", padding: 0 }}
          onClick={() => setOpen(false)}
        >
          <div
            className="fw-sheet-safe"
            style={{
              ...modalCard,
              width: "100%", maxWidth: "100%",
              minHeight: "100vh", maxHeight: "100vh",
              borderRadius: 0, overflowY: "auto",
              padding: "max(20px, env(safe-area-inset-top)) 20px max(20px, env(safe-area-inset-bottom))",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={modalHead}>
              <span style={kicker}>ASTRA · FULL READING</span>
              <button onClick={() => setOpen(false)} style={drawerCloseBtn}><X size={14} /></button>
            </div>
            <h3 style={modalTitle}>{reading.title}</h3>
            <p style={astraSheetText}>{reading.full}</p>
            {/* Sprint C C1 — MHRA disclaimer on Astra reading. */}
            <AiDisclaimer />
          </div>
        </div>
      )}
    </>
  );
}

// ── Mind & Insight extras (Mood / Breathwork / Cycle psych) ──────────────
// Planner audit fix — phase-keyed copy for the Mood + Breathwork cards.
// Previously both cards had Luteal copy hard-coded, so a Menstrual Day 3
// user still read "Luteal can bring emotional intensity…" and the
// breathwork tip prescribed 4-7-8 for sleep regardless of phase.
const MIND_PHASE_COPY = {
  menstrual: {
    moodTip:       "Menstrual phase brings natural introspection — rest and feel without judgement.",
    breathTip:     "Menstrual — try box breathing (4-4-4-4) to ease cramps and calm the nervous system.",
  },
  follicular: {
    moodTip:       "Follicular phase lifts mood and focus — channel the energy into something new.",
    breathTip:     "Follicular — try energising breath (4-in / 4-out, 2 minutes) before a creative block.",
  },
  ovulatory: {
    moodTip:       "Ovulatory peak brings confidence and warmth — say the bold thing today.",
    breathTip:     "Ovulatory — try coherent breath (5-in / 5-out) to stay grounded at the peak.",
  },
  luteal: {
    moodTip:       "Luteal can bring emotional intensity — this is biological, not personal.",
    breathTip:     "Luteal — try 4-7-8 tonight for sleep.",
  },
};

function MoodMentalHealthCard({ user, phase }) {
  // Phase B5 — 7-day mood dots now come from the last 30 DailyCheckins,
  // indexed by date, capped to the 7-day window ending today. Missing days
  // fall back to value 2 so the bar still renders (visual is unchanged).
  const [moodDots, setMoodDots] = useState(() => [
    { v: 3, label: "T" }, { v: 4, label: "W" }, { v: 3, label: "T" },
    { v: 2, label: "F" }, { v: 2, label: "S" }, { v: 3, label: "S" }, { v: 3, label: "M" },
  ]);
  useEffect(() => {
    let cancelled = false;
    if (!user?.id) return;
    (async () => {
      try {
        const rows = await base44.entities.DailyCheckins.filter(
          { user_id: user.id }, "-date", 30,
        );
        if (cancelled) return;
        const byDate = new Map();
        for (const r of rows || []) {
          if (!r?.date) continue;
          const v = r?.mood ?? r?.mood_score ?? null;
          if (!byDate.has(r.date) && v != null) byDate.set(r.date, Number(v));
        }
        const out = [];
        const dayInits = ["S", "M", "T", "W", "T", "F", "S"];
        const todayD = new Date();
        for (let i = 6; i >= 0; i--) {
          const d = new Date(todayD);
          d.setDate(todayD.getDate() - i);
          const key = d.toISOString().split("T")[0];
          out.push({ v: byDate.get(key) ?? 2, label: dayInits[d.getDay()] });
        }
        setMoodDots(out);
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);
  const colorFor = (v) => v >= 4 ? C.sage : v >= 3 ? C.gold : C.blush;
  const [carrying, setCarrying] = useState("");
  const [relief, setRelief] = useState("");
  // Track existing JournalEntries rows by tag so blur updates instead of
  // spawning a new row each keystroke.
  const [carryingEntryId, setCarryingEntryId] = useState(null);
  const [reliefEntryId, setReliefEntryId] = useState(null);

  // DailyCheckins has no `reflection_carrying` / `reflection_relief` fields
  // (schema verified — the only string field is `notes`). Use JournalEntries
  // with a tag scope instead, keyed by user_id + session_date + tag.
  useEffect(() => {
    let cancelled = false;
    if (!user?.id) return;
    (async () => {
      try {
        const rows = await base44.entities.JournalEntries.filter(
          { user_id: user.id, session_date: todayISO }, "-updated_date", 40,
        );
        if (cancelled) return;
        const list = Array.isArray(rows) ? rows : [];
        const carryRow  = list.find((r) => Array.isArray(r?.tags) && r.tags.includes("reflection_carrying"));
        const reliefRow = list.find((r) => Array.isArray(r?.tags) && r.tags.includes("reflection_relief"));
        if (carryRow?.id)   setCarryingEntryId(carryRow.id);
        if (reliefRow?.id)  setReliefEntryId(reliefRow.id);
        if (carryRow?.text)  setCarrying((c) => c || carryRow.text);
        if (reliefRow?.text) setRelief((r) => r || reliefRow.text);
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  // Persist a single reflection field to JournalEntries (upsert by tag).
  async function saveReflection(tag, value, entryId, setEntryId) {
    if (!user?.id) return;
    const trimmed = (value || "").trim();
    if (!trimmed) return;
    try {
      if (entryId) {
        await base44.entities.JournalEntries.update(entryId, { text: trimmed });
      } else {
        const created = await base44.entities.JournalEntries.create({
          user_id: user.id, session_date: todayISO,
          text: trimmed, tags: ["reflection", tag],
          prompt: tag === "reflection_carrying"
            ? "What are you carrying today?"
            : "What would feel like relief?",
        });
        if (created?.id) setEntryId(created.id);
      }
    } catch { /* silent */ }
  }

  return (
    <article style={cardStyle}>
      <span style={kicker}>MOOD & MENTAL HEALTH</span>
      <h3 style={cardTitle}>How are you really feeling?</h3>
      <div style={moodWeekRow}>
        {moodDots.map((d, i) => (
          <span key={i} style={moodDotCol}>
            <span style={{ ...moodDot, background: colorFor(d.v) }} />
            <span style={moodDotLabel}>{d.label}</span>
          </span>
        ))}
      </div>
      <p style={tipText}>{(MIND_PHASE_COPY[phase] || MIND_PHASE_COPY.follicular).moodTip}</p>
      <label style={miniInputLabel}>
        <span style={miniLabel}>WHAT ARE YOU CARRYING TODAY?</span>
        <textarea
          value={carrying}
          onChange={(e) => setCarrying(e.target.value)}
          onBlur={() => saveReflection("reflection_carrying", carrying, carryingEntryId, setCarryingEntryId)}
          placeholder="…"
          rows={2}
          style={{ ...miniInput, minHeight: 44, resize: "vertical", }}
        />
      </label>
      <label style={miniInputLabel}>
        <span style={miniLabel}>WHAT WOULD FEEL LIKE RELIEF?</span>
        <textarea
          value={relief}
          onChange={(e) => setRelief(e.target.value)}
          onBlur={() => saveReflection("reflection_relief", relief, reliefEntryId, setReliefEntryId)}
          placeholder="…"
          rows={2}
          style={{ ...miniInput, minHeight: 44, resize: "vertical", }}
        />
      </label>
      <button
        type="button"
        onClick={(e) => { e.preventDefault(); try { window.location.href = "/Jess"; } catch {} }}
        style={{ ...talkJessBtn, pointerEvents: "auto", position: "relative", zIndex: 1 }}
      >
        <Sparkles size={11} style={{ color: C.gold }} /> Talk to Jess <ChevronRight size={11} />
      </button>
    </article>
  );
}

function BreathworkCard({ phase }) {
  const patterns = [
    { id: "box",    name: "Box breathing",   pattern: "4-4-4-4", duration: "4 min", purpose: "Calm" },
    { id: "478",    name: "4-7-8 breathing", pattern: "4-7-8",   duration: "5 min", purpose: "Sleep" },
    { id: "sigh",   name: "Cyclic sighing",  pattern: "2-1",     duration: "3 min", purpose: "Stress relief" },
  ];
  const [active, setActive] = useState(null);
  return (
    <article style={cardStyle}>
      <span style={kicker}>BREATHWORK</span>
      <h3 style={cardTitle}>Centre yourself</h3>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
        {patterns.map((p) => (
          <button key={p.id} onClick={() => setActive(active === p.id ? null : p.id)} style={{
            ...breathwork,
            background: active === p.id ? `${C.gold}1F` : C.cream,
            borderColor: active === p.id ? C.gold : "rgba(58,44,26,0.08)",
          }}>
            <div style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
              <div style={breathName}>{p.name}</div>
              <div style={breathMeta}>{p.pattern} · {p.duration} · {p.purpose}</div>
            </div>
            {active === p.id ? <BreathOrb /> : <ChevronRight size={12} style={{ color: C.muted }} />}
          </button>
        ))}
      </div>
      <p style={tipText}>{(MIND_PHASE_COPY[phase] || MIND_PHASE_COPY.follicular).breathTip}</p>
      <button
        type="button"
        onClick={() => { try { window.location.href = "/Lifestyle"; } catch {} }}
        style={astraOpenBtn}
      >
        Guided sessions in Lifestyle <ChevronRight size={11} />
      </button>
    </article>
  );
}

function BreathOrb() {
  return (
    <>
      <style>{`@keyframes fwBreathe { 0%,100% { transform: scale(0.7); } 50% { transform: scale(1.0); } }`}</style>
      <span style={{
        width: 24, height: 24, borderRadius: 9999,
        background: C.gold, opacity: 0.7,
        animation: "fwBreathe 4000ms ease-in-out infinite",
        display: "inline-block",
      }} />
    </>
  );
}

function CyclePsychologyCard() {
  const seasonNames = {
    menstrual: "Inner Winter", follicular: "Inner Spring",
    ovulatory: "Inner Summer", luteal: "Inner Autumn",
  };
  const seasonChars = {
    menstrual:  ["Energy turns inward", "Boundaries feel natural", "Rest is the work"],
    follicular: ["Curiosity rises", "New ideas land easily", "Energy feels lighter"],
    ovulatory:  ["Verbal sharpness peaks", "Confidence is high", "Visibility lands well"],
    luteal:     ["Reflection sharpens", "Boundaries feel natural", "Inner critic may get loud"],
  };
  return (
    <article style={cardStyle}>
      <span style={kicker}>CYCLE PSYCHOLOGY</span>
      <h3 style={cardTitle}>Your inner season</h3>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 12, background: `${PHASE_DEEP[profile.phase]}1F`, border: `1px solid ${PHASE_DEEP[profile.phase]}33` }}>
        <span style={{ width: 12, height: 12, borderRadius: 9999, background: PHASE_DEEP[profile.phase] }} />
        <div>
          <div style={{ fontSize: 16, fontWeight: 500, color: C.espresso }}>
            {PHASE_LABEL[profile.phase] || "Cycle not logged"} · {seasonNames[profile.phase]}
          </div>
        </div>
      </div>
      <ul style={{ ...bulletList, gap: 5, marginTop: 8 }}>
        {(seasonChars[profile.phase] || []).map((c) => (
          <li key={c} style={bulletLine}><span style={bulletDot} />{c}</li>
        ))}
      </ul>
      <p style={{ ...tipText, fontStyle: "italic" }}>This is normal. You are not broken.</p>
      <button
        onClick={() => { try { window.location.href = "/Lifestyle"; } catch {} }}
        style={astraOpenBtn}
      >Learn more about your phase <ChevronRight size={12} /></button>
    </article>
  );
}

// ── Nourishment (4 new cards) ─────────────────────────────────────────────
function MacroTrackerCard({ user, profile: profileProp }) {
  // Sprint B B2: sum protein_g / carbs_g / fat_g across today's MealLog rows.
  // Targets are life_stage aware — pregnant bumps protein to 71g (per NICE
  // antenatal nutrition guidance). Display "—/[target]g" when no logs yet.
  const lifeStage = profileProp?.life_stage || "reproductive";
  const targets = (() => {
    if (lifeStage.startsWith("pregnant")) return { protein: 71, carbs: 230, fat: 70 };
    if (lifeStage === "postpartum")        return { protein: 71, carbs: 220, fat: 70 };
    if (lifeStage === "perimenopause" || lifeStage === "menopause" || lifeStage === "post-menopause") {
      return { protein: 60, carbs: 180, fat: 60 };
    }
    return { protein: 50, carbs: 200, fat: 65 };
  })();
  const [totals, setTotals] = useState({ protein: null, carbs: null, fat: null });
  useEffect(() => {
    let cancelled = false;
    if (!user?.id) return;
    (async () => {
      try {
        const rows = await base44.entities.MealLog
          .filter({ user_id: user.id, day_key: todayISO }).catch(() => []);
        if (cancelled) return;
        const sum = (rows || []).reduce((a, r) => ({
          protein: a.protein + (Number(r?.protein_g) || 0),
          carbs:   a.carbs   + (Number(r?.carbs_g)   || 0),
          fat:     a.fat     + (Number(r?.fat_g)     || 0),
        }), { protein: 0, carbs: 0, fat: 0 });
        const hasAny = (rows || []).length > 0;
        setTotals(hasAny
          ? { protein: Math.round(sum.protein), carbs: Math.round(sum.carbs), fat: Math.round(sum.fat) }
          : { protein: null, carbs: null, fat: null });
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);
  const macros = [
    { label: "Protein", value: totals.protein, target: targets.protein, tone: C.sage,  unit: "g" },
    { label: "Carbs",   value: totals.carbs,   target: targets.carbs,   tone: C.gold,  unit: "g" },
    { label: "Fat",     value: totals.fat,     target: targets.fat,     tone: C.blush, unit: "g" },
  ];
  const noMealsLoggedYet = totals.protein == null && totals.carbs == null && totals.fat == null;
  return (
    <article style={cardStyle}>
      <span style={kicker}>MACRO TRACKER</span>
      <h3 style={cardTitle}>Today's plate</h3>
      {/* P2-3 — short empty-state line when no MealLog rows exist
          for today. Macro rings stay visible as targets. */}
      {noMealsLoggedYet && (
        <p style={{
          margin: "2px 0 4px", fontSize: 12, color: C.muted, fontStyle: "italic",
          lineHeight: 1.4,
        }}>
          No meals logged today — tap + to add.
        </p>
      )}
      <div style={macroRingRow}>
        {macros.map((m) => {
          const R = 24, CIRC = 2 * Math.PI * R;
          const hasVal = m.value !== null && m.value !== undefined;
          const pct = hasVal ? Math.min(1, m.value / m.target) : 0;
          const offset = CIRC * (1 - pct);
          const display = hasVal ? String(m.value) : "—";
          return (
            <div key={m.label} style={macroCol}>
              <svg width={64} height={64} viewBox="0 0 64 64">
                <circle cx={32} cy={32} r={R} fill="none" stroke={C.faint} strokeWidth={5} />
                <circle cx={32} cy={32} r={R} fill="none" stroke={m.tone} strokeWidth={5}
                  strokeLinecap="round" strokeDasharray={CIRC} strokeDashoffset={offset}
                  transform="rotate(-90 32 32)" />
                <text x={32} y={36} textAnchor="middle" fontSize={15} fontWeight="500" fill={C.espresso}>{display}</text>
              </svg>
              <div style={macroLabel}>{display}/{m.target}{m.unit}</div>
              <div style={macroSub}>{m.label}</div>
            </div>
          );
        })}
      </div>
      <button onClick={() => openLogger("meal")} style={astraOpenBtn}>Log a meal <ChevronRight size={12} /></button>
    </article>
  );
}

// Phase B5 — HydrationLog wiring. Each tap of + creates a 250ml row;
// minus subtracts locally only (deletion of the most-recent row would be
// noisy and out of scope). Initial glasses derived from sum(amount_ml)/250
// of today's HydrationLog rows.
// Planner audit fix — phase-keyed Nourishment copy. The Nourishment row
// used to hardcode Luteal copy on every card; now each card looks up
// its content by `phase`. Falls back to follicular if phase is unknown
// or null.
const HYDRATION_TIP = {
  menstrual:  "Menstrual phase — replenish iron-rich + warm fluids. Aim for 2L.",
  follicular: "Follicular phase — energy rising. Cool fresh fluids, aim for 2L.",
  ovulatory:  "Ovulatory phase — peak hydration matters. Aim for 2.2L with electrolytes.",
  luteal:     "Luteal phase — aim for 2.5L, bloating can mask thirst.",
};
const MEAL_PLAN_BY_PHASE = {
  menstrual: [
    { label: "Breakfast", text: "Porridge + dark berries + flaxseed · iron + slow energy for day 1" },
    { label: "Lunch",     text: "Lentil soup + sourdough · warming, iron-rich, anti-cramp" },
    { label: "Dinner",    text: "Ginger beef stir-fry + brown rice · warm, mineral-rich for menstruation" },
  ],
  follicular: [
    { label: "Breakfast", text: "Greek yoghurt + seeds + berries · protein + fresh start" },
    { label: "Lunch",     text: "Quinoa bowl + roast veg + tahini · light, energising" },
    { label: "Dinner",    text: "Grilled chicken + green salad + olive oil · clean protein for the build" },
  ],
  ovulatory: [
    { label: "Breakfast", text: "Smoothie + spinach + chia + nut butter · antioxidant + B-vits" },
    { label: "Lunch",     text: "Salmon + avocado + leaves · omega-3 + glutathione for the peak" },
    { label: "Dinner",    text: "Roast veg + chickpeas + lemon dressing · fibre-forward, light" },
  ],
  luteal: [
    { label: "Breakfast", text: "Eggs + spinach + sourdough · iron + B12 for luteal energy" },
    { label: "Lunch",     text: "Roast salmon, sweet potato, kale · anti-inflammatory + Mg" },
    { label: "Dinner",    text: "Turmeric chicken stew + brown rice · warming + magnesium-rich" },
  ],
};
const RECIPE_BY_PHASE = {
  menstrual: {
    sub: "Warm, iron-rich, anti-cramp.",
    items: [
      { name: "Ginger beef stir-fry",       time: "20 min", tone: "blush" },
      { name: "Lentil + ginger soup",       time: "25 min", tone: "gold"  },
      { name: "Dark chocolate + tahini bars", time: "10 min", tone: "sage"  },
    ],
  },
  follicular: {
    sub: "Fresh, light, protein-forward.",
    items: [
      { name: "Quinoa + roast veg bowl",     time: "30 min", tone: "sage"  },
      { name: "Grilled lemon chicken salad", time: "20 min", tone: "blush" },
      { name: "Berry chia parfait",          time: "5 min",  tone: "gold"  },
    ],
  },
  ovulatory: {
    sub: "Bright, antioxidant-rich, omega-led.",
    items: [
      { name: "Salmon + avocado bowl",       time: "20 min", tone: "blush" },
      { name: "Roast pepper + lentil salad", time: "25 min", tone: "gold"  },
      { name: "Cacao + nut energy bites",    time: "10 min", tone: "sage"  },
    ],
  },
  luteal: {
    sub: "Anti-inflammatory, warming, magnesium-rich.",
    items: [
      { name: "Turmeric salmon",             time: "20 min", tone: "blush" },
      { name: "Roasted root + lentil bowl",  time: "30 min", tone: "gold"  },
      { name: "Magnesium magic dahl",        time: "25 min", tone: "sage"  },
    ],
  },
};

function HydrationCard({ user, phase }) {
  const [glasses, setGlasses] = useState(0);
  const target = 8;
  useEffect(() => {
    let cancelled = false;
    if (!user?.id) return;
    (async () => {
      try {
        const rows = await base44.entities.HydrationLog.filter(
          { user_id: user.id, day_key: todayISO },
          "-logged_at",
          80,
        );
        if (cancelled) return;
        const sumMl = (rows || []).reduce((acc, r) => {
          if (typeof r?.amount_ml === "number") return acc + r.amount_ml;
          if (typeof r?.glasses_count === "number") return acc + r.glasses_count * 250;
          return acc;
        }, 0);
        setGlasses(Math.min(target, Math.round(sumMl / 250)));
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  async function bump(delta) {
    setGlasses((g) => Math.max(0, Math.min(target, g + delta)));
    if (delta > 0 && user?.id) {
      try {
        await base44.entities.HydrationLog.create({
          user_id: user.id,
          day_key: todayISO,
          amount_ml: 250,
          logged_at: new Date().toISOString(),
        });
      } catch { /* silent */ }
    }
  }

  return (
    <article style={cardStyle}>
      <span style={kicker}>HYDRATION</span>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 4 }}>
        <Droplets size={32} style={{ color: C.espresso, flexShrink: 0 }} />
        <div style={{ flex: 1 }}>
          <div style={hydrationCount}>{glasses} <span style={{ fontSize: 13, fontWeight: 600, color: C.muted }}>of {target} glasses</span></div>
        </div>
      </div>
      <div style={hydroGlassRow}>
        {Array.from({ length: target }).map((_, i) => (
          <span key={i} style={{
            ...hydroGlassDot,
            background: i < glasses ? "#60B4FA" : "rgba(58,44,26,0.08)",
            borderColor: i < glasses ? "#60B4FA" : "rgba(58,44,26,0.18)",
          }} />
        ))}
      </div>
      <div style={hydroBtnRow}>
        <button onClick={() => bump(-1)} style={hydroAdjustBtn}>−</button>
        <button onClick={() => bump(+1)} style={{ ...hydroAdjustBtn, background: C.espresso, color: C.cream }}>+</button>
      </div>
      <p style={tipText}>{HYDRATION_TIP[phase] || HYDRATION_TIP.follicular}</p>
    </article>
  );
}

function AIMealPlanCard({ phase }) {
  const meals = MEAL_PLAN_BY_PHASE[phase] || MEAL_PLAN_BY_PHASE.follicular;
  return (
    <article style={cardStyle}>
      <div style={cardHeadRow}>
        <span style={kicker}>AI MEAL PLAN</span>
        <span style={astraTag}>Powered by Jess</span>
      </div>
      <h3 style={cardTitle}>Today's plan <Sparkles size={14} style={{ color: C.gold, verticalAlign: -1 }} /></h3>
      <ul style={{ ...bulletList, gap: 8, marginTop: 4 }}>
        {meals.map((m) => (
          <li key={m.label} style={aiMealRow}>
            <div style={aiMealLabel}>{m.label}</div>
            <div style={aiMealText}>{m.text}</div>
          </li>
        ))}
      </ul>
      <button
        onClick={() => {
          try { alert("Meal suggestions coming soon — Jess AI is brewing."); } catch {}
        }}
        style={{ ...astraOpenBtn, color: C.goldDeep }}
      >
        <Sparkles size={11} /> Regenerate <ChevronRight size={11} />
      </button>
    </article>
  );
}

function PhaseRecipesCard({ phase }) {
  const safePhase = phase && RECIPE_BY_PHASE[phase] ? phase : "follicular";
  const data = RECIPE_BY_PHASE[safePhase];
  // Map tone string → actual colour token (kept out of the map so we
  // can swap the palette without touching every entry).
  const toneColor = { blush: C.blush, gold: C.gold, sage: C.sage };
  const recipes = data.items.map((r) => ({ ...r, tone: toneColor[r.tone] || C.blush }));
  return (
    <article style={cardStyle}>
      <span style={kicker}>PHASE RECIPES · {safePhase.toUpperCase()}</span>
      <h3 style={cardTitle}>For your phase</h3>
      <p style={cardSub}>{data.sub}</p>
      <ul style={{ ...bulletList, gap: 6, marginTop: 4 }}>
        {recipes.map((r) => (
          <li key={r.name} style={recipeRow}>
            <span style={{ ...recipeImg, background: `${r.tone}33` }}>
              <Utensils size={12} style={{ color: r.tone }} />
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={recipeName}>{r.name}</div>
              <div style={recipeTime}>{r.time}</div>
            </div>
            <ChevronRight size={12} style={{ color: C.muted }} />
          </li>
        ))}
      </ul>
      <button
        onClick={() => { try { window.location.href = "/Nutrition"; } catch {} }}
        style={astraOpenBtn}
      >View all recipes <ChevronRight size={12} /></button>
    </article>
  );
}

// ── Care: merged Meds+Supps · Symptom log · Body scan · small GP card ────
// Phase B6 — MedicationLogs + SupplementLog wiring.
const SUPPLEMENT_FIELDS_B6 = [
  { key: "folic_acid", text: "Folic acid",  when: "morning" },
  { key: "vitamin_d",  text: "Vitamin D",   when: "morning" },
  { key: "omega3",     text: "Omega-3",     when: "with breakfast" },
  { key: "iron",       text: "Iron",        when: "evening" },
];
function MedsAndSuppsCard({ user }) {
  const [meds, setMeds] = useState(initialStack.meds);
  const [supps, setSupps] = useState(
    SUPPLEMENT_FIELDS_B6.map((s) => ({ id: s.key, text: s.text, when: s.when, done: false }))
  );
  const [suppRowId, setSuppRowId] = useState(null);

  useEffect(() => {
    let cancelled = false;
    if (!user?.id) return;
    (async () => {
      try {
        const [medRows, suppRows] = await Promise.all([
          base44.entities.MedicationLogs.filter({ user_id: user.id, date: todayISO }, "-created_date", 40).catch(() => []),
          base44.entities.SupplementLog.filter({ user_id: user.id, date: todayISO }, "-date", 1).catch(() => []),
        ]);
        if (cancelled) return;
        const mappedMeds = (medRows || []).map((m) => ({
          id: m.id,
          text: m.item_name || "Medication",
          time: m.dose || "",
          done: !!m.taken,
        }));
        if (mappedMeds.length > 0) setMeds(mappedMeds);
        const suppRow = (suppRows || [])[0] || null;
        setSuppRowId(suppRow?.id || null);
        setSupps(SUPPLEMENT_FIELDS_B6.map((s) => ({
          id: s.key, text: s.text, when: s.when,
          done: !!(suppRow && suppRow[s.key]),
        })));
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  async function toggleMed(id) {
    let next = false;
    setMeds((ms) => ms.map((m) => {
      if (m.id !== id) return m;
      next = !m.done;
      return { ...m, done: next };
    }));
    try { await base44.entities.MedicationLogs.update(id, { taken: next }); } catch { /* silent */ }
  }
  async function toggleSupp(id) {
    let next = false;
    setSupps((ss) => ss.map((s) => {
      if (s.id !== id) return s;
      next = !s.done;
      return { ...s, done: next };
    }));
    if (!user?.id) return;
    try {
      if (suppRowId) {
        await base44.entities.SupplementLog.update(suppRowId, { [id]: next });
      } else {
        const payload = { user_id: user.id, date: todayISO };
        for (const f of SUPPLEMENT_FIELDS_B6) payload[f.key] = (f.key === id ? next : false);
        const created = await base44.entities.SupplementLog.create(payload);
        if (created?.id) setSuppRowId(created.id);
      }
    } catch { /* silent */ }
  }
  const allMedsDone = meds.length > 0 && meds.every((m) => m.done);
  return (
    <article style={cardStyle}>
      <div style={cardHeadRow}>
        <h3 style={{ ...cardTitle, margin: 0, flex: 1 }}>Medications &amp; Supplements</h3>
        {allMedsDone && <span style={allDoneChip}><Check size={11} /> Meds done</span>}
      </div>
      <Section name="MEDICATIONS">
        {meds.length === 0 ? (
          /* P2-3 — empty state when no medications are on file. */
          <p style={{
            margin: "4px 0 0", fontSize: 12, color: C.muted, fontStyle: "italic",
            lineHeight: 1.4,
          }}>
            No medications logged — tap + below to add one.
          </p>
        ) : meds.map((m) => (
          <CheckboxRow key={m.id} checked={m.done} onChange={() => toggleMed(m.id)} text={m.text}>
            <span style={medTimeChip}>{m.time}</span>
          </CheckboxRow>
        ))}
      </Section>
      <Section name="SUPPLEMENTS">
        {supps.map((s) => (
          <CheckboxRow key={s.id} checked={s.done} onChange={() => toggleSupp(s.id)} text={s.text}>
            <span style={medTimeChip}>{s.when}</span>
          </CheckboxRow>
        ))}
      </Section>
      <button onClick={() => openLogger("med")} style={addMedBtn}><Plus size={11} /> Add</button>
    </article>
  );
}

const SYMPTOMS = [
  "Cramps", "Bloating", "Headache", "Fatigue", "Mood dip",
  "Breast tenderness", "Spotting", "Brain fog", "Insomnia",
  "Skin changes", "Other",
];

function SymptomLogCard({ user }) {
  const [selected, setSelected] = useState(new Set());
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  function toggle(s) {
    setSelected((p) => {
      const n = new Set(p);
      if (n.has(s)) n.delete(s); else n.add(s);
      return n;
    });
  }
  // Sprint B B1: persist one SymptomLogs row per chip selected. Severity
  // defaults to 2 (mild→moderate). Mirrors the canonical symptom_type +
  // symptom_name shape used elsewhere in the app.
  async function save() {
    if (selected.size === 0 || saving) return;
    setSaving(true);
    const nowISO = new Date().toISOString();
    try {
      if (user?.id) {
        const rows = Array.from(selected);
        await Promise.all(rows.map((s) =>
          base44.entities.SymptomLogs.create({
            user_id: user.id,
            date: todayISO,
            symptom_type: s,
            symptom_name: s,
            severity: 2,
            notes: "",
            logged_at: nowISO,
            created_at: nowISO,
            updated_at: nowISO,
          }).catch(() => {})
        ));
      }
    } finally {
      setSaving(false);
      setSaved(true);
      setSelected(new Set());
      setTimeout(() => setSaved(false), 2200);
    }
  }
  return (
    <article style={cardStyle}>
      <span style={kicker}>SYMPTOM LOG</span>
      <h3 style={cardTitle}>Log a symptom</h3>
      <div style={chipBowl}>
        {SYMPTOMS.map((s) => {
          const on = selected.has(s);
          return (
            <button key={s} onClick={() => toggle(s)} style={{
              ...softChip,
              background: on ? `${C.gold}1F` : C.cream,
              border: on ? `1px solid ${C.gold}` : "1px solid rgba(58,44,26,0.10)",
              color: on ? C.goldDeep : C.espresso,
              cursor: "pointer",
            }}>
              {s}
            </button>
          );
        })}
      </div>
      {saved && <span style={savedChip}><Check size={11} style={{ color: C.sage }} /> {selected.size} symptom{selected.size === 1 ? "" : "s"} logged</span>}
      <button onClick={save} disabled={selected.size === 0} style={{
        ...modalSaveBtn, alignSelf: "flex-start", marginTop: 6,
        opacity: selected.size === 0 ? 0.4 : 1,
        cursor: selected.size === 0 ? "not-allowed" : "pointer",
      }}>Save {selected.size > 0 ? `(${selected.size})` : ""}</button>
    </article>
  );
}

function BodyScanCard({ user }) {
  const [pain, setPain] = useState(2);
  const [crash, setCrash] = useState(3);
  const [emo, setEmo] = useState(3);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const Slider = ({ value, set, lo, hi }) => (
    <div style={scanRow}>
      <span style={scanLabel}>{lo}</span>
      <div style={scanDots}>
        {[1,2,3,4,5].map((v) => (
          <button key={v} onClick={() => set(v)} style={{
            ...scanDot,
            background: v === value ? C.espresso : "transparent",
            borderColor: v === value ? C.espresso : "rgba(58,44,26,0.22)",
          }} />
        ))}
      </div>
      <span style={scanLabel}>{hi}</span>
    </div>
  );
  return (
    <article style={cardStyle}>
      <span style={kicker}>BODY SCAN</span>
      <h3 style={cardTitle}>Quick body check</h3>
      <p style={miniLabel}>PAIN / DISCOMFORT</p>
      <Slider value={pain} set={setPain} lo="None" hi="Severe" />
      <p style={miniLabel}>ENERGY CRASH</p>
      <Slider value={crash} set={setCrash} lo="None" hi="Total" />
      <p style={miniLabel}>EMOTIONAL LOAD</p>
      <Slider value={emo} set={setEmo} lo="Light" hi="Heavy" />
      <p style={tipText}>This data helps Jess understand your patterns.</p>
      {/* Sprint B B1: persist body-scan slider values via DailyCheckins upsert.
          pain/crash/emo land on canonical DailyCheckins fields (pain, energy,
          stress) — mirrors the existing BodyCard wiring in UnifiedTabLogger. */}
      {saved && <span style={savedChip}><Check size={11} style={{ color: C.sage }} /> body scan saved</span>}
      <button
        style={{ ...modalSaveBtn, opacity: saving ? 0.6 : 1 }}
        disabled={saving}
        onClick={async () => {
          if (!user?.id || saving) return;
          setSaving(true);
          const nowISO = new Date().toISOString();
          try {
            // Upsert today's DailyCheckins row.
            const existing = await base44.entities.DailyCheckins
              .filter({ user_id: user.id, date: todayISO }).catch(() => []);
            const row = (existing || [])[0];
            const patch = {
              user_id: user.id, date: todayISO,
              pain, energy: 6 - crash, stress: emo,
              updated_at: nowISO,
            };
            if (row?.id) await base44.entities.DailyCheckins.update(row.id, patch);
            else await base44.entities.DailyCheckins.create({ ...patch, created_at: nowISO });
            setSaved(true);
            setTimeout(() => setSaved(false), 2200);
          } catch { /* silent */ }
          setSaving(false);
        }}
      >{saving ? "Saving…" : "Save"}</button>
    </article>
  );
}

// #12 — Relative-time helper for "Last exported" copy.
function _gpTimeAgo(iso) {
  if (!iso) return { text: "Never exported", stale: false };
  const then = new Date(iso); if (Number.isNaN(then.getTime())) return { text: "Never exported", stale: false };
  const days = Math.max(0, Math.floor((Date.now() - then.getTime()) / 86400000));
  if (days === 0) return { text: "Exported today", stale: false };
  if (days === 1) return { text: "Exported yesterday", stale: false };
  if (days < 7)   return { text: `Exported ${days} days ago`, stale: false };
  if (days < 90)  return { text: `Exported ${Math.round(days / 7)} weeks ago`, stale: false };
  return { text: `Exported ${Math.round(days / 30)} months ago · Consider updating`, stale: true };
}

function GPReportCardSmall({ profile: profileProp }) {
  // QA Fix 2 (2026-05-24) — route to /DoctorExport via react-router
  // so the SPA doesn't hard-reload. The legacy inline "Build your
  // report" modal has been removed entirely; /DoctorExport is the
  // single canonical entry point for the GP export flow.
  const navigate = useNavigate();
  const [lastExport] = useState(profileProp?.last_gp_export_at || null);
  // Note: setLastExport intentionally not wired since handleExport was
  // part of the dead modal. The card now just displays the timestamp
  // from the profile prop, refreshing on profile updates.
  const exportInfo = _gpTimeAgo(profileProp?.last_gp_export_at || lastExport);

  return (
    <article style={{ ...cardStyle, minHeight: 160 }}>
      <div style={cardHeadRow}>
        <span style={{ ...iconCircle, background: C.cream, width: 30, height: 30, borderRadius: 9 }}>
          <FileText size={13} style={{ color: C.espresso }} />
        </span>
        <div style={{ flex: 1 }}>
          <h3 style={{ ...cardTitle, margin: 0, fontSize: 15 }}>GP Report & Diary</h3>
          <p style={{ ...cardSub, margin: "2px 0 0" }}>Build your health report</p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => {
          try { navigate("/DoctorExport"); }
          catch { try { window.location.href = "/DoctorExport"; } catch {} }
        }}
        style={{ ...modalSaveBtn, alignSelf: "flex-start", marginTop: 8 }}
      >
        Open <ChevronRight size={11} />
      </button>
      <p style={{ ...reportLastExport, display: "inline-flex", alignItems: "center", gap: 6 }}>
        {exportInfo.stale && (
          <span style={{
            width: 7, height: 7, borderRadius: 9999,
            background: C.gold, display: "inline-block",
          }} />
        )}
        {exportInfo.text}
      </p>
    </article>
  );
}

// ── Tonight extras (Tomorrow preview · Cycle reflection) ─────────────────
function TomorrowPreviewCard({ user, phase: todayPhase, cycleDay: todayCycleDay, profile: profileProp }) {
  const tomorrowDate = new Date(today); tomorrowDate.setDate(today.getDate() + 1);
  const tomorrowStr = tomorrowDate.toLocaleDateString("sv-SE");
  const tomorrowCycle = plannerCycle(profileProp, tomorrowStr);
  const tmPhase = tomorrowCycle?.phase;
  const key = `femwell_tomorrow_priority_${tomorrowStr}`;
  const [pri, setPri] = useState(() => { try { return localStorage.getItem(key) || ""; } catch { return ""; } });
  function save(v) { setPri(v); try { localStorage.setItem(key, v); } catch {} }
  // #10 — Tomorrow's items pulled from PlannerItems (sorted by start_time)
  // + PersonalTasks filtered to tomorrow's date. Top 3 items rendered as
  // a `time · title` list. Count surfaced in the section label.
  const [tmItems, setTmItems] = useState([]);
  useEffect(() => {
    let cancelled = false;
    if (!user?.id) return;
    (async () => {
      try {
        const [evts, tks] = await Promise.all([
          base44.entities.PlannerItems.filter({ user_id: user.id }, "-created_date", 80).catch(() => []),
          base44.entities.PersonalTasks.filter({ user_id: user.id }, "-created_date", 80).catch(() => []),
        ]);
        if (cancelled) return;
        const tomorrowItems = (evts || []).filter((e) => {
          const d = (e.date_str || e.date || "").toString().split("T")[0];
          return e.user_id === user.id && d === tomorrowStr;
        }).slice().sort((a, b) => String(a?.start_time || a?.time || "99:99").localeCompare(String(b?.start_time || b?.time || "99:99")));
        const tomorrowTasks = (tks || []).filter((t) => {
          const d = (t.date || "").toString().split("T")[0];
          return d === tomorrowStr;
        });
        const merged = [
          ...tomorrowItems.map((e) => ({
            id: `pi-${e.id}`,
            time: (e.start_time || e.time || "").toString().slice(0, 5),
            title: e.title || "Event",
            kind: "event", source: e.source, ref: e.ref, _raw: e,
          })),
          ...tomorrowTasks.map((t) => ({
            id: `pt-${t.id}`,
            time: (t.time || "").toString().slice(0, 5),
            title: t.title || "Task",
            kind: "task",
          })),
        ].slice(0, 3);
        setTmItems(merged);
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, [user?.id, tomorrowStr]);
  const itemCount = tmItems.length;
  // V3 Task 4d: format as "Tomorrow, Fri 23 May" (short weekday + day + month).
  const tomorrowLabel = `Tomorrow, ${tomorrowDate.toLocaleDateString("en-GB", {
    weekday: "short", day: "numeric", month: "short",
  })}`;
  return (
    <article style={cardStyle}>
      <span style={kicker}>
        {itemCount > 0 ? `TOMORROW · ${itemCount} ${itemCount === 1 ? "ITEM" : "ITEMS"}` : "TOMORROW"}
      </span>
      <h3 style={cardTitle}>{tomorrowLabel}</h3>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderRadius: 10, background: `${PHASE_LIGHT[tmPhase]}22`, border: `1px solid ${PHASE_LIGHT[tmPhase]}55` }}>
        <span style={{ width: 10, height: 10, borderRadius: 9999, background: PHASE_LIGHT[tmPhase] }} />
        <span style={{ fontSize: 15, fontWeight: 500, color: C.espresso }}>
          {tomorrowCycle ? `${PHASE_LABEL[tmPhase]} · Day ${tomorrowCycle.day}` : "Cycle not logged"}
        </span>
      </div>
      <label style={miniInputLabel}>
        <span style={miniLabel}>TOP PRIORITY TOMORROW</span>
        <input type="text" value={pri} onChange={(e) => save(e.target.value)} placeholder="The one thing" style={miniInput} />
      </label>
      {itemCount === 0 ? (
        <p style={{ ...tipText, marginTop: 6, fontStyle: "italic", color: C.muted }}>
          Nothing planned yet for tomorrow.
        </p>
      ) : (
        <ul style={{ ...bulletList, gap: 4, marginTop: 4 }}>
          {tmItems.map((it) => (
            <li key={it.id} style={bulletLine}>
              <span style={bulletDot} />
              <span style={{ fontSize: 13, color: C.espresso }}>
                {it.time && (
                  <b style={{ fontWeight: 700, marginRight: 6 }}>{it.time}</b>
                )}
                {it.title}
              </span>
              <PlannerSourceLink item={it} compact />
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        onClick={() => { try { openLogger("event"); } catch {} }}
        style={{ ...modalSaveBtn, alignSelf: "flex-start", marginTop: 6 }}
      >
        <Plus size={11} /> Plan tomorrow
      </button>
    </article>
  );
}

function CycleReflectionCard() {
  const [energy, setEnergy] = useState("high");
  const [mood, setMood] = useState("good");
  const [body, setBody] = useState("good");
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState(false);
  const opts = {
    energy: ["Low", "Medium", "High"],
    mood: ["Difficult", "Neutral", "Good"],
    body: ["Uncomfortable", "Okay", "Good"],
  };
  function Row3({ label, value, set, list }) {
    return (
      <div style={reflectionLine}>
        <span style={reflectionLineLabel}>{label}</span>
        <div style={reflectionPicks}>
          {list.map((opt) => {
            const key = opt.toLowerCase();
            const on = value === key;
            return (
              <button key={opt} onClick={() => set(key)} style={{
                ...reflectionPick,
                background: on ? C.espresso : C.cream,
                color: on ? C.cream : C.plumSoft || C.muted,
                borderColor: on ? C.espresso : "rgba(58,44,26,0.12)",
              }}>{opt}</button>
            );
          })}
        </div>
      </div>
    );
  }
  function handleSave() {
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }
  return (
    <article style={cardStyle}>
      <span style={kicker}>CYCLE REFLECTION</span>
      <h3 style={cardTitle}>How did your body feel today?</h3>
      <Row3 label="Energy" value={energy} set={setEnergy} list={opts.energy} />
      <Row3 label="Mood" value={mood} set={setMood} list={opts.mood} />
      <Row3 label="Body" value={body} set={setBody} list={opts.body} />
      <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note (optional)…" style={miniInput} />
      {saved && <span style={savedChip}><Check size={11} style={{ color: C.sage }} /> Reflection saved</span>}
      <button onClick={handleSave} style={{ ...modalSaveBtn, alignSelf: "flex-start", marginTop: 4 }}>
        Save reflection <ChevronRight size={11} />
      </button>
    </article>
  );
}

// #11 — End of Day Note: replaces CycleReflectionCard in the Tonight row.
// Persists a single reflective note to JournalEntries (distinct from Body
// check-in which captures mood/energy/symptoms). Saves on blur.
function EndOfDayNoteCard({ user }) {
  const [text, setText]   = useState("");
  const [entryId, setEntryId] = useState(null);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);

  // Load today's existing end-of-day journal entry, if any.
  useEffect(() => {
    let cancelled = false;
    if (!user?.id) return;
    (async () => {
      try {
        const rows = await base44.entities.JournalEntries.filter(
          { user_id: user.id, session_date: todayISO }, "-updated_date", 40,
        ).catch(() => []);
        if (cancelled) return;
        const list = Array.isArray(rows) ? rows : [];
        const row  = list.find((r) => Array.isArray(r?.tags) && r.tags.includes("end_of_day"));
        if (row?.id) setEntryId(row.id);
        if (row?.text) setText(row.text);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  async function persist() {
    if (!user?.id) return;
    const value = (text || "").trim();
    if (!value) return;
    try {
      if (entryId) {
        await base44.entities.JournalEntries.update(entryId, {
          text: value, updated_at: new Date().toISOString(),
        });
      } else {
        const created = await base44.entities.JournalEntries.create({
          user_id: user.id, session_date: todayISO, text: value,
          tags: ["end_of_day"], created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        if (created?.id) setEntryId(created.id);
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 1800);
    } catch { /* silent */ }
  }

  return (
    <article style={cardStyle}>
      <span style={kicker}>END OF DAY</span>
      <h3 style={cardTitle}>One thing today</h3>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={persist}
        placeholder="One thing that went well today…"
        rows={3}
        disabled={loading}
        style={{
          width: "100%", boxSizing: "border-box",
          padding: "10px 12px", borderRadius: 10, minHeight: 64,
          border: "1.5px solid rgba(58,44,26,0.15)", background: C.paperHi,
          fontSize: 13, color: C.espresso, outline: "none",
          resize: "vertical", fontFamily: "inherit", marginTop: 6,
        }}
      />
      {saved && (
        <span style={{
          ...savedChip, marginTop: 6, alignSelf: "flex-start",
        }}>
          <Check size={11} style={{ color: C.sage }} /> Saved
        </span>
      )}
    </article>
  );
}

// ── Meals ─────────────────────────────────────────────────────────────────
function MealPlannerCard() {
  const [meals, setMeals] = useState([
    { id: "b", label: "Breakfast", value: "Avocado toast + eggs · 380 cal · P:18g C:32g F:22g", done: true },
    { id: "l", label: "Lunch",     value: "Salmon + greens · planned", done: false },
    { id: "d", label: "Dinner",    value: "Not planned", done: false, empty: true },
  ]);
  const [water, setWater] = useState(5);
  function toggle(id) { setMeals((ms) => ms.map((m) => m.id === id ? { ...m, done: !m.done } : m)); }
  return (
    <article style={cardStyle}>
      <h3 style={cardTitle}>Meals today</h3>
      <ul style={{ ...bulletList, gap: 8, marginTop: 6 }}>
        {meals.map((m) => (
          <li key={m.id} style={mealRow}>
            <input type="checkbox" checked={m.done} onChange={() => toggle(m.id)} style={{ accentColor: C.sage, marginTop: 3, flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={mealLabel}>{m.label}</div>
              <div style={mealValue}>{m.value}</div>
            </div>
            {m.empty && (
              <button
                onClick={() => { try { openLogger("meal"); } catch {} }}
                style={addMealBtn}
              ><Plus size={10} /> Add</button>
            )}
          </li>
        ))}
      </ul>
      <div style={hydrationRow}>
        <Droplets size={14} style={{ color: "#60B4FA", flexShrink: 0 }} />
        <span style={hydrationLabel}>Hydration · {water} / 8</span>
        <button onClick={() => setWater((w) => Math.max(0, w - 1))} style={hydroBtn}><X size={12} /></button>
        <button onClick={() => setWater((w) => Math.min(8, w + 1))} style={hydroBtn}><Plus size={12} /></button>
      </div>
    </article>
  );
}

function EatForPhaseCard() {
  return (
    <article style={cardStyle}>
      <h3 style={cardTitle}>Eat for your phase</h3>
      <span style={kicker}>OVULATORY · FOCUS ON</span>
      <div style={chipBowl}>
        {["Leafy greens", "Zinc", "Antioxidants"].map((n) => (
          <span key={n} style={softChip}>
            <span style={{ ...softChipDot, background: C.gold }} />
            {n}
          </span>
        ))}
      </div>
      <p style={tipText}>Your liver is working hard — cruciferous veg help oestrogen clearance.</p>
    </article>
  );
}

// ── Care ──────────────────────────────────────────────────────────────────
function MedicationsCard() {
  const [meds, setMeds] = useState(initialStack.meds);
  const allDone = meds.every((m) => m.done);
  function toggle(id) { setMeds((ms) => ms.map((m) => m.id === id ? { ...m, done: !m.done } : m)); }
  return (
    <article style={cardStyle}>
      <div style={cardHeadRow}>
        <h3 style={{ ...cardTitle, margin: 0, flex: 1 }}>Medications today</h3>
        {allDone && <span style={allDoneChip}><Check size={11} /> All taken</span>}
      </div>
      <ul style={{ ...bulletList, gap: 6, marginTop: 6 }}>
        {meds.map((m) => (
          <CheckboxRow key={m.id} checked={m.done} onChange={() => toggle(m.id)} text={m.text}>
            <span style={medTimeChip}>{m.time}</span>
          </CheckboxRow>
        ))}
      </ul>
      <button onClick={() => openLogger("med")} style={addMedBtn}><Plus size={11} /> Add medication</button>
    </article>
  );
}

function SupplementsCard() {
  const [supps, setSupps] = useState([
    { id: "om3", text: "Omega-3", done: false, when: "morning" },
    { id: "mg", text: "Magnesium glycinate", done: false, when: "evening" },
  ]);
  function toggle(id) { setSupps((ss) => ss.map((s) => s.id === id ? { ...s, done: !s.done } : s)); }
  return (
    <article style={cardStyle}>
      <h3 style={cardTitle}>Supplements</h3>
      <ul style={{ ...bulletList, gap: 6, marginTop: 6 }}>
        {supps.map((s) => (
          <CheckboxRow key={s.id} checked={s.done} onChange={() => toggle(s.id)} text={s.text}>
            <span style={medTimeChip}>{s.when}</span>
          </CheckboxRow>
        ))}
      </ul>
      <p style={tipText}>Magnesium supports progesterone in luteal phase — beneficial now too.</p>
    </article>
  );
}

// ── Tonight ───────────────────────────────────────────────────────────────
function TonightReflectionCard({ user }) {
  const key = `femwell_tonight_${todayISO}`;
  const prompts = ["One win today", "Energy rating (1–10)", "Intention for tomorrow"];
  const [data, setData] = useState(() => {
    try { const raw = localStorage.getItem(key); if (raw) return JSON.parse(raw); } catch {}
    return { win: "", energy: "", tomorrow: "" };
  });
  // DailyCheckins has no `sleep_intention` field (verified against schema).
  // Persist the "Intention for tomorrow" prompt to JournalEntries keyed by
  // tag="sleep_intention" instead.
  const [entryId, setEntryId] = useState(null);
  useEffect(() => {
    let cancelled = false;
    if (!user?.id) return;
    (async () => {
      try {
        const rows = await base44.entities.JournalEntries.filter(
          { user_id: user.id, session_date: todayISO }, "-updated_date", 40,
        );
        if (cancelled) return;
        const list = Array.isArray(rows) ? rows : [];
        const row = list.find((r) => Array.isArray(r?.tags) && r.tags.includes("sleep_intention"));
        if (row?.id) setEntryId(row.id);
        if (row?.text) setData((d) => ({ ...d, tomorrow: d.tomorrow || row.text }));
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, [user?.id]);

  async function save(field, v) {
    const next = { ...data, [field]: v };
    setData(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch {}
    if (field !== "tomorrow" || !user?.id) return;
    const trimmed = (v || "").trim();
    if (!trimmed) return;
    try {
      if (entryId) {
        await base44.entities.JournalEntries.update(entryId, { text: trimmed });
      } else {
        const created = await base44.entities.JournalEntries.create({
          user_id: user.id, session_date: todayISO,
          text: trimmed, tags: ["sleep_intention"],
          prompt: "Intention for tomorrow",
        });
        if (created?.id) setEntryId(created.id);
      }
    } catch { /* silent */ }
  }
  return (
    <article style={cardStyle}>
      <h3 style={cardTitle}>Tonight's reflections</h3>
      {prompts.map((p) => {
        const field = p === prompts[0] ? "win" : (p === prompts[1] ? "energy" : "tomorrow");
        return (
          <label key={p} style={reflectionRow}>
            <span style={reflectionLabel}>{p}</span>
            <input type="text" value={data[field]} onChange={(e) => save(field, e.target.value)}
              style={reflectionInput} placeholder="…" />
          </label>
        );
      })}
    </article>
  );
}

function SleepTargetCard() {
  return (
    <article style={cardStyle}>
      <div style={cardHeadRow}>
        <h3 style={{ ...cardTitle, margin: 0, flex: 1 }}>Sleep target</h3>
        <BedDouble size={14} style={{ color: C.muted }} />
      </div>
      <p style={sleepTargetTime}>Aim for bed by <b>10:30pm</b></p>
      <div style={sleepLastNight}>
        <span style={kicker}>LAST NIGHT</span>
        <p style={sleepLastNightText}>7h 20min · Good quality</p>
      </div>
      <p style={tipText}>Ovulatory phase — you may need slightly less sleep than usual.</p>
    </article>
  );
}

// ── GP Report ────────────────────────────────────────────────────────────
function GPReportCard() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <article style={cardStyle}>
        <div style={cardHeadRow}>
          <span style={{ ...iconCircle, background: C.cream }}><FileText size={16} style={{ color: C.espresso }} /></span>
          <div style={{ flex: 1 }}>
            <h3 style={{ ...cardTitle, margin: 0 }}>GP Report & Diary</h3>
            <p style={cardSub}>Export your cycle data, symptoms, and diary entries for your doctor.</p>
          </div>
        </div>
        <button onClick={() => setOpen(true)} style={reportBtn}>Build report <ChevronRight size={13} /></button>
        <p style={reportLastExport}>Last exported: Never</p>
      </article>
      {open && (
        <div style={modalBackdrop} onClick={() => setOpen(false)}>
          <div style={{ ...modalCard, maxHeight: "85vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
            <div style={modalHead}>
              <span style={kicker}>GP REPORT & DIARY</span>
              <button onClick={() => setOpen(false)} style={drawerCloseBtn}><X size={14} /></button>
            </div>
            <h3 style={modalTitle}>Build your report</h3>
            <p style={cardSub}>Choose what to include. Diary entries are off by default — flip on only if you want to share.</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
              {[
                { label: "Cycle data", desc: "Last 3 cycles · day-by-day phase log", on: true },
                { label: "Symptoms", desc: "All logged symptoms with phase tags", on: true },
                { label: "Diary entries", desc: "Your journal — off by default", on: false },
                { label: "Medications", desc: "Prescriptions + adherence", on: true },
                { label: "Sleep + mood", desc: "Daily aggregates across the cycle", on: true },
              ].map((s) => (
                <label key={s.label} style={reportSectionRow}>
                  <input type="checkbox" defaultChecked={s.on} style={{ accentColor: C.sage }} />
                  <div style={{ flex: 1 }}>
                    <div style={reportSectionLabel}>{s.label}</div>
                    <div style={reportSectionDesc}>{s.desc}</div>
                  </div>
                </label>
              ))}
            </div>
            <div style={modalFoot}>
              <button onClick={() => setOpen(false)} style={modalCancelBtn}>Cancel</button>
              <button onClick={() => setOpen(false)} style={modalSaveBtn}>Export PDF</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Full overlays — Schedule, Cycle, DayDetail, BlockEdit
// ─────────────────────────────────────────────────────────────────────────────
function FullScheduleOverlay({ open, onClose, blocks, onBlockTap, date, loading, failed, onRetry, onAdd }) {
  if (!open) return null;
  const hours = Array.from({ length: 24 }, (_, index) => index);
  const isToday = date === todayISO;
  return (
    <div style={overlayShell} role="dialog" aria-modal="true">
      <div style={overlayHead}>
        <button onClick={onClose} style={overlayClose}><ArrowLeft size={16} /></button>
        <div style={{ flex: 1 }}>
          <span style={kicker}>SCHEDULE · {parseISO(date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }).toUpperCase()}</span>
          <h2 style={overlayTitle}>{isToday ? "Today, hour by hour" : "Hour by hour"}</h2>
        </div>
        <button data-day-action="event" onClick={() => onAdd()} style={overlayClose} aria-label="Add event">
          <Plus size={16} />
        </button>
      </div>
      <p style={overlayHint}>Tap a block to edit it.</p>
      <div className="fw-sheet-safe" style={{ padding: "0 16px 30px" }}>
        {loading ? <p role="status">Opening this day…</p>
          : failed ? <p role="alert">Plans couldn’t load. <button onClick={onRetry}>Try again</button></p>
          : hours.map((h) => (
          <ScheduleHour key={h} hour={h} blocks={blocks.filter((b) => b.hour === h)}
            isCurrent={isToday && h === today.getHours()} currentMinute={today.getMinutes()} onBlockTap={onBlockTap} onAdd={onAdd} />
        ))}
      </div>
    </div>
  );
}

function ScheduleHour({ hour, blocks, isCurrent, currentMinute, onBlockTap, onAdd }) {
  const label = (hour % 12 || 12) + (hour < 12 ? " AM" : " PM");
  const rail = bandFor(hour);
  return (
    <div style={schedHourRow}>
      <span style={schedHourLabel}>{label}</span>
      <div style={schedRailCol}>
        <span style={{ ...schedRail, background: rail }} />
        {isCurrent && (
          <>
            <span style={{ ...schedRailDot, top: `${(currentMinute / 60) * 100}%` }} />
            <span style={{ ...schedNowLine, top: `${(currentMinute / 60) * 100}%` }} />
          </>
        )}
      </div>
      <div style={schedBlockCol}>
        {blocks.length === 0 && (
          <button data-planner-hour={hour} aria-label={`Add at ${label}`} onClick={() => onAdd(hour)} style={schedEmptySlot}>
            <Plus size={12} /> Add
          </button>
        )}
        {blocks.map((b) => <ScheduleBlock key={b.id} block={b} onTap={() => onBlockTap(b.id)} />)}
      </div>
    </div>
  );
}

function ScheduleBlock({ block, onTap }) {
  const tones = TYPE_TONES[block.type] || TYPE_TONES.task;
  const IconForType = block.type === "habit" ? Footprints
    : block.type === "med" ? Pill : block.type === "event" ? CalendarClock : ListChecks;
  return (
    <div><button data-planner-block={block.id} onClick={onTap} style={{
      ...schedBlock,
      background: tones.bg,
      borderLeft: `3px solid ${tones.bar}`,
      minHeight: 28 + Math.min(60, block.duration) * 0.5,
    }}>
      <span style={{ ...schedBlockIcon, background: tones.bar }}>
        <IconForType size={11} style={{ color: C.cream }} />
      </span>
      <div style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
        <div style={schedBlockTitle}>{block.title}{block.done && <Check size={11} style={{ color: C.sage, marginLeft: 6 }} />}</div>
        <div style={schedBlockMeta}>{block.duration} MIN · {block.type.toUpperCase()}</div>
      </div>
      {block.anchor && <span style={anchorPill}>ANCHOR</span>}
    </button><PlannerSourceLink item={block} /></div>
  );
}

function FullCycleOverlay({ open, hidden, onClose, onDayTap, realProfile }) {
  if (!open) return null;
  return (
    <div hidden={hidden} style={overlayShell} role="dialog" aria-modal="true" aria-label="Cycle calendar">
      <div style={overlayHead}>
        <button onClick={onClose} style={overlayClose}><ArrowLeft size={16} /></button>
        <div style={{ flex: 1, textAlign: "center" }}>
          <h2 style={overlayTitleWithRoman}>Cycle</h2>
          <p style={calSub}>{profile.phase ? `${profile.phase.toUpperCase()} · DAY ${profile.cycleDay}` : "Cycle not logged"}</p>
        </div>
        <span style={{ width: 32, height: 32 }} />
      </div>
      <div className="fw-sheet-safe" style={{ padding: "0 16px 30px" }}>
        {/* Real production MonthRibbon — same component Planner.jsx mounts on
            the Cycle tab. Phase gradient ribbons, activity bars per day, plum
            today marker, all sourced from the production palette. */}
        <MonthRibbon
          profile={realProfile || {}}
          habitLogs={[]}
          onNavigateToToday={(iso) => onDayTap(iso)}
        />
      </div>
    </div>
  );
}

function WeekPill({ week, onDayTap }) {
  const phases = week.filter((d) => !d.blank).map((d) => d.phase);
  let bg;
  if (phases.length === 0) bg = C.paper;
  else if (phases.every((p) => p === phases[0])) bg = PHASE_DEEP[phases[0]];
  else {
    const unique = [...new Set(phases)];
    const stops = unique.map((p, i) => `${PHASE_DEEP[p]} ${Math.round(100 * i / Math.max(1, unique.length - 1))}%`);
    bg = `linear-gradient(90deg, ${stops.join(", ")})`;
  }
  return (
    <div style={{ ...weekPillStyle, background: bg }}>
      {week.map((d, i) => {
        if (d.blank) return <span key={i} style={dayBlank} />;
        const iso = d.date.toISOString().split("T")[0];
        const isToday = (d.date.getDate() === today.getDate() && d.date.getMonth() === today.getMonth() && d.date.getFullYear() === today.getFullYear());
        // Planner audit round 5 — compositional today cell here too.
        // `dayTileToday` was a hard-coded white pill that wiped the
        // parent's phase-coloured pill background underneath. On
        // phase-fill days we keep the parent gradient showing
        // through and add a cream+espresso ring via box-shadow.
        // On non-phase-fill days we keep the original white pill.
        const isPhaseFill = d.phase === "menstrual" || d.phase === "ovulatory";
        const tileStyle = isToday
          ? (isPhaseFill
              ? { ...dayTile, boxShadow: "0 0 0 2px #F4EDDB, 0 0 0 3.5px #3A2C1A", borderRadius: 10 }
              : dayTileToday)
          : dayTile;
        const numColor = isToday && !isPhaseFill
          ? C.espresso
          : "rgba(255,255,255,0.95)";
        const dashBg = isToday && !isPhaseFill
          ? "rgba(58,44,26,0.30)"
          : "rgba(255,255,255,0.45)";
        return (
          <button key={i} onClick={() => onDayTap(iso)} style={tileStyle}>
            <span style={{ ...dayNum, color: numColor }}>{d.day}</span>
            <span style={{ ...daySymptomDash, background: dashBg }} />
          </button>
        );
      })}
    </div>
  );
}

function DayDetailSheet({ iso, userId, realProfile, onClose, onLog, onSchedule }) {
  const date = parseISO(iso);
  const isFuture = iso > todayISO;
  const cycle = plannerCycle(realProfile, iso);
  const phase = cycle?.phase;
  const [checkin, setCheckin] = useState(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (isFuture) return;
    let active = true;
    setFailed(false);
    setCheckin(null);
    (async () => {
      await checkPlannerOwner(userId);
      const rows = await withTimeout(base44.entities.DailyCheckins.filter({ user_id: userId, date: iso }, "-updated_at", 5), 5000, "Check-in");
      await checkPlannerOwner(userId);
      if (active) setCheckin(rows.find(row => row.user_id === userId && row.date === iso) || {});
    })().catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [iso, userId, isFuture, retry]);
  const phaseHint = {
    menstrual: "Inner winter. Slow, soft, restorative.",
    follicular: "Inner spring. Curious, building, fresh.",
    ovulatory: "Peak energy window. Visibility, bold asks, creative output.",
    luteal: "Inner autumn. Reflective, narrowing, finishing.",
  }[phase];
  return (
    <div style={modalBackdrop} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Day details" style={{ ...modalCard, maxHeight: "85vh", overflowY: "auto", maxWidth: 580 }} onClick={(e) => e.stopPropagation()}>
        <div style={modalHead}>
          <button onClick={onClose} aria-label="Close day details" style={drawerCloseBtn}><ArrowLeft size={14} /></button>
          <span style={{ flex: 1, textAlign: "center", fontSize: 14, fontWeight: 500, color: C.espresso }}>
            {date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}
          </span>
          <button
            data-open-schedule autoFocus onClick={onSchedule}
            style={dayEditBtn}
          >Hour by hour</button>
        </div>
        <h3 style={modalTitle}>{cycle ? `${PHASE_LABEL[phase]} · Day ${cycle.day}` : "Cycle not logged"}</h3>
        {cycle && <Section name="PHASE SUMMARY">
          <div style={{ padding: "12px 14px", borderRadius: 12, background: `${PHASE_LIGHT[phase]}22`, border: `1px solid ${PHASE_LIGHT[phase]}55` }}>
            <span style={{ ...phaseChip, background: `${PHASE_LIGHT[phase]}33`, color: C.espresso }}>
              <span style={{ width: 6, height: 6, borderRadius: 9999, background: PHASE_LIGHT[phase], marginRight: 5 }} />
              {phase[0].toUpperCase() + phase.slice(1)}
            </span>
            <p style={{ ...astraShort, marginTop: 6 }}>{phaseHint}</p>
          </div>
        </Section>}
        {!isFuture && (
          <Section name="WHAT HAPPENED">
            {failed ? <p role="alert">Check-in unavailable. <button onClick={() => setRetry(value => value + 1)}>Try again</button></p>
              : !checkin ? <p role="status">Opening check-in…</p>
              : [checkin.mood, checkin.energy, checkin.sleep_hours].every(value => value == null || value === "")
                ? <p>No mood, energy or sleep logged for this day.</p>
                : <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                    {checkin.mood != null && checkin.mood !== "" && <span style={dayInfoChip}><Smile size={11} /> Mood · {checkin.mood}</span>}
                    {checkin.energy != null && checkin.energy !== "" && <span style={dayInfoChip}><Zap size={11} /> Energy · {checkin.energy}</span>}
                    {checkin.sleep_hours != null && <span style={dayInfoChip}><Moon size={11} /> Sleep · {checkin.sleep_hours}h</span>}
                  </div>}
          </Section>
        )}
        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button data-day-action="event" onClick={() => onLog("event")} style={dayPrimaryBtn}>Plan this day</button>
          {!isFuture && <button data-day-action="symptom" onClick={() => onLog("symptom")} style={daySecondaryBtn}>Log symptoms</button>}
        </div>
      </div>
    </div>
  );
}

export function BlockEditSheet({ block, onClose, onSave, onDelete }) {
  const [draft, setDraft] = useState(block);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState("");
  useEffect(() => { setDraft(block); setSaveError(""); }, [block]);
  if (!block || !draft) return null;
  function set(k, v) { setDraft((d) => ({ ...d, [k]: v })); }
  async function submit(remove = false) {
    if (busy) return;
    setBusy(true); setSaveError("");
    try { await (remove ? onDelete(draft.id) : onSave(draft)); }
    catch { setSaveError(remove ? "That block couldn’t be removed. It’s still here." : "That didn’t save. Your draft is still here — try again."); }
    finally { setBusy(false); }
  }
  return (
    <div style={modalBackdrop} onClick={() => !busy && onClose()}>
      <div className="fw-sheet-safe" role="dialog" aria-modal="true" aria-label="Edit planned block" style={modalCard} onClick={(e) => e.stopPropagation()}>
        <div style={modalHead}>
          <span style={kicker}>EDIT BLOCK</span>
          <button disabled={busy} onClick={onClose} aria-label="Close block editor" style={drawerCloseBtn}><X size={14} /></button>
        </div>
        <h3 style={modalTitle}>{draft.title}</h3>
        <PlannerSourceLink item={draft} disabled={busy} />
        {saveError && <p role="alert" style={{ color: C.espresso, fontSize: 13 }}>{saveError}</p>}
        <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <label style={{ display: "block", marginBottom: 10 }}>
          <span style={miniLabel}>TITLE</span>
          <input type="text" value={draft.title} onChange={(e) => set("title", e.target.value)} style={modalInput} />
        </label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
          <label>
            <span style={miniLabel}>HOUR</span>
            <select value={draft.hour} onChange={(e) => set("hour", Number(e.target.value))} style={modalInput}>
              {Array.from({ length: 24 }, (_, i) => i).map((h) => (
                <option key={h} value={h}>{h === 0 ? 12 : h <= 12 ? h : h - 12}:{h === block.hour ? String(block._raw?.time || block._raw?.start_time || "").match(/^\d{1,2}:(\d{2})/)?.[1] || "00" : "00"} {h < 12 ? "AM" : "PM"}</option>
              ))}
            </select>
          </label>
          <label>
            <span style={miniLabel}>DURATION (MIN)</span>
            <select value={draft.duration} onChange={(e) => set("duration", Number(e.target.value))} style={modalInput}>
              {[...new Set([5, 15, 30, 45, 60, 90, 120, draft.duration])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
        </div>
        <span style={miniLabel}>TYPE</span>
        <div style={chipRowSpacing}>
          {["habit","task","med","event"].map((t) => (
            <button key={t} onClick={() => set("type", t)} style={{
              ...modalChip,
              background: draft.type === t ? C.espresso : C.paperHi,
              color: draft.type === t ? C.cream : C.muted,
              borderColor: draft.type === t ? C.espresso : "rgba(58,44,26,0.18)",
            }}>{t[0].toUpperCase() + t.slice(1)}</button>
          ))}
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
          <input type="checkbox" checked={!!draft.anchor} onChange={(e) => set("anchor", e.target.checked)} style={{ accentColor: C.gold }} />
          <span style={{ fontSize: 12, color: C.espresso }}>Mark as anchor (non-moveable)</span>
        </label>
        <div style={modalFoot}>
          <button onClick={() => submit(true)} style={{ ...modalCancelBtn, color: C.rose, borderColor: `${C.rose}55` }}>
            <Trash2 size={12} /> Delete
          </button>
          <button onClick={onClose} style={modalCancelBtn}>Cancel</button>
          <button onClick={() => submit()} style={modalSaveBtn}>{busy ? "Saving…" : "Save"}</button>
        </div>
        </fieldset>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// FAB + popup (kept from v2)
// ─────────────────────────────────────────────────────────────────────────────
function AddFAB({ onClick }) {
  return (
    <button onClick={onClick} style={fabStyle} aria-label="Quick add">
      <Plus size={26} style={{ color: C.cream }} />
    </button>
  );
}

const ADD_TYPES = [
  { id: "habit", label: "Habit", sub: "Movement or recurring action", Icon: Footprints, tone: C.sage },
  { id: "task", label: "Task", sub: "Work or personal to-do", Icon: ListChecks, tone: C.espresso },
  { id: "med", label: "Medication", sub: "Med or supplement", Icon: Pill, tone: C.blush },
  { id: "meal", label: "Meal", sub: "Plan or log a meal", Icon: Utensils, tone: C.gold },
  { id: "event", label: "Event", sub: "Appointment or calendar", Icon: CalendarClock, tone: C.goldDeep },
  { id: "ritual", label: "Ritual", sub: "Bundle for this phase", Icon: Sparkles, tone: C.muted },
  { id: "hydration", label: "Hydration", sub: "Log a glass of water", Icon: Droplets, tone: "#60B4FA" },
  { id: "note", label: "Note", sub: "Quick journal entry", Icon: StickyNote, tone: C.espresso },
  { id: "checkin", label: "Check-in", sub: "Mood, energy, sleep", Icon: Smile, tone: C.rose },
  { id: "symptom", label: "Symptom", sub: "Log a body signal", Icon: Stethoscope, tone: C.pMenstrual },
];

function AddPopup({ open, onClose }) {
  const [voiceState, setVoiceState] = useState("idle");
  const [transcript, setTranscript] = useState("");
  const [parsed, setParsed] = useState(null);
  const [picked, setPicked] = useState(null);
  const recRef = useRef(null);
  useEffect(() => {
    if (!open) {
      setVoiceState("idle"); setTranscript(""); setParsed(null); setPicked(null);
      try { recRef.current && recRef.current.abort(); } catch {}
    }
  }, [open]);

  function startListening() {
    if (typeof window === "undefined") return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setVoiceState("error");
      setTranscript("Speech recognition isn't available in this browser. Try Chrome on desktop or your phone.");
      return;
    }
    const rec = new SR();
    rec.lang = "en-GB"; rec.interimResults = false; rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const t = e.results[0][0].transcript;
      setTranscript(t); setParsed(parseVoice(t)); setVoiceState("parsed");
    };
    rec.onerror = (e) => { setVoiceState("error"); setTranscript("Couldn't hear that — try again. (" + e.error + ")"); };
    recRef.current = rec;
    setVoiceState("listening"); setTranscript("");
    rec.start();
  }
  function confirm() {
    setVoiceState("idle");
    setTranscript("Added to your schedule.");
    setParsed(null);
    setTimeout(() => { onClose(); setTranscript(""); }, 900);
  }

  if (!open) return null;
  return (
    <div style={addBackdrop} onClick={onClose}>
      <div className="fw-sheet-safe" style={addPopup} onClick={(e) => e.stopPropagation()}>
        <div style={addHead}>
          <span style={kicker}>QUICK ADD</span>
          <button onClick={onClose} style={drawerCloseBtn}><X size={14} /></button>
        </div>
        <div style={addGrid}>
          <div style={voicePane}>
            <button
              onClick={voiceState === "listening" ? () => { try { recRef.current && recRef.current.stop(); } catch {} } : startListening}
              style={{
                ...voiceMicWrap,
                background: voiceState === "listening" ? `${C.gold}33` : `${C.gold}1F`,
                border: `1.5px solid ${C.gold}`,
                animation: voiceState === "listening" ? "fwPulse 1.4s ease-in-out infinite" : "none",
              }}
            >
              <Mic size={32} style={{ color: C.goldDeep }} />
            </button>
            <style>{`@keyframes fwPulse { 0%,100% { box-shadow: 0 0 0 0 ${C.gold}66; } 50% { box-shadow: 0 0 0 14px ${C.gold}00; } }`}</style>
            <h3 style={voiceTitle}>Voice schedule</h3>
            <p style={voiceSub}>
              {voiceState === "idle" && "Tap and tell me what to add"}
              {voiceState === "listening" && <Waveform />}
              {voiceState === "parsed" && (transcript ? `"${transcript}"` : "")}
              {voiceState === "error" && transcript}
            </p>
            {voiceState === "parsed" && parsed && (
              <div style={parsedCard}>
                <span style={kicker}>I HEARD</span>
                <div style={parsedLine}>
                  <span style={parsedChip}>{parsed.title}</span>
                  {parsed.duration && <span style={parsedChip}>{parsed.duration} min</span>}
                  {parsed.when && <span style={parsedChip}>{parsed.when}</span>}
                  {parsed.type && <span style={parsedChip}>{parsed.type}</span>}
                </div>
                <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                  <button onClick={() => { setVoiceState("idle"); setTranscript(""); }} style={modalCancelBtn}>Redo</button>
                  <button onClick={confirm} style={modalSaveBtn}>Add this</button>
                </div>
              </div>
            )}
          </div>
          <div style={manualPane}>
            <span style={kicker}>OR PICK A TYPE</span>
            <div style={manualGrid}>
              {ADD_TYPES.map((t) => (
                <button key={t.id} onClick={() => setPicked(t)} style={manualCard}>
                  <span style={{ ...manualIcon, background: `${t.tone}1F`, color: t.tone }}><t.Icon size={14} /></span>
                  <div style={{ textAlign: "left", flex: 1, minWidth: 0 }}>
                    <div style={manualLabel}>{t.label}</div>
                    <div style={manualSub}>{t.sub}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
        {picked && (
          <GenericAddSheet type={picked} onClose={() => setPicked(null)} onSaved={() => { setPicked(null); onClose(); }} />
        )}
      </div>
    </div>
  );
}

function Waveform() {
  return (
    <span style={{ display: "inline-flex", gap: 3, alignItems: "center" }}>
      <style>{`@keyframes fwBar { 0%,100% { height: 4px; } 50% { height: 14px; } }`}</style>
      {[0, 80, 160, 240, 320].map((d) => (
        <span key={d} style={{
          width: 3, height: 4, background: C.goldDeep, borderRadius: 9999,
          animation: `fwBar 800ms ease-in-out ${d}ms infinite`,
        }} />
      ))}
      <span style={{ marginLeft: 8, fontSize: 12, color: C.goldDeep, fontWeight: 700 }}>Listening…</span>
    </span>
  );
}
function parseVoice(text) {
  const t = text.toLowerCase();
  let duration = null;
  const dm = t.match(/(\d+)\s*(min|mins|minute|minutes|m\b)/);
  if (dm) duration = parseInt(dm[1], 10);
  let when = null;
  if (t.includes("tomorrow")) when = "tomorrow";
  else if (t.includes("tonight")) when = "tonight";
  else if (t.includes("today")) when = "today";
  const tm = t.match(/at\s+(\d{1,2})(:\d{2})?\s*(am|pm)?/);
  if (tm) when = (when ? when + " " : "") + tm[0].trim();
  let type = "task";
  if (/walk|run|stretch|yoga|gym|workout|movement/.test(t)) type = "habit";
  else if (/take\s|pill|capsule|supplement|magnesium|vitamin/.test(t)) type = "med";
  else if (/lunch|dinner|breakfast|meal|snack/.test(t)) type = "meal";
  else if (/call|meeting|appointment|class/.test(t)) type = "event";
  const title = text.replace(/^add\s+a?\s*/i, "").replace(/\s+at\s+\d.*$/i, "").trim();
  return { title: title || text, duration, when, type };
}

function GenericAddSheet({ type, onClose, onSaved }) {
  const [name, setName] = useState("");
  return (
    <div style={modalBackdrop} onClick={onClose}>
      <div style={modalCard} onClick={(e) => e.stopPropagation()}>
        <div style={modalHead}>
          <span style={kicker}>ADD · {type.label.toUpperCase()}</span>
          <button onClick={onClose} style={drawerCloseBtn}><X size={14} /></button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
          <span style={{ ...manualIcon, background: `${type.tone}1F`, color: type.tone, width: 40, height: 40 }}>
            <type.Icon size={18} />
          </span>
          <div>
            <h3 style={{ ...modalTitle, margin: 0 }}>{type.label}</h3>
            <p style={{ fontSize: 12, color: C.muted, margin: "2px 0 0" }}>{type.sub}</p>
          </div>
        </div>
        <label style={{ display: "block", marginBottom: 10 }}>
          <span style={miniLabel}>NAME</span>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="…" style={modalInput} autoFocus />
        </label>
        <div style={modalFoot}>
          <button onClick={onClose} style={modalCancelBtn}>Cancel</button>
          <button onClick={onSaved} disabled={!name.trim()} style={{
            ...modalSaveBtn, opacity: name.trim() ? 1 : 0.4, cursor: name.trim() ? "pointer" : "not-allowed",
          }}>Save</button>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Generic primitives
// ─────────────────────────────────────────────────────────────────────────────
// Row is now a thin wrapper around CardStack — the actual stacked-deck
// visuals + tap/swipe advance + dot pagination all live in CardStack so
// every horizontal slider in the Planner stays consistent.
function Row({ label, children }) {
  return <CardStack label={label}>{children}</CardStack>;
}

// P2-1 — small "+ Add" tap target rendered below a row's CardStack.
// Opens the appropriate UniversalLogger modal via `loggerType` so each
// affected row routes to the right entity (task / meal / ritual).
function RowAddFooter({ label, loggerType }) {
  return (
    <div style={{
      display: "flex", justifyContent: "center",
      margin: "-2px 16px 14px",
    }}>
      <button
        type="button"
        onClick={() => { try { openLogger(loggerType); } catch { /* swallow */ } }}
        style={{
          display: "inline-flex", alignItems: "center", gap: 6,
          padding: "8px 16px", minHeight: 34, borderRadius: 9999,
          background: "transparent",
          border: `1px dashed ${C.muted}66`,
          color: C.espresso, cursor: "pointer",
          fontSize: 12, fontWeight: 600,
          letterSpacing: "0.02em",
        }}
      >
        <Plus size={12} /> {label}
      </button>
    </div>
  );
}

// P2-4 — phase personalisation chips for Body Today. Renders 3 sage-tinted
// chips above the carousel pulling from PHASE_RECS.movement + .rest.
// Hidden for pregnancy / postpartum / menopause stages where cycle phase
// isn't the right framing.
function BodyTodayChips({ phase, lifeStage }) {
  const HIDE_STAGES = ["pregnant-t1", "pregnant-t2", "pregnant-t3", "postpartum", "menopause", "post-menopause"];
  if (HIDE_STAGES.includes(String(lifeStage || "").toLowerCase())) return null;
  const recs = PHASE_RECS[phase];
  if (!recs) return null;
  // Mix one movement tip + one rest tip + one mood tip so the strip
  // covers different facets of "body today" rather than three of the
  // same kind. Fall back gracefully if a slice is missing.
  const picks = [
    recs.movement?.[0],
    recs.rest?.[0],
    recs.mood?.[0],
  ].filter(Boolean);
  if (picks.length === 0) return null;
  return (
    <div style={{
      display: "flex", gap: 8, overflowX: "auto",
      padding: "2px 16px 10px",
      scrollbarWidth: "none", WebkitOverflowScrolling: "touch",
    }}>
      {picks.map((tip, i) => (
        <span key={i} style={{
          flexShrink: 0,
          display: "inline-flex", alignItems: "center",
          padding: "8px 12px",
          borderRadius: 9999,
          background: "rgba(143, 175, 143, 0.16)", // sage @ 16%
          border: "1px solid rgba(143, 175, 143, 0.36)",
          color: "#2F4A2F",
          fontSize: 11.5, fontWeight: 600,
          lineHeight: 1.3,
          maxWidth: 320,
          whiteSpace: "normal",
        }}>{tip}</span>
      ))}
    </div>
  );
}

// P1-3 — empty state for the Condition row. When the user has no health
// conditions on file, point them at the Profile page where conditions
// are managed. Uses the same Row → CardStack shell as a real condition
// row so the visual fits between Stage Row and Rituals.
function ConditionEmptyPrompt() {
  return (
    <Row label="Conditions">
      <article style={{
        background: C.paperHi,
        border: `1px solid ${C.border}`,
        borderRadius: 16,
        padding: "16px 16px 14px",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}>
        <span style={kicker}>HEALTH CONDITIONS</span>
        <h3 style={{
          ...cardTitle,
          margin: "2px 0 0",
        }}>Add yours for personalised tips</h3>
        <p style={{
          margin: 0,
          fontSize: 13,
          color: C.muted,
          lineHeight: 1.5,
        }}>
          Add your health conditions in Profile to see personalised tips here.
        </p>
        <button
          type="button"
          onClick={() => { try { window.location.href = "/Profile"; } catch { /* swallow */ } }}
          style={{
            alignSelf: "flex-start",
            marginTop: 4,
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "8px 14px",
            borderRadius: 9999,
            background: C.espresso,
            color: C.cream,
            border: "none",
            cursor: "pointer",
            fontSize: 12.5,
            fontWeight: 700,
            }}
        >
          Open Profile
          <ChevronRight size={13} />
        </button>
      </article>
    </Row>
  );
}

function Section({ name, children }) {
  return (
    <div style={{ marginTop: 8 }}>
      <div style={sectionLine}>
        <span style={sectionLineRule} />
        <span style={sectionLabel}>{name}</span>
        <span style={sectionLineRule} />
      </div>
      {children}
    </div>
  );
}

function CheckboxRow({ checked, onChange, text, children }) {
  return (
    <label style={checkboxRow}>
      <input type="checkbox" checked={checked} onChange={onChange} style={{ accentColor: C.sage }} />
      <span style={{
        flex: 1, fontSize: 13, color: C.espresso,
        textDecoration: checked ? "line-through" : "none", opacity: checked ? 0.5 : 1,
      }}>{text}</span>
      {children}
    </label>
  );
}

function DemoFooter() {
  return (
    <div style={demoFooter}>
      <span style={kicker}>DEMO · UNIFIED PLANNER v3</span>
      <p style={demoFooterText}>
        One-page slider layout. Schedule & Cycle live in the top row — tap
        to open a full overlay. Floating + at bottom-right for voice and
        quick-add. Not wired to production.
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────────────────────
const shell = {
  background: C.cream, minHeight: "100vh", paddingBottom: 120,
  position: "relative",
  // Brand-P2: vine layer sits at zIndex:0 with the page content lifted to zIndex:1.
  // (We do NOT use `isolation:isolate` here — it created a stacking context that trapped
  // fixed bottom-sheets BELOW the bottom nav. Sheets render as root children above the
  // content wrapper so their z-index resolves in the page/html context, above the nav.)
  overflowX: "clip",
};
const headerStyle = { padding: "20px 16px 8px", background: C.cream };
const greetingRow = { display: "flex", alignItems: "center", gap: 8 };
const greetingText = {
  margin: 0,
};
const greetingSub = { fontSize: 13, color: C.muted, marginTop: 4 };

// Lists
const listsShell = { padding: "10px 16px 14px" };
const listsHead = { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 };
const kicker = {
  fontSize: 10, letterSpacing: "0.18em", textTransform: "uppercase",
  color: C.muted, fontWeight: 700,
};
const listsAddBtn = {
  display: "inline-flex", alignItems: "center", gap: 4,
  padding: "5px 10px", borderRadius: 9999,
  background: C.paperHi, border: "1px solid rgba(58,44,26,0.15)",
  color: C.espresso, fontSize: 11, fontWeight: 700, cursor: "pointer",
};
const listsChipRow = { display: "flex", gap: 6, flexWrap: "wrap" };
const listsChip = {
  display: "inline-flex", alignItems: "center", gap: 5,
  padding: "5px 11px", borderRadius: 9999,
  border: "1px solid",
  fontSize: 12, fontWeight: 600, color: C.espresso, cursor: "pointer",
};
const listsAccordion = {
  marginTop: 8, padding: "8px 12px",
  background: C.paperHi, borderRadius: 12,
  border: "1px solid rgba(58,44,26,0.08)",
  display: "flex", flexDirection: "column", gap: 6,
};
const listsTaskRow = { display: "flex", alignItems: "center", gap: 8 };
const listsDueChip = {
  marginLeft: "auto", fontSize: 9, fontWeight: 700, letterSpacing: "0.10em",
  padding: "2px 6px", borderRadius: 9999,
  background: `${C.gold}1F`, color: C.goldDeep,
};

// Slider row
const rowShell = { marginBottom: 18 };
const rowHead = {
  display: "flex", alignItems: "center", justifyContent: "space-between",
  padding: "0 16px", marginBottom: 8,
};
const rowNav = { display: "flex", alignItems: "center", gap: 5 };
const rowArrow = {
  width: 22, height: 22, borderRadius: 9999,
  background: "transparent", border: "none", color: C.muted, cursor: "pointer",
  display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0,
};
const rowDot = { width: 6, height: 6, borderRadius: 9999 };
const rowTrack = {
  display: "flex", overflowX: "auto",
  scrollSnapType: "x mandatory", gap: 12,
  // Right padding lets the next card peek in from the edge — telegraphs "swipe for more".
  padding: "8px 40px 8px 16px",
  scrollbarWidth: "none", WebkitOverflowScrolling: "touch",
  perspective: 1200,
};
// Base slot — inactive "behind the deck" state. Slightly scaled down +
// dimmed so the active card reads as forward, the next as peeking from
// behind. Shadow values come from Halli's polish spec:
//   inactive: 0 4px 20px rgba(58,44,26,0.12), 0 1px 4px rgba(58,44,26,0.08)
//   active:   0 8px 32px rgba(58,44,26,0.18), 0 2px 8px rgba(58,44,26,0.10)
const rowSlot = {
  flex: "0 0 calc(100% - 48px)", maxWidth: 520,
  scrollSnapAlign: "start",
  borderRadius: 20,
  transform: "scale(0.96) translateZ(0)",
  opacity: 0.85,
  transition: "transform 320ms cubic-bezier(0.16,1,0.3,1), opacity 320ms ease, box-shadow 320ms ease",
  boxShadow:
    "0 4px 20px rgba(58,44,26,0.12), 0 1px 4px rgba(58,44,26,0.08), inset 0 1px 0 rgba(255,255,255,0.5)",
  willChange: "transform, opacity",
};
// Active slot — full scale, gold rim, deeper shadow.
const rowSlotActive = {
  transform: "scale(1) translateZ(0)",
  opacity: 1,
  boxShadow:
    "0 8px 32px rgba(58,44,26,0.18), 0 2px 8px rgba(58,44,26,0.10), 0 -1px 0 rgba(212,175,55,0.22), inset 0 1px 0 rgba(255,255,255,0.7)",
};

// Card primitive — used by SchedulePreviewCard, CyclePreviewCard, Mind
// & insight Row children, Care Row children, etc. Bumped to 20px corners
// + subtle 0.5 alpha border + a deeper shadow stack so cards feel solid
// against the cream backdrop instead of paper-thin.
const cardStyle = {
  // Brand-P2 rich-card treatment (§6.1) — gold colourway tint + gold left rim
  // over the existing layered editorial shadow (lush, not flat cream).
  background: "linear-gradient(165deg, var(--surface) 0%, rgba(168,137,63,0.06) 100%)",
  borderRadius: 20, padding: 16,
  border: "1px solid rgba(212,193,180,0.5)",
  borderLeft: "4px solid var(--gold)",
  boxShadow: "0 4px 20px rgba(58,44,26,0.12), 0 1px 4px rgba(58,44,26,0.08)",
  display: "flex", flexDirection: "column", gap: 8,
  boxSizing: "border-box",
  height: "100%",
  minHeight: 200,
};
const cardHeadRow = { display: "flex", alignItems: "center", gap: 8 };
// P1-1: dropped `flex: 1` from the global cardTitle. cardStyle is a
// column flex container, so `flex: 1` on the h3 made the title grow
// vertically and pushed every sibling (intention textarea, astra
// summary, reflection inputs, etc.) to the bottom of the card,
// leaving a large blank area at the top. Row-context callsites that
// still need the title to expand horizontally between an icon and a
// trailing button (RitualBundleCard, MedsAndSuppsCard, MedicationsTodayCard,
// SleepTargetCard) now pass `flex: 1` inline.
const cardTitle = {
  fontSize: 17, fontWeight: 500, color: C.espresso,
  margin: "2px 0", lineHeight: 1.25, letterSpacing: "-0.005em",
};
const cardSub = { fontSize: 12, color: C.muted, margin: "4px 0 0", lineHeight: 1.5 };
const iconChip = {
  width: 28, height: 28, borderRadius: 9,
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  flexShrink: 0,
};
const expandIconBtn = {
  width: 26, height: 26, borderRadius: 9999,
  background: C.cream, border: "1px solid rgba(58,44,26,0.10)",
  color: C.espresso, cursor: "pointer",
  display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0,
};
const openFullBtn = {
  alignSelf: "flex-start", marginTop: 6,
  display: "inline-flex", alignItems: "center", gap: 4,
  padding: "6px 12px", borderRadius: 9999,
  background: "transparent", color: C.espresso,
  border: "1px solid rgba(58,44,26,0.18)",
  fontSize: 11, fontWeight: 700, cursor: "pointer",
};
const astraTag = { marginLeft: "auto", fontSize: 9, color: C.muted, fontStyle: "italic" };

// Schedule mini rows
const miniRow = {
  display: "flex", alignItems: "center", gap: 8,
  padding: "6px 10px", borderRadius: 10,
};
const miniRowTime = { fontSize: 11, fontWeight: 700, color: C.muted, minWidth: 38 };
const miniRowTitle = { flex: 1, minWidth: 0, fontSize: 12.5, color: C.espresso, fontWeight: 600 };
const miniRowDur = { fontSize: 10, color: C.muted, fontWeight: 600 };

// Cycle mini week strip
const miniWeekRow = {
  display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4, marginTop: 6,
};
const miniWeekCell = {
  display: "flex", flexDirection: "column", alignItems: "center", gap: 2,
  padding: "8px 0", borderRadius: 10,
};
const miniWeekLetter = {
  fontSize: 9, fontWeight: 700, color: "rgba(255,255,255,0.85)", letterSpacing: "0.10em",
};
const miniWeekNum = {
  fontSize: 14, fontWeight: 500,
};

// Body card
const phaseChip = {
  display: "inline-flex", alignItems: "center",
  padding: "3px 9px", borderRadius: 9999,
  fontSize: 10, fontWeight: 700, letterSpacing: "0.06em",
};
const expandBtn = {
  marginLeft: "auto", width: 24, height: 24, borderRadius: 9999,
  background: "transparent", border: "none", color: C.muted,
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  cursor: "pointer", padding: 0,
};
const ringRow = { display: "flex", alignItems: "center", marginTop: 4 };
const ringTitle = { fontSize: 16, fontWeight: 500, color: C.espresso };
const ringSub = { fontSize: 11, color: C.muted, marginTop: 2, fontStyle: "italic" };
const miniChipRow = { display: "flex", flexWrap: "wrap", gap: 5, marginTop: 6 };
const miniChip = {
  display: "inline-flex", alignItems: "center", gap: 4,
  padding: "4px 10px", borderRadius: 9999,
  background: C.cream, border: "1px solid rgba(58,44,26,0.10)",
  color: C.espresso, fontSize: 11, fontWeight: 600, cursor: "pointer",
};
const bodyGridStyle = {
  display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 5, marginTop: 8,
};
const bodyTile = {
  display: "flex", alignItems: "center", gap: 5,
  padding: "6px 8px", borderRadius: 8,
  background: C.cream, border: "1px solid rgba(58,44,26,0.05)",
};
const bodyIcon = {
  width: 20, height: 20, borderRadius: 6,
  display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
};
const bodyValue = { fontSize: 11, fontWeight: 700, color: C.espresso, lineHeight: 1.1 };
const bodyLabel = {
  fontSize: 8.5, letterSpacing: "0.12em", textTransform: "uppercase",
  color: C.muted, fontWeight: 600, marginTop: 1,
};

// Smart View bullets
const bulletList = {
  listStyle: "none", padding: 0, margin: "4px 0 0",
  display: "flex", flexDirection: "column", gap: 6,
};
const bulletLine = {
  display: "flex", alignItems: "flex-start", gap: 8,
  fontSize: 13, color: C.espresso, lineHeight: 1.45,
};
const bulletDot = { width: 5, height: 5, borderRadius: 9999, background: C.gold, marginTop: 7, flexShrink: 0 };

// Cycle zone banner
const cycleBanner = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  padding: "16px 14px 12px",
  borderBottom: "1px solid var(--border)",
};
const cycleBannerLabel = {
  fontSize: 24, fontWeight: 500, color: C.espresso,
  letterSpacing: "-0.01em", lineHeight: 1.1,
};
const cycleBannerSub = { fontSize: 12, color: C.espresso, opacity: 0.7, margin: "4px 0 0" };
const chipBowl = { display: "flex", flexWrap: "wrap", gap: 5, marginTop: 6 };
const softChip = {
  display: "inline-flex", alignItems: "center",
  padding: "3px 9px", borderRadius: 9999,
  background: C.cream, border: "1px solid rgba(58,44,26,0.10)",
  fontSize: 11, color: C.espresso, fontWeight: 600,
};
const softChipDot = { width: 6, height: 6, borderRadius: 9999, marginRight: 5 };
const openCycleBtn = {
  marginTop: 10,
  display: "inline-flex", alignItems: "center", gap: 4,
  background: "transparent", color: C.espresso,
  border: "1px solid rgba(58,44,26,0.18)", borderRadius: 9999,
  padding: "6px 12px", fontSize: 11, fontWeight: 700, cursor: "pointer",
};

// Sections / streak
const sectionLine = { display: "flex", alignItems: "center", gap: 6, padding: "6px 0" };
const sectionLineRule = { flex: 1, height: 1, background: "rgba(58,44,26,0.10)" };
const sectionLabel = { fontSize: 9, fontWeight: 700, letterSpacing: "0.18em", color: C.muted };
const checkboxRow = { display: "flex", alignItems: "center", gap: 8, padding: "5px 0" };
const streakRow = { display: "inline-flex", alignItems: "center", gap: 3, marginLeft: "auto" };
const streakDot = { width: 4, height: 4, borderRadius: 9999, background: C.gold };
const streakLabel = { fontSize: 9.5, color: C.muted, fontWeight: 600, marginLeft: 4 };
const sourceChip = {
  marginLeft: "auto", fontSize: 9, fontWeight: 700, letterSpacing: "0.10em",
  padding: "2px 6px", borderRadius: 9999, background: C.cream, color: C.muted,
};
const medTimeChip = { marginLeft: "auto", fontSize: 10, color: C.muted, fontWeight: 600 };
const addTaskInput = {
  width: "100%", padding: "7px 10px", marginTop: 6,
  borderRadius: 9999, background: C.cream,
  border: "1px dashed rgba(58,44,26,0.20)",
  fontSize: 12, color: C.espresso, outline: "none",
  boxSizing: "border-box",
};

// Consistency
const streakLeadersRow = { display: "flex", gap: 6, justifyContent: "center", flexWrap: "wrap", marginTop: 8 };
const leaderChip = {
  display: "inline-flex", alignItems: "center",
  padding: "4px 10px", borderRadius: 9999,
  background: C.cream, border: "1px solid rgba(58,44,26,0.08)",
  fontSize: 10.5, color: C.espresso,
};

// Rituals
const createRitualCard = {
  background: C.paper,
  border: `2px dashed ${C.gold}`,
  borderRadius: 16, padding: 16,
  display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
  gap: 6, cursor: "pointer", fontFamily: "inherit",
  minHeight: 200, height: "100%", boxSizing: "border-box",
};
const createRitualIcon = {
  width: 48, height: 48, borderRadius: 9999,
  background: `${C.gold}1F`, display: "inline-flex", alignItems: "center", justifyContent: "center",
};
const createRitualTitle = { fontSize: 17, fontWeight: 500, color: C.espresso };
const createRitualSub = { fontSize: 11, color: C.muted, fontStyle: "italic", textAlign: "center" };
const countChip = {
  marginLeft: "auto", fontSize: 9, fontWeight: 700, letterSpacing: "0.10em",
  padding: "3px 8px", borderRadius: 9999,
};
const metaRow = { display: "flex", gap: 5, flexWrap: "wrap" };
const timeChip = {
  display: "inline-flex", alignItems: "center", gap: 4,
  padding: "3px 8px", borderRadius: 9999,
  background: C.cream, fontSize: 10, color: C.espresso, fontWeight: 600,
};
const ritualList = {
  listStyle: "none", padding: 0, margin: "4px 0 0",
  display: "flex", flexDirection: "column", gap: 4,
};
const ritualLine = { display: "flex", alignItems: "center", gap: 5, fontSize: 12, color: C.espresso };
const addToStackBtn = {
  marginTop: 6, padding: "8px 14px", borderRadius: 9999,
  border: "1px solid",
  fontSize: 12, fontWeight: 700, letterSpacing: "0.04em",
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5,
  cursor: "pointer",
};

// Plan a day
const planBtnRow = { display: "flex", gap: 12, marginTop: 6 };
const planBtn = {
  flex: 1, display: "flex", flexDirection: "column",
  alignItems: "center", gap: 6,
  padding: "16px 8px", borderRadius: 14,
  background: C.cream, border: "1px solid rgba(58,44,26,0.10)",
  cursor: "pointer", fontFamily: "inherit", color: C.espresso,
};
const planBtnLabel = { fontSize: 13, fontWeight: 700, color: C.espresso };
const hiddenDateInput = { position: "absolute", opacity: 0, pointerEvents: "none", width: 1, height: 1 };
const editPlanBtn = {
  display: "inline-flex", alignItems: "center", gap: 4,
  background: "transparent", border: "1px solid rgba(58,44,26,0.18)",
  borderRadius: 9999, padding: "4px 10px",
  fontSize: 11, fontWeight: 700, color: C.espresso, cursor: "pointer",
};
const todayPlanList = { listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 6 };
const todayPlanLine = {
  display: "flex", alignItems: "center", gap: 8,
  padding: "6px 8px", borderRadius: 8, background: C.cream,
};
const todayPlanDot = { width: 5, height: 5, borderRadius: 9999, background: C.espresso };
const todayPlanText = { flex: 1, fontSize: 13, color: C.espresso };
const editPlanInput = {
  flex: 1, padding: "5px 8px",
  background: C.paperHi, border: "1px solid rgba(58,44,26,0.12)",
  borderRadius: 6, fontSize: 12, color: C.espresso, outline: "none",
};
const planBackBtn = {
  marginTop: 10,
  background: "transparent", border: "none",
  color: C.muted, fontSize: 11, fontWeight: 700,
  letterSpacing: "0.04em", cursor: "pointer", padding: 0,
  alignSelf: "flex-start",
};

// Week strip
const weekStripGrid = {
  display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 5, marginTop: 6,
};
const weekChip = {
  display: "flex", flexDirection: "column", alignItems: "center", gap: 3,
  padding: "8px 0", borderRadius: 10,
  border: "1px solid",
  cursor: "pointer", fontFamily: "inherit",
};
const weekChipLetter = { fontSize: 9, letterSpacing: "0.10em", fontWeight: 700 };
const weekChipDate = { fontSize: 14, fontWeight: 500 };
const weekChipDot = { width: 6, height: 6, borderRadius: 9999 };
const weekPopover = {
  marginTop: 8, padding: "8px 12px", borderRadius: 10,
  background: C.cream, border: "1px solid rgba(58,44,26,0.08)",
};
const weekPopText = {
  fontSize: 13, color: C.espresso, margin: "4px 0 0",
};

// Intention
const intentionPromptStyle = {
  fontStyle: "italic",
  fontSize: 13, color: C.muted, margin: "4px 0",
};
const intentionTextarea = {
  width: "100%", padding: "10px 12px",
  borderRadius: 10, background: C.cream,
  border: "1px solid rgba(58,44,26,0.10)",
  fontSize: 13, color: C.espresso,
  lineHeight: 1.55, outline: "none", resize: "vertical",
  boxSizing: "border-box",
};
const savedChip = {
  marginTop: 4,
  display: "inline-flex", alignItems: "center", gap: 4,
  fontSize: 10, color: C.sage, fontWeight: 700, alignSelf: "flex-start",
};

// Astra
const astraAvatar = {
  position: "absolute", top: 12, right: 12,
  width: 30, height: 30, borderRadius: 9999,
  background: `${C.gold}22`, border: `1px solid ${C.gold}55`,
  display: "inline-flex", alignItems: "center", justifyContent: "center",
};
const astraShort = {
  fontSize: 13, color: C.espresso, lineHeight: 1.55, margin: 0,
};
const astraOpenBtn = {
  alignSelf: "flex-start", marginTop: 4,
  display: "inline-flex", alignItems: "center", gap: 4,
  background: "transparent", border: "none",
  color: C.espresso, fontSize: 12, fontWeight: 700, cursor: "pointer", padding: 0,
};
const astraSheetText = {
  fontSize: 14, color: C.espresso,
  lineHeight: 1.65, margin: 0,
};

// Meals
const mealRow = { display: "flex", alignItems: "flex-start", gap: 8, padding: "6px 0" };
const mealLabel = { fontSize: 12, fontWeight: 700, color: C.espresso, letterSpacing: "0.04em" };
const mealValue = { fontSize: 11.5, color: C.muted, marginTop: 1, lineHeight: 1.4 };
const addMealBtn = {
  display: "inline-flex", alignItems: "center", gap: 3,
  padding: "3px 8px", borderRadius: 9999,
  background: C.cream, border: "1px dashed rgba(58,44,26,0.20)",
  fontSize: 10, fontWeight: 700, color: C.espresso, cursor: "pointer",
};
const hydrationRow = {
  marginTop: 10,
  display: "flex", alignItems: "center", gap: 8,
  padding: "8px 10px", borderRadius: 9999,
  background: C.cream,
};
const hydrationLabel = { flex: 1, fontSize: 12, color: C.espresso, fontWeight: 600 };
const hydroBtn = {
  width: 22, height: 22, borderRadius: 9999,
  background: C.paperHi, border: "1px solid rgba(58,44,26,0.15)",
  color: C.espresso,
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  cursor: "pointer", padding: 0,
};
const tipText = {
  fontStyle: "italic",
  fontSize: 12, color: C.muted, margin: "8px 0 0", lineHeight: 1.55,
};

// Care
const allDoneChip = {
  marginLeft: "auto",
  display: "inline-flex", alignItems: "center", gap: 3,
  padding: "3px 9px", borderRadius: 9999,
  background: `${C.sage}22`, color: C.sage,
  fontSize: 10, fontWeight: 700,
};
const addMedBtn = {
  alignSelf: "flex-start", marginTop: 8,
  display: "inline-flex", alignItems: "center", gap: 4,
  padding: "5px 10px", borderRadius: 9999,
  background: C.cream, border: "1px dashed rgba(58,44,26,0.20)",
  fontSize: 11, fontWeight: 700, color: C.espresso, cursor: "pointer",
};

// Tonight + sleep
const reflectionRow = { display: "flex", flexDirection: "column", gap: 3, margin: "8px 0" };
const reflectionLabel = { fontSize: 11, color: C.muted, fontWeight: 600 };
const reflectionInput = {
  display: "block", width: "100%", boxSizing: "border-box",
  padding: "7px 10px", borderRadius: 8,
  background: C.cream, border: "1px solid rgba(58,44,26,0.10)",
  fontSize: 12, color: C.espresso, outline: "none",
  };
const sleepTargetTime = {
  fontSize: 18, fontWeight: 500,
  color: C.espresso, margin: "4px 0",
};
const sleepLastNight = { padding: "8px 10px", borderRadius: 10, background: C.cream, marginTop: 4 };
const sleepLastNightText = { fontSize: 12, color: C.espresso, margin: "2px 0 0" };

// GP report
const iconCircle = {
  width: 38, height: 38, borderRadius: 12,
  display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
};
const reportBtn = {
  alignSelf: "flex-start", marginTop: 8,
  display: "inline-flex", alignItems: "center", gap: 4,
  padding: "9px 16px", borderRadius: 9999,
  background: C.espresso, color: C.cream, border: "none",
  fontSize: 12, fontWeight: 700, letterSpacing: "0.04em",
  cursor: "pointer",
};
const reportLastExport = { fontSize: 10, color: C.muted, fontStyle: "italic", marginTop: 8 };
const reportSectionRow = {
  display: "flex", alignItems: "flex-start", gap: 10,
  padding: "10px 12px", borderRadius: 10,
  background: C.paperHi, border: "1px solid rgba(58,44,26,0.08)",
};
const reportSectionLabel = {
  fontSize: 14, fontWeight: 500, color: C.espresso,
};
const reportSectionDesc = { fontSize: 11, color: C.muted, marginTop: 2, lineHeight: 1.4 };

// Full overlay (Schedule / Cycle)
const overlayShell = {
  position: "fixed", inset: 0,
  ...CLEAN_BG, zIndex: 90,
  overflowY: "auto",
  };
const overlayHead = {
  position: "sticky", top: 0, zIndex: 1,
  display: "flex", alignItems: "center", gap: 8,
  padding: "14px 16px",
  background: Clean.surface,
  borderBottom: "1px solid rgba(58,44,26,0.08)",
};
const overlayClose = {
  width: 32, height: 32, borderRadius: 9999,
  background: C.paperHi, border: "1px solid rgba(58,44,26,0.12)",
  color: C.espresso,
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  cursor: "pointer", padding: 0,
};
const overlayTitle = {
  fontSize: 22, fontWeight: 500, color: C.espresso,
  margin: "2px 0 0", letterSpacing: "-0.01em",
};
const overlayHint = {
  padding: "8px 16px 0",
  fontSize: 12, color: C.muted, fontStyle: "italic",
};

// Schedule
const schedHourRow = {
  display: "grid", gridTemplateColumns: "48px 14px 1fr",
  gap: 6, alignItems: "stretch",
  minHeight: 38, padding: "2px 0",
};
const schedHourLabel = {
  fontSize: 10, color: C.muted, fontWeight: 600, textAlign: "right", letterSpacing: "0.04em",
  alignSelf: "flex-start", paddingTop: 4,
};
const schedRailCol = { position: "relative", display: "flex", justifyContent: "center" };
const schedRail = { width: 4, height: "100%", borderRadius: 9999, minHeight: 36 };
const schedRailDot = {
  position: "absolute", left: "50%", transform: "translate(-50%, -50%)",
  width: 10, height: 10, borderRadius: 9999, background: C.espresso,
  boxShadow: `0 0 0 2px ${C.cream}`,
};
const schedNowLine = {
  position: "absolute", left: 12, right: -200, height: 1,
  background: C.espresso, opacity: 0.30,
};
const schedBlockCol = { display: "flex", flexDirection: "column", gap: 4 };
const schedBlock = {
  display: "flex", alignItems: "center", gap: 8,
  padding: "6px 10px 6px 8px", borderRadius: 10,
  background: "transparent", border: "none", cursor: "pointer",
  fontFamily: "inherit", textAlign: "left",
  width: "100%",
};
const schedBlockIcon = {
  width: 22, height: 22, borderRadius: 9999,
  display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
};
const schedBlockTitle = {
  fontSize: 12.5, fontWeight: 700, color: C.espresso,
  display: "flex", alignItems: "center", lineHeight: 1.2,
};
const schedBlockMeta = {
  fontSize: 9, letterSpacing: "0.10em", color: C.muted, fontWeight: 600, marginTop: 2,
};
const anchorPill = {
  fontSize: 8.5, fontWeight: 700, letterSpacing: "0.14em",
  padding: "2px 6px", borderRadius: 9999,
  background: `${C.gold}33`, color: C.goldDeep,
  marginLeft: 4,
};
const schedEmptySlot = {
  display: "inline-flex", alignItems: "center", gap: 4,
  background: "transparent",
  color: "rgba(58,44,26,0.30)",
  border: "1px dashed rgba(58,44,26,0.18)",
  borderRadius: 9999, padding: "4px 10px",
  fontSize: 10, fontWeight: 700, cursor: "pointer",
  alignSelf: "flex-start", margin: "2px 0",
};

// Cycle overlay
const calSub = { fontSize: 11, color: C.muted, marginTop: 4, letterSpacing: "0.10em", fontWeight: 700 };
const dowRow = {
  display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4,
  padding: "12px 6px 4px",
};
const dowLabel = {
  fontSize: 10, color: C.muted, fontWeight: 700, letterSpacing: "0.10em", textAlign: "center",
};
const weekStack = { display: "flex", flexDirection: "column", gap: 8, marginTop: 4 };
const weekPillStyle = {
  display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4,
  padding: 8, borderRadius: 16,
  boxShadow: "0 2px 8px rgba(58,44,26,0.10)",
};
const dayBlank = { display: "block", height: 36 };
const dayTile = {
  background: "transparent", border: "none", padding: "8px 0",
  display: "flex", flexDirection: "column", alignItems: "center", gap: 3,
  cursor: "pointer", fontFamily: "inherit",
};
const dayTileToday = {
  background: "var(--surface)", border: "none", padding: "8px 0",
  display: "flex", flexDirection: "column", alignItems: "center", gap: 3,
  cursor: "pointer", fontFamily: "inherit",
  borderRadius: 10,
  boxShadow: "0 2px 8px rgba(58,44,26,0.15)",
};
const dayNum = { fontSize: 16, fontWeight: 500 };
const daySymptomDash = { width: 14, height: 2, borderRadius: 9999 };
const cycleLegendRow = { display: "flex", flexWrap: "wrap", gap: 10, marginTop: 14, padding: "0 4px" };
const cycleLegendChip = {
  display: "inline-flex", alignItems: "center", gap: 6,
  fontSize: 11, color: C.espresso, fontWeight: 600, textTransform: "capitalize",
};

// Day detail
const dayEditBtn = {
  padding: "5px 12px", borderRadius: 9999,
  background: "transparent", border: "1px solid rgba(58,44,26,0.18)",
  color: C.espresso, fontSize: 11, fontWeight: 700, cursor: "pointer",
};
const dayInfoChip = {
  display: "inline-flex", alignItems: "center", gap: 4,
  fontSize: 11, color: C.espresso, fontWeight: 600,
  padding: "3px 9px", borderRadius: 9999,
  background: C.cream, border: "1px solid rgba(58,44,26,0.08)",
};
const dayPrimaryBtn = {
  flex: 1, padding: "11px 14px", borderRadius: 9999,
  background: C.espresso, color: C.cream, border: "1px solid " + C.espresso,
  fontSize: 12, fontWeight: 700, letterSpacing: "0.04em", cursor: "pointer",
};
const daySecondaryBtn = {
  flex: 1, padding: "11px 14px", borderRadius: 9999,
  background: "transparent", color: C.espresso, border: "1px solid rgba(58,44,26,0.18)",
  fontSize: 12, fontWeight: 700, letterSpacing: "0.04em", cursor: "pointer",
};

// FAB
const fabStyle = {
  position: "fixed", right: 20,
  bottom: "var(--fw-nav-h)",
  width: 56, height: 56, borderRadius: 9999,
  background: C.gold, color: C.cream,
  border: "none", cursor: "pointer",
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  boxShadow: "0 4px 16px rgba(212,175,55,0.40)",
  zIndex: 60,
};
const addBackdrop = {
  position: "fixed", inset: 0,
  background: "rgba(58,44,26,0.45)", zIndex: 92,
  display: "flex", alignItems: "flex-end", justifyContent: "center",
  padding: "0 0 max(16px, env(safe-area-inset-bottom))",
};
const addPopup = {
  width: "100%", maxWidth: 760,
  background: C.cream,
  borderRadius: "22px 22px 0 0",
  padding: "16px 18px 22px",
  boxShadow: "0 -10px 32px rgba(58,44,26,0.20)",
  maxHeight: "85vh", overflowY: "auto",
};
const addHead = { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 };
const addGrid = { display: "grid", gridTemplateColumns: "1fr 1.2fr", gap: 14, alignItems: "start" };
const voicePane = {
  display: "flex", flexDirection: "column", alignItems: "center",
  padding: 16, borderRadius: 14,
  background: C.paperHi, border: `1px solid ${C.gold}33`,
  textAlign: "center", gap: 6,
};
const voiceMicWrap = {
  width: 84, height: 84, borderRadius: 9999,
  display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer",
};
const voiceTitle = { fontSize: 17, fontWeight: 500, color: C.espresso, margin: "8px 0 0" };
const voiceSub = { fontSize: 12, color: C.muted, margin: "4px 0 0" };
const parsedCard = {
  marginTop: 10, padding: "10px 12px", borderRadius: 12,
  background: C.cream, border: `1px solid ${C.gold}55`,
  width: "100%", boxSizing: "border-box",
};
const parsedLine = { display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 };
const parsedChip = {
  display: "inline-flex", alignItems: "center",
  padding: "3px 9px", borderRadius: 9999,
  background: C.paperHi, fontSize: 11, color: C.espresso, fontWeight: 700,
  border: "1px solid rgba(58,44,26,0.10)",
};
const manualPane = { display: "flex", flexDirection: "column", gap: 8 };
const manualGrid = { display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6, marginTop: 4 };
const manualCard = {
  display: "flex", alignItems: "center", gap: 8,
  padding: 10, borderRadius: 12,
  background: C.paperHi, border: "1px solid rgba(58,44,26,0.10)",
  cursor: "pointer", fontFamily: "inherit",
};
const manualIcon = {
  width: 28, height: 28, borderRadius: 9,
  display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
};
const manualLabel = { fontSize: 12.5, fontWeight: 700, color: C.espresso, lineHeight: 1.1 };
const manualSub = { fontSize: 10, color: C.muted, marginTop: 2, lineHeight: 1.3 };

// Modal
const modalBackdrop = {
  position: "fixed", inset: 0,
  background: "rgba(58,44,26,0.40)", zIndex: 9999,
  display: "flex", alignItems: "flex-end", justifyContent: "center",
  padding: "0 0 max(16px, env(safe-area-inset-bottom))",
};
const modalCard = {
  width: "100%", maxWidth: 520,
  background: Clean.surface,
  borderRadius: "22px 22px 0 0",
  // Brand-P2: clear the fixed bottom nav (~72px) + safe-area so the sheet's bottom
  // actions are never hidden behind / clipped by the nav bar.
  // Systemic fix: use the canonical --fw-sheet-safe clearance var.
  padding: "16px 18px var(--fw-sheet-safe)",
  boxShadow: CLEAN_SHADOW,
};
const modalHead = {
  display: "flex", alignItems: "center", justifyContent: "space-between",
  gap: 8, marginBottom: 4,
};
const drawerCloseBtn = {
  width: 28, height: 28, borderRadius: 9999,
  background: C.paperHi, border: "1px solid rgba(58,44,26,0.12)",
  color: C.muted,
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  cursor: "pointer", flexShrink: 0,
};
const modalTitle = {
  fontSize: 22, fontWeight: 500, color: C.espresso,
  letterSpacing: "-0.01em", margin: "4px 0 14px", lineHeight: 1.25,
};
const miniLabel = {
  fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase",
  color: C.muted, fontWeight: 700,
  display: "block", marginBottom: 6,
};
const modalInput = {
  width: "100%", padding: "10px 12px",
  borderRadius: 10, background: C.paperHi,
  border: "1px solid rgba(58,44,26,0.15)",
  fontSize: 14, color: C.espresso, outline: "none",
  boxSizing: "border-box",
};
const chipRowSpacing = { display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 14 };
const modalChip = {
  display: "inline-flex", alignItems: "center", gap: 5,
  padding: "6px 12px", borderRadius: 9999,
  border: "1px solid",
  fontSize: 11.5, fontWeight: 600, cursor: "pointer",
};
const modalFoot = { display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 };
const modalCancelBtn = {
  display: "inline-flex", alignItems: "center", gap: 5,
  padding: "9px 14px", borderRadius: 9999,
  background: "transparent", color: C.muted,
  border: "1px solid rgba(58,44,26,0.18)",
  fontSize: 12, fontWeight: 700, cursor: "pointer",
};
const modalSaveBtn = {
  padding: "9px 18px", borderRadius: 9999,
  background: C.espresso, color: C.cream, border: "1px solid " + C.espresso,
  fontSize: 12, fontWeight: 700, letterSpacing: "0.04em", cursor: "pointer",
};

// Footer
const demoFooter = {
  margin: "20px 16px 0",
  padding: "12px 14px", borderRadius: 12,
  background: "rgba(58,44,26,0.06)",
  textAlign: "center",
};
const demoFooterText = { fontSize: 11, color: C.muted, margin: "6px 0 0", lineHeight: 1.55 };

// ── Header sub-row (greeting + Plan a day pill) ──────────────────────────
const headerSubRow = {
  display: "flex", justifyContent: "space-between", alignItems: "center",
  marginTop: 4, gap: 8, flexWrap: "wrap",
};
const planPillBtn = {
  display: "inline-flex", alignItems: "center", gap: 4,
  padding: "5px 12px", borderRadius: 9999,
  background: C.paperHi, color: C.espresso,
  border: "1px solid rgba(58,44,26,0.15)",
  fontSize: 11, fontWeight: 700, letterSpacing: "0.04em",
  cursor: "pointer",
};

// ── Hero insight card ─────────────────────────────────────────────────────
const heroCard = {
  borderRadius: 20,
  padding: "20px 22px 18px",
  display: "flex", flexDirection: "column", gap: 8,
  // Fixed height so all hero cards in the slider deck render the same size
  // regardless of body length. Tallest content is the Astra reading at ~3
  // lines body + sun illustration; 270 accommodates that with breathing room.
  height: 270,
  overflow: "hidden",
  position: "relative",
  boxSizing: "border-box",
  boxShadow: "0 2px 12px rgba(58,44,26,0.08)",
};
const heroCardRow = {
  display: "flex", alignItems: "flex-start", justifyContent: "space-between",
};
const heroEyebrow = {
  fontSize: 11, fontWeight: 700, letterSpacing: "0.18em",
  textTransform: "uppercase", margin: 0,
};
const heroSunWrap = {
  flexShrink: 0,
  opacity: 0.85,
};
const heroTitle = {
  fontSize: 26, fontWeight: 500, color: C.espresso,
  margin: "4px 0 0", lineHeight: 1.2, letterSpacing: "-0.015em",
};
const heroBody = {
  fontSize: 15, color: "rgba(58,44,26,0.78)",
  margin: "4px 0 0", lineHeight: 1.6,
};
const heroFootRow = {
  display: "flex", alignItems: "center", gap: 5,
  marginTop: 8,
};
const heroFootText = {
  fontSize: 11, color: C.muted, fontWeight: 600,
};

// ── Your Day card (tall) ──────────────────────────────────────────────────
const yourDayCard = {
  background: C.paperHi,
  borderRadius: 20,
  padding: "16px 18px 16px 14px",
  border: "1px solid rgba(212,193,180,0.5)",
  boxShadow: "0 4px 20px rgba(58,44,26,0.12), 0 1px 4px rgba(58,44,26,0.08)",
  minHeight: 380,
  height: "100%",
  display: "flex", flexDirection: "column", gap: 4,
  boxSizing: "border-box",
};
const yourDayHead = {
  display: "flex", alignItems: "center", gap: 8,
};
const yourDayIconChip = {
  width: 28, height: 28, borderRadius: 9999,
  display: "inline-flex", alignItems: "center", justifyContent: "center",
};
const yourDayLabel = {
  fontSize: 11, fontWeight: 700, letterSpacing: "0.18em",
};
const yourDaySectionLine = {
  display: "flex", alignItems: "center", gap: 6,
  padding: "4px 0",
};
const yourDaySectionRule = {
  flex: 1, height: 1, background: "rgba(58,44,26,0.10)",
};
const yourDaySectionName = {
  // Bumped from 9 → 10 px so HABITS / TASKS / MEALS / MEDS labels read
  // clearly inside the card. Still uppercase + muted, still small enough
  // to feel like a section rule rather than content.
  fontSize: 10, fontWeight: 700, letterSpacing: "0.18em",
  color: C.muted,
  };
const yourDayItemRow = {
  display: "flex", alignItems: "center", gap: 8,
  padding: "4px 0",
};
const yourDayItemMeta = {
  fontSize: 9.5, letterSpacing: "0.08em",
};
const yourDayAddBtn = {
  alignSelf: "flex-start", marginTop: 10,
  display: "inline-flex", alignItems: "center", gap: 4,
  padding: "5px 12px", borderRadius: 9999,
  background: "transparent",
  border: "1px dashed",
  fontSize: 11, fontWeight: 700, letterSpacing: "0.04em",
  cursor: "pointer",
};

// ── Plan a day sheet ──────────────────────────────────────────────────────
const blueprintDotsRow = {
  display: "flex", justifyContent: "center", gap: 5, margin: "8px 0 12px",
};
const blueprintDot = {
  width: 7, height: 7, borderRadius: 9999,
  transition: "all 200ms ease",
};
const confirmLineStyle = {
  padding: "8px 12px", borderRadius: 10,
  background: C.paperHi, border: "1px solid rgba(58,44,26,0.08)",
  display: "flex", flexDirection: "column", gap: 2,
};
const addPlanLineBtn = {
  marginTop: 8,
  display: "inline-flex", alignItems: "center", gap: 4,
  padding: "6px 12px", borderRadius: 9999,
  background: C.cream, border: "1px dashed rgba(58,44,26,0.25)",
  color: C.espresso, fontSize: 11, fontWeight: 700, cursor: "pointer",
};

// ── Cycle overlay roman numeral badge ─────────────────────────────────────
const overlayTitleWithRoman = {
  fontSize: 22, fontWeight: 500, color: C.espresso,
  margin: "2px 0 0", letterSpacing: "-0.01em",
  display: "inline-flex", alignItems: "baseline", gap: 8,
};
const cycleRomanBadge = {
  fontSize: 14, fontWeight: 600, fontStyle: "italic",
  color: C.gold, letterSpacing: "0.04em",
};

// ── Mind & Insight extras ────────────────────────────────────────────────
const moodWeekRow = {
  display: "flex", gap: 8, padding: "8px 0", marginTop: 4,
};
const moodDotCol = {
  flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4,
};
const moodDot = {
  width: 18, height: 18, borderRadius: 9999, display: "inline-block",
};
const moodDotLabel = {
  fontSize: 9, letterSpacing: "0.1em", color: C.muted, fontWeight: 700,
};
const miniInputLabel = {
  display: "flex", flexDirection: "column", gap: 4, marginTop: 4,
};
// Phase B follow-up: explicit width so empty inputs stay clickable on mobile.
const miniInput = {
  display: "block", width: "100%", boxSizing: "border-box",
  padding: "7px 10px",
  borderRadius: 8, background: C.cream,
  border: "1px solid rgba(58,44,26,0.10)",
  fontSize: 12,
  color: C.espresso, outline: "none",
};
const talkJessBtn = {
  alignSelf: "flex-start", marginTop: 6,
  display: "inline-flex", alignItems: "center", gap: 4,
  padding: "6px 12px", borderRadius: 9999,
  background: `${C.gold}1F`, border: `1px solid ${C.gold}55`,
  color: C.espresso, fontSize: 11, fontWeight: 700, cursor: "pointer",
};

// Breathwork
const breathwork = {
  display: "flex", alignItems: "center", gap: 8,
  padding: "10px 12px", borderRadius: 12,
  border: "1px solid", cursor: "pointer",
  fontFamily: "inherit",
  width: "100%",
};
const breathName = {
  fontSize: 14, fontWeight: 500, color: C.espresso, lineHeight: 1.2,
};
const breathMeta = {
  fontSize: 10, color: C.muted, marginTop: 2, letterSpacing: "0.04em",
};

// Macro tracker
const macroRingRow = {
  display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, marginTop: 6,
};
const macroCol = {
  display: "flex", flexDirection: "column", alignItems: "center", gap: 2,
};
const macroLabel = {
  fontSize: 11, fontWeight: 700, color: C.espresso,
};
const macroSub = {
  fontSize: 9, letterSpacing: "0.10em", color: C.muted, fontWeight: 600, textTransform: "uppercase",
};

// Hydration
const hydrationCount = {
  fontSize: 28, fontWeight: 500, color: C.espresso, lineHeight: 1,
};
const hydroGlassRow = {
  display: "flex", gap: 5, marginTop: 4,
};
const hydroGlassDot = {
  flex: 1, height: 22, borderRadius: 6,
  border: "1px solid",
  display: "inline-block",
};
const hydroBtnRow = {
  display: "flex", gap: 8, marginTop: 6,
};
const hydroAdjustBtn = {
  flex: 1, padding: "8px 0", borderRadius: 9999,
  background: C.paperHi, color: C.espresso,
  border: "1px solid rgba(58,44,26,0.15)",
  fontSize: 16, fontWeight: 700, cursor: "pointer",
};

// AI meal
const aiMealRow = {
  padding: "6px 10px", borderRadius: 10,
  background: C.cream, border: "1px solid rgba(58,44,26,0.05)",
  display: "flex", flexDirection: "column", gap: 2,
};
const aiMealLabel = {
  fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase",
  color: C.goldDeep, fontWeight: 700,
};
const aiMealText = {
  fontSize: 12, color: C.espresso, lineHeight: 1.4,
};

// Phase recipes
const recipeRow = {
  display: "flex", alignItems: "center", gap: 8,
  padding: "6px 0",
};
const recipeImg = {
  width: 30, height: 30, borderRadius: 9999,
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  flexShrink: 0,
};
const recipeName = {
  fontSize: 13, fontWeight: 600, color: C.espresso, lineHeight: 1.2,
};
const recipeTime = {
  fontSize: 10, color: C.muted, marginTop: 1,
};

// Body scan
const scanRow = {
  display: "flex", alignItems: "center", gap: 8, padding: "4px 0",
};
const scanLabel = {
  fontSize: 10, color: C.muted, fontWeight: 600, minWidth: 50,
};
const scanDots = {
  display: "flex", flex: 1, gap: 6, justifyContent: "center",
};
const scanDot = {
  width: 14, height: 14, borderRadius: 9999,
  border: "1.5px solid", cursor: "pointer",
  background: "transparent", padding: 0,
};

// Tomorrow
const energyForecastRow = {
  display: "flex", alignItems: "center", gap: 8,
  padding: "8px 12px", borderRadius: 10,
  background: C.cream, marginTop: 4,
};
const energyBars = {
  display: "flex", alignItems: "flex-end", gap: 3, height: 14,
};
const energyBar = {
  width: 6, borderRadius: 2, display: "inline-block",
};

// Cycle reflection
const reflectionLine = {
  display: "flex", alignItems: "center", gap: 8, marginTop: 6,
};
const reflectionLineLabel = {
  fontSize: 11, fontWeight: 700, color: C.muted, minWidth: 50, letterSpacing: "0.04em",
};
const reflectionPicks = {
  display: "flex", flex: 1, gap: 4, flexWrap: "wrap",
};
const reflectionPick = {
  padding: "4px 10px", borderRadius: 9999,
  border: "1px solid", cursor: "pointer",
  fontSize: 10.5, fontWeight: 600,
};
