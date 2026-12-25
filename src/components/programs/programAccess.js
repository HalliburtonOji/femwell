import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";

const pageSize = 100;
const publicEntities = new Set(["Programs", "ProgramDays", "ProgramTasks", "ContentItems"]);
const writes = new Map();
export const failedProgramRecord = row => row?.error || row?.partial || row?.failed ||
  row?.partialFailure || row?.truncated || row?.ok === false || row?.success === false ||
  row?.confirmed === false || row?.saved === false || ["partial", "error", "failed"].includes(row?.status);
const writable = new Set([
  "started_at", "current_day", "status", "completed_at", "is_saved", "reminder_time",
  "last_activity_date", "streak_count", "last_milestone_shown", "milestones_reached",
]);

export async function requireProgramOwner(userId) {
  if (!userId) throw new Error("Account required");
  const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (account?.id !== userId || failedProgramRecord(account)) throw new Error("Account changed");
  return account;
}

// Private reads are scoped by user_id. Public catalogue reads may use {}.
export async function readProgramRows(entityName, query, sort = "-created_date") {
  const entries = Object.entries(query);
  const owner = query.user_id;
  if (entries.some(([, value]) => value == null || value === "") ||
      (!owner && !publicEntities.has(entityName))) {
    throw new Error("Invalid programme query");
  }
  if (owner) await requireProgramOwner(owner);
  const rows = [];
  const seen = new Set();
  for (;;) {
    const page = await withTimeout(
      base44.entities[entityName].filter(query, sort, pageSize, rows.length),
      6000, "Programme read",
    );
    if (!Array.isArray(page) || page.length > pageSize || failedProgramRecord(page) ||
        (page.length < pageSize && (page.has_more || page.hasMore || page.total > rows.length + page.length))) {
      throw new Error("Programme read failed");
    }
    for (const row of page) {
      if (!row?.id || failedProgramRecord(row) || seen.has(row.id) ||
          entries.some(([field, value]) => row[field] !== value)) {
        throw new Error("Programme records changed");
      }
      seen.add(row.id);
      rows.push(row);
    }
    if (page.length < pageSize) break;
  }
  if (owner) await requireProgramOwner(owner);
  return rows;
}

// Read UserPrograms by user_id and program_id. Older records lack program_key.
export function programMembership(rows, userId, program) {
  if (!userId || !program?.id || !program.program_key) throw new Error("Invalid programme");
  const matches = rows.filter(row => row.program_id === program.id);
  const row = matches[0];
  if (matches.length > 1 || (row && (!row.id || row.user_id !== userId || failedProgramRecord(row) ||
      (row.current_day != null && (!Number.isSafeInteger(row.current_day) || row.current_day < 1)) ||
      (row.status != null && !["paused", "active", "completed"].includes(row.status)) ||
      (row.program_key && row.program_key !== program.program_key)))) {
    throw new Error("Programme membership mismatch");
  }
  return row || null;
}

function sameValue(left, right) {
  if (!Array.isArray(right)) return left === right;
  return Array.isArray(left) && left.length === right.length &&
    right.every((value, index) => left[index] === value);
}

async function persist(userId, program, original, patch) {
  const query = { user_id: userId, program_id: program.id };
  const read = async () => programMembership(await readProgramRows("UserPrograms", query), userId, program);
  const before = await read();
  if (original && before?.id !== original.id) throw new Error("Programme membership changed");
  const fields = Object.keys(patch);
  // A fresh tap can supply a later timestamp after a lost enrolment receipt.
  if (before && fields.every(field => sameValue(before[field], patch[field]) ||
      (!original && field === "started_at" && before.started_at))) return before;
  // A stale enrolment request must never reset an existing journey.
  if (before && !original) throw new Error("Programme already enrolled");
  if (before && fields.some(field => !sameValue(before[field], original[field]) &&
      !sameValue(before[field], patch[field]))) {
    throw new Error("Programme progress changed");
  }

  const entity = base44.entities.UserPrograms;
  const action = before
    ? entity.update(before.id, patch)
    : entity.create({ ...patch, ...query, program_key: program.program_key });
  const receipt = await action;
  const after = await read();
  if (!after || failedProgramRecord(receipt) || after.id !== receipt?.id || (before && after.id !== before.id) ||
      receipt.user_id !== userId || receipt.program_id !== program.id ||
      (receipt.program_key && receipt.program_key !== program.program_key) ||
      (!before && after.program_key !== program.program_key) ||
      fields.some(field => !sameValue(after[field], patch[field]) ||
        (Object.hasOwn(receipt, field) && !sameValue(receipt[field], patch[field])))) {
    throw new Error("Programme save unconfirmed");
  }
  return after;
}

// Pass null for new enrolments and only the fields to change in patch.
// Each retry re-reads the membership before considering a second write.
export async function saveProgramme(userId, program, original, patch) {
  const fields = Object.keys(patch);
  if (!userId || !program?.id || !program.program_key || (!original && !fields.length) ||
      fields.some(field => !writable.has(field) || patch[field] === undefined) ||
      (original && !programMembership([original], userId, program))) {
    throw new Error("Invalid programme change");
  }
  const key = JSON.stringify([userId, program.id]);
  const previous = writes.get(key) || Promise.resolve();
  const pending = previous.catch(() => {}).then(() => persist(userId, program, original, patch))
    .finally(() => { if (writes.get(key) === pending) writes.delete(key); });
  writes.set(key, pending);
  // A timed-out response may still commit. Keep the underlying request in
  // the queue so a retry reads that result before trying to enrol again.
  return withTimeout(pending, 18000, "Programme save");
}
