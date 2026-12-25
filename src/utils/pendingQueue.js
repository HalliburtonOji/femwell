import { withTimeout } from "./safeEntity";

// Existing entries carry the account inside data.user_id. Keep unowned entries
// on this device until their provenance is known.
const KEY = "femwell_pending_queue";
const pendingFlushes = new Map();
const running = new Map();
const changed = "femwell:pending-change";

function read() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(parsed) ? parsed : null;
  } catch { return null; }
}

function write(list) {
  try {
    const encoded = JSON.stringify(list);
    localStorage.setItem(KEY, encoded);
    if (localStorage.getItem(KEY) !== encoded) return false;
    window.dispatchEvent(new Event(changed));
    return true;
  } catch { return false; }
}

export function getPending() { return read() || []; }

export function addToPending(id, entityType, action, data) {
  const list = read();
  if (!list) return false;
  list.push({ id, entityType, action, data, ts: Date.now() });
  return write(list);
}

export function removePending(id, owner) {
  const list = read();
  if (!list || !owner) return false;
  return write(list.filter(item => item?.id !== id || item.data?.user_id !== owner));
}

export function pendingCount(owner) {
  const rows = read();
  return !owner ? 0 : rows ? rows.filter(row => row?.data?.user_id === owner).length : null;
}

export function subscribePending(listener) {
  const onStorage = event => { if (event.key === KEY || event.key === null) listener(); };
  window.addEventListener(changed, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(changed, listener);
    window.removeEventListener("storage", onStorage);
  };
}

// A live check-in and an offline replay must never both decide to create a day.
export function withPendingLock(action) {
  if (globalThis.navigator?.locks?.request) return navigator.locks.request(KEY, action);
  const previous = running.get(KEY) || Promise.resolve();
  const request = previous.catch(() => {}).then(action);
  running.set(KEY, request);
  const release = () => { if (running.get(KEY) === request) running.delete(KEY); };
  request.then(release, release);
  return request;
}

async function account(sdk, expected) {
  const user = await withTimeout(sdk.auth.me({ fresh: true }), 4000, "Account");
  if (typeof user?.id !== "string" || !user.id.trim() || user.error || user.ok === false || user.success === false ||
      (expected && user.id !== expected)) throw new Error("Account changed");
  return user.id;
}

function matches(row, fields) {
  return !!row?.id && !row.error && row.success !== false && row.ok !== false &&
    Object.entries(fields).every(([key, value]) => JSON.stringify(row[key]) === JSON.stringify(value));
}

// Check-ins and symptom logs are the supported intents. Check-ins share
// one row per day. A symptom has a stable occurrence timestamp from the tap.
function target(item, owner) {
  const data = item?.data;
  if (!item?.id || data?.user_id !== owner || !["DailyCheckins", "SymptomLogs"].includes(item.entityType)) return null;
  if (item.action === "update" && typeof data.id === "string" && data.id && data.patch && typeof data.patch === "object" &&
      !Array.isArray(data.patch) && !["id", "user_id", "date", "created_by", "created_at", "created_date", "updated_by", "updated_date",
        "__proto__", "constructor", "prototype"].some(key => Object.hasOwn(data.patch, key))) {
    return { user_id: owner, id: data.id };
  }
  if (item.action !== "create" || !/^\d{4}-\d{2}-\d{2}$/.test(data.date) ||
      ["id", "__proto__", "constructor", "prototype"].some(key => Object.hasOwn(data, key))) return null;
  if (item.entityType === "DailyCheckins") return { user_id: owner, date: data.date };
  if (item.entityType === "SymptomLogs" && typeof data.symptom_type === "string" && data.symptom_type.trim() &&
      typeof data.created_at === "string" && Number.isFinite(Date.parse(data.created_at))) {
    return { user_id: owner, date: data.date, symptom_type: data.symptom_type, created_at: data.created_at };
  }
  return null;
}

function pendingWrites(rows, owner) {
  const result = [];
  const groups = new Map();
  for (const item of rows) {
    const scope = target(item, owner);
    if (!scope) continue;
    // Group same-day creates and repeated edits with the same target and
    // baseline. Keep every original entry until the combined write is verified.
    let key;
    if (item.entityType === "DailyCheckins") {
      if (item.action === "create") key = scope.date;
      else if (item.data.baseline) key = JSON.stringify([scope.id, item.data.date, item.data.baseline, item.data.missing]);
    }
    const previous = groups.get(key);
    if (previous) {
      const data = previous.item.data;
      previous.item.data = item.action === "create"
        ? { ...data, ...item.data }
        : { ...data, patch: { ...data.patch, ...item.data.patch } };
      previous.entries.push(JSON.stringify(item));
    } else {
      const write = { item: { ...item }, scope, entries: [JSON.stringify(item)] };
      result.push(write);
      if (key) groups.set(key, write);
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
    const missing = Array.isArray(item.data.missing) ? item.data.missing : [];
    if (!baseline || !Object.keys(fields).every(key => Object.hasOwn(baseline, key) ||
        (missing.includes(key) && !Object.hasOwn(before, key))) || !matches(before, baseline)) return false;
  }
  const saved = update ? await entity.update(before.id, values) : await entity.create(values);
  if (!matches(saved, scope) || (update && saved.id !== before.id)) return false;
  await account(sdk, scope.user_id);
  const after = await readTarget(entity, scope);
  await account(sdk, scope.user_id);
  return after?.id === saved.id && matches(after, fields);
}

async function flush(sdk, expectedOwner) {
  const rows = read();
  let flushed = 0;
  let failed = 0;
  if (!rows) return { flushed, failed: 1 };
  if (!rows.length) return { flushed, failed };
  const owner = await account(sdk, expectedOwner);
  const pending = pendingWrites(rows, owner);
  failed = rows.filter(row => row?.data?.user_id === owner && !target(row, owner)).length;
  for (const { item, scope, entries } of pending) {
    if (!sdk.entities?.[item.entityType]) { failed += 1; continue; }
    try {
      if (!await replay(sdk, item, scope)) {
        failed += 1;
        continue;
      }
      // Read again so a new tap while the request was in flight is preserved.
      const current = read();
      const pendingEntries = [...entries];
      const remaining = current?.filter(entry => {
        const index = pendingEntries.indexOf(JSON.stringify(entry));
        if (index === -1) return true;
        pendingEntries.splice(index, 1);
        return false;
      });
      if (!remaining || pendingEntries.length || !write(remaining)) {
        failed += 1;
        continue;
      }
      flushed += entries.length;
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
  let pendingFlush = pendingFlushes.get(expectedOwner);
  if (!pendingFlush) {
    pendingFlush = withPendingLock(() => flush(sdk, expectedOwner))
      .finally(() => { pendingFlushes.delete(expectedOwner); });
    pendingFlushes.set(expectedOwner, pendingFlush);
  }
  return withTimeout(pendingFlush, 18000, "Offline saves");
}

// Local uuid (crypto.randomUUID isn't universally available).
export function genQueueId() {
  if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
  return "fw-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
}
