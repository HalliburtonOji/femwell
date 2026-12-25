import { base44 } from "@/api/base44Client";
import { settingsAccount, readSettingsProfile, confirmProfileEdit } from "@/components/profile/profileData";
import { confirmCreate } from "@/components/planner-elite/plannerDay";
import { withTimeout } from "@/utils/safeEntity";
import { withHealthLock } from "@/utils/healthWrites";
import { habitNameOf } from "@/components/planner/cycle/habitLogNormalise";

const daySources = {
  Cycle: "CycleEvents",
  Symptoms: "SymptomLogs",
  Habits: "HabitLogs",
  Meds: "MedicationLogs",
  Sessions: "ContentHistory",
};

async function verifyTrackOwner(owner) {
  const account = await settingsAccount(owner);
  if (account.failed || account.partial || account.id !== owner) throw new Error("Account changed");
}

export async function rowsFor(entity, user_id, fields) {
  const query = { user_id, ...fields };
  const rows = new Map();
  const size = query.id ? 2 : 100;
  for (let skip = 0; skip < 2000; skip += size) {
    const page = await withTimeout(base44.entities[entity].filter(query, "-created_date", size, skip), 5000, entity);
    if (!Array.isArray(page) || page.length > size || page.error || page.partial || page.failed ||
        page.ok === false || page.success === false) throw new Error("Incomplete history");
    for (const row of page) {
      if (typeof row?.id !== "string" || !row.id.trim() || row.error || row.partial || row.failed ||
          row.ok === false || row.success === false || rows.has(row.id) ||
          Object.entries(query).some(([key, value]) => row[key] !== value)) {
        throw new Error("Unverified history");
      }
      rows.set(row.id, row);
    }
    if (page.length < size) return [...rows.values()];
    if (query.id) break;
  }
  throw new Error("Incomplete history");
}

export async function readTrackDay(owner, date, activeTab) {
  await verifyTrackOwner(owner);
  const sources = await Promise.all(Object.entries(daySources).map(async ([tab, entity]) => {
    const fields = tab === "Sessions" ? { session_date: date } : { date };
    const rows = await withTimeout(rowsFor(entity, owner, fields), 6500, tab).catch(() => null);
    return [tab, rows];
  }));
  const day = Object.fromEntries(sources);
  const sessions = activeTab === "Sessions" ? day.Sessions || [] : [];
  const ids = [...new Set(sessions.filter(row => !row.is_deleted).map(row => row.content_id).filter(Boolean))];
  if (ids.length) {
    const records = await withTimeout(base44.entities.ContentItems.filter({ id: { $in: ids } }, "-created_date", ids.length),
      3500, "Sessions").catch(() => []);
    day.content = new Map((Array.isArray(records) ? records : [])
      .filter(row => ids.includes(row?.id) && (!row.user_id || row.user_id === owner) &&
        (!row.owner_id || row.owner_id === owner))
      .map(row => [row.id, row]));
  }
  await verifyTrackOwner(owner);
  return day;
}

export async function readHabitHistory(owner) {
  await verifyTrackOwner(owner);
  const rows = await withTimeout(rowsFor("HabitLogs", owner, {}), 6500, "Habits");
  await verifyTrackOwner(owner);
  return rows;
}

export async function createTrackEntry(entity, fields, pending, active) {
  return withHealthLock(fields.user_id, () => createEntry(entity, fields, pending, active));
}

async function createEntry(entity, fields, pending, active) {
  const { user_id: owner, date } = fields;
  await verifyTrackOwner(owner);
  if (!active()) throw new Error("Closed");
  const payload = { ...fields, created_at: new Date().toISOString() };
  const key = JSON.stringify([entity, fields]);
  const read = async id => {
    const rows = await rowsFor(entity, owner, { date, ...(id ? { id } : {}) });
    await verifyTrackOwner(owner);
    return rows;
  };
  const matches = row => Object.entries(fields).every(([name, value]) => row[name] === value);
  if (entity === "HabitLogs" && !pending.has(key)) {
    const name = habitNameOf(fields);
    const existing = (await read()).filter(row => habitNameOf(row) === name);
    if (existing.length > 1 || (existing.length && !matches(existing[0]))) {
      throw new Error("This habit changed. Reload the day.");
    }
    if (existing.length) pending.set(key, { id: existing[0].id });
  }
  if ((entity === "CycleEvents" || entity === "DailyCheckins") && !pending.has(key)) {
    const existing = (await read()).filter(row => entity === "DailyCheckins" || row.type === fields.type);
    if (existing.length > 1 || (existing.length && !matches(existing[0]))) {
      throw new Error("A different event is already logged for this day.");
    }
    if (existing.length) pending.set(key, { id: existing[0].id });
  }
  if (!active()) throw new Error("Closed");
  const saved = await confirmCreate(entity, payload, key, pending, read, matches);
  if (entity === "CycleEvents" && fields.type === "PeriodStart") {
    // The event can be confirmed even if the profile update times out.
    pending.set(key, { id: saved.id });
    const profile = await readSettingsProfile(owner);
    if (!active()) throw new Error("Closed");
    if (profile && (!profile.last_period_start_date || profile.last_period_start_date < date)) {
      await confirmProfileEdit("UserProfile", profile, { last_period_start_date: date }, { strict: true, active });
    }
    if (profile && (!profile.last_period_start_date || profile.last_period_start_date <= date)) {
      window.dispatchEvent(new Event("femwell:profile-updated"));
    }
    pending.delete(key);
  }
  return saved;
}

export async function changeTrackEntry(entity, original, patch, pending, active) {
  return withHealthLock(original.user_id, () => changeEntry(entity, original, patch, pending, active));
}

async function changeEntry(entity, original, patch, pending, active) {
  const { user_id: owner, id } = original;
  const day = entity === "ContentHistory" ? { session_date: original.session_date } : { date: original.date };
  const read = async () => {
    const rows = await rowsFor(entity, owner, { ...day, id });
    await verifyTrackOwner(owner);
    return rows[0];
  };
  await verifyTrackOwner(owner);
  const current = await read();
  const matches = row => !!row && Object.entries(patch).every(([field, value]) => row[field] === value);
  const identity = row => row && Object.keys(original).every(key =>
    key === "updated_at" || key === "updated_date" || Object.hasOwn(patch || {}, key) ||
    JSON.stringify(row[key]) === JSON.stringify(original[key]));
  if ((!patch && !current && pending.has(id)) || (patch && matches(current) && identity(current))) {
    pending.delete(id);
    return current;
  }
  if (!current || Object.keys(original).some(key => JSON.stringify(current[key]) !== JSON.stringify(original[key]))) {
    throw new Error("This record changed. Reload the day.");
  }
  if (!active()) throw new Error("Closed");
  pending.set(id, true);
  const source = base44.entities[entity];
  const result = await withTimeout(patch ? source.update(id, patch) : source.delete(id), 6000, "Save");
  if (result === false || result?.error || result?.failed || result?.partial || result?.ok === false ||
      result?.success === false || (result?.id && result.id !== id) || (result?.user_id && result.user_id !== owner)) {
    throw new Error("Change unconfirmed");
  }
  const after = await read();
  if (patch ? !matches(after) || !identity(after) : after) throw new Error("Change unconfirmed");
  pending.delete(id);
  return after;
}
