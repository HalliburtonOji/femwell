// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { describe, expect, it, vi } from "vitest";

// Use the same Deno entry point as production with only in-memory entity fixtures.
const source = readFileSync("base44/functions/getPartnerView/entry.ts", "utf8")
  .replace(/^import \{ createClientFromRequest \} from 'npm:@base44\/sdk@[^']+';\r?\n/m, "");
const code = transformSync(source, { loader: "ts", format: "cjs" }).code;
const token = "fixture-token";
const owner = "owner";
const date = new Date().toISOString().slice(0, 10);
const permissions = ["cycle_phase", "mood", "energy", "programs"];
const link = {
  id: "link", owner_user_id: owner, access_token: token, is_active: true,
  permissions, expires_at: "2099-01-01T00:00:00.000Z",
};
const empty = {
  phase: null, phase_info: null, mood_emoji: null, energy_emoji: null,
  active_program: null, weekly_message: null,
};

function fixture(choices = permissions, callerEntities = {}) {
  const grant = { ...link, permissions: choices };
  const profiles = [{ id: "profile", user_id: owner, last_period_start_date: date, cycle_avg_length: 28, period_length: 5 }];
  const checkins = [{ id: "checkin", user_id: owner, date, mood: 4, energy: 3, notes: "private notes" }];
  const progress = [{ id: "progress", user_id: owner, status: "active", program_id: "program", current_day: 2, streak_count: 1 }];
  const programs = [{ id: "program", title: "Gentle walk", duration_days: 7 }];
  const entity = rows => ({ filter: vi.fn().mockResolvedValue(rows) });
  const entities = {
    PartnerAccess: { ...entity([grant]), update: vi.fn().mockResolvedValue(grant) },
    UserProfile: entity(profiles),
    DailyCheckins: entity(checkins),
    UserPrograms: entity(progress),
    Programs: { ...entity(programs), list: vi.fn().mockResolvedValue(programs) },
  };
  let handler;
  runInNewContext(code, {
    createClientFromRequest: () => ({ entities: callerEntities, asServiceRole: { entities } }),
    Deno: { serve: callback => { handler = callback; } },
    Response, setTimeout, clearTimeout,
  });
  async function read(body = { access_token: token }) {
    const response = await handler(new Request("https://fixture.invalid/partner", {
      method: "POST", body: JSON.stringify(body),
    }));
    return { status: response.status, body: await response.json() };
  }
  function noPrivateReads() {
    for (const name of ["UserProfile", "DailyCheckins", "UserPrograms", "Programs"]) {
      expect(entities[name].filter).not.toHaveBeenCalled();
    }
    expect(entities.Programs.list).not.toHaveBeenCalled();
    expect(entities.PartnerAccess.update).not.toHaveBeenCalled();
  }
  return { read, entities, grant, noPrivateReads };
}

function expectFailure(response, status) {
  expect(response.status).toBe(status);
  expect(response.body).not.toHaveProperty("data");
  expect(response.body.success).not.toBe(true);
  expect(JSON.stringify(response.body)).not.toContain("private notes");
}

describe("Partner access verification", () => {
  it.each([{}, { access_token: "" }, { access_token: "   " }, { access_token: ["other"] }])(
    "rejects a missing or malformed token %j without a lookup", async body => {
      const { read, entities, noPrivateReads } = fixture();
      expectFailure(await read(body), 400);
      expect(entities.PartnerAccess.filter).not.toHaveBeenCalled();
      noPrivateReads();
    },
  );

  it.each([
    ["missing", []],
    ["duplicate", [link, { ...link, id: "duplicate" }]],
    ["inactive", [{ ...link, is_active: false }]],
    ["wrong token", [{ ...link, access_token: "different" }]],
    ["no owner", [{ ...link, owner_user_id: "" }]],
    ["missing ID", [{ ...link, id: "" }]],
    ["invalid permissions", [{ ...link, permissions: "mood" }]],
  ])("refuses a %s grant before reading health data", async (_, rows) => {
    const { read, entities, noPrivateReads } = fixture();
    entities.PartnerAccess.filter.mockResolvedValue(rows);
    expectFailure(await read(), 404);
    noPrivateReads();
  });

  it.each(["2000-01-01T00:00:00.000Z", "invalid-date"])("rejects an invalid or expired date %s", async expires_at => {
    const { read, entities, noPrivateReads } = fixture();
    entities.PartnerAccess.filter.mockResolvedValue([{ ...link, expires_at }]);
    expectFailure(await read(), 403);
    noPrivateReads();
  });

  it("distinguishes a failed lookup from a revoked link", async () => {
    const { read, entities, noPrivateReads } = fixture();
    entities.PartnerAccess.filter.mockRejectedValue(new Error("offline"));
    expectFailure(await read(), 503);
    noPrivateReads();
  });

  it.each([
    ["revocation", { is_active: false }],
    ["a different owner", { owner_user_id: "other" }],
    ["a different record", { id: "other" }],
    ["a permission change", { permissions: ["energy"] }],
    ["a changed token", { access_token: "other" }],
  ])("withholds the response after %s during a health read", async (_, change) => {
    const { read, entities, grant } = fixture();
    entities.DailyCheckins.filter.mockImplementationOnce(async () => {
      entities.PartnerAccess.filter.mockResolvedValue([{ ...grant, ...change }]);
      return [{ id: "checkin", user_id: owner, date, mood: 4 }];
    });
    expectFailure(await read(), 404);
    expect(entities.PartnerAccess.update).not.toHaveBeenCalled();
  });

  it("checks the grant again after recording access", async () => {
    const { read, entities } = fixture();
    entities.PartnerAccess.update.mockImplementationOnce(async () => {
      entities.PartnerAccess.filter.mockResolvedValue([]);
      return link;
    });
    expectFailure(await read(), 404);
  });

  it("rejects expiry after a delayed read", async () => {
    const { read, entities } = fixture();
    entities.PartnerAccess.filter.mockResolvedValueOnce([link])
      .mockResolvedValue([{ ...link, expires_at: "2000-01-01T00:00:00Z" }]);
    expectFailure(await read(), 403);
    expect(entities.PartnerAccess.update).not.toHaveBeenCalled();
  });
});

describe("Permission-scoped response", () => {
  it.each([
    ["mood", "mood_emoji", "🙂"],
    ["energy", "energy_emoji", "⚡"],
  ])("shares only %s without fetching the profile or programmes", async (permission, field, value) => {
    const { read, entities } = fixture([permission]);
    const result = await read();
    expect(result).toEqual({ status: 200, body: { success: true, data: { ...empty, [field]: value } } });
    expect(entities.DailyCheckins.filter.mock.calls[0][0]).toEqual({ user_id: owner, date });
    expect(entities.UserProfile.filter).not.toHaveBeenCalled();
    expect(entities.UserPrograms.filter).not.toHaveBeenCalled();
    expect(entities.Programs.list).not.toHaveBeenCalled();
    expect(entities.Programs.filter).not.toHaveBeenCalled();
  });

  it("keeps only the cycle phase and weekly message when that permission is granted", async () => {
    const { read, entities } = fixture(["cycle_phase"]);
    const result = await read();
    expect(result.status).toBe(200);
    expect(result.body.data).toEqual({
      ...empty, phase: "menstrual", phase_info: expect.any(Object), weekly_message: expect.any(String),
    });
    expect(entities.DailyCheckins.filter).not.toHaveBeenCalled();
    expect(entities.UserPrograms.filter).not.toHaveBeenCalled();
  });

  it("shares only the selected programme fields without loading health records", async () => {
    const { read, entities } = fixture(["programs"]);
    const result = await read();
    expect(result.body.data).toEqual({
      ...empty, active_program: { title: "Gentle walk", current_day: 2, duration_days: 7, streak: 1 },
    });
    expect(entities.DailyCheckins.filter).not.toHaveBeenCalled();
    expect(entities.UserProfile.filter).not.toHaveBeenCalled();
    expect(entities.Programs.filter.mock.calls[0][0]).toEqual({ id: "program" });
    expect(entities.Programs.list).not.toHaveBeenCalled();
  });

  it("does not expose a saved programme as active", async () => {
    const { read, entities } = fixture(["programs"]);
    entities.UserPrograms.filter.mockResolvedValue([
      { id: "saved", user_id: owner, program_id: "program", status: "saved", is_saved: true },
    ]);
    expect(await read()).toEqual({ status: 200, body: { success: true, data: empty } });
    expect(entities.Programs.filter).not.toHaveBeenCalled();
  });

  it.each([
    ["Programs", { id: "other", title: "Unrelated programme" }],
    ["Programs", { id: "program", title: { notes: "private notes" } }],
    ["UserPrograms", { id: "progress", user_id: owner, status: "active", program_id: "program", current_day: { notes: "private notes" } }],
  ])("does not expose a mismatched or malformed %s result", async (entity, row) => {
    const { read, entities } = fixture(["programs"]);
    entities[entity].filter.mockResolvedValue([row]);
    expectFailure(await read(), 503);
  });

  it("keeps legitimate empty results distinct from a failed read", async () => {
    const { read, entities } = fixture();
    for (const name of ["UserProfile", "DailyCheckins", "UserPrograms"]) entities[name].filter.mockResolvedValue([]);
    expect(await read()).toEqual({ status: 200, body: { success: true, data: empty } });
  });

  it.each(["UserProfile", "DailyCheckins", "UserPrograms"])("rejects failed or malformed %s rows", async name => {
    const { read, entities } = fixture();
    const filter = entities[name].filter;
    filter.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(null);
    expectFailure(await read(), 503);
    expectFailure(await read(), 503);
  });

  it.each(["UserProfile", "DailyCheckins", "UserPrograms"])("never shares a different owner's %s data", async name => {
    const { read, entities } = fixture();
    entities[name].filter.mockResolvedValue([{ id: "other", user_id: "other", date, mood: 5 }]);
    expectFailure(await read(), 503);
  });

  it.each(["UserProfile", "DailyCheckins", "UserPrograms"])("rejects a %s record without a stable ID", async name => {
    const { read, entities } = fixture();
    entities[name].filter.mockResolvedValue([{ user_id: owner, date }]);
    expectFailure(await read(), 503);
  });

  it("rejects a check-in on the wrong date", async () => {
    const { read, entities } = fixture(["mood"]);
    entities.DailyCheckins.filter.mockResolvedValue([{ id: "past", user_id: owner, date: "2020-01-01", mood: 4 }]);
    expectFailure(await read(), 503);
  });
});

const codeRequest = { partner_share_code: "ABC123", date };
const settings = { show_mood_energy: true, show_phase: true, show_tips: false };
const sharedProfile = {
  id: "profile", user_id: owner, partner_share_code: codeRequest.partner_share_code,
  partner_sharing_settings: settings, last_period_start_date: date, cycle_avg_length: 28,
  period_length: 5, bio: "private notes",
};
const checkin = { id: "checkin", user_id: owner, date, mood: 4, energy: 2, notes: "private notes" };
const projection = { settings, phase: "menstrual", mood: 4, energy: 2 };
const day = offset => new Date(Date.parse(date) + 86400000 * offset).toISOString().slice(0, 10);

function legacy() {
  const caller = {
    UserProfile: { filter: vi.fn().mockResolvedValue([sharedProfile]) },
    DailyCheckins: { filter: vi.fn().mockResolvedValue([checkin]) },
  };
  const run = fixture(permissions, caller);
  return {
    caller,
    async read(body = codeRequest) {
      const result = await run.read(body);
      run.noPrivateReads();
      expect(run.entities.PartnerAccess.filter).not.toHaveBeenCalled();
      return result;
    },
  };
}

describe("Legacy code projection", () => {
  it("uses only caller-scoped reads and projects exactly the shared fields", async () => {
    const { read, caller } = legacy();
    expect(await read()).toEqual({ status: 200, body: { success: true, data: projection } });
    expect(caller.UserProfile.filter).toHaveBeenCalledTimes(2);
    expect(caller.UserProfile.filter.mock.calls[0][0]).toEqual({ partner_share_code: "ABC123" });
    expect(caller.DailyCheckins.filter.mock.calls[0][0]).toEqual({ user_id: owner, date });
  });

  it.each([
    { ...codeRequest, access_token: token },
    { ...codeRequest, access_token: "" },
    { ...codeRequest, partner_share_code: "abc" },
    { ...codeRequest, partner_share_code: ["ABC123"] },
    { ...codeRequest, date: "2026-02-30" },
    { ...codeRequest, date: day(-2) },
    { ...codeRequest, date: day(2) },
    { partner_share_code: "ABC123" },
  ])("rejects invalid or mixed credentials %j before any private read", async body => {
    const { read, caller } = legacy();
    expectFailure(await read(body), 400);
    expect(caller.UserProfile.filter).not.toHaveBeenCalled();
    expect(caller.DailyCheckins.filter).not.toHaveBeenCalled();
  });

  it.each([-1, 1])("accepts a local calendar day offset of %i", async offset => {
    const { read, caller } = legacy();
    caller.DailyCheckins.filter.mockResolvedValue([{ ...checkin, date: day(offset) }]);
    const result = await read({ ...codeRequest, date: day(offset) });
    expect(result.status).toBe(200);
    expect(result.body.data.mood).toBe(4);
  });

  it.each([
    [],
    [sharedProfile, { ...sharedProfile, id: "second" }],
    [{ ...sharedProfile, partner_share_code: "OTHER1" }],
    [{ ...sharedProfile, id: "" }],
    [{ ...sharedProfile, id: 123 }],
    [{ ...sharedProfile, id: "   " }],
    [{ ...sharedProfile, user_id: "" }],
    [{ ...sharedProfile, user_id: { id: owner } }],
    [{ ...sharedProfile, user_id: "   " }],
    [{ ...sharedProfile, partner_sharing_settings: null }],
    [{ ...sharedProfile, partner_sharing_settings: { ...settings, show_phase: undefined } }],
    [{ ...sharedProfile, partner_sharing_settings: { ...settings, show_mood_energy: 1 } }],
  ].map(rows => [rows]))("denies an unverified profile %j", async rows => {
    const { read, caller } = legacy();
    caller.UserProfile.filter.mockResolvedValue(rows);
    expectFailure(await read(), 404);
    expect(caller.DailyCheckins.filter).not.toHaveBeenCalled();
  });

  it.each([
    { id: "different" },
    { user_id: "other" },
    { partner_share_code: "OTHER1" },
    { partner_sharing_settings: { ...settings, show_tips: true } },
  ])("withholds a snapshot after a grant changes %j", async change => {
    const { read, caller } = legacy();
    caller.UserProfile.filter.mockResolvedValueOnce([sharedProfile])
      .mockResolvedValueOnce([{ ...sharedProfile, ...change }]);
    expectFailure(await read(), 404);
  });

  it("hides both fields and does not read check-ins when sharing is disabled", async () => {
    const { read, caller } = legacy();
    const flags = { show_mood_energy: false, show_phase: false, show_tips: true };
    caller.UserProfile.filter.mockResolvedValue([
      { ...sharedProfile, partner_sharing_settings: { ...flags, extra: "private notes" } },
    ]);
    expect(await read()).toEqual({
      status: 200, body: { success: true, data: { settings: flags, mood: null, energy: null, phase: null } },
    });
    expect(caller.DailyCheckins.filter).not.toHaveBeenCalled();
    expect(caller.UserProfile.filter).toHaveBeenCalledTimes(2);
  });

  it.each([day(2), "invalid", "2026-02-30", null])("never invents a phase from %s", async start => {
    const { read, caller } = legacy();
    caller.UserProfile.filter.mockResolvedValue([{ ...sharedProfile, last_period_start_date: start }]);
    expect((await read()).body.data).toEqual({ ...projection, phase: null });
  });

  it("returns null instead of inventing a check-in", async () => {
    const { read, caller } = legacy();
    caller.DailyCheckins.filter.mockResolvedValue([]);
    expect((await read()).body.data).toEqual({ ...projection, mood: null, energy: null });
  });

  it.each([{ cycle_avg_length: 0 }, { period_length: 0 }])("does not assume a valid phase for %j", async change => {
    const { read, caller } = legacy();
    caller.UserProfile.filter.mockResolvedValue([{ ...sharedProfile, ...change }]);
    expect((await read()).body.data).toEqual({ ...projection, phase: null });
  });

  it.each([{ user_id: "other" }, { date: day(-1) }, { id: "" }])("rejects an unrelated check-in %j", async change => {
    const { read, caller } = legacy();
    caller.DailyCheckins.filter.mockResolvedValue([{ ...checkin, ...change }]);
    expectFailure(await read(), 503);
  });

  it.each(["UserProfile", "DailyCheckins"])("withholds data after a failed %s read", async name => {
    const { read, caller } = legacy();
    caller[name].filter.mockRejectedValueOnce(new Error("offline"));
    expectFailure(await read(), 503);
  });
});
