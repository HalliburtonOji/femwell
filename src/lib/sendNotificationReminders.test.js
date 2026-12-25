// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { describe, expect, it, vi } from "vitest";

// Run the actual scheduled handler against isolated records, clock and push delivery.
const source = readFileSync("base44/functions/sendNotificationReminders/entry.ts", "utf8")
  .replace(/^import .* from 'npm:(?:@base44\/sdk|web-push)@[^']+';\r?\n/gm, "");
const code = transformSync(source, { loader: "ts", format: "cjs" }).code;
const owner = "private-recipient";
const med = { id: "private-med-id", medication_name: "Private medication", reminder_time: "20:00" };
const now = new Date(2026, 11, 25, 20, 0);
const today = now.toISOString().slice(0, 10);

function fixture() {
  const auth = { me: vi.fn().mockResolvedValue({ id: "caller" }) };
  const entities = {
    UserProfile: { list: vi.fn().mockResolvedValue([{ user_id: owner, reminder_checkin_time: "08:00" }]) },
    DailyCheckins: { filter: vi.fn().mockResolvedValue([]) },
    MedicationReminders: { filter: vi.fn().mockResolvedValue([med]) },
    UserPrograms: { filter: vi.fn().mockResolvedValue([{ status: "active", streak_count: 3 }]) },
    HydrationLog: { filter: vi.fn().mockResolvedValue([]) },
    NotificationLog: { filter: vi.fn().mockResolvedValue([]), create: vi.fn().mockResolvedValue({ id: "log" }) },
    PushSubscription: { filter: vi.fn(), update: vi.fn().mockResolvedValue({}) },
    GameMatch: { filter: vi.fn().mockResolvedValue([]) },
  };
  const webpush = { setVapidDetails: vi.fn(), sendNotification: vi.fn().mockResolvedValue({}) };
  const env = { get: vi.fn() };
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
    static now() { return now.getTime(); }
  }
  let handler;
  runInNewContext(code, {
    Deno: { serve: callback => { handler = callback; }, env },
    createClientFromRequest: () => ({ auth, asServiceRole: { entities } }),
    webpush, Response, Date: Clock,
  });
  const invoke = async () => {
    const response = await handler(new Request("https://fixture.invalid/reminders", { method: "POST", body: "{}" }));
    return { status: response.status, body: await response.json() };
  };
  return { auth, entities, webpush, env, invoke };
}

describe("Reminder workflow response", () => {
  it("keeps all five deliveries but returns only counts, even for another recipient", async () => {
    const { entities, invoke } = fixture();
    expect(await invoke()).toEqual({
      status: 200, body: { success: true, sent: 5, community: { scanned: 0, nudged: 0 } },
    });
    const deliveries = entities.NotificationLog.create.mock.calls.map(([record]) => record);
    expect(deliveries.map(record => record.notification_type)).toEqual([
      "daily_checkin_reminder", "medication_reminder", "program_reminder", "streak_alert", "hydration_nudge",
    ]);
    expect(deliveries.every(record => record.user_id === owner)).toBe(true);
    expect(deliveries[1]).toMatchObject({
      title: "Time for " + med.medication_name, metadata_json: JSON.stringify({ med_id: med.id }),
    });
  });

  it("keeps reminder suppression for prior sends and missing owners", async () => {
    const { entities, invoke } = fixture();
    entities.UserProfile.list.mockResolvedValue([{ user_id: owner, reminder_checkin_time: "08:00" }, {}]);
    entities.NotificationLog.filter.mockResolvedValue([{ sent_at: today, metadata_json: JSON.stringify({ med_id: med.id }) }]);
    expect((await invoke()).body).toEqual({ success: true, sent: 0, community: { scanned: 0, nudged: 0 } });
    expect(entities.NotificationLog.create).not.toHaveBeenCalled();
  });

  it("retains the community push without returning member or game details", async () => {
    const { entities, invoke, env, webpush } = fixture();
    env.get.mockReturnValue("fixture");
    entities.UserProfile.list.mockResolvedValue([]);
    entities.GameMatch.filter.mockResolvedValue([{
      id: "private-game", turn: "a", a_hash: "private-hash", last_move_at: new Date(now.getTime() - 25 * 3600000).toISOString(),
    }]);
    entities.PushSubscription.filter.mockResolvedValue([{
      id: "private-subscription", user_id: owner, endpoint: "fixture", p256dh: "fixture", auth: "fixture",
    }]);
    expect((await invoke()).body).toEqual({ success: true, sent: 0, community: { scanned: 1, nudged: 1 } });
    expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
    expect(entities.NotificationLog.create).toHaveBeenCalledWith(expect.objectContaining({
      user_id: owner, notification_type: "community_turn",
    }));
  });

  it("denies missing authentication before reading private rows", async () => {
    const { entities, invoke, auth } = fixture();
    auth.me.mockResolvedValue(null);
    expect(await invoke()).toEqual({ status: 401, body: { error: "Unauthorized" } });
    expect(entities.UserProfile.list).not.toHaveBeenCalled();
  });

  it("redacts a service failure after a private delivery", async () => {
    const { entities, invoke } = fixture();
    entities.UserPrograms.filter.mockRejectedValue(new Error(owner + " " + med.medication_name));
    expect(await invoke()).toEqual({ status: 500, body: { error: "Unable to process reminders" } });
    expect(entities.NotificationLog.create).toHaveBeenCalledTimes(2);
  });
});
