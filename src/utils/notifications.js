// V3 sprint Task 7 — cross-environment notification scheduler.
// Capacitor (native) path uses @capacitor/local-notifications when
// available; the web fallback uses the standard Notification API.
//
// scheduleNotifications(profile) reads profile.notification_prefs:
//   {
//     checkin_enabled: bool,   checkin_time: "08:00",
//     med_enabled: bool,       med_time: "21:00",
//     habit_enabled: bool,     habit_time: "07:30",
//     cycle_enabled: bool,
//   }
// All time fields are "HH:MM" strings.

import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";

const NOTIF_IDS = {
  CHECKIN: 1001,
  MED:     1002,
  HABIT:   1003,
  CYCLE:   1004,
};

function defaultPrefs() {
  return {
    checkin_enabled: false, checkin_time: "08:00",
    med_enabled:     false, med_time:     "21:00",
    habit_enabled:   false, habit_time:   "07:30",
    cycle_enabled:   false,
  };
}

export function readPrefs(profile) {
  const prefs = defaultPrefs();
  let raw = profile?.notification_prefs;
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); }
    catch { return prefs; }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return prefs;
  for (const key of Object.keys(prefs)) {
    if (key.endsWith("_enabled")) prefs[key] = raw[key] === true;
    else if (validTime(raw[key])) prefs[key] = raw[key];
  }
  return prefs;
}

export function validTime(value) {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function hasCapacitor() {
  return typeof window !== "undefined" && !!window.Capacitor;
}

function checkReceipt(value) {
  // The native plugin normally resolves void. Explicit failures must still stop
  // the next step, especially when cancelling another account's device reminders.
  if (value === false || value?.error || value?.failed || value?.partial ||
      value?.ok === false || value?.success === false) throw new Error("Reminder unavailable");
  return value;
}

async function verifyOwner(ownerId) {
  if (typeof ownerId !== "string" || !ownerId.trim()) throw new Error("Account unavailable");
  const user = checkReceipt(await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account"));
  if (user?.id !== ownerId) throw new Error("Account changed");
}

function nextOccurrence(hhmm) {
  // Returns a Date for the next occurrence of HH:MM (today if still future,
  // else tomorrow).
  const [h, m] = hhmm.split(":").map(Number);
  const now = new Date();
  const next = new Date();
  next.setHours(h, m, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next;
}

async function nativePlugin() {
  const registered = window.Capacitor?.Plugins?.LocalNotifications;
  if (registered) return registered;
  const pkg = "@capacitor/local-notifications";
  const { LocalNotifications } = await import(/* @vite-ignore */ pkg);
  return LocalNotifications;
}

const scheduleKey = ownerId => "femwell_notif_schedule:" + ownerId;

// Startup never asks for permission. Without a native scheduler, browser
// permission or a previous schedule to clear, there is no device work to do.
export function needsStartupSchedule(ownerId) {
  if (!ownerId) return false;
  if (hasCapacitor() || globalThis.Notification?.permission === "granted") return true;
  try {
    return localStorage.getItem(scheduleKey(ownerId)) !== null;
  } catch {
    return false;
  }
}
const nativeIds = Object.values(NOTIF_IDS).map(id => ({ id }));

async function scheduleNative(items, ownerId, requestPermission) {
  const plugin = await nativePlugin();
  let permission = items.length ? checkReceipt(await plugin.checkPermissions())?.display : null;
  if (items.length && requestPermission && ["prompt", "prompt-with-rationale"].includes(permission)) {
    await verifyOwner(ownerId);
    permission = checkReceipt(await plugin.requestPermissions())?.display;
  }
  // Native notification IDs are device-wide. Clear previous reminders before
  // installing this account's choices, including when permission is denied.
  await verifyOwner(ownerId);
  checkReceipt(await plugin.cancel({ notifications: nativeIds }));
  if (!items.length) return { scheduled: 0 };
  if (permission !== "granted") return { error: "permission", permission, scheduled: 0 };
  await verifyOwner(ownerId);
  checkReceipt(await plugin.schedule({ notifications: items }));
  return { scheduled: items.length };
}

async function scheduleWeb(items, ownerId, requestPermission) {
  const key = scheduleKey(ownerId);
  let permission = typeof Notification === "undefined" ? "unsupported" : Notification.permission;
  if (items.length && requestPermission && permission === "default") {
    await verifyOwner(ownerId);
    permission = await Notification.requestPermission();
  }
  await verifyOwner(ownerId);
  if (!items.length || permission !== "granted") {
    localStorage.removeItem(key);
    return items.length ? { error: "permission", permission, scheduled: 0 } : { scheduled: 0 };
  }
  // The browser can remember the intended times but cannot schedule delivery.
  localStorage.setItem(key, JSON.stringify(items));
  return { scheduled: 0, stored: items.length, mode: "web-stored" };
}

export async function scheduleNotifications(profile, { ownerId, requestPermission = false } = {}) {
  if (!ownerId || ownerId !== profile?.user_id) return { error: "account", scheduled: 0 };
  try {
    checkReceipt(profile);
  } catch {
    return { error: "unavailable", scheduled: 0 };
  }
  const prefs = readPrefs(profile);
  const items = [];

  if (prefs.checkin_enabled) {
    items.push({
      id: NOTIF_IDS.CHECKIN, title: "Today's check-in",
      body: "Two minutes — how was your day?",
      schedule: { at: nextOccurrence(prefs.checkin_time), repeats: true, every: "day" },
    });
  }
  if (prefs.med_enabled) {
    items.push({
      id: NOTIF_IDS.MED, title: "Medication reminder",
      body: "A gentle nudge for tonight's meds + supplements.",
      schedule: { at: nextOccurrence(prefs.med_time), repeats: true, every: "day" },
    });
  }
  if (prefs.habit_enabled) {
    items.push({
      id: NOTIF_IDS.HABIT, title: "Morning rituals",
      body: "Your morning stack is ready when you are.",
      schedule: { at: nextOccurrence(prefs.habit_time), repeats: true, every: "day" },
    });
  }
  if (prefs.cycle_enabled && profile?.last_period_start_date) {
    const start = new Date(profile.last_period_start_date);
    const cycleLen = Number(profile?.cycle_avg_length) || 28;
    if (!Number.isNaN(start.getTime())) {
      const alert = new Date(start);
      alert.setDate(alert.getDate() + Math.max(1, cycleLen - 3));
      alert.setHours(9, 0, 0, 0);
      if (alert > new Date()) {
        items.push({
          id: NOTIF_IDS.CYCLE, title: "Period likely soon",
          body: "Your next cycle is predicted in about 3 days.",
          schedule: { at: alert },
        });
      }
    }
  }

  try {
    await verifyOwner(ownerId);
    return hasCapacitor()
      ? await scheduleNative(items, ownerId, requestPermission)
      : await scheduleWeb(items, ownerId, requestPermission);
  } catch {
    return { error: "unavailable", scheduled: 0 };
  }
}

export async function cancelAll(ownerId) {
  try {
    if (hasCapacitor()) {
      const plugin = await nativePlugin();
      await verifyOwner(ownerId);
      checkReceipt(await plugin.cancel({ notifications: nativeIds }));
    } else {
      await verifyOwner(ownerId);
      localStorage.removeItem(scheduleKey(ownerId));
    }
    return { scheduled: 0 };
  } catch {
    return { error: "unavailable", scheduled: 0 };
  }
}
