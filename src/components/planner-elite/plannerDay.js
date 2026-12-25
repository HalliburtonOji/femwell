import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { phaseForDay } from "@/hooks/useCycleDay";
import { differenceInCalendarDays, isValid, parseISO } from "date-fns";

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

const validId = value => typeof value === "string" && !!value.trim();
const failed = value => value === false || value?.error || value?.failed || value?.partial ||
  value?.truncated || value?.has_more || value?.hasMore || value?.ok === false || value?.success === false;

function checkDay(ownerId, date) {
  if (!validId(ownerId) || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !isValid(parseISO(date))) {
    throw new Error("Day unavailable");
  }
}

function validPage(rows, size, skip) {
  return Array.isArray(rows) && !failed(rows) && rows.length <= size &&
    !(rows.length < size && rows.total > skip + rows.length) &&
    rows.every(row => validId(row?.id) && !failed(row)) &&
    new Set(rows.map(row => row.id)).size === rows.length;
}

function validBlock(row) {
  return typeof row.title === "string" && !!row.title.trim() &&
    (row.is_completed == null || typeof row.is_completed === "boolean") &&
    ["time", "start_time", "notes"].every(key => row[key] == null || typeof row[key] === "string");
}

export async function checkPlannerOwner(userId) {
  const account = await withTimeout(base44.auth.me({ fresh: true }), 3500, "Account");
  if (!validId(userId) || account?.id !== userId || failed(account)) {
    throw new Error("Account changed");
  }
}

export function scheduleTime(row) {
  for (const value of [row.start_time, row.time]) {
    const match = /^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(String(value || "").trim());
    if (match) return match[1].padStart(2, "0") + ":" + match[2] + (match[3] ? ":" + match[3] : "");
  }
  return "";
}
// The brief and Today share the same dated, ordered, complete schedule.
export async function readDaySchedule(ownerId, date, active) {
  checkDay(ownerId, date);
  const size = 50;
  const items = new Map();
  for (let skip = 0; skip < 500; skip += size) {
    if (!active()) throw new Error("Schedule closed");
    const page = await withTimeout(base44.entities.PlannerItems.filter({
      user_id: ownerId, date,
    }, "-created_date", size, skip), 6000, "Planner");
    if (!active() || !validPage(page, size, skip)) throw new Error("Incomplete schedule");
    for (const row of page) {
      if (row.user_id !== ownerId || row.date !== date || items.has(row.id) || !validBlock(row)) {
        throw new Error("Unverified schedule");
      }
      items.set(row.id, { row, time: scheduleTime(row) || "24:00" });
    }
    if (page.length < size) {
      return [...items.values()].sort((a, b) => a.time.localeCompare(b.time)).map(item => item.row);
    }
  }
  throw new Error("Incomplete schedule");
}

export const plannerPageSize = 200;

export async function readPlannerDay(userId, date, id, skip = 0, { strict = false } = {}) {
  checkDay(userId, date);
  if ((id !== undefined && !validId(id)) || !Number.isSafeInteger(skip) || skip < 0 || (id && skip)) {
    throw new Error("Plan unavailable");
  }
  await checkPlannerOwner(userId);
  const query = { user_id: userId, date, ...(id ? { id } : {}) };
  const limit = id ? 2 : plannerPageSize;
  const rows = await withTimeout(skip
    ? base44.entities.PlannerItems.filter(query, "-created_date", limit, skip)
    : base44.entities.PlannerItems.filter(query, "-created_date", limit), 5000, "Planner");
  await checkPlannerOwner(userId);
  if (!validPage(rows, limit, skip)) throw new Error("Plan unavailable");
  const owned = rows.filter(row => row.user_id === userId);
  if (owned.some(row => row.date !== date || !validBlock(row)) || (rows.length && !owned.length) ||
      (strict && owned.length !== rows.length)) {
    throw new Error("Plan unavailable");
  }
  if (id && (rows.length !== owned.length || owned.length > 1 || owned.some(row => row.id !== id))) {
    throw new Error("Plan changed");
  }
  return owned;
}

const checked = ["title", "time", "start_time", "notes", "category", "source", "ref", "repeat", "is_completed", "anchor", "is_anchor", "duration_minutes"];
const matches = (row, desired) => !!row && checked.every(field => row[field] === desired[field]);

export async function changePlannerRow(original, patch, pending, active) {
  const { user_id: userId, id, date } = original;
  if (!active() || !validId(id) || (patch && ["id", "user_id", "date"].some(key => key in patch))) {
    throw new Error("Day changed");
  }
  const [current] = await readPlannerDay(userId, date, id);
  if (!active()) throw new Error("Day changed");
  const expected = patch && { ...original, ...patch };
  const deleteKey = JSON.stringify([userId, date, id]);
  if (!patch && !current && pending.has(deleteKey)) {
    pending.delete(deleteKey);
    return null;
  }
  if (patch && matches(current, expected)) return current;
  if (!matches(current, original) || current.updated_at !== original.updated_at || current.updated_date !== original.updated_date) {
    throw new Error("This block changed. Reload the day before trying again.");
  }
  if (!patch) pending.add(deleteKey);
  const receipt = await withTimeout(patch ? base44.entities.PlannerItems.update(id, patch) : base44.entities.PlannerItems.delete(id), 6000, "Planner write");
  if (!active() || failed(receipt) || (receipt?.id != null && receipt.id !== id) ||
      (receipt?.user_id != null && receipt.user_id !== userId) || (receipt?.date != null && receipt.date !== date)) {
    throw new Error("Change not confirmed");
  }
  const [verified] = await readPlannerDay(userId, date, id);
  if (!active() || (patch ? !matches(verified, expected) : !!verified)) throw new Error("Change not confirmed");
  pending.delete(deleteKey);
  return verified || null;
}

export async function createPlannerRow(payload, pending, active) {
  const { user_id: userId, date } = payload;
  checkDay(userId, date);
  if (!active() || !validBlock(payload)) throw new Error("Day changed");
  const key = JSON.stringify([userId, date, payload.title, payload.time, payload.notes, payload.category, payload.is_completed]);
  await checkPlannerOwner(userId);
  if (!active()) throw new Error("Day changed");
  return confirmCreate("PlannerItems", payload, key, pending,
    async id => {
      if (!active()) throw new Error("Day changed");
      const rows = await readPlannerDay(userId, date, id);
      if (!active()) throw new Error("Day changed");
      return rows;
    },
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
      if (failed(row) || (row?.user_id != null && row.user_id !== userId) ||
          (entity === "PlannerItems" && row?.date != null && row.date !== payload.date)) {
        throw new Error("Save unconfirmed");
      }
      if (validId(row?.id)) attempt.id = row.id;
    });
    try {
      await withTimeout(write, 6000, "Add to plan");
    } catch (error) {
      const status = error?.response?.status || error?.status;
      if ([400, 401, 403, 404, 422].includes(status)) pending.delete(key);
      throw error;
    }
  }
  if (entity === "PlannerItems" && !attempt.id && !validId(attempt.createdAt)) throw new Error("Plan not confirmed");
  const rows = await read(attempt.id);
  if (entity === "PlannerItems" && (!validPage(rows, plannerPageSize, 0) ||
      rows.some(row => row.user_id !== userId || row.date !== payload.date || (attempt.id && row.id !== attempt.id)))) {
    throw new Error("Plan not confirmed");
  }
  const matchesAttempt = attempt.id ? rows : rows.filter(row => row.created_at === attempt.createdAt);
  const [confirmed] = matchesAttempt;
  if (matchesAttempt.length !== 1 || !confirmed || !matches(confirmed)) {
    throw new Error("Plan not confirmed");
  }
  pending.delete(key);
  return confirmed;
}
