import { isValid, parseISO } from "date-fns";
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { checkPlannerOwner } from "@/components/planner-elite/plannerDay";

// A lost response can outlive the sheet. Keep the first write and its
// identity until an owner-verified read confirms it, even after reopening.
const pending = new Map();
const categories = ["work", "personal", "wellness", "social"];
const fields = ["id", "user_id", "date", "title", "time", "category", "completed", "notes", "created_at"];
const sameTask = (row, expected) => !!row && fields.every(field => row[field] === expected[field]);
const sameRevision = (row, expected) => sameTask(row, expected) &&
  row.updated_at === expected.updated_at && row.updated_date === expected.updated_date;
const failed = row => row?.error || row?.success === false || row?.ok === false ||
  row?.partial || row?.truncated || row?.failed || row?.has_more || row?.hasMore;
const unconfirmed = () => new Error("Task change not confirmed.");
const stale = () => new Error("This task changed. Reload the day before trying again.");

async function verify(userId, date, active) {
  if (!active() || typeof userId !== "string" || !userId.trim() ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) || !isValid(parseISO(date))) {
    throw new Error("Day unavailable.");
  }
  await checkPlannerOwner(userId);
  if (!active()) throw new Error("Day changed.");
}

function validTask(row, userId, date) {
  return typeof row?.id === "string" && !!row.id.trim() && row.user_id === userId &&
    row.date === date && !failed(row) && typeof row.title === "string" && !!row.title.trim() &&
    (row.completed == null || typeof row.completed === "boolean") &&
    ["time", "category", "notes"].every(key => row[key] == null || typeof row[key] === "string");
}

async function readTasks(userId, date, active, identity = {}) {
  await verify(userId, date, active);
  const exact = !!(identity.id || identity.created_at);
  const limit = exact ? 2 : 200;
  const results = new Map();
  for (let skip = 0; skip < 2000; skip += limit) {
    const rows = await withTimeout(base44.entities.PersonalTasks.filter(
      { user_id: userId, date, ...identity }, "-created_date", limit, skip,
    ), 5000, "Tasks");
    if (!active() || !Array.isArray(rows) || failed(rows) || rows.length > limit ||
        (exact && rows.length > 1) || (rows.length < limit && rows.total > skip + rows.length)) {
      throw new Error("Tasks unavailable.");
    }
    for (const row of rows) {
      if (!validTask(row, userId, date) || results.has(row.id) ||
          Object.entries(identity).some(([key, value]) => row[key] !== value)) {
        throw new Error("Tasks unavailable.");
      }
      results.set(row.id, row);
    }
    if (rows.length < limit) {
      await verify(userId, date, active);
      return [...results.values()];
    }
  }
  throw new Error("Incomplete task list.");
}

export function readDayTasks(userId, date, active = () => true) {
  return readTasks(userId, date, active);
}

async function writeOnce(key, attempt, send, userId, date, active) {
  if (!active() || pending.has(key)) throw unconfirmed();
  pending.set(key, attempt);
  try {
    const write = Promise.resolve(send()).then(receipt => {
      if (failed(receipt) || (receipt?.user_id != null && receipt.user_id !== userId) ||
          (receipt?.date != null && receipt.date !== date) ||
          (attempt.id && receipt?.id != null && attempt.id !== receipt.id)) {
        throw unconfirmed();
      }
      if (typeof receipt?.id === "string" && receipt.id.trim()) attempt.id = receipt.id;
    });
    await withTimeout(write, 6000, "Save task");
  } catch (error) {
    // Only a definite rejection permits a new request. Offline responses
    // and timeouts may have committed, so retry by checking the original.
    if ([400, 401, 403, 404, 422].includes(error?.response?.status ?? error?.status)) pending.delete(key);
    throw error;
  }
  if (!active()) throw new Error("Day changed.");
}

export async function createDayTask(userId, date, draft, active = () => true) {
  const { time, category = "personal" } = draft || {};
  const title = typeof draft?.title === "string" && draft.title.trim();
  if (!title || !categories.includes(category) || (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
    throw new Error("Check the task title, category and time.");
  }
  await verify(userId, date, active);
  const key = JSON.stringify(["create", userId, date, title, time || "", category]);
  let attempt = pending.get(key);
  if (!attempt) {
    const payload = {
      user_id: userId, date, title, category, completed: false,
      ...(time ? { time } : {}), created_at: new Date().toISOString(),
    };
    attempt = { payload };
    await writeOnce(key, attempt, () => base44.entities.PersonalTasks.create(payload), userId, date, active);
  }
  const identity = attempt.id ? { id: attempt.id } : { created_at: attempt.payload.created_at };
  const [row] = await readTasks(userId, date, active, identity);
  if (!row || row.title !== title || row.category !== category || (row.time || "") !== (time || "") ||
      row.completed !== false || row.created_at !== attempt.payload.created_at) throw unconfirmed();
  pending.delete(key);
  return row;
}

export async function changeDayTask(userId, date, task, completed, active = () => true) {
  if (!validTask(task, userId, date) || (completed !== null && typeof completed !== "boolean")) throw stale();
  const original = { ...task };
  const { id } = original;
  const key = JSON.stringify(["change", userId, date, id]);
  const [current] = await readTasks(userId, date, active, { id });
  const attempt = pending.get(key);
  const expected = { ...original, completed };
  if (attempt) {
    if (!sameRevision(attempt.original, original) || attempt.completed !== completed) throw stale();
    if (completed === null ? current : !sameTask(current, expected)) throw unconfirmed();
    pending.delete(key);
    return current || null;
  }
  if (!sameRevision(current, original)) throw stale();
  if (completed !== null && completed === original.completed) return current;
  const send = () => completed === null
    ? base44.entities.PersonalTasks.delete(id)
    : base44.entities.PersonalTasks.update(id, { completed });
  await writeOnce(key, { id, original, completed }, send, userId, date, active);
  const [verified] = await readTasks(userId, date, active, { id });
  if (completed === null ? verified : !sameTask(verified, expected)) throw unconfirmed();
  pending.delete(key);
  return verified || null;
}
