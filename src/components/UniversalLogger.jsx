// ─────────────────────────────────────────────────────────────────────────────
// UniversalLogger — global add sheet (replaces the thin Quick Add forms).
//
// Mounted ONCE at the root of App.jsx so the floating gold "+" FAB is
// available on every page. Any component can trigger it programmatically:
//
//   import { openLogger } from "@/components/UniversalLogger";
//   openLogger();           // → opens the type grid
//   openLogger("symptom");  // → opens the Symptom form directly
//
// The "+" FAB renders here by default. Pass `hideFAB` to suppress it on a
// specific page (use the React component, not the function).
//
// Form fields per type are config-driven — adding a new type means adding
// to TYPE_CONFIG. Field renderers live in this file (text · chips · date
// · time · date-time · number+unit · textarea · toggle · toggle+time ·
// stepper · face-scale · bar-scale · slider · list-builder).
//
// The mounted Add tab closes only on an acknowledged write.
//
// Brand rule: no emoji codepoints — Lucide icons throughout.
// ─────────────────────────────────────────────────────────────────────────────

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Plus, X, ArrowLeft, Mic, Sparkles, Pen,
  Footprints, ListChecks, Pill, Utensils, CalendarClock, Droplets,
  StickyNote, Smile, Stethoscope, Check, Frown, Meh,
  Coffee, Wine,
} from "lucide-react";
import { base44 } from "@/api/base44Client";
import { plannerBlockPatch } from "@/components/planner-v2/plannerItems";
import { withTimeout } from "@/utils/safeEntity";
import {
  inferMealTypeFromTime,
  readAiAnalysis,
} from "@/utils/nutritionAiAnalysis";

// ── Tokens ─────────────────────────────────────────────────────────────────
const C = {
  cream:    "#F4EDDB",
  paper:    "#FBF6E6",
  paperHi:  "#F4EFE3",
  espresso: "#3A2C1A",
  blush:    "#E8B4B8",
  sage:     "#8FAF8F",
  muted:    "#9B8B7A",
  gold:     "#D4AF37",
  goldDeep: "#A6862B",
  rose:     "#D45E52",
  plum:     "#4A2A3A",
  pMenstrual:  "#8B2635",
};

// ─────────────────────────────────────────────────────────────────────────────
// Module-level singleton — survives any component unmount, so the global
// openLogger() function can trigger the UI from anywhere.
// ─────────────────────────────────────────────────────────────────────────────
let _state = { open: false, type: null, ctx: null, savedEvent: null, savedType: null, sequence: 0 };
const _subs = new Set();
function _notify() { for (const fn of _subs) fn(); }

export function isCalendarRequest(ctx) {
  return ctx?.scope === "today-calendar" || ctx?.scope === "planner-calendar";
}

/**
 * Programmatically open the Universal Logger. Pass a type id to skip the
 * type grid and go straight to that form. Valid types:
 *   habit · task · med · meal · event · ritual · hydration · note
 *   · checkin · symptom
 *
 * Optional second arg `ctx` = { date, time, scope } lets a caller (e.g. the
 * calendar day-tap or the Planner time-slot) prefill the target date/time.
 * BACKWARD COMPATIBLE: omitted → ctx is null and every existing call-site
 * (openLogger(), openLogger("symptom")) behaves exactly as before (today/now).
 */
export function openLogger(type, ctx) {
  _state = { open: true, type: type || null, ctx: ctx || null, savedEvent: null, savedType: null, sequence: _state.sequence + 1 };
  _notify();
}
export function closeLogger(savedEvent = null, savedType = null) {
  _state = { open: false, type: null, ctx: null, savedEvent: savedType === "event" ? savedEvent : null, savedType, sequence: _state.sequence };
  _notify();
}
/** External subscription to the logger singleton. Returns an unsubscribe fn. */
export function subscribeLoggerState(fn) {
  _subs.add(fn);
  return () => _subs.delete(fn);
}
/** Read the current logger singleton state. */
export function getLoggerState() {
  return _state;
}

// ─────────────────────────────────────────────────────────────────────────────
// Type catalogue + field configs
// ─────────────────────────────────────────────────────────────────────────────
export const TYPES = [
  { id: "habit",     label: "Habit",      sub: "Movement or recurring action", Icon: Footprints,    tone: C.sage },
  { id: "task",      label: "Task",       sub: "Work or personal to-do",       Icon: ListChecks,    tone: C.espresso },
  { id: "med",       label: "Medication", sub: "Med or supplement",            Icon: Pill,          tone: C.blush },
  { id: "meal",      label: "Meal",       sub: "Plan or log a meal",           Icon: Utensils,      tone: C.gold },
  { id: "event",     label: "Event",      sub: "Appointment or calendar",      Icon: CalendarClock, tone: C.goldDeep },
  { id: "ritual",    label: "Ritual",     sub: "Bundle for this phase",        Icon: Sparkles,      tone: C.muted },
  { id: "hydration", label: "Hydration",  sub: "Log a glass of water",         Icon: Droplets,      tone: "#60B4FA" },
  { id: "note",      label: "Note",       sub: "Quick journal entry",          Icon: StickyNote,    tone: C.espresso },
  { id: "checkin",   label: "Check-in",   sub: "Mood, energy, sleep",          Icon: Smile,         tone: C.rose },
  { id: "symptom",   label: "Symptom",    sub: "Log a body signal",            Icon: Stethoscope,   tone: C.pMenstrual },
];

const TYPE_CONFIG = {
  habit: {
    title: "New habit",
    fields: [
      { key: "name", label: "Name", type: "text", required: true, placeholder: "e.g. Morning walk" },
      { key: "time", label: "Time of day", type: "chips", options: ["Morning","Afternoon","Evening","Any"] },
      { key: "freq", label: "Frequency", type: "chips", options: ["Daily","Weekdays","Weekly","Phase-based"] },
      { key: "phases", label: "Phase affinity", type: "chips", multi: true,
        options: ["All phases","Menstrual","Follicular","Ovulatory","Luteal"] },
      { key: "reminder", label: "Reminder", type: "toggle+time" },
    ],
  },
  task: {
    title: "New task",
    fields: [
      { key: "name", label: "Task name", type: "text", required: true, placeholder: "What needs doing?" },
      { key: "list", label: "List", type: "chips",
        options: ["Work","Personal","Health","+ New list"] },
      { key: "due",  label: "Due", type: "datetime" },
      { key: "priority", label: "Priority", type: "chips", options: ["Low","Medium","High"] },
      { key: "notes", label: "Notes", type: "textarea", optional: true, placeholder: "Anything else…" },
    ],
  },
  med: {
    title: "Log medication",
    fields: [
      { key: "name", label: "Name", type: "text", required: true, placeholder: "e.g. Vitamin D" },
      { key: "status", label: "Did you take it?", type: "chips", required: true, options: ["Taken","Not taken"] },
      { key: "dose", label: "Dose", type: "text-unit", units: ["mg","mcg","ml","IU","drops"] },
      { key: "time", label: "Time", type: "time" },
      { key: "freq", label: "Frequency", type: "chips",
        options: ["Daily","Twice daily","Weekly","As needed","Phase-based"] },
      { key: "reminder", label: "Reminder", type: "toggle", sub: "Reminders aren’t available in this log." },
      { key: "phaseSpec", label: "Phase-specific", type: "toggle", sub: "Only in certain phases" },
    ],
  },
  meal: {
    title: "Log a meal",
    fields: [
      { key: "raw_text", label: "What did you eat?", type: "textarea", required: true,
        placeholder: "Describe naturally…" },
      { key: "kind", label: "Meal", type: "chips",
        options: ["Morning", "Midday", "Evening", "Snack"] },
      { key: "portion_size", label: "Portion", type: "chips",
        options: ["Small", "Medium", "Large"] },
    ],
  },
  event: {
    title: "New event",
    fields: [
      { key: "name", label: "Event name", type: "text", required: true, placeholder: "What's the event?" },
      { key: "kind", label: "Type", type: "chips",
        options: ["Appointment","Social","Work","Self-care","Other"] },
      { key: "date", label: "Date", type: "date" },
      { key: "start",label: "Start time", type: "time" },
      { key: "dur",  label: "Duration", type: "chips",
        options: ["15m","30m","1h","90m","2h","All day"] },
      { key: "loc",  label: "Location", type: "text", optional: true, placeholder: "Where?" },
      { key: "notes",label: "Notes",    type: "textarea", optional: true },
    ],
  },
  ritual: {
    title: "New ritual",
    fields: [
      { key: "name", label: "Ritual name", type: "text", required: true, placeholder: "e.g. Sunday slow-down" },
      { key: "phases", label: "Phase", type: "chips", multi: true,
        options: ["All phases","Menstrual","Follicular","Ovulatory","Luteal"] },
      { key: "time", label: "Time of day", type: "chips",
        options: ["Morning","Afternoon","Evening","Any"] },
      { key: "dur",  label: "Duration", type: "chips",
        options: ["5m","10m","15m","20m","30m","45m"] },
      { key: "items", label: "Items", type: "list", placeholder: "Add a step or item…", max: 8 },
    ],
  },
  hydration: {
    title: "Log hydration",
    fields: [
      { key: "amount", label: "Amount", type: "stepper",
        options: ["1 glass (250ml)","2 glasses","500ml","1L"], default: "1 glass (250ml)" },
    ],
  },
  note: {
    title: "New note",
    fields: [
      { key: "text",  label: "Note", type: "textarea", required: true,
        placeholder: "What's on your mind?" },
      { key: "mood",  label: "Mood tag", type: "chips", optional: true,
        options: ["Reflective","Grateful","Anxious","Hopeful","Frustrated","Calm"] },
      { key: "priv",  label: "Privacy", type: "toggle",
        sub: "Keep this private from exports" },
    ],
  },
  checkin: {
    title: "Daily check-in",
    fields: [
      { key: "mood",   label: "Mood",   type: "face-scale" },
      { key: "energy", label: "Energy", type: "bar-scale", min: 1, max: 5 },
      { key: "sleep",  label: "Sleep last night", type: "number", unit: "hours", step: 0.5 },
      { key: "notes",  label: "Notes",  type: "textarea", optional: true },
    ],
  },
  symptom: {
    title: "Log a symptom",
    fields: [
      { key: "list", label: "Symptoms", type: "chip-grid", required: true, multi: true,
        options: ["Cramps","Bloating","Headache","Fatigue","Mood dip","Breast tenderness",
                  "Spotting","Brain fog","Insomnia","Skin changes","Hot flush","Night sweats",
                  "Joint pain","Nausea","Back pain","Other"] },
      { key: "sev",  label: "Severity", type: "slider", min: 1, max: 5,
        labels: ["Mild","","","","Severe"] },
      { key: "time", label: "Time", type: "time", defaultNow: true },
      { key: "notes",label: "Notes", type: "textarea", optional: true },
    ],
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────
// Render delegates to SmartLoggerV4 in production mode. The global
// openLogger()/closeLogger() singletons stay intact so the 50+ call sites
// across the codebase keep working — they now open the unified Smart Logger
// sheet instead of the old TYPE_GRID/DetailForm pair. Pass `hideFAB` on /Ideas
// since that page hosts its own dedicated demo of SmartLoggerV4 v4.
// ─────────────────────────────────────────────────────────────────────────────
import SmartLoggerV4 from "@/components/SmartLoggerV4";

export default function UniversalLogger({ hideFAB = false } = {}) {
  const [tick, setTick] = useState(0);
  const [plannerAddOpen, setPlannerAddOpen] = useState(false);
  useEffect(() => {
    const fn = () => setTick((t) => t + 1);
    _subs.add(fn);
    return () => _subs.delete(fn);
  }, []);
  const { open } = _state;

  if (hideFAB) return null;

  // /Ideas hosts its own demo of SmartLoggerV4 — render nothing globally.
  const path = typeof window !== "undefined" ? window.location.pathname : "";
  if (path.startsWith("/Ideas")) return null;

  // /Planner needs BOTH the Smart Logger entry AND its own + for adding
  // PlannerItems (tasks/events). Render a dual FAB stack: smaller gold pen
  // button for the Smart Logger, larger espresso + for the legacy add sheet.
  const isPlanner = path.startsWith("/Planner");

  if (isPlanner) {
    return (
      <>
        {/* SmartLoggerV4 — sheet only (FAB hidden, dual-stack owns the entry) */}
        <SmartLoggerV4
          key={tick}
          mode="production"
          externalOpen={open}
          onCloseExternal={closeLogger}
          hideFAB
        />

        {/* Dual FAB stack — hide while either sheet is open so the user
            isn't fighting two layers. */}
        {!open && !plannerAddOpen && (
          <div style={dualFabStack}>
            <button
              onClick={() => openLogger()}
              aria-label="Open Smart Logger"
              title="Log today"
              style={dualFabSmartLogger}
            >
              <Pen size={20} strokeWidth={2.4} />
            </button>
            <button
              onClick={() => setPlannerAddOpen(true)}
              aria-label="Add to Planner"
              title="Add to Planner"
              style={dualFabPlannerAdd}
            >
              <Plus size={24} strokeWidth={2.6} />
            </button>
          </div>
        )}

        {/* Planner-native add flow — legacy LoggerSheet (TYPE_GRID +
            DetailForm) that writes through to PlannerItems/PersonalTasks
            via the existing entity-aware handleSave. */}
        {plannerAddOpen && (
          <LoggerSheet
            initialType={null}
            onClose={() => setPlannerAddOpen(false)}
          />
        )}
      </>
    );
  }

  // All other pages: single SmartLoggerV4 FAB.
  return (
    <SmartLoggerV4
      key={tick}
      mode="production"
      externalOpen={open}
      onCloseExternal={closeLogger}
    />
  );
}

// ─── Planner dual-FAB styles ───────────────────────────────────────────────
const dualFabStack = {
  position: "fixed",
  right: 18,
  bottom: "var(--fw-nav-h)",
  display: "flex", flexDirection: "column",
  gap: 12, alignItems: "center",
  zIndex: 998,
};
const dualFabSmartLogger = {
  width: 48, height: 48, borderRadius: "50%",
  background: "var(--plum)",
  color: C.cream,
  border: "none", cursor: "pointer",
  display: "flex", alignItems: "center", justifyContent: "center",
  boxShadow: "0 6px 16px rgba(212,175,55,0.45), 0 0 0 3px rgba(244,237,219,0.85)",
  padding: 0,
};
const dualFabPlannerAdd = {
  width: 56, height: 56, borderRadius: "50%",
  background: C.espresso,
  color: "#fff",
  border: "none", cursor: "pointer",
  display: "flex", alignItems: "center", justifyContent: "center",
  boxShadow: "0 8px 22px rgba(58,44,26,0.40), 0 0 0 3px rgba(244,237,219,0.85)",
  padding: 0,
};

function LoggerSheet({ initialType, onClose = closeLogger }) {
  const [pickedId, setPickedId] = useState(initialType);
  const picked = pickedId ? TYPES.find((t) => t.id === pickedId) : null;

  return (
    <div style={backdrop} onClick={onClose}>
      <div className="fw-sheet-safe" style={sheet} onClick={(e) => e.stopPropagation()}>
        <div style={head}>
          {picked ? (
            <>
              <button onClick={() => setPickedId(null)} style={iconBtn} aria-label="Back">
                <ArrowLeft size={14} />
              </button>
              <span style={kicker}>ADD · {picked.label.toUpperCase()}</span>
            </>
          ) : (
            <>
              <span style={kicker}>QUICK ADD</span>
              <span />
            </>
          )}
          <button onClick={onClose} style={iconBtn} aria-label="Close">
            <X size={14} />
          </button>
        </div>

        {!picked && <TypeGrid onPick={(id) => setPickedId(id)} />}
        {picked  && <DetailForm type={picked} onCancel={onClose} onSaved={onClose} />}
      </div>
    </div>
  );
}

// ─── Voice → intent parse via base44 LLM integration ───────────────────────
// Same invocation pattern used by WeeklyInsightCard (Core.InvokeLLM). The
// model returns JSON-only; we parse it, show a confirmation card, and let the
// user Save or Edit. Save dispatches to the correct entity create; Edit
// resets the voice state so the user can fall through to the manual TypeGrid
// and use the standard DetailForm.
const VOICE_SYSTEM_PROMPT = `You are a health and wellness scheduler assistant. The user has spoken a natural language instruction. Extract structured intent from it.

Respond with JSON only — no markdown fences, no prose. Use this exact shape:
{
  "intent": "add_task" | "add_event" | "add_meal" | "log_water" | "log_symptom" | "add_habit" | "log_medication" | "unknown",
  "title": "string — the main item name or description",
  "time": "HH:MM or null — 24hr format if mentioned",
  "date": "today | tomorrow | YYYY-MM-DD or null",
  "meal_type": "breakfast | lunch | dinner | snack | null",
  "time_of_day": "morning | afternoon | evening | null",
  "amount": "number or null",
  "unit": "string or null",
  "notes": "string or null",
  "confidence": 0.0
}`;

const INTENT_LABELS = {
  add_task:       "Add task",
  add_event:      "Add event",
  add_meal:       "Log meal",
  log_water:      "Log water",
  log_symptom:    "Log symptom",
  add_habit:      "Add habit",
  log_medication: "Log medication",
  unknown:        "Not sure",
};

function _resolveDate(s) {
  const today = new Date();
  const localDay = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
  const todayStr = localDay(today);
  if (!s || s === "today") return todayStr;
  if (s === "tomorrow") {
    const t = new Date(today); t.setDate(t.getDate() + 1);
    return localDay(t);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return todayStr;
}

// A timed-out create can still land. Retain its exact request and retry the
// acknowledgement, rather than replaying a potentially successful write.
async function checkAccount(expected) {
  const account = await withTimeout(base44.auth.me({ fresh: true }), 3500, "Account check");
  if (!account?.id || (expected && account.id !== expected)) throw new Error("Account changed");
  return account.id;
}

function useLoggerSession(ownerId) {
  const session = useRef({ owner: ownerId, requests: new Map(), active: true });
  useLayoutEffect(() => {
    const current = session.current;
    current.active = true;
    return () => { current.active = false; };
  }, []);
  useLayoutEffect(() => {
    if (ownerId && session.current.owner && ownerId !== session.current.owner) session.current.active = false;
    else if (ownerId) session.current.owner = ownerId;
  }, [ownerId]);
  return session.current;
}

async function loggerOwner(session) {
  const owner = await checkAccount(session.owner);
  if (!session.active || (session.owner && session.owner !== owner)) throw new Error("Account changed");
  session.owner = owner;
  return owner;
}

async function confirmWrite(session, entityName, payload, fields, { id, key = entityName } = {}) {
  const entity = base44.entities[entityName];
  const user_id = payload.user_id;
  if (!session.active || !user_id || session.owner !== user_id) throw new Error("Account changed");
  let request = session.requests.get(key);
  if (!request) {
    const data = id ? payload : { created_at: new Date().toISOString(), ...payload };
    request = { data, promise: id ? entity.update(id, data) : entity.create(data) };
    session.requests.set(key, request);
    request.promise.catch(() => { session.requests.delete(key); });
  }
  let row = await withTimeout(request.promise, 6000, "Save");
  if (!row?.id && request.ambiguous && !id) {
    // A response without an ID may describe a completed create. Look for
    // this draft's exact timestamp before allowing another create.
    const created_at = request.data.created_at;
    const rows = await withTimeout(entity.filter({ user_id, created_at }, undefined, 2), 5000, "Confirmation");
    await loggerOwner(session);
    if (!Array.isArray(rows) || rows.length > 1 || rows.some(item =>
      !item?.id || item.user_id !== user_id || item.created_at !== created_at ||
      fields.some(field => item[field] !== request.data[field])
    )) throw new Error("Unconfirmed save");
    if (!rows.length) {
      session.requests.delete(key);
      throw new Error("Unconfirmed save");
    }
    row = rows[0];
  }
  const matches = item => item?.id === row?.id && item.user_id === user_id &&
    !item.error && item.success !== false && item.ok !== false &&
    fields.every(field => item[field] === payload[field]);
  if (!row?.id || row.error || row.success === false || row.ok === false ||
      (id && row.id !== id) || (row.user_id && row.user_id !== user_id)) {
    if (!row?.id && !id) request.ambiguous = true;
    if (!row?.id && id) session.requests.delete(key);
    throw new Error("Unconfirmed save");
  }
  let confirmed = row;
  if (!matches(row)) {
    await loggerOwner(session);
    const rows = await withTimeout(entity.filter({ user_id, id: row.id }, undefined, 1), 5000, "Confirmation");
    if (!Array.isArray(rows) || rows.length !== 1 || !matches(rows[0])) throw new Error("Unconfirmed save");
    confirmed = rows[0];
  }
  await loggerOwner(session);
  return confirmed;
}

async function saveVoiceIntent(intent, session) {
  const user_id = await loggerOwner(session);
  const date = _resolveDate(intent.date);
  const title = (intent.title || "").trim();
  if (!validDay(date) || (!title && intent.intent !== "log_water")) throw new Error("Incomplete entry");
  const stamp = new Date().toISOString();
  const common = { user_id, date, created_at: stamp, updated_at: stamp };
  switch (intent.intent) {
    case "add_task":
      return confirmWrite(session, "PersonalTasks", {
        ...common, title, category: "personal", time: intent.time || "", completed: false, notes: intent.notes || "",
      }, ["date", "title"]);
    case "add_event":
      return confirmWrite(session, "PlannerItems", {
        ...common, title, time: intent.time || "09:00", category: "personal", repeat: "once", is_completed: false,
        notes: intent.notes || "",
      }, ["date", "title", "time"]);
    case "add_meal": {
      const meal_type = ["breakfast", "lunch", "dinner", "snack"].includes(intent.meal_type)
        ? intent.meal_type : inferMealTypeFromTime();
      const log = await confirmWrite(session, "MealLog", {
        user_id, day_key: date, raw_text: title, logged_at: stamp, method: "text", meal_type, portion_size: "medium",
      }, ["day_key", "raw_text"]);
      base44.functions.invoke("analyzeMeal", { raw_text: title, meal_log_id: log.id }).catch(() => {});
      return log;
    }
    case "log_water": {
      const amount_ml = intent.amount ? Math.round(Number(intent.amount)) : 250;
      if (!Number.isFinite(amount_ml) || amount_ml <= 0) throw new Error("Invalid water amount");
      return confirmWrite(session, "HydrationLog", {
        user_id, day_key: date, amount_ml, logged_at: stamp, source: "manual",
      }, ["day_key", "amount_ml"]);
    }
    case "log_symptom":
      return confirmWrite(session, "SymptomLogs", {
        ...common, symptom_type: title, severity: 2, notes: intent.notes || "",
      }, ["date", "symptom_type", "severity"]);
    case "add_habit":
      return confirmWrite(session, "HabitLogs", {
        ...common, habit_type: title, habit_name: title, habit_category: "other",
        completed: false, is_completed: false, time_of_day: intent.time_of_day || null,
      }, ["date", "habit_type"]);
    case "log_medication":
      if (typeof intent.taken !== "boolean") throw new Error("Choose a medication status");
      return confirmWrite(session, "MedicationLogs", {
        ...common, item_name: title, taken: intent.taken, notes: intent.notes || "",
      }, ["date", "item_name", "taken"]);
    default:
      throw new Error("Unknown entry");
  }
}

async function parseVoiceIntent(transcript) {
  const prompt = `${VOICE_SYSTEM_PROMPT}\n\nUser said: """${transcript}"""\n\nRespond with JSON only.`;
  const result = await base44.integrations.Core
    .InvokeLLM({ prompt, model: "claude_sonnet_4_6" })
    .catch(() => null);
  const text = typeof result === "string"
    ? result
    : (result?.text || result?.content || (typeof result === "object" ? JSON.stringify(result) : String(result || "")));
  if (!text) return null;
  // Tolerate fenced code blocks.
  const cleaned = text.replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
  // Find the first JSON object.
  const m = cleaned.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

// ─── Type grid (initial state) ──────────────────────────────────────────────
export function TypeGrid({ onPick, ownerId, onSavingChange }) {
  const session = useLoggerSession(ownerId);
  const [voiceError, setVoiceError] = useState("");
  const savingVoice = useRef(false);
  // States: idle → listening → processing → confirm → saving → saved → idle
  // Or: idle → listening → error.
  const [voiceState, setVoiceState] = useState("idle");
  const [transcript, setTranscript] = useState("");
  const [interim, setInterim]       = useState("");
  const [intent, setIntent]         = useState(null);
  const recRef = useRef(null);

  function startVoice() {
    if (savingVoice.current || session.requests.size) return;
    setVoiceError("");
    const SR = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SR) { setVoiceState("error"); setTranscript("Voice isn't available in this browser."); return; }
    const rec = new SR();
    rec.lang = "en-GB";
    rec.interimResults = true;
    rec.continuous = false;
    let finalText = "";
    rec.onresult = (e) => {
      let interimText = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interimText += r[0].transcript;
      }
      if (interimText) setInterim(interimText);
      if (finalText) setTranscript(finalText);
    };
    rec.onerror = () => {
      setVoiceState("error");
      setTranscript("Couldn't hear that — try again.");
    };
    rec.onend = async () => {
      const text = (finalText || "").trim();
      if (!text) {
        setVoiceState("error");
        setTranscript("Didn't catch anything — try again.");
        return;
      }
      setVoiceState("processing");
      setInterim("");
      if (!session.active) return;
      const parsed = await loggerOwner(session).then(() => parseVoiceIntent(text)).catch(() => null);
      if (!session.active) return;
      if (!parsed || parsed.intent === "unknown") {
        setIntent(parsed || null);
        setVoiceState("error");
        setTranscript("I didn't catch that — try again or pick a type below.");
        return;
      }
      setIntent({ ...parsed, taken: null });
      setVoiceState("confirm");
    };
    recRef.current = rec;
    setVoiceState("listening");
    setTranscript("");
    setInterim("");
    setIntent(null);
    try { rec.start(); } catch { /* already running */ }
  }

  function stopVoice() {
    try { recRef.current?.stop(); } catch { /* noop */ }
  }

  async function confirmSave() {
    if (!intent || savingVoice.current || (intent.intent === "log_medication" && intent.taken == null)) return;
    savingVoice.current = true;
    onSavingChange?.(true);
    setVoiceError("");
    setVoiceState("saving");
    try {
      await saveVoiceIntent(intent, session);
      if (!session.active) return;
      session.requests.clear();
      setVoiceState("saved");
      setTimeout(() => {
        if (session.active) {
          setVoiceState("idle"); setTranscript(""); setIntent(null);
        }
      }, 1400);
    } catch {
      if (!session.active) return;
      setVoiceState("confirm");
      setVoiceError("We couldn’t confirm this save. Your draft is still here. Try again.");
    } finally {
      savingVoice.current = false;
      if (session.active) onSavingChange?.(false);
    }
  }

  function editIntent() {
    // Drop to manual flow with the best-guess type id pre-selected so the user
    // lands in DetailForm immediately rather than the picker.
    const TYPE_FROM_INTENT = {
      add_task:       "task",
      add_event:      "event",
      add_meal:       "meal",
      log_water:      "hydration",
      log_symptom:    "symptom",
      add_habit:      "habit",
      log_medication: "med",
    };
    const id = TYPE_FROM_INTENT[intent?.intent];
    setVoiceState("idle"); setTranscript(""); setIntent(null);
    if (id) onPick(id);
  }

  const summary = intent ? (() => {
    const parts = [INTENT_LABELS[intent.intent] || "Item", intent.title].filter(Boolean);
    let s = parts.join(": ");
    if (intent.time)     s += ` at ${intent.time}`;
    if (intent.amount && intent.unit) s += ` (${intent.amount} ${intent.unit})`;
    if (intent.date && intent.date !== "today") s += ` · ${intent.date}`;
    return s;
  })() : "";

  return (
    <div style={addGrid}>
      <div style={voicePane}>
        <button
          onClick={voiceState === "listening" ? stopVoice : startVoice}
          disabled={voiceState === "processing" || voiceState === "saving" || voiceState === "saved" || session.requests.size > 0}
          style={{
            ...voiceMicWrap,
            background: voiceState === "listening" ? `${C.rose}33`
                      : voiceState === "saved"     ? `${C.sage}33`
                      : `${C.gold}1F`,
            border: `1.5px solid ${voiceState === "listening" ? C.rose : voiceState === "saved" ? C.sage : C.gold}`,
            animation: voiceState === "listening" ? "femwellPulse 1.4s ease-in-out infinite" : "none",
            cursor: (voiceState === "processing" || voiceState === "saving") ? "wait" : "pointer",
          }}>
          {voiceState === "saved" ? (
            <Check size={32} style={{ color: C.sage }} />
          ) : (
            <Mic size={32} style={{
              color: voiceState === "listening" ? C.rose : C.goldDeep,
            }} />
          )}
        </button>
        <style>{`@keyframes femwellPulse { 0%,100% { box-shadow: 0 0 0 0 rgba(212,94,82,0.50); } 50% { box-shadow: 0 0 0 16px rgba(212,94,82,0); } }`}</style>
        <h3 style={voiceTitle}>
          {voiceState === "saving" ? "Saving…"
            : voiceState === "saved" ? "Saved"
            : voiceState === "confirm" ? "Did you mean…"
            : "Voice schedule"}
        </h3>
        <p style={voiceSub}>
          {voiceState === "idle"       && "Tap and tell me what to add"}
          {voiceState === "listening"  && (interim ? `"${interim}…"` : "Listening…")}
          {voiceState === "processing" && (transcript ? `Understanding "${transcript}"…` : "Understanding…")}
          {voiceState === "saving"     && ""}
          {voiceState === "saved"      && ""}
          {voiceState === "error"      && transcript}
        </p>

        {voiceState === "confirm" && intent && (
          <div style={{
            width: "100%", marginTop: 8,
            background: C.paperHi, border: `1px solid ${C.gold}55`,
            borderRadius: 12, padding: "10px 12px", textAlign: "left",
          }}>
            <div style={{
              fontSize: 10, fontWeight: 700, letterSpacing: "0.12em",
              textTransform: "uppercase", color: C.goldDeep, marginBottom: 4,
            }}>{INTENT_LABELS[intent.intent] || "Item"}</div>
            <div style={{ fontSize: 13, fontWeight: 600, color: C.espresso, lineHeight: 1.3 }}>
              {summary}
            </div>
            {transcript && (
              <p style={{ fontSize: 12, color: "#9B8B7A", fontStyle: "italic", marginTop: 6 }}>
                Heard: "{transcript}"
              </p>
            )}
            {intent.intent === "log_medication" && (
              <div role="group" aria-label="Did you take it?" style={chipRow}>
                {[true, false].map(taken => (
                  <button key={String(taken)} type="button" style={chip} aria-pressed={intent.taken === taken}
                    disabled={session.requests.size > 0}
                    onClick={() => setIntent({ ...intent, taken })}>{taken ? "Taken" : "Not taken"}</button>
                ))}
              </div>
            )}
            {voiceError && <p role="alert">{voiceError}</p>}
            <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
              <button disabled={session.requests.size > 0} onClick={editIntent} style={{
                flex: 1, padding: "8px 10px", borderRadius: 9999,
                background: "transparent", color: C.espresso,
                border: `1px solid rgba(58,44,26,0.18)`,
                fontSize: 11, fontWeight: 700, letterSpacing: "0.04em",
                cursor: "pointer",
              }}>Edit</button>
              <button onClick={confirmSave} disabled={intent.intent === "log_medication" && intent.taken == null} style={{
                flex: 1, padding: "8px 10px", borderRadius: 9999,
                background: C.espresso, color: C.cream,
                border: `1px solid ${C.espresso}`,
                fontSize: 11, fontWeight: 700, letterSpacing: "0.04em",
                cursor: "pointer",
              }}>Save</button>
            </div>
          </div>
        )}
      </div>
      <div style={manualPane}>
        <span style={kicker}>OR PICK A TYPE</span>
        <div style={manualGrid}>
          {TYPES.map((t) => (
            <button key={t.id} disabled={savingVoice.current || session.requests.size > 0} onClick={() => onPick(t.id)} style={manualCard}>
              <span style={{ ...iconChip, background: `${t.tone}1F`, color: t.tone }}>
                <t.Icon size={14} />
              </span>
              <div style={{ textAlign: "left", flex: 1, minWidth: 0 }}>
                <div style={manualLabel}>{t.label}</div>
                <div style={manualSub}>{t.sub}</div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Detail form (per-type fields) ──────────────────────────────────────────
function validDay(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return false;
  const value = new Date(date + "T12:00:00Z");
  return Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === date;
}

export function DetailForm({ type, ctx, onCancel, onSaved, onSavingChange, ownerId }) {
  const config = TYPE_CONFIG[type.id];
  const fromCalendar = isCalendarRequest(ctx);
  const isEvent = type.id === "event";
  const selectedDay = fromCalendar ? ctx.date : null;
  const [values, setValues] = useState(() => isEvent && ctx ? {
    date: validDay(ctx.date) ? ctx.date : "",
    start: ctx.time || "09:00",
  } : {});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const errorRef = useRef(null);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  const session = useLoggerSession(ownerId);
  const savedSteps = useRef(new Set());
  const busy = useRef(false);
  const [day] = useState(() => selectedDay || _resolveDate("today"));
  const dayLabel = validDay(selectedDay) && new Date(selectedDay + "T12:00:00").toLocaleDateString("en-GB", { day:"numeric", month:"long", year:"numeric" });
  function set(k, v) { setValues((p) => ({ ...p, [k]: v })); }

  // ── Real entity wiring ────────────────────────────────────────────────────
  // Maps each TYPE_CONFIG id to a base44 entity create call with the correct
  // schema fields (verified against /base44/entities/*.jsonc). Unknown fields
  // are silently dropped by base44 so we keep payloads tight.
  async function handleSave() {
    if (busy.current || !session.active) return;
    busy.current = true;
    setSaving(true);
    setError("");
    onSavingChange?.(true);
    const logDay = day;
    const nowISO   = new Date().toISOString();
    let savedEvent = null;
    try {
      if (fromCalendar && !validDay(selectedDay)) {
        setError("Choose a valid date in the calendar before saving.");
        return;
      }
      const user_id = await loggerOwner(session).catch(() => null);
      if (!user_id) {
        setError("Sign in to save. Your draft is still here.");
        return;
      }

      switch (type.id) {
        case "task": {
          const cat = (values.list || "Personal").toLowerCase();
          const category = ["work", "personal", "wellness", "social"].includes(cat) ? cat
            : (cat === "health" ? "wellness" : "personal");
          await confirmWrite(session, "PersonalTasks", {
            user_id, date: values.due?.slice(0, 10) || logDay, time: values.due?.slice(11, 16) || "", title: values.name.trim(),
            category, completed: false, notes: values.notes || "",
            created_at: nowISO, updated_at: nowISO,
          }, ["date", "title"]);
          break;
        }
        case "habit": {
          const name = values.name || "Habit";
          await confirmWrite(session, "HabitLogs", {
            user_id, date: logDay,
            habit_type: name, habit_name: name,
            habit_category: "other",
            completed: false, is_completed: false,
            created_at: nowISO, updated_at: nowISO,
          }, ["date", "habit_type"]);
          break;
        }
        case "med": {
          if (values.reminder) {
            setError("This log can’t set reminders. Switch Reminder off to save your entry.");
            return;
          }
          if (!["Taken", "Not taken"].includes(values.status)) throw new Error("Choose a medication status");
          await confirmWrite(session, "MedicationLogs", {
            user_id, date: logDay, item_name: values.name.trim(),
            dose: values.dose?.val?.trim() ? [values.dose.val.trim(), values.dose.unit].join(" ") : "",
            taken: values.status === "Taken",
            notes: [values.time, values.freq, values.phaseSpec ? "Phase-specific" : ""].filter(Boolean).join(" · "),
            created_at: nowISO, updated_at: nowISO,
          }, ["date", "item_name", "dose", "taken"]);
          break;
        }
        case "meal": {
          // Match the Nourish card pipeline: immediate write + background
          // analyzeMeal + ai_analysis update + NutritionInsight side row.
          const LABEL_TO_ID = { Morning: "breakfast", Midday: "lunch", Evening: "dinner", Snack: "snack" };
          const meal_type = LABEL_TO_ID[values.kind] || inferMealTypeFromTime();
          const portion_size = (values.portion_size || "Medium").toLowerCase();
          const raw_text = (values.raw_text || "").trim();
          if (!raw_text) throw new Error("Missing meal");

          // Resolve cycle phase from UserProfile (same inline derivation).
          let cyclePhase = null;
          try {
            const profiles = await withTimeout(base44.entities.UserProfile.filter({ user_id }));
            const p = profiles?.find(row => row.user_id === user_id);
            if (p?.last_period_start_date) {
              const cycleLen = p.cycle_avg_length || 28;
              const periodLen = p.period_length || 5;
              const date = selectedDay ? new Date(selectedDay + "T12:00:00Z").getTime() : Date.now();
              const daysSince = Math.floor((date - new Date(p.last_period_start_date).getTime()) / 86_400_000);
              const dayOfCycle = (daysSince % cycleLen) + 1;
              cyclePhase = dayOfCycle <= periodLen ? "menstrual"
                : dayOfCycle <= Math.round(cycleLen * 0.4)  ? "follicular"
                : dayOfCycle <= Math.round(cycleLen * 0.55) ? "ovulatory"
                : "luteal";
            }
          } catch { /* silent */ }

          // 1. Immediate write.
          await loggerOwner(session);
          const log = await confirmWrite(session, "MealLog", {
            user_id, logged_at: nowISO, day_key: logDay,
            meal_type, method: "text",
            raw_text, portion_size,
            cycle_phase_at_log: cyclePhase,
          }, ["day_key", "raw_text", "meal_type", "portion_size"]);

          // 2. Background analyzeMeal — never blocks close.
          (async () => {
            try {
              let excluded = [];
              try {
                const recent = await base44.entities.MealLog
                  .filter({ user_id }, "-created_date", 7);
                excluded = (recent || []).filter(m => m.user_id === user_id)
                  .flatMap(m => {
                    const a = readAiAnalysis(m);
                    const list = [...(a?.smart_swaps || [])];
                    if (a?.insight?.smart_swap) list.push(a.insight.smart_swap);
                    return list;
                  })
                  .filter(Boolean).map(s => String(s).trim().toLowerCase());
              } catch { /* ignore */ }

              const phasePromptAppend = cyclePhase
                ? ` The user is currently in their ${cyclePhase} phase.` : "";
              const shortInput = raw_text.length <= 8;
              await checkAccount(user_id);
              const response = await base44.functions.invoke("analyzeMeal", {
                raw_text,
                wellness_goal: "general wellness",
                prompt_append: phasePromptAppend,
                short_input: shortInput,
                meal_log_id: log.id,
                cycle_phase: cyclePhase,
                excluded_swaps: excluded,
              });
              const res = response?.data || response;
              if (!res || typeof res !== "object") return;
              if (!(res.summary || res.nutritional_summary || res.items)) return;

              const structured = { ...res, summary: res.summary || res.nutritional_summary };
              delete structured.nutritional_summary;

              // Zero-fallback macro recompute.
              const s = structured.summary || {};
              const zeroish = !(s.calories || s.protein_g || s.carbs_g || s.fat_g);
              if (zeroish && (structured.items || []).length > 0) {
                const summed = structured.items.reduce((acc, it) => ({
                  calories:  acc.calories  + (Number(it.calories)  || 0),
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

              if (Array.isArray(structured.smart_swaps)) {
                structured.smart_swaps = structured.smart_swaps.filter(
                  sw => sw && !excluded.includes(String(sw).trim().toLowerCase())
                );
              }
              if (structured.insight?.smart_swap
                  && excluded.includes(String(structured.insight.smart_swap).trim().toLowerCase())) {
                structured.insight = { ...structured.insight, smart_swap: null };
              }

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

              const updatePayload = { ai_analysis: structured };
              if (overall != null) updatePayload.meal_score = overall;
              await checkAccount(user_id);
              await base44.entities.MealLog.update(log.id, updatePayload);

              if (structured.insight) {
                const { headline, wellness_impact, action_items, smart_swap, confidence, tone_safety_note } = structured.insight;
                await checkAccount(user_id);
                await base44.entities.NutritionInsight.create({
                  user_id, meal_log_id: log.id, day_key: logDay,
                  meal_description: raw_text, wellness_goal: "general wellness",
                  headline, wellness_impact, action_items, smart_swap,
                  confidence: confidence || "medium", tone_safety_note, user_feedback: "none",
                }).catch(() => {});
              }
            } catch { /* silent */ }
          })();
          break;
        }
        case "event": {
          const duration = { "15m": 15, "30m": 30, "1h": 60, "90m": 90, "2h": 120, "All day": 1440 }[values.dur] || 30;
          const details = [values.loc, values.notes].filter(Boolean).join(" · ");
          // The Planner stores the block type and length in notes on the current schema.
          const notes = fromCalendar ? [plannerBlockPatch({ type: "event", duration }).notes, details].filter(Boolean).join(";") : details;
          const payload = {
            user_id, date: values.date || logDay,
            time: values.start || "09:00", title: values.name.trim(),
            category: "personal", repeat: "once",
            notes,
            is_completed: false, created_at: nowISO, updated_at: nowISO,
          };
          savedEvent = await confirmWrite(session, "PlannerItems", payload, ["date", "time", "title", "notes"]);
          break;
        }
        case "hydration": {
          const opt = values.amount || "1 glass (250ml)";
          const m = String(opt).match(/(\d+)\s*ml/i) || String(opt).match(/(\d+)\s*L/i);
          let amount_ml = 250;
          if (m) amount_ml = /L/i.test(opt) ? Number(m[1]) * 1000 : Number(m[1]);
          else if (/^2\b/.test(opt)) amount_ml = 500;
          await confirmWrite(session, "HydrationLog", {
            user_id, day_key: logDay, amount_ml,
            logged_at: nowISO, source: "manual",
          }, ["day_key", "amount_ml"]);
          break;
        }
        case "note": {
          if (values.priv) {
            setError("Private notes can’t be excluded from exports here. Your draft is still here.");
            return;
          }
          await confirmWrite(session, "JournalEntries", {
            user_id, session_date: logDay,
            text: values.text || "",
            tags: values.mood ? [String(values.mood).toLowerCase()] : ["note"],
            prompt: "Quick note",
          }, ["session_date", "text"]);
          break;
        }
        case "checkin": {
          const existing = await withTimeout(base44.entities.DailyCheckins.filter(
            { user_id, date: logDay }, "-updated_at", 1,
          ));
          if (!Array.isArray(existing) || existing.length > 1 ||
              existing.some(row => !row?.id || row.user_id !== user_id || row.date !== logDay)) {
            throw new Error("Unknown check-in");
          }
          const row = existing[0];
          const patch = { user_id, date: logDay, updated_at: nowISO };
          if (values.mood != null) patch.mood = Number(values.mood);
          if (values.energy != null) patch.energy = Number(values.energy);
          if (values.sleep != null && values.sleep !== "") patch.sleep_hours = Number(values.sleep);
          if (values.notes?.trim()) patch.notes = values.notes;
          const fields = Object.keys(patch).filter(field => field !== "updated_at");
          if (fields.length <= 2) throw new Error("No check-in values");
          await loggerOwner(session);
          await confirmWrite(session, "DailyCheckins", patch, fields, { id: row?.id });
          break;
        }
        case "symptom": {
          const list = Array.isArray(values.list) ? values.list : [];
          if (!list.length) throw new Error("Missing symptoms");
          for (const sym of list) {
            if (savedSteps.current.has(sym)) continue;
            await confirmWrite(session, "SymptomLogs", {
              user_id, date: logDay, symptom_type: sym, severity: Number(values.sev ?? 1),
              notes: values.notes || "", created_at: nowISO, updated_at: nowISO,
            }, ["date", "symptom_type", "severity", "notes"], { key: sym });
            savedSteps.current.add(sym);
          }
          break;
        }
        case "ritual": {
          // Build a HabitLogs row per item in the ritual list, tagged by
          // the ritual's chosen time of day. Uses the canonical shape:
          // habit_type + habit_name mirror, completed + is_completed mirror.
          const items = (values.items || []).map(step => step.trim()).filter(Boolean);
          if (!items.length) throw new Error("Empty ritual");
          const time = (values.time || "").toLowerCase();
          const time_of_day = ["morning", "afternoon", "evening"].includes(time) ? time : undefined;
          for (const [index, name] of items.entries()) {
            if (savedSteps.current.has(index)) continue;
            const payload = {
              user_id, date: logDay, habit_type: name, habit_name: name, habit_category: "mindfulness",
              completed: false, is_completed: false, created_at: nowISO, updated_at: nowISO,
            };
            if (time_of_day) payload.time_of_day = time_of_day;
            await confirmWrite(session, "HabitLogs", payload, ["date", "habit_type"], { key: index });
            savedSteps.current.add(index);
          }
          break;
        }
        default:
          throw new Error("Unknown entry");
      }
    } catch {
      if (!session.active) return;
      const label = type.id === "symptom" ? "symptoms" : "steps";
      setError(savedSteps.current.size
        ? "Some " + label + " were saved. Try again to save the remaining ones."
        : "We couldn’t confirm the save. Your draft is still here. Try again.");
      return;
    } finally {
      busy.current = false;
      if (session.active) {
        setSaving(false);
        onSavingChange?.(false);
      }
    }
    if (session.active) onSaved(savedEvent);
  }

  const valid = useMemo(() => {
    if (type.id === "ritual" && !values.items?.some(item => item.trim())) return false;
    if (type.id === "checkin" && !values.mood && !values.energy && !values.notes?.trim() &&
        (values.sleep == null || values.sleep === "")) return false;
    if (type.id === "checkin" && values.sleep && (!Number.isFinite(Number(values.sleep)) ||
        Number(values.sleep) < 0 || Number(values.sleep) > 24)) return false;
    if (isEvent && ctx && (!validDay(values.date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(values.start || ""))) return false;
    return (config.fields || []).every((f) => {
      if (!f.required) return true;
      const v = values[f.key];
      if (Array.isArray(v)) return v.length > 0;
      if (typeof v === "string") return v.trim().length > 0;
      return v != null && v !== "";
    });
  }, [config, values, isEvent, ctx, type.id]);

  // Meal type gets a special render path that mirrors the NourishCard meal
  // logger pixel-for-pixel: textarea + meal-type pill row + portion pill row +
  // full-width espresso "Log meal" button. The generic Field renderer can't
  // match Nourish's exact chip styling (gold-tint active state for portion,
  // espresso-fill for meal type, button-style instead of cancel/save row).
  // V3 Task 1 + 3f: TODAY macro bar + DRINKS chip row inlined below.
  if (type.id === "meal") {
    const KINDS = ["Morning", "Midday", "Evening", "Snack"];
    const PORTIONS = ["Small", "Medium", "Large"];
    const rawText = (values.raw_text || "").trim();
    const canSave = rawText.length > 0 && !saving;
    return (
      <div style={formShell}>
        <div style={formTypeRow}>
          <span style={{ ...iconChip, background: `${type.tone}1F`, color: type.tone, width: 36, height: 36 }}>
            <type.Icon size={16} />
          </span>
          <h2 style={formTitle}>Log a meal{dayLabel && ` · ${dayLabel}`}</h2>
        </div>

        {/* V3 Task 1: TODAY macro summary bar — KCAL / PROTEIN / CARBS /
            DRINKS. Mirrors the Nourish tab's live totals so the Add-tab
            meal form has feature parity. */}
        <MealMacroBar dayKey={day} session={session} />

        <textarea
          disabled={saving || session.requests.size > 0}
          value={values.raw_text || ""}
          onChange={(e) => set("raw_text", e.target.value)}
          placeholder="What did you eat? Describe naturally…"
          rows={2}
          style={{
            width: "100%", boxSizing: "border-box",
            padding: "8px 12px", borderRadius: 10, minHeight: 56,
            border: `1.5px solid rgba(58,44,26,0.15)`, background: C.paperHi,
            fontSize: 13, color: C.espresso, outline: "none",
            resize: "vertical", fontFamily: "inherit",
          }}
        />

        <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
          {KINDS.map((k) => {
            const on = (values.kind || "") === k;
            return (
              <button key={k} disabled={saving || session.requests.size > 0} onClick={() => set("kind", k)} style={{
                display: "inline-flex", alignItems: "center",
                padding: "6px 12px", borderRadius: 9999,
                border: `1px solid ${on ? C.espresso : "rgba(58,44,26,0.15)"}`,
                background: on ? C.espresso : C.paperHi,
                color: on ? C.cream : C.muted,
                fontSize: 11.5, fontWeight: 600, cursor: "pointer",
              }}>{k}</button>
            );
          })}
        </div>

        <div style={{ display: "flex", gap: 6 }}>
          {PORTIONS.map((p) => {
            const on = (values.portion_size || "Medium") === p;
            return (
              <button key={p} disabled={saving || session.requests.size > 0} onClick={() => set("portion_size", p)} style={{
                flex: 1, padding: "6px 10px", borderRadius: 14, minHeight: 32,
                border: `1.5px solid ${on ? C.gold : "rgba(58,44,26,0.15)"}`,
                background: on ? `${C.gold}22` : C.paperHi,
                color: C.espresso, fontSize: 12, fontWeight: 600, cursor: "pointer",
              }}>{p}</button>
            );
          })}
        </div>

        {error && <p ref={errorRef} role="alert" tabIndex={-1}>{error}</p>}
        <button onClick={handleSave} disabled={!canSave} style={{
          width: "100%", padding: "10px 18px", borderRadius: 10, border: "none",
          background: canSave ? C.espresso : "rgba(58,44,26,0.20)",
          color: C.cream, fontWeight: 700, fontSize: 13,
          cursor: canSave ? "pointer" : "not-allowed",
          minHeight: 40,
          display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8,
        }}>
          {saving ? (fromCalendar ? "Saving…" : "Analysing…") : "Log meal"}
        </button>

        {/* V3 Task 1 + Task 3f: DRINKS row — one-tap log + +1 toast animation. */}
        <DrinkChipsRow dayKey={day} ownerId={ownerId} />
        {fromCalendar && <button onClick={onCancel} disabled={saving} style={cancelBtn}>Cancel</button>}
      </div>
    );
  }

  return (
    <div style={formShell}>
      <div style={formTypeRow}>
        <span style={{ ...iconChip, background: `${type.tone}1F`, color: type.tone, width: 36, height: 36 }}>
          <type.Icon size={16} />
        </span>
        <h2 style={formTitle}>{config.title}{!isEvent && dayLabel && ` · ${dayLabel}`}</h2>
      </div>
      {type.id === "med" && <p>Record what happened. Time, frequency and phase are notes only.</p>}
      <fieldset disabled={saving || session.requests.size > 0} style={{ ...fieldList, border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        {config.fields.map((f) => (
          <Field key={f.key} field={f} value={values[f.key]} onChange={(v) => set(f.key, v)} />
        ))}
      </fieldset>
      {error && <p ref={errorRef} role="alert" tabIndex={-1}>{error}</p>}
      <div style={formFootRow}>
        <button onClick={onCancel} disabled={saving} style={cancelBtn}>Cancel</button>
        <button onClick={handleSave} disabled={!valid || saving} style={{
          ...saveBtn,
          opacity: valid ? 1 : 0.4,
          cursor: valid ? "pointer" : "not-allowed",
        }}>{saving ? "Saving…" : "Save"}</button>
      </div>
    </div>
  );
}

// ─── Field renderers ────────────────────────────────────────────────────────
function Field({ field, value, onChange }) {
  return (
    <div style={fieldWrap}>
      <span style={fieldLabel}>
        {field.label}
        {field.optional && <span style={fieldOptional}> · optional</span>}
        {field.required && <span style={fieldRequired}> *</span>}
      </span>
      {field.sub && <span style={fieldSub}>{field.sub}</span>}
      {renderField(field, value, onChange)}
    </div>
  );
}

function renderField(field, value, onChange) {
  switch (field.type) {
    case "text":
      return (
        <input type="text" aria-label={field.label} value={value || ""} onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder || ""} style={inputStyle} />
      );
    case "textarea":
      return (
        <textarea value={value || ""} onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder || ""} rows={3} style={{ ...inputStyle, resize: "vertical" }} />
      );
    case "number":
      return (
        <div style={inputUnitRow}>
          <input type="number" value={value ?? ""} onChange={(e) => onChange(e.target.value)}
            placeholder="0" step={field.step || 1} style={inputStyle} />
          {field.unit && <span style={inputUnit}>{field.unit}</span>}
        </div>
      );
    case "text-unit": {
      const v = value || { val: "", unit: field.units?.[0] || "" };
      return (
        <div style={inputUnitRow}>
          <input type="text" value={v.val} onChange={(e) => onChange({ ...v, val: e.target.value })}
            placeholder="Dose" style={{ ...inputStyle, flex: 2 }} />
          <select value={v.unit} onChange={(e) => onChange({ ...v, unit: e.target.value })}
            style={{ ...inputStyle, flex: 1 }}>
            {(field.units || []).map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </div>
      );
    }
    case "chips": {
      const multi = !!field.multi;
      const current = multi ? (value || []) : value;
      function toggle(opt) {
        if (multi) {
          const set = new Set(current);
          if (set.has(opt)) set.delete(opt); else set.add(opt);
          onChange(Array.from(set));
        } else {
          onChange(current === opt ? null : opt);
        }
      }
      return (
        <div style={chipRow}>
          {field.options.map((opt) => {
            const on = multi ? current.includes(opt) : current === opt;
            return (
              <button key={opt} aria-pressed={on} onClick={() => toggle(opt)} style={{
                ...chip,
                background: on ? C.espresso : C.paperHi,
                color: on ? C.cream : C.muted,
                borderColor: on ? C.espresso : "rgba(58,44,26,0.15)",
              }}>{opt}</button>
            );
          })}
        </div>
      );
    }
    case "chip-grid":
      // Same logic as chips but laid out in a denser wrap.
      return renderField({ ...field, type: "chips", multi: true }, value, onChange);
    case "date":
      return <input type="date" aria-label={field.label} value={value || ""} onChange={(e) => onChange(e.target.value)} style={inputStyle} />;
    case "time":
      return <input type="time" aria-label={field.label} value={value || ""} onChange={(e) => onChange(e.target.value)} style={inputStyle} />;
    case "datetime":
      return <input type="datetime-local" value={value || ""} onChange={(e) => onChange(e.target.value)} style={inputStyle} />;
    case "toggle":
      return (
        <label style={toggleRow}>
          <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)}
            style={{ accentColor: C.sage }} />
          <span style={toggleText}>{value ? "On" : "Off"}</span>
        </label>
      );
    case "toggle+time": {
      const v = value || { on: false, time: "" };
      return (
        <div style={{ display: "flex", gap: 8 }}>
          <label style={{ ...toggleRow, flex: 1 }}>
            <input type="checkbox" checked={!!v.on} onChange={(e) => onChange({ ...v, on: e.target.checked })}
              style={{ accentColor: C.sage }} />
            <span style={toggleText}>{v.on ? "On" : "Off"}</span>
          </label>
          {v.on && (
            <input type="time" value={v.time} onChange={(e) => onChange({ ...v, time: e.target.value })}
              style={{ ...inputStyle, flex: 1 }} />
          )}
        </div>
      );
    }
    case "stepper": {
      const opts = field.options || [];
      const idx = opts.indexOf(value || field.default || opts[0]);
      return (
        <div style={stepperRow}>
          <button onClick={() => onChange(opts[Math.max(0, idx - 1)])} style={stepBtn}>−</button>
          <span style={stepValue}>{opts[Math.max(0, idx)] || opts[0]}</span>
          <button onClick={() => onChange(opts[Math.min(opts.length - 1, idx + 1)])} style={stepBtn}>+</button>
        </div>
      );
    }
    case "face-scale": {
      const faces = [
        { Icon: Frown,  tone: C.rose,   label: "Low" },
        { Icon: Frown,  tone: C.blush,  label: "Off" },
        { Icon: Meh,    tone: C.muted,  label: "OK" },
        { Icon: Smile,  tone: C.sage,   label: "Good" },
        { Icon: Smile,  tone: C.gold,   label: "Buoyant" },
      ];
      return (
        <div style={faceRow}>
          {faces.map((f, i) => (
            <button key={i} onClick={() => onChange(i + 1)} style={{
              ...faceBtn,
              background: value === (i + 1) ? `${f.tone}33` : "transparent",
              borderColor: value === (i + 1) ? f.tone : "rgba(58,44,26,0.10)",
            }}>
              <f.Icon size={22} style={{ color: f.tone }} fill={value === (i + 1) ? `${f.tone}40` : "none"} />
              <span style={faceLabel}>{f.label}</span>
            </button>
          ))}
        </div>
      );
    }
    case "bar-scale": {
      const min = field.min || 1, max = field.max || 5;
      return (
        <div style={barRow}>
          {Array.from({ length: max - min + 1 }, (_, i) => i + min).map((n) => (
            <button key={n} onClick={() => onChange(n)} style={{
              ...barBtn,
              background: n <= (value || 0) ? C.gold : "rgba(58,44,26,0.10)",
              height: 10 + n * 4,
            }} aria-label={`${n} of ${max}`} />
          ))}
          {value && <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, color: C.espresso }}>{value}/{max}</span>}
        </div>
      );
    }
    case "slider": {
      const min = field.min || 1, max = field.max || 5;
      const labels = field.labels || [];
      return (
        <div>
          <input type="range" min={min} max={max} value={value || min}
            onChange={(e) => onChange(Number(e.target.value))} style={sliderStyle} />
          <div style={sliderLabels}>
            {Array.from({ length: max - min + 1 }, (_, i) => (
              <span key={i} style={{
                fontSize: 9, color: C.muted, fontWeight: (i + min) === value ? 700 : 500,
              }}>{labels[i] || (i + min)}</span>
            ))}
          </div>
        </div>
      );
    }
    case "list": {
      const items = value || [""];
      function setItem(i, v) {
        const next = items.slice();
        next[i] = v;
        onChange(next);
      }
      function addItem() {
        if (items.length >= (field.max || 8)) return;
        onChange([...items, ""]);
      }
      function removeItem(i) {
        if (items.length <= 1) return;
        onChange(items.filter((_, j) => j !== i));
      }
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {items.map((it, i) => (
            <div key={i} style={listRow}>
              <input type="text" value={it} onChange={(e) => setItem(i, e.target.value)}
                placeholder={field.placeholder || ""} style={{ ...inputStyle, flex: 1 }} />
              {items.length > 1 && (
                <button onClick={() => removeItem(i)} style={iconBtnSmall} aria-label="Remove"><X size={12} /></button>
              )}
            </div>
          ))}
          {items.length < (field.max || 8) && (
            <button onClick={addItem} style={addListBtn}>
              <Plus size={11} /> Add item
            </button>
          )}
        </div>
      );
    }
    default:
      return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────────────────────
const fabStyle = {
  position: "fixed", right: 20,
  bottom: "var(--fw-nav-h)",
  width: 56, height: 56, borderRadius: 9999,
  background: C.gold, color: C.cream,
  border: "none", cursor: "pointer",
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  boxShadow: "0 4px 16px rgba(212,175,55,0.40)",
  zIndex: 9000,
  };
const backdrop = {
  position: "fixed", inset: 0, zIndex: 9500,
  background: "rgba(58,44,26,0.50)",
  display: "flex", alignItems: "flex-end", justifyContent: "center",
};
const sheet = {
  width: "100%", maxWidth: 760,
  background: C.cream,
  borderRadius: "22px 22px 0 0",
  padding: "16px 18px max(22px, env(safe-area-inset-bottom))",
  maxHeight: "90vh",
  overflowY: "auto",
  boxShadow: "0 -8px 32px rgba(58,44,26,0.20)",
};
const head = {
  display: "grid", gridTemplateColumns: "auto 1fr auto",
  alignItems: "center", gap: 8, marginBottom: 12,
};
const iconBtn = {
  width: 28, height: 28, borderRadius: 9999,
  background: C.paperHi, border: "1px solid rgba(58,44,26,0.12)",
  color: C.muted,
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  cursor: "pointer", padding: 0,
};
const iconBtnSmall = {
  width: 26, height: 26, borderRadius: 9999,
  background: "transparent", border: "1px solid rgba(58,44,26,0.15)",
  color: C.muted,
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  cursor: "pointer", padding: 0, flexShrink: 0,
};
const kicker = {
  fontSize: 10, letterSpacing: "0.18em", textTransform: "uppercase",
  color: C.muted, fontWeight: 700,
};

// Type grid
const addGrid = {
  display: "grid", gridTemplateColumns: "1fr 1.2fr",
  gap: 14, alignItems: "start",
};
const voicePane = {
  display: "flex", flexDirection: "column", alignItems: "center",
  padding: 16, borderRadius: 14,
  background: C.paperHi, border: `1px solid ${C.gold}33`,
  textAlign: "center", gap: 6,
};
const voiceMicWrap = {
  width: 84, height: 84, borderRadius: 9999,
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  cursor: "pointer",
};
const voiceTitle = {
  fontSize: 17, fontWeight: 500, color: C.espresso, margin: "8px 0 0",
};
const voiceSub = { fontSize: 12, color: C.muted, margin: "4px 0 0" };
const manualPane = { display: "flex", flexDirection: "column", gap: 8 };
const manualGrid = {
  display: "grid", gridTemplateColumns: "repeat(2, 1fr)",
  gap: 6, marginTop: 4,
};
const manualCard = {
  display: "flex", alignItems: "center", gap: 8,
  padding: 10, borderRadius: 12,
  background: C.paperHi, border: "1px solid rgba(58,44,26,0.10)",
  cursor: "pointer", fontFamily: "inherit",
};
const iconChip = {
  width: 28, height: 28, borderRadius: 9,
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  flexShrink: 0,
};
const manualLabel = { fontSize: 12.5, fontWeight: 700, color: C.espresso, lineHeight: 1.1 };
const manualSub = { fontSize: 10, color: C.muted, marginTop: 2, lineHeight: 1.3 };

// Detail form
const formShell = { display: "flex", flexDirection: "column", gap: 14 };
const formTypeRow = { display: "flex", alignItems: "center", gap: 10 };
const formTitle = {
  fontSize: 24, fontWeight: 500, color: C.espresso,
  margin: 0, letterSpacing: "-0.01em", lineHeight: 1.15,
};
const fieldList = { display: "flex", flexDirection: "column", gap: 12 };
const fieldWrap = { display: "flex", flexDirection: "column", gap: 5 };
const fieldLabel = {
  fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase",
  color: C.muted, fontWeight: 700,
};
const fieldOptional = { fontStyle: "italic", textTransform: "none", letterSpacing: "0.02em", color: C.muted };
const fieldRequired = { color: C.rose };
const fieldSub = { fontSize: 11, color: C.muted, fontStyle: "italic", marginTop: -2 };
const inputStyle = {
  width: "100%", padding: "10px 12px",
  borderRadius: 10, background: C.paperHi,
  border: "1px solid rgba(58,44,26,0.15)",
  fontSize: 14, color: C.espresso, outline: "none",
  boxSizing: "border-box",
};
const inputUnitRow = { display: "flex", gap: 8, alignItems: "center" };
const inputUnit = {
  fontSize: 12, fontWeight: 700, color: C.muted, letterSpacing: "0.04em",
};
const chipRow = { display: "flex", flexWrap: "wrap", gap: 5 };
const chip = {
  display: "inline-flex", alignItems: "center",
  padding: "6px 12px", borderRadius: 9999,
  border: "1px solid",
  fontSize: 11.5, fontWeight: 600, cursor: "pointer",
};
const toggleRow = {
  display: "inline-flex", alignItems: "center", gap: 8,
  padding: "10px 12px", borderRadius: 10,
  background: C.paperHi, border: "1px solid rgba(58,44,26,0.15)",
  cursor: "pointer", width: "fit-content",
};
const toggleText = { fontSize: 12, fontWeight: 700, color: C.espresso };
const stepperRow = {
  display: "flex", alignItems: "center", gap: 8,
  padding: "8px 12px", borderRadius: 10,
  background: C.paperHi, border: "1px solid rgba(58,44,26,0.15)",
};
const stepBtn = {
  width: 32, height: 32, borderRadius: 9999,
  background: C.cream, border: "1px solid rgba(58,44,26,0.15)",
  color: C.espresso, fontSize: 18, fontWeight: 700, cursor: "pointer",
  flexShrink: 0,
};
const stepValue = {
  flex: 1, textAlign: "center",
  fontSize: 15, fontWeight: 500, color: C.espresso,
};
const faceRow = { display: "flex", gap: 6 };
const faceBtn = {
  flex: 1, display: "flex", flexDirection: "column",
  alignItems: "center", gap: 3,
  padding: "8px 4px", borderRadius: 12,
  border: "1px solid", background: "transparent",
  cursor: "pointer", fontFamily: "inherit",
};
const faceLabel = {
  fontSize: 9, fontWeight: 700, letterSpacing: "0.06em", color: C.muted,
};
const barRow = { display: "flex", alignItems: "flex-end", gap: 4 };
const barBtn = {
  flex: 1, borderRadius: 4, border: "none", padding: 0, cursor: "pointer",
};
const sliderStyle = {
  width: "100%", accentColor: C.gold,
};
const sliderLabels = {
  display: "flex", justifyContent: "space-between", marginTop: 4,
};
const listRow = { display: "flex", gap: 6, alignItems: "center" };
const addListBtn = {
  alignSelf: "flex-start", marginTop: 2,
  display: "inline-flex", alignItems: "center", gap: 4,
  padding: "6px 12px", borderRadius: 9999,
  background: C.paperHi, border: "1px dashed rgba(58,44,26,0.25)",
  color: C.espresso, fontSize: 11, fontWeight: 700, cursor: "pointer",
};

const formFootRow = {
  display: "flex", gap: 8, marginTop: 8, paddingTop: 12,
  borderTop: "1px solid rgba(58,44,26,0.10)",
};
const cancelBtn = {
  padding: "10px 16px", borderRadius: 9999,
  background: "transparent", color: C.muted,
  border: "1px solid rgba(58,44,26,0.18)",
  fontSize: 12, fontWeight: 700, letterSpacing: "0.04em",
  cursor: "pointer",
};
const saveBtn = {
  flex: 1, padding: "12px 18px", borderRadius: 9999,
  background: C.espresso, color: C.cream, border: "1px solid " + C.espresso,
  fontSize: 13, fontWeight: 700, letterSpacing: "0.04em",
};

// ─── V3 Task 1: TODAY macro summary bar ─────────────────────────────────────
// Compact KCAL / PROTEIN / CARBS / DRINKS counter row. Loads today's MealLog
// + DrinkLog rows on mount and exposes a window-level "femwell:meal-logged"
// CustomEvent to nudge refresh from sibling components. Read-only display.
function MealMacroBar({ dayKey, session }) {
  const [stats, setStats] = useState({ kcal: null, protein: null, carbs: null, drinks: null });
  const loadStats = useMemo(() => async () => {
    try {
      const owner = await loggerOwner(session);
      const day = dayKey;
      const [meals, drinks] = await Promise.all([
        withTimeout(base44.entities.MealLog.filter({ user_id: owner, day_key: day })),
        withTimeout(base44.entities.DrinkLog.filter({ user_id: owner, day_key: day })),
      ]);
      await loggerOwner(session);
      if (![meals, drinks].every(rows => Array.isArray(rows) &&
          rows.every(row => row.user_id === owner && row.day_key === day))) return;
      const sum = (meals || []).reduce((a, m) => {
        const ai = m?.ai_analysis?.summary || m?.ai_analysis?.nutritional_summary || {};
        return {
          kcal:    a.kcal    + (Number(ai.calories)   || 0),
          protein: a.protein + (Number(ai.protein_g)  || 0),
          carbs:   a.carbs   + (Number(ai.carbs_g)    || 0),
        };
      }, { kcal: 0, protein: 0, carbs: 0 });
      sum.kcal    += (drinks || []).reduce((a, d) => a + (Number(d?.calories) || 0), 0);
      const drinkCount = (drinks || []).length;
      setStats({
        kcal:    Math.round(sum.kcal),
        protein: Math.round(sum.protein),
        carbs:   Math.round(sum.carbs),
        drinks:  drinkCount,
      });
    } catch { /* silent */ }
  }, [dayKey, session]);
  useEffect(() => {
    loadStats();
    const onLogged = () => loadStats();
    window.addEventListener("femwell:meal-logged", onLogged);
    return () => window.removeEventListener("femwell:meal-logged", onLogged);
  }, [loadStats]);
  const Pill = ({ label, value, unit }) => (
    <div style={{
      flex: 1, minWidth: 0, padding: "6px 8px", borderRadius: 10,
      background: C.paperHi, border: "1px solid rgba(58,44,26,0.12)",
      textAlign: "center",
    }}>
      <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: "0.12em",
        textTransform: "uppercase", color: C.muted }}>{label}</div>
      <div style={{ fontSize: 13, fontWeight: 700, color: C.espresso, marginTop: 2 }}>
        {value == null ? "—" : `${value}${unit || ""}`}
      </div>
    </div>
  );
  return (
    <div style={{ display: "flex", gap: 6, marginBottom: 2 }} aria-label={dayKey ? `Nutrition summary for ${dayKey}` : "Today's nutrition summary"}>
      <Pill label="Kcal" value={stats.kcal} />
      <Pill label="Protein" value={stats.protein} unit="g" />
      <Pill label="Carbs" value={stats.carbs} unit="g" />
      <Pill label="Drinks" value={stats.drinks} />
    </div>
  );
}

// ─── V3 Task 1 + 3f: DRINKS chip row with +1 toast animation ────────────────
// One-tap drink logging — creates a DrinkLog row with the canonical drink
// metadata from the Nourish tab (same ml + kcal pairings). On successful
// log, a "+1" badge floats up from the tapped chip for 600ms.
const QUICK_DRINKS = [
  { id: "water",      label: "Water",      ml: 250, kcal: 0,   Icon: Droplets, tone: "#60B4FA" },
  { id: "coffee",     label: "Coffee",     ml: 240, kcal: 5,   Icon: Coffee,   tone: C.espresso },
  { id: "tea",        label: "Tea",        ml: 240, kcal: 2,   Icon: Coffee,   tone: C.muted },
  { id: "soft_drink", label: "Soft drink", ml: 330, kcal: 140, Icon: Droplets, tone: C.gold },
  { id: "juice",      label: "Juice",      ml: 250, kcal: 110, Icon: Droplets, tone: C.blush },
  { id: "alcohol",    label: "Alcohol",    ml: 250, kcal: 180, Icon: Wine,     tone: C.plum },
  { id: "smoothie",   label: "Smoothie",   ml: 300, kcal: 200, Icon: Droplets, tone: C.sage },
];
function DrinkChipsRow({ dayKey, ownerId }) {
  const session = useLoggerSession(ownerId);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const busy = useRef(false);
  const [popping, setPopping] = useState({});
  async function logDrink(d) {
    if (busy.current || !session.active) return;
    busy.current = true;
    setError("");
    setPending(d.id);
    try {
      const user_id = await loggerOwner(session);
      await confirmWrite(session, "DrinkLog", {
        user_id,
        day_key: dayKey,
        drink_type: d.id,
        amount_ml: d.ml,
        calories: d.kcal,
        logged_at: new Date().toISOString(),
      }, ["day_key", "drink_type", "amount_ml"], { key: d.id });
      session.requests.delete(d.id);
      // +1 toast pop
      setPopping((p) => ({ ...p, [d.id]: true }));
      setTimeout(() => {
        if (session.active) setPopping((p) => ({ ...p, [d.id]: false }));
      }, 700);
      window.dispatchEvent(new CustomEvent("femwell:meal-logged", { detail: { ownerId: user_id } }));
    } catch {
      if (session.active) setError("Couldn’t confirm " + d.label.toLowerCase() + ". Tap again to retry.");
    } finally {
      busy.current = false;
      if (session.active) setPending("");
    }
  }
  return (
    <div style={{ marginTop: 6 }} aria-label="Quick drink log">
      <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: "0.18em",
        textTransform: "uppercase", color: C.muted, marginBottom: 6 }}>Drinks</div>
      {error && <p role="alert">{error}</p>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        <style>{`
          @keyframes femwell-drink-pop {
            0%   { transform: translate(-50%, 0) scale(0.6); opacity: 0; }
            20%  { transform: translate(-50%, -8px) scale(1); opacity: 1; }
            100% { transform: translate(-50%, -28px) scale(1); opacity: 0; }
          }
        `}</style>
        {QUICK_DRINKS.map((d) => (
          <button
            key={d.id}
            onClick={() => logDrink(d)}
            disabled={!!pending}
            aria-busy={pending === d.id}
            aria-label={`Log ${d.label}`}
            style={{
              position: "relative",
              display: "inline-flex", alignItems: "center", gap: 6,
              padding: "6px 10px", borderRadius: 9999,
              border: `1px solid ${d.tone}55`,
              background: `${d.tone}1A`,
              color: C.espresso, fontSize: 11, fontWeight: 700,
              cursor: "pointer", }}
          >
            <d.Icon size={11} style={{ color: d.tone }} />
            {d.label}
            {d.kcal > 0 && (
              <span style={{ color: C.muted, fontWeight: 500 }}>~{d.kcal}kcal</span>
            )}
            {popping[d.id] && (
              <span aria-hidden style={{
                position: "absolute",
                left: "50%", bottom: "calc(100% + 2px)",
                fontSize: 12, fontWeight: 800, color: d.tone,
                pointerEvents: "none",
                animation: "femwell-drink-pop 600ms ease-out",
              }}>+1</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
