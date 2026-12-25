// ageAssurance — 18+ gate persistence (scaffolding).
//
// SCOPE (flagged): this is the CODE HOOK for the 18+ boundary the LOCKED DECISIONS
// require on every peer surface (Community is adults-only; under-18s get no access,
// which collapses the ICO Children's-Code burden to a single 18+ gate). It records
// a self-declaration locally. The ASSURANCE METHOD (self-declaration vs. a stronger
// check) and ALL legal copy — the ToS line, the consent wording, the records kept —
// are Halli's sign-off as the named accountable person, NOT decided here.

// The older device-wide declaration has no owner. Leave it untouched.
export function ageKey(ownerId) {
  return typeof ownerId === "string" && ownerId.trim() ? `fw_age_18_v2:${ownerId}` : null;
}

export function isAdultConfirmed(ownerId) {
  return adultConfirmedAt(ownerId) !== null;
}
export function adultConfirmedAt(ownerId) {
  const key = ageKey(ownerId);
  if (!key) return null;
  try {
    const receipt = JSON.parse(window.localStorage.getItem(key));
    if (receipt?.ok !== true || receipt.ownerId !== ownerId || typeof receipt.at !== "string") return null;
    return new Date(receipt.at).toISOString() === receipt.at ? receipt.at : null;
  }
  catch { return null; }
}
export function confirmAdult(ownerId) {
  const key = ageKey(ownerId);
  if (!key) return false;
  try {
    const at = new Date().toISOString();
    window.localStorage.setItem(key, JSON.stringify({ ownerId, ok: true, at }));
    if (adultConfirmedAt(ownerId) === at) return true;
  } catch { /* The gate stays closed if storage is unavailable. */ }
  revokeAdult(ownerId);
  return false;
}
export function revokeAdult(ownerId) {
  const key = ageKey(ownerId);
  if (!key) return false;
  try {
    window.localStorage.removeItem(key);
    window.dispatchEvent(new StorageEvent("storage", { key }));
    return window.localStorage.getItem(key) === null;
  } catch { return false; }
}
