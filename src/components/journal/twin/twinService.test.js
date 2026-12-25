// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { expect, it, vi } from "vitest";

const body = { user_id: "owner", pair_id: "pair", twin_hash: "member", day: 1, body: "A quiet morning" };
const pair = {
  id: body.pair_id, a_hash: body.twin_hash, b_hash: "other", status: "active",
  start_date: new Date().toISOString().split("T")[0], match_phase: "unknown", match_language: "en-GB",
};
const pending = { ...pair, status: "pending", b_hash: null };
const mine = { id: "entry", pair_id: pair.id, author_hash: body.twin_hash, day: 1, body: body.body };
const other = { ...mine, id: "other-entry", author_hash: "other", body: "A private answer" };

function fixture(name) {
  const source = readFileSync(`base44/functions/${name}/entry.ts`, "utf8")
    .replace(/^import \{ createClientFromRequest \} from 'npm:@base44\/sdk@[^']+';\r?\n/m, "");
  const code = transformSync(source, { loader: "ts", format: "cjs" }).code;
  const TwinPair = {
    get: vi.fn().mockResolvedValue(pair), filter: vi.fn().mockResolvedValue([]),
    update: vi.fn().mockResolvedValue({ ok: true }), create: vi.fn().mockResolvedValue(pending),
  };
  const TwinEntry = {
    filter: vi.fn().mockResolvedValue([]), create: vi.fn().mockResolvedValue(mine), update: vi.fn().mockResolvedValue(mine),
  };
  let handler;
  runInNewContext(code, {
    createClientFromRequest: () => ({
      auth: { me: async () => ({ id: body.user_id }) },
      asServiceRole: { entities: { TwinPair, TwinEntry } },
    }),
    Deno: { serve: fn => { handler = fn; } }, Response, setTimeout, clearTimeout,
  });
  return {
    TwinPair, TwinEntry,
    async call(payload = body) {
      const response = await handler(new Request("https://fixture.invalid/twin", {
        method: "POST", body: JSON.stringify(payload),
      }));
      return { status: response.status, data: await response.json() };
    },
  };
}

it.each(["getTwinDay", "cancelTwin"])("%s only treats a confirmed 404 as absence", async name => {
  const { TwinPair, call } = fixture(name);
  TwinPair.get.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ ...pair, id: "different" }).mockRejectedValueOnce({ status: 404 });
  for (let i = 0; i < 3; i++) expect((await call()).status).toBe(503);
  expect((await call()).data).toEqual({ ok: true, pair_id: pair.id, gone: true });
  expect(TwinPair.update).not.toHaveBeenCalled();
});

it("returns only a confirmed pairing and never reveals a twin’s answer before the caller writes", async () => {
  const { TwinEntry, call } = fixture("getTwinDay");
  expect((await call({ ...body, twin_hash: "stranger" })).status).toBe(403);
  TwinEntry.filter.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce([other, other])
    .mockResolvedValueOnce([other]).mockResolvedValueOnce([other, mine]);
  expect((await call()).status).toBe(503);
  expect((await call()).status).toBe(503);
  expect((await call()).data).toMatchObject({ mine: null, twin: null, twinAnswered: false });
  expect((await call()).data).toMatchObject({ mine: { body: mine.body }, twin: { body: other.body }, twinAnswered: true });
});

it("does not confirm cancellation until the pending row is verified as abandoned", async () => {
  const { TwinPair, call } = fixture("cancelTwin");
  TwinPair.get.mockResolvedValue(pending);
  expect((await call()).status).toBe(503);
  TwinPair.get.mockResolvedValueOnce(pending).mockResolvedValueOnce({ ...pending, status: "abandoned" });
  expect((await call()).data).toMatchObject({ ok: true, status: "abandoned", pair_id: pair.id });
});

it("does not create a new match when an existing pairing or the candidate list is uncertain", async () => {
  const { TwinPair, call } = fixture("joinTwin");
  TwinPair.filter.mockRejectedValueOnce(new Error("Offline"));
  expect((await call()).status).toBe(503);
  TwinPair.filter.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("Offline"));
  expect((await call()).status).toBe(503);
  TwinPair.filter.mockResolvedValueOnce([pending]);
  expect((await call()).data.pair).toMatchObject({ id: pair.id, status: "pending", role: "a" });
  expect(TwinPair.create).not.toHaveBeenCalled();
  expect(TwinPair.update).not.toHaveBeenCalled();
});

it("does not create a second pairing when a candidate assignment cannot be verified", async () => {
  const { TwinPair, call } = fixture("joinTwin");
  const candidate = { ...pending, a_hash: "other" };
  TwinPair.filter.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([candidate]);
  TwinPair.get.mockResolvedValueOnce(candidate).mockRejectedValueOnce(new Error("Offline"));
  expect((await call()).status).toBe(503);
  expect(TwinPair.update).toHaveBeenCalledOnce();
  expect(TwinPair.create).not.toHaveBeenCalled();
});

it("returns a confirmed match after the explicit join action", async () => {
  const { TwinPair, call } = fixture("joinTwin");
  TwinPair.get.mockResolvedValueOnce(pending);
  expect((await call()).data.pair).toMatchObject({ id: pair.id, status: "pending", role: "a", paired: false });
  expect(TwinPair.create).toHaveBeenCalledOnce();
});

it("requires a successful lookup and an exact answer before confirming a post", async () => {
  const { TwinEntry, call } = fixture("postTwinEntry");
  TwinEntry.filter.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce([mine, mine]);
  expect((await call()).status).toBe(503);
  expect((await call()).status).toBe(503);
  expect(TwinEntry.create).not.toHaveBeenCalled();
  expect(TwinEntry.update).not.toHaveBeenCalled();
  expect((await call()).status).toBe(503);
  TwinEntry.filter.mockResolvedValue([mine]);
  expect((await call()).data).toEqual({ ok: true, pair_id: pair.id, day: 1 });
  expect(TwinEntry.create).toHaveBeenCalledOnce();
  expect(TwinEntry.update).toHaveBeenCalledOnce();
});
