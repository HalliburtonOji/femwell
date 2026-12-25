// communityAnon — anonymity helpers for the Community (M1).
//
// A device-derived author token from a SEPARATE secret (its own localStorage key),
// so a community author_hash can't be correlated with Echo / Witness / Twin tokens.
// Per-device dedup for reactions, reports and one-a-day actions lives here too —
// nothing reaches a server but the resulting hash.

const SECRET_KEY = "fw_comm_anon_v1";
const REACTED_KEY = "fw_comm_reacted_v2";   // owner-scoped reactions with confirmed receipts
const REPORTED_KEY = "fw_comm_reported_v2";  // owner and target type scoped
const QOTD_KEY = "fw_comm_qotd_v1";          // "{day}" I've answered

function available() {
  try { return typeof window !== "undefined" && !!window.localStorage && !!window.crypto?.subtle; }
  catch { return false; }
}
export const communityAvailable = available;

function bytesToHex(buf) { return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join(""); }
function bytesToB64(bytes) { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return window.btoa(s); }
function deviceSecret() {
  if (!available()) throw new Error("community-unavailable");
  let s = window.localStorage.getItem(SECRET_KEY);
  if (!s) { const r = new Uint8Array(32); window.crypto.getRandomValues(r); s = bytesToB64(r); window.localStorage.setItem(SECRET_KEY, s); }
  return s;
}
async function sha256Hex(str) {
  const buf = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return bytesToHex(buf);
}

// The person's anonymous, device-derived community token. Distinct namespace from
// echo:: / witness:: / twin::.
export async function communityHash(userId) {
  if (!available() || !userId) return null;
  return sha256Hex(`community::${userId}::${deviceSecret()}`);
}

// IDENTITY PROOF (safety-critical, 2026-07-14). The community author_hash embeds the SIGNED-IN
// userId + this device secret. For identity-bearing server actions (DM, games) the client sends
// this secret so the server can PROVE the presented author_hash belongs to the authenticated
// caller — recomputing sha256("community::"+me.id+"::"+secret) and rejecting any mismatch. A
// harvested hash you don't own can't be forged (you'd need a secret that hashes, with YOUR
// authenticated id, to someone else's hash). The secret only ever leaves the device over the
// authenticated call to our own backend, and is used transiently to verify — never persisted.
export function communitySecret() {
  try { return available() ? deviceSecret() : ""; } catch { return ""; }
}

// ── dedup sets ───────────────────────────────────────────────────────────────
function readSet(key) { try { return new Set(JSON.parse(window.localStorage.getItem(key) || "[]")); } catch { return new Set(); } }
function writeSet(key, set) { try { window.localStorage.setItem(key, JSON.stringify([...set])); } catch { /* ignore */ } }

export function reactedKinds(targetId, userId) {
  return userId && targetId ? readSet(JSON.stringify([REACTED_KEY, userId, targetId])) : new Set();
}
export function markReacted(targetId, kind, userId) {
  if (!userId || !targetId || !kind) return;
  const kinds = reactedKinds(targetId, userId);
  kinds.add(kind);
  writeSet(JSON.stringify([REACTED_KEY, userId, targetId]), kinds);
}

// Older markers have no owner, type or confirmed receipt. Never infer those fields.
function reportKey(userId, type) {
  if (!userId || !["post", "comment", "buddy"].includes(type)) return null;
  return JSON.stringify([REPORTED_KEY, userId, type]);
}
export function hasReported(targetId, userId, type) {
  return Boolean(targetId && reportedIds(userId, type).has(targetId));
}
export function reportedIds(userId, type) {
  const key = reportKey(userId, type);
  return key ? readSet(key) : new Set();
}
export function markReported(targetId, userId, type) {
  const key = reportKey(userId, type);
  if (!key || !targetId) return;
  const ids = readSet(key);
  ids.add(targetId);
  writeSet(key, ids);
}

export function hasAnsweredAnyQuestion(userId) {
  return Boolean(userId) && readSet(QOTD_KEY + "_" + userId).size > 0;
}

export function answeredQotd(day, userId) {
  return Boolean(userId) && readSet(QOTD_KEY + "_" + userId).has(day);
}
export function markQotd(day, userId) {
  if (!userId) return;
  const key = QOTD_KEY + "_" + userId;
  const days = readSet(key);
  days.add(day);
  writeSet(key, days);
}

// Canonical botanical alias — a warm, stable, NON-identifying handle derived purely from the
// anonymous author_hash (FNV-1a, same arrays as the rooms so aliases match across every surface:
// rooms, circles, buddy reads, DMs). No PII; deterministic. Exported so non-page components
// (LibraryTogether, etc.) render the SAME alias for the same hash.
const ALIAS_ADJ = ["Wild", "Quiet", "Golden", "Soft", "Bright", "Gentle", "Bold", "Still", "Sunny", "Velvet", "Little", "Brave", "Wandering", "Calm", "Amber", "Silver"];
const ALIAS_NOUN = ["Poppy", "Fern", "Willow", "Rose", "Sage", "Ivy", "Bluebell", "Daisy", "Heather", "Marigold", "Clover", "Fox", "Wren", "Robin", "Lark", "Thistle", "Meadow", "Hazel", "Juniper", "Primrose"];
export function botanicalAlias(hash) {
  const s = String(hash || "");
  if (!s) return "A friend";
  let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h = h >>> 0;
  return `${ALIAS_ADJ[h % ALIAS_ADJ.length]} ${ALIAS_NOUN[(h >>> 5) % ALIAS_NOUN.length]}`;
}
