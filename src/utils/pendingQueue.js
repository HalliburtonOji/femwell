import { withTimeout } from "./safeEntity";

// Existing entries carry the account inside data.user_id. Keep unowned entries
// on this device until their provenance is known.
const KEY = "femwell_pending_queue";
let pendingFlush;

function read() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(parsed) ? parsed : null;
  } catch { return null; }
}

function write(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch { return false; }
}

export function getPending() { return read() || []; }

export function addToPending(id, entityType, action, data) {
  const list = read();
  if (!list) return;
  list.push({ id, entityType, action, data, ts: Date.now() });
  write(list);
}

export function removePending(id) {
  const list = read();
  if (list) write(list.filter(item => item?.id !== id));
}

async function account(sdk, expected) {
  const user = await withTimeout(sdk.auth.me({ fresh: true }), 4000, "Account");
  if (!user?.id || (expected && user.id !== expected)) throw new Error("Account changed");
  return user.id;
}

function matches(row, fields) {
  return !!row?.id && !row.error && row.success !== false && row.ok !== false &&
    Object.entries(fields).every(([key, value]) => JSON.stringify(row[key]) === JSON.stringify(value));
}

// The calendar logger queues only these two create intents. Check-ins share
// one row per day. A symptom has a stable occurrence timestamp from the tap.
function target(item, owner) {
  const data = item?.data;
  if (!item?.id || data?.user_id !== owner || !["DailyCheckins", "SymptomLogs"].includes(item.entityType)) return null;
  if (item.action === "update" && data.id && data.patch && typeof data.patch === "object" &&
      !Array.isArray(data.patch) && !Object.hasOwn(data.patch, "id") && !Object.hasOwn(data.patch, "user_id")) {
    return { user_id: owner, id: data.id };
  }
  if (item.action !== "create" || !data.date || Object.hasOwn(data, "id")) return null;
  if (item.entityType === "DailyCheckins") return { user_id: owner, date: data.date };
  if (item.entityType === "SymptomLogs" && data.symptom_type && data.created_at) {
    return { user_id: owner, date: data.date, symptom_type: data.symptom_type, created_at: data.created_at };
  }
  return null;
}

function pendingWrites(rows, owner) {
  const result = [];
  const days = new Map();
  for (const item of rows) {
    const scope = target(item, owner);
    if (!scope) continue;
    // Multiple offline taps can all look like first creates. Send a single
    // day with the last choice for each field, retaining all original rows
    // until the entire combined record is confirmed.
    const day = item.action === "create" && item.entityType === "DailyCheckins" ? scope.date : null;
    const previous = days.get(day);
    if (previous) {
      previous.item.data = { ...previous.item.data, ...item.data };
      previous.entries.add(JSON.stringify(item));
    } else {
      const write = { item: { ...item }, scope, entries: new Set([JSON.stringify(item)]) };
      result.push(write);
      if (day) days.set(day, write);
    }
  }
  return result;
}

async function readTarget(entity, scope) {
  const rows = await withTimeout(entity.filter(scope, "-created_date", 2), 6000, "Queued record");
  if (!Array.isArray(rows) || rows.length > 1 || rows.some(row => !matches(row, scope))) {
    throw new Error("Queued record unavailable");
  }
  return rows[0];
}

async function replay(sdk, item, scope) {
  const entity = sdk.entities[item.entityType];
  const update = item.action === "update";
  const values = update ? item.data.patch : item.data;
  const fields = { ...values };
  delete fields.updated_at; // The SDK stamps updates as they are sent.
  if (!Object.keys(fields).length) return false;
  await account(sdk, scope.user_id);
  const before = await readTarget(entity, scope);
  await account(sdk, scope.user_id);
  // An earlier response may have been lost. A differing record requires a
  // deliberate edit before replay can safely overwrite the current values.
  if (before && matches(before, fields)) return true;
  if (update !== Boolean(before)) return false;
  if (update) {
    const baseline = item.data.baseline;
    if (!baseline || !Object.keys(fields).every(key => Object.hasOwn(baseline, key)) ||
        !matches(before, baseline)) return false;
  }
  const saved = update ? await entity.update(before.id, values) : await entity.create(values);
  if (!matches(saved, scope) || (update && saved.id !== before.id)) return false;
  await account(sdk, scope.user_id);
  const after = await readTarget(entity, scope);
  await account(sdk, scope.user_id);
  return after?.id === saved.id && matches(after, fields);
}

async function flush(sdk, expectedOwner) {
  const rows = getPending();
  let flushed = 0;
  let failed = 0;
  if (!rows.length) return { flushed, failed };
  const owner = await account(sdk, expectedOwner);
  for (const { item, scope, entries } of pendingWrites(rows, owner)) {
    if (!sdk.entities?.[item.entityType]) continue;
    try {
      if (!await replay(sdk, item, scope)) {
        failed += 1;
        continue;
      }
      // Read again so a new tap while the request was in flight is preserved.
      const current = read();
      if (!current || !write(current.filter(entry => !entries.has(JSON.stringify(entry))))) {
        failed += 1;
        continue;
      }
      flushed += entries.size;
    } catch {
      failed += 1;
      break;
    }
  }
  return { flushed, failed };
}

export function flushPending(sdk, expectedOwner) {
  // The mount and reconnect handlers can both fire. Keep the same request
  // until it settles, even if an individual caller times out.
  if (!pendingFlush) {
    const start = () => flush(sdk, expectedOwner);
    const request = globalThis.navigator?.locks?.request
      ? navigator.locks.request(KEY, start)
      : start();
    pendingFlush = request.finally(() => { pendingFlush = null; });
  }
  return withTimeout(pendingFlush, 18000, "Offline saves");
}

// Local uuid (crypto.randomUUID isn't universally available).
export function genQueueId() {
  if (typeof crypto?.randomUUID === "function") return crypto.randomUUID();
  return "fw-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
}
