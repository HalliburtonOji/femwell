// Private reading days are local and owner-scoped. Only authenticated,
// age-confirmed readers contribute anonymous community activity.
import { base44 } from "@/api/base44Client";
import { communityHash, communitySecret } from "@/components/community/communityAnon";
import { isAdultConfirmed } from "@/components/safety/ageAssurance";
import { REVEAL_K_FLOOR } from "@/components/community/ritualsConfig";
import { withTimeout } from "@/utils/safeEntity";
import { readerKey, readerPrefix } from "@/components/lifestyle/readerStorage";

export { REVEAL_K_FLOOR };

function todayISO() {
  try {
    const day = new Date();
    return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  } catch { return ""; }
}
function readKey(bookId, chapterIndex, userId) {
  const key = readerKey(userId, bookId, "activity");
  return key && Number.isSafeInteger(chapterIndex) && chapterIndex >= 0
    ? key + "__" + chapterIndex : null;
}

function validDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || "") || day > todayISO()) return false;
  const date = new Date(day + "T12:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

// Keep the first local reading day per chapter. The Garden counts only a
// verified owner’s dates, independently of anonymous community aggregates.
export function markChapterRead(bookId, chapterIndex, userId) {
  const key = readKey(bookId, chapterIndex, userId);
  if (!key) return false;
  try {
    if (validDay(localStorage.getItem(key))) return true;
    const date = todayISO();
    localStorage.setItem(key, date);
    return localStorage.getItem(key) === date;
  } catch { return false; }
}

export function hasReadLocally(bookId, chapterIndex, userId) {
  const key = readKey(bookId, chapterIndex, userId);
  try { return !!key && validDay(localStorage.getItem(key)); } catch { return false; }
}

export function readingDaySet(userId) {
  const days = new Set();
  const prefix = readerPrefix(userId, "activity");
  if (!prefix) return days;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix) || !/^[^_]+__\d+$/.test(key.slice(prefix.length))) continue;
      const value = localStorage.getItem(key);
      if (validDay(value)) days.add(value);
    }
  } catch { return new Set(); }
  return days;
}

// Keep older device-only flags untouched. Their reader is unknown.
const predictedKey = (bookId, chapterIndex, userId) =>
  JSON.stringify(["fw_read_pred_v2", userId, String(bookId), chapterIndex]);
export function hasPredicted(bookId, chapterIndex, userId) {
  if (!userId) return false;
  try { return localStorage.getItem(predictedKey(bookId, chapterIndex, userId)) === "1"; } catch { return false; }
}

async function checkReadingOwner(userId) {
  if (!userId) throw new Error("Sign in before sharing a hunch.");
  const me = await withTimeout(base44.auth.me({ fresh: true }), 6000, "reading-owner");
  if (me?.id !== userId) throw new Error("Reading account changed.");
  if (!isAdultConfirmed(userId)) throw new Error("Community access unavailable.");
}

// ── 2a. Progress row — anonymous "I reached chapter N" (feeds cohort milestones) ─────────────
// Optimistic local mark FIRST (markChapterRead), then a guarded fire-and-forget create. One
// progress row per device per chapter (the local read-key guards re-fires across sessions).
export function recordProgress(bookId, chapterIndex, userId) {
  if (hasReadLocally(bookId, chapterIndex, userId)) return true;
  // If device storage refused the mark, do not claim a Garden day or send a
  // progress row that cannot be deduplicated on the next tap.
  if (!markChapterRead(bookId, chapterIndex, userId)) return false;
  if (!isAdultConfirmed(userId)) return true;
  (async () => {
    try {
      const wh = await withTimeout(communityHash(userId), 6000, "Reading session");
      if (!wh) return;
      await checkReadingOwner(userId);
      // Hardened: write via the createCommunityPost dispatcher (asServiceRole; ReadingActivity
      // RLS-locked to admin) so the row carries no user id. Fire-and-forget, fail-open.
      await base44.functions.invoke("createCommunityPost", {
        action: "readingActivity.record",
        author_hash: wh, book_id: String(bookId), chapter_index: chapterIndex,
        kind: "progress", body: "",
      }).catch(() => null);
    } catch { /* fail-open — the local read-key already nourishes the garden */ }
  })();
  return true; // local Garden acknowledgement; the anonymous aggregate is best-effort
}

// ── 2b. Prediction — "guess the next chapter" (anonymous, aggregate-only) ─────────────────────
// Confirm the existing aggregate write before marking sent. Crisis-checking the
// text is the caller's responsibility (reuse the existing crisisCheck) BEFORE calling this.
export async function recordPrediction(bookId, chapterIndex, body, userId) {
  await checkReadingOwner(userId);
  const wh = await withTimeout(communityHash(userId), 6000, "prediction-session");
  const proof = communitySecret();
  if (!wh || !proof) throw new Error("Couldn't identify this reading session.");
  await checkReadingOwner(userId);
  const result = await withTimeout(base44.functions.invoke("createCommunityPost", {
    action: "readingActivity.record", user_id: userId, author_hash: wh, device_secret: proof,
    book_id: String(bookId), chapter_index: chapterIndex, kind: "prediction", body,
  }), 8000, "prediction-send");
  const data = result?.data ?? result;
  await checkReadingOwner(userId);
  if (data?.intercept === true) return { intercept: true };
  if (data?.ok !== true || data?.error || data.success === false || data.screened !== true ||
      data.book_id !== String(bookId) || data.chapter_index !== chapterIndex || data.recorded !== true) {
    throw new Error("Couldn't confirm the hunch.");
  }
  try { localStorage.setItem(predictedKey(bookId, chapterIndex, userId), "1"); } catch { /* server confirmed */ }
  return { ok: true };
}

// ── 2c. Club reflection — a reflection shared "to the room" (anonymous) ───────────────────────
// Crisis-check BEFORE calling.
export function recordClubReflection(bookId, chapterIndex, body, userId) {
  if (!userId) return;
  (async () => {
    try {
      const wh = await withTimeout(communityHash(userId), 6000, "Reading session");
      if (!wh) return;
      await checkReadingOwner(userId);
      await base44.functions.invoke("createCommunityPost", {
        action: "readingActivity.record",
        author_hash: wh, book_id: String(bookId), chapter_index: chapterIndex,
        kind: "club_reflection", body: String(body || "").slice(0, 600),
      }).catch(() => null);
    } catch { /* fail-open */ }
  })();
}

// ── reads (guarded, fail-open) ───────────────────────────────────────────────────────────────
// Cohort milestone: how many DISTINCT anonymous readers have reached >= chapterIndex. Returns a
// k-floored count, or null when below the floor (caller shows a warm line, never a number).
export async function cohortReachedCount(bookId, chapterIndex) {
  try {
    // Hardened: the aggregate is computed server-side by the createCommunityPost dispatcher
    // (asServiceRole) and returned already k-floored — the client never reads raw rows.
    const res = await base44.functions
      .invoke("createCommunityPost", { action: "readingActivity.cohort", book_id: String(bookId), chapter_index: chapterIndex })
      .catch(() => null);
    const data = res?.data ?? res ?? {};
    return typeof data?.count === "number" ? data.count : null;
  } catch { return null; }
}

// Prediction aggregate for {bookId, chapterIndex}: the distinct anonymous guesses, returned ONLY
// when there are at least REVEAL_K_FLOOR of them (warm whole, never whose-was-right). Dedups by
// author_hash (one guess per reader counts once). Returns [] below the floor.
export async function predictionAggregate(bookId, chapterIndex, userId) {
  await checkReadingOwner(userId);
  const result = await withTimeout(base44.functions.invoke("createCommunityPost", {
    action: "readingActivity.prediction", user_id: userId, book_id: String(bookId), chapter_index: chapterIndex,
  }), 8000, "prediction-reveal");
  await checkReadingOwner(userId);
  const data = result?.data ?? result;
  if (data?.ok !== true || data.error || data.success === false || data.screened !== true ||
      data.book_id !== String(bookId) || data.chapter_index !== chapterIndex ||
      !Array.isArray(data.lines) || (data.lines.length && data.lines.length < REVEAL_K_FLOOR) ||
      data.lines.some(line => typeof line !== "string" || !line.trim() || line.length > 600)) {
    throw new Error("The room is unavailable.");
  }
  return data.lines;
}
