// bookClubConfig — the curated Book Club seed (Community Phase 4, §P.2.2).
//
// One curated pick at a time. Reading happens in the EXISTING BookReader
// (/BookReader?gutenberg_id=N — free public-domain) so there is no new reader. The pick +
// its spoiler-safe checkpoints ship here so the club is live immediately; once Halli sets a
// real BookClubPick entity (active:true) + ClubCheckpoints, the client prefers those. Notes
// (ClubNote) are the live interactive data, keyed by pick_key. Soft progress only — never a
// "books-read" leaderboard or streak.
//
// Progress is self-attested + device-local (anonymous, like reactions/qotd/circle-joins): a
// checkpoint's discussion unlocks only when YOU say you've reached it → spoiler-safe AND
// latecomer-safe. (Auto-unlock from live reader progress is a later refinement.)

import { base44 } from "@/api/base44Client";
import { readMembership, writeMembership } from "./membershipStorage";

export const SEED_PICK = {
  pick_key: "littlewomen-2026q3",
  gutenberg_id: "514",                 // Little Women — Louisa May Alcott (Project Gutenberg)
  title: "Little Women",
  author: "Louisa May Alcott",
  host_intro:
    "Our first read together. Four sisters, one cramped house, and the whole of a life — ambition, love, money worries, grief, growing up — long before anyone called it that. Read it however you like; lurking counts. I'll meet you at each checkpoint.",
  cadence: "Six weeks · no rush, no streak",
  trigger_warnings: ["Serious illness and the loss of a family member", "Period-typical views on marriage and women's roles"],
  checkpoints: [
    { index: 0, label: "Up to the first Christmas", jess_prompt: "Each sister carries the hard winter differently. Which one did you recognise — in yourself, or in someone you love?" },
    { index: 1, label: "Through Meg's choices", jess_prompt: "Meg weighs a comfortable life against a true one. Have you ever made that trade — either way?" },
    { index: 2, label: "Beth's chapters", jess_prompt: "This stretch is tender (see the content note). What did it stir? No need to be eloquent — a few words is plenty." },
    { index: 3, label: "To the end", jess_prompt: "They each became someone. Which ending felt most like a kindness to the girl she started as?" },
  ],
};

// device-local self-attested progress (highest checkpoint index reached; -1 = none yet).
// A checkpoint i is unlocked only when reached >= i → spoiler-safe, including checkpoint 0.
export function clubReached(pickKey, ownerId) {
  if (!validClubPickKey(pickKey)) return -1;
  const value = readMembership(ownerId, "checkpoint", pickKey);
  if (value === null || !/^(0|[1-9]\d*)$/.test(value)) return -1;
  const index = Number(value);
  return Number.isSafeInteger(index) ? index : -1;
}

export function setClubReached(pickKey, idx, ownerId) {
  if (!validClubPickKey(pickKey) || !Number.isSafeInteger(idx) || idx < 0) return -1;
  const current = clubReached(pickKey, ownerId);
  if (current >= idx) return current;
  writeMembership(ownerId, "checkpoint", pickKey, idx);
  const confirmed = clubReached(pickKey, ownerId);
  if (confirmed < idx) return -1;
  window.dispatchEvent(new CustomEvent("fw_club_checkpoint_changed", { detail: { userId: ownerId, pickKey } }));
  return confirmed;
}

// Never substitute another book on error or borrow the seed's spoiler prompts.
export function validClubPickKey(key) {
  return typeof key === "string" && /^[a-zA-Z0-9_-]{1,160}$/.test(key);
}

function completePage(rows, limit) {
  const failed = value => value?.error || value?.failed || value?.partial || value?.partialFailure ||
    value?.truncated || value?.has_more || value?.hasMore || value?.readError || value?.syncError ||
    value?.ok === false || value?.success === false || value?.saved === false || value?.confirmed === false ||
    ["failed", "error", "partial"].includes(value?.status);
  return Array.isArray(rows) && !failed(rows) && rows.length <= limit && !(rows.total > rows.length) &&
    Array.from(rows).every(row => row && typeof row === "object" && !Array.isArray(row) && !failed(row));
}

export async function loadBookClubPick(requestedPickKey = null) {
  const exact = requestedPickKey !== null;
  if (exact && !validClubPickKey(requestedPickKey)) return null;
  const picks = await base44.entities.BookClubPick.filter(exact ? { pick_key: requestedPickKey } : { active: true }, "-created_date", 1);
  if (!completePage(picks, 1)) throw new Error("Couldn't load the book club.");
  const pick = picks.find(row => validClubPickKey(row?.pick_key) && typeof row?.title === "string" && row.title.trim() &&
    (exact ? row.pick_key === requestedPickKey : row.active !== false));
  if (!pick) {
    if (picks.length) throw new Error("Couldn't identify the requested club book.");
    if (exact && requestedPickKey !== SEED_PICK.pick_key) return null;
    return { ...SEED_PICK, _origin: "seed" };
  }
  const rows = await base44.entities.ClubCheckpoint.filter({ pick_key: pick.pick_key }, "index", 150);
  if (!completePage(rows, 150)) throw new Error("Couldn't load the club checkpoints.");
  const indexes = new Set();
  const checkpoints = rows.filter(row => {
    if (row.pick_key !== pick.pick_key || !Number.isSafeInteger(row.index) || row.index < 0 ||
        typeof row.label !== "string" || !row.label.trim() || indexes.has(row.index)) return false;
    indexes.add(row.index); return true;
  }).sort((a, b) => a.index - b.index);
  return { ...pick, gutenberg_id: pick.gutenberg_id ? String(pick.gutenberg_id) : null, checkpoints, _origin: "live" };
}
