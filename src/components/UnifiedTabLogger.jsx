// ─────────────────────────────────────────────────────────────────────────────
// UnifiedTabLogger — single gold + FAB on every page that opens a bottom sheet
// with two tabs: Log (4 swipeable cards) and Add (Quick Add type grid).
//
// Replaces SmartLoggerV4 as the global logger UI; subscribes to the existing
// openLogger() singleton from loggerState so the call sites that
// already use it keep working. When openLogger(type) is called with a type id,
// the sheet opens on the Add tab and jumps straight into the DetailForm for
// that type.
//
// Default tab on /Planner: Add. On all other pages: Log.
// Hidden on /Ideas (page-level demo owns the surface there).
//
// Brand: no emojis; Lucide icons only. Cards use the flat translateX/scale
// 3D deck pattern proven in SmartLoggerV4 (rotateY caused label clipping).
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Plus, Minus, X as XIcon, Check,
  Heart, Utensils, Pill, Pen, Activity, Sparkles,
  Droplets, Coffee, Wine, ChevronDown, ChevronUp, Flame,
} from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { withTimeout } from "@/utils/safeEntity";
import MealEstimate from "./nutrition/MealEstimate";
import DailyCareForm from "./lifestages/DailyCareForm";
import { useScrollLock } from "@/utils/useScrollLock";
import { computeStreaks, habitDate } from "@/utils/habitStreaks";
import { habitNameOf, habitCompletedOf } from "./planner/cycle/habitLogNormalise";
import { readHabitHistory, changeTrackEntry, createTrackEntry } from "@/pages/trackData";
import { format } from "date-fns";
import { flushPending, subscribePending, pendingCount } from "@/utils/pendingQueue";
import { getUserId, loggerReceipt, checkOwner, writeCheckin as saveDaily, readWater, hydratingDrinks, saveManualLog, syncWater, readManualDay, readDailyCheckin } from "./manualLogger";
import {
  inferMealTypeFromTime,
  readAiAnalysis,
  getMealSummary,
} from "@/utils/nutritionAiAnalysis";
import {
  openLogger,
  closeLogger,
  subscribeLoggerState,
  getLoggerState,
  isCalendarRequest,
} from "./loggerState";
import { TYPES, TypeGrid, DetailForm, WaterNotice } from "./UniversalLogger";
import { medicationKey, readMedications, setMedicationTaken } from "./loggerMedication";
import { createEntry, changeEntry } from "./journal/journalWrites";

// Re-export so consumers that prefer the new module path still work.
export { openLogger, closeLogger };

// ── Tokens ──────────────────────────────────────────────────────────────────
const T = {
  cream:    "#F4EDDB",
  paperHi:  "#F4EFE3",
  espresso: "#3A2C1A",
  blush:    "#E8B4B8",
  sage:     "#8FAF8F",
  muted:    "#9B8B7A",
  gold:     "#D4AF37",
  goldDeep: "#A6862B",
  rose:     "#D45E52",
  plum:     "#4A2A3A",
  cardBg:   "#FAF6EE",
  border:   "rgba(58,44,26,0.12)",
};

// ── Time helpers ────────────────────────────────────────────────────────────
// GO-LIVE 2026-07: retire the app-wide "+" FAB (calendar icon is the single entry).
// Flip to true to bring the legacy FAB back.
const SHOW_LEGACY_FAB = false;
const todayISO = () => format(new Date(), "yyyy-MM-dd");
const writeCheckin = (ownerId, patch) => saveDaily(ownerId, patch, true, todayISO());

async function writeCycleEvent(type, ownerId, flow) {
  try {
    await checkOwner(ownerId);
    const date = todayISO();
    const query = { user_id: ownerId, date, type };
    const rows = await withTimeout(base44.entities.CycleEvents.filter(query, "-created_date", 2));
    if (!Array.isArray(rows) || !loggerReceipt(rows) || rows.length > 1 || rows.some(row =>
      !loggerReceipt(row) || !row?.id || row.user_id !== ownerId || row.date !== date || row.type !== type
    )) throw new Error("Cycle entry unavailable");
    await checkOwner(ownerId);
    if (rows.length === 1) return true;
    const flow_level = ["Light", "Medium", "Heavy"].includes(flow) ? flow.toLowerCase() : undefined;
    const row = await withTimeout(base44.entities.CycleEvents.create({
      ...query, ...(flow_level && type === "PeriodStart" ? { flow_level } : {}),
    }));
    await checkOwner(ownerId);
    return !!row?.id && row.user_id === ownerId && row.date === date && row.type === type &&
      loggerReceipt(row) && (type !== "PeriodStart" || !flow_level || row.flow_level === flow_level);
  } catch { return false; }
}

async function writeEntry(entityName, ownerId, fields, recordId) {
  try {
    await checkOwner(ownerId);
    const entity = base44.entities[entityName];
    const payload = { user_id: ownerId, ...fields };
    const result = recordId
      ? await entity.update(recordId, fields)
      : await entity.create(payload);
    await checkOwner(ownerId);
    if (!result?.id || !loggerReceipt(result) ||
        (recordId && result.id !== recordId)) return null;
    if (result.user_id != null && result.user_id !== ownerId) return null;
    const same = row => row?.id === result.id && loggerReceipt(row) &&
      Object.entries(payload).every(([key, value]) => (
        (key === "time_of_day" && row[key] == null) || JSON.stringify(row[key]) === JSON.stringify(value)
      ));
    if (same(result)) return result;
    const rows = await withTimeout(entity.filter({ user_id: ownerId, id: result.id }, undefined, 1));
    await checkOwner(ownerId);
    return Array.isArray(rows) && loggerReceipt(rows) && rows.length === 1 && same(rows[0]) ? rows[0] : null;
  } catch { return null; }
}



function writeTask(ownerId, title, time_of_day) {
  return writeEntry("PersonalTasks", ownerId, {
    date: todayISO(), title, category: "personal", completed: false,
    time_of_day: time_of_day ? String(time_of_day).toLowerCase() : null,
    notes: "",
  });
}

// ── Tiny shared UI atoms ────────────────────────────────────────────────────
function SectionLabel({ children, style = {} }) {
  return (
    <div style={{
      fontSize: 10, fontWeight: 700, color: T.muted, textTransform: "uppercase",
      letterSpacing: "0.12em", marginBottom: 8, marginTop: 4, ...style,
    }}>{children}</div>
  );
}

function Chip({ active, onClick, children, color = T.gold }) {
  return (
    <button aria-pressed={!!active} onClick={onClick} style={{
      padding: "6px 12px", borderRadius: 14, minHeight: 32,
      border: `1.5px solid ${active ? color : T.border}`,
      background: active ? `${color}22` : "transparent",
      color: T.espresso, fontSize: 12, fontWeight: 600, cursor: "pointer",
      transition: "all 0.18s ease",
    }}>{children}</button>
  );
}

function Dots({ value, onChange, color = T.gold, max = 5 }) {
  return (
    <div style={{ display: "flex", gap: 6 }}>
      {Array.from({ length: max }, (_, i) => (
        <button key={i} onClick={() => onChange(i + 1)} style={{
          width: 30, height: 30, borderRadius: "50%",
          border: `2px solid ${i < value ? color : T.border}`,
          background: i < value ? color : "transparent",
          color: i < value ? T.espresso : T.muted,
          fontSize: 11, fontWeight: 700, cursor: "pointer", padding: 0,
        }}>{i + 1}</button>
      ))}
    </div>
  );
}

function Stepper({ value, onChange, step = 1, min = 0, max = 99, suffix = "", disabled = false, water = false }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <button disabled={disabled || (water && value <= min)} aria-label={water ? "Reduce displayed glasses only" : undefined}
        onClick={() => onChange(Math.max(min, +(value - step).toFixed(3)))} style={{
        width: 32, height: 32, borderRadius: "50%", border: `1.5px solid ${T.border}`,
        background: T.paperHi, color: T.espresso, cursor: "pointer",
        display: "flex", alignItems: "center", justifyContent: "center",
      }}><Minus size={14} /></button>
      <span style={{ minWidth: 48, textAlign: "center", fontWeight: 700, fontSize: 14, color: T.espresso }}>
        {value}{suffix}
      </span>
      <button disabled={disabled || (water && value >= max)} aria-label={water ? "Log 250 ml of water" : undefined}
        onClick={() => onChange(Math.min(max, +(value + step).toFixed(3)))} style={{
        width: 32, height: 32, borderRadius: "50%", border: `1.5px solid ${T.border}`,
        background: T.paperHi, color: T.espresso, cursor: "pointer",
        display: "flex", alignItems: "center", justifyContent: "center",
      }}><Plus size={14} /></button>
    </div>
  );
}

// ─── ArcDial — semicircular 5-segment selector (Energy/Stress/Focus) ────────
// 90×52 SVG, 5 arcs each 33° + 4 gaps × 3.75° = 180°. Tappable segments fill
// in left-to-right as value increases. Tapping active value clears it back
// to 0 so the user can un-set.
function ArcDial({ label, value, onChange, colors }) {
  const cx = 45, cy = 45, R = 36;
  const segDeg = 33, gapDeg = 3.75;
  const startAt = 180;
  const segments = Array.from({ length: 5 }, (_, i) => {
    const a0 = startAt - i * (segDeg + gapDeg);
    const a1 = a0 - segDeg;
    const r0 = a0 * Math.PI / 180;
    const r1 = a1 * Math.PI / 180;
    const x0 = cx + R * Math.cos(r0), y0 = cy - R * Math.sin(r0);
    const x1 = cx + R * Math.cos(r1), y1 = cy - R * Math.sin(r1);
    // sweep-flag=1 → arc curves over the top of the dial (clockwise in SVG)
    return { i, d: `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${R} ${R} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}` };
  });
  return (
    <div style={{ width: 92, display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
      <div style={{
        fontSize: 9, fontWeight: 700, color: T.muted,
        textTransform: "uppercase", letterSpacing: "0.12em",
      }}>{label}</div>
      <svg width="90" height="48" viewBox="0 0 90 52" style={{ overflow: "visible" }}>
        {segments.map(seg => {
          const active = value > seg.i;
          return (
            <path
              key={seg.i}
              d={seg.d}
              fill="none"
              stroke={active ? colors[seg.i] : "rgba(58,44,26,0.12)"}
              strokeWidth="8"
              strokeLinecap="round"
              onClick={() => onChange(value === seg.i + 1 ? 0 : seg.i + 1)}
              style={{ cursor: "pointer" }}
            />
          );
        })}
      </svg>
      <div style={{
        fontSize: 13, fontWeight: 800, color: T.espresso,
        marginTop: -10, }}>{value || 0}/5</div>
    </div>
  );
}

const ARC_COLORS = {
  energy: ["#C8E6C9", "#81C784", "#4CAF50", "#8FAF8F", "#D4AF37"],
  stress: ["#FFF9C4", "#FFE082", "#FFB74D", "#FF8A65", "#E57373"],
  focus:  ["#E3F2FD", "#90CAF9", "#64B5F6", "#42A5F5", "#3A2C1A"],
};

// ─── SliderRow — labeled 1–5 range with espresso thumb + sage fill ──────────
function SliderRow({ label, value, onChange, min = 1, max = 5 }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{
        display: "flex", justifyContent: "space-between", alignItems: "baseline",
        marginBottom: 4,
      }}>
        <span style={{
          fontSize: 10, fontWeight: 700, color: T.muted,
          textTransform: "uppercase", letterSpacing: "0.12em",
        }}>{label}</span>
        <span style={{ fontSize: 12, fontWeight: 700, color: T.espresso }}>{value}/{max}</span>
      </div>
      <input
        type="range" min={min} max={max} value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ width: "100%", accentColor: T.sage, cursor: "pointer" }}
      />
    </div>
  );
}

// ─── Collapsible block ──────────────────────────────────────────────────────
function Collapsible({ title, count, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{ marginBottom: 10 }}>
      <button onClick={() => setOpen(v => !v)} style={{
        width: "100%", padding: "8px 12px", borderRadius: 10,
        background: open ? `${T.gold}14` : "rgba(58,44,26,0.04)",
        border: `1px solid ${open ? T.gold : T.border}`,
        cursor: "pointer",
        display: "flex", alignItems: "center", justifyContent: "space-between",
        fontSize: 11, fontWeight: 700, color: T.espresso,
        textTransform: "uppercase", letterSpacing: "0.10em",
      }}>
        <span>{title}{count > 0 ? ` · ${count}` : ""}</span>
        {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>
      {open && <div style={{ paddingTop: 8 }}>{children}</div>}
    </div>
  );
}

function Toast({ message, visible, success }) {
  return (
    <div role={visible ? "status" : undefined} style={{
      position: "absolute", bottom: 12, left: "50%",
      transform: `translateX(-50%) translateY(${visible ? 0 : 12}px)`,
      background: T.espresso, color: T.cream, padding: "8px 16px", borderRadius: 20,
      fontSize: 12.5, fontWeight: 700, opacity: visible ? 1 : 0,
      transition: "opacity 0.22s ease, transform 0.22s ease",
      pointerEvents: "none", zIndex: 9999, maxWidth: "90%", textAlign: "center",
      display: "inline-flex", alignItems: "center", gap: 6,
      boxShadow: "0 6px 18px rgba(0,0,0,0.25)",
    }}>
      {success && <Check size={13} strokeWidth={3} />} {message}
    </div>
  );
}

function PendingCheckins({ ownerId }) {
  const count = useSyncExternalStore(subscribePending, () => pendingCount(ownerId));
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const retry = async () => {
    if (!ownerId || checking) return;
    setMessage("");
    setChecking(true);
    try {
      const result = await flushPending(base44, ownerId);
      if (!active.current) return;
      if (result.failed || pendingCount(ownerId) !== 0) {
        setMessage("Some entries are still waiting. Check the original day before editing.");
      } else if (result.flushed > 0) {
        setMessage("Your queued entries are confirmed.");
      }
    } catch {
      if (active.current) setMessage("We couldn’t confirm your entries. Try again when connected.");
    } finally {
      if (active.current) setChecking(false);
    }
  };
  if (!count && count !== null && !message) return null;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 16px", flexWrap: "wrap",
      color: T.espresso, fontSize: 14, lineHeight: 1.45, background: T.cardBg }}>
      <span role="status" style={{ flex: 1, minWidth: 150 }}>
        {checking ? "Checking your entries…" : count === null ? "We couldn’t read offline saves on this device." :
          count ? message || "Check-ins are waiting to sync." : message}
      </span>
      {count !== 0 && <button type="button" disabled={checking} onClick={retry}
        style={{ minHeight: 44, color: T.espresso, textDecoration: "underline" }}>Retry sync</button>}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CARD 1 — Check-in (mood tags + arc dials + sleep + water + period + influences)
// ─────────────────────────────────────────────────────────────────────────────
const MOOD_TAG_OPTIONS = [
  "Calm", "Happy", "Energetic", "Frisky", "Mood swings",
  "Irritated", "Sad", "Anxious", "Depressed", "Feeling guilty",
  "Obsessive thoughts", "Low energy", "Apathetic", "Confused", "Very self-critical",
];
const SLEEP_QUALITY_OPTIONS = ["Great sleep", "Good sleep", "Restless sleep", "Couldn't sleep"];
const PERIOD_FLOW_OPTIONS = ["No period", "Spotting", "Light", "Medium", "Heavy", "Very heavy"];
const PERIOD_EVENT_OPTIONS = ["Period started today", "Period ended today"];
const DISCHARGE_OPTIONS = ["No discharge", "Creamy", "Watery", "Sticky", "Egg white", "Spotting", "Unusual"];
// Influences map to DailyCheckins.other_tags[] (matches Today's "Other" chips)
const INFLUENCE_OPTIONS = [
  "Stress", "Meditation", "Journaling", "Breathing exercises",
  "Kegel exercises", "Travel", "Alcohol", "Disease or injury",
];

function toggleTag(values, tag) {
  const tags = new Set(Array.isArray(values) ? values : []);
  if (tags.has(tag)) tags.delete(tag);
  else tags.add(tag);
  return Array.from(tags);
}

function useDailyDraft(ownerId, visible, showToast) {
  const [day, setDay] = useState({});
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const request = useRef(0);
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, [ownerId]);
  useEffect(() => {
    if (!ownerId || !visible) return;
    const current = ++request.current;
    readDailyCheckin(ownerId, todayISO()).then(row => {
      if (active.current && request.current === current) {
        setDay(row);
        setLoadError(false);
      }
    }).catch(() => {
      if (active.current && request.current === current) setLoadError(true);
    });
    const refresh = event => {
      if (event.detail?.ownerId === ownerId && event.detail.entities?.includes("DailyCheckins")) {
        setRetry(n => n + 1);
      }
    };
    window.addEventListener("femwell:offline-confirmed", refresh);
    return () => window.removeEventListener("femwell:offline-confirmed", refresh);
  }, [ownerId, visible, retry]);
  const save = async patch => {
    const current = ++request.current;
    const result = await writeCheckin(ownerId, patch);
    if (!active.current) return;
    if (!result) showToast("We couldn’t confirm your check-in.", false);
    else {
      if (request.current === current) {
        setDay(result);
        setLoadError(false);
      }
      if (result.queued) showToast("Kept on this device. Waiting to sync.", false);
    }
    return result;
  };
  const notice = loadError && <p role="alert">We couldn’t load today’s check-in. <button onClick={() => setRetry(n => n + 1)}>Try again</button></p>;
  return { day, save, notice };
}

function CheckinCard({ showToast, ownerId, visible }) {
  const { day, save, notice } = useDailyDraft(ownerId, visible, showToast);
  const moodTags = new Set(day.mood_tags || []);
  const { energy = 0, stress = 0, focus = 0, sleep_hours: sleep = 7, sleep_quality_tag: sleepQualityTag } = day;
  const [loggedMl, setLoggedMl]           = useState(null);
  const [displayOffset, setDisplayOffset] = useState(0);
  const glasses = Math.max(0, (loggedMl || 0) - displayOffset) / 250;
  const periodFlow = PERIOD_FLOW_OPTIONS.find(option => option.toLowerCase() === String(day.period_flow).toLowerCase()) || "";
  const periodEvents = new Set(day.period_events || []);
  const discharge = day.discharge || "";
  const influences = new Set(day.other_tags || []);

  // V3 sprint Task 1a — show a 1500ms green-checkmark pulse whenever any
  // writeCheckin succeeds. The card auto-saves on every tap, so we hook
  // into the global "femwell:checkin-saved" event emitted from writeCheckin.
  const [savedPulse, setSavedPulse] = useState(false);
  useEffect(() => {
    let t;
    const onSaved = event => {
      if (!ownerId || event.detail?.ownerId !== ownerId) return;
      setSavedPulse(true);
      clearTimeout(t);
      t = setTimeout(() => setSavedPulse(false), 1500);
    };
    window.addEventListener("femwell:checkin-saved", onSaved);
    return () => {
      window.removeEventListener("femwell:checkin-saved", onSaved);
      clearTimeout(t);
    };
  }, [ownerId]);

  // ── Auto-save handlers (every interaction → DailyCheckins upsert) ─────────
  const tapMoodTag = tag => save(row => ({ mood_tags: toggleTag(row.mood_tags, tag) }));
  const tapEnergy = energy => save({ energy });
  const tapStress = stress => save({ stress });
  const tapFocus = focus => save({ focus });
  const tapSleep = sleep_hours => save({ sleep_hours });
  const tapSleepQ = value => save(row => ({ sleep_quality_tag: row.sleep_quality_tag === value ? null : value }));
  const [waterBusy, setWaterBusy] = useState(false);
  const addingWater = useRef(false);
  const [waterError, setWaterError] = useState("");
  const waterRequest = useRef(0);
  useLayoutEffect(() => () => { waterRequest.current++; }, [ownerId]);
  useEffect(() => {
    if (!ownerId || !visible || addingWater.current) return;
    const request = ++waterRequest.current;
    readWater(ownerId, todayISO()).then(({ total }) => {
      if (request === waterRequest.current) {
        setLoggedMl(total);
        setWaterError("");
      }
    }).catch(() => {
      if (request === waterRequest.current) setWaterError("We couldn’t load today’s drinks. Tap + to try again.");
    });
  }, [ownerId, visible]);
  const tapGlasses = async (v) => {
    if (addingWater.current) return;
    if (v < glasses) {
      setDisplayOffset((loggedMl || 0) - v * 250);
      return;
    }
    if (v === glasses) return;
    const request = ++waterRequest.current;
    const active = () => request === waterRequest.current;
    const day = todayISO();
    addingWater.current = true;
    setWaterBusy(true);
    setWaterError("");
    try {
      const { total, water } = await readWater(ownerId, day);
      const row = await saveManualLog(ownerId, "HydrationLog", {
        day_key: day, amount_ml: 250, source: "manual",
      }, active);
      setLoggedMl(total + (water.some(item => item.id === row.id) ? 0 : row.amount_ml));
      syncWater(ownerId, day, row);
    } catch {
      if (active()) {
        setWaterError("We couldn’t confirm the water entry. Tap + to retry.");
        showToast("We couldn’t confirm the water entry.", false);
      }
    } finally {
      addingWater.current = false;
      if (active()) setWaterBusy(false);
    }
  };
  const tapFlow = async option => {
    const value = ["No period", "Spotting"].includes(option) ? option : option.toLowerCase();
    const result = await save(row => ({ period_flow: row.period_flow === value ? null : value }));
    if (result?.period_flow === "Spotting" && !await writeCycleEvent("Spotting", ownerId)) {
      showToast("We couldn’t confirm the spotting entry.", false);
    }
  };
  const tapEvent = async option => {
    const result = await save(row => ({ period_events: toggleTag(row.period_events, option) }));
    if (!result?.period_events?.includes(option)) return;
    const type = option === "Period started today" ? "PeriodStart" : "PeriodEnd";
    const flow = PERIOD_FLOW_OPTIONS.find(value => value.toLowerCase() === String(result.period_flow).toLowerCase());
    if (!await writeCycleEvent(type, ownerId, flow)) showToast("We couldn’t confirm the period entry.", false);
  };
  const tapDischarge = option => save(row => {
    const value = row.discharge === option ? null : option;
    return { discharge: value, cervical_mucus: value };
  });
  const tapInfluence = tag => save(row => ({ other_tags: toggleTag(row.other_tags, tag) }));

  return (
    <div style={{ position: "relative" }}>
      {/* V3 sprint Task 1a — centred green checkmark pulse on save. */}
      <style>{`
        @keyframes femwell-checkin-pulse {
          0%   { transform: translate(-50%, -50%) scale(0); opacity: 0; }
          40%  { transform: translate(-50%, -50%) scale(1.15); opacity: 1; }
          70%  { transform: translate(-50%, -50%) scale(1.00); opacity: 1; }
          100% { transform: translate(-50%, -50%) scale(1.00); opacity: 0; }
        }
      `}</style>
      {savedPulse && (
        <div aria-hidden style={{
          position: "absolute", top: 80, left: "50%",
          transform: "translate(-50%, -50%)",
          width: 64, height: 64, borderRadius: 9999,
          background: "rgba(143,175,143,0.18)",
          border: "2px solid #8FAF8F",
          display: "flex", alignItems: "center", justifyContent: "center",
          color: "#3D6B3D", zIndex: 5,
          animation: "femwell-checkin-pulse 1500ms ease-out forwards",
          pointerEvents: "none",
        }}>
          <Check size={32} strokeWidth={3} />
        </div>
      )}
      {notice}
      <SectionLabel>How are you feeling?</SectionLabel>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 12 }}>
        {MOOD_TAG_OPTIONS.map(m => (
          <Chip key={m} active={moodTags.has(m)} onClick={() => tapMoodTag(m)}>{m}</Chip>
        ))}
      </div>

      {/* 3-dial row */}
      <div style={{
        display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 4,
        marginBottom: 12, padding: "6px 0",
        background: "rgba(58,44,26,0.04)", borderRadius: 12,
        justifyItems: "center",
      }}>
        <ArcDial label="Energy" value={energy} onChange={tapEnergy} colors={ARC_COLORS.energy} />
        <ArcDial label="Stress" value={stress} onChange={tapStress} colors={ARC_COLORS.stress} />
        <ArcDial label="Focus"  value={focus}  onChange={tapFocus}  colors={ARC_COLORS.focus} />
      </div>

      {/* Sleep */}
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        marginBottom: 6, padding: "4px 2px",
      }}>
        <span style={{
          fontSize: 10, fontWeight: 700, color: T.muted,
          textTransform: "uppercase", letterSpacing: "0.12em",
        }}>Sleep last night</span>
        <Stepper value={sleep} onChange={tapSleep} step={0.5} min={0} max={16} suffix="h" />
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 12 }}>
        {SLEEP_QUALITY_OPTIONS.map(s => (
          <Chip key={s} active={sleepQualityTag === s} onClick={() => tapSleepQ(s)}>{s}</Chip>
        ))}
      </div>

      {/* Water */}
      <div style={{ marginBottom: 12 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
          <span style={{
            fontSize: 10, fontWeight: 700, color: T.muted,
            textTransform: "uppercase", letterSpacing: "0.12em",
          }}>Water — {glasses} of 8 glasses</span>
          <Stepper value={glasses} onChange={tapGlasses} water max={Infinity} disabled={waterBusy} />
        </div>
        {displayOffset > 0 && <p role="status">Display only. Your log still shows {loggedMl} ml.</p>}
        {waterError && <p role="alert">{waterError}</p>}
        {visible && <WaterNotice ownerId={ownerId} day={todayISO()} />}
        <div style={{ height: 4, borderRadius: 3, background: "rgba(58,44,26,0.10)", overflow: "hidden" }}>
          <div style={{
            width: `${Math.min(100, (glasses / 8) * 100)}%`, height: "100%",
            background: "#60B4FA", transition: "width 0.3s ease",
          }} />
        </div>
      </div>

      {/* Period */}
      <SectionLabel>Period — flow</SectionLabel>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 8 }}>
        {PERIOD_FLOW_OPTIONS.map(opt => (
          <Chip key={opt} active={periodFlow === opt} onClick={() => tapFlow(opt)}>{opt}</Chip>
        ))}
      </div>
      <SectionLabel>Period — start / end</SectionLabel>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 8 }}>
        {PERIOD_EVENT_OPTIONS.map(opt => (
          <Chip key={opt} active={periodEvents.has(opt)} onClick={() => tapEvent(opt)}>{opt}</Chip>
        ))}
      </div>
      <Collapsible title="Discharge" count={discharge ? 1 : 0}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
          {DISCHARGE_OPTIONS.map(opt => (
            <Chip key={opt} active={discharge === opt} onClick={() => tapDischarge(opt)}>{opt}</Chip>
          ))}
        </div>
      </Collapsible>

      <Collapsible title="What's influencing you?" count={influences.size}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
          {INFLUENCE_OPTIONS.map(opt => (
            <Chip key={opt} active={influences.has(opt)} onClick={() => tapInfluence(opt)}>{opt}</Chip>
          ))}
        </div>
      </Collapsible>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CARD 2 — Body (symptoms + activity + pain sliders + digestion + skin + sex)
// ─────────────────────────────────────────────────────────────────────────────
const SYMPTOM_OPTIONS = [
  "Everything is fine", "Cramps", "Tender breasts", "Headache", "Acne",
  "Backache", "Fatigue", "Cravings", "Insomnia", "Abdominal pain",
  "Bloating", "Nausea", "Vaginal dryness", "Constipation", "Diarrhea",
];
const ACTIVITY_OPTIONS = [
  "Didn't exercise", "Yoga", "Gym", "Pilates", "Running",
  "Swimming", "Cycling", "Walking", "Aerobics", "Team sports",
];
const DIGESTION_OPTIONS = ["Normal digestion", "Bloated", "Nausea", "Constipation", "Diarrhea"];
// V3 Task 3b: expanded skin + hair chip lists. Persisted shape unchanged —
// the HAIR_MAP below normalises display labels back to canonical values.
const SKIN_OPTIONS = ["Oily", "Dry", "Combination", "Breakout", "Clear", "Glowing"];
const HAIR_OPTIONS = ["Shedding", "Thinning", "Normal", "Healthy"];
const SEX_OPTIONS = [
  "Didn't have sex", "Protected sex", "Unprotected sex", "Oral sex",
  "High sex drive", "Neutral sex drive", "Low sex drive", "Sensual touch",
];

function BodyCard({ ownerId, showToast, visible }) {
  const { day, save, notice } = useDailyDraft(ownerId, visible, showToast);
  const symptoms = new Set(day.symptoms || []);
  const activity = new Set(day.activity_tags || []);
  const digestion = new Set(day.digestion_tags || []);
  const sex = new Set(day.sex_tags || []);
  const { cramps = 1, pain = 1, skin_condition: skin, hair_shedding: hair } = day;

  const tapSymptom = tag => save(row => {
    const symptoms = toggleTag(row.symptoms, tag);
    const patch = { symptoms };
    if (symptoms.includes(tag)) {
      const rating = { Bloating: "bloating", Headache: "headache", "Tender breasts": "breast_tenderness" }[tag];
      if (rating && row[rating] == null) patch[rating] = 3;
    }
    return patch;
  });
  const tapActivity = tag => save(row => {
    const activity_tags = toggleTag(row.activity_tags, tag);
    const nonRest = activity_tags.filter(value => value !== "Didn't exercise");
    return { activity_tags, exercise_done: nonRest.length > 0, exercise_type: nonRest.join(", ") || null };
  });
  const tapCramps = cramps => save({ cramps });
  const tapPain = pain => save({ pain });
  const tapDigestion = tag => save(row => ({ digestion_tags: toggleTag(row.digestion_tags, tag) }));
  const tapSkin = value => save(row => ({ skin_condition: row.skin_condition === value ? null : value }));
  const tapHair = value => save(row => ({ hair_shedding: row.hair_shedding === value ? null : value }));
  const tapSex = tag => save(row => {
    const sex_tags = toggleTag(row.sex_tags, tag);
    const patch = { sex_tags };
    if (sex_tags.includes(tag) && row.libido == null) {
      if (tag === "High sex drive") patch.libido = 5;
      else if (tag === "Low sex drive") patch.libido = 1;
    }
    return patch;
  });

  return (
    <div>
      {notice}
      <SectionLabel>Symptoms</SectionLabel>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 12 }}>
        {SYMPTOM_OPTIONS.map(s => (
          <Chip key={s} active={symptoms.has(s)} onClick={() => tapSymptom(s)}>{s}</Chip>
        ))}
      </div>

      <SectionLabel>Activity</SectionLabel>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 12 }}>
        {ACTIVITY_OPTIONS.map(a => (
          <Chip key={a} active={activity.has(a)} onClick={() => tapActivity(a)}>{a}</Chip>
        ))}
      </div>

      <SliderRow label="Cramps" value={cramps} onChange={tapCramps} />
      <SliderRow label="Pain level" value={pain} onChange={tapPain} />

      <SectionLabel>Digestion</SectionLabel>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 12 }}>
        {DIGESTION_OPTIONS.map(d => (
          <Chip key={d} active={digestion.has(d)} onClick={() => tapDigestion(d)}>{d}</Chip>
        ))}
      </div>

      <Collapsible title="Skin & Hair" count={(skin ? 1 : 0) + (hair ? 1 : 0)}>
        <div style={{
          fontSize: 10, fontWeight: 700, color: T.muted,
          textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 6,
        }}>Skin</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 10 }}>
          {SKIN_OPTIONS.map(opt => (
            <Chip key={opt} active={skin === opt} onClick={() => tapSkin(opt)}>{opt}</Chip>
          ))}
        </div>
        <div style={{
          fontSize: 10, fontWeight: 700, color: T.muted,
          textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 6,
        }}>Hair shedding</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
          {HAIR_OPTIONS.map(opt => (
            <Chip key={opt} active={hair === opt} onClick={() => tapHair(opt)}>{opt}</Chip>
          ))}
        </div>
      </Collapsible>

      <Collapsible title="Intimacy" count={sex.size}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
          {SEX_OPTIONS.map(opt => (
            <Chip key={opt} active={sex.has(opt)} onClick={() => tapSex(opt)}>{opt}</Chip>
          ))}
        </div>
      </Collapsible>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CARD 2 — Nourish (meal logger with optional estimates,
// drinks with size scaling, hydration tracker, daily calorie + macro totals)
// ─────────────────────────────────────────────────────────────────────────────
const NOURISH_MEAL_TYPES = [
  { id: "breakfast", label: "Morning" },
  { id: "lunch",     label: "Midday" },
  { id: "dinner",    label: "Evening" },
  { id: "snack",     label: "Snack" },
];
const NOURISH_PORTIONS = [
  { id: "small",  label: "Small",  mult: 0.7 },
  { id: "medium", label: "Medium", mult: 1.0 },
  { id: "large",  label: "Large",  mult: 1.4 },
];
const WELLNESS_GOALS = [
  { id: "energy",            label: "Energy" },
  { id: "hormone_support",   label: "Hormone Support" },
  { id: "gut_health",        label: "Gut Health" },
  { id: "weight_balance",    label: "Weight Balance" },
  { id: "anti_inflammatory", label: "Anti-inflammatory" },
  { id: "mood_support",      label: "Mood Support" },
  { id: "general_wellness",  label: "General Wellness" },
];
const NOURISH_DRINK_TYPES = [
  { id: "water",      label: "Water",      ml: 250, Icon: Droplets, tone: "#60B4FA" },
  { id: "coffee",     label: "Coffee",     ml: 240, Icon: Coffee,   tone: T.espresso },
  { id: "tea",        label: "Tea",        ml: 240, Icon: Coffee,   tone: T.muted },
  { id: "soft_drink", label: "Soft drink", ml: 330, Icon: Droplets, tone: T.gold },
  { id: "juice",      label: "Juice",      ml: 250, Icon: Droplets, tone: T.blush },
  { id: "alcohol",    label: "Alcohol",    ml: 250, Icon: Wine,     tone: T.plum },
  { id: "smoothie",   label: "Smoothie",   ml: 300, Icon: Droplets, tone: T.sage },
  { id: "milk",       label: "Milk",       ml: 200, Icon: Droplets, tone: "#D4C8A8" },
];
const DRINK_KCAL = {
  water: 0, coffee: 5, tea: 2, soft_drink: 140,
  juice: 110, alcohol: 180, smoothie: 200, milk: 120,
};
const DRINK_SIZE_MULT = { small: 0.6, medium: 1.0, large: 1.6 };

const PORTION_MULT_MAP = { small: 0.7, medium: 1.0, large: 1.4 };
function NourishCard({ showToast, ownerId, visible }) {
  const analysisRequest = useRef(0);
  useLayoutEffect(() => () => { analysisRequest.current++; }, [ownerId]);
  // ── Loaded data ───────────────────────────────────────────────────────────
  const [userId, setUserId]             = useState(null);
  const [nutProfile, setNutProfile]     = useState(null);
  const [meals, setMeals]               = useState([]);
  const [drinkLogs, setDrinkLogs]       = useState([]);
  const [hydrationLogs, setHydrationLogs] = useState([]);

  // ── Meal-logger form state ────────────────────────────────────────────────
  const [mealText, setMealText]         = useState("");
  const [mealType, setMealType]         = useState(() => inferMealTypeFromTime());
  const [userToggledType, setUserToggledType] = useState(false);
  const [portionSize, setPortionSize]   = useState("medium");
  const [selectedGoal, setSelectedGoal] = useState(null);
  const [showGoalPicker, setShowGoalPicker] = useState(false);
  const [logging, setLogging]           = useState(false);
  const [estimateTarget, setEstimateTarget] = useState(null);
  const [quickCheck, setQuickCheck]     = useState(null); // last analysis result
  const [showTimeline, setShowTimeline] = useState(true);

  // ── Drinks ────────────────────────────────────────────────────────────────
  const [drinkPicker, setDrinkPicker]   = useState(null); // { typeId, size: "medium" }
  const [showCustom, setShowCustom]     = useState(false);
  const [customName, setCustomName]     = useState("");
  const [customMl, setCustomMl]         = useState(250);
  const [customKcal, setCustomKcal]     = useState(0);

  const [logError, setLogError] = useState("");
  const [drinkError, setDrinkError] = useState("");
  const [drinkBusy, setDrinkBusy] = useState(false);
  const [mealError, setMealError] = useState("");
  const drinkRequest = useRef(0);
  const busy = useRef(false);
  const day = todayISO();
  useLayoutEffect(() => () => { drinkRequest.current++; }, [ownerId]);
  useEffect(() => {
    if (!ownerId || !visible) return;
    let cancelled = false;
    const request = drinkRequest.current;
    (async () => {
      try {
        await checkOwner(ownerId);
        const [profiles, mealLogs, ledger] = await Promise.all([
          base44.entities.NutritionProfile.filter({ user_id: ownerId }).catch(() => []),
          readManualDay(ownerId, day, "MealLog"),
          readWater(ownerId, day),
        ]);
        await checkOwner(ownerId);
        if (cancelled || request !== drinkRequest.current || busy.current) return;
        setUserId(ownerId);
        setNutProfile(profiles.find(row => row.user_id === ownerId) || null);
        setMeals(mealLogs);
        setDrinkLogs(ledger.drinks);
        setHydrationLogs(ledger.water);
        setLogError("");
      } catch {
        if (!cancelled) setLogError("We couldn’t load all of today’s entries. Reopen Nourish to try again.");
      }
    })();
    return () => { cancelled = true; };
  }, [ownerId, visible, day]);

  // ── Derived totals (memo not strictly needed at this size) ────────────────
  const totalDrinkCal = drinkLogs.reduce((s, d) => s + (Number(d.calories) || 0), 0);
  const totalMealCal = meals.reduce((s, m) => {
    const sum = getMealSummary(m).summary;
    const mult = PORTION_MULT_MAP[m.portion_size] || 1.0;
    return s + Math.round((sum?.calories || 0) * mult);
  }, 0);
  const totalCal = totalMealCal + totalDrinkCal;
  const totalProtein = meals.reduce((s, m) => {
    const sum = getMealSummary(m).summary;
    const mult = PORTION_MULT_MAP[m.portion_size] || 1.0;
    return s + Math.round((sum?.protein_g || 0) * mult);
  }, 0);
  const totalCarbs = meals.reduce((s, m) => {
    const sum = getMealSummary(m).summary;
    const mult = PORTION_MULT_MAP[m.portion_size] || 1.0;
    return s + Math.round((sum?.carbs_g || 0) * mult);
  }, 0);
  const calTarget = nutProfile?.calories_target || nutProfile?.calorie_target || 2000;
  const calPct = Math.min(100, Math.round((totalCal / calTarget) * 100));
  const totalHydrationMl = hydrationLogs.reduce((s, l) => s + l.amount_ml, 0)
    + drinkLogs.filter(d => hydratingDrinks.has(d.drink_type)).reduce((s, d) => s + d.amount_ml, 0);
  const hydrationTarget = nutProfile?.hydration_target_ml || 2000;
  const glassDots = Math.max(8, Math.round(hydrationTarget / 250));
  const glassesLit = Math.min(glassDots, Math.floor(totalHydrationMl / 250));

  // ── logMeal pipeline (mirrors NutritionTodayTab) ─────────────────────────
  const logMeal = async () => {
    const trimmed = mealText.trim();
    if (!trimmed || !userId || busy.current) return;
    busy.current = true;
    setLogging(true);
    setMealError("");
    setQuickCheck(null);
    const request = ++analysisRequest.current;
    const active = () => request === analysisRequest.current && userId === ownerId;

    const resolvedType = userToggledType ? mealType : inferMealTypeFromTime();
    try {
      const log = await saveManualLog(ownerId, "MealLog", {
        day_key: day, meal_type: resolvedType, method: "text", raw_text: trimmed,
        ...(selectedGoal ? { wellness_goal: selectedGoal } : {}),
        portion_size: portionSize,
      }, active);
      setMeals(prev => [...prev.filter(item => item.id !== log.id), log]);
      setMealText("");
      setEstimateTarget(log.ai_analysis ? null : log);
      showToast("Meal logged");
    } catch {
      if (active()) setMealError("We couldn’t confirm your meal. Try again.");
    } finally {
      busy.current = false;
      if (active()) setLogging(false);
    }
  };

  const applyEstimate = ({ update }) => {
    setMeals(prev => prev.map(m => m.id === estimateTarget.id ? { ...m, ...update } : m));
    const { insight } = update.ai_analysis;
    setQuickCheck({
      headline: insight?.headline, smart_swap: insight?.smart_swap,
      wellness_impact: insight?.wellness_impact, overall: update.meal_score,
    });
    setEstimateTarget(null);
  };

  const removeEntry = async (name, id) => {
    if (busy.current || !userId) return;
    const request = ++drinkRequest.current;
    busy.current = true;
    setDrinkBusy(true);
    try {
      await checkOwner(ownerId);
      const rows = await readManualDay(ownerId, day, name);
      const entry = rows.find(row => row.id === id);
      await checkOwner(ownerId);
      if (!entry || request !== drinkRequest.current) return;
      const result = await base44.entities[name].delete(id);
      if (result === false || (result && !loggerReceipt(result))) throw new Error("Delete failed");
      const remaining = await readManualDay(ownerId, day, name);
      await checkOwner(ownerId);
      if (request !== drinkRequest.current || remaining.some(row => row.id === id)) throw new Error("Unconfirmed deletion");
      if (name === "MealLog") {
        if (id === estimateTarget?.id) setEstimateTarget(null);
        setMeals(remaining);
      } else {
        setDrinkLogs(remaining);
        if (hydratingDrinks.has(entry.drink_type)) syncWater(ownerId, day);
      }
    } catch {
      if (request === drinkRequest.current) showToast("We couldn’t confirm removal.", false);
    } finally {
      busy.current = false;
      if (request === drinkRequest.current) setDrinkBusy(false);
    }
  };

  const openDrinkPicker = typeId => setDrinkPicker({ typeId, size: "medium" });
  const saveDrink = async (type, amount_ml, calories) => {
    if (busy.current || !userId) return;
    if (!Number.isSafeInteger(amount_ml) || amount_ml <= 0 ||
        !Number.isFinite(calories) || calories < 0) {
      setDrinkError("Enter a positive amount in ml and zero or more kcal.");
      return;
    }
    const request = ++drinkRequest.current;
    const active = () => request === drinkRequest.current;
    busy.current = true;
    setDrinkBusy(true);
    setDrinkError("");
    try {
      const water = type === "water";
      const log = await saveManualLog(ownerId, water ? "HydrationLog" : "DrinkLog", {
        day_key: day, amount_ml,
        ...(water ? { source: "manual" } : { drink_type: type, calories }),
      }, active);
      const append = prev => [...prev.filter(item => item.id !== log.id), log];
      if (water) setHydrationLogs(append);
      else setDrinkLogs(append);
      if (hydratingDrinks.has(type)) syncWater(ownerId, day, log);
      showToast(water ? `+${amount_ml} ml water` : "Drink logged");
      setDrinkPicker(null);
      if (type === "other") {
        setCustomName("");
        setCustomMl(250);
        setCustomKcal(0);
        setShowCustom(false);
      }
    } catch {
      if (active()) setDrinkError("We couldn’t confirm your drink. Try again.");
    } finally {
      busy.current = false;
      if (active()) setDrinkBusy(false);
    }
  };

  const confirmDrink = () => {
    if (!drinkPicker) return;
    const info = NOURISH_DRINK_TYPES.find(d => d.id === drinkPicker.typeId);
    const mult = DRINK_SIZE_MULT[drinkPicker.size];
    saveDrink(info.id, Math.round(info.ml * mult), Math.round(DRINK_KCAL[info.id] * mult));
  };

  // ── Group meals by type for the timeline ──────────────────────────────────
  const mealsByType = NOURISH_MEAL_TYPES.reduce((acc, t) => {
    acc[t.id] = meals.filter(m => m.meal_type === t.id);
    return acc;
  }, {});
  const visibleMealCount = showTimeline ? 999 : 4;
  const totalMealsLogged = meals.length;

  const selectedGoalObj = WELLNESS_GOALS.find(g => g.id === selectedGoal);

  return (
    <div>
      {logError && <p role="alert">{logError}</p>}
      {/* ── Calorie summary bar ──────────────────────────────────────────── */}
      <div hidden={!userId || !!logError} style={{
        background: "rgba(58,44,26,0.04)", borderRadius: 12,
        padding: "10px 12px", marginBottom: 12,
      }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 6 }}>
          <span style={{
            fontSize: 10, fontWeight: 700, color: T.muted,
            textTransform: "uppercase", letterSpacing: "0.12em",
          }}>Today</span>
          <span style={{ fontSize: 11, color: T.muted }}>
            {totalCal > 0 ? `${Math.max(0, calTarget - totalCal)} kcal left` : `target ${calTarget}`}
          </span>
        </div>
        <div style={{ height: 6, borderRadius: 4, background: "rgba(58,44,26,0.10)", overflow: "hidden", marginBottom: 8 }}>
          <div style={{
            height: "100%", borderRadius: 4,
            width: `${calPct}%`,
            background: totalCal > calTarget ? T.rose : T.sage,
            transition: "width 0.4s ease",
          }} />
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          {[
            { label: "kcal",    value: totalCal },
            { label: "Protein", value: `${totalProtein}g` },
            { label: "Carbs",   value: `${totalCarbs}g` },
            { label: "Drinks",  value: totalDrinkCal },
          ].map(c => (
            <div key={c.label} style={{
              flex: 1, background: T.paperHi, border: `1px solid ${T.border}`,
              borderRadius: 8, padding: "5px 4px", textAlign: "center",
            }}>
              <div style={{
                fontSize: 9, fontWeight: 700, color: T.muted,
                textTransform: "uppercase", letterSpacing: "0.10em",
              }}>{c.label}</div>
              <div style={{ fontSize: 12, fontWeight: 700, color: T.espresso, marginTop: 2 }}>{c.value}</div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Meal logger ──────────────────────────────────────────────────── */}
      <SectionLabel>Log a meal</SectionLabel>
      <textarea
        value={mealText} disabled={logging} onChange={e => setMealText(e.target.value)}
        placeholder="What did you eat? Describe naturally…"
        rows={2}
        style={{
          width: "100%", boxSizing: "border-box",
          padding: "8px 12px", borderRadius: 10, minHeight: 56,
          border: `1.5px solid ${T.border}`, background: T.paperHi,
          fontSize: 13, color: T.espresso, outline: "none", marginBottom: 8,
          resize: "vertical", fontFamily: "inherit",
        }}
      />

      <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 8 }}>
        {NOURISH_MEAL_TYPES.map(t => {
          const effective = userToggledType ? mealType : inferMealTypeFromTime();
          return (
            <Chip key={t.id} active={effective === t.id}
              onClick={() => { setMealType(t.id); setUserToggledType(true); }}>
              {t.label}
            </Chip>
          );
        })}
      </div>

      <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        {NOURISH_PORTIONS.map(p => (
          <button key={p.id} onClick={() => setPortionSize(p.id)} style={{
            flex: 1, padding: "6px 10px", borderRadius: 14, minHeight: 32,
            border: `1.5px solid ${portionSize === p.id ? T.gold : T.border}`,
            background: portionSize === p.id ? `${T.gold}22` : T.paperHi,
            color: T.espresso, fontSize: 12, fontWeight: 600, cursor: "pointer",
          }}>{p.label}</button>
        ))}
      </div>

      <button onClick={() => setShowGoalPicker(v => !v)} style={{
        background: "none", border: "none", padding: "4px 0", cursor: "pointer",
        color: selectedGoal ? T.goldDeep : T.muted,
        fontSize: 11.5, fontWeight: 600, marginBottom: 6,
        display: "inline-flex", alignItems: "center", gap: 4,
      }}>
        {selectedGoalObj ? selectedGoalObj.label : "Optional: your goal"}
        {showGoalPicker ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
      </button>
      {showGoalPicker && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 8 }}>
          {WELLNESS_GOALS.map(g => (
            <Chip key={g.id} active={selectedGoal === g.id}
              onClick={() => { setSelectedGoal(selectedGoal === g.id ? null : g.id); setShowGoalPicker(false); }}>
              {g.label}
            </Chip>
          ))}
        </div>
      )}

      {mealError && <p role="alert">{mealError}</p>}
      <button onClick={logMeal} disabled={!mealText.trim() || logging || drinkBusy || !userId} style={{
        width: "100%", padding: "10px 18px", borderRadius: 10, border: "none",
        background: (mealText.trim() && !logging) ? T.espresso : "rgba(58,44,26,0.20)",
        color: T.cream, fontWeight: 700, fontSize: 13,
        cursor: (mealText.trim() && !logging) ? "pointer" : "not-allowed",
        minHeight: 40, marginBottom: 10,
        display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8,
      }}>
        {logging ? "Saving…" : "Log meal"}
      </button>

      {estimateTarget && estimateTarget.user_id === ownerId && (
        <MealEstimate key={estimateTarget.id} meal={estimateTarget} onEstimated={applyEstimate} />
      )}

      {/* ── Quick Check result ───────────────────────────────────────────── */}
      {quickCheck && (
        <div style={{
          background: "#F0FAF5", border: "1px solid #C3E6D4",
          borderRadius: 12, padding: "10px 12px", marginBottom: 12, position: "relative",
        }}>
          <button onClick={() => setQuickCheck(null)} style={{
            position: "absolute", top: 6, right: 8,
            background: "none", border: "none", cursor: "pointer", color: T.muted, padding: 0,
          }}><XIcon size={12} /></button>
          {quickCheck.headline && (
            <div style={{
              fontSize: 12, fontWeight: 700, color: "#1A6645", marginBottom: 4,
              }}>{quickCheck.headline}</div>
          )}
          {quickCheck.wellness_impact && (
            <div style={{ fontSize: 11, color: "#2D5540", lineHeight: 1.4, marginBottom: 6 }}>
              {quickCheck.wellness_impact}
            </div>
          )}
          {quickCheck.smart_swap && (
            <div style={{
              fontSize: 11, color: "#7A5A20",
              background: "#FFF8EE", border: "1px solid #F5DFA8",
              borderRadius: 8, padding: "5px 8px", marginBottom: 4,
            }}>
              <strong>Swap idea:</strong> {quickCheck.smart_swap}
            </div>
          )}
          {quickCheck.overall != null && (
            <div style={{ fontSize: 10, color: "#2D5540", marginTop: 4 }}>
              Score: <strong>{quickCheck.overall}/10</strong>
            </div>
          )}
        </div>
      )}

      {/* ── Today's meal timeline ────────────────────────────────────────── */}
      {totalMealsLogged > 0 && (
        <>
          <button onClick={() => setShowTimeline(v => !v)} style={{
            width: "100%", padding: "8px 12px", borderRadius: 10,
            background: showTimeline ? `${T.gold}14` : "rgba(58,44,26,0.04)",
            border: `1px solid ${showTimeline ? T.gold : T.border}`,
            cursor: "pointer", marginBottom: 8,
            display: "flex", alignItems: "center", justifyContent: "space-between",
            fontSize: 11, fontWeight: 700, color: T.espresso,
            textTransform: "uppercase", letterSpacing: "0.10em",
          }}>
            <span>Today's meals · {totalMealsLogged}</span>
            {showTimeline ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          {showTimeline && (
            <div style={{ marginBottom: 12 }}>
              {NOURISH_MEAL_TYPES.map(t => {
                const typeMeals = (mealsByType[t.id] || []).slice(0, visibleMealCount);
                if (typeMeals.length === 0) return null;
                return (
                  <div key={t.id} style={{ marginBottom: 8 }}>
                    <div style={{
                      fontSize: 9, fontWeight: 700, color: T.muted,
                      textTransform: "uppercase", letterSpacing: "0.10em", marginBottom: 4,
                    }}>{t.label}</div>
                    {typeMeals.map(m => {
                      const summary = getMealSummary(m).summary;
                      const mult = PORTION_MULT_MAP[m.portion_size] || 1.0;
                      const kcal = Math.round((summary?.calories || 0) * mult);
                      const score = m.meal_score;
                      return (
                        <div key={m.id} style={{
                          background: T.paperHi, border: `1px solid ${T.border}`,
                          borderRadius: 10, padding: "6px 10px", marginBottom: 4,
                          display: "flex", alignItems: "center", gap: 8,
                        }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{
                              fontSize: 12, color: T.espresso, fontWeight: 500,
                              whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
                            }}>{m.raw_text}</div>
                            <div style={{ fontSize: 10, color: T.muted, marginTop: 2,
                              display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              {m.portion_size && m.portion_size !== "medium" && (
                                <span>{m.portion_size}</span>
                              )}
                              {kcal > 0 && <span>~{kcal} kcal</span>}
                              {score != null && (
                                <span style={{
                                  background: `${T.gold}22`, color: T.goldDeep,
                                  padding: "1px 6px", borderRadius: 8, fontWeight: 700,
                                }}>{score}/10</span>
                              )}
                            </div>
                            {readAiAnalysis(m)?.insight?.headline && (
                              <div style={{
                                fontSize: 10, color: T.sageDeep, fontStyle: "italic", marginTop: 2,
                                whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
                              }}>{readAiAnalysis(m).insight.headline}</div>
                            )}
                          </div>
                          <button disabled={drinkBusy || logging} onClick={() => removeEntry("MealLog", m.id)} style={{
                            background: "none", border: "none", color: T.muted, cursor: "pointer",
                            padding: 4,
                          }}><XIcon size={12} /></button>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ── Drinks ───────────────────────────────────────────────────────── */}
      <SectionLabel>Drinks</SectionLabel>
      {drinkError && <p role="alert">{drinkError}</p>}
      {visible && <WaterNotice ownerId={ownerId} day={day} />}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
        {NOURISH_DRINK_TYPES.map(d => (
          <button key={d.id} disabled={drinkBusy || logging} onClick={() => openDrinkPicker(d.id)} style={{
            padding: "6px 12px", borderRadius: 14, minHeight: 34,
            background: `${d.tone}1F`, border: `1.5px solid ${d.tone}55`,
            color: T.espresso, fontSize: 11.5, fontWeight: 700, cursor: "pointer",
            display: "inline-flex", alignItems: "center", gap: 5,
          }}>
            <d.Icon size={12} color={d.tone} />
            {d.label}
            {DRINK_KCAL[d.id] > 0 && (
              <span style={{ fontSize: 9, color: T.muted, fontWeight: 600, marginLeft: 2 }}>
                ~{DRINK_KCAL[d.id]}kcal
              </span>
            )}
          </button>
        ))}
        <button onClick={() => setShowCustom(v => !v)} style={{
          padding: "6px 12px", borderRadius: 14, minHeight: 34,
          background: `${T.blush}1F`, border: `1px dashed ${T.blush}77`,
          color: T.blush, fontSize: 11.5, fontWeight: 700, cursor: "pointer",
        }}>+ Custom</button>
      </div>

      {/* Size-picker for selected drink */}
      {drinkPicker && (() => {
        const info = NOURISH_DRINK_TYPES.find(d => d.id === drinkPicker.typeId);
        return (
          <div style={{
            background: "rgba(58,44,26,0.04)", border: `1px solid ${T.border}`,
            borderRadius: 10, padding: "8px 10px", marginBottom: 10,
          }}>
            <div style={{
              fontSize: 11, fontWeight: 700, color: T.espresso, marginBottom: 6,
            }}>{info?.label} — pick a size</div>
            <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
              {[
                { id: "small",  label: "Small",  mult: 0.6 },
                { id: "medium", label: "Medium", mult: 1.0 },
                { id: "large",  label: "Large",  mult: 1.6 },
              ].map(s => {
                const ml = Math.round((info?.ml || 250) * s.mult);
                const cal = Math.round((DRINK_KCAL[drinkPicker.typeId] || 0) * s.mult);
                return (
                  <button key={s.id} onClick={() => setDrinkPicker(p => ({ ...p, size: s.id }))} style={{
                    flex: 1, padding: "6px 4px", borderRadius: 10,
                    border: `1.5px solid ${drinkPicker.size === s.id ? T.espresso : T.border}`,
                    background: drinkPicker.size === s.id ? T.espresso : T.paperHi,
                    color: drinkPicker.size === s.id ? T.cream : T.espresso,
                    fontSize: 11, fontWeight: 600, cursor: "pointer",
                  }}>
                    <div>{s.label}</div>
                    <div style={{ fontSize: 9, opacity: 0.8 }}>{ml}ml{cal > 0 ? ` · ${cal}kcal` : ""}</div>
                  </button>
                );
              })}
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button onClick={() => setDrinkPicker(null)} style={{
                flex: 1, padding: "8px", borderRadius: 9999,
                background: "transparent", border: `1px solid ${T.border}`,
                color: T.muted, fontSize: 12, fontWeight: 600, cursor: "pointer",
              }}>Cancel</button>
              <button disabled={drinkBusy || logging || !userId} onClick={confirmDrink} style={{
                flex: 1, padding: "8px", borderRadius: 9999, border: "none",
                background: T.espresso, color: T.cream,
                fontSize: 12, fontWeight: 700, cursor: "pointer",
              }}>Log drink</button>
            </div>
          </div>
        );
      })()}

      {/* Custom drink form */}
      {showCustom && (
        <div style={{
          background: "rgba(58,44,26,0.04)", border: `1px dashed ${T.gold}55`,
          borderRadius: 10, padding: "8px 10px", marginBottom: 10,
        }}>
          <p>We save the amount and calories under Other. The custom name is temporary.</p>
          <input value={customName} disabled={drinkBusy} onChange={e => setCustomName(e.target.value)}
            placeholder="Drink name (e.g. matcha latte)"
            style={{
              width: "100%", boxSizing: "border-box", padding: "6px 10px", borderRadius: 8,
              border: `1px solid ${T.border}`, background: T.paperHi,
              fontSize: 12, color: T.espresso, outline: "none", marginBottom: 6,
            }}
          />
          <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
            <input type="number" min="1" disabled={drinkBusy} value={customMl} onChange={e => setCustomMl(e.target.value)}
              placeholder="ml"
              style={{
                flex: 1, padding: "6px 8px", borderRadius: 8,
                border: `1px solid ${T.border}`, background: T.paperHi,
                fontSize: 12, color: T.espresso, outline: "none", boxSizing: "border-box",
              }}
            />
            <input type="number" min="0" disabled={drinkBusy} value={customKcal} onChange={e => setCustomKcal(e.target.value)}
              placeholder="kcal"
              style={{
                flex: 1, padding: "6px 8px", borderRadius: 8,
                border: `1px solid ${T.border}`, background: T.paperHi,
                fontSize: 12, color: T.espresso, outline: "none", boxSizing: "border-box",
              }}
            />
            <button onClick={() => saveDrink("other", Number(customMl), Number(customKcal))}
              disabled={!customName.trim() || drinkBusy || logging || !userId} style={{
              padding: "6px 12px", borderRadius: 8, border: "none",
              background: customName.trim() ? T.espresso : "rgba(58,44,26,0.18)",
              color: T.cream, fontSize: 12, fontWeight: 700,
              cursor: customName.trim() ? "pointer" : "not-allowed",
            }}>Log</button>
          </div>
        </div>
      )}

      {/* Today's drinks chips */}
      {drinkLogs.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 10 }}>
          {drinkLogs.map(d => {
            const info = NOURISH_DRINK_TYPES.find(x => x.id === d.drink_type);
            const label = info?.label || d.drink_type;
            return (
              <span key={d.id} style={{
                padding: "3px 9px", borderRadius: 14, background: T.cardBg,
                border: `1px solid ${T.border}`, color: T.espresso,
                fontSize: 11, fontWeight: 600,
                display: "inline-flex", alignItems: "center", gap: 5, textTransform: "capitalize",
              }}>
                {label}
                {d.calories > 0 && <span style={{ color: T.muted }}>· {d.calories}kcal</span>}
                <button disabled={drinkBusy || logging} onClick={() => removeEntry("DrinkLog", d.id)} style={{
                  background: "none", border: "none", color: T.muted, cursor: "pointer", padding: 0,
                  display: "inline-flex", alignItems: "center",
                }}><XIcon size={10} /></button>
              </span>
            );
          })}
        </div>
      )}

      {/* ── Hydration tracker ────────────────────────────────────────────── */}
      <SectionLabel>Hydration</SectionLabel>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 4 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: T.espresso }}>
          {userId && !logError ? totalHydrationMl : "—"} ml
          <span style={{ color: T.muted, fontSize: 10, marginLeft: 4 }}>of {hydrationTarget}ml</span>
        </span>
        <span style={{
          fontSize: 11, fontWeight: 700,
          color: glassesLit >= glassDots ? T.sageDeep : T.muted,
        }}>{userId && !logError ? Math.min(100, Math.round((totalHydrationMl / hydrationTarget) * 100)) + "%" : "—"}</span>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8 }}>
        {Array.from({ length: glassDots }).map((_, i) => (
          <div key={i} style={{
            width: 14, height: 14, borderRadius: 4,
            background: i < glassesLit ? `${T.sage}55` : "transparent",
            border: `1.5px solid ${i < glassesLit ? T.sage : T.border}`,
          }} />
        ))}
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        {[250, 500, 750].map(ml => (
          <button key={ml} disabled={drinkBusy || logging || !userId} onClick={() => saveDrink("water", ml, 0)} style={{
            flex: 1, padding: "8px", borderRadius: 10,
            border: `1px solid ${T.sage}66`, background: `${T.sage}22`,
            color: T.sageDeep, fontSize: 12, fontWeight: 700, cursor: "pointer",
          }}>+{ml}ml</button>
        ))}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CARD 3 — Health (medications + supplements)
// ─────────────────────────────────────────────────────────────────────────────
function HealthCard({ showToast, ownerId, visible }) {
  const [medications, setMedications] = useState(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [correction, setCorrection] = useState(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const generation = useRef(0);
  const date = todayISO();
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDose, setNewDose] = useState("");

  useLayoutEffect(() => {
    const request = ++generation.current;
    setMedications(null);
    setCorrection(null);
    setBusy(false);
    setError("");
    if (!visible || !ownerId) return;
    readMedications(ownerId, date).then(rows => {
      if (generation.current === request) setMedications(rows);
    }).catch(() => {
      if (generation.current === request) setError("We couldn’t check today’s medications.");
    });
    return () => { generation.current++; };
  }, [ownerId, visible, date, retry]);

  const save = async (med, taken, adding = false) => {
    if (!medications || !med.name || saving.current || med.ambiguous) return;
    const request = generation.current;
    const current = () => generation.current === request && todayISO() === date;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const row = await setMedicationTaken(ownerId, date, med, taken, current);
      if (!current()) return;
      const key = medicationKey(med);
      const wasTaken = medications.find(item => item.key === key)?.taken;
      const updated = { ...med, key, row, taken };
      setMedications(rows => rows.some(item => item.key === key)
        ? rows.map(item => item.key === key ? updated : item)
        : [...rows, updated]);
      const label = [med.name, med.dose].filter(Boolean).join(" ");
      showToast(wasTaken && taken ? `${label} already logged`
        : taken ? `${label} ${adding ? "added" : "logged"}` : `${label} marked not taken`);
      if (adding) {
        setNewName("");
        setNewDose("");
        setShowAdd(false);
      }
    } catch {
      if (current()) {
        setError("We couldn’t confirm the medication entry.");
        setMedications(null);
      }
    } finally {
      saving.current = false;
      if (generation.current === request) {
        setBusy(false);
        setCorrection(null);
        if (!current()) setRetry(value => value + 1);
      }
    }
  };

  return (
    <div>
      <SectionLabel>Active medications &amp; supplements</SectionLabel>
      {error ? <p role="alert">{error} <button type="button" style={{ minHeight: 44 }} onClick={() => setRetry(value => value + 1)}>Try again</button></p>
        : !medications && visible && <p role="status">Checking today’s medications…</p>}
      <div style={{ marginBottom: 10 }}>
        {medications?.map(med => (
          <div key={med.key}>
            <button type="button" aria-pressed={med.ambiguous ? undefined : med.taken}
            disabled={busy || med.ambiguous || !!correction}
            onClick={() => med.taken ? setCorrection(med) : save(med, true)}
            style={{ display: "flex", width: "100%", minHeight: 44, alignItems: "center", gap: 10, padding: "6px 0",
              background: "none", textAlign: "left", border: 0, borderBottom: `1px solid ${T.border}`, cursor: "pointer" }}>
            <div style={{
              width: 18, height: 18, borderRadius: 5,
              border: `2px solid ${med.taken ? T.gold : T.border}`,
              background: med.taken ? T.gold : "transparent",
              display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
            }}>
              {med.taken && <Check size={10} strokeWidth={3} style={{ color: T.espresso }} />}
            </div>
            <span style={{ flex: 1, fontSize: 14, overflowWrap: "anywhere", color: T.espresso, fontWeight: 500 }}>
              {[med.name, med.dose].filter(Boolean).join(" · ")}
            </span>
            <span style={{ fontSize: 12, color: T.espresso, fontWeight: 700 }}>
              {med.ambiguous ? "Check Track" : med.taken ? "Taken" : "Tap"}
            </span>
            </button>
            {correction?.key === med.key && <div role="group" aria-label="Correct medication entry">
              <p>Mark this entry as not taken today?</p>
              <button type="button" style={{ minHeight: 44 }} disabled={busy} onClick={() => save(med, false)}>Mark not taken</button>
              <button type="button" style={{ minHeight: 44 }} disabled={busy} onClick={() => setCorrection(null)}>Cancel</button>
            </div>}
          </div>
        ))}
      </div>

      {!showAdd ? (
        <button onClick={() => setShowAdd(true)} disabled={busy || !!correction} style={{
          width: "100%", minHeight: 44, padding: "8px 12px", borderRadius: 10,
          border: `1px dashed ${T.gold}55`,
          background: `${T.gold}10`,
          color: T.espresso, fontSize: 12, fontWeight: 700, cursor: "pointer",
          display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,
        }}>
          <Plus size={12} /> Add medication
        </button>
      ) : (
        <div style={{
          background: "rgba(212,175,55,0.08)", border: `1px dashed ${T.gold}55`,
          borderRadius: 10, padding: "8px 10px",
        }}>
          <SectionLabel>Add medication</SectionLabel>
          <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
            <input
              value={newName} onChange={e => setNewName(e.target.value)} disabled={busy}
              aria-label="Medication name" placeholder="Med name"
              style={{
                flex: 2, minWidth: 0, padding: "6px 9px", borderRadius: 8,
                border: `1px solid ${T.border}`, background: T.paperHi,
                fontSize: 16, color: T.espresso, minHeight: 44,
              }}
            />
            <input
              value={newDose} onChange={e => setNewDose(e.target.value)} disabled={busy}
              aria-label="Dose" placeholder="Dose"
              style={{
                flex: 1, minWidth: 0, padding: "6px 9px", borderRadius: 8,
                border: `1px solid ${T.border}`, background: T.paperHi,
                fontSize: 16, color: T.espresso, minHeight: 44,
              }}
            />
            <button onClick={() => save({ name: newName.trim(), dose: newDose.trim() }, true, true)}
              disabled={busy || !!correction || !medications || !newName.trim()} style={{
              minHeight: 44, padding: "6px 11px", borderRadius: 8, border: "none",
              background: newName.trim() ? T.espresso : "rgba(58,44,26,0.18)",
              color: T.cream, fontSize: 11.5, fontWeight: 700,
              cursor: newName.trim() ? "pointer" : "not-allowed",
              whiteSpace: "nowrap",
            }}>Save</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CARD 4 — Mind & Life (journal + quick task)
// ─────────────────────────────────────────────────────────────────────────────
const JOURNAL_TYPES = ["Reflection", "Gratitude", "Affirmation", "Dream", "Mood"];
const TIME_OF_DAY = ["Morning", "Afternoon", "Evening", "No preference"];

function MindLifeCard({ showToast, ownerId, journalDraft, visible }) {
  const [text, setText] = useState("");
  const [entryType, setEntryType] = useState("Reflection");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskTime, setTaskTime] = useState("No preference");
  const [taskBusy, setTaskBusy] = useState(false);
  const [restoring, setRestoring] = useState(!!journalDraft.current);
  const [restoreError, setRestoreError] = useState(false);
  const [needsSave, setNeedsSave] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveTimer = useRef(null);
  const active = useRef(false);
  const note = useRef(journalDraft.current || { pending: { current: null }, write: Promise.resolve() });
  const revision = useRef(0);

  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      clearTimeout(saveTimer.current);
      revision.current++;
    };
  }, []);

  const restore = useCallback(async () => {
    setRestoreError(false);
    try {
      await checkOwner(ownerId);
      if (!active.current) return;
      if (journalDraft.current === note.current) {
        setText(note.current.text);
        setEntryType(note.current.type);
        setNeedsSave(true);
      }
      setRestoring(false);
    } catch {
      if (active.current) setRestoreError(true);
    }
  }, [ownerId, journalDraft]);

  useEffect(() => {
    if (visible && restoring) restore();
  }, [visible, restoring, restore]);

  const saveNote = (value, type, delay, explicit = false) => {
    clearTimeout(saveTimer.current);
    const version = ++revision.current;
    const current = note.current;
    current.text = value;
    current.type = type;
    journalDraft.current = value ? current : null;
    setNeedsSave(!!value);
    setSaving(false);
    if (!ownerId || value.trim().length < (explicit ? 1 : 3)) return;
    const stillEditing = () => active.current && version === revision.current;
    saveTimer.current = setTimeout(() => {
      current.write = current.write.then(async () => {
        if (!stillEditing()) return;
        setSaving(true);
        const fields = { text: value, tags: [type.toLowerCase()], prompt: `UnifiedLogger ${type}` };
        try {
          current.original = current.original
            ? await changeEntry(ownerId, current.original, fields, undefined, stillEditing)
            : await createEntry(ownerId, fields, current.pending, stillEditing);
          if (journalDraft.current === current && current.text === value && current.type === type) {
            journalDraft.current = null;
          }
          if (stillEditing()) {
            setNeedsSave(false);
            showToast("Journal saved");
          }
        } catch {
          if (stillEditing()) showToast("We couldn’t confirm this note.", false);
        } finally {
          if (stillEditing()) setSaving(false);
        }
      });
    }, delay);
  };

  const handleJournal = event => {
    const value = event.target.value;
    setText(value);
    saveNote(value, entryType, 800);
  };

  const tapEntryType = type => {
    if (restoring) return;
    setEntryType(type);
    saveNote(text, type, 0);
  };

  const addTask = async () => {
    if (!taskTitle.trim() || taskBusy) return;
    setTaskBusy(true);
    const saved = await writeTask(ownerId, taskTitle.trim(), taskTime);
    setTaskBusy(false);
    if (!saved) {
      showToast("We couldn’t confirm this task.", false);
      return;
    }
    showToast("Task added");
    setTaskTitle("");
  };

  return (
    <div>
      <SectionLabel>Journal</SectionLabel>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 8 }}>
        {JOURNAL_TYPES.map(t => (
          <Chip key={t} active={entryType === t} onClick={() => tapEntryType(t)}>{t}</Chip>
        ))}
      </div>
      <textarea
        value={text} onChange={handleJournal} disabled={restoring || !ownerId} placeholder="Write freely…"
        rows={3}
        style={{
          width: "100%", boxSizing: "border-box",
          height: 72, minHeight: 72, borderRadius: 10,
          border: `1.5px solid ${T.border}`,
          background: "rgba(244,237,219,0.5)", padding: "8px 10px",
          fontSize: 12, color: T.espresso, resize: "none", outline: "none",
          fontFamily: "inherit", marginBottom: 12,
        }}
      />

      {restoring && (restoreError ? (
        <p role="alert">We couldn’t open your draft. <button onClick={restore}>Try again</button></p>
      ) : <p role="status">Opening your draft…</p>)}
      {needsSave && <div role="status">
        {saving ? "Saving…" : "Draft kept in this tab."}
        {!saving && text.trim() && <button type="button" onClick={() => saveNote(text, entryType, 0, true)}
          style={{ minHeight: 44, marginLeft: 8, textDecoration: "underline" }}>Save note</button>}
      </div>}
      <SectionLabel>Quick task</SectionLabel>
      <div style={{ display: "flex", gap: 5, marginBottom: 8 }}>
        <input
          value={taskTitle} onChange={e => setTaskTitle(e.target.value)} disabled={taskBusy}
          onKeyDown={e => e.key === "Enter" && addTask()}
          placeholder="What needs doing?"
          style={{
            flex: 1, minWidth: 0, padding: "8px 12px", borderRadius: 10,
            border: `1px solid ${T.border}`, background: T.paperHi,
            fontSize: 12, color: T.espresso, outline: "none",
          }}
        />
        <button onClick={addTask} disabled={taskBusy || !taskTitle.trim()} style={{
          padding: "6px 14px", borderRadius: 10, border: "none",
          background: taskTitle.trim() ? T.gold : "rgba(58,44,26,0.18)",
          color: T.espresso, fontSize: 12, fontWeight: 700,
          cursor: taskTitle.trim() ? "pointer" : "not-allowed",
        }}>Add</button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
        {TIME_OF_DAY.map(t => (
          <Chip key={t} active={taskTime === t} onClick={() => setTaskTime(t)}>{t}</Chip>
        ))}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// LIFE STAGE — Pregnancy / Menopause daily-log card (gated by profile.life_stage)
// ─────────────────────────────────────────────────────────────────────────────
function StageCard({ ownerId, name, visible }) {
  const [visited, setVisited] = useState(visible);
  useEffect(() => {
    if (visible) setVisited(true);
  }, [visible]);
  return visited ? <DailyCareForm owner={ownerId} name={name} autosave onClose={closeLogger} /> : null;
}

function PregnancyCard(props) {
  return <StageCard {...props} name="Pregnancy" />;
}

function MenopauseCard(props) {
  return <StageCard {...props} name="Menopause" />;
}

// ─────────────────────────────────────────────────────────────────────────────
// CARD 6 — Rituals (today's HabitLogs, grouped by time_of_day)
// ─────────────────────────────────────────────────────────────────────────────
const RITUAL_TIMES = [
  { id: "morning", label: "Morning" },
  { id: "evening", label: "Evening" },
  { id: "anytime", label: "Anytime" },
];

function RitualsCard({ showToast, ownerId, visible }) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const active = useRef(false);
  const pending = useRef(new Map());
  const writing = useRef(false);
  const today = format(new Date(), "yyyy-MM-dd");
  const [newName, setNewName] = useState("");
  const [newTime, setNewTime] = useState("morning");

  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, [ownerId]);
  useEffect(() => {
    let cancelled = false;
    setHistory(null);
    setError("");
    if (!ownerId || !visible) return;
    readHabitHistory(ownerId).then(rows => {
      if (!cancelled) setHistory(rows);
    }).catch(() => {
      if (!cancelled) setError("We couldn’t load your rituals.");
    });
    return () => { cancelled = true; };
  }, [ownerId, attempt, visible]);

  const nameOf = habitNameOf;
  const isDone = habitCompletedOf;
  const rituals = (history || []).filter(row => habitDate(row) === today && typeof nameOf(row) === "string" && nameOf(row).trim());
  const streaks = useMemo(() => computeStreaks(history, today), [history, today]);

  const timeOf = row => String(row.time_of_day || "").toLowerCase();
  const morning = rituals.filter(r => timeOf(r) === "morning");
  const afternoon = rituals.filter(r => timeOf(r) === "afternoon");
  const evening = rituals.filter(r => timeOf(r) === "evening");
  const anytime = rituals.filter(r => {
    const t = timeOf(r);
    return !t || (t !== "morning" && t !== "evening" && t !== "afternoon");
  });

  const save = async (task, message, existing) => {
    if (writing.current || !history || !ownerId) return;
    writing.current = true;
    setSaving(true);
    setError("");
    try {
      const saved = await task();
      if (!active.current) return;
      setHistory(rows => existing ? rows.map(row => row.id === saved.id ? saved : row) : [...rows, saved]);
      if (!existing) setNewName("");
      showToast(message);
    } catch (error) {
      if (!active.current) return;
      if (error?.message === "Account changed") setHistory(null);
      setError("We couldn’t confirm this ritual. Check your entry and try again.");
    } finally {
      writing.current = false;
      if (active.current) setSaving(false);
    }
  };

  const toggle = r => {
    const next = !isDone(r);
    const patch = { completed: next, is_completed: next };
    save(() => changeTrackEntry("HabitLogs", r, patch, pending.current, () => active.current),
      nameOf(r) + (next ? " done" : " reopened"), true);
  };

  const addRitual = async () => {
    const name = newName.trim();
    if (!name || !ownerId) return;
    if (rituals.some(row => nameOf(row).trim().toLowerCase() === name.toLowerCase())) {
      setError("This ritual is already on today’s list.");
      return;
    }
    const time_of_day = newTime === "anytime" ? undefined : newTime;
    const payload = {
      user_id: ownerId,
      habit_type: name, habit_name: name,
      habit_category: "other",
      date: today,
      completed: false, is_completed: false,
    };
    if (time_of_day) payload.time_of_day = time_of_day;
    save(() => createTrackEntry("HabitLogs", payload, pending.current, () => active.current), name + " added", false);
  };

  const renderRow = (r) => {
    const done = isDone(r);
    return (
      <button type="button" key={r.id} onClick={() => toggle(r)} disabled={saving} aria-pressed={done} style={{
        width: "100%", textAlign: "left", minHeight: 44, display: "flex", alignItems: "center", gap: 10, padding: "6px 0",
        borderBottom: `1px solid ${T.border}`, cursor: "pointer",
      }}>
        <div style={{
          width: 18, height: 18, borderRadius: 5,
          border: `2px solid ${done ? T.sage : T.border}`,
          background: done ? T.sage : "transparent",
          display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
        }}>
          {done && <Check size={10} strokeWidth={3} style={{ color: "#FFFFFF" }} />}
        </div>
        <span style={{
          flex: 1, overflowWrap: "anywhere", minWidth: 0, fontSize: 14, color: T.espresso, fontWeight: 500,
          textDecoration: done ? "line-through" : "none",
          opacity: done ? 0.6 : 1,
        }}>{nameOf(r)}</span>
        {/* V3 sprint Task 1b — 🔥 streak badge when streak ≥ 2. */}
        {(streaks[nameOf(r)] || 0) >= 2 && (
          <span style={{
            display: "inline-flex", alignItems: "center", gap: 3,
            fontSize: 11, fontWeight: 700, color: "#8A6D1F",
            background: "#FBF6E6", padding: "2px 6px", borderRadius: 9999,
            border: "1px solid #E6D49A",
          }} aria-label={`${streaks[nameOf(r)]} day streak`}>
            <Flame className="w-3 h-3" aria-hidden style={{ color: "#D4AF37" }} />{streaks[nameOf(r)]}
          </span>
        )}
        {r.time_of_day && (
          <span style={{
            fontSize: 9, fontWeight: 700, color: T.muted,
            background: "rgba(58,44,26,0.06)", padding: "2px 6px", borderRadius: 8,
            textTransform: "uppercase", letterSpacing: "0.08em",
          }}>{r.time_of_day}</span>
        )}
      </button>
    );
  };

  const empty = rituals.length === 0;

  return (
    <div>
      <SectionLabel>Today's rituals</SectionLabel>

      {error && <p role="alert" style={{ color: T.crimson }}>{error}</p>}
      {!history && error && <button onClick={() => setAttempt(n => n + 1)} style={{ minHeight: 44 }}>Try again</button>}
      {visible && !history && !error && <p role="status">Opening your rituals…</p>}
      {history && empty && (
        <div style={{
          padding: "10px 12px", borderRadius: 10,
          background: "rgba(58,44,26,0.04)", border: `1px dashed ${T.border}`,
          fontSize: 11.5, color: T.muted, fontStyle: "italic", marginBottom: 10,
        }}>
          Add rituals from the Add tab or Planner.
        </div>
      )}

      {morning.length > 0 && (
        <div style={{ marginBottom: 10 }}>
          <div style={{
            fontSize: 9, fontWeight: 700, color: T.muted,
            textTransform: "uppercase", letterSpacing: "0.10em", marginBottom: 4,
          }}>Morning</div>
          {morning.map(renderRow)}
        </div>
      )}
      {afternoon.length > 0 && (
        <div style={{ marginBottom: 10 }}>
          <SectionLabel>Afternoon</SectionLabel>
          {afternoon.map(renderRow)}
        </div>
      )}
      {anytime.length > 0 && (
        <div style={{ marginBottom: 10 }}>
          <div style={{
            fontSize: 9, fontWeight: 700, color: T.muted,
            textTransform: "uppercase", letterSpacing: "0.10em", marginBottom: 4,
          }}>Anytime</div>
          {anytime.map(renderRow)}
        </div>
      )}
      {evening.length > 0 && (
        <div style={{ marginBottom: 10 }}>
          <div style={{
            fontSize: 9, fontWeight: 700, color: T.muted,
            textTransform: "uppercase", letterSpacing: "0.10em", marginBottom: 4,
          }}>Evening</div>
          {evening.map(renderRow)}
        </div>
      )}

      <div style={{
        marginTop: 12, padding: "10px 12px", borderRadius: 10,
        border: `1px dashed ${T.sage}66`, background: `${T.sage}10`,
      }}>
        <SectionLabel>Add ritual</SectionLabel>
        <input
          value={newName} disabled={saving || !history} aria-label="Ritual name" onChange={e => setNewName(e.target.value)}
          onKeyDown={e => e.key === "Enter" && addRitual()}
          placeholder="e.g. Morning walk"
          style={{
            width: "100%", boxSizing: "border-box",
            padding: "8px 10px", borderRadius: 8,
            border: `1px solid ${T.border}`, background: T.paperHi,
            fontSize: 16, color: T.espresso, outline: "none", marginBottom: 8,
          }}
        />
        <div style={{ display: "flex", gap: 5, marginBottom: 8 }}>
          {RITUAL_TIMES.map(t => (
            <Chip key={t.id} active={newTime === t.id} onClick={() => setNewTime(t.id)} color={T.sage}>
              {t.label}
            </Chip>
          ))}
        </div>
        <button
          onClick={addRitual} disabled={!newName.trim() || !ownerId || saving || !history}
          style={{
            width: "100%", padding: "8px 14px", borderRadius: 9999, border: "none",
            background: newName.trim() ? T.espresso : "rgba(58,44,26,0.18)",
            color: T.cream, fontSize: 12, fontWeight: 700,
            cursor: newName.trim() ? "pointer" : "not-allowed",
          }}
        >{saving ? "Saving…" : "Add ritual"}</button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// LOG TAB — 3D card deck (flat translateX/scale, no rotateY — labels clip)
// ─────────────────────────────────────────────────────────────────────────────
const BASE_CARDS = [
  { id: "checkin",  label: "Check-in",     Icon: Heart,    Component: CheckinCard },
  { id: "body",     label: "Body",         Icon: Activity, Component: BodyCard,
    pillBg: T.blush, pillActiveBg: T.blush, pillActiveColor: T.espresso },
  { id: "nourish",  label: "Nourish",      Icon: Utensils, Component: NourishCard },
  { id: "health",   label: "Health",       Icon: Pill,     Component: HealthCard },
  { id: "mindlife", label: "Mind & Life",  Icon: Pen,      Component: MindLifeCard },
  { id: "rituals",  label: "Rituals",      Icon: Sparkles, Component: RitualsCard,
    pillBg: T.sage, pillActiveBg: T.sage, pillActiveColor: "#FFFFFF" },
];
const PREG_STAGES = new Set(["pregnant-t1", "pregnant-t2", "pregnant-t3"]);
const MENO_STAGES = new Set(["perimenopause", "menopause", "post-menopause"]);
function buildCards(lifeStage) {
  if (PREG_STAGES.has(lifeStage)) {
    return [...BASE_CARDS, { id: "pregnancy", label: "Pregnancy", Icon: Heart, Component: PregnancyCard,
      pillBg: T.sage, pillActiveBg: T.sage, pillActiveColor: "#FFFFFF" }];
  }
  if (MENO_STAGES.has(lifeStage)) {
    return [...BASE_CARDS, { id: "menopause", label: "Menopause", Icon: Heart, Component: MenopauseCard,
      pillBg: T.plum, pillActiveBg: T.plum, pillActiveColor: "#FFFFFF" }];
  }
  return BASE_CARDS;
}

function PillNav({ cards, current, onSelect }) {
  return (
    <div style={{
      display: "flex", gap: 6, overflowX: "auto",
      padding: "8px 16px 6px", scrollbarWidth: "none",
    }}>
      {cards.map((c, i) => {
        const active = i === current;
        const bg = active
          ? (c.pillActiveBg || T.gold)
          : (c.pillBg ? `${c.pillBg}40` : "rgba(58,44,26,0.10)");
        const color = active ? (c.pillActiveColor || T.espresso) : T.muted;
        return (
          <button key={c.id} onClick={() => onSelect(i)} style={{
            flexShrink: 0, padding: "6px 14px", borderRadius: 20, border: "none",
            cursor: "pointer", fontSize: 11.5, fontWeight: 700,
            transition: "all 0.2s ease",
            background: bg, color,
          }}>{c.label}</button>
        );
      })}
    </div>
  );
}

function LogTab({ cards, showToast, ownerId, journalDraft }) {
  const [current, setCurrent] = useState(0);
  const dragStart = useRef(null);
  const totalCards = cards.length;

  const handleDragStart = (clientX) => { dragStart.current = clientX; };
  const handleDragEnd = (clientX) => {
    if (dragStart.current === null) return;
    const delta = dragStart.current - clientX;
    dragStart.current = null;
    if (Math.abs(delta) < 40) return;
    if (delta > 0 && current < totalCards - 1) setCurrent(c => c + 1);
    if (delta < 0 && current > 0)                setCurrent(c => c - 1);
  };

  // Flat translateX + scale only — no rotateY (label clipping).
  const cardTransform = (i) => {
    const diff = i - current;
    if (diff === 0)  return { x: "0%",    scale: 1,    opacity: 1,    zIndex: 10 };
    if (diff === 1)  return { x: "75%",   scale: 0.92, opacity: 0.65, zIndex: 9 };
    if (diff >= 2)   return { x: "150%",  scale: 0.86, opacity: 0,    zIndex: 8 };
    if (diff === -1) return { x: "-105%", scale: 0.92, opacity: 0,    zIndex: 7 };
    return            { x: "-200%", scale: 0.86, opacity: 0,    zIndex: 6 };
  };

  return (
    <>
      <PillNav cards={cards} current={current} onSelect={setCurrent} />
      <div
        style={{
          position: "relative", flex: 1, minHeight: 0,
          margin: "8px 12px 12px",
          overflow: "hidden",
        }}
        onMouseDown={e => handleDragStart(e.clientX)}
        onMouseUp={e   => handleDragEnd(e.clientX)}
        onTouchStart={e => handleDragStart(e.touches[0].clientX)}
        onTouchEnd={e   => handleDragEnd(e.changedTouches[0].clientX)}
      >
        {cards.map((c, i) => {
          const { x, scale, opacity, zIndex } = cardTransform(i);
          const isActive = i === current;
          const CardCmp = c.Component;
          return (
            <div key={c.id} style={{
              position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
              transform: `translateX(${x}) scale(${scale})`,
              transformOrigin: "50% 50%",
              opacity, zIndex,
              transition: "transform 0.35s cubic-bezier(0.23, 1, 0.32, 1), opacity 0.35s ease",
              background: T.cardBg, borderRadius: 18,
              boxShadow: isActive
                ? "0 20px 60px rgba(58,44,26,0.18), 0 4px 16px rgba(58,44,26,0.12)"
                : "0 6px 18px rgba(58,44,26,0.08)",
              border: `1px solid ${T.border}`,
              pointerEvents: isActive ? "auto" : "none",
              display: "flex", flexDirection: "column",
              overflow: "hidden",
            }}>
              <div style={{ padding: "20px 20px 12px", flexShrink: 0,
                display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{
                  width: 26, height: 26, borderRadius: 8,
                  background: `${T.gold}22`, color: T.goldDeep,
                  display: "inline-flex", alignItems: "center", justifyContent: "center",
                  flexShrink: 0,
                }}><c.Icon size={14} /></span>
                <span style={{ fontSize: 15, fontWeight: 800, color: T.espresso }}>{c.label}</span>
                <div style={{ flex: 1 }} />
                {i < totalCards - 1 && (
                  <button onClick={() => setCurrent(i + 1)} style={{
                    fontSize: 11, color: T.muted, background: "none", border: "none",
                    cursor: "pointer", fontWeight: 600, padding: 0,
                  }}>Next →</button>
                )}
              </div>
              <div className="fw-sheet-safe" style={{
                padding: "0 20px 20px", flex: 1, minHeight: 0, overflowY: "auto",
                overscrollBehavior: "contain", WebkitOverflowScrolling: "touch",
              }}>
                <CardCmp showToast={showToast} ownerId={ownerId} visible={isActive} journalDraft={journalDraft} />
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ADD TAB — reuses TypeGrid + DetailForm from UniversalLogger
// ─────────────────────────────────────────────────────────────────────────────
function AddTab({ initialTypeId, ctx, onClose, onSaved, onSavingChange, ownerId }) {
  const [pickedId, setPickedId] = useState(initialTypeId || null);
  const picked = pickedId ? TYPES.find(t => t.id === pickedId) : null;
  return (
    <div className="fw-sheet-safe" style={{ flex: 1, overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", padding: "10px 16px 16px" }}>
      {picked ? (
        <>
          {!isCalendarRequest(ctx) && <div style={{
            display: "flex", alignItems: "center", gap: 8, marginBottom: 10,
            fontSize: 10, letterSpacing: "0.18em", textTransform: "uppercase",
            color: T.muted, fontWeight: 700,
          }}>
            <button onClick={() => setPickedId(null)} style={{
              padding: 0, background: "none", border: "none", cursor: "pointer",
              color: T.muted, fontSize: 12, fontWeight: 700,
            }}>← Back</button>
            <span>· {picked.label}</span>
          </div>}
          <DetailForm ownerId={ownerId} type={picked} ctx={ctx} onCancel={onClose} onSaved={onSaved} onSavingChange={onSavingChange} />
        </>
      ) : (
        <TypeGrid ownerId={ownerId} onSavingChange={onSavingChange} onPick={id => setPickedId(id)} />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN — FAB + bottom sheet with tab bar
// ─────────────────────────────────────────────────────────────────────────────
export default function UnifiedTabLogger() {
  const { user } = useAuth();
  return <LoggerSession key={user?.id || "signed-out"} ownerId={user?.id} />;
}

function LoggerSession({ ownerId }) {
  // The owner-keyed session outlives the sheet. No private text goes to browser storage.
  const journalDraft = useRef(null);
  const request = useSyncExternalStore(subscribeLoggerState, getLoggerState);
  const { open, type, ctx } = request;
  const fromCalendar = isCalendarRequest(ctx);
  const [tab, setTab] = useState(null);
  const [saving, setSaving] = useState(false);
  const sheet = useRef(null);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [toast, setToast] = useState({ message: "", visible: false });
  const [lifeStage, setLifeStage] = useState(null);
  const toastTimer = useRef(null);

  // Load UserProfile.life_stage once so we can show the Pregnancy / Menopause
  // card when appropriate. Failure is silent — falls back to base 5 cards.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const user_id = await getUserId();
        if (!user_id || user_id !== ownerId || cancelled) return;
        const rows = await base44.entities.UserProfile
          .filter({ user_id }, null, 1).catch(() => []);
        await checkOwner(ownerId);
        if (cancelled) return;
        if (!Array.isArray(rows) || !loggerReceipt(rows)) return;
        setLifeStage(rows.find(row => loggerReceipt(row) && row.user_id === ownerId)?.life_stage || null);
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, [ownerId]);

  const cards = buildCards(lifeStage);

  useEffect(() => () => clearTimeout(toastTimer.current), []);
  const showToast = useCallback((msg, success = true) => {
    if (!mounted.current || getLoggerState() !== request) return;
    clearTimeout(toastTimer.current);
    setToast({ message: msg, visible: true, success });
    toastTimer.current = setTimeout(() => setToast(t => ({ ...t, visible: false })), 1500);
  }, [request]);

  // Path detection.
  const path = typeof window !== "undefined" ? window.location.pathname : "";
  const onIdeas   = path.startsWith("/Ideas");
  const onPlanner = path.startsWith("/Planner");

  const activeTab = tab || (type || onPlanner ? "add" : "log");
  useLayoutEffect(() => {
    setTab(null);
    setSaving(false);
    if (!fromCalendar || !sheet.current) return;
    // The calendar's portal can release focus after the logger has mounted.
    // Repair only a fall back to the document, until the user takes control.
    const panel = sheet.current;
    const target = panel.querySelector(type === "symptom" ? "fieldset button" : "input,textarea") || panel;
    let timer;
    let interacted = false;
    const stopRepair = () => {
      interacted = true;
      clearTimeout(timer);
    };
    const repair = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!interacted && getLoggerState() === request && target.isConnected &&
            document.activeElement === document.body) {
          target.focus({ preventScroll: true });
        }
      }, 0);
    };
    target.addEventListener("blur", repair);
    window.addEventListener("pointerdown", stopRepair, true);
    window.addEventListener("keydown", stopRepair, true);
    target.focus({ preventScroll: true });
    repair();
    return () => {
      stopRepair();
      target.removeEventListener("blur", repair);
      window.removeEventListener("pointerdown", stopRepair, true);
      window.removeEventListener("keydown", stopRepair, true);
    };
  }, [request, fromCalendar, type]);

  useEffect(() => {
    if (!open || !fromCalendar) return;
    const handleKey = event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (!saving) closeLogger();
      } else if (event.key === "Tab" && sheet.current) {
        const controls = sheet.current.querySelectorAll("button:not(:disabled),input:not(:disabled),textarea:not(:disabled)");
        const first = controls[0], last = controls[controls.length - 1];
        const atEdge = event.shiftKey ? document.activeElement === first : document.activeElement === last;
        if (atEdge || !sheet.current.contains(document.activeElement)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
    };
    window.addEventListener("keydown", handleKey, true);
    return () => window.removeEventListener("keydown", handleKey, true);
  }, [open, fromCalendar, saving]);

  // Scroll lock while sheet is open (shared, ref-counted hook — replaces the
  // old ad-hoc html+body style lock).
  useScrollLock(open);

  // Suppress on /Ideas (legacy — no global FAB on the demo gallery).
  // Planner used to be in this guard for the short-lived ContextualFAB
  // experiment; removed 2026-05-23 so the global FAB shows everywhere
  // including /Planner.
  if (onIdeas) return null;

  const currentRequest = () => mounted.current && getLoggerState() === request;
  const closeSheet = () => { if (currentRequest() && !saving) closeLogger(); };
  const handleSaved = savedEvent => {
    if (!currentRequest()) return;
    if (savedEvent) showToast("Event added to your plan");
    else if (fromCalendar) showToast(type === "meal" ? "Meal logged" : type === "symptom" ? "Symptoms logged" : "Saved");
    closeLogger(savedEvent, savedEvent ? "event" : fromCalendar ? type : null);
  };

  return (
    <>
      {/* GO-LIVE 2026-07: the app-wide "+" FAB is RETIRED — the persistent calendar
          icon (top-bar right, mounted in Layout) is now the single logging entry.
          UnifiedTabLogger stays mounted as the programmatic writer (all openLogger()
          call-sites keep working); only its FAB is suppressed. REVERT: set to true. */}
      {SHOW_LEGACY_FAB && !open && (
        <button onClick={() => openLogger()} aria-label="Open logger" style={{
          position: "fixed",
          bottom: "var(--fw-nav-h)",
          right: 18, zIndex: 998,
          width: 56, height: 56, borderRadius: "50%",
          background: "var(--plum)",
          border: "none", cursor: "pointer",
          boxShadow: "0 10px 24px rgba(11,8,5,0.30), 0 0 0 4px rgba(244,237,219,0.85)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          <Plus size={26} style={{ color: "var(--surface)" }} strokeWidth={2.6} />
        </button>
      )}

      {/* Sheet */}
      {!open && toast.visible && <div role="status" style={{
        position: "fixed", zIndex: 10002, bottom: "var(--fw-nav-h, 80px)", left: "50%",
        transform: "translateX(-50%)", padding: "12px 18px", borderRadius: 14,
        background: T.plum, color: "white", whiteSpace: "nowrap", pointerEvents: "none",
      }}>{toast.message}</div>}
      {open && (
        <>
          <div
            onClick={closeSheet}
            onTouchMove={(e) => e.preventDefault()}
            style={{
              position: "fixed", inset: 0, background: "rgba(26,20,16,0.45)",
              zIndex: fromCalendar ? 10000 : 998, touchAction: "none",
            }}
          />
          <div style={{
            position: "fixed", left: 0, right: 0, bottom: 0, zIndex: fromCalendar ? 10001 : 999,
            display: "flex", justifyContent: "center",
            padding: "0 8px max(8px, env(safe-area-inset-bottom))",
            animation: "fwUnifiedSheetUp .25s ease",
          }}>
            <style>{`@keyframes fwUnifiedSheetUp { from { transform: translateY(20%); opacity: 0.7; } to { transform: translateY(0); opacity: 1; } }`}</style>
            <div style={{ width: "100%", maxWidth: 480 }}>
              <div ref={sheet} className={fromCalendar ? "fw-calendar-logger" : undefined} role={fromCalendar ? "dialog" : undefined} aria-modal={fromCalendar || undefined}
                aria-label={fromCalendar ? TYPES.find(t => t.id === type)?.label : undefined} tabIndex={fromCalendar ? -1 : undefined} style={{
                background: fromCalendar ? "#F5F4F1" : T.cream, borderRadius: 20,
                boxShadow: "0 8px 30px rgba(58,44,26,0.12)",
                border: `1px solid ${T.border}`,
                display: "flex", flexDirection: "column",
                overflow: "hidden",
                maxHeight: fromCalendar ? "88dvh" : "88vh", height: fromCalendar ? "88dvh" : "88vh",
                position: "relative",
              }}>
                {fromCalendar && <style>{`
                  .fw-calendar-logger :is(input,textarea,button):focus-visible{outline:2px solid #51444e;outline-offset:2px}
                  .fw-calendar-logger :is(input,textarea){min-width:0;max-width:100%;font-size:16px!important}
                  .fw-calendar-logger button{min-height:44px}
                  .fw-calendar-logger [role=alert]{color:#8B2635;font-size:15px;line-height:1.5}
                `}</style>}
                {/* Header */}
                <div style={{
                  display: "flex", alignItems: "center", justifyContent: "space-between",
                  padding: "10px 16px 6px",
                  borderBottom: `1px solid ${T.border}`,
                }}>
                  <span style={{ fontSize: 15, fontWeight: 800, color: T.espresso }}>Logger</span>
                  <button onClick={closeSheet} disabled={saving} aria-label="Close sheet" style={{
                    width: fromCalendar ? 44 : 26, height: fromCalendar ? 44 : 26, borderRadius: "50%",
                    background: "rgba(58,44,26,0.06)", border: "none", cursor: "pointer",
                    color: T.muted,
                    display: "inline-flex", alignItems: "center", justifyContent: "center",
                  }}><XIcon size={13} /></button>
                </div>

                {/* Tab bar */}
                {!fromCalendar && <div style={{
                  display: "flex", gap: 0,
                  borderBottom: `1px solid ${T.border}`,
                  background: T.cream,
                }}>
                  {[
                    { id: "log", label: "Log" },
                    { id: "add", label: "Add" },
                  ].map(t => {
                    const active = activeTab === t.id;
                    return (
                      <button
                        key={t.id}
                        onClick={() => setTab(t.id)}
                        style={{
                          flex: 1, padding: "12px 0", borderRadius: 0,
                          background: "transparent", border: "none", cursor: "pointer",
                          fontSize: 13, fontWeight: 700,
                          color: active ? T.espresso : T.muted,
                          borderBottom: active ? `2px solid ${T.gold}` : "2px solid transparent",
                          letterSpacing: "0.04em",
                          transition: "all 0.18s ease",
                        }}
                        aria-label={`${t.label} tab`}
                      >{t.label}</button>
                    );
                  })}
                </div>}

                {/* Content */}
                <PendingCheckins ownerId={ownerId} />
                {activeTab === "log" ? (
                  <LogTab key={request.sequence} cards={cards} showToast={showToast} ownerId={ownerId}
                    journalDraft={journalDraft} />
                ) : (
                  <AddTab key={request.sequence} ownerId={ownerId} initialTypeId={tab ? null : type} ctx={ctx}
                    onClose={closeSheet} onSaved={handleSaved} onSavingChange={value => { if (currentRequest()) setSaving(value); }} />
                )}

                <Toast message={toast.message} visible={toast.visible} success={toast.success} />
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}
