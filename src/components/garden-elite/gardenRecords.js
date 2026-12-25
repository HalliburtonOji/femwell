import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";

export async function checkGardenOwner(userId) {
  const owner = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Garden");
  if (!userId || owner?.id !== userId || owner.error || owner.ok === false || owner.success === false) {
    throw new Error("Account changed");
  }
}

export function ownedGardenRows(rows, userId, limit = Infinity) {
  return Array.isArray(rows) && !rows.error && !rows.partial && !rows.failed && rows.ok !== false && rows.success !== false &&
    rows.length <= limit && rows.every(row => row?.id && row.user_id === userId && !row.error &&
      row.ok !== false && row.success !== false) && new Set(rows.map(row => row.id)).size === rows.length;
}

export async function readGardenRecords(entity, userId, fields = {}, limit = 60) {
  const rows = await withTimeout(base44.entities[entity].filter({ user_id: userId, ...fields }, "-created_date", limit), 6000, entity);
  if (!ownedGardenRows(rows, userId, limit)) throw new Error("Records unavailable");
  return rows.filter(row => Object.entries(fields).every(([name, value]) => row[name] === value));
}

// A retry reads back the previous intent before sending another create.
const pending = new Map();

export async function saveGardenRecord(entity, payload, identity) {
  const { user_id: userId } = payload;
  const key = JSON.stringify([entity, userId, identity]);
  const matches = row => row?.id && row.user_id === userId &&
    Object.entries(identity).every(([name, value]) => row[name] === value);
  await checkGardenOwner(userId);
  if (pending.has(key)) throw new Error("Still saving");
  pending.set(key, true);
  try {
    const previous = await readGardenRecords(entity, userId, identity, 2);
    await checkGardenOwner(userId);
    if (previous[0]) return previous[0];
    const created = await withTimeout(base44.entities[entity].create(payload), 6000, "Save").catch(() => null);
    const confirmed = matches(created) ? created : (await readGardenRecords(entity, userId, identity, 2))[0];
    await checkGardenOwner(userId);
    if (!matches(confirmed)) throw new Error("Save unconfirmed");
    return confirmed;
  } finally {
    pending.delete(key);
  }
}
