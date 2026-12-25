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

// An ID alone cannot confirm a failed write. Also check collection flags
// before interpreting an empty result as permission to create a row.
export function loggerReceipt(value) {
  return !!value && typeof value === "object" && !value.error && !value.failed && !value.partial &&
    value.ok !== false && value.success !== false && value.confirmed !== false && value.saved !== false &&
    !["failed", "error", "partial"].includes(value.status) && !(Number(value.status) >= 400);
}

async function account(sdk, expected) {
  const user = await withTimeout(sdk.auth.me({ fresh: true }), 4000, "Account");
  if (typeof user?.id !== "string" || !user.id.trim() || !loggerReceipt(user) ||
      (expected && user.id !== expected)) throw new Error("Account changed");
  return user.id;
}

function matches(row, fields) {
  return typeof row?.id === "string" && !!row.id.trim() && loggerReceipt(row) &&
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
    if (data.date != null && !/^\d{4}-\d{2}-\d{2}$/.test(data.date)) return null;
    if (!data.baseline || typeof data.baseline !== "object" || Array.isArray(data.baseline) ||
        (data.missing != null && !Array.isArray(data.missing))) return null;
    const missing = data.missing || [];
    if (missing.some(key => typeof key !== "string" || Object.hasOwn(data.baseline, key)) ||
        Object.keys(data.patch).some(key => key !== "updated_at" &&
          !Object.hasOwn(data.baseline, key) && !missing.includes(key))) return null;
    return { user_id: owner, id: data.id, ...(data.date ? { date: data.date } : {}) };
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

// An edit records only the fields it touched. Two edits can share a baseline
// even if one also records stress and the other only records energy.
function compatibleEdits(first, next) {
  const a = first.baseline;
  const b = next.baseline;
  const aMissing = first.missing || [];
  const bMissing = next.missing || [];
  if (!a || !b || !Array.isArray(aMissing) || !Array.isArray(bMissing)) return false;
  return Object.keys(a).every(key => !bMissing.includes(key) &&
    (!Object.hasOwn(b, key) || JSON.stringify(a[key]) === JSON.stringify(b[key]))) &&
    Object.keys(b).every(key => !aMissing.includes(key));
}

function pendingWrites(rows, owner) {
  const result = [];
  const groups = new Map();
  for (const item of rows) {
    const scope = target(item, owner);
    if (!scope) continue;
    const create = item.action === "create";
    const key = item.entityType === "DailyCheckins" ? JSON.stringify([item.action, scope.id, scope.date]) : null;
    const previous = groups.get(key);
    if (previous && (create || compatibleEdits(previous.item.data, item.data))) {
      const data = previous.item.data;
      previous.item.data = create
        ? { ...data, ...item.data }
        : {
          ...data,
          baseline: { ...data.baseline, ...item.data.baseline },
          missing: [...new Set([...(data.missing || []), ...(item.data.missing || [])])],
          patch: { ...data.patch, ...item.data.patch },
        };
      previous.entries.push(JSON.stringify(item));
    } else {
      const write = { item: { ...item }, scope, entries: [JSON.stringify(item)], key };
      result.push(write);
      if (key) groups.set(key, write);
    }
  }
  return result;
}

async function readTarget(entity, scope) {
  const rows = await withTimeout(entity.filter(scope, "-created_date", 2), 6000, "Queued record");
  if (!Array.isArray(rows) || !loggerReceipt(rows) || rows.length > 1 || rows.some(row => !matches(row, scope))) {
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
  const entities = new Set();
  failed = rows.filter(row => row?.data?.user_id === owner && !target(row, owner)).length;
  const blocked = new Set();
  for (const { item, scope, entries, key } of pending) {
    if (blocked.has(key) || !sdk.entities?.[item.entityType]) { failed += 1; continue; }
    try {
      if (!await replay(sdk, item, scope)) {
        if (key) blocked.add(key);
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
        if (key) blocked.add(key);
        failed += 1;
        continue;
      }
      flushed += entries.length;
      entities.add(item.entityType);
    } catch {
      failed += 1;
      break;
    }
  }
  if (entities.size) {
    window.dispatchEvent(new CustomEvent("femwell:offline-confirmed", {
      detail: { ownerId: owner, entities: [...entities] },
    }));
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
