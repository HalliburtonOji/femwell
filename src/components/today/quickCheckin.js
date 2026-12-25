import { base44 } from "@/api/base44Client";
import { settingsAccount } from "@/components/profile/profileData";
import { getPending, pendingCount, withPendingLock } from "@/utils/pendingQueue";
import { withTimeout } from "@/utils/safeEntity";

// Preserve the original local day even if this sheet stays open past midnight.
export function quickDay() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")].join("-");
}

export async function readQuickCheckin(owner, date) {
  await settingsAccount(owner);
  const rows = await withTimeout(base44.entities.DailyCheckins.filter({ user_id: owner, date }, "-updated_at", 2),
    6000, "Check-in");
  if (!Array.isArray(rows) || rows.length > 1 || rows.error || rows.partial || rows.failed ||
      rows.some(row => !row?.id || row.user_id !== owner || row.date !== date || row.error ||
        row.failed || row.partial || row.ok === false || row.success === false)) throw new Error("Check-in unavailable");
  await settingsAccount(owner);
  return rows[0] || null;
}

const matches = (row, patch) => !!row && Object.entries(patch).every(([key, value]) =>
  JSON.stringify(row[key]) === JSON.stringify(value));
const uncertainCreates = new Set();

export async function saveQuickCheckin(launch, original, patch) {
  if (!Object.keys(patch).length) return;
  const { owner, date, active } = launch;
  // The sheet may stop waiting, but a retry must still wait for the original
  // write to settle before looking for a saved row.
  const request = withPendingLock(async () => {
    if (!active() || date !== quickDay()) throw new Error("Day changed");
    const current = await readQuickCheckin(owner, date);
    if (!active() || date !== quickDay()) throw new Error("Day changed");
    if (pendingCount(owner) === null || getPending().some(entry => entry?.entityType === "DailyCheckins" &&
        entry.data?.user_id === owner && (entry.data.date === date || entry.data.id === current?.id))) {
      throw new Error("Check-in waiting to sync");
    }
    // A retry can recover a lost receipt through the exact saved values.
    const key = JSON.stringify([owner, date]);
    if (current) uncertainCreates.delete(key);
    if (matches(current, patch) && (!original || original.id === current.id)) {
      window.dispatchEvent(new CustomEvent("femwell:checkin-saved", { detail: { ownerId: owner } }));
      return current;
    }
    if (uncertainCreates.has(key)) throw new Error("Check-in still unconfirmed");
    // A drink logged in this sheet can create the day's first check-in.
    // Only merge untouched fields into that row.
    const hydrationOnly = !original && Number.isFinite(current?.hydration_glasses) &&
      Object.keys(patch).every(key => !Object.hasOwn(current, key));
    if ((!hydrationOnly && original?.id !== current?.id) || Object.keys(patch).some(key =>
      JSON.stringify(original?.[key]) !== JSON.stringify(current?.[key]))) throw new Error("Check-in changed");

    const entity = base44.entities.DailyCheckins;
    const body = { ...patch, updated_at: new Date().toISOString() };
    if (!current) uncertainCreates.add(key);
    let receipt;
    try {
      receipt = await (current ? entity.update(current.id, body) :
        entity.create({ ...body, user_id: owner, date }));
    } catch (error) {
      if ([400, 401, 403, 422].includes(error?.response?.status || error?.status)) uncertainCreates.delete(key);
      throw error;
    }
    if (!receipt?.id || receipt.user_id !== owner || receipt.date !== date || receipt.error ||
        receipt.failed || receipt.partial || receipt.ok === false || receipt.success === false ||
        (current && current.id !== receipt.id)) {
      throw new Error("Check-in unconfirmed");
    }
    const confirmed = await readQuickCheckin(owner, date);
    if (!active() || confirmed?.id !== receipt.id || !matches(confirmed, patch)) throw new Error("Check-in unconfirmed");
    uncertainCreates.delete(key);
    window.dispatchEvent(new CustomEvent("femwell:checkin-saved", { detail: { ownerId: owner } }));
    return confirmed;
  });
  return withTimeout(request, 8000, "Save");
}
