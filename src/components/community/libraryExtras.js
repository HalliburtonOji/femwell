// Library substance (#4) — mood/theme discovery shelves + reading-progress + buddy-read helpers.
// All on EXISTING entities: BuddyRead (client create/read is permitted — update/delete admin-locked),
// reading progress is device-local (localStorage), mood shelves are a curated client constant. No new
// backend. Whole-life, never a health list up front (a midlife/peri shelf sits BESIDE romance & thrillers).
import { base44 } from "@/api/base44Client";
import { crisisCheck } from "@/components/community/communityConfig";
import { submitReport } from "./communityReport";
import { checkCommunityOwner, communityAuthor } from "./communityRooms";
import { readMembership, writeMembership } from "./membershipStorage";
import { withTimeout } from "@/utils/safeEntity";

// ── MOOD / THEME SHELVES — curated, whole-life. Each book: { title, author, tag }. ──
export const MOOD_SHELVES = [
  { key: "hug", label: "A warm hug", sub: "gentle, comforting reads",
    books: [
      { title: "The House in the Cerulean Sea", author: "TJ Klune", tag: "cosy & kind" },
      { title: "A Man Called Ove", author: "Fredrik Backman", tag: "grumpy-sweet" },
      { title: "The Enchanted April", author: "Elizabeth von Arnim", tag: "sun-warmed" },
      { title: "Anne of Green Gables", author: "L. M. Montgomery", tag: "comfort classic" },
    ] },
  { key: "twisty", label: "Twisty & gripping", sub: "can't-put-it-down",
    books: [
      { title: "The Silent Patient", author: "Alex Michaelides", tag: "one-sitting" },
      { title: "Gone Girl", author: "Gillian Flynn", tag: "sharp & dark" },
      { title: "The Thursday Murder Club", author: "Richard Osman", tag: "cosy crime" },
      { title: "Rebecca", author: "Daphne du Maurier", tag: "gothic classic" },
    ] },
  { key: "hopeful", label: "Hopeful", sub: "lifts you a little",
    books: [
      { title: "The Midnight Library", author: "Matt Haig", tag: "second chances" },
      { title: "Tomorrow, and Tomorrow, and Tomorrow", author: "Gabrielle Zevin", tag: "big-hearted" },
      { title: "A Little Life (with care)", author: "Hanya Yanagihara", tag: "tender, heavy" },
      { title: "Small Things Like These", author: "Claire Keegan", tag: "quiet grace" },
    ] },
  { key: "swoony", label: "Swoony", sub: "romance to fall into",
    books: [
      { title: "Beach Read", author: "Emily Henry", tag: "witty & warm" },
      { title: "The Kiss Quotient", author: "Helen Hoang", tag: "heartfelt" },
      { title: "Persuasion", author: "Jane Austen", tag: "slow-burn classic" },
      { title: "Red, White & Royal Blue", author: "Casey McQuiston", tag: "joyful" },
    ] },
  { key: "midlife", label: "Midlife & the shift", sub: "peri, menopause, becoming",
    books: [
      { title: "The Change", author: "Kirsten Miller", tag: "menopause, unleashed" },
      { title: "Hagitude", author: "Sharon Blackie", tag: "second-half power" },
      { title: "Still Hot!", author: "Kaye & Gibson", tag: "honest & funny" },
      { title: "What Fresh Hell Is This?", author: "Heather Corinna", tag: "peri, plainly" },
    ] },
  { key: "funny", label: "Quietly funny", sub: "a proper laugh",
    books: [
      { title: "Bridget Jones's Diary", author: "Helen Fielding", tag: "timeless" },
      { title: "Nora Ephron: I Feel Bad About My Neck", author: "Nora Ephron", tag: "wry & wise" },
      { title: "Where'd You Go, Bernadette", author: "Maria Semple", tag: "smart-silly" },
      { title: "Good Omens", author: "Pratchett & Gaiman", tag: "delightful" },
    ] },
];

// ── reading progress — device-local, per book_key (0–100). Spoiler-safe: gates buddy notes. ──
export function readProgress(bookKey, ownerId) {
  const pct = Number(readMembership(ownerId, "reading", bookKey));
  return Number.isInteger(pct) && pct >= 0 && pct <= 100 ? pct : 0;
}
export function setReadProgress(bookKey, pct, ownerId) {
  if (!Number.isFinite(pct)) return false;
  const value = String(Math.max(0, Math.min(100, Math.round(pct))));
  writeMembership(ownerId, "reading", bookKey, value);
  return readMembership(ownerId, "reading", bookKey) === value;
}
export const progressLabel = (pct) => pct <= 0 ? "Not started" : pct >= 100 ? "Finished" : pct < 34 ? "Just begun" : pct < 67 ? "Partway in" : "Nearly there";

const failed = value => value?.error || value?.failed || value?.partial || value?.partialFailure ||
  value?.truncated || value?.has_more || value?.hasMore || value?.readError || value?.syncError ||
  value?.ok === false || value?.success === false || value?.saved === false || value?.confirmed === false ||
  ["failed", "error", "partial"].includes(value?.status);
const validId = id => typeof id === "string" && !!id.trim();

function completeBuddyPage(rows, limit) {
  return Array.isArray(rows) && !failed(rows) && rows.length <= limit && !(rows.total > rows.length) &&
    Array.from(rows).every(row => validId(row?.id) && !failed(row)) && new Set(rows.map(row => row.id)).size === rows.length;
}

// ── buddy reads — on the BuddyRead entity (client create + read; hidden flag = admin moderation).
// A note is short, crisis-checked client-side before write, and carries the writer's progress so the
// UI can spoiler-gate it. Deeper conversation still routes to the fully-moderated readers' corner. ──
// The note is SCREENED SERVER-SIDE before it's stored (crisis + banned + OpenAI, via the note.create
// dispatcher, asServiceRole; the entity's create is admin-only so it can't be bypassed). The server
// prepends the "[pct%]" spoiler-gate prefix. A crisis note routes her to support; an unkind/flagged
// note is held — she still joins, just without the note.
export async function joinBuddyRead(user, book_key, title, alias, note, pct, receipt) {
  const clean = String(note || "").trim().slice(0, 240);
  if (clean && crisisCheck(clean).intercept) return { intercept: true };
  try {
    const author = await communityAuthor(user?.id);
    if (author !== alias?.hash) throw new Error("Reading identity unavailable");
    const value = Math.max(0, Math.min(100, Math.round(pct || 0)));
    const matches = (row, held) => validId(row?.id) && row.book_key === book_key && row.author_hash === author &&
      row.hidden === false && !row.private && !row.is_private && (!row.visibility || row.visibility === "public") &&
      (!row.status || row.status === "visible") && row.note === (clean && !held ? `[${value}%] ${clean}` : "");
    let pending = receipt;
    if (!pending) {
      const r = await withTimeout(base44.functions.invoke("createCommunityPost", {
        action: "note.create", note_kind: "buddy", user_id: user.id,
        author_hash: author, alias: alias.name || "A reader",
        book_key, title: String(title || "").slice(0, 200), note: clean, pct: value,
      }), 15000, "Reading buddies");
      const d = r?.data ?? r;
      await checkCommunityOwner(user.id);
      if (d?.intercept) return { intercept: true };
      if (d?.ok !== true || !matches(d.row, d.note_held === true)) return { error: true };
      pending = { id: d.row.id, held: d.note_held === true };
      if (failed(r) || failed(d) || failed(d.row)) return { error: true, receipt: pending };
    }
    if (!validId(pending.id) || typeof pending.held !== "boolean") return { error: true };
    try {
      const rows = await withTimeout(base44.entities.BuddyRead.filter({ id: pending.id }, "-created_date", 1), 7000, "Confirm reading buddy");
      await checkCommunityOwner(user.id);
      if (completeBuddyPage(rows, 1) && rows.length === 1 && rows[0].id === pending.id && matches(rows[0], pending.held)) {
        return { ok: true, row: rows[0], note_held: pending.held };
      }
    } catch { /* A retry can verify the same receipt without posting twice. */ }
    return { error: true, receipt: pending };
  } catch { return { error: true }; }
}
// report a buddy note (server +1s report_count → auto-hides past the threshold).
export async function reportBuddy(user, row_id) {
  try {
    return await submitReport(user, "buddy", row_id, async () => {
      const r = await base44.functions.invoke("createCommunityPost", { action: "note.report", note_kind: "buddy", user_id: user.id, row_id });
      const result = r?.data ?? r;
      if (failed(r) || failed(result)) throw new Error("Report unconfirmed");
      return result;
    });
  } catch { return { error: true }; }
}
export async function buddiesFor(book_key, ownerId) {
  await checkCommunityOwner(ownerId);
  const rows = await withTimeout(base44.entities.BuddyRead.filter({ book_key, hidden: false }, "-created_date", 60), 7000, "Reading buddies");
  await checkCommunityOwner(ownerId);
  if (!completeBuddyPage(rows, 60)) throw new Error("Reading buddies unavailable");
  return rows;
}
// parse "[40%] text" back into { pct, text } for spoiler-gating
export function parseBuddyNote(note) {
  const m = String(note || "").match(/^\[(\d{1,3})%\]\s*([\s\S]*)$/);
  if (m) return { pct: Math.max(0, Math.min(100, Number(m[1]))), text: m[2] };
  return { pct: 0, text: String(note || "") };
}
