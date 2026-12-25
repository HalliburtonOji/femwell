import { base44 } from "@/api/base44Client";
import { createPageUrl } from "@/utils";
import { withTimeout } from "@/utils/safeEntity";

const pageSize = 100;
const pending = new Map();

function validId(value) {
  return typeof value === "string" && value.trim().length > 0;
}

async function requireOwner(userId) {
  if (!validId(userId)) throw new Error("Account required");
  const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (account?.id !== userId) throw new Error("Account changed");
}

async function readRows(entity, query, idField) {
  const rows = new Map();
  const fields = Object.entries(query);
  for (;;) {
    const page = await withTimeout(
      entity.filter(query, "-created_date", pageSize, rows.size),
      6000, "Bookmarks",
    );
    if (!Array.isArray(page) || page.length > pageSize) throw new Error("Bookmarks unavailable");
    for (const row of page) {
      if (!validId(row?.id) || rows.has(row.id) || !validId(row[idField]) ||
          fields.some(([field, value]) => row[field] !== value)) {
        throw new Error("Bookmark records changed");
      }
      rows.set(row.id, row);
    }
    if (page.length < pageSize) return [...rows.values()];
    await requireOwner(query.user_id);
  }
}

async function readBookmarks(userId, id) {
  await requireOwner(userId);
  const legacyQuery = { user_id: userId };
  const savedQuery = { user_id: userId, item_type: "CONTENT" };
  if (id !== undefined) {
    legacyQuery.content_id = id;
    savedQuery.item_id = id;
  }
  const [legacy, saved] = await Promise.all([
    readRows(base44.entities.ContentBookmarks, legacyQuery, "content_id"),
    readRows(base44.entities.SavedItems, savedQuery, "item_id"),
  ]);
  await requireOwner(userId);
  return { legacy, saved };
}

export async function loadExploreBookmarks(userId) {
  const { legacy, saved } = await readBookmarks(userId);
  return new Set([...legacy.map(row => row.content_id), ...saved.map(row => row.item_id)]);
}

async function updateBookmark(userId, id, item, save) {
  const { legacy, saved } = await readBookmarks(userId, id);
  if (Boolean(legacy.length || saved.length) === save) return save;

  if (save) {
    await requireOwner(userId);
    await withTimeout(base44.entities.SavedItems.create({
      user_id: userId,
      item_type: "CONTENT",
      item_id: id,
      title: item?.title || "Saved content",
      preview_text: item?.summary || "",
      meta_json: JSON.stringify({ route: createPageUrl("ContentPlayer") + "?id=" + encodeURIComponent(id) }),
    }), 6000, "Save bookmark");
  } else {
    for (const [entity, rows] of [
      [base44.entities.ContentBookmarks, legacy],
      [base44.entities.SavedItems, saved],
    ]) {
      for (const row of rows) {
        await requireOwner(userId);
        await withTimeout(entity.delete(row.id), 6000, "Remove bookmark");
      }
    }
  }

  const confirmed = await readBookmarks(userId, id);
  if (Boolean(confirmed.legacy.length || confirmed.saved.length) !== save) {
    throw new Error("Bookmark change unconfirmed");
  }
  return save;
}

// Serialise taps on the same item so a retry checks the previous write first.
export async function saveExploreBookmark(userId, item, save) {
  const id = typeof item === "string" ? item : item?.id;
  if (!validId(userId) || !validId(id) || typeof save !== "boolean") {
    throw new Error("Invalid bookmark request");
  }
  const key = JSON.stringify([userId, id]);
  const previous = pending.get(key) || Promise.resolve();
  const operation = previous.catch(() => {}).then(() => updateBookmark(userId, id, item, save));
  pending.set(key, operation);
  try {
    return await operation;
  } finally {
    if (pending.get(key) === operation) pending.delete(key);
  }
}
