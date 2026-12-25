import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { addToPending, genQueueId, getPending, withPendingLock, pendingCount, loggerReceipt } from "@/utils/pendingQueue";

const nowISO = () => new Date().toISOString();

export { loggerReceipt };

export async function getUserId() {
  try {
    const me = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
    return me?.id && loggerReceipt(me) ? me.id : null;
  } catch { return null; }
}

const checkinWrites = new Map();
const unconfirmedDays = new Map();
const dailyReads = new Map();

export async function checkOwner(ownerId) {
  if (!ownerId || await getUserId() !== ownerId) throw new Error("Account changed");
}

async function readCheckin(scope) {
  const rows = await withTimeout(base44.entities.DailyCheckins.filter(scope, "-updated_at", 2));
  if (!Array.isArray(rows) || !loggerReceipt(rows) || rows.length > 1 || rows.some(row =>
    !validRow(row, scope.user_id) || row.date !== scope.date
  )) throw new Error("Check-in unavailable");
  return rows[0] || null;
}

function pendingDay(scope) {
  if (pendingCount(scope.user_id) === null) throw new Error("Check-in unavailable");
  return getPending().filter(entry => entry?.entityType === "DailyCheckins" &&
    entry.data?.user_id === scope.user_id && entry.data?.date === scope.date);
}

function withPendingDay(previous, queued) {
  const result = { ...previous };
  for (const item of queued) {
    if (item.action === "create") Object.assign(result, item.data);
    else if (item.action === "update" && item.data.id === previous?.id) Object.assign(result, item.data.patch);
    else throw new Error("Check-in waiting to sync");
  }
  return result;
}

export async function readDailyCheckin(ownerId, date) {
  const key = JSON.stringify([ownerId, date]);
  const scope = { user_id: ownerId, date };
  let request = dailyReads.get(key);
  if (!request) {
    request = (async () => {
      await checkOwner(ownerId);
      const previous = await readCheckin(scope);
      await checkOwner(ownerId);
      return previous;
    })();
    dailyReads.set(key, request);
  }
  try {
    return withPendingDay(await request, pendingDay(scope));
  } finally {
    if (dailyReads.get(key) === request) dailyReads.delete(key);
  }
}

async function queueCheckin(scope, body, previous) {
  // The user and day were verified before the original write. An offline
  // recheck may fail, but a known account switch must stop the producer.
  try {
    const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
    if (account?.id !== scope.user_id || !loggerReceipt(account)) return false;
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

async function saveCheckin(scope, patch, pulse, key, openingRead) {
  await checkOwner(scope.user_id);
  const queued = pendingDay(scope);
  const creating = queued.some(entry => entry.action === "create");
  const previous = creating ? null : await (openingRead || readCheckin(scope));
  await checkOwner(scope.user_id);
  const current = withPendingDay(previous, queued);
  if (typeof patch === "function") patch = patch(current);
  const body = { ...patch, updated_at: nowISO() };
  const draft = { ...current, ...body, queued: true };
  if (queued.some(entry => entry.action === "create")) {
    // Don't start a second online create while the first intent waits for replay.
    if (await queueCheckin(scope, body, null)) return draft;
    throw new Error("Check-in unavailable");
  }
  if (queued.some(entry => entry.action === "update")) {
    // Keep a later tap behind the earlier edit. Otherwise an older retry can
    // overwrite the newest choice after the connection recovers.
    if (previous && queued.every(entry => entry.data.id === previous.id) &&
        await queueCheckin(scope, body, previous)) return draft;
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
      return draft;
    }
    throw error;
  }
  if (!result?.id || !loggerReceipt(result) ||
      (result.user_id != null && result.user_id !== scope.user_id) ||
      (result.date != null && result.date !== scope.date) ||
      (!previous && (result.user_id !== scope.user_id || result.date !== scope.date)) ||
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

export function writeCheckin(ownerId, patch, pulse, date) {
  if (!ownerId || !date) return Promise.resolve(null);
  const scope = { user_id: ownerId, date };
  const key = JSON.stringify([ownerId, scope.date]);
  // Every tap must read the result of the preceding tap before deciding to
  // create a day. A timeout must never release the underlying write early.
  const previous = checkinWrites.get(key);
  const openingRead = previous ? null : dailyReads.get(key);
  const request = (previous || Promise.resolve()).then(() =>
    withPendingLock(() => saveCheckin(scope, patch, pulse, key, openingRead))).catch(() => null);
  checkinWrites.set(key, request);
  request.finally(() => {
    if (checkinWrites.get(key) === request) checkinWrites.delete(key);
  });
  return request;
}

export const hydratingDrinks = new Set(["water", "tea", "coffee", "juice", "smoothie", "milk"]);

function validRow(row, owner) {
  return typeof row?.id === "string" && !!row.id.trim() && row.user_id === owner && loggerReceipt(row);
}

export async function readManualDay(owner, day, name) {
  const rows = await withTimeout(base44.entities[name].filter({ user_id: owner, day_key: day }, "-logged_at", 500));
  if (!Array.isArray(rows) || !loggerReceipt(rows) || rows.length >= 500 ||
      rows.some(row => !validRow(row, owner) || row.day_key !== day) ||
      new Set(rows.map(row => row.id)).size !== rows.length) throw new Error("Incomplete log");
  return rows;
}

export async function readWater(owner, day) {
  await checkOwner(owner);
  const [water, drinks] = await Promise.all([
    readManualDay(owner, day, "HydrationLog"),
    readManualDay(owner, day, "DrinkLog"),
  ]);
  await checkOwner(owner);
  const entries = water.concat(drinks.filter(row => hydratingDrinks.has(row.drink_type)));
  if (entries.some(row => !Number.isFinite(row.amount_ml) || row.amount_ml <= 0)) {
    throw new Error("Unknown amount");
  }
  return { water, drinks, total: entries.reduce((sum, row) => sum + row.amount_ml, 0) };
}

// Keep the original timestamp across retries, including after closing a form.
const unconfirmed = new Map();
export async function saveManualLog(owner, name, fields, active, { readback = false } = {}) {
  const key = JSON.stringify([owner, name, fields]);
  const entity = base44.entities[name];
  await checkOwner(owner);
  if (!active()) throw new Error("Closed form");
  let attempt = unconfirmed.get(key);
  if (attempt?.busy) throw new Error("Already saving");
  const retry = !!attempt;
  if (!attempt) {
    const stamp = nowISO();
    attempt = { data: { user_id: owner, ...fields, ...(name === "MealTemplates" ? {} : { logged_at: stamp }), created_at: stamp } };
    unconfirmed.set(key, attempt);
  }
  attempt.busy = true;
  const matches = row => validRow(row, owner) && Object.entries(fields).every(([field, value]) =>
    row[field] === value || (readback && value && typeof value === "object" && JSON.stringify(row[field]) === JSON.stringify(value)));
  try {
    let row;
    if (retry) {
      const { created_at } = attempt.data;
      const query = attempt.id ? { user_id: owner, id: attempt.id } : { user_id: owner, created_at };
      const rows = await withTimeout(entity.filter(query, undefined, 2));
      await checkOwner(owner);
      if (!active() || !Array.isArray(rows) || !loggerReceipt(rows) || rows.length > 1 ||
          rows.some(item => !matches(item) || (attempt.id ? item.id !== attempt.id : item.created_at !== created_at))) {
        throw new Error("Unconfirmed save");
      }
      row = rows[0];
      if (!row && attempt.id) throw new Error("Unconfirmed save");
    }
    if (!row) {
      row = await entity.create(attempt.data);
      if (row?.id) attempt.id = row.id;
      if (readback) {
        await checkOwner(owner);
        if (!active() || !matches(row)) throw new Error("Unconfirmed save");
        const rows = await withTimeout(entity.filter({ user_id: owner, id: row.id }, undefined, 2));
        if (!Array.isArray(rows) || !loggerReceipt(rows) || rows.length !== 1 ||
            rows[0]?.id !== row.id || !matches(rows[0])) throw new Error("Unconfirmed save");
        row = rows[0];
      }
    }
    await checkOwner(owner);
    if (!active() || !matches(row)) throw new Error("Unconfirmed save");
    unconfirmed.delete(key);
    if (fields.day_key) window.dispatchEvent(new CustomEvent("femwell:meal-logged", { detail: { ownerId: owner, day: fields.day_key } }));
    return row;
  } finally {
    attempt.busy = false;
  }
}

const mirrors = new Map();
const listeners = new Set();
export function subscribeMirror(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function mirrorStatus(owner, day) {
  return mirrors.get(JSON.stringify([owner, day]))?.status;
}

// A failed mirror must only retry the check-in, never the original drink.
export async function syncWater(owner, day, receipt) {
  const key = JSON.stringify([owner, day]);
  const previous = mirrors.get(key);
  const entries = [...(previous?.entries || [])];
  if (receipt) entries.push({ id: receipt.id, amount_ml: receipt.amount_ml, drink_type: receipt.drink_type });
  const state = { entries, status: "saving" };
  mirrors.set(key, state);
  listeners.forEach(listener => listener());
  try {
    const { water, drinks, total } = await readWater(owner, day);
    if (mirrors.get(key) !== state) return;
    const ledger = water.concat(drinks);
    if (entries.some(entry => !ledger.some(row => row.id === entry.id &&
        row.amount_ml === entry.amount_ml && row.drink_type === entry.drink_type))) {
      throw new Error("Incomplete log");
    }
    const result = await writeCheckin(owner, { hydration_glasses: total / 250 }, false, day);
    if (!result) throw new Error("Unconfirmed check-in");
    if (mirrors.get(key) === state) {
      mirrors.delete(key);
      return result;
    }
  } catch {
    if (mirrors.get(key) === state) state.status = "retry";
  } finally {
    listeners.forEach(listener => listener());
  }
}
