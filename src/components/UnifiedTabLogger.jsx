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

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Plus, Minus, X as XIcon, Check,
  Heart, Utensils, Pill, Pen, Activity, Sparkles,
  Droplets, Coffee, Wine, ChevronDown, ChevronUp, Flame,
} from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { withTimeout } from "@/utils/safeEntity";
import { requireAiConsent } from "@/utils/aiConsent";
import { useScrollLock } from "@/utils/useScrollLock";
import { computeStreaks } from "@/utils/habitStreaks";
import { addToPending, genQueueId, getPending, withPendingLock, flushPending, subscribePending, pendingCount } from "@/utils/pendingQueue";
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
import { TYPES, TypeGrid, DetailForm } from "./UniversalLogger";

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
const todayISO = () => new Date().toISOString().split("T")[0];
const nowISO   = () => new Date().toISOString();

async function getUserId() {
  try {
    const me = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
    return me?.id || null;
  } catch { return null; }
}

// ── Entity writers ──────────────────────────────────────────────────────────
const checkinWrites = new Map();
const unconfirmedDays = new Map();

async function checkOwner(ownerId) {
  if (!ownerId || await getUserId() !== ownerId) throw new Error("Account changed");
}

async function readCheckin(scope) {
  const rows = await withTimeout(base44.entities.DailyCheckins.filter(scope, "-updated_at", 2));
  if (!Array.isArray(rows) || rows.length > 1 || rows.some(row =>
    !row?.id || row.user_id !== scope.user_id || row.date !== scope.date || row.error || row.success === false || row.ok === false
  )) throw new Error("Check-in unavailable");
  return rows[0] || null;
}

async function queueCheckin(scope, body, previous) {
  // The user and day were verified before the original write. An offline
  // recheck may fail, but a known account switch must stop the producer.
  try {
    const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
    if (account?.id !== scope.user_id || account.error || account.ok === false || account.success === false) return false;
  } catch (error) {
    if ([401, 403].includes(error?.response?.status || error?.status)) return false;
  }
  const baseline = {};
  const missing = [];
  if (previous) {
    for (const field of Object.keys(body)) {
      if (field === "updated_at") continue;
      if (Object.hasOwn(previous, field)) baseline[field] = previous[field];
      else missing.push(field);
    }
  }
  const action = previous ? "update" : "create";
  const data = previous ? { ...scope, id: previous.id, patch: body, baseline, missing } : { ...scope, ...body };
  const queued = addToPending(genQueueId(), "DailyCheckins", action, data);
  if (queued) window.dispatchEvent(new CustomEvent("femwell:offline-queued", { detail: { entity: "DailyCheckins" } }));
  return queued;
}

async function saveCheckin(scope, patch, pulse, key) {
  await checkOwner(scope.user_id);
  const body = { ...patch, updated_at: nowISO() };
  const queued = getPending().filter(entry => entry?.entityType === "DailyCheckins" &&
    entry.data?.user_id === scope.user_id && entry.data?.date === scope.date);
  if (queued.some(entry => entry.action === "create")) {
    // Don't start a second online create while the first intent waits for replay.
    if (await queueCheckin(scope, body, null)) return { queued: true };
    throw new Error("Check-in unavailable");
  }
  const previous = await readCheckin(scope);
  await checkOwner(scope.user_id);
  if (queued.some(entry => entry.action === "update")) {
    // Keep a later tap behind the earlier edit. Otherwise an older retry can
    // overwrite the newest choice after the connection recovers.
    if (previous && queued.every(entry => entry.data.id === previous.id) &&
        await queueCheckin(scope, body, previous)) return { queued: true };
    throw new Error("Check-in unavailable");
  }
  if (unconfirmedDays.has(key)) {
    const expectedId = unconfirmedDays.get(key);
    if (!previous || (expectedId && expectedId !== previous.id)) throw new Error("Check-in still unconfirmed");
    unconfirmedDays.delete(key);
  }
  let result;
  try {
    if (!previous) unconfirmedDays.set(key, null);
    result = previous
      ? await base44.entities.DailyCheckins.update(previous.id, body)
      : await base44.entities.DailyCheckins.create({ ...scope, ...body });
  } catch (error) {
    if (await queueCheckin(scope, body, previous)) {
      unconfirmedDays.delete(key);
      return { queued: true };
    }
    throw error;
  }
  if (!result?.id || result.error || result.success === false || result.ok === false ||
      result.user_id !== scope.user_id || result.date !== scope.date ||
      (previous && previous.id !== result.id)) throw new Error("Check-in unconfirmed");
  if (!previous) unconfirmedDays.set(key, result.id);
  await checkOwner(scope.user_id);
  const confirmed = await readCheckin(scope);
  await checkOwner(scope.user_id);
  if (confirmed?.id !== result.id ||
      Object.entries(patch).some(([field, value]) => JSON.stringify(confirmed[field]) !== JSON.stringify(value))) {
    throw new Error("Check-in unconfirmed");
  }
  unconfirmedDays.delete(key);
  if (pulse) window.dispatchEvent(new CustomEvent("femwell:checkin-saved", { detail: { ownerId: scope.user_id } }));
  return confirmed;
}

function writeCheckin(ownerId, patch, pulse = true) {
  if (!ownerId) return Promise.resolve(null);
  const scope = { user_id: ownerId, date: todayISO() };
  const key = JSON.stringify([ownerId, scope.date]);
  // Every tap must read the result of the preceding tap before deciding to
  // create a day. A timeout must never release the underlying write early.
  const previous = checkinWrites.get(key) || Promise.resolve();
  const request = previous.then(() => withPendingLock(() => saveCheckin(scope, patch, pulse, key))).catch(() => null);
  checkinWrites.set(key, request);
  request.finally(() => {
    if (checkinWrites.get(key) === request) checkinWrites.delete(key);
  });
  return request;
}

async function writeCycleEvent(type, ownerId, flow) {
  try {
    await checkOwner(ownerId);
    const date = todayISO();
    const query = { user_id: ownerId, date, type };
    const rows = await withTimeout(base44.entities.CycleEvents.filter(query, "-created_date", 2));
    if (!Array.isArray(rows) || rows.length > 1 || rows.some(row =>
      !row?.id || row.user_id !== ownerId || row.date !== date || row.type !== type
    )) throw new Error("Cycle entry unavailable");
    await checkOwner(ownerId);
    if (rows.length === 1) return true;
    const flow_level = ["Light", "Medium", "Heavy"].includes(flow) ? flow.toLowerCase() : undefined;
    const row = await withTimeout(base44.entities.CycleEvents.create({
      ...query, ...(flow_level && type === "PeriodStart" ? { flow_level } : {}),
    }));
    await checkOwner(ownerId);
    return !!row?.id && row.user_id === ownerId && row.date === date && row.type === type &&
      !row.error && row.success !== false && row.ok !== false;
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
    if (!result?.id || result.error || result.ok === false || result.success === false ||
        (recordId && result.id !== recordId)) return null;
    if (result.user_id != null && result.user_id !== ownerId) return null;
    const same = row => row?.id === result.id && !row.error && row.success !== false && row.ok !== false &&
      Object.entries(payload).every(([key, value]) => (
        (key === "time_of_day" && row[key] == null) || JSON.stringify(row[key]) === JSON.stringify(value)
      ));
    if (same(result)) return result;
    const rows = await withTimeout(entity.filter({ user_id: ownerId, id: result.id }, undefined, 1));
    await checkOwner(ownerId);
    return rows?.length === 1 && same(rows[0]) ? rows[0] : null;
  } catch { return null; }
}

function writeHydration(ownerId, amount_ml) {
  return writeEntry("HydrationLog", ownerId, {
    day_key: todayISO(), amount_ml, logged_at: nowISO(), source: "manual",
  });
}

function writeMedLog(ownerId, item_name, dose = "") {
  return writeEntry("MedicationLogs", ownerId, {
    date: todayISO(), item_name, dose: String(dose), taken: true,
  });
}

function writeJournal(ownerId, text, entry_type, recordId) {
  return writeEntry("JournalEntries", ownerId, {
    session_date: todayISO(), text, tags: [entry_type.toLowerCase()], prompt: `UnifiedLogger ${entry_type}`,
  }, recordId);
}

async function upsertPregLog(patch) {
  try {
    const user_id = await getUserId();
    if (!user_id) return;
    const date = todayISO();
    const existing = await base44.entities.PregnancyDailyLog
      .filter({ user_id, date }, "-date", 1).catch(() => []);
    const row = (existing || [])[0];
    if (row?.id) await base44.entities.PregnancyDailyLog.update(row.id, patch);
    else         await base44.entities.PregnancyDailyLog.create({ user_id, date, ...patch });
  } catch { /* silent */ }
}

async function upsertMenoLog(patch) {
  try {
    const user_id = await getUserId();
    if (!user_id) return;
    const date = todayISO();
    const existing = await base44.entities.MenopauseDailyLog
      .filter({ user_id, date }, "-date", 1).catch(() => []);
    const row = (existing || [])[0];
    if (row?.id) await base44.entities.MenopauseDailyLog.update(row.id, patch);
    else         await base44.entities.MenopauseDailyLog.create({ user_id, date, ...patch });
  } catch { /* silent */ }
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
    <button onClick={onClick} style={{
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

function Stepper({ value, onChange, step = 1, min = 0, max = 99, suffix = "", disabled = false }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <button disabled={disabled} onClick={() => onChange(Math.max(min, +(value - step).toFixed(2)))} style={{
        width: 32, height: 32, borderRadius: "50%", border: `1.5px solid ${T.border}`,
        background: T.paperHi, color: T.espresso, cursor: "pointer",
        display: "flex", alignItems: "center", justifyContent: "center",
      }}><Minus size={14} /></button>
      <span style={{ minWidth: 48, textAlign: "center", fontWeight: 700, fontSize: 14, color: T.espresso }}>
        {value}{suffix}
      </span>
      <button disabled={disabled} onClick={() => onChange(Math.min(max, +(value + step).toFixed(2)))} style={{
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

function CheckinCard({ showToast, ownerId }) {
  const save = async patch => {
    const result = await writeCheckin(ownerId, patch);
    if (!result) showToast("We couldn’t confirm your check-in.", false);
    else if (result.queued) showToast("Kept on this device. Waiting to sync.", false);
  };
  const [moodTags, setMoodTags]           = useState(new Set());
  const [energy, setEnergy]               = useState(0);
  const [stress, setStress]               = useState(0);
  const [focus, setFocus]                 = useState(0);
  const [sleep, setSleep]                 = useState(7.0);
  const [sleepQualityTag, setSleepQTag]   = useState("");
  const [glasses, setGlasses]             = useState(0);
  const [periodFlow, setPeriodFlow]       = useState("");
  const [periodEvents, setPeriodEvents]   = useState(new Set());
  const [discharge, setDischarge]         = useState("");
  const [influences, setInfluences]       = useState(new Set());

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
  const tapMoodTag = (m) => {
    const next = new Set(moodTags);
    if (next.has(m)) next.delete(m); else next.add(m);
    save({ mood_tags: Array.from(next) });
    setMoodTags(next);
  };
  const tapEnergy = (v) => { setEnergy(v); save({ energy: v }); };
  const tapStress = (v) => { setStress(v); save({ stress: v }); };
  const tapFocus  = (v) => { setFocus(v);  save({ focus: v }); };
  const tapSleep  = (v) => { setSleep(v);  save({ sleep_hours: v }); };
  const tapSleepQ = (v) => {
    setSleepQTag(prev => prev === v ? "" : v);
    save({ sleep_quality_tag: sleepQualityTag === v ? null : v });
  };
  const [waterBusy, setWaterBusy] = useState(false);
  const tapGlasses = async (v) => {
    if (waterBusy) return;
    if (v > glasses) {
      setWaterBusy(true);
      const saved = await writeHydration(ownerId, 250);
      setWaterBusy(false);
      if (!saved) {
        showToast("We couldn’t confirm the water entry.", false);
        return;
      }
    }
    setGlasses(v);
  };
  const tapFlow = (opt) => {
    const next = periodFlow === opt ? "" : opt;
    setPeriodFlow(next);
    const period_flow = next && next !== "No period" && next !== "Spotting" ? next.toLowerCase() : next || null;
    save({ period_flow });
    if (next === "Spotting") {
      writeCycleEvent("Spotting", ownerId).then(saved => {
        if (!saved) showToast("We couldn’t confirm the spotting entry.", false);
      });
    }
  };
  const tapEvent = (opt) => {
    const next = new Set(periodEvents);
    if (next.has(opt)) next.delete(opt); else next.add(opt);
    save({ period_events: Array.from(next) });
    setPeriodEvents(next);
    if (next.has(opt)) {
      const type = opt === "Period started today" ? "PeriodStart" : "PeriodEnd";
      writeCycleEvent(type, ownerId, periodFlow).then(saved => {
        if (!saved) showToast("We couldn’t confirm the period entry.", false);
      });
    }
  };
  const tapDischarge = (opt) => {
    const next = discharge === opt ? "" : opt;
    setDischarge(next);
    save({ discharge: next || null, cervical_mucus: next || null });
  };
  const tapInfluence = (s) => {
    const next = new Set(influences);
    if (next.has(s)) next.delete(s); else next.add(s);
    save({ other_tags: Array.from(next) });
    setInfluences(next);
  };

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
          <Stepper value={glasses} onChange={tapGlasses} step={1} min={0} max={20} suffix="" disabled={waterBusy} />
        </div>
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

function BodyCard({ ownerId, showToast }) {
  const save = async patch => {
    const result = await writeCheckin(ownerId, patch);
    if (!result) showToast("We couldn’t confirm your check-in.", false);
    else if (result.queued) showToast("Kept on this device. Waiting to sync.", false);
  };
  const [symptoms, setSymptoms]         = useState(new Set());
  const [activity, setActivity]         = useState(new Set());
  const [cramps, setCramps]             = useState(1);
  const [pain, setPain]                 = useState(1);
  const [digestion, setDigestion]       = useState(new Set());
  const [skin, setSkin]                 = useState("");
  const [hair, setHair]                 = useState("");
  const [sex, setSex]                   = useState(new Set());

  // Symptoms multi → also derive bloating/headache/breast_tenderness numerics.
  const tapSymptom = (s) => {
    const next = new Set(symptoms);
    if (next.has(s)) next.delete(s); else next.add(s);
    const patch = { symptoms: Array.from(next) };
    if (next.has("Bloating"))      patch.bloating = 3;
    if (next.has("Headache"))      patch.headache = 3;
    if (next.has("Tender breasts")) patch.breast_tenderness = 3;
    save(patch);
    setSymptoms(next);
  };

  // Activity multi → derive exercise_done + exercise_type.
  const tapActivity = (a) => {
    const next = new Set(activity);
    if (next.has(a)) next.delete(a); else next.add(a);
    const arr = Array.from(next);
    const nonRest = arr.filter(x => x !== "Didn't exercise");
    save({
      activity_tags: arr,
      exercise_done: nonRest.length > 0,
      exercise_type: nonRest.length > 0 ? nonRest.join(", ") : null,
    });
    setActivity(next);
  };

  const tapCramps = (v) => { setCramps(v); save({ cramps: v }); };
  const tapPain   = (v) => { setPain(v);   save({ pain: v }); };

  const tapDigestion = (d) => {
    const next = new Set(digestion);
    if (next.has(d)) next.delete(d); else next.add(d);
    save({ digestion_tags: Array.from(next) });
    setDigestion(next);
  };

  const tapSkin = (opt) => {
    const next = skin === opt ? "" : opt;
    setSkin(next);
    save({ skin_condition: next || null });
  };
  const tapHair = (opt) => {
    const next = hair === opt ? "" : opt;
    setHair(next);
    // V3 Task 3b: HAIR_MAP now covers both legacy and new chip labels so
    // either set persists consistently to hair_shedding.
    const HAIR_MAP = {
      "Normal shedding": "Normal", "More than usual": "More than usual", "A lot of shedding": "A lot",
      Shedding: "Shedding", Thinning: "Thinning", Normal: "Normal", Healthy: "Healthy",
    };
    save({ hair_shedding: next ? (HAIR_MAP[next] || next) : null });
  };

  // Sex tags multi → derive libido.
  const tapSex = (s) => {
    const next = new Set(sex);
    if (next.has(s)) next.delete(s); else next.add(s);
    const arr = Array.from(next);
    const patch = { sex_tags: arr };
    if (arr.includes("High sex drive"))      patch.libido = 5;
    else if (arr.includes("Low sex drive"))  patch.libido = 1;
    save(patch);
    setSex(next);
  };

  return (
    <div>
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
// CARD 2 — Nourish (full Nutrition-page pipeline: meal logger with analyzeMeal,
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
const HYDRATION_DRINK_TYPES = new Set(["water", "tea", "coffee", "juice", "smoothie", "milk"]);
const PORTION_MULT_MAP = { small: 0.7, medium: 1.0, large: 1.4 };
const DISCLAIMER_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function deriveCyclePhase(profile) {
  if (!profile?.last_period_start_date) return null;
  const cycleLen = profile.cycle_avg_length || 28;
  const periodLen = profile.period_length || 5;
  const daysSince = Math.floor(
    (Date.now() - new Date(profile.last_period_start_date).getTime()) / 86_400_000
  );
  const dayOfCycle = (daysSince % cycleLen) + 1;
  if (dayOfCycle <= periodLen) return "menstrual";
  if (dayOfCycle <= Math.round(cycleLen * 0.4))  return "follicular";
  if (dayOfCycle <= Math.round(cycleLen * 0.55)) return "ovulatory";
  return "luteal";
}

function NourishCard({ showToast, ownerId }) {
  const analysisRequest = useRef(0);
  useLayoutEffect(() => () => { analysisRequest.current++; }, [ownerId]);
  // ── Loaded data ───────────────────────────────────────────────────────────
  const [userId, setUserId]             = useState(null);
  const [profile, setProfile]           = useState(null);
  const [nutProfile, setNutProfile]     = useState(null);
  const [checkin, setCheckin]           = useState(null);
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
  const [quickCheck, setQuickCheck]     = useState(null); // last analysis result
  const [showTimeline, setShowTimeline] = useState(true);

  // ── Drinks ────────────────────────────────────────────────────────────────
  const [drinkPicker, setDrinkPicker]   = useState(null); // { typeId, size: "medium" }
  const [showCustom, setShowCustom]     = useState(false);
  const [customName, setCustomName]     = useState("");
  const [customMl, setCustomMl]         = useState(250);
  const [customKcal, setCustomKcal]     = useState(0);

  // ── Initial load ──────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
        if (!me?.id || me.id !== ownerId || cancelled) return;
        const date = todayISO();
        const [profiles, nutProfiles, checkins, mealLogs, drinks, hydration] = await Promise.all([
          base44.entities.UserProfile.filter({ user_id: me.id }).catch(() => []),
          base44.entities.NutritionProfile.filter({ user_id: me.id }).catch(() => []),
          base44.entities.DailyCheckins.filter({ user_id: me.id, date }, "-updated_at", 1).catch(() => []),
          base44.entities.MealLog.filter({ user_id: me.id, day_key: date }).catch(() => []),
          base44.entities.DrinkLog.filter({ user_id: me.id, day_key: date }).catch(() => []),
          base44.entities.HydrationLog.filter({ user_id: me.id, day_key: date }).catch(() => []),
        ]);
        await checkOwner(ownerId);
        if (cancelled) return;
        setUserId(me.id);
        setProfile(profiles.find(row => row.user_id === ownerId) || null);
        setNutProfile(nutProfiles.find(row => row.user_id === ownerId) || null);
        setCheckin(checkins.find(row => row.user_id === ownerId && row.date === date) || null);
        setMeals((mealLogs || []).filter(row => row?.user_id === ownerId && row.day_key === date));
        setDrinkLogs((drinks || []).filter(row => row?.user_id === ownerId && row.day_key === date));
        setHydrationLogs((hydration || []).filter(row => row?.user_id === ownerId && row.day_key === date));
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, [ownerId]);

  // ── Derived totals (memo not strictly needed at this size) ────────────────
  const totalDrinkCal = drinkLogs.reduce((s, d) => s + (d.calories || 0), 0);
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
  const totalHydrationMl = hydrationLogs.reduce((s, l) => s + (l.amount_ml || 0), 0)
    + drinkLogs.filter(d => HYDRATION_DRINK_TYPES.has(d.drink_type)).reduce((s, d) => s + (d.amount_ml || 0), 0);
  const hydrationTarget = nutProfile?.hydration_target_ml || 2000;
  const glassDots = Math.max(8, Math.round(hydrationTarget / 250));
  const glassesLit = Math.min(glassDots, Math.round(totalHydrationMl / 250));

  // ── Auto-mirror hydration_glasses to today's DailyCheckins ───────────────
  const mirrorHydration = async (newTotalMl) => {
    if (!userId) return;
    const confirmed = await writeCheckin(userId, { hydration_glasses: Math.round(newTotalMl / 250) }, false);
    if (confirmed && !confirmed.queued) setCheckin(confirmed);
  };

  // ── logMeal pipeline (mirrors NutritionTodayTab) ─────────────────────────
  const logMeal = async () => {
    const trimmed = mealText.trim();
    if (!trimmed || !userId || logging) return;
    setLogging(true);
    setQuickCheck(null);
    const request = ++analysisRequest.current;
    const active = () => request === analysisRequest.current && userId === ownerId;

    const resolvedType = userToggledType ? mealType : inferMealTypeFromTime();
    const cyclePhase = deriveCyclePhase(profile);
    const shortInput = trimmed.length <= 8;
    const date = todayISO();

    let log;
    try {
      await checkOwner(ownerId);
      if (!active()) return;
      log = await base44.entities.MealLog.create({
        user_id: userId, day_key: date, logged_at: nowISO(),
        meal_type: resolvedType, method: "text", raw_text: trimmed,
        wellness_goal: selectedGoal || undefined,
        portion_size: portionSize,
        cycle_phase_at_log: cyclePhase,
      });
      await checkOwner(ownerId);
      if (!active()) return;
      if (!log?.id || log.user_id !== ownerId || log.day_key !== date || log.raw_text !== trimmed ||
        log.error || log.success === false || log.ok === false) throw new Error("Unconfirmed meal");
      setMeals(prev => [...prev, log]);
      setMealText("");
      showToast("Meal logged");
    } catch {
      if (active()) showToast("We couldn’t confirm your meal. Try again.", false);
      return;
    } finally {
      if (active()) setLogging(false);
    }

    // Background analyzeMeal — never blocks the user.
    try {
      await requireAiConsent(userId, active);
      // Dedupe smart-swaps against recent 7 meals.
      let excluded = [];
      try {
        const recent = await base44.entities.MealLog.filter({ user_id: userId }, "-created_date", 7);
        excluded = (recent || []).filter(row => row?.user_id === userId)
          .flatMap(m => {
            const a = readAiAnalysis(m);
            const list = [...(a?.smart_swaps || [])];
            if (a?.insight?.smart_swap) list.push(a.insight.smart_swap);
            return list;
          })
          .filter(Boolean).map(s => String(s).trim().toLowerCase());
      } catch { /* ignore */ }

      const phasePromptAppend = cyclePhase ? ` The user is currently in their ${cyclePhase} phase.` : "";
      await requireAiConsent(userId, active);
      const response = await base44.functions.invoke("analyzeMeal", {
        user_id: userId,
        raw_text: trimmed,
        energy_level: checkin?.energy,
        digestion_score: checkin?.digestion,
        wellness_goal: selectedGoal || "general wellness",
        prompt_append: phasePromptAppend,
        short_input: shortInput,
        meal_log_id: log.id,
        cycle_phase: cyclePhase,
        excluded_swaps: excluded,
      });
      const res = response?.data || response;
      if (!res || typeof res !== "object") return;
      if (!(res.summary || res.nutritional_summary || res.items)) return;
      const permitted = await requireAiConsent(userId, active);

      const structured = { ...res, summary: res.summary || res.nutritional_summary };
      delete structured.nutritional_summary;

      // Zero-fallback macro recompute.
      const s = structured.summary || {};
      const zeroish = !(s.calories || s.protein_g || s.carbs_g || s.fat_g);
      if (zeroish && (structured.items || []).length > 0) {
        const summed = structured.items.reduce((acc, it) => ({
          calories:  acc.calories  + (Number(it.calories) || 0),
          protein_g: acc.protein_g + (Number(it.protein_g) || 0),
          carbs_g:   acc.carbs_g   + (Number(it.carbs_g)   || 0),
          fat_g:     acc.fat_g     + (Number(it.fat_g)     || 0),
          fiber_g:   acc.fiber_g   + (Number(it.fiber_g)   || 0),
        }), { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 });
        structured.summary = {
          calories:  Math.round(summed.calories),
          protein_g: Math.round(summed.protein_g),
          carbs_g:   Math.round(summed.carbs_g),
          fat_g:     Math.round(summed.fat_g),
          fiber_g:   Math.round(summed.fiber_g),
        };
      }

      // Smart-swap dedupe.
      if (Array.isArray(structured.smart_swaps)) {
        structured.smart_swaps = structured.smart_swaps.filter(
          sw => sw && !excluded.includes(String(sw).trim().toLowerCase())
        );
      }
      if (structured.insight?.smart_swap
          && excluded.includes(String(structured.insight.smart_swap).trim().toLowerCase())) {
        structured.insight = { ...structured.insight, smart_swap: null };
      }

      // Normalize meal_score → 1-10.
      let overall = null;
      if (typeof structured.meal_score === "number") {
        overall = structured.meal_score <= 5
          ? Math.min(10, Math.round(structured.meal_score * 2))
          : Math.round(structured.meal_score);
      } else if (structured.meal_score && typeof structured.meal_score === "object") {
        const vals = ["protein", "veg_fiber", "balance"]
          .map(k => Number(structured.meal_score[k]))
          .filter(Number.isFinite);
        if (vals.length) {
          const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
          overall = Math.min(10, Math.max(1, Math.round(avg * 2)));
        }
      }

      // Disclaimer throttle (7-day window per user).
      const lastShown = permitted.last_disclaimer_shown_at ? new Date(permitted.last_disclaimer_shown_at).getTime() : 0;
      const withinWindow = lastShown && (Date.now() - lastShown) < DISCLAIMER_WINDOW_MS;
      if (withinWindow) {
        if (structured.tone_safety_note) structured.tone_safety_note = null;
        if (structured.insight?.tone_safety_note) {
          structured.insight = { ...structured.insight, tone_safety_note: null };
        }
      } else if (structured.tone_safety_note || structured.insight?.tone_safety_note) {
        if (permitted.id) {
          base44.entities.UserProfile
            .update(permitted.id, { last_disclaimer_shown_at: new Date().toISOString() })
            .catch(() => {});
        }
      }

      // Update the MealLog row + local state.
      const updatePayload = { ai_analysis: structured };
      if (overall != null) updatePayload.meal_score = overall;
      await base44.entities.MealLog.update(log.id, updatePayload);
      await requireAiConsent(userId, active);
      setMeals(prev => prev.map(m => m.id === log.id ? { ...m, ...updatePayload } : m));

      // Inline Quick Check result.
      setQuickCheck({
        headline: structured.insight?.headline,
        smart_swap: structured.insight?.smart_swap,
        wellness_impact: structured.insight?.wellness_impact,
        overall,
      });

      // Side-row NutritionInsight write.
      if (structured.insight) {
        const { headline, wellness_impact, action_items, smart_swap, confidence, tone_safety_note } = structured.insight;
        await base44.entities.NutritionInsight.create({
          user_id: userId, meal_log_id: log.id, day_key: date,
          meal_description: trimmed, wellness_goal: selectedGoal || "general wellness",
          headline, wellness_impact, action_items, smart_swap,
          confidence: confidence || "medium", tone_safety_note, user_feedback: "none",
        }).catch(() => {});
      }
    } catch { /* silent */ }
  };

  const deleteMeal = async (id) => {
    try { await base44.entities.MealLog.delete(id); } catch {}
    setMeals(prev => prev.filter(m => m.id !== id));
  };

  // ── Drinks ────────────────────────────────────────────────────────────────
  const openDrinkPicker = (typeId) => setDrinkPicker({ typeId, size: "medium" });
  const confirmDrink = async () => {
    if (!drinkPicker || !userId) return;
    const info = NOURISH_DRINK_TYPES.find(d => d.id === drinkPicker.typeId);
    const mult = DRINK_SIZE_MULT[drinkPicker.size] || 1.0;
    const amount_ml = Math.round((info?.ml || 250) * mult);
    const calories = Math.round((DRINK_KCAL[drinkPicker.typeId] || 0) * mult);
    try {
      const log = await base44.entities.DrinkLog.create({
        user_id: userId, day_key: todayISO(),
        drink_type: drinkPicker.typeId, amount_ml, calories,
        logged_at: nowISO(),
      });
      setDrinkLogs(prev => [...prev, log]);
      if (HYDRATION_DRINK_TYPES.has(drinkPicker.typeId)) {
        mirrorHydration(totalHydrationMl + amount_ml);
      }
      showToast(`${info?.label || drinkPicker.typeId} logged`);
    } catch { /* silent */ }
    setDrinkPicker(null);
  };
  const deleteDrink = async (id) => {
    try { await base44.entities.DrinkLog.delete(id); } catch {}
    setDrinkLogs(prev => prev.filter(d => d.id !== id));
  };
  const logCustomDrink = async () => {
    const name = customName.trim();
    if (!name || !userId) return;
    try {
      const log = await base44.entities.DrinkLog.create({
        user_id: userId, day_key: todayISO(),
        drink_type: name, amount_ml: Number(customMl) || 250, calories: Number(customKcal) || 0,
        logged_at: nowISO(),
      });
      setDrinkLogs(prev => [...prev, log]);
      setCustomName(""); setCustomMl(250); setCustomKcal(0);
      setShowCustom(false);
      showToast(`${name} logged`);
    } catch { /* silent */ }
  };

  // ── Hydration ─────────────────────────────────────────────────────────────
  const addWater = async (ml) => {
    if (!userId) return;
    try {
      const log = await base44.entities.HydrationLog.create({
        user_id: userId, day_key: todayISO(), amount_ml: ml, logged_at: nowISO(),
      });
      setHydrationLogs(prev => [...prev, log]);
      mirrorHydration(totalHydrationMl + ml);
      showToast(`+${ml}ml water`);
    } catch { /* silent */ }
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
      {/* ── Calorie summary bar ──────────────────────────────────────────── */}
      <div style={{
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
        value={mealText} onChange={e => setMealText(e.target.value)}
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

      <button onClick={logMeal} disabled={!mealText.trim() || logging || !userId} style={{
        width: "100%", padding: "10px 18px", borderRadius: 10, border: "none",
        background: (mealText.trim() && !logging) ? T.espresso : "rgba(58,44,26,0.20)",
        color: T.cream, fontWeight: 700, fontSize: 13,
        cursor: (mealText.trim() && !logging) ? "pointer" : "not-allowed",
        minHeight: 40, marginBottom: 10,
        display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8,
      }}>
        {logging ? "Saving…" : "Log meal"}
      </button>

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
                          <button onClick={() => deleteMeal(m.id)} style={{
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
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
        {NOURISH_DRINK_TYPES.map(d => (
          <button key={d.id} onClick={() => openDrinkPicker(d.id)} style={{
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
              <button onClick={confirmDrink} style={{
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
          <input value={customName} onChange={e => setCustomName(e.target.value)}
            placeholder="Drink name (e.g. matcha latte)"
            style={{
              width: "100%", boxSizing: "border-box", padding: "6px 10px", borderRadius: 8,
              border: `1px solid ${T.border}`, background: T.paperHi,
              fontSize: 12, color: T.espresso, outline: "none", marginBottom: 6,
            }}
          />
          <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
            <input type="number" value={customMl} onChange={e => setCustomMl(e.target.value)}
              placeholder="ml"
              style={{
                flex: 1, padding: "6px 8px", borderRadius: 8,
                border: `1px solid ${T.border}`, background: T.paperHi,
                fontSize: 12, color: T.espresso, outline: "none", boxSizing: "border-box",
              }}
            />
            <input type="number" value={customKcal} onChange={e => setCustomKcal(e.target.value)}
              placeholder="kcal"
              style={{
                flex: 1, padding: "6px 8px", borderRadius: 8,
                border: `1px solid ${T.border}`, background: T.paperHi,
                fontSize: 12, color: T.espresso, outline: "none", boxSizing: "border-box",
              }}
            />
            <button onClick={logCustomDrink} disabled={!customName.trim()} style={{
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
                <button onClick={() => deleteDrink(d.id)} style={{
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
          {totalHydrationMl} ml
          <span style={{ color: T.muted, fontSize: 10, marginLeft: 4 }}>of {hydrationTarget}ml</span>
        </span>
        <span style={{
          fontSize: 11, fontWeight: 700,
          color: glassesLit >= glassDots ? T.sageDeep : T.muted,
        }}>{Math.min(100, Math.round((totalHydrationMl / hydrationTarget) * 100))}%</span>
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
          <button key={ml} onClick={() => addWater(ml)} style={{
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
function HealthCard({ showToast, ownerId }) {
  const PRESET_MEDS = ["Iron supplement", "Vitamin D", "Magnesium"];
  const [recent, setRecent] = useState([]);
  const [custom, setCustom] = useState([]);
  const [taken, setTaken] = useState(new Set());
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDose, setNewDose] = useState("");

  // Load recent unique medications from MedicationLogs.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const user_id = ownerId;
        await checkOwner(ownerId);
        if (!user_id || cancelled) return;
        const rows = await base44.entities.MedicationLogs.filter({ user_id }, "-created_date", 60).catch(() => []);
        await checkOwner(ownerId);
        if (cancelled) return;
        const seen = new Set();
        const uniques = [];
        for (const r of rows || []) {
          if (r?.user_id === ownerId && r.item_name && !seen.has(r.item_name) && !PRESET_MEDS.includes(r.item_name)) {
            seen.add(r.item_name); uniques.push(r.item_name);
          }
          if (uniques.length >= 5) break;
        }
        setRecent(uniques);
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, [ownerId]);

  const allMeds = [...PRESET_MEDS, ...recent, ...custom];

  const [busy, setBusy] = useState(false);
  const toggleTaken = async (med) => {
    if (busy) return;
    if (taken.has(med)) {
      const next = new Set(taken);
      next.delete(med);
      setTaken(next);
      return;
    }
    setBusy(true);
    const saved = await writeMedLog(ownerId, med);
    setBusy(false);
    if (!saved) {
      showToast("We couldn’t confirm the medication entry.", false);
      return;
    }
    setTaken(previous => new Set(previous).add(med));
    showToast(`${med} logged`);
  };

  const addMed = async () => {
    const name = newName.trim();
    if (!name || busy) return;
    const label = newDose.trim() ? `${name} ${newDose.trim()}` : name;
    setBusy(true);
    const saved = await writeMedLog(ownerId, name, newDose.trim());
    setBusy(false);
    if (!saved) {
      showToast("We couldn’t confirm the medication entry.", false);
      return;
    }
    setCustom(prev => [...prev, label]);
    showToast(`${label} added`);
    setNewName(""); setNewDose("");
    setShowAdd(false);
  };

  return (
    <div>
      <SectionLabel>Active medications &amp; supplements</SectionLabel>
      {allMeds.length === 0 && (
        <div style={{ fontSize: 11.5, color: T.muted, fontStyle: "italic", marginBottom: 10 }}>
          No medications yet — add one below.
        </div>
      )}
      <div style={{ marginBottom: 10 }}>
        {allMeds.map(med => (
          <div key={med} onClick={() => toggleTaken(med)} style={{
            display: "flex", alignItems: "center", gap: 10, padding: "6px 0",
            borderBottom: `1px solid ${T.border}`, cursor: "pointer",
          }}>
            <div style={{
              width: 18, height: 18, borderRadius: 5,
              border: `2px solid ${taken.has(med) ? T.gold : T.border}`,
              background: taken.has(med) ? T.gold : "transparent",
              display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
            }}>
              {taken.has(med) && <Check size={10} strokeWidth={3} style={{ color: T.espresso }} />}
            </div>
            <span style={{ flex: 1, fontSize: 12.5, color: T.espresso, fontWeight: 500 }}>{med}</span>
            <span style={{ fontSize: 10, color: taken.has(med) ? T.sage : T.muted, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>
              {taken.has(med) ? "Taken" : "Tap"}
            </span>
          </div>
        ))}
      </div>

      {!showAdd ? (
        <button onClick={() => setShowAdd(true)} style={{
          width: "100%", padding: "8px 12px", borderRadius: 10,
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
              placeholder="Med name"
              style={{
                flex: 2, minWidth: 0, padding: "6px 9px", borderRadius: 8,
                border: `1px solid ${T.border}`, background: T.paperHi,
                fontSize: 11.5, color: T.espresso, outline: "none",
              }}
            />
            <input
              value={newDose} onChange={e => setNewDose(e.target.value)} disabled={busy}
              placeholder="Dose"
              style={{
                flex: 1, minWidth: 0, padding: "6px 9px", borderRadius: 8,
                border: `1px solid ${T.border}`, background: T.paperHi,
                fontSize: 11.5, color: T.espresso, outline: "none",
              }}
            />
            <button onClick={addMed} disabled={busy || !newName.trim()} style={{
              padding: "6px 11px", borderRadius: 8, border: "none",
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

function MindLifeCard({ showToast, ownerId }) {
  const [text, setText] = useState("");
  const [entryType, setEntryType] = useState("Reflection");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskTime, setTaskTime] = useState("No preference");
  const saveTimer = useRef(null);
  const journalId = useRef(null);
  const journalWrite = useRef(Promise.resolve());
  const revision = useRef(0);
  const [taskBusy, setTaskBusy] = useState(false);

  useEffect(() => () => {
    clearTimeout(saveTimer.current);
    revision.current += 1;
  }, []);

  const saveNote = (value, type, delay) => {
    clearTimeout(saveTimer.current);
    const version = ++revision.current;
    if (value.trim().length < 3) return;
    saveTimer.current = setTimeout(() => {
      journalWrite.current = journalWrite.current.then(async () => {
        if (version !== revision.current) return;
        const saved = await writeJournal(ownerId, value, type, journalId.current);
        if (saved) journalId.current = saved.id;
        if (version === revision.current) showToast(saved ? "Journal saved" : "We couldn’t confirm this note.", !!saved);
      });
    }, delay);
  };

  const handleJournal = (e) => {
    const value = e.target.value;
    setText(value);
    saveNote(value, entryType, 800);
  };

  const tapEntryType = (type) => {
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
        value={text} onChange={handleJournal} placeholder="Write freely…"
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
function PregnancyCard() {
  const [hasProfile, setHasProfile] = useState(null); // null = loading
  const [energy, setEnergy] = useState(3);
  const [mood, setMood] = useState(3);
  const [sleepQ, setSleepQ] = useState(3);
  const [nausea, setNausea] = useState(1);
  const [pelvic, setPelvic] = useState(1);
  const [swelling, setSwelling] = useState(1);
  const [notes, setNotes] = useState("");
  const notesTimer = useRef(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const user_id = await getUserId();
        if (!user_id || cancelled) return;
        const profiles = await base44.entities.PregnancyProfile
          .filter({ user_id }, null, 1).catch(() => []);
        if (cancelled) return;
        setHasProfile(!!profiles?.[0]);
        // Load today's log if it exists.
        const date = todayISO();
        const logs = await base44.entities.PregnancyDailyLog
          .filter({ user_id, date }, "-date", 1).catch(() => []);
        const row = logs?.[0];
        if (row) {
          if (row.energy)        setEnergy(row.energy);
          if (row.mood)          setMood(row.mood);
          if (row.sleep_quality) setSleepQ(row.sleep_quality);
          if (row.nausea)        setNausea(row.nausea);
          if (row.pelvic_pain)   setPelvic(row.pelvic_pain);
          if (row.swelling)      setSwelling(row.swelling);
          if (row.notes)         setNotes(row.notes);
        }
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, []);

  const wrap = (key, setter) => (v) => { setter(v); upsertPregLog({ [key]: v }); };
  const handleNotes = (e) => {
    const v = e.target.value;
    setNotes(v);
    clearTimeout(notesTimer.current);
    notesTimer.current = setTimeout(() => upsertPregLog({ notes: v }), 600);
  };

  if (hasProfile === null) {
    return <div style={{ padding: 20, color: T.muted, fontSize: 12 }}>Loading…</div>;
  }
  if (!hasProfile) {
    return (
      <div style={{ padding: "16px 8px", textAlign: "center" }}>
        <p style={{ fontSize: 13, color: T.muted, marginBottom: 14 }}>
          Set up pregnancy support to log here.
        </p>
        <a href="/LifeStageCare?tab=pregnancy&section=setup" onClick={() => closeLogger()} style={{
          display: "inline-flex", alignItems: "center", minHeight: 44, padding: "10px 20px", borderRadius: 9999,
          background: T.espresso, color: T.cream, textDecoration: "none",
          fontSize: 13, fontWeight: 700,
        }}>Set up pregnancy support</a>
      </div>
    );
  }

  return (
    <div>
      <SectionLabel>Pregnancy daily log</SectionLabel>
      <SliderRow label="Energy"        value={energy}   onChange={wrap("energy", setEnergy)} />
      <SliderRow label="Mood"          value={mood}     onChange={wrap("mood", setMood)} />
      <SliderRow label="Sleep quality" value={sleepQ}   onChange={wrap("sleep_quality", setSleepQ)} />
      <SliderRow label="Nausea (1=none, 5=severe)" value={nausea}   onChange={wrap("nausea", setNausea)} />
      <SliderRow label="Pelvic discomfort"          value={pelvic}   onChange={wrap("pelvic_pain", setPelvic)} />
      <SliderRow label="Swelling"      value={swelling} onChange={wrap("swelling", setSwelling)} />
      <textarea
        value={notes} onChange={handleNotes} placeholder="Notes (optional)"
        rows={3}
        style={{
          width: "100%", boxSizing: "border-box",
          height: 72, minHeight: 72, borderRadius: 10,
          border: `1.5px solid ${T.border}`,
          background: "rgba(244,237,219,0.5)", padding: "8px 10px",
          fontSize: 12, color: T.espresso, resize: "none", outline: "none",
          fontFamily: "inherit",
        }}
      />
    </div>
  );
}

function MenopauseCard() {
  const [hasProfile, setHasProfile] = useState(null);
  const [hot, setHot] = useState(1);
  const [sweats, setSweats] = useState(1);
  const [sleepQ, setSleepQ] = useState(3);
  const [mood, setMood] = useState(3);
  const [energy, setEnergy] = useState(3);
  const [notes, setNotes] = useState("");
  const notesTimer = useRef(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const user_id = await getUserId();
        if (!user_id || cancelled) return;
        const profiles = await base44.entities.MenopauseProfile
          .filter({ user_id }, null, 1).catch(() => []);
        if (cancelled) return;
        setHasProfile(!!profiles?.[0]);
        const date = todayISO();
        const logs = await base44.entities.MenopauseDailyLog
          .filter({ user_id, date }, "-date", 1).catch(() => []);
        const row = logs?.[0];
        if (row) {
          if (row.hot_flashes)   setHot(row.hot_flashes);
          if (row.night_sweats)  setSweats(row.night_sweats);
          if (row.sleep_quality) setSleepQ(row.sleep_quality);
          if (row.mood)          setMood(row.mood);
          if (row.energy)        setEnergy(row.energy);
          if (row.notes)         setNotes(row.notes);
        }
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, []);

  const wrap = (key, setter) => (v) => { setter(v); upsertMenoLog({ [key]: v }); };
  const handleNotes = (e) => {
    const v = e.target.value;
    setNotes(v);
    clearTimeout(notesTimer.current);
    notesTimer.current = setTimeout(() => upsertMenoLog({ notes: v }), 600);
  };

  if (hasProfile === null) {
    return <div style={{ padding: 20, color: T.muted, fontSize: 12 }}>Loading…</div>;
  }
  if (!hasProfile) {
    return (
      <div style={{ padding: "16px 8px", textAlign: "center" }}>
        <p style={{ fontSize: 13, color: T.muted, marginBottom: 14 }}>
          Set up menopause support to log here.
        </p>
        <a href="/LifeStageCare?tab=menopause&section=setup" onClick={() => closeLogger()} style={{
          display: "inline-flex", alignItems: "center", minHeight: 44, padding: "10px 20px", borderRadius: 9999,
          background: T.espresso, color: T.cream, textDecoration: "none",
          fontSize: 13, fontWeight: 700,
        }}>Set up menopause support</a>
      </div>
    );
  }

  return (
    <div>
      <SectionLabel>Menopause daily log</SectionLabel>
      <SliderRow label="Hot flashes (1=none, 5=severe)" value={hot}    onChange={wrap("hot_flashes", setHot)} />
      <SliderRow label="Night sweats"                   value={sweats} onChange={wrap("night_sweats", setSweats)} />
      <SliderRow label="Sleep quality"                  value={sleepQ} onChange={wrap("sleep_quality", setSleepQ)} />
      <SliderRow label="Mood"                           value={mood}   onChange={wrap("mood", setMood)} />
      <SliderRow label="Energy"                         value={energy} onChange={wrap("energy", setEnergy)} />
      <textarea
        value={notes} onChange={handleNotes} placeholder="Notes (optional)"
        rows={3}
        style={{
          width: "100%", boxSizing: "border-box",
          height: 72, minHeight: 72, borderRadius: 10,
          border: `1.5px solid ${T.border}`,
          background: "rgba(244,237,219,0.5)", padding: "8px 10px",
          fontSize: 12, color: T.espresso, resize: "none", outline: "none",
          fontFamily: "inherit",
        }}
      />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CARD 6 — Rituals (today's HabitLogs, grouped by time_of_day)
// ─────────────────────────────────────────────────────────────────────────────
const RITUAL_TIMES = [
  { id: "morning", label: "Morning" },
  { id: "evening", label: "Evening" },
  { id: "anytime", label: "Anytime" },
];

function RitualsCard({ showToast }) {
  const [userId, setUserId]   = useState(null);
  const [rituals, setRituals] = useState([]);
  const [streaks, setStreaks] = useState({}); // V3 Task 1b — { habit_name → N }
  const [newName, setNewName] = useState("");
  const [newTime, setNewTime] = useState("morning");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await base44.auth.me().catch(() => null);
        if (!me?.id || cancelled) return;
        setUserId(me.id);
        const [today, history] = await Promise.all([
          base44.entities.HabitLogs.filter({ user_id: me.id, date: todayISO() }, null, 200).catch(() => []),
          base44.entities.HabitLogs.filter({ user_id: me.id }, "-date", 400).catch(() => []),
        ]);
        if (cancelled) return;
        setRituals((today || []).filter(Boolean));
        setStreaks(computeStreaks(history || []));
      } catch { /* silent */ }
    })();
    return () => { cancelled = true; };
  }, []);

  const nameOf = (r) => r.habit_name || r.habit_type || "Ritual";
  const isDone = (r) => !!(r.completed || r.is_completed);

  const morning = rituals.filter(r => (r.time_of_day || "").toLowerCase() === "morning");
  const evening = rituals.filter(r => (r.time_of_day || "").toLowerCase() === "evening");
  const anytime = rituals.filter(r => {
    const t = (r.time_of_day || "").toLowerCase();
    return !t || (t !== "morning" && t !== "evening" && t !== "afternoon");
  });

  const toggle = async (r) => {
    const next = !isDone(r);
    setRituals(prev => prev.map(x => x.id === r.id ? { ...x, completed: next, is_completed: next } : x));
    try {
      await base44.entities.HabitLogs.update(r.id, {
        completed: next, is_completed: next,
        updated_at: nowISO(),
      });
      if (next) showToast(`${nameOf(r)} done`);
    } catch {
      // Revert.
      setRituals(prev => prev.map(x => x.id === r.id ? r : x));
    }
  };

  const addRitual = async () => {
    const name = newName.trim();
    if (!name || !userId) return;
    const time_of_day = newTime === "anytime" ? undefined : newTime;
    const payload = {
      user_id: userId,
      habit_type: name, habit_name: name,
      habit_category: "other",
      date: todayISO(),
      completed: false, is_completed: false,
      created_at: nowISO(), updated_at: nowISO(),
    };
    if (time_of_day) payload.time_of_day = time_of_day;
    try {
      const created = await base44.entities.HabitLogs.create(payload);
      setRituals(prev => [...prev, created]);
      setNewName("");
      showToast(`${name} added`);
    } catch { /* silent */ }
  };

  const renderRow = (r) => {
    const done = isDone(r);
    return (
      <div key={r.id} onClick={() => toggle(r)} style={{
        display: "flex", alignItems: "center", gap: 10, padding: "6px 0",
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
          flex: 1, fontSize: 12.5, color: T.espresso, fontWeight: 500,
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
      </div>
    );
  };

  const empty = rituals.length === 0;

  return (
    <div>
      <SectionLabel>Today's rituals</SectionLabel>

      {empty && (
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
          value={newName} onChange={e => setNewName(e.target.value)}
          onKeyDown={e => e.key === "Enter" && addRitual()}
          placeholder="e.g. Morning walk"
          style={{
            width: "100%", boxSizing: "border-box",
            padding: "8px 10px", borderRadius: 8,
            border: `1px solid ${T.border}`, background: T.paperHi,
            fontSize: 12, color: T.espresso, outline: "none", marginBottom: 8,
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
          onClick={addRitual} disabled={!newName.trim() || !userId}
          style={{
            width: "100%", padding: "8px 14px", borderRadius: 9999, border: "none",
            background: newName.trim() ? T.espresso : "rgba(58,44,26,0.18)",
            color: T.cream, fontSize: 12, fontWeight: 700,
            cursor: newName.trim() ? "pointer" : "not-allowed",
          }}
        >Add ritual</button>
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

function LogTab({ cards, showToast, ownerId }) {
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
                <CardCmp showToast={showToast} ownerId={ownerId} />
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
        setLifeStage(rows?.find(row => row.user_id === ownerId)?.life_stage || null);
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
                {activeTab === "log" && <PendingCheckins ownerId={ownerId} />}
                {activeTab === "log" ? (
                  <LogTab key={request.sequence} cards={cards} showToast={showToast} ownerId={ownerId} />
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
