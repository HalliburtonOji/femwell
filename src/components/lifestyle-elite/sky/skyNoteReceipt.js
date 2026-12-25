import { base44 } from "@/api/base44Client";
import { settingsAccount } from "@/components/profile/profileData";
import { withTimeout } from "@/utils/safeEntity";
import { localSkyDay } from "./skyLessons";

function validNote(row, owner) {
  return !!row && row.user_id === owner && typeof row.id === "string" && !!row.id.trim() &&
    typeof row.text === "string" && !!row.text.trim() && !row.error && !row.partial && !row.failed &&
    row.ok !== false && row.success !== false;
}

async function checkOwner(owner, active) {
  if (!owner || !active()) throw new Error("Diary closed");
  const account = await settingsAccount(owner);
  if (!active() || account.partial || account.failed) throw new Error("Account unavailable");
}

async function notePage(owner, identity, size, skip = 0) {
  const rows = await withTimeout(base44.entities.SkyNote.filter(
    { user_id: owner, ...identity }, "-created_date", size, skip,
  ), 6000, "Sky diary");
  if (!Array.isArray(rows) || rows.length > size || rows.error || rows.partial || rows.failed ||
      rows.ok === false || rows.success === false || rows.some(row => !validNote(row, owner))) {
    throw new Error("Unverified Sky diary");
  }
  return rows;
}

export async function readPrivateNotes(owner, active) {
  const seen = new Set();
  const notes = [];
  const size = 40;
  await checkOwner(owner, active);
  for (;;) {
    const rows = await notePage(owner, {}, size, notes.length);
    await checkOwner(owner, active);
    for (const row of rows) {
      if (seen.has(row.id)) throw new Error("Duplicate Sky note");
      seen.add(row.id);
      notes.push(row);
    }
    if (rows.length < size) return notes;
  }
}

// Keep the exact submission until an owned read confirms it. A timeout cannot
// cancel the original POST, so a retry checks its timestamp before writing again.
export async function keepSkyNote(owner, text, moon, pending, active) {
  await checkOwner(owner, active);
  let intent = pending.current;
  if (intent && (intent.body.user_id !== owner || intent.body.text !== text)) throw new Error("Review the pending note");
  if (!intent) {
    const now = new Date().toISOString();
    const body = { user_id: owner, text, moon_phase: moon || "", date: localSkyDay(), created_at: now, updated_at: now };
    intent = { body };
    pending.current = intent;
    intent.request = base44.entities.SkyNote.create(body).then(row => {
      if (row?.id && row.user_id === owner) intent.id = row.id;
      return row;
    }).catch(() => { intent.rejected = true; return null; });
  }
  const receipt = await withTimeout(intent.request, 6000, "Saving Sky note");
  await checkOwner(owner, active);
  if (receipt && (receipt.error || receipt.failed || receipt.partial || receipt.ok === false || receipt.success === false)) {
    intent.rejected = true;
    intent.request = Promise.resolve(null);
    throw new Error("Sky note unconfirmed");
  }
  if (receipt?.user_id != null && receipt.user_id !== owner) throw new Error("Account changed");
  const identity = intent.id ? { id: intent.id } : { created_at: intent.body.created_at };
  const rows = await notePage(owner, identity, 2);
  await checkOwner(owner, active);
  const [row] = rows;
  if (intent.rejected && !rows.length) pending.current = null;
  if (rows.length !== 1 || row.text !== text || row.date !== intent.body.date ||
      row.moon_phase !== intent.body.moon_phase || Object.entries(identity).some(([key, value]) => row[key] !== value)) {
    throw new Error("Sky note unconfirmed");
  }
  pending.current = null;
  return row;
}
