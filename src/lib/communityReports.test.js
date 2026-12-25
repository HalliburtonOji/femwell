// @vitest-environment node
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { communityHash, communitySecret } from "@/components/community/communityAnon";

// Exercise the real Deno handler with a local SDK and no network.
const source = readFileSync("base44/functions/createCommunityPost/entry.ts", "utf8")
  .replace(/^import .* from 'npm:(?:@base44\/sdk|web-push)@[^']+';\r?\n/gm, "");
const code = transformSync(source, { loader: "ts", format: "cjs" }).code;
const owner = { id: "fixture-user", role: "user" };
const target = "record-1";
let identity;

beforeAll(async () => {
  const storage = new Map();
  vi.stubGlobal("window", {
    crypto: webcrypto,
    btoa,
    localStorage: {
      getItem: key => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
    },
  });
  identity = {
    user_id: owner.id,
    author_hash: await communityHash(owner.id),
    device_secret: communitySecret(),
  };
});
afterAll(() => vi.unstubAllGlobals());

const counted = [
  { entity: "CommunityPost", body: { action: "report", target_type: "post", target_id: target } },
  { entity: "Comment", body: { action: "report", target_type: "comment", target_id: target } },
  { entity: "Club", body: { action: "club.report", club_id: target } },
  { entity: "EventPod", body: { action: "note.report", note_kind: "pod", row_id: target } },
  { entity: "BuddyRead", body: { action: "note.report", note_kind: "buddy", row_id: target } },
];
const privateReports = [
  { entity: "Conversation", body: { action: "dm.report", conversation_id: target }, participant: "a_hash" },
  { entity: "MentorPair", body: { action: "mentor.report", pair_id: target }, participant: "mentor_hash" },
  { entity: "GameMatch", body: { action: "game.report", match_id: target }, participant: "b_hash" },
];

function harness({ entity, body, participant }, initial = {}) {
  const row = participant
    ? { id: target, reported: false, [participant]: identity.author_hash }
    : { id: target, report_count: 0, hidden: false, status: "visible" };
  let stored = { ...row, ...initial };
  const table = {
    get: vi.fn(async id => id === stored.id ? { ...stored } : null),
    update: vi.fn(async (id, patch) => {
      if (id !== stored.id) throw new Error("Wrong target");
      stored = { ...stored, ...patch };
      return { ...stored };
    }),
  };
  const auth = { me: vi.fn().mockResolvedValue(owner) };
  let handler;
  runInNewContext(code, {
    Deno: { serve: fn => { handler = fn; }, env: { get: () => undefined } },
    createClientFromRequest: () => ({ auth, asServiceRole: { entities: { [entity]: table } } }),
    Response, crypto: webcrypto, TextEncoder, setTimeout, clearTimeout,
    console: { error: vi.fn(), warn: vi.fn(), log: vi.fn() },
  });
  async function report(overrides = {}) {
    const response = await handler(new Request("https://fixture.invalid/report", {
      method: "POST", body: JSON.stringify({ ...identity, ...body, ...overrides }),
    }));
    return { status: response.status, data: await response.json() };
  }
  return { table, auth, report, stored: () => stored };
}

const receipt = { ok: true, reported: true, confirmed: true, target_id: target };

describe.each([...counted, ...privateReports])("$entity reports", spec => {
  it("confirms the exact written target", async () => {
    const { report, table, stored } = harness(spec);
    const result = await report();
    expect(result.status).toBe(200);
    expect(result.data).toMatchObject(receipt);
    expect(result.data).not.toHaveProperty("report_count");
    expect(table.update).toHaveBeenCalledTimes(1);
    expect(table.update).toHaveBeenCalledWith(target, expect.any(Object));
    expect(table.get).toHaveBeenLastCalledWith(target);
    expect(table.get).toHaveBeenCalledTimes(2);
    if (spec.participant) expect(stored().reported).toBe(true);
    else {
      expect(stored()).toMatchObject({ report_count: 1, hidden: false });
      expect(result.data.hidden).toBe(false);
    }
  });

  it("rejects a failed write without a success receipt", async () => {
    const { report, table } = harness(spec);
    table.update.mockRejectedValueOnce(new Error("Write failed"));
    expect(await report()).toMatchObject({ status: 500, data: { ok: false } });
  });

  it.each([null, { ok: false }, { id: "other-id" }])("rejects an invalid update receipt %j", async receipt => {
    const { report, table } = harness(spec);
    table.update.mockResolvedValueOnce(receipt);
    expect(await report()).toMatchObject({ status: 500, data: { ok: false } });
  });

  it("rejects a stale readback even when the update returned a full row", async () => {
    const { report, table, stored } = harness(spec);
    table.get.mockResolvedValueOnce(stored()).mockResolvedValueOnce(stored());
    expect(await report()).toMatchObject({ status: 503, data: { ok: false } });
  });

  it("rejects a missing confirmation", async () => {
    const { report, table, stored } = harness(spec);
    table.get.mockResolvedValueOnce(stored()).mockResolvedValueOnce(null);
    expect(await report()).toMatchObject({ status: 503, data: { ok: false } });
  });

  it("rejects a failed confirmation read", async () => {
    const { report, table, stored } = harness(spec);
    table.get.mockResolvedValueOnce(stored()).mockRejectedValueOnce(new Error("Read unavailable"));
    expect(await report()).toMatchObject({ status: 503, data: { ok: false } });
  });

  it("rejects a matching patch on the wrong record", async () => {
    const { report, table, stored } = harness(spec);
    table.get.mockResolvedValueOnce(stored())
      .mockImplementationOnce(async () => ({ ...stored(), id: "other-id" }));
    expect(await report()).toMatchObject({ status: 503, data: { ok: false } });
  });

  it("never writes to a different record returned by the initial lookup", async () => {
    const { report, table, stored } = harness(spec);
    table.get.mockResolvedValueOnce({ ...stored(), id: "other-id" });
    const result = await report();
    expect(result.status).toBeGreaterThanOrEqual(400);
    expect(table.update).not.toHaveBeenCalled();
  });

  it("requires a signed-in account and rejects a mismatched caller", async () => {
    const { report, auth, table } = harness(spec);
    auth.me.mockResolvedValueOnce(null);
    expect((await report()).status).toBe(401);
    expect((await report({ user_id: undefined })).status).toBe(403);
    expect((await report({ user_id: "different-user" })).status).toBe(403);
    expect(table.get).not.toHaveBeenCalled();
    expect(table.update).not.toHaveBeenCalled();
  });
});

describe.each(counted)("$entity visibility", spec => {
  it("hides at the second report and retains the moderation fields", async () => {
    const { report, stored } = harness(spec, { report_count: 1 });
    expect(await report()).toMatchObject({ status: 200, data: { ...receipt, hidden: true } });
    expect(stored()).toMatchObject({ report_count: 2, hidden: true });
    if (spec.entity === "Comment") expect(stored().status).toBe("removed");
    if (spec.entity === "Club") expect(stored().removed_reason).toBe("reported");
  });

  it("does not confirm the threshold if the count changed but visibility did not", async () => {
    const { report, table, stored } = harness(spec, { report_count: 1 });
    table.get.mockResolvedValueOnce(stored())
      .mockImplementationOnce(async () => ({ ...stored(), hidden: false }));
    expect(await report()).toMatchObject({ status: 503, data: { ok: false } });
  });
});

describe.each(privateReports)("$entity participation", spec => {
  it("refuses non-participants", async () => {
    const { report, table } = harness(spec, { [spec.participant]: "different-member" });
    expect((await report()).status).toBe(404);
    expect(table.update).not.toHaveBeenCalled();
  });

  it("requires the normal identity proof before any lookup", async () => {
    const { report, table } = harness(spec);
    expect((await report({ device_secret: "" })).status).toBe(403);
    expect(table.get).not.toHaveBeenCalled();
    expect(table.update).not.toHaveBeenCalled();
  });
});

it.each([
  [counted[0], { target_type: "unknown" }],
  [counted[3], { note_kind: "unknown" }],
])("rejects an unknown report type without falling back to an unrelated table", async (spec, invalid) => {
  const { report, table } = harness(spec);
  expect((await report(invalid)).status).toBe(400);
  expect(table.get).not.toHaveBeenCalled();
  expect(table.update).not.toHaveBeenCalled();
});
