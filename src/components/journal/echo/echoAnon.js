// echoAnon — anonymity + local-only bookkeeping for the Echo Wall.
//
// THE ANONYMITY MODEL (v1):
//   An echo row carries NO user id, email or display name. The only link back
//   to a person is `author_hash` = SHA-256( userId :: deviceSecret ), where the
//   device secret lives only in this browser's localStorage and never leaves it.
//   • Genuinely anonymous: the stored row has no reversible link to the user.
//   • Retract-able: the author's own device can recompute the same hash and so
//     find and pull back its own echoes — WITHOUT de-anonymising anyone.
//   • No other client can compute this hash (it lacks this device's secret).
//
// Retraction needs the original browser secret. The service stores only the
// author hash. Local receipts belong to the signed-in account on this device.

const DEVICE_SALT_KEY = "fw_echo_anon_v1";       // separate from the sealed-letters key
const REACTED_KEY = "fw_echo_reacted_v1";        // ["echoId:reaction"]
const REPORTED_KEY = "fw_echo_reported_v1";      // [echoId]
const MINE_KEY = "fw_echo_mine_v1";              // [echoId] (for the pending/retract strip)
const RATE_KEY = "fw_echo_rate_v1";              // { day: "yyyy-mm-dd", n: <count> }

function available() {
  try {
    return (
      typeof window !== "undefined" &&
      !!window.crypto && !!window.crypto.subtle &&
      typeof window.crypto.getRandomValues === "function" &&
      typeof window.localStorage !== "undefined" &&
      typeof TextEncoder !== "undefined"
    );
  } catch { return false; }
}
export const anonAvailable = available;

function readJSON(key, fallback) {
  try { const v = window.localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
  catch { return fallback; }
}
function writeJSON(key, val) {
  try { window.localStorage.setItem(key, JSON.stringify(val)); } catch { /* ignore */ }
}

function bytesToHex(bytes) {
  return Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function bytesToB64(bytes) {
  let bin = ""; const a = new Uint8Array(bytes);
  for (let i = 0; i < a.length; i++) bin += String.fromCharCode(a[i]);
  return btoa(bin);
}

// The per-device secret (created once, never sent anywhere).
function deviceSecret() {
  if (!available()) throw new Error("anon-unavailable");
  let s = window.localStorage.getItem(DEVICE_SALT_KEY);
  if (!s) {
    const rnd = new Uint8Array(32);
    window.crypto.getRandomValues(rnd);
    s = bytesToB64(rnd);
    window.localStorage.setItem(DEVICE_SALT_KEY, s);
  }
  return s;
}

async function sha256Hex(str) {
  const buf = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return bytesToHex(buf);
}

// The author's anonymous, device-derived token. Stable on this device for this
// user; opaque and unlinkable to anyone else.
export async function authorHash(userId) {
  if (!available() || !userId) return null;
  return sha256Hex(`${userId}::${deviceSecret()}`);
}

// A one-way hash of the source entry id (for the author's own reference only).
export async function sourceEntryHash(entryId) {
  if (!available() || !entryId) return null;
  return sha256Hex(`entry::${entryId}::${deviceSecret()}`);
}

function accountKey(key, userId) {
  return typeof userId === "string" && userId.trim() ? `${key}_${userId}` : null;
}

function listFor(key) {
  const list = key && readJSON(key, []);
  return Array.isArray(list) ? list : [];
}

function addToList(key, id) {
  if (!key || !id) return;
  const list = listFor(key);
  if (!list.includes(id)) writeJSON(key, [...list, id]);
}

export function hasReacted(echoId, kind, userId) {
  return listFor(accountKey(REACTED_KEY, userId)).includes(`${echoId}:${kind}`);
}

export function markReacted(echoId, kind, userId) {
  addToList(accountKey(REACTED_KEY, userId), `${echoId}:${kind}`);
}

export function hasReported(echoId, userId) {
  return listFor(accountKey(REPORTED_KEY, userId)).includes(echoId);
}

export function markReported(echoId, userId) {
  addToList(accountKey(REPORTED_KEY, userId), echoId);
}

export function rememberMine(echoId, userId) {
  addToList(accountKey(MINE_KEY, userId), echoId);
}

export function forgetMine(echoId, userId) {
  const key = accountKey(MINE_KEY, userId);
  if (key) writeJSON(key, listFor(key).filter(id => id !== echoId));
}

export function myEchoIds(userId) {
  return listFor(accountKey(MINE_KEY, userId));
}

export function visibleEchoes(rows, userId, blockedAuthors) {
  const hidden = new Set(listFor("fw_cm_hidden_authors"));
  const muted = listFor("fw_cm_muted_words").filter(word => typeof word === "string" && word.trim());
  const reported = new Set(listFor(accountKey(REPORTED_KEY, userId)));
  return rows.filter(row => !reported.has(row.id) && !hidden.has(row.author_hash) &&
    !blockedAuthors?.has(row.author_hash) && !muted.some(word => row.body.toLowerCase().includes(word)));
}

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function echoesToday(userId) {
  const key = accountKey(RATE_KEY, userId);
  const rate = key && readJSON(key, null);
  return rate?.day === todayKey() && Number.isSafeInteger(rate.n) && rate.n > 0 ? rate.n : 0;
}

export function atDailyLimit(limit, userId) {
  return echoesToday(userId) >= limit;
}

export function bumpEchoesToday(userId) {
  const key = accountKey(RATE_KEY, userId);
  if (key) writeJSON(key, { day: todayKey(), n: echoesToday(userId) + 1 });
}
