import { format, subDays } from "date-fns";
import { base44 } from "@/api/base44Client";
import { pickProfile, readProfileRows } from "@/utils/userProfile";
import { withTimeout } from "@/utils/safeEntity";

export function ownedRows(rows, userId) {
  if (!Array.isArray(rows)) throw new Error("Couldn’t load your data");
  return rows.filter(row => row?.id && row.user_id === userId);
}

export async function recentCheckins(userId) {
  const now = new Date();
  const from = format(subDays(now, 90), "yyyy-MM-dd");
  const to = format(now, "yyyy-MM-dd");
  const query = { user_id: userId, date: { $gte: from, $lte: to } };
  const size = 100;
  const found = new Map();
  for (let skip = 0; ; skip += size) {
    const rows = await withTimeout(base44.entities.DailyCheckins.filter(query, "-date", size, skip), 6000, "Check-ins");
    for (const row of ownedRows(rows, userId)) {
      if (row.date >= from && row.date <= to) found.set(row.id, row);
    }
    if (rows.length < size) return [...found.values()];
    if (skip >= 900 || !found.size) throw new Error("Incomplete check-ins");
  }
}

async function assertAccount(userId) {
  const user = await withTimeout(base44.auth.me(), 4500, "Account");
  if (!userId || user?.id !== userId) throw new Error("Account changed");
}

export async function confirmProfileEdit(entity, original, patch) {
  const userId = original?.user_id;
  if (!original?.id || !userId) throw new Error("Profile unavailable");
  const isProfile = entity === "UserProfile";
  const read = async () => {
    const result = await withTimeout(isProfile
      ? readProfileRows(userId)
      : base44.entities.UserPreferences.filter({ user_id: userId, id: original.id }, "-created_date", 2),
    6000, "Profile");
    const rows = ownedRows(result, userId);
    const current = isProfile ? pickProfile(rows) : rows.length === 1 ? rows[0] : null;
    if (current?.id !== original.id) throw new Error("Profile changed");
    return current;
  };
  const matches = (row, target) => Object.keys(patch).every(key =>
    JSON.stringify(row[key]) === JSON.stringify(target[key]));
  await assertAccount(userId);
  const before = await read();
  if (matches(before, patch)) return before;
  if (!matches(before, original)) throw new Error("Profile changed");
  await assertAccount(userId);
  await withTimeout(base44.entities[entity].update(original.id, patch), 6000, "Save");
  const after = await read();
  await assertAccount(userId);
  if (!matches(after, patch)) throw new Error("Save not confirmed");
  return after;
}
