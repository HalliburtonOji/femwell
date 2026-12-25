import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { phaseForDay } from "@/hooks/useCycleDay";
import { differenceInCalendarDays, parseISO } from "date-fns";

// Use local dates across month, year and DST boundaries. An unlogged cycle
// has no personal phase or day, including on the weekly strip.
export function plannerCycle(profile, date) {
  const start = parseISO(profile?.last_period_start_date || "");
  const elapsed = differenceInCalendarDays(parseISO(date), start);
  if (!Number.isFinite(elapsed) || elapsed < 0) return null;
  const length = Number(profile.cycle_avg_length) || 28;
  const period = Number(profile.period_length) || 5;
  const day = elapsed % length + 1;
  return { day, phase: phaseForDay(day, period, length) };
}

export async function checkPlannerOwner(userId) {
  if (!userId || (await withTimeout(base44.auth.me(), 3500, "Account"))?.id !== userId) {
    throw new Error("Account changed");
  }
}

export async function readPlannerDay(userId, date, id) {
  await checkPlannerOwner(userId);
  const rows = await withTimeout(base44.entities.PlannerItems.filter({
    user_id: userId, date, ...(id ? { id } : {}),
  }, "-created_date", id ? 2 : 200), 5000, "Planner");
  await checkPlannerOwner(userId);
  if (!Array.isArray(rows)) throw new Error("Plan unavailable");
  const owned = rows.filter(row => row?.id && row.user_id === userId && row.date === date && (!id || id === row.id));
  if (id && (rows.length !== owned.length || owned.length > 1)) throw new Error("Plan changed");
  return owned;
}

const checked = ["title", "time", "start_time", "notes", "category", "source", "ref", "repeat", "is_completed", "anchor", "is_anchor", "duration_minutes"];
const matches = (row, desired) => !!row && checked.every(field => row[field] === desired[field]);

export async function changePlannerRow(original, patch, pending, active) {
  const { user_id: userId, id, date } = original;
  const [current] = await readPlannerDay(userId, date, id);
  const expected = patch && { ...original, ...patch };
  if (!patch && !current && pending.has(id)) return null;
  if (patch && matches(current, expected)) return current;
  if (!matches(current, original) || current.updated_at !== original.updated_at || current.updated_date !== original.updated_date) {
    throw new Error("This block changed. Reload the day before trying again.");
  }
  if (!active()) throw new Error("Day changed");
  if (!patch) pending.add(id);
  await withTimeout(patch ? base44.entities.PlannerItems.update(id, patch) : base44.entities.PlannerItems.delete(id), 6000, "Planner write");
  const [verified] = await readPlannerDay(userId, date, id);
  if (patch ? !matches(verified, expected) : !!verified) throw new Error("Change not confirmed");
  pending.delete(id);
  return verified || null;
}

export async function createPlannerRow(payload, pending, active) {
  const { user_id: userId, date } = payload;
  const key = JSON.stringify([userId, date, payload.title, payload.time, payload.notes]);
  await checkPlannerOwner(userId);
  if (!active()) throw new Error("Day changed");
  return confirmCreate("PlannerItems", payload, key, pending,
    id => readPlannerDay(userId, date, id),
    row => ["title", "time", "notes", "category", "is_completed"].every(field => row[field] === payload[field]));
}

// An uncertain acknowledgement is reconciled against the original row on retry.
export async function confirmCreate(entity, payload, key, pending, read, matches) {
  const { user_id: userId } = payload;
  let attempt = pending.get(key);
  if (!attempt) {
    // A timeout cannot cancel the original POST. Keep its timestamp so a retry
    // can recover the same row even when its acknowledgement arrives late.
    attempt = { createdAt: payload.created_at };
    pending.set(key, attempt);
    const write = base44.entities[entity].create(payload).then(row => {
      if (row?.id && (!row.user_id || row.user_id === userId)) attempt.id = row.id;
    });
    try {
      await withTimeout(write, 6000, "Add to plan");
    } catch (error) {
      const status = error?.response?.status || error?.status;
      if ([400, 401, 403, 404, 422].includes(status)) pending.delete(key);
      throw error;
    }
  }
  const rows = await read(attempt.id);
  const [confirmed] = attempt.id ? rows : rows.filter(row => row.created_at === attempt.createdAt);
  if (!confirmed || !matches(confirmed)) {
    throw new Error("Plan not confirmed");
  }
  pending.delete(key);
  return confirmed;
}
