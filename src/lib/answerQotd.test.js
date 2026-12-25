// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { expect, it, vi } from "vitest";

const source = readFileSync("base44/functions/answerQotd/entry.ts", "utf8")
  .replace(/^import \{ createClientFromRequest \} from 'npm:@base44\/sdk@[^']+';\r?\n/m, "");
const code = transformSync(source, { loader: "ts", format: "cjs" }).code;
const owner = "owner";
const scope = { author_hash: "a".repeat(64), prompt_day: "2026-12-25" };
const answer = { ...scope, user_id: owner, prompt_key: "q1", body: "I saw the sunrise." };
const row = { ...scope, id: "answer", prompt_key: answer.prompt_key, body: answer.body,
  created_date: "2026-12-25T07:00:00Z", hidden: false };

function fixture() {
  let handler;
  const me = vi.fn().mockResolvedValue({ id: owner });
  const QotdResponse = {
    filter: vi.fn().mockResolvedValueOnce([]).mockResolvedValue([row]),
    create: vi.fn().mockResolvedValue(row),
  };
  runInNewContext(code, {
    createClientFromRequest: () => ({ auth: { me }, asServiceRole: { entities: { QotdResponse } } }),
    Deno: { serve: callback => { handler = callback; } },
    Response, setTimeout, clearTimeout,
  });
  async function call(payload = answer) {
    const response = await handler({ json: async () => payload });
    return { status: response.status, body: await response.json() };
  }
  return { call, me, ...QotdResponse };
}

it("returns only the persisted public answer after a second exact lookup", async () => {
  const { call, filter, create } = fixture();
  expect(await call({ ...answer, body: "  " + answer.body + "  ", extra: "ignore" })).toEqual({
    status: 200,
    body: { ok: true, response: { id: row.id, body: row.body, created_date: row.created_date } },
  });
  expect(filter.mock.calls).toEqual([[scope, "-created_date", 2], [scope, "-created_date", 2]]);
  expect(create).toHaveBeenCalledExactlyOnceWith({ ...scope, prompt_key: "q1", body: row.body, hidden: false });
});

it("requires the signed-in owner even for an administrator", async () => {
  const { call, me, filter, create } = fixture();
  me.mockResolvedValueOnce(null);
  expect((await call()).status).toBe(401);
  me.mockResolvedValue({ id: owner, role: "admin" });
  expect((await call({ ...answer, user_id: "other" })).status).toBe(403);
  expect((await call({ ...answer, user_id: undefined })).status).toBe(403);
  expect(filter).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
});

it.each([
  { author_hash: "not a hash" }, { author_hash: {} }, { prompt_day: "2026-02-29" },
  { prompt_day: "2026-13-40" }, { prompt_key: [] }, { body: {} }, { body: "" }, { body: "x".repeat(281) },
])("rejects malformed input before querying %#", async patch => {
  const { call, filter, create } = fixture();
  expect((await call({ ...answer, ...patch })).status).toBe(400);
  expect(filter).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
});

it("keeps the crisis intercept ahead of all entity access", async () => {
  const { call, filter, create } = fixture();
  expect(await call({ ...answer, body: "I am not safe at home" })).toEqual({
    status: 200, body: { ok: false, intercept: true },
  });
  expect(filter).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
});

it("only accepts a retry when prompt, body and visibility match exactly", async () => {
  const { call, filter, create } = fixture();
  filter.mockReset().mockResolvedValue([row]);
  expect(await call()).toEqual({ status: 200, body: { ok: true, already: true } });
  for (const patch of [{ body: "Another answer" }, { prompt_key: "q2" }, { prompt_key: undefined }]) {
    expect((await call({ ...answer, ...patch })).status).toBe(409);
  }
  filter.mockResolvedValue([{ ...row, hidden: true }]);
  expect((await call()).status).toBe(409);
  expect(create).not.toHaveBeenCalled();
});

it.each([
  null, {}, [null], [{ ...row, id: "" }], [{ ...row, author_hash: "b".repeat(64) }],
  [{ ...row, prompt_day: "2026-12-24" }], [row, { ...row, id: "duplicate" }],
])("fails closed on an invalid first lookup %#", async rows => {
  const { call, filter, create } = fixture();
  filter.mockReset().mockResolvedValue(rows);
  expect((await call()).status).toBe(503);
  expect(create).not.toHaveBeenCalled();
});

it("does not treat an unavailable lookup as an empty day", async () => {
  const { call, filter, create } = fixture();
  filter.mockReset().mockRejectedValue(new Error("Offline"));
  expect((await call()).status).toBe(503);
  expect(create).not.toHaveBeenCalled();
});

it("fails a timed-out lookup without creating a second response", async () => {
  vi.useFakeTimers();
  try {
    const { call, filter, create } = fixture();
    filter.mockReset().mockReturnValue(new Promise(() => {}));
    const pending = call();
    await vi.advanceTimersByTimeAsync(2500);
    expect((await pending).status).toBe(503);
    expect(create).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("treats a lost write receipt as uncertain and accepts an exact retry only after readback", async () => {
  const { call, create } = fixture();
  create.mockRejectedValueOnce(new Error("Lost acknowledgement"));
  expect((await call()).status).toBe(500);
  expect(await call()).toEqual({ status: 200, body: { ok: true, already: true } });
  expect(create).toHaveBeenCalledTimes(1);
});

it.each([null, {}, { id: row.id, ok: false }, { id: row.id, success: false }])(
  "rejects a failed create %#", async receipt => {
    const { call, filter, create } = fixture();
    create.mockResolvedValue(receipt);
    expect((await call()).status).toBe(500);
    expect(filter).toHaveBeenCalledTimes(1);
  },
);

it.each([
  [], null, [{ ...row, id: "different" }], [{ ...row, author_hash: "b".repeat(64) }],
  [{ ...row, body: "stale" }], [{ ...row, prompt_key: "q2" }], [{ ...row, hidden: true }],
  [{ ...row, prompt_day: "2026-12-24" }], [row, { ...row, id: "duplicate" }],
])("withholds a receipt for a missing, ambiguous or stale saved answer %#", async saved => {
  const { call, filter } = fixture();
  filter.mockResolvedValue(saved);
  const result = await call();
  expect(result.status).toBe(503);
  expect(result.body).not.toHaveProperty("response");
});
