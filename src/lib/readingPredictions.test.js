// @vitest-environment node
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { communityHash, communitySecret } from "@/components/community/communityAnon";

const source = readFileSync("base44/functions/createCommunityPost/entry.ts", "utf8")
  .replace(/^import .* from 'npm:(?:@base44\/sdk|web-push)@[^']+';\r?\n/gm, "");
const code = transformSync(source, { loader: "ts", format: "cjs" }).code;
const owner = { id: "fixture-reader", role: "user" };
const chapter = { book_id: "514", chapter_index: 2 };
let identity;
beforeAll(async () => {
  const storage = new Map();
  vi.stubGlobal("window", {
    crypto: webcrypto, btoa,
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  });
  identity = { author_hash: await communityHash(owner.id), device_secret: communitySecret() };
});
afterAll(() => vi.unstubAllGlobals());

function fixture() {
  const row = (author_hash, body) => ({ ...chapter, author_hash, body, id: author_hash, kind: "prediction", hidden: false });
  const activity = {
    create: vi.fn(async fields => ({ id: "new", ...fields })),
    filter: vi.fn(async () => [row("a", "One"), row("b", "Two"), row("c", "Three")]),
  };
  const prefs = { filter: vi.fn(async () => []) };
  const entities = { ConnectionPref: prefs, ReadingActivity: activity };
  const auth = { me: async () => owner };
  let handler;
  runInNewContext(code, {
    Deno: { serve: fn => { handler = fn; }, env: { get: () => undefined } },
    createClientFromRequest: () => ({ auth, asServiceRole: { entities } }),
    Response, crypto: webcrypto, TextEncoder, setTimeout, clearTimeout,
    console: { error: vi.fn(), warn: vi.fn(), log: vi.fn() },
  });
  const invoke = async data => {
    const response = await handler(new Request("https://fixture.invalid/reading", {
      method: "POST", body: JSON.stringify({ ...chapter, user_id: owner.id, ...data }),
    }));
    return response.json();
  };
  const reveal = () => invoke({ action: "readingActivity.prediction" });
  const send = overrides => invoke({
    action: "readingActivity.record", kind: "prediction", body: "They meet again.", ...identity, ...overrides,
  });
  return { activity, prefs, reveal, send, row };
}

it("screens and confirms the exact prediction without storing the reader ID or proof", async () => {
  const { activity, send } = fixture();
  expect(await send()).toEqual({ ok: true, recorded: true, screened: true, ...chapter });
  expect(activity.create).toHaveBeenCalledExactlyOnceWith({
    ...chapter, kind: "prediction", author_hash: identity.author_hash, hidden: false, body: "They meet again.",
  });
  activity.create.mockResolvedValueOnce({ id: "wrong", ...chapter, chapter_index: 3 });
  expect(await send()).toHaveProperty("error");
});

it("refuses unscreened text, forged identity and another reader before writing", async () => {
  const { activity, send } = fixture();
  for (const changes of [{ body: "idiot" }, { author_hash: "wrong" }, { user_id: "other" }, { body: "" }]) {
    expect(await send(changes)).toHaveProperty("error");
  }
  expect(activity.create).not.toHaveBeenCalled();
});

it("filters blocked and unsafe legacy rows before counting distinct readers", async () => {
  const { activity, prefs, reveal, row } = fixture();
  prefs.filter.mockResolvedValue([{ id: "prefs", user_id: owner.id, blocked_hashes: ["c"] }]);
  expect(await reveal()).toEqual({ ok: true, screened: true, ...chapter, lines: [] });
  expect(prefs.filter).toHaveBeenCalledWith({ user_id: owner.id }, "-created_date", 1);
  activity.filter.mockResolvedValue([
    row("a", "One"), row("a", "Duplicate"), row("b", "Two"), row("c", "Blocked"),
    row("d", "idiot"), { ...row("e", "Hidden"), hidden: true },
    { ...row("f", "Wrong chapter"), chapter_index: 3 }, row("g", "Three"),
  ]);
  expect(await reveal()).toEqual({ ok: true, screened: true, ...chapter, lines: ["One", "Two", "Three"] });
});

it("holds the aggregate on missing or mismatched settings and failed feed reads", async () => {
  const { activity, prefs, reveal } = fixture();
  prefs.filter.mockRejectedValueOnce(new Error("offline"));
  prefs.filter.mockResolvedValueOnce([{ id: "prefs", user_id: "other" }]);
  prefs.filter.mockResolvedValueOnce([{ id: "prefs", user_id: owner.id, blocked_hashes: "malformed" }]);
  for (let i = 0; i < 3; i++) expect(await reveal()).toEqual({ error: "Reading room unavailable" });
  activity.filter.mockRejectedValueOnce(new Error("offline"));
  expect(await reveal()).toEqual({ error: "Reading room unavailable" });
});
