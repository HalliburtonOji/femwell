import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cancelAll, needsStartupSchedule, readPrefs, scheduleNotifications } from "./notifications";

const auth = vi.hoisted(() => ({ me: vi.fn() }));
vi.mock("@/api/base44Client", () => ({ base44: { auth } }));

const user = { id: "owner" };
const profile = {
  user_id: user.id,
  notification_prefs: { checkin_enabled: true, checkin_time: "00:30" },
};
const options = { ownerId: user.id };
const key = "femwell_notif_schedule:owner";
let notification;

beforeEach(() => {
  localStorage.clear();
  auth.me.mockReset().mockResolvedValue(user);
  notification = { permission: "granted", requestPermission: vi.fn().mockResolvedValue("granted") };
  vi.stubGlobal("Notification", notification);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Account-scoped device reminders", () => {
  it("only reads startup preferences when the device can schedule or has a prior schedule to clear", () => {
    expect(needsStartupSchedule(null)).toBe(false);
    expect(needsStartupSchedule(user.id)).toBe(true);
    notification.permission = "default";
    expect(needsStartupSchedule(user.id)).toBe(false);
    localStorage.setItem("femwell_notif_schedule:other", "other");
    expect(needsStartupSchedule(user.id)).toBe(false);
    localStorage.setItem(key, "[]");
    expect(needsStartupSchedule(user.id)).toBe(true);
    localStorage.removeItem(key);
    notification.permission = "denied";
    expect(needsStartupSchedule(user.id)).toBe(false);
    vi.stubGlobal("Capacitor", {});
    expect(needsStartupSchedule(user.id)).toBe(true);
  });
  it("preserves explicit midnight and stores only the selected account's intended times", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 2, 15, 9, 30));
    localStorage.setItem("femwell_notif_schedule:other", "other");
    expect(await scheduleNotifications(profile, options)).toEqual({ scheduled: 0, stored: 1, mode: "web-stored" });
    const [item] = JSON.parse(localStorage.getItem(key));
    expect(new Date(item.schedule.at)).toEqual(new Date(2026, 2, 16, 0, 30));
    expect(localStorage.getItem("femwell_notif_schedule:other")).toBe("other");
    expect(localStorage.getItem("femwell_notif_schedule")).toBeNull();
    await cancelAll(user.id);
    expect(localStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem("femwell_notif_schedule:other")).toBe("other");
  });

  it.each([false, "false", 1, "true", null])("does not enable an unchecked or malformed preference %j", async value => {
    const record = { ...profile, notification_prefs: JSON.stringify({ checkin_enabled: value }) };
    expect(readPrefs(record).checkin_enabled).toBe(false);
    expect(await scheduleNotifications(record, options)).toEqual({ scheduled: 0 });
    expect(notification.requestPermission).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("does not prompt at startup and never schedules on denial", async () => {
    notification.permission = "default";
    expect(await scheduleNotifications(profile, options)).toMatchObject({ error: "permission", scheduled: 0 });
    expect(notification.requestPermission).not.toHaveBeenCalled();
    notification.requestPermission.mockResolvedValue("denied");
    expect(await scheduleNotifications(profile, { ...options, requestPermission: true }))
      .toMatchObject({ error: "permission", permission: "denied", scheduled: 0 });
    expect(notification.requestPermission).toHaveBeenCalledTimes(1);
    notification.permission = "denied";
    expect(await scheduleNotifications(profile, { ...options, requestPermission: true }))
      .toMatchObject({ error: "permission", scheduled: 0 });
    expect(notification.requestPermission).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("does not save a foreign profile or a reminder after the account changes during permission", async () => {
    expect(await scheduleNotifications({ ...profile, user_id: "other" }, options))
      .toMatchObject({ error: "account", scheduled: 0 });
    expect(auth.me).not.toHaveBeenCalled();
    notification.permission = "default";
    notification.requestPermission.mockImplementationOnce(async () => {
      auth.me.mockResolvedValue({ id: "other" });
      return "granted";
    });
    expect(await scheduleNotifications(profile, { ...options, requestPermission: true }))
      .toMatchObject({ error: "unavailable", scheduled: 0 });
    expect(localStorage.getItem(key)).toBeNull();
    expect(auth.me).toHaveBeenLastCalledWith({ fresh: true });
  });

  it("returns an error when this device cannot retain reminder times", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Full storage"); });
    expect(await scheduleNotifications(profile, options)).toMatchObject({ error: "unavailable", scheduled: 0 });
  });

  it.each([{ error: "unavailable" }, { ok: false }, { success: false }, { partial: true }, { failed: true }])(
    "keeps the previous schedule when the matching account has a failed receipt %j", async failure => {
      localStorage.setItem(key, "previous");
      auth.me.mockResolvedValueOnce(user).mockResolvedValueOnce({ ...user, ...failure });
      expect(await scheduleNotifications(profile, options)).toEqual({ error: "unavailable", scheduled: 0 });
      expect(localStorage.getItem(key)).toBe("previous");
      expect(await scheduleNotifications({ ...profile, ...failure }, options)).toEqual({ error: "unavailable", scheduled: 0 });
      expect(localStorage.getItem(key)).toBe("previous");
    },
  );

  it("stops after an unconfirmed native cancellation and reports an unconfirmed schedule", async () => {
    const plugin = {
      checkPermissions: vi.fn().mockResolvedValue({ display: "granted" }),
      cancel: vi.fn().mockResolvedValueOnce({ ok: false }).mockResolvedValue(undefined),
      schedule: vi.fn().mockResolvedValue({ success: false }),
    };
    vi.stubGlobal("Capacitor", { Plugins: { LocalNotifications: plugin } });
    expect(await scheduleNotifications(profile, options)).toEqual({ error: "unavailable", scheduled: 0 });
    expect(plugin.schedule).not.toHaveBeenCalled();
    expect(await scheduleNotifications(profile, options)).toEqual({ error: "unavailable", scheduled: 0 });
    expect(plugin.schedule).toHaveBeenCalledOnce();
  });

  it("does not prompt for native permissions at startup or schedule after rejection", async () => {
    const plugin = {
      checkPermissions: vi.fn().mockResolvedValue({ display: "prompt" }),
      requestPermissions: vi.fn().mockResolvedValue({ display: "denied" }),
      cancel: vi.fn().mockResolvedValue(undefined),
      schedule: vi.fn(),
    };
    vi.stubGlobal("Capacitor", { Plugins: { LocalNotifications: plugin } });
    expect(await scheduleNotifications(profile, options)).toMatchObject({ error: "permission", scheduled: 0 });
    expect(plugin.requestPermissions).not.toHaveBeenCalled();
    expect(await scheduleNotifications(profile, { ...options, requestPermission: true }))
      .toMatchObject({ error: "permission", scheduled: 0 });
    expect(plugin.requestPermissions).toHaveBeenCalledTimes(1);
    expect(plugin.schedule).not.toHaveBeenCalled();
    plugin.checkPermissions.mockResolvedValue({ display: "granted" });
    plugin.cancel.mockRejectedValueOnce(new Error("Cancel failed"));
    expect(await scheduleNotifications(profile, options)).toMatchObject({ error: "unavailable", scheduled: 0 });
    expect(plugin.schedule).not.toHaveBeenCalled();
    expect(await scheduleNotifications(profile, options)).toEqual({ scheduled: 1 });
    expect(plugin.schedule).toHaveBeenCalledTimes(1);
  });
});
