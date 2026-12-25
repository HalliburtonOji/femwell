// One private UserBook shelf, with an owner-scoped device mirror/offline fallback.
// Signed-in mutations acknowledge entity writes before changing the mirror.
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
const SHELF_KEY = "fw_bookshelf";
const STATUSES = new Set(["want", "reading", "finished", "set_aside"]);
const writes = new Map();
const revisions = new Map();
const nowISO = () => new Date().toISOString();
const validId = value => typeof value === "string" && !!value && value === value.trim();
const failed = value => value?.error || value?.failed || value?.partial || value?.partialFailure ||
  value?.truncated || value?.ok === false || value?.success === false || value?.confirmed === false ||
  value?.saved === false || ["error", "failed", "partial"].includes(value?.status);
function validPage(rows, limit, offset = 0) {
  if (!Array.isArray(rows) || failed(rows) || rows.length > limit) return false;
  // Array methods such as some() skip holes. A sparse result is incomplete
  // even when the remaining records look valid.
  for (const row of rows) if (!row || failed(row)) return false;
  const more = rows.has_more || rows.hasMore || rows.total > offset + rows.length;
  return !more || (limit > 1 && rows.length === limit);
}
const accountChanged = "Your reading account changed. Refresh your shelf.";
const unconfirmed = "Couldn't confirm the shelf change. Try again.";
const slug = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
export function bookKey(b) {
  if (b?.book_key || b?.key) return b.book_key || b.key;
  if (b?.gutenberg_id) return "g:" + b.gutenberg_id;
  if (b?.olid) return "ol:" + b.olid;
  return "s:" + slug((b?.title || "") + "-" + (b?.author || ""));
}
function validBook(row) {
  if (!row || failed(row) || !validId(bookKey(row)) || typeof row.title !== "string" || !row.title.trim() ||
      (row.status != null && !STATUSES.has(row.status)) ||
      (row.author != null && typeof row.author !== "string") ||
      (row.source != null && typeof row.source !== "string") ||
      (row.gutenberg_id != null && !/^\d+$/.test(String(row.gutenberg_id)))) return false;
  const key = bookKey(row);
  if (key.startsWith("g:") && key !== "g:" + row.gutenberg_id) return false;
  return !key.startsWith("ol:") || key === "ol:" + row.olid;
}
function ownedBook(row, userId, key) {
  return validBook(row) && validId(row.id) && row.user_id === userId && validId(row.book_key) &&
    (!key || row.book_key === key);
}
function norm(b) {
  return { key: bookKey(b), title: b.title, author: b.author || "", gutenberg_id: b.gutenberg_id ? String(b.gutenberg_id) : null, olid: b.olid || null, status: STATUSES.has(b.status) ? b.status : "want", cover_hint: b.cover_hint || null, source: b.source || "manual" };
}
const shelfKeyFor = userId => userId ? SHELF_KEY + "::" + userId : SHELF_KEY;
export function readLocal(userId) {
  try {
    const rows = JSON.parse(localStorage.getItem(shelfKeyFor(userId)) || "[]");
    if (!Array.isArray(rows)) return [];
    return dedup(rows.filter(row => validBook(row) && (row.user_id == null || row.user_id === userId)));
  } catch { return []; }
}
function writeLocal(userId, rows) {
  try { localStorage.setItem(shelfKeyFor(userId), JSON.stringify(rows.map(row => ({ ...norm(row), _row: row._row || row.id || null, _sync: row._sync || (row._row || row.id ? "confirmed" : "device") })))); return true; } catch { return false; }
}
function dedup(rows) {
  const groups = new Map();
  rows.forEach(row => {
    const item = { ...norm(row), _row: row.id || row._row || null, _sync: row._sync || (row.id || row._row ? "confirmed" : "device") };
    if (!groups.has(item.key)) groups.set(item.key, item);
  });
  return [...groups.values()];
}
function serial(userId, key, action) {
  const lock = (userId || "device") + ":" + key;
  const next = (writes.get(lock) || Promise.resolve()).catch(() => {}).then(action);
  writes.set(lock, next);
  const release = () => { if (writes.get(lock) === next) writes.delete(lock); };
  next.then(release, release);
  return next;
}
async function ownerRows(userId, key) {
  const all = [], seen = new Set();
  for (let skip = 0; ; skip += 150) {
    const page = await withTimeout(base44.entities.UserBook.filter(
      { user_id: userId, ...(key ? { book_key: key } : {}) }, "-created_date", 150, skip
    ), 6000, "Bookshelf");
    if (!validPage(page, 150, skip)) {
      throw new Error("Couldn't read your shelf.");
    }
    for (const row of page) {
      if (!ownedBook(row, userId, key) || seen.has(row.id)) throw new Error("Couldn't confirm your shelf.");
      seen.add(row.id);
      all.push(row);
    }
    if (page.length < 150) return all;
  }
}
async function assertOwner(userId) {
  const me = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (!validId(userId) || me?.id !== userId || failed(me)) throw new Error(accountChanged);
}
function matchesRow(row, userId, item, id) {
  return ownedBook(row, userId, item.key) && row.id === id && row.status === item.status &&
    row.title === item.title && (row.author || "") === item.author &&
    String(row.gutenberg_id || "") === (item.gutenberg_id || "") && (row.olid || null) === item.olid;
}
async function confirmRow(userId, item, id, receipt) {
  if (!validId(id) || failed(receipt) || (receipt?.id != null && receipt.id !== id) ||
      (receipt?.user_id != null && receipt.user_id !== userId) ||
      (receipt?.book_key != null && receipt.book_key !== item.key)) throw new Error(unconfirmed);
  if (matchesRow(receipt, userId, item, id)) return;
  const rows = await withTimeout(base44.entities.UserBook.filter({ id, user_id: userId }, undefined, 1));
  if (!validPage(rows, 1) || !matchesRow(rows[0], userId, item, id)) throw new Error(unconfirmed);
}
async function updateRows(userId, rows, status) {
  for (const row of rows) {
    await assertOwner(userId);
    const receipt = await withTimeout(base44.entities.UserBook.update(row.id, { status, updated_at: nowISO() }));
    await confirmRow(userId, { ...norm(row), status }, row.id, receipt);
  }
}
function cacheBook(item) {
  // Only published selections belong in the shared catalogue. A private title
  // can have a catalogue ID too, so an ID alone is never permission to copy it.
  if (!item.gutenberg_id || !["curated", "pick"].includes(item.source)) return;
  void (async () => {
    try {
      const existing = await base44.entities.Book.filter({ book_key: item.key }, "-created_date", 1);
      if (validPage(existing, 1) && !existing.length) await base44.entities.Book.create({ book_key: item.key, title: item.title, author: item.author, gutenberg_id: item.gutenberg_id || undefined, olid: item.olid || undefined, cover_hint: item.cover_hint || undefined, source: item.source, created_at: nowISO() });
    } catch { /* Shared metadata is not the private write acknowledgement. */ }
  })();
}
async function createRow(userId, item) {
  await assertOwner(userId);
  const row = await withTimeout(base44.entities.UserBook.create({ user_id: userId, book_key: item.key, title: item.title, author: item.author, gutenberg_id: item.gutenberg_id || undefined, olid: item.olid || undefined, status: item.status, cover_hint: item.cover_hint || undefined, source: item.source, added_at: nowISO(), updated_at: nowISO() }));
  await confirmRow(userId, item, row?.id, row);
  await assertOwner(userId);
  cacheBook(item);
  return { ...item, _row: row.id, _sync: "confirmed" };
}
function announce(userId) {
  revisions.set(userId || "device", (revisions.get(userId || "device") || 0) + 1);
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("fw_bookshelf_changed", { detail: { userId } }));
}
export async function loadShelf(userId, { strict = false } = {}) {
  const local = readLocal(userId);
  if (!userId) return local;
  const revision = revisions.get(userId) || 0;
  try {
    await assertOwner(userId);
    const server = dedup(await ownerRows(userId));
    const keys = new Set(server.map(row => row.key));
    const localOnly = local.filter(row => !keys.has(row.key) && row._sync !== "confirmed" && !row._row);
    // Preserve existing migration of this owner's scoped local-only books.
    // Never attach the ambiguous global offline shelf to a signed-in account.
    let syncError = "";
    const migrated = await Promise.all(localOnly.map(item => serial(userId, item.key, async () => {
      try {
        const current = readLocal(userId).find(row => row.key === item.key);
        if (!current) return null;
        const existing = await ownerRows(userId, item.key);
        return existing.length ? dedup(existing)[0] : await createRow(userId, current);
      } catch { syncError = "Some books are on this device only. Try syncing your shelf again."; return item; }
    })));
    const merged = [...server, ...migrated.filter(Boolean)];
    await assertOwner(userId);
    // Keep this check after the last await. A mutation can finish while an older
    // migration is waiting on auth, and must retain authority over the mirror.
    if ((revisions.get(userId) || 0) !== revision) return readLocal(userId);
    writeLocal(userId, merged);
    if (syncError) merged.syncError = syncError;
    return merged;
  } catch (error) {
    if (strict) throw error;
    if (error.message === accountChanged) throw error;
    const fallback = local.map(row => ({ ...row, _sync: "device" }));
    fallback.syncError = "Couldn't refresh your shelf. Showing this device's copy.";
    return fallback;
  }
}
export function addBook(userId, book) {
  if (!validBook(book)) return Promise.reject(new Error("Check the book title and edition first."));
  const item = norm(book);
  return serial(userId, item.key, async () => {
    let confirmed = item;
    if (userId) {
      await assertOwner(userId);
      const existing = await ownerRows(userId, item.key);
      if (existing.length) {
        // Preserve physical duplicate records; update their shared status.
        await updateRows(userId, existing, item.status);
        confirmed = { ...norm(existing[0]), status: item.status, _row: existing[0].id, _sync: "confirmed" };
      } else confirmed = await createRow(userId, item);
      await assertOwner(userId);
    }
    const list = [confirmed, ...readLocal(userId).filter(row => row.key !== item.key)];
    if (!writeLocal(userId, list) && !userId) throw new Error("Couldn't keep your shelf on this device.");
    announce(userId); return list;
  });
}
export function setStatus(userId, key, status) {
  if (!validId(key)) return Promise.reject(new Error("Check which book to update."));
  if (!STATUSES.has(status)) return Promise.reject(new Error("Choose a reading status."));
  return serial(userId, key, async () => {
    let confirmed;
    if (userId) {
      await assertOwner(userId);
      const existing = await ownerRows(userId, key);
      if (!existing.length) {
        const local = readLocal(userId).find(row => row.key === key);
        if (!local) throw new Error("That book couldn't be found. Refresh your shelf.");
        confirmed = await createRow(userId, { ...local, status });
      } else {
        await updateRows(userId, existing, status);
        confirmed = { ...norm(existing[0]), status, _row: existing[0].id, _sync: "confirmed" };
      }
      await assertOwner(userId);
    } else {
      const local = readLocal(userId).find(row => row.key === key);
      if (!local) throw new Error("That book couldn't be found. Refresh your shelf.");
      confirmed = { ...local, status };
    }
    const list = [confirmed, ...readLocal(userId).filter(row => row.key !== key)];
    if (!writeLocal(userId, list) && !userId) throw new Error("Couldn't keep the change on this device.");
    announce(userId); return list;
  });
}
export function removeBook(userId, key) {
  if (!validId(key)) return Promise.reject(new Error("Check which book to remove."));
  return serial(userId, key, async () => {
    if (userId) {
      await assertOwner(userId);
      const rows = await ownerRows(userId, key);
      for (const row of rows) {
        await assertOwner(userId);
        const receipt = await withTimeout(base44.entities.UserBook.delete(row.id));
        if (receipt === false || failed(receipt) || (receipt?.id != null && receipt.id !== row.id) ||
            (receipt?.user_id != null && receipt.user_id !== userId)) throw new Error(unconfirmed);
        const remaining = await withTimeout(base44.entities.UserBook.filter({ id: row.id, user_id: userId }, undefined, 1));
        if (!validPage(remaining, 1) || remaining.length) throw new Error("Couldn't confirm the shelf removal. Try again.");
      }
      await assertOwner(userId);
      if ((await ownerRows(userId, key)).length) throw new Error("Couldn't confirm the shelf removal. Try again.");
      await assertOwner(userId);
    }
    const list = readLocal(userId).filter(row => row.key !== key);
    if (!writeLocal(userId, list) && !userId) throw new Error("Couldn't remove the book on this device.");
    announce(userId); return list;
  });
}
