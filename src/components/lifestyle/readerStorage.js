// Earlier reader keys have no owner. Leave them untouched and never adopt
// another reader's bookmarks or diary by opening a book on a shared device.
const prefixes = {
  position: "fw_reader_pos_v2_",
  bookmarks: "fw_reader_bookmarks_v2_",
  schedule: "fw_dailyread_start_v2_",
  activity: "fw_read_v2_",
  chapter: "fw_read_chapter_v2_",
  warning: "fw_read_warn_v2_",
};

function encode(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    // Escaping underscores makes the owner/book boundary unambiguous.
    return encodeURIComponent(value).replaceAll("_", "%5F");
  } catch { return null; }
}

export function readerPrefix(ownerId, kind = "position") {
  const owner = encode(ownerId);
  return owner && Object.hasOwn(prefixes, kind) ? prefixes[kind] + owner + "__" : null;
}

export function readerKey(ownerId, bookId, kind = "position") {
  const start = readerPrefix(ownerId, kind);
  const id = encode(Number.isSafeInteger(bookId) && bookId > 0 ? String(bookId) : bookId);
  return start && id ? start + id : null;
}

const index = value => Number.isSafeInteger(value) && value >= 0;

function place(value) {
  if (!value || !index(value.chapterIndex) ||
      (value.pageInChapter != null && !index(value.pageInChapter)) ||
      (value.paragraphIndex != null && !index(value.paragraphIndex))) return null;
  return {
    chapterIndex: value.chapterIndex,
    ...(typeof value.chapterId === "string" && value.chapterId.trim() ? { chapterId: value.chapterId } : {}),
    pageInChapter: value.pageInChapter ?? 0,
    paragraphIndex: value.paragraphIndex ?? null,
    ts: index(value.ts) ? value.ts : 0,
  };
}

function read(key, storage) {
  if (!key) return null;
  try { return JSON.parse((storage || localStorage).getItem(key) || "null"); }
  catch { return null; }
}

function save(key, value) {
  if (!key || !value) return false;
  try {
    const raw = JSON.stringify(value);
    localStorage.setItem(key, raw);
    return localStorage.getItem(key) === raw;
  } catch { return false; }
}

export function readReaderPosition(ownerId, bookId) {
  return place(read(readerKey(ownerId, bookId)));
}

export function saveReaderPosition(ownerId, bookId, position) {
  return save(readerKey(ownerId, bookId), place(position));
}

export function readReaderBookmarks(ownerId, bookId) {
  const values = read(readerKey(ownerId, bookId, "bookmarks"));
  return Array.isArray(values) ? values.map(place).filter(Boolean) : [];
}

export function saveReaderBookmarks(ownerId, bookId, bookmarks) {
  if (!Array.isArray(bookmarks)) return false;
  const values = bookmarks.map(place);
  return values.every(Boolean) && save(readerKey(ownerId, bookId, "bookmarks"), values);
}

export function readerPositions(storage, ownerId) {
  const prefix = readerPrefix(ownerId);
  if (!prefix || !storage) return [];
  const rows = [];
  try {
    const keys = typeof storage.key === "function"
      ? Array.from({ length: storage.length }, (_, i) => storage.key(i))
      : Object.keys(storage);
    for (const key of keys) {
      if (!key?.startsWith(prefix)) continue;
      try {
        const bookId = decodeURIComponent(key.slice(prefix.length));
        if (readerKey(ownerId, bookId) !== key) continue;
        const value = place(read(key, storage));
        if (value) rows.push({ ...value, kind: "book", bookId });
      } catch { /* A damaged key cannot hide another book. */ }
    }
  } catch { return []; }
  return rows.sort((a, b) => b.ts - a.ts);
}
