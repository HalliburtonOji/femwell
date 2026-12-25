// Old fw_read_reflect_* entries have no owner. Preserve them untouched and
// keep private prose outside the Garden's fw_read_* activity namespace.
function notePrefix(userId) {
  if (typeof userId !== "string" || !userId.trim()) return null;
  return "fw_chapter_note_v2:" + encodeURIComponent(userId) + ":";
}

function noteKey(userId, bookId, chapterIndex) {
  const prefix = notePrefix(userId);
  if (!prefix || !/^[a-zA-Z0-9_-]{1,160}$/.test(String(bookId || "")) ||
      !Number.isSafeInteger(chapterIndex) || chapterIndex < 0) return null;
  return prefix + bookId + ":" + chapterIndex;
}

export function readChapterNote(userId, bookId, chapterIndex) {
  try {
    const key = noteKey(userId, bookId, chapterIndex);
    return key ? localStorage.getItem(key) || "" : "";
  } catch {
    return "";
  }
}

export function readBookExcerpt(userId) {
  try {
    const prefix = notePrefix(userId);
    if (!prefix) return null;
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index);
      if (!key?.startsWith(prefix)) continue;
      const text = localStorage.getItem(key)?.trim();
      if (text) return text;
    }
  } catch {
    return null;
  }
  return null;
}

export function keepChapterNote(userId, bookId, chapterIndex, text) {
  try {
    const key = noteKey(userId, bookId, chapterIndex);
    if (!key || !text) return false;
    localStorage.setItem(key, text);
    if (localStorage.getItem(key) !== text) return false;
    window.dispatchEvent(new CustomEvent("fw_read_reflection_saved", {
      detail: { userId, bookId, chapterIndex },
    }));
    return true;
  } catch {
    return false;
  }
}
