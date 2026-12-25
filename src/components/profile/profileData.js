import { format, subDays } from "date-fns";
import { base44 } from "@/api/base44Client";
import { pickProfile, readProfileRows } from "@/utils/userProfile";
import { withTimeout } from "@/utils/safeEntity";

export function ownedRows(rows, userId) {
  if (!Array.isArray(rows)) throw new Error("Couldn’t load your data");
  const owned = rows.filter(row => row?.id && row.user_id === userId);
  if (rows.length && !owned.length) throw new Error("Couldn’t verify your account");
  return owned;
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
    const previousSize = found.size;
    for (const row of ownedRows(rows, userId)) {
      if (row.date >= from && row.date <= to) found.set(row.id, row);
    }
    if (rows.length < size) return [...found.values()];
    if (skip >= 900 || found.size === previousSize) throw new Error("Incomplete check-ins");
  }
}

export async function settingsAccount(expectedId) {
  const user = await withTimeout(base44.auth.me({ fresh: true }), 4500, "Account");
  if (!user?.id || user.error || user.partial || user.failed || user.success === false || user.ok === false ||
      (expectedId !== undefined && user.id !== expectedId)) throw new Error("Account changed");
  return user;
}

export async function readSettingsProfile(userId) {
  const rows = await withTimeout(readProfileRows(userId), 6000, "Profile");
  const owned = checkedSettingsRows(rows, userId);
  await settingsAccount(userId);
  return pickProfile(owned);
}

function checkedSettingsRows(rows, userId) {
  const owned = ownedRows(rows, userId);
  if (owned.length !== rows.length || rows.error || rows.partial || rows.failed ||
      rows.ok === false || rows.success === false || new Set(rows.map(row => row.id)).size !== rows.length ||
      rows.some(row => typeof row.id !== "string" || !row.id.trim() || row.error || row.partial ||
        row.failed || row.ok === false || row.success === false)) {
    throw new Error("Couldn’t verify your account");
  }
  return owned;
}

export async function confirmProfileEdit(entity, original, patch, { strict = false, active = () => true } = {}) {
  const userId = original?.user_id;
  if (!original?.id || !userId) throw new Error("Profile unavailable");
  const isProfile = entity === "UserProfile";
  const read = async () => {
    const result = await withTimeout(isProfile
      ? readProfileRows(userId)
      : base44.entities.UserPreferences.filter({ user_id: userId, id: original.id }, "-created_date", 2),
    6000, "Profile");
    const rows = strict ? checkedSettingsRows(result, userId) : ownedRows(result, userId);
    const current = isProfile ? pickProfile(rows) : rows.length === 1 ? rows[0] : null;
    if (current?.id !== original.id) throw new Error("Profile changed");
    return current;
  };
  const matches = (row, target) => Object.keys(patch).every(key => {
    const expected = target[key];
    if (expected && typeof expected === "object" && !Array.isArray(expected)) {
      return Object.keys(expected).length === Object.keys(row[key] || {}).length &&
        Object.keys(expected).every(name => row[key]?.[name] === expected[name]);
    }
    return JSON.stringify(row[key]) === JSON.stringify(expected);
  });
  await settingsAccount(userId);
  if (!active()) throw new Error("Save cancelled");
  const before = await read();
  await settingsAccount(userId);
  if (!active()) throw new Error("Save cancelled");
  if (matches(before, patch)) return before;
  if (!matches(before, original)) throw new Error("Profile changed");
  const receipt = await withTimeout(base44.entities[entity].update(original.id, patch), 6000, "Save");
  if (receipt?.error || receipt?.ok === false || receipt?.success === false ||
      (receipt?.id && receipt.id !== original.id) || (receipt?.user_id && receipt.user_id !== userId)) {
    throw new Error("Save not confirmed");
  }
  await settingsAccount(userId);
  if (!active()) throw new Error("Save cancelled");
  const after = await read();
  await settingsAccount(userId);
  if (!matches(after, patch)) throw new Error("Save not confirmed");
  return after;
}

export async function saveSettingsProfile(user, profile, patch, active = () => true) {
  if (!user?.id) throw new Error("Account unavailable");
  let current = profile;
  if (!current) {
    // An earlier attempt may have created the row without returning its ID.
    const account = await settingsAccount(user.id);
    if (!active()) throw new Error("Save cancelled");
    current = await readSettingsProfile(user.id);
    if (!current) {
      if (!active()) throw new Error("Save cancelled");
      const created = await withTimeout(base44.entities.UserProfile.create({
        ...patch, user_id: account.id, user_email: account.email,
      }), 6000, "Save");
      const verified = await readSettingsProfile(user.id);
      if (!verified || created?.id !== verified.id || created.error || created.ok === false || created.success === false ||
          (created.user_id && created.user_id !== user.id)) {
        throw new Error("Save not confirmed");
      }
      current = verified;
    }
  }
  if (current.user_id !== user.id) throw new Error("Account changed");
  const saved = await confirmProfileEdit("UserProfile", current, patch, { strict: true, active });
  return saved;
}
