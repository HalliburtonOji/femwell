// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { expect, it, vi } from "vitest";

const body = { user_id: "owner", request_id: "request", writer_hash: "writer", receiver_hash: "reader" };
const row = {
  id: body.request_id, status: "opened", writer_hash: body.writer_hash, receiver_hash: body.receiver_hash,
  cancel_until: "2099-01-01T00:00:00Z", expires_at: "2099-01-02T00:00:00Z", entry_ciphertext: "private",
};
const missing = { status: 404 };

function fixture(name) {
  const source = readFileSync(`base44/functions/${name}/entry.ts`, "utf8")
    .replace(/^import \{ createClientFromRequest \} from 'npm:@base44\/sdk@[^']+';\r?\n/m, "");
  const code = transformSync(source, { loader: "ts", format: "cjs" }).code;
  const WitnessRequest = {
    get: vi.fn().mockResolvedValue(row), delete: vi.fn().mockResolvedValue({ ok: true }),
    filter: vi.fn().mockResolvedValue([]), update: vi.fn(),
  };
  const WitnessStrike = { filter: vi.fn().mockResolvedValue([]) };
  let handler;
  runInNewContext(code, {
    createClientFromRequest: () => ({
      auth: { me: async () => ({ id: body.user_id }) },
      asServiceRole: { entities: { WitnessRequest, WitnessStrike } },
    }),
    Deno: { serve: fn => { handler = fn; } }, Response, setTimeout, clearTimeout,
  });
  return {
    records: WitnessRequest,
    async call(payload = body) {
      const response = await handler(new Request("https://fixture.invalid/witness", {
        method: "POST", body: JSON.stringify(payload),
      }));
      return { status: response.status, data: await response.json() };
    },
  };
}

it.each(["cancelWitness", "getWitnessStatus"])("%s only treats a confirmed 404 as absent", async method => {
  const { records, call } = fixture(method);
  records.get.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(null).mockRejectedValueOnce(missing);
  expect((await call()).status).toBe(503);
  expect((await call()).status).toBe(503);
  expect((await call()).data).toEqual(method === "cancelWitness" ? { ok: true, alreadyGone: true } : { ok: true, gone: true });
  expect(records.delete).not.toHaveBeenCalled();
});

it("requires a successful delete and verified absence before confirming cancellation", async () => {
  const { records, call } = fixture("cancelWitness");
  records.delete.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ ok: false });
  expect((await call()).status).toBe(503);
  expect((await call()).status).toBe(503);
  expect((await call()).status).toBe(503);
  records.get.mockResolvedValueOnce(row).mockRejectedValueOnce(new Error("offline"));
  expect((await call()).status).toBe(503);
  records.get.mockResolvedValueOnce(row).mockRejectedValueOnce(missing);
  expect((await call()).data).toEqual({ ok: true, deleted: true });
});

it("preserves authorship, response and cancellation boundaries", async () => {
  const { records, call } = fixture("cancelWitness");
  expect((await call({ ...body, writer_hash: "someone else" })).status).toBe(403);
  records.get.mockResolvedValueOnce({ ...row, status: "responded" }).mockResolvedValueOnce({ ...row, cancel_until: "2000-01-01" });
  expect((await call()).status).toBe(409);
  expect((await call()).status).toBe(409);
  expect(records.delete).not.toHaveBeenCalled();
});

it("does not release a reported claim again even before the automatic hiding threshold", async () => {
  const { records, call } = fixture("claimWitness");
  records.filter.mockResolvedValueOnce([{ ...row, report_count: 1, hidden: false }]).mockResolvedValueOnce([row]);
  expect((await call()).data).toEqual({ ok: true, reported: true });
  expect((await call()).data.request.id).toBe(row.id);
  expect(records.update).not.toHaveBeenCalled();
});
