// @vitest-environment node
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { communityHash, communitySecret } from "@/components/community/communityAnon";

const code = transformSync(readFileSync("base44/functions/createCommunityPost/entry.ts", "utf8")
  .replace(/^import .* from 'npm:(?:@base44\/sdk|web-push)@[^']+';\r?\n/gm, ""), { loader: "ts", format: "cjs" }).code;
const actor = { id: "owner", role: "user" };
const peerId = "peer";
let identity, peerHash;
beforeAll(async () => {
  const storage = new Map();
  vi.stubGlobal("window", {
    crypto: webcrypto, btoa,
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  });
  identity = { user_id: actor.id, author_hash: await communityHash(actor.id), device_secret: communitySecret() };
  peerHash = await communityHash(peerId);
});
afterAll(() => vi.unstubAllGlobals());

function table(rows) {
  return {
    filter: vi.fn(async query => rows.filter(row => Object.entries(query).every(([key, value]) => row[key] === value))),
    get: vi.fn(async id => rows.find(row => row.id === id)),
    create: vi.fn(async fields => {
      const row = { id: "new", ...fields };
      rows.push(row);
      return row;
    }),
    update: vi.fn(async (id, fields) => {
      const row = rows.find(item => item.id === id);
      Object.assign(row, fields);
      return row;
    }),
  };
}

function fixture({ pairs = [], conversations = [], prefs = [], stages = {} } = {}) {
  const me = vi.fn().mockResolvedValue(actor);
  const match = { id: "match", status: "active", a_hash: identity.author_hash, b_hash: peerHash };
  const entities = {
    GameMatch: table([match]), Conversation: table(conversations), MentorPair: table(pairs),
    ConnectionPref: table(prefs),
    UserProfile: table([actor.id, peerId].map(user_id => ({
      id: "profile-" + user_id, user_id, life_stage: "ttc", life_season: "steady", ...stages[user_id],
    }))),
  };
  let handler;
  runInNewContext(code, {
    Deno: { serve: callback => { handler = callback; }, env: { get: () => undefined } },
    createClientFromRequest: () => ({ auth: { me }, asServiceRole: { entities } }),
    Response, crypto: webcrypto, TextEncoder, setTimeout, clearTimeout,
    console: { error: vi.fn(), warn: vi.fn(), log: vi.fn() },
  });
  async function call(action, fields = {}) {
    const data = { ...identity, action, ...fields };
    const result = await handler({ json: async () => data });
    return { status: result.status, body: await result.json() };
  }
  const optin = changes => call("mentor.optin", { role: "mentor", season: "ttc", ...changes });
  const game = changes => call("game.chat", { match_id: match.id, ...changes });
  return { me, call, optin, game, ...entities };
}
const awaiting = () => ({ id: "pair", status: "seeking", season: "ttc", seeking_role: "mentee",
  mentee_hash: peerHash, mentee_user_id: peerId });
const conversation = status => ({ id: "thread", a_hash: identity.author_hash, b_hash: peerHash,
  initiator_hash: identity.author_hash, status });

it("matches an eligible pair once and keeps account identifiers private", async () => {
  const f = fixture({ pairs: [awaiting()] });
  const result = await f.optin();
  expect(result.body).toMatchObject({ ok: true, matched: true, pair: {
    id: "pair", status: "active", conversation_id: "new", my_role: "mentor",
  } });
  expect(result.body.pair).not.toHaveProperty("mentor_user_id");
  expect(result.body.pair).not.toHaveProperty("mentee_user_id");
  expect((await f.optin()).body.existed).toBe(true);
  expect(f.Conversation.create).toHaveBeenCalledTimes(1);
  expect(f.MentorPair.update).toHaveBeenCalledTimes(1);
});

it.each(["paused", "letters"])("declines a new pairing when my own mode is %s", async mode => {
  const f = fixture({ prefs: [{ id: "pref", user_id: actor.id, mode }] });
  expect((await f.optin()).status).toBe(403);
  expect(f.MentorPair.create).not.toHaveBeenCalled();
  expect(f.Conversation.create).not.toHaveBeenCalled();
});

it.each(["paused", "blocked", "season", "stage", "missing owner", "same account"])("skips unverified recipient: %s", async reason => {
  const pair = awaiting();
  const pref = { id: "pref", user_id: peerId, mode: "open", blocked_hashes: [] };
  if (reason === "paused") pref.mode = "paused";
  if (reason === "blocked") pref.blocked_hashes = [identity.author_hash];
  if (reason === "missing owner") delete pair.mentee_user_id;
  if (reason === "same account") pair.mentee_user_id = actor.id;
  const stages = { [peerId]: reason === "season" ? { life_season: "newbaby" } : reason === "stage" ? { life_stage: "menopause" } : {} };
  const f = fixture({ prefs: [pref], pairs: [pair], stages });
  expect((await f.optin()).body).toMatchObject({ ok: true, seeking: true });
  expect(f.MentorPair.update).not.toHaveBeenCalled();
  expect(f.Conversation.create).not.toHaveBeenCalled();
});

it("honours matching stage without inferring a season if both use stage preferences", async () => {
  const f = fixture({ pairs: [awaiting()], prefs: [actor.id, peerId].map(user_id => ({
    id: "pref-" + user_id, user_id, mode: "open", reach: "stage",
  })), stages: { [peerId]: { life_season: null } } });
  expect((await f.optin()).body.matched).toBe(true);
});

it("holds on failed or ambiguous preference reads without creating a duplicate seeker", async () => {
  const f = fixture();
  f.ConnectionPref.filter.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([
    { id: "one", user_id: actor.id }, { id: "two", user_id: actor.id },
  ]);
  expect((await f.optin()).status).toBe(503);
  expect((await f.optin()).status).toBe(503);
  expect(f.MentorPair.create).not.toHaveBeenCalled();
});

it.each(["blocked", "left", "pending", "declined"])("never activates a %s conversation via games or mentorship", async status => {
  const f = fixture({ pairs: [awaiting()], conversations: [conversation(status)] });
  expect((await f.game()).body.blocked).toBe(true);
  expect((await f.optin()).body.seeking).toBe(true);
  expect(f.Conversation.create).not.toHaveBeenCalled();
  expect(f.Conversation.update).not.toHaveBeenCalled();
  expect(f.MentorPair.update).not.toHaveBeenCalled();
});

it("reuses an exact accepted thread only for an authorised player", async () => {
  const f = fixture({ conversations: [conversation("active")] });
  expect((await f.game()).body).toMatchObject({ ok: true, conversation_id: "thread", other_hash: peerHash });
  f.me.mockResolvedValue({ id: "other" });
  expect((await f.game()).body).not.toHaveProperty("conversation_id");
  expect(f.Conversation.create).not.toHaveBeenCalled();
});

it("checks the linked pairing and recipient preferences before returning an accepted game chat", async () => {
  const thread = { ...conversation("active"), context: "Mentorship — quietly accompanying each other" };
  const pair = { ...awaiting(), status: "active", conversation_id: thread.id,
    mentor_hash: identity.author_hash, mentor_user_id: actor.id };
  const f = fixture({ pairs: [pair], conversations: [thread] });
  expect((await f.game()).body.ok).toBe(true);
  f.ConnectionPref.filter.mockImplementation(async ({ user_id }) => user_id === peerId
    ? [{ id: "recipient", user_id, mode: "letters" }] : []);
  expect((await f.game()).body.blocked).toBe(true);
  expect((await f.call("mentor.mine")).body.pair.conversation_id).toBe("");
  const unlinked = fixture({ conversations: [thread] });
  expect((await unlinked.game()).body.blocked).toBe(true);
});

it("does not invent a game chat and respects the sender’s paused settings", async () => {
  const f = fixture();
  expect((await f.game()).body.blocked).toBe(true);
  const paused = fixture({ conversations: [conversation("active")], prefs: [{ id: "pref", user_id: actor.id, mode: "paused" }] });
  expect((await paused.game()).body.blocked).toBe(true);
  expect(f.Conversation.create).not.toHaveBeenCalled();
  expect(paused.Conversation.update).not.toHaveBeenCalled();
});

it("keeps End available while messaging is paused, preserving an existing block", async () => {
  const pair = { ...awaiting(), status: "active", conversation_id: "thread", mentor_hash: identity.author_hash, mentor_user_id: actor.id };
  const f = fixture({ pairs: [pair], conversations: [{ ...conversation("blocked"), blocked_by: peerHash }],
    prefs: [{ id: "pref", user_id: actor.id, mode: "paused" }] });
  expect((await f.call("mentor.mine")).body.pair.conversation_id).toBe("");
  expect((await f.call("mentor.end", { pair_id: "pair" })).body.ended).toBe(true);
  expect(f.Conversation.update).not.toHaveBeenCalled();
});

it("rejects unverified actor, self-targeted or malformed requests before any change", async () => {
  const f = fixture({ pairs: [awaiting()] });
  expect((await f.optin({ season: "other" })).status).toBe(403);
  expect((await f.optin({ user_id: null })).status).toBe(403);
  expect((await f.call("mentor.end", { pair_id: { id: "pair" } })).status).toBe(403);
  f.me.mockResolvedValueOnce(actor).mockResolvedValue({ id: peerId });
  expect((await f.optin()).status).toBe(403);
  expect(f.Conversation.create).not.toHaveBeenCalled();
  expect(f.MentorPair.create).not.toHaveBeenCalled();
});
