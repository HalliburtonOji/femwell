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

function messages({ mode = "open", state = "active", recipient = false } = {}) {
  const peer = "other-member";
  const conversation = {
    id: target, a_hash: recipient ? peer : identity.author_hash,
    b_hash: recipient ? identity.author_hash : peer, status: state,
  };
  const prefs = { id: "pref", user_id: owner.id, mode, blocked_hashes: [] };
  const service = {
    MentorPair: { filter: vi.fn(async () => []) },
    ConnectionPref: { filter: vi.fn(async () => [prefs]) },
    CommunityPost: { get: vi.fn(async id => ({ id, author_hash: peer, hidden: false })) },
    Conversation: {
      get: vi.fn(async () => ({ ...conversation })),
      filter: vi.fn(async query => Object.entries(query).every(([key, value]) => conversation[key] === value) ? [conversation] : []),
      update: vi.fn(async (id, fields) => Object.assign(conversation, fields)),
      create: vi.fn(async row => Object.assign(conversation, row)),
    },
    Message: { filter: vi.fn(async () => []), create: vi.fn(async row => ({ ...row, id: "sent" })), get: vi.fn() },
  };
  const moderate = vi.fn(async () => ({ ok: true, json: async () => ({ results: [{ flagged: false, categories: {} }] }) }));
  let handler;
  runInNewContext(code, {
    Deno: { serve: fn => { handler = fn; }, env: { get: key => key === "OPENAI_API_KEY" ? "fixture" : undefined } },
    createClientFromRequest: () => ({ auth: { me: async () => owner }, asServiceRole: { entities: service } }),
    Response, crypto: webcrypto, TextEncoder, AbortController, setTimeout, clearTimeout, fetch: moderate,
    console: { error: vi.fn(), warn: vi.fn(), log: vi.fn() },
  });
  const call = async (action, fields = {}) => {
    const response = await handler(new Request("https://fixture.invalid/messages", {
      method: "POST", body: JSON.stringify({ ...identity, action, conversation_id: target, ...fields }),
    }));
    return { status: response.status, data: await response.json() };
  };
  return { peer, conversation, prefs, service, moderate, call };
}

describe("Private conversation boundaries", () => {
  it.each(["paused", "letters"])("refuses new chats and sends with %s settings", async mode => {
    const h = messages({ mode });
    expect((await h.call("dm.request", { target_post_id: "post" })).status).toBe(403);
    expect((await h.call("dm.send", { body: "Hello" })).status).toBe(403);
    expect(h.service.Message.create).not.toHaveBeenCalled();
    expect(h.moderate).not.toHaveBeenCalled();
    expect((await h.call("dm.leave")).data).toMatchObject({ ok: true, status: "left" });
  });

  it("does not use a raw recipient hash or a hidden source", async () => {
    const h = messages();
    expect((await h.call("dm.request", { target_hash: h.peer })).status).toBe(400);
    h.service.CommunityPost.get.mockResolvedValue({ id: "post", author_hash: h.peer, hidden: true });
    expect((await h.call("dm.request", { target_post_id: "post" })).status).toBe(404);
    expect(h.service.Conversation.create).not.toHaveBeenCalled();
  });

  it("does not replace a blocked conversation with a new request", async () => {
    const h = messages({ state: "blocked" });
    expect((await h.call("dm.request", { target_post_id: "post" })).status).toBe(403);
    expect(h.service.Conversation.create).not.toHaveBeenCalled();
  });

  it("rejects an unverified acceptance, and can still decline", async () => {
    const h = messages({ state: "pending", recipient: true });
    h.service.Conversation.update.mockResolvedValueOnce({ id: target, ok: false });
    expect((await h.call("dm.respond", { accept: true })).status).toBe(503);
    expect((await h.call("dm.respond", { accept: false })).data).toMatchObject({ ok: true, status: "declined" });
  });

  it("never returns foreign or held messages", async () => {
    const h = messages();
    const visible = { id: "msg", conversation_id: target, sender_hash: h.peer, status: "delivered", body: "Hello" };
    for (const changes of [{ status: "held" }, { sender_hash: "outside" }, { conversation_id: "other" }]) {
      h.service.Message.filter.mockResolvedValueOnce([{ ...visible, ...changes }]);
      const reply = await h.call("dm.messages");
      expect(reply.status).toBe(503);
      expect(reply.data).not.toHaveProperty("messages");
    }
    expect(h.service.Conversation.update).not.toHaveBeenCalled();
    h.service.Message.filter.mockResolvedValueOnce([visible]);
    expect((await h.call("dm.messages")).data).toMatchObject({ ok: true, messages: [{ id: "msg", body: "Hello" }] });
  });

  it("withholds delivery if moderation fails or settings change while it runs", async () => {
    const h = messages();
    h.moderate.mockRejectedValueOnce(new Error("offline"));
    expect((await h.call("dm.send", { body: "Hello" })).data).toMatchObject({ ok: false, held: true });
    h.moderate.mockImplementationOnce(async () => {
      h.prefs.blocked_hashes.push(h.peer);
      return { ok: true, json: async () => ({ results: [{ flagged: false, categories: {} }] }) };
    });
    expect((await h.call("dm.send", { body: "Hello" })).status).toBe(403);
    expect(h.service.Message.create).not.toHaveBeenCalled();
  });

  it("blocks a message when a linked mentoring relationship has ended", async () => {
    const h = messages();
    h.service.MentorPair.filter.mockResolvedValue([{ id: "pair", conversation_id: target, status: "ended" }]);
    expect((await h.call("dm.send", { body: "Hello" })).status).toBe(403);
    expect(h.moderate).not.toHaveBeenCalled();
    expect(h.service.Message.create).not.toHaveBeenCalled();
  });

  it("confirms an exact delivered message and stops before acknowledging a stale receipt", async () => {
    const h = messages();
    const body = "Hello";
    const message = { id: "sent", conversation_id: target, sender_hash: identity.author_hash, body, status: "delivered" };
    h.service.Message.get.mockResolvedValueOnce({ ...message, status: "held" }).mockResolvedValueOnce(message);
    expect((await h.call("dm.send", { body })).status).toBe(503);
    expect(h.service.Conversation.update).not.toHaveBeenCalled();
    expect((await h.call("dm.send", { body })).data).toMatchObject({ delivered: true, message: { id: "sent", body } });
  });
});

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
