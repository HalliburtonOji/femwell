// companionShare.js — the COMMUNITY "Garden of Gardens" (Phase 3).
//
// A calm, anonymous meadow of OTHER users' companions: PRESENCE, not ranking. It is
// strictly OPT-IN (off by default) and strictly NON-personal. Only a small snapshot ever
// travels — form, life-stage, season colour, accent, and (optionally) the chosen companion
// NAME if she opts to include it. NEVER email / cycle / journal / mood / real name / user_id.
//
// Anonymity-first like Echo: every row is keyed ONLY by a device-derived `author_hash`
// (reusing the existing communityHash — distinct namespace from echo/witness/twin). The
// hash is the dedupe key (one share per device), so toggling on UPDATES her own row and
// toggling off HIDES it.
//
// Preserve the device identity and disclosure choices. Only a confirmed
// read or write can change the displayed tier for the signed-in account.

import { base44 } from "@/api/base44Client";
import { communityHash } from "@/components/community/communityAnon";
import { withTimeout } from "@/utils/safeEntity";

const tiers = new Map();
const writes = new Map();

export function isShared(userId) {
  return ["my-flower", "named"].includes(tiers.get(userId));
}

export function isNameShared(userId) {
  return tiers.get(userId) === "named";
}

async function ownerHash(userId) {
  if (!userId || (await withTimeout(base44.auth.me(), 3500, "Account"))?.id !== userId) {
    throw new Error("Account unavailable");
  }
  const key = await communityHash(userId);
  if (!key) throw new Error("Sharing unavailable");
  return key;
}

async function readRows(author_hash) {
  const rows = await withTimeout(
    base44.entities.CompanionShare.filter({ author_hash }, "-created_date", 50),
    5000, "Garden sharing",
  );
  if (!Array.isArray(rows) || rows.some(row => !row?.id || row.author_hash !== author_hash)) {
    throw new Error("Sharing status unavailable");
  }
  return rows;
}

export async function loadShareTier(userId) {
  const key = await ownerHash(userId);
  const rows = await readRows(key);
  const shared = rows.filter(row => row.opted_in === true);
  const tier = shared.some(row => row.display_name) ? "named" : shared.length ? "my-flower" : "veiled";
  if (await ownerHash(userId) !== key) throw new Error("Account changed");
  tiers.set(userId, tier);
  return tier;
}

// Build the NON-personal snapshot. This is the ONLY data that ever leaves the device.
// Defensive: we whitelist exactly the harmless fields and nothing else can be passed in.
function snapshot(author_hash, { form_key, stage_key, accent, season, display_name }, includeName) {
  return {
    author_hash,
    form_key: String(form_key || "peony"),
    stage_key: String(stage_key || "seed"),
    accent: String(accent || "#A8893F"),
    season: String(season || "spring"),
    display_name: includeName ? String(display_name || "").slice(0, 40) : "",
    opted_in: true,
  };
}

async function changeShare(userId, snap, withName) {
  if (writes.has(userId)) throw new Error("Sharing update in progress");
  writes.set(userId, true);
  try {
    const key = await ownerHash(userId);
    const rows = await readRows(key);
    if (await ownerHash(userId) !== key) throw new Error("Account changed");

    if (!snap) {
      for (const row of rows.filter(row => row.opted_in || row.display_name)) {
        await withTimeout(base44.entities.CompanionShare.update(row.id, {
          opted_in: false, display_name: "",
        }), 6000, "Hide bloom");
      }
    } else {
      const body = snapshot(key, snap, withName);
      if (withName && !body.display_name) throw new Error("Choose a name first");
      if (rows.length > 1) throw new Error("Multiple shares found");
      if (rows[0]) await withTimeout(base44.entities.CompanionShare.update(rows[0].id, body), 6000, "Share bloom");
      else await withTimeout(base44.entities.CompanionShare.create(body), 6000, "Share bloom");
    }

    const tier = await loadShareTier(userId);
    const expected = !snap ? "veiled" : withName ? "named" : "my-flower";
    if (tier !== expected) throw new Error("Sharing update unconfirmed");
    return tier;
  } finally {
    writes.delete(userId);
  }
}

export function optIntoSharedGarden(userId, snap, withName) {
  return changeShare(userId, snap || {}, !!withName);
}

export function optOutOfSharedGarden(userId) {
  return changeShare(userId, null, false);
}

// ── READ the meadow — other companions, growing alongside (fail-open) ────────
// Returns a calm list of NON-personal snapshots (presence). We exclude my own row (by
// author_hash) so she sees OTHERS, and only return opted_in rows. No counts-as-score, no
// likes, no ranking — the caller renders a wandering meadow of blooms. Capped read.
export async function loadSharedGarden(userId, limit = 60, { strict = false } = {}) {
  try {
    const myHash = userId ? await communityHash(userId) : null;
    const rows = await withTimeout(base44.entities.CompanionShare
      .filter({ opted_in: true }, "-created_date", 200), 6000, "Garden meadow");
    if (!Array.isArray(rows)) throw new Error("Meadow unavailable");
    const out = [];
    const seen = new Set();
    for (const r of (Array.isArray(rows) ? rows : [])) {
      if (!r || !r.author_hash) continue;
      if (r.opted_in !== true) continue;
      if (myHash && r.author_hash === myHash) continue; // others, not me
      if (seen.has(r.author_hash)) continue;            // one bloom per anonymous gardener
      seen.add(r.author_hash);
      out.push({
        author_hash: r.author_hash,
        form_key: r.form_key || "peony",
        stage_key: r.stage_key || "blooming",
        accent: r.accent || "#A8893F",
        season: r.season || "spring",
        display_name: r.display_name || "",
      });
      if (out.length >= limit) break;
    }
    return out;
  } catch (error) {
    if (strict) throw error;
    return [];
  }
}
