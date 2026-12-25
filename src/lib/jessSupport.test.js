// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const code = readFileSync("base44/functions/jessSupport/entry.ts", "utf8")
  .replace(/^import \{ createClientFromRequest \} from 'npm:@base44\/sdk@[^']+';\r?\n/m, "");

async function invoke(actor, payload) {
  const access = vi.fn(() => { throw new Error("Unexpected access to private data or providers"); });
  const client = {
    auth: { me: async () => actor },
    get asServiceRole() { return access(); },
    get entities() { return access(); },
    get integrations() { return access(); },
    get functions() { return access(); },
  };
  let handler;
  runInNewContext(code, {
    createClientFromRequest: () => client,
    Deno: { serve: callback => { handler = callback; } },
    Response,
  });
  const response = await handler(new Request("https://fixture.invalid/jessSupport", {
    method: "POST",
    body: JSON.stringify(payload),
  }));
  expect(access).not.toHaveBeenCalled();
  return { status: response.status, body: await response.json() };
}

describe("legacy automatic Jess replies", () => {
  it.each([
    ["author", { post_id: "thread" }],
    ["reader", { post_id: "thread", backstop: true }],
    ["reader", { post_id: "thread", user_id: "author", consent_ai_processing: true, body: "private text" }],
  ])("skips a request from %s without reading the post or replying", async (id, payload) => {
    expect(await invoke({ id }, payload)).toEqual({
      status: 200,
      body: { ok: true, skipped: "automatic-replies-disabled" },
    });
  });

  it("rejects unsigned requests and malformed post IDs", async () => {
    expect((await invoke(null, { post_id: "thread" })).status).toBe(401);
    expect((await invoke({ id: "reader" }, { post_id: {} })).status).toBe(400);
  });
});
