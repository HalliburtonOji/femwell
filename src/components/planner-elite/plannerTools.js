import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { checkPlannerOwner, confirmCreate } from "./plannerDay";

// Only accept rows for the requested account and, for anchors, the precise day.
export async function readTools(entity, userId, filters = {}, limit = 100, skip = 0) {
  const query = { ...filters, user_id: userId };
  const rows = await withTimeout(base44.entities[entity].filter(query, "-created_date", limit, skip), 5000, entity);
  if (!Array.isArray(rows) || rows.error || rows.failed || rows.partial || rows.ok === false || rows.success === false) {
    throw new Error("Could not load this list");
  }
  const owned = rows.filter(row => row?.id && Object.entries(query).every(([field, value]) => row[field] === value));
  if (rows.some(row => !row?.id || row.error || row.failed || row.partial || row.ok === false || row.success === false) ||
      new Set(owned.map(row => row.id)).size !== owned.length ||
      (rows.length && rows.every(row => row.user_id !== userId))) {
    throw new Error("Could not load this list");
  }
  if (filters.id && (owned.length !== 1 || rows.length !== 1)) throw new Error("This entry changed. Reload it first.");
  return owned;
}

export async function saveTool(entity, original, patch, pending, active) {
  const userId = original?.user_id || patch.user_id;
  const identity = entity === "HabitLogs" ? { habit_type: patch.habit_type, date: patch.date } : {};
  const fields = Object.keys(patch).filter(field => !["updated_at", "created_at"].includes(field));
  const matches = row => row && fields.every(field => row[field] === patch[field]);
  const read = async id => {
    const rows = await readTools(entity, userId, { ...identity, ...(id ? { id } : {}) }, id ? 2 : 100);
    await checkPlannerOwner(userId);
    return rows;
  };
  await checkPlannerOwner(userId);
  if (!original) {
    if (entity === "HabitLogs") {
      const existing = await read();
      if (existing.length) {
        if (existing.length === 1 && matches(existing[0])) return existing[0];
        throw new Error("This anchor changed. Reload it first.");
      }
    }
    if (!active()) throw new Error("Account changed");
    const key = JSON.stringify([entity, userId, patch.title, identity]);
    return confirmCreate(entity, patch, key, pending, read, matches);
  }

  const [current] = await read(original.id);
  if (matches(current)) return current;
  const changed = ["title", "updated_at", "updated_date", "handed", "handed_to", "disposition",
    "status", "completed", "is_completed", "life_season"].some(field => current[field] !== original[field]);
  if (changed) throw new Error("This entry changed. Reload it first.");
  if (!active()) throw new Error("Account changed");
  await withTimeout(base44.entities[entity].update(original.id, patch), 6000, "Save");
  const [confirmed] = await read(original.id);
  if (!matches(confirmed)) throw new Error("Save not confirmed");
  return confirmed;
}
