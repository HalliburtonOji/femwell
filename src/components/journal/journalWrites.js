import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { format } from "date-fns";

const fingerprint = ["text", "card_type", "card_color", "tags", "todo_items", "mood_rating",
  "session_date", "content_id", "content_key", "created_at", "created_date", "updated_date",
  "updated_at", "is_pinned", "program_key", "day_number", "prompt"];

const same = (row, expected, fields) => !!row && fields.every(field =>
  JSON.stringify(row[field]) === JSON.stringify(expected[field]));

async function verifyOwner(userId) {
  const account = await withTimeout(base44.auth.me({ fresh: true }), 3500, "Account");
  if (!userId || account?.id !== userId) throw new Error("Account changed");
}

async function readEntry(userId, query) {
  const rows = await withTimeout(
    base44.entities.JournalEntries.filter({ user_id: userId, ...query }, "-created_date", 2),
    5000, "Journal entry",
  );
  await verifyOwner(userId);
  if (!Array.isArray(rows) || rows.length > 1) throw new Error("Entry unavailable");
  const [row] = rows;
  if (row && (!row.id || row.user_id !== userId || !same(row, query, Object.keys(query)))) {
    throw new Error("Entry unavailable");
  }
  return row;
}

export async function changeEntry(userId, original, patch, pendingDelete) {
  if (!original?.id || original.user_id !== userId) throw new Error("Entry unavailable");
  await verifyOwner(userId);
  const query = { id: original.id };
  const before = await readEntry(userId, query);
  if (!patch && !before && pendingDelete.current === original.id) return null;
  const fields = patch && Object.keys(patch);
  const preserved = fingerprint.filter(field =>
    !fields?.includes(field) && !["updated_at", "updated_date"].includes(field));
  if (patch && same(before, patch, fields) && same(before, original, preserved)) return before;
  if (!same(before, original, fingerprint)) throw new Error("Entry changed");
  if (!patch) pendingDelete.current = original.id;
  await withTimeout(patch
    ? base44.entities.JournalEntries.update(original.id, patch)
    : base44.entities.JournalEntries.delete(original.id), 6000, "Journal change");
  const after = await readEntry(userId, query);
  if (patch ? !same(after, patch, fields) || !same(after, original, preserved) : !!after) {
    throw new Error("Change not confirmed");
  }
  if (!patch) pendingDelete.current = null;
  return after || null;
}

export async function createEntry(userId, fields, pending) {
  await verifyOwner(userId);
  const now = new Date();
  const payload = { ...fields, user_id: userId, session_date: format(now, "yyyy-MM-dd"), created_at: now.toISOString() };
  const key = JSON.stringify([userId, fields]);
  let attempt = pending.current;
  if (!attempt || attempt.key !== key) {
    attempt = { key, createdAt: payload.created_at, sessionDate: payload.session_date };
    pending.current = attempt;
    const request = base44.entities.JournalEntries.create(payload).then(row => {
      if (row?.id && (!row.user_id || row.user_id === userId)) attempt.id = row.id;
    });
    try {
      await withTimeout(request, 6000, "Save journal entry");
    } catch (error) {
      const status = error?.response?.status || error?.status;
      if ([400, 401, 403, 404, 422].includes(status)) pending.current = null;
      throw error;
    }
  }
  const saved = await readEntry(userId, attempt.id ? { id: attempt.id } : { created_at: attempt.createdAt });
  if (!same(saved, fields, Object.keys(fields)) || saved.session_date !== attempt.sessionDate) {
    throw new Error("Save not confirmed");
  }
  pending.current = null;
  return saved;
}
