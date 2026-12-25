// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { expect, it, vi } from "vitest";

const source = readFileSync("base44/functions/postEcho/entry.ts", "utf8")
  .replace(/^import \{ createClientFromRequest \} from 'npm:@base44\/sdk@[^']+';\r?\n/m, "");
const code = transformSync(source, { loader: "ts", format: "cjs" }).code;
const owner = "owner";
const post = {
  action: "post", user_id: owner, body: "I found a quiet moment today.",
  author_hash: "a".repeat(64), visibility: "all", phase: "unknown",
  live_at: new Date(Date.now() + 60000).toISOString(),
  expires_at: new Date(Date.now() + 172860000).toISOString(),
};
const row = { id: "line", body: post.body, author_hash: post.author_hash, visibility: "all",
  live_at: post.live_at, expires_at: post.expires_at, hidden: false, report_count: 0 };
const report = { action: "report", user_id: owner, echo_id: row.id };

function fixture(initial = row) {
  let handler;
  const Echo = {
    get: vi.fn().mockResolvedValueOnce(initial),
    filter: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockResolvedValue(row),
    update: vi.fn().mockResolvedValue({ id: row.id }),
    delete: vi.fn().mockResolvedValue({ ok: true }),
  };
  const me = vi.fn().mockResolvedValue({ id: owner });
  runInNewContext(code, {
    createClientFromRequest: () => ({ auth: { me }, asServiceRole: { entities: { Echo } } }),
    Deno: { serve: callback => { handler = callback; } },
    Response, setTimeout, clearTimeout,
  });
  async function call(payload) {
    const response = await handler(new Request("https://fixture.invalid/echo", {
      method: "POST", body: JSON.stringify(payload),
    }));
    return { status: response.status, body: await response.json() };
  }
  return { call, me, Echo };
}

it("confirms the persisted anonymous echo and omits the user id from the write", async () => {
  const { call, Echo } = fixture();
  expect(await call(post)).toEqual({ status: 200, body: { ok: true, confirmed: true, echo: row } });
  expect(Echo.create.mock.calls[0][0]).not.toHaveProperty("user_id");
  expect(Echo.get).toHaveBeenCalledWith(row.id);
});

it.each([
  null, { ...row, id: "different" }, { ...row, author_hash: "another" }, { ...row, body: "stale" },
  { ...row, live_at: "other" }, { ...row, expires_at: "other" }, { ...row, hidden: true },
  { ...row, visibility: "circles" },
])("rejects mismatched or missing post readbacks %#", async saved => {
  const { call } = fixture(saved);
  const result = await call(post);
  expect(result.status).toBe(503);
  expect(result.body).not.toHaveProperty("echo");
});

it("rejects an unavailable or wrong-owner daily-limit lookup before creating an echo", async () => {
  const { call, Echo } = fixture();
  Echo.filter.mockRejectedValueOnce(new Error()).mockResolvedValueOnce([{ ...row, author_hash: "other" }]);
  expect((await call(post)).status).toBe(503);
  expect((await call(post)).status).toBe(503);
  expect(Echo.create).not.toHaveBeenCalled();
});

it("rejects a failed create before reading a receipt", async () => {
  const { call, Echo } = fixture();
  Echo.create.mockResolvedValue({ id: row.id, success: false });
  expect((await call(post)).status).toBe(500);
  expect(Echo.get).not.toHaveBeenCalled();
});

it.each([0, 1])("confirms the exact report target and visibility at count %i", async count => {
  const { call, Echo } = fixture({ ...row, report_count: count });
  const hidden = count === 1;
  Echo.get.mockResolvedValueOnce({ ...row, report_count: count + 1, hidden });
  expect(await call(report)).toEqual({
    status: 200, body: { ok: true, reported: true, confirmed: true, target_id: row.id, hidden },
  });
  expect(Echo.update).toHaveBeenCalledWith(row.id, { report_count: count + 1, hidden });
});

it.each([null, row, { ...row, report_count: 1, hidden: true }, { ...row, id: "other", report_count: 1 }])(
  "rejects an unconfirmed report %#", async saved => {
    const { call, Echo } = fixture();
    Echo.get.mockResolvedValueOnce(saved);
    expect((await call(report)).status).toBe(503);
  },
);

it("rejects a failed report write and wrong initial target", async () => {
  const { call, Echo } = fixture();
  Echo.update.mockRejectedValueOnce(new Error());
  expect((await call(report)).status).toBe(500);
  expect(Echo.get).toHaveBeenCalledTimes(1);
  Echo.get.mockResolvedValueOnce({ ...row, id: "wrong" });
  expect((await call(report)).status).toBe(404);
  expect(Echo.update).toHaveBeenCalledTimes(1);
});

it("requires the authenticated reporter and a matching user id", async () => {
  const { call, me, Echo } = fixture();
  me.mockResolvedValueOnce(null);
  expect((await call(report)).status).toBe(401);
  expect((await call({ ...report, user_id: "wrong" })).status).toBe(403);
  expect((await call({ ...report, user_id: undefined })).status).toBe(403);
  expect(Echo.get).not.toHaveBeenCalled();
});
