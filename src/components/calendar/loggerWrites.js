// loggerWrites — REAL base44 entity writes for the calendar-driven logger, targeting an
// explicit date (the day the user tapped). Field shapes mirror the PROVEN writers in
// UnifiedTabLogger.jsx exactly, so a calendar log is identical to a "+"-FAB log — just
// dated to the chosen day instead of always today. UnifiedTabLogger itself is untouched.
//
// A write must return a row receipt. The caller keeps the draft if acknowledgement is
// missing; swallowing a rejection would turn an unsaved health entry into a false success.
import { base44 } from "@/api/base44Client";
import { pickProfile } from "@/utils/userProfile";
import { withTimeout } from "@/utils/safeEntity";
import { getPending, pendingCount, withPendingLock } from "@/utils/pendingQueue";

const nowISO = () => new Date().toISOString();
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const validId = value => typeof value === "string" && !!value.trim() && value === value.trim();
const validDay = date => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
const failed = row => !row || row.error || (Array.isArray(row.errors) ? row.errors.length : row.errors) || row.failed || row.partial ||
  row.ok === false || row.success === false || row.confirmed === false || row.saved === false ||
  ["error", "failed", "partial"].includes(row.status) || Number(row.status) >= 400;

async function verifyOwner(owner, active) {
  if (!validId(owner) || !active()) throw new Error("Account changed during save");
  const account = await withTimeout(base44.auth.me({ fresh: true }), 5000, "Account check");
  if (!active() || failed(account) || account.id !== owner) throw new Error("Account changed during save");
}

function verifyRows(rows, owner, date) {
  if (!Array.isArray(rows) || failed(rows) || rows.length >= 100 ||
      rows.some(row => failed(row) || !validId(row.id) || row.user_id !== owner || (date && row.date !== date)) ||
      new Set(rows.map(row => row.id)).size !== rows.length) {
    throw new Error("Could not check existing entries");
  }
}

function checkDraft(attempt, owner, list) {
  const key = JSON.stringify([owner, list]);
  if (attempt.key && attempt.key !== key) throw new Error("Check the earlier save before changing this entry");
  attempt.key = key;
  attempt.saved ??= 0;
}

// A pending write can only be checked by its exact ID. Keep its original
// values (including any timestamp) through retries, never send it twice.
async function saveRow(attempt, active, entityName, label, payload, updateId) {
  const entity = base44.entities[entityName];
  const owner = payload.user_id;
  const dayField = ["date", "day_key", "session_date", "last_period_start_date"].find(key => key in payload);
  if (!validDay(payload[dayField]) || (entityName !== "PlannerItems" && payload[dayField] > todayISO())) throw new Error("Check the selected date");
  const mismatch = () => new Error(`${label} could not be read back for this account and day`);
  const unconfirmed = () => new Error(`${label} was not confirmed`);
  const pending = attempt.pending;
  if (pending && (pending.entityName !== entityName || pending.payload.user_id !== owner ||
      pending.payload[dayField] !== payload[dayField] || !validId(pending.id))) throw unconfirmed();
  await verifyOwner(owner, active);
  let row;
  if (pending) {
    payload = pending.payload;
    row = await withTimeout(entity.get(pending.id), 5000, label);
  } else {
    attempt.pending = { entityName, payload, id: updateId };
    const changes = { ...payload };
    delete changes.user_id;
    delete changes.date;
    row = await withTimeout(updateId ? entity.update(updateId, changes) : entity.create(payload), 6000, label);
    if (!validId(row?.id) || (updateId && row.id !== updateId)) throw unconfirmed();
    if (row.user_id != null && row.user_id !== owner) throw mismatch();
    attempt.pending.id = row.id;
  }
  const id = attempt.pending.id;
  const fields = Object.keys(payload).filter(key => !["created_at", "updated_at"].includes(key));
  const missing = value => fields.some(key => value[key] === undefined && payload[key] !== null &&
    !(entityName === "HabitLogs" && ["habit_name", "is_completed"].includes(key)));
  const validate = value => {
    if (failed(value) || value.id !== id || Array.isArray(value)) throw unconfirmed();
    if ((value.user_id != null && value.user_id !== owner) ||
        (value[dayField] != null && value[dayField] !== payload[dayField])) throw mismatch();
    if (fields.some(key => value[key] !== undefined && (Array.isArray(payload[key])
      ? !Array.isArray(value[key]) || JSON.stringify(value[key]) !== JSON.stringify(payload[key])
      : value[key] !== payload[key]))) {
      throw unconfirmed();
    }
  };
  validate(row);
  if (!pending && missing(row)) {
    await verifyOwner(owner, active);
    row = await withTimeout(entity.get(id), 5000, label);
    validate(row);
  }
  if (missing(row)) throw unconfirmed();
  await verifyOwner(owner, active);
  attempt.pending = null;
  return row;
}

const active = () => true;

// ── per-type writers (date = YYYY-MM-DD chosen day) ─────────────────────────────
export async function writeMealLog(user_id, date, { raw_text, meal_type = "snack", portion_size = "medium", notes = "", time }, sameOwner = active, attempt = {}) {
  const logged_at = time ? new Date(`${date}T${time}:00`).toISOString() : (date === todayISO() ? nowISO() : `${date}T12:00:00.000Z`);
  const log = await saveRow(attempt, sameOwner, "MealLog", "Meal", {
    user_id, day_key: date, logged_at,
    meal_type: String(meal_type).toLowerCase(), method: "text",
    raw_text: raw_text || "Meal", portion_size, notes,
  });
  return log;
}

export async function writeHydration(user_id, date, glasses = 1, sameOwner = active, attempt = {}) {
  const logged_at = date === todayISO() ? nowISO() : `${date}T12:00:00.000Z`;
  const rows = [];
  for (let i = 0; i < glasses; i++) {
    rows.push(await saveRow(attempt, sameOwner, "HydrationLog", "Water", { user_id, day_key: date, amount_ml: 250, logged_at, source: "manual" }));
  }
  return rows;
}

export async function writeMood(user_id, date, { mood, energy, notes }, sameOwner = active, attempt = {}) {
  const body = { user_id, date, updated_at: nowISO() };
  if (mood != null) body.mood = Number(mood);
  if (energy != null) body.energy = Number(energy);
  if (notes) body.notes = notes;
  if (!validDay(date) || date > todayISO() ||
      [body.mood, body.energy].some(value => value != null && (![1, 2, 3, 4, 5].includes(value)))) {
    throw new Error("Check the mood and date");
  }
  return withPendingLock(async () => {
    if (pendingCount(user_id) === null || getPending().some(entry => entry?.entityType === "DailyCheckins" &&
        entry.data?.user_id === user_id && entry.data.date === date)) {
      throw new Error("Check the pending check-in before saving");
    }
    await verifyOwner(user_id, sameOwner);
    const rows = await withTimeout(base44.entities.DailyCheckins.filter({ user_id, date }, "-updated_at", 2), 5000, "Mood");
    verifyRows(rows, user_id, date);
    if (rows.length > 1) throw new Error("Could not check existing entries");
    const id = rows[0]?.id;
    if (attempt.pending?.id && attempt.pending.id !== id) throw new Error("The check-in has changed");
    return saveRow(attempt, sameOwner, "DailyCheckins", "Mood", body, id);
  });
}

export async function writeSymptom(user_id, date, { symptoms = [], severity = 3, notes = "" }, sameOwner = active, attempt = {}) {
  const list = Array.isArray(symptoms) ? symptoms : [symptoms];
  const rows = [];
  if (!list.length || list.some(s => typeof s !== "string" || !s.trim())) throw new Error("Choose a symptom");
  for (const s of list) {
    rows.push(await saveRow(attempt, sameOwner, "SymptomLogs", "Symptom", {
      user_id, date, symptom_type: String(s), severity: Number(severity) || 3,
      notes, created_at: nowISO(), updated_at: nowISO(),
    }));
  }
  return rows;
}

export async function writeNote(user_id, date, { text, mood }, sameOwner = active, attempt = {}) {
  return saveRow(attempt, sameOwner, "JournalEntries", "Note", {
    user_id, session_date: date, text: text || "",
    tags: mood ? [String(mood).toLowerCase()] : ["note"], prompt: "Calendar note",
  });
}

export async function writeHabit(user_id, date, { name }, sameOwner = active, attempt = {}) {
  const n = name || "Habit";
  return saveRow(attempt, sameOwner, "HabitLogs", "Habit", {
    user_id, date, habit_type: n, habit_name: n, habit_category: "other",
    completed: false, is_completed: false, created_at: nowISO(), updated_at: nowISO(),
  });
}

export async function writeMed(user_id, date, { name, dose = "" }, sameOwner = active, attempt = {}) {
  return saveRow(attempt, sameOwner, "MedicationLogs", "Medication", {
    user_id, date, item_name: name || "Medication", dose: String(dose),
    taken: true, created_at: nowISO(), updated_at: nowISO(),
  });
}

export async function writeEvent(user_id, date, { title, time, notes = "" }, sameOwner = active, attempt = {}) {
  return saveRow(attempt, sameOwner, "PlannerItems", "Event", {
    user_id, date, time: time || "09:00", title: title || "Event",
    category: "personal", repeat: "once", notes, is_completed: false,
    created_at: nowISO(), updated_at: nowISO(),
  });
}

// A future intention is a plan, never a completed health log or a meal analysis.
export async function writePlan(user_id, date, entry, sameOwner = active, attempt = {}) {
  const names = { meal: "Meal", water: "Water", habit: "Habit", med: "Medication", event: "Event", reminder: "Reminder", task: "Task" };
  const kind = entry.type;
  if (!Object.hasOwn(names, kind)) throw new Error("This item cannot be planned ahead");
  const detail = String(entry.title || entry.raw_text || (kind === "water" ? "one glass" : names[kind])).trim();
  return saveRow(attempt, sameOwner, "PlannerItems", "Plan", {
    user_id, date, time: entry.time || "09:00", title: kind === "event" || kind === "reminder" ? detail : `${names[kind]}: ${detail}`,
    category: kind === "med" || kind === "meal" || kind === "water" ? "health" : kind === "habit" ? "wellbeing" : kind === "reminder" ? "reminder" : "personal",
    source: "calendar", repeat: "once", notes: entry.notes || "", is_completed: false,
    created_at: nowISO(), updated_at: nowISO(),
  });
}

// ── PERIOD / CYCLE (drives the calendar gradient + phase app-wide) ──────────────
// Writes a CycleEvents row (the app's period model) AND, for a period START, bumps
// UserProfile.last_period_start_date — the single anchor every phase calc reads. So a
// logged period immediately re-tints the calendar and updates phase everywhere.
export async function writePeriod(user_id, date, { type = "PeriodStart", flow = "medium" }, sameOwner = active, attempt = {}) {
  return withPendingLock(async () => {
    if (!validDay(date) || date > todayISO() || !["PeriodStart", "PeriodEnd", "Spotting"].includes(type)) {
      throw new Error("Check the period date and type");
    }
    checkDraft(attempt, user_id, { date, type, flow });
    const stampISO = nowISO();
    const payload = { user_id, date, type, created_at: stampISO, updated_at: stampISO };
    if (type !== "Spotting" && flow) payload.flow_level = flow;
    if (!attempt.event) {
      await verifyOwner(user_id, sameOwner);
      const rows = await withTimeout(base44.entities.CycleEvents.filter({ user_id, date, type }, "-created_date", 2), 5000, "Period");
      verifyRows(rows, user_id, date);
      if (rows.length > 1 || rows.some(row => row.type !== type ||
        (payload.flow_level && row.flow_level !== payload.flow_level))) {
        throw new Error("Check the existing period entry");
      }
      if (rows.length && !attempt.pending) {
        await verifyOwner(user_id, sameOwner);
        attempt.event = rows[0];
      } else {
        attempt.event = await saveRow(attempt, sameOwner, "CycleEvents", "Period", payload);
      }
    }
    const event = attempt.event;
    if (type !== "PeriodStart") return event;

    // Backfilling history must never replace the latest confirmed anchor.
    await verifyOwner(user_id, sameOwner);
    const profiles = await withTimeout(base44.entities.UserProfile.filter({ user_id }), 5000, "Cycle anchor");
    verifyRows(profiles, user_id);
    const profile = pickProfile(profiles);
    if (!profile || (attempt.profileId && attempt.profileId !== profile.id)) {
      throw new Error("Period saved, but cycle anchor could not be found");
    }
    const current = profile.last_period_start_date;
    if (current && !validDay(current)) throw new Error("Check the current cycle anchor");
    if (current && current >= date) {
      await verifyOwner(user_id, sameOwner);
      return { ...event, anchorUpdated: current === date };
    }
    attempt.profileId = profile.id;
    await saveRow(attempt, sameOwner, "UserProfile", "Cycle anchor", { user_id, last_period_start_date: date }, profile.id);
    return { ...event, anchorUpdated: true };
  });
}

export async function loadProfile(user_id) {
  const profiles = await base44.entities.UserProfile.filter({ user_id });
  verifyRows(profiles, user_id);
  return pickProfile(profiles);
}

export async function writeTask(user_id, date, { title, time_of_day = null }, sameOwner = active, attempt = {}) {
  return saveRow(attempt, sameOwner, "PersonalTasks", "Task", {
    user_id, date, title: title || "Task", category: "personal",
    completed: false, time_of_day, notes: "", created_at: nowISO(), updated_at: nowISO(),
  });
}

// Retain a confirmed prefix for this draft. A retry checks the pending row
// before continuing, including when a day contains several identical glasses.
export async function commitEntries(user_id, list, sameOwner = active, attempt = {}) {
  if (!validId(user_id) || !Array.isArray(list) || !list.length) return { saved: 0, attempted: 0, error: "Sign in before saving" };
  if (attempt.busy) return { saved: attempt.saved ?? 0, attempted: attempt.saved ?? 0, error: "Save in progress" };
  attempt.busy = true;
  try {
    if (list.some(e => !validDay(e?.date) || !e.type || (e.plan != null && typeof e.plan !== "boolean"))) {
      throw new Error("Check the selected date and entry");
    }
    checkDraft(attempt, user_id, list);
    const entries = list.flatMap(e => e.type === "symptom" && Array.isArray(e.symptoms) && e.symptoms.length > 1
      ? e.symptoms.map(value => ({ ...e, symptoms: [value] })) : [e]);
    for (const e of entries.slice(attempt.saved)) {
      const args = [sameOwner, attempt];
      const t = e.type;
      if (e.plan || e.date > todayISO()) await writePlan(user_id, e.date, e, ...args);
      else if (t === "meal") await writeMealLog(user_id, e.date, { ...e, raw_text: e.raw_text || e.title }, ...args);
      else if (t === "water") await writeHydration(user_id, e.date, 1, ...args);
      else if (t === "mood") await writeMood(user_id, e.date, { ...e, mood: e.mood ?? 3 }, ...args);
      else if (t === "symptom") await writeSymptom(user_id, e.date, { ...e, symptoms: e.symptoms || [e.title || "Symptom"] }, ...args);
      else if (t === "note") await writeNote(user_id, e.date, { ...e, text: e.text || e.title || "" }, ...args);
      else if (t === "habit") await writeHabit(user_id, e.date, { name: e.title }, ...args);
      else if (t === "med") await writeMed(user_id, e.date, { name: e.title, dose: e.dose }, ...args);
      else if (t === "event" || t === "reminder") await writeEvent(user_id, e.date, e, ...args);
      else if (t === "task") await writeTask(user_id, e.date, e, ...args);
      else throw new Error("Unsupported entry type");
      attempt.saved++;
    }
    if (!sameOwner()) throw new Error("Account changed during save");
    return { saved: attempt.saved, attempted: attempt.saved };
  } catch (error) {
    const saved = attempt.saved ?? 0;
    return { saved, attempted: saved + (attempt.pending ? 1 : 0), error: error?.message || "Save could not be confirmed" };
  } finally {
    attempt.busy = false;
  }
}

// ── month loader for the calendar dots ──────────────────────────────────────────
// Returns { "YYYY-MM-DD": [{ type, plan }] } across the recent window. Guarded; any
// entity that errors just contributes nothing (calm empty → no dots, never a crash).
export async function loadMonthEntries(user_id, onPartial) {
  if (!user_id) return {};
  const map = {};
  const add = (date, type, plan = false) => {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(String(date).slice(0, 10))) return;
    const k = String(date).slice(0, 10);
    (map[k] ||= []).push({ type, plan });
  };
  const todayS = todayISO();
  const read = async (entity, sort) => {
    try {
      const rows = await entity.filter({ user_id }, sort, 300);
      if (Array.isArray(rows) && !failed(rows)) return rows.filter(row => {
        if (!failed(row) && row.user_id === user_id) return true;
        onPartial?.();
        return false;
      });
    } catch { /* keep the other sources available */ }
    onPartial?.();
    return [];
  };
  const [meals, hydra, moods, symptoms, habits, meds, planner, cycles, notes, tasks] = await Promise.all([
    read(base44.entities.MealLog, "-day_key"),
    read(base44.entities.HydrationLog, "-day_key"),
    read(base44.entities.DailyCheckins, "-date"),
    read(base44.entities.SymptomLogs, "-date"),
    read(base44.entities.HabitLogs, "-date"),
    read(base44.entities.MedicationLogs, "-date"),
    read(base44.entities.PlannerItems, "-date"),
    read(base44.entities.CycleEvents, "-date"),
    read(base44.entities.JournalEntries, "-session_date"),
    read(base44.entities.PersonalTasks, "-date"),
  ]);
  (meals || []).forEach((m) => add(m.day_key, "meal"));
  (hydra || []).forEach((h) => add(h.day_key, "water"));
  (moods || []).forEach((c) => { if (c.mood != null) add(c.date, "mood"); });
  (symptoms || []).forEach((s) => add(s.date, "symptom"));
  (habits || []).forEach((h) => add(h.date, "habit"));
  (meds || []).forEach((m) => add(m.date, "med"));
  (planner || []).forEach((p) => {
    const kind = p.source === "calendar" ? ({ Meal: "meal", Water: "water", Medication: "med", Habit: "habit", Task: "task" })[String(p.title || "").split(":")[0]] : null;
    add(p.date, kind || "event", String(p.date).slice(0, 10) > todayS);
  });
  (cycles || []).forEach((c) => { if (c.type === "PeriodStart" || c.type === "Spotting") add(c.date, "period"); });
  (notes || []).forEach((n) => add(n.session_date, "note"));
  (tasks || []).forEach((t) => add(t.date, "task", String(t.date).slice(0, 10) > todayS));
  return map;
}
