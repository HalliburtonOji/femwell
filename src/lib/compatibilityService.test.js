// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { expect, it, vi } from "vitest";

const source = readFileSync("base44/functions/generateCompatibility/entry.ts", "utf8")
  .replace(/^import \{ createClientFromRequest \} from 'npm:@base44\/sdk@[^']+';\r?\n/m, "");
const code = transformSync(source, { loader: "ts", format: "cjs" }).code;
const user = { id: "owner" };
const profile = { id: "one", user_id: user.id, consent_ai_processing: true };
const input = { user_id: user.id, their_name: "Private name", their_birthday: "1996-04-27" };
const output = { label: "Air meets Earth · steady", narrative: "A conversation starter.",
  score: 70, talk_score: 70, touch_score: 60, trust_score: 75, grow_score: 72 };

function fixture() {
  const me = vi.fn().mockResolvedValue(user);
  const create = vi.fn(async row => ({ id: "saved", ...row }));
  const entities = {
    UserProfile: { filter: vi.fn().mockResolvedValue([profile]) },
    CompatibilityReading: { filter: vi.fn().mockResolvedValue([]), create },
    AstroProfile: { filter: vi.fn().mockResolvedValue([{ id: "chart", user_id: user.id, birth_date: "1982-10-10" }]) },
    UserPreferences: { filter: vi.fn().mockResolvedValue([]) },
  };
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({
    choices: [{ message: { content: JSON.stringify(output) } }],
  }) });
  let handler;
  runInNewContext(code, {
    createClientFromRequest: () => ({ auth: { me }, asServiceRole: { entities } }),
    Deno: { serve: callback => { handler = callback; }, env: { get: () => "fixture" } },
    Response, fetch, AbortSignal, setTimeout, clearTimeout,
  });
  const request = (body = input) => handler(new Request("https://fixture.invalid", {
    method: "POST", body: JSON.stringify(body),
  }));
  return { request, me, entities, fetch, create };
}

it.each([null, { id: "other", role: "admin" }, { id: "owner", ok: false }])("denies invalid callers before service reads", async account => {
  const f = fixture();
  f.me.mockResolvedValue(account);
  expect((await f.request()).status).toBe(403);
  expect(f.entities.UserProfile.filter).not.toHaveBeenCalled();
  expect(f.fetch).not.toHaveBeenCalled();
  expect(f.create).not.toHaveBeenCalled();
});

it.each([
  [], [profile, { ...profile, id: "two", consent_ai_processing: false }],
  [profile, { ...profile, id: "two", consent_ai_processing: undefined }],
  [{ ...profile, user_id: "other" }], [profile, profile], null,
])("requires every owned profile to have active consent", async (...rows) => {
  const f = fixture();
  f.entities.UserProfile.filter.mockResolvedValue(rows);
  expect((await f.request()).status).toBe(403);
  expect(f.entities.CompatibilityReading.filter).not.toHaveBeenCalled();
  expect(f.fetch).not.toHaveBeenCalled();
  expect(f.create).not.toHaveBeenCalled();
});

it("sends only sign information and keeps the named pairing in the owned record", async () => {
  const f = fixture();
  const response = await f.request();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ ok: true, reading: { ...input, ...output } });
  const body = f.fetch.mock.calls[0][1].body;
  expect(body).toContain("Libra");
  expect(body).toContain("Taurus");
  for (const value of [input.their_name, input.their_birthday, "1982-10-10", user.id]) {
    expect(body).not.toContain(value);
  }
});

it("stops when consent is withdrawn during generation", async () => {
  const f = fixture();
  f.entities.UserProfile.filter.mockResolvedValueOnce([profile]).mockResolvedValueOnce([profile])
    .mockResolvedValueOnce([{ ...profile, consent_ai_processing: false }]);
  expect((await f.request()).status).toBe(403);
  expect(f.fetch).toHaveBeenCalledOnce();
  expect(f.create).not.toHaveBeenCalled();
});

it("preserves a matching cached pairing without calling the provider", async () => {
  const f = fixture();
  f.entities.CompatibilityReading.filter.mockResolvedValue([{ ...input, ...output, id: "cached" }]);
  expect(await (await f.request()).json()).toMatchObject({ ok: true, cached: true, reading: { id: "cached" } });
  expect(f.fetch).not.toHaveBeenCalled();
  expect(f.create).not.toHaveBeenCalled();
});

it("rejects failed cache reads and invalid partner birthdays before generation", async () => {
  const f = fixture();
  f.entities.CompatibilityReading.filter.mockRejectedValue(new Error("offline"));
  expect((await f.request()).status).toBe(503);
  expect((await f.request({ ...input, their_birthday: "1998-02-29" })).status).toBe(400);
  expect(f.fetch).not.toHaveBeenCalled();
  expect(f.create).not.toHaveBeenCalled();
});

it("does not expose another account’s returned record", async () => {
  const f = fixture();
  f.create.mockResolvedValue({ ...input, id: "foreign", user_id: "someone-else" });
  const response = await f.request();
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("someone-else");
});
