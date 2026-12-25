// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { expect, it, vi } from "vitest";

const source = readFileSync("base44/functions/askStars/entry.ts", "utf8")
  .replace(/^import \{ createClientFromRequest \} from 'npm:@base44\/sdk@[^']+';\r?\n/m, "");
const code = transformSync(source, { loader: "ts", format: "cjs" }).code;
const owner = "owner";
const request = { user_id: owner, question: "How can I make space for a new idea?" };
const profile = { user_id: owner, id: "me", consent_ai_processing: true, first_name: "PrivateName" };
const response = "Let your Gemini curiosity pick a small starting point.";
const unsaved = { ok: true, answer: response, thread_id: null, question_msg: null, answer_msg: null };

function entity(rows = []) {
  return {
    filter: vi.fn(async query => rows.filter(row => Object.entries(query).every(([key, value]) => row[key] === value))),
    create: vi.fn(async fields => {
      const record = { ...fields, id: "row-" + rows.length, private: "hidden" };
      rows.push(record);
      return record;
    }),
  };
}

function fixture() {
  let handler;
  const me = vi.fn().mockResolvedValue({ id: owner });
  const entities = {
    UserProfile: entity([profile]),
    AstroProfile: entity([{ user_id: owner, id: "astro", sun_sign: "Gemini", moon_sign: "Libra" }]),
    UserPreferences: entity([]),
    AdviceThreads: entity(),
    AdviceMessages: entity(),
    IngestErrorLog: entity(),
  };
  const fetch = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ choices: [{ message: { content: response }, finish_reason: "stop" }] }),
  });
  runInNewContext(code, {
    createClientFromRequest: () => ({ auth: { me }, asServiceRole: { entities } }),
    Deno: { serve: callback => { handler = callback; }, env: { get: () => "mock" } },
    Response, AbortSignal, setTimeout, clearTimeout, fetch,
  });
  async function call(payload = request) {
    const result = await handler({ json: async () => payload });
    expect(entities.IngestErrorLog.create).not.toHaveBeenCalled();
    return { status: result.status, body: await result.json() };
  }
  const prompt = () => JSON.parse(fetch.mock.calls[0][1].body).messages;
  return { call, me, fetch, prompt, ...entities };
}

it("returns only the verified owner’s thread and two exact message receipts", async () => {
  const f = fixture();
  const result = await f.call({ ...request, question: "  " + request.question + "  " });
  const common = { user_id: owner, thread_id: "row-0" };
  expect(result).toEqual({ status: 200, body: {
    thread_id: common.thread_id, ok: true, answer: response,
    question_msg: { ...common, role: "user", id: "row-0", content: request.question },
    answer_msg: { ...common, role: "assistant", id: "row-1", content: response },
  } });
  expect(f.AdviceThreads.create).toHaveBeenCalledWith({ user_id: owner, topic: "horoscope", title: request.question });
  expect(f.AdviceMessages.filter).toHaveBeenCalledWith(common, "created_date", 3);
  expect(f.prompt()[1].content).toContain("Sun in Gemini");
  expect(f.prompt()[1].content).not.toMatch(/PrivateName|Cycle phase|owner/);
});

it("uses the birth-date fallback privately and honours tone and cycle preferences", async () => {
  const f = fixture();
  f.AstroProfile.filter.mockResolvedValue([{ user_id: owner, id: "astro", birth_date: "1992-01-04", moon_sign: "untrusted" }]);
  f.UserPreferences.filter.mockResolvedValue([{ user_id: owner, id: "prefs", horoscope_quiet_mode: true, horoscope_soft_sky: true }]);
  f.UserProfile.filter.mockResolvedValue([{ ...profile, consent_cycle_data: true, last_period_start_date: new Date().toISOString().slice(0, 10) }]);
  expect((await f.call()).status).toBe(200);
  const [system, prompt] = f.prompt();
  expect(system.content).toMatch(/Quiet Mode is active/);
  expect(system.content).toMatch(/Soft Sky is active/);
  expect(prompt.content).toContain("Sun in Capricorn");
  expect(prompt.content).toContain("Cycle phase: menstrual");
  expect(prompt.content).not.toMatch(/1992|untrusted|PrivateName/);
});

it("omits a tracked cycle after consent is withdrawn and before generation", async () => {
  const f = fixture();
  const cycle = { ...profile, consent_cycle_data: true, last_period_start_date: new Date().toISOString().slice(0, 10) };
  f.UserProfile.filter.mockResolvedValueOnce([cycle]).mockResolvedValue([{ ...cycle, consent_cycle_data: false }]);
  expect((await f.call()).status).toBe(200);
  expect(f.prompt()[1].content).not.toContain("Cycle phase");
});

it("stops before writing a reading that used a now-revoked cycle", async () => {
  const f = fixture();
  const cycle = { ...profile, consent_cycle_data: true, last_period_start_date: new Date().toISOString().slice(0, 10) };
  f.UserProfile.filter.mockResolvedValueOnce([cycle]).mockResolvedValueOnce([cycle]).mockResolvedValue([profile]);
  expect((await f.call()).status).toBe(403);
  expect(f.fetch).toHaveBeenCalledTimes(1);
  expect(f.AdviceThreads.create).not.toHaveBeenCalled();
});

it.each([null, { id: "other", role: "admin" }, { id: owner, success: false }])("denies unverified actor %j", async actor => {
  const f = fixture();
  f.me.mockResolvedValue(actor);
  expect((await f.call()).status).toBe(403);
  expect(f.UserProfile.filter).not.toHaveBeenCalled();
  expect(f.fetch).not.toHaveBeenCalled();
});

it.each([[], [profile, { ...profile, id: "second", consent_ai_processing: false }],
  [{ ...profile, consent_ai_processing: "true" }], [{ ...profile, user_id: "other" }], [profile, profile],
  Array.from({ length: 100 }, (_, index) => ({ ...profile, id: String(index) })),
])("fails closed on incomplete or ambiguous consent %#", async rows => {
  const f = fixture();
  f.UserProfile.filter.mockResolvedValue(rows);
  expect((await f.call()).status).toBe(403);
  expect(f.AstroProfile.filter).not.toHaveBeenCalled();
  expect(f.fetch).not.toHaveBeenCalled();
  expect(f.AdviceThreads.create).not.toHaveBeenCalled();
});

it.each(["AstroProfile", "UserPreferences"])("blocks failed and foreign %s context", async name => {
  const f = fixture();
  f[name].filter.mockRejectedValueOnce(new Error("private")).mockResolvedValueOnce([{ ...profile, user_id: "other" }]);
  expect((await f.call()).status).toBe(503);
  expect((await f.call()).status).toBe(503);
  expect(f.fetch).not.toHaveBeenCalled();
});

it.each([{}, [], " ", "x".repeat(2001)])("rejects malformed question %#", async question => {
  const f = fixture();
  expect((await f.call({ ...request, question })).status).toBe(400);
  expect(f.fetch).not.toHaveBeenCalled();
});

it.each(["I don’t want to live", "Should I stop my medication?", "Can the stars tell if I’m pregnant?", "I’m not safe at home"])("screens unsafe requests before model access", async question => {
  const f = fixture();
  expect((await f.call({ ...request, question })).status).toBe(422);
  expect(f.fetch).not.toHaveBeenCalled();
  expect(f.AdviceThreads.create).not.toHaveBeenCalled();
});

it("withholds unsafe model output and raw provider failures", async () => {
  const f = fixture();
  f.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({
    choices: [{ message: { content: "Stop taking your medication" }, finish_reason: "stop" }],
  }) }).mockRejectedValueOnce(new Error("private content"));
  const unsafe = await f.call();
  expect(unsafe.status).toBe(422);
  expect(unsafe.body.answer).toBeUndefined();
  const failed = await f.call();
  expect(failed.status).toBe(502);
  expect(JSON.stringify(failed)).not.toContain("private");
  expect(f.AdviceThreads.create).not.toHaveBeenCalled();
});

it.each([1, 2, 3, 4, 5])("rechecks consent before each privileged step and final receipt %#", async allowedReads => {
  const f = fixture();
  f.UserProfile.filter.mockResolvedValue([]);
  for (let i = 0; i < allowedReads; i++) f.UserProfile.filter.mockResolvedValueOnce([profile]);
  expect((await f.call()).status).toBe(403);
  expect(f.fetch).toHaveBeenCalledTimes(allowedReads >= 2 ? 1 : 0);
  expect(f.AdviceThreads.create).toHaveBeenCalledTimes(allowedReads >= 3 ? 1 : 0);
  expect(f.AdviceMessages.create).toHaveBeenCalledTimes(Math.max(0, allowedReads - 3));
});

it("stops on an unconfirmed thread without a blind retry or raw log", async () => {
  const f = fixture();
  f.AdviceThreads.create.mockRejectedValueOnce(new Error("private")).mockResolvedValueOnce({ id: "unknown" });
  for (let i = 0; i < 2; i++) expect((await f.call()).body).toEqual(unsaved);
  expect(f.AdviceThreads.create).toHaveBeenCalledTimes(2);
  expect(f.AdviceMessages.create).not.toHaveBeenCalled();
});

it("does not return a private answer after the account changes during a failed save", async () => {
  const f = fixture();
  f.AdviceThreads.create.mockImplementation(async () => {
    f.me.mockResolvedValue({ id: "other" });
    throw new Error("private");
  });
  const result = await f.call();
  expect(result.status).toBe(403);
  expect(result.body.answer).toBeUndefined();
  expect(f.AdviceMessages.create).not.toHaveBeenCalled();
});

it("stops before writing an answer if the question belongs to someone else", async () => {
  const f = fixture();
  f.AdviceMessages.create.mockResolvedValueOnce({ ...request, user_id: "other", id: "q" });
  expect((await f.call()).body).toEqual(unsaved);
  expect(f.AdviceMessages.create).toHaveBeenCalledTimes(1);
});

it.each(["AdviceThreads", "AdviceMessages"])("requires readback from %s before claiming history", async name => {
  const f = fixture();
  f[name].filter.mockResolvedValueOnce([]);
  expect((await f.call()).body).toEqual(unsaved);
  expect(f.AdviceMessages.create).toHaveBeenCalledTimes(2);
});

it("rejects a mismatched answer even when the thread and message IDs agree", async () => {
  const f = fixture();
  f.AdviceMessages.filter.mockImplementationOnce(async () => [
    { ...request, id: "row-0", thread_id: "row-0", role: "user", content: request.question },
    { user_id: owner, id: "row-1", thread_id: "row-0", role: "assistant", content: "Other answer" },
  ]);
  expect((await f.call()).body).toEqual(unsaved);
});
