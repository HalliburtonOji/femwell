import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";

const pending = new Map();

function complete(value) {
  return !!value && !value.error && !value.partial && !value.failed && !value.partialFailure &&
    value.success !== false && value.ok !== false;
}

async function getUser(expectedOwnerId) {
  const user = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (!complete(user) || !user.id || (expectedOwnerId && user.id !== expectedOwnerId)) throw new Error("Saved collection account changed");
  return user;
}

function matches(row, scope) {
  return complete(row) && typeof row.id === "string" && !!row.id.trim() && !!row.item_id &&
    Object.entries(scope).every(([field, value]) => row[field] === value);
}

async function readMatches(scope) {
  const rows = [];
  const seen = new Set();
  for (;;) {
    const page = await withTimeout(base44.entities.SavedItems.filter(scope, "-created_date", 100, rows.length));
    await getUser(scope.user_id);
    if (!complete(page) || !Array.isArray(page) || page.length > 100) throw new Error("Invalid saved collection response");
    for (const row of page) {
      if (!matches(row, scope) || seen.has(row.id)) throw new Error("Saved record changed");
      seen.add(row.id);
      rows.push(row);
    }
    if (page.length < 100) return rows;
  }
}

async function save(scope, { title, previewText = "", meta = {} }, existing) {
  if (existing.length) return existing[0];
  const metadata = JSON.stringify(meta);
  const created = await base44.entities.SavedItems.create({
    ...scope,
    title,
    preview_text: previewText,
    created_at: new Date().toISOString(),
    meta_json: metadata,
  });
  if (!matches(created, scope)) throw new Error("Save receipt mismatch");
  await getUser(scope.user_id);
  const confirmed = (await readMatches(scope)).find(row => row.id === created.id);
  if (!confirmed || confirmed.meta_json !== metadata) throw new Error("Save unconfirmed");
  return confirmed;
}

async function remove(scope, existing) {
  if (!existing.length) return null;
  for (const row of existing) {
    await getUser(scope.user_id);
    const result = await base44.entities.SavedItems.delete(row.id);
    if (result != null && !complete(result)) throw new Error("Removal not confirmed");
  }
  await getUser(scope.user_id);
  if ((await readMatches(scope)).length) throw new Error("This keep is still present");
  return existing[0];
}

async function change(itemType, itemId, expectedOwnerId, intent, write) {
  if (!itemType || !itemId) throw new Error("Missing saved item");
  const user = await getUser(expectedOwnerId);
  const key = JSON.stringify([user.id, itemType, itemId]);
  const existing = pending.get(key);
  if (existing && existing.intent !== intent) throw new Error("Another save is still pending");

  // A caller can time out while a server write is still pending. Keep the original
  // operation shared so another tap never duplicates the outstanding request.
  if (!existing) {
    const scope = { user_id: user.id, item_type: itemType, item_id: itemId };
    const request = readMatches(scope).then(rows => write(scope, rows)).finally(() => pending.delete(key));
    pending.set(key, { intent, request });
  }
  return withTimeout(pending.get(key).request, 18000, "Saved item");
}

export async function findSavedItem(itemType, itemId, expectedOwnerId) {
  if (!itemType || !itemId) throw new Error("Missing saved item");
  const user = await getUser(expectedOwnerId);
  const rows = await readMatches({ user_id: user.id, item_type: itemType, item_id: itemId });
  return rows[0] || null;
}

export async function readSavedItemsForType(itemType, expectedOwnerId) {
  if (!itemType) throw new Error("Missing saved category");
  const user = await getUser(expectedOwnerId);
  return readMatches({ user_id: user.id, item_type: itemType });
}

export function saveItem(input) {
  return change(input.itemType, input.itemId, input.expectedOwnerId, "save", (scope, rows) => save(scope, input, rows));
}

export function removeSavedItem(itemType, itemId, expectedOwnerId) {
  return change(itemType, itemId, expectedOwnerId, "remove", remove);
}

export function toggleSavedItem(input) {
  return change(input.itemType, input.itemId, input.expectedOwnerId, "toggle", async (scope, rows) => {
    if (rows.length) return { saved: false, item: await remove(scope, rows) };
    return { saved: true, item: await save(scope, input, rows) };
  });
}

export function parseSavedMeta(savedItem) {
  if (!savedItem?.meta_json) return {};
  try {
    const metadata = JSON.parse(savedItem.meta_json);
    return metadata && typeof metadata === "object" && !Array.isArray(metadata) ? metadata : {};
  } catch {
    return {};
  }
}
