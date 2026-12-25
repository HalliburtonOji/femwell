// garden.js — the ACCUMULATING garden (Companion Direction B, Phase 1).
//
// A chapter = a calendar month (YYYY-MM). The CURRENT chapter is the live companion; each
// PAST month is a kept plant. As months pass, /Garden becomes a wanderable record of the
// seasons she's moved through — June's bloom beside May's. Guilt-free: a quiet month is
// still a kept chapter; nothing dies, a new chapter begins fresh.
//
// Persistence mirrors companion.js: a localStorage cache renders instantly + survives offline,
// and every entity write is guarded + FIRE-AND-FORGET (never awaited on a UI path) so a wedged
// backend can't block or break the garden [[base44-fetch-no-timeout-hangs]]. Reads fail open.

import { base44 } from "@/api/base44Client";
import { saveGardenRecord } from "@/components/garden-elite/gardenRecords";

// ── chapter keys / labels ──────────────────────────────────────────────
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function monthOf(dayStr) { return String(dayStr || "").slice(0, 7); }            // "2026-05-14" -> "2026-05"
export function currentChapterKey() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }
export function chapterLabel(key) { const [y, m] = String(key || "").split("-"); const mi = (parseInt(m, 10) || 1) - 1; return `${MONTHS[mi] || "—"} ${y || ""}`.trim(); }

// season (UK / N-hemisphere) drives the archived plant's colour — honest + deterministic,
// so we never fabricate a historical cycle phase we don't have.
const SEASONS = {
  spring: { name: "spring", color: "#8FAF8F" },
  summer: { name: "summer", color: "#D4AF37" },
  autumn: { name: "autumn", color: "#C17B4E" },
  winter: { name: "winter", color: "#8E6E8E" },
};
export function seasonOf(key) {
  const m = parseInt(String(key || "").split("-")[1], 10) || 1;
  if (m >= 3 && m <= 5) return "spring";
  if (m >= 6 && m <= 8) return "summer";
  if (m >= 9 && m <= 11) return "autumn";
  return "winter";
}
export const seasonColor = (name) => (SEASONS[name] || SEASONS.spring).color;

// friendly noun for the life-area tended most that chapter
export const AREA_NOUN = {
  journal: "your journal", nutrition: "what you ate & drank", checkins: "your check-ins",
  cycle: "your cycle notes", programs: "a practice kept", planner: "the days you planned",
  community: "the community", reading: "time with a book",
};

// ── BRANCHING (Phase 2): the chapter's plant FORM is shaped by the life-area she tended most
// that chapter, so two women's gardens differ and her own changes chapter to chapter. A
// rest-heavy / quiet chapter becomes a calm evergreen (fern) — rest is growth, not absence. ──
const FORM_FOR_AREA = {
  journal: "foxglove",   // an ink-and-script spire — the writing season
  nutrition: "poppy",    // a seed-headed, fruiting bloom — the nourishing season
  checkins: "peony",     // round + full — the tending-your-body season
  cycle: "peony",
  community: "forget",   // forget-me-not — grows in a little cluster (you weren't alone)
  programs: "daisy",     // structured, steady rays — the practice season
  planner: "daisy",
  reading: "forget",     // a book read in company — clustered, shared
};
const REST_THRESHOLD = 4; // a chapter with <= this many active days reads as a resting season
// returns a form KEY for a chapter given its dominant area + how active it was
export function formKeyForChapter(topArea, activeDays) {
  if ((activeDays || 0) <= REST_THRESHOLD || !topArea) return "fern"; // rest is growth — a calm evergreen
  return FORM_FOR_AREA[topArea] || "peony";
}

// ── group engagement day-sets into months ──────────────────────────────
// areaSets = { area: Set<"YYYY-MM-DD"> }. Returns { "YYYY-MM": {activeDays, areaDays:{area:int},
// topArea, engagement} } for every month present. `engagement` = total area-days that month
// (the basis for the chapter plant's growth stage), comparable across chapters.
export function groupByMonth(areaSets) {
  const out = {};
  for (const [area, set] of Object.entries(areaSets || {})) {
    for (const d of set) {
      const m = monthOf(d);
      if (!out[m]) out[m] = { days: new Set(), areaDays: {} };
      out[m].days.add(d);
      out[m].areaDays[area] = (out[m].areaDays[area] || 0) + 1;
    }
  }
  const res = {};
  for (const [m, v] of Object.entries(out)) {
    const entries = Object.entries(v.areaDays);
    const topArea = entries.sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    const engagement = entries.reduce((s, [, n]) => s + n, 0);
    res[m] = { activeDays: v.days.size, areaDays: v.areaDays, topArea, engagement };
  }
  return res;
}

// ── local cache (instant render + offline) ─────────────────────────────
const keyFor = (userId) => "fw_garden_chapters_" + String(userId || "anon");
export function localChapters(userId) {
  try { const a = JSON.parse(localStorage.getItem(keyFor(userId)) || "[]"); return Array.isArray(a) ? a : []; }
  catch { return []; }
}
function cacheChapters(userId, arr) { try { localStorage.setItem(keyFor(userId), JSON.stringify(arr)); } catch { /* ignore */ } }
function mergeByKey(...lists) {
  const map = new Map();
  for (const list of lists) for (const ch of (list || [])) if (ch && ch.chapter_key) map.set(ch.chapter_key, { ...map.get(ch.chapter_key), ...ch });
  return [...map.values()].sort((a, b) => String(b.chapter_key).localeCompare(String(a.chapter_key)));
}

// ── cross-device load ──────────────────────────────────────────────────
export async function loadGardenChapters(userId, { strict = false } = {}) {
  if (!userId) return localChapters(userId);
  try {
    const rows = await base44.entities.GardenChapter.filter({ user_id: userId }, "-chapter_key", 200);
    if (!Array.isArray(rows) || rows.some(row => row?.user_id !== userId || !row.id || !row.chapter_key)) throw new Error("Chapter lookup unavailable");
    const norm = rows.map((r) => {
      return {
        chapter_key: r.chapter_key, label: r.label, life_stage: r.life_stage, form_key: r.form_key,
        accent: r.accent, stage_key: r.stage_key, season: r.season, top_area: r.top_area,
        active_days: r.active_days, summary: r.summary,
      };
    });
    const merged = mergeByKey(localChapters(userId), norm);
    cacheChapters(userId, merged);
    return merged;
  } catch (error) {
    if (strict) throw error;
    return localChapters(userId);
  }
}

// A confirmed chapter is immutable. Failed requests keep the local copy and
// remain eligible for a later retry, even after a page reload.
const pendingKey = userId => `fw_garden_pending_chapters_${userId}`;
export function pendingChapters(userId) {
  try {
    const keys = JSON.parse(localStorage.getItem(pendingKey(userId)) || "[]");
    return Array.isArray(keys) ? keys : [];
  } catch { return []; }
}

function markPending(userId, key, pending) {
  const keys = new Set(pendingChapters(userId));
  if (pending) keys.add(key);
  else keys.delete(key);
  try { localStorage.setItem(pendingKey(userId), JSON.stringify([...keys])); } catch { /* offline cache unavailable */ }
}

// Keep the local archive immediate while backfilling older months one at a time.
// A second refresh joins an in-flight upload instead of queuing it again.
const chapterUploads = new Map();

export async function archiveChapter(userId, row) {
  if (!userId || !row?.chapter_key) return false;
  const queue = chapterUploads.get(userId) || new Map();
  if (queue.has(row.chapter_key)) return queue.get(row.chapter_key);
  const existing = localChapters(userId);
  const local = existing.find(chapter => chapter.chapter_key === row.chapter_key);
  if (local && !pendingChapters(userId).includes(row.chapter_key)) return true;
  if (!local) cacheChapters(userId, mergeByKey(existing, [row]));
  markPending(userId, row.chapter_key, true);
  const body = {
    user_id: userId, chapter_key: row.chapter_key, label: row.label, life_stage: row.life_stage || "",
    form_key: row.form_key || "", accent: row.accent || "", stage_key: row.stage_key || "",
    season: row.season || "", top_area: row.top_area || "", active_days: row.active_days || 0,
    summary: row.summary || "", archived_at: new Date().toISOString(),
  };
  const previous = [...queue.values()].at(-1);
  const upload = (async () => {
    await previous;
    try {
      await saveGardenRecord("GardenChapter", body, { chapter_key: row.chapter_key });
      markPending(userId, row.chapter_key, false);
      return true;
    } catch {
      return false;
    } finally {
      queue.delete(row.chapter_key);
      if (!queue.size) chapterUploads.delete(userId);
    }
  })();
  queue.set(row.chapter_key, upload);
  chapterUploads.set(userId, queue);
  return upload;
}
