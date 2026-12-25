// Never claim a legacy device-wide marker for the current account. Keep the
// namespace separate from both club progress and anonymous posting tokens.
function storageKey(userId, kind, key) {
  if (typeof userId !== "string" || !userId.trim() || typeof key !== "string" || !key.trim()) return null;
  return "fw_community_v2:" + JSON.stringify([userId, kind, key]);
}

export function readMembership(userId, kind, key) {
  const name = storageKey(userId, kind, key);
  if (!name) return null;
  try { return localStorage.getItem(name); } catch { return null; }
}

export function writeMembership(userId, kind, key, value) {
  const name = storageKey(userId, kind, key);
  if (!name) return;
  try {
    if (value == null) localStorage.removeItem(name);
    else localStorage.setItem(name, String(value));
  } catch { /* Storage may be unavailable in private browsing. */ }
}
