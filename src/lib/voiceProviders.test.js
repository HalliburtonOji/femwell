// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { expect, it, vi } from "vitest";

const endpoints = ["generateAudio", "voiceTTS", "guideVoiceSession", "generateVoiceScript"];
const owner = "reader";
const consent = { id: "profile", user_id: owner, consent_ai_processing: true };
const item = { id: "item", content_key: "quiet", content_type: "MEDITATION", title: "Quiet time" };
const script = { id: "script", voice_script_key: "stored", text: "Take your time." };
const requests = {
  guideVoiceSession: { user_id: owner, instructions: "Welcome." },
  generateAudio: { user_id: owner, content_id: item.id, text: "A moment." },
  voiceTTS: { user_id: owner, content_id: item.id, voice_script_key: script.voice_script_key },
  generateVoiceScript: { user_id: owner, content_id: item.id },
};

function fixture(name) {
  let handler;
  const code = transformSync(readFileSync("base44/functions/" + name + "/entry.ts", "utf8")
    .replace(/^import .*;\r?\n/gm, ""), { loader: "ts", format: "cjs" }).code;
  const me = vi.fn().mockResolvedValue({ id: owner });
  const filter = vi.fn().mockResolvedValue([consent]);
  const audio = new Uint8Array(180000).fill(12);
  const fetch = vi.fn().mockResolvedValue(name === "guideVoiceSession"
    ? Response.json({ id: "session", client_secret: { value: "ephemeral" } })
    : new Response(audio, { headers: { "Content-Type": "audio/mpeg" } }));
  const complete = vi.fn().mockResolvedValue({
    choices: [{ finish_reason: "stop", message: { content: "Gather your thoughts." } }],
  });
  const content = vi.fn().mockResolvedValue([name === "voiceTTS" ? { ...item, voice_script_key: "stored" } : item]);
  const scripts = vi.fn().mockResolvedValue([script]);
  const plans = vi.fn().mockResolvedValue([]);
  const write = vi.fn();
  const entities = {
    UserProfile: { filter },
    ContentItems: { filter: content, update: write },
    VoiceScripts: { filter: scripts, create: write },
    VoiceProfiles: { filter: vi.fn().mockResolvedValue([]) },
    Entitlements: { filter: plans },
  };
  const asServiceRole = { entities, integrations: { Core: { UploadFile: write } } };
  runInNewContext(code, {
    createClientFromRequest: () => ({ auth: { me }, entities, asServiceRole }),
    Deno: { serve: callback => { handler = callback; }, env: { get: () => "fake" } },
    OpenAI: class { chat = { completions: { create: complete } }; },
    fetch, Response, URL, AbortSignal, setTimeout, clearTimeout, btoa,
  });
  async function call(body = requests[name]) {
    const result = await handler({ json: async () => body });
    expect(write).not.toHaveBeenCalled();
    return { status: result.status, body: await result.json() };
  }
  return { me, filter, content, scripts, plans, fetch, complete, call };
}

it.each(endpoints)("%s rejects missing and mismatched identities including admins", async name => {
  const f = fixture(name);
  expect((await f.call({ ...requests[name], user_id: undefined })).status).toBe(403);
  f.me.mockResolvedValue({ id: "another", role: "admin" });
  expect((await f.call()).status).toBe(403);
  expect(f.filter).not.toHaveBeenCalled();
  expect(f.fetch).not.toHaveBeenCalled();
  expect(f.complete).not.toHaveBeenCalled();
});

it.each(endpoints)("%s fails closed on ambiguous, declined or missing consent", async name => {
  const f = fixture(name);
  for (const rows of [[], [consent, consent], [consent, { ...consent, id: "second", consent_ai_processing: false }],
    [{ ...consent, user_id: "other" }], [{ ...consent, consent_ai_processing: "true" }]]) {
    f.filter.mockResolvedValueOnce(rows);
    expect((await f.call()).status).toBe(403);
  }
  f.filter.mockRejectedValueOnce(new Error("private"));
  expect((await f.call()).status).toBe(403);
  expect(f.fetch).not.toHaveBeenCalled();
  expect(f.complete).not.toHaveBeenCalled();
});

it.each(endpoints)("%s withholds a provider response after revocation", async name => {
  const f = fixture(name);
  f.filter.mockResolvedValueOnce([consent]).mockResolvedValue([]);
  expect(await f.call()).toEqual({ status: 403, body: { error: "Account or AI consent unavailable" } });
  expect(f.complete.mock.calls.length + f.fetch.mock.calls.length).toBe(1);
});

it.each(["generateAudio", "voiceTTS"])("%s handles larger audio buffers locally", async name => {
  const f = fixture(name);
  const result = await f.call();
  expect(result.status).toBe(200);
  const audio = result.body.audio_url || result.body.audio_data_url;
  expect(audio.startsWith("data:audio/mpeg;base64,")).toBe(true);
  expect(atob(audio.split(",")[1]).length).toBe(180000);
  expect(f.fetch).toHaveBeenCalledTimes(1);
});

it.each(["generateAudio", "voiceTTS", "generateVoiceScript"])("%s rejects ambiguous, foreign and withheld content before provider calls", async name => {
  const f = fixture(name);
  const current = { ...item, voice_script_key: script.voice_script_key };
  for (const rows of [
    [{ ...current, user_id: "other" }],
    [{ ...current, owner_id: "other" }],
    [{ ...current, hidden: true }],
    [{ ...current, status: "DRAFT" }],
    [{ ...current, private: true }],
    Object.assign([current], { partial: true }),
  ]) {
    f.content.mockResolvedValueOnce(rows);
    expect((await f.call()).status).toBe(403);
  }
  expect(f.fetch).not.toHaveBeenCalled();
  expect(f.complete).not.toHaveBeenCalled();
  expect(f.scripts).not.toHaveBeenCalled();
});

it.each(["voiceTTS", "generateVoiceScript"])("%s withholds a foreign cached script or partial script list", async name => {
  const f = fixture(name);
  f.content.mockResolvedValue([{ ...item, voice_script_key: script.voice_script_key }]);
  const cached = { ...script, audio_data: "https://media.example.invalid/existing.mp3" };
  for (const rows of [
    [{ ...cached, user_id: "other" }],
    [{ ...cached, owner_id: "other" }],
    Object.assign([cached], { partial: true }),
  ]) {
    f.scripts.mockResolvedValueOnce(rows);
    expect((await f.call()).status).toBe(404);
  }
  expect(f.fetch).not.toHaveBeenCalled();
  expect(f.complete).not.toHaveBeenCalled();
});

it("cannot use a cue to bypass an unverified supplied item", async () => {
  const f = fixture("voiceTTS");
  f.content.mockResolvedValue([{ ...item, user_id: "other" }]);
  expect((await f.call({ ...requests.voiceTTS, voice_script_key: "cue_inhale" })).status).toBe(403);
  expect(f.scripts).not.toHaveBeenCalled();
});

it("returns a cached recording only for an entitled, matching item, without contacting AI", async () => {
  const f = fixture("voiceTTS");
  const audio_data = "https://media.example.invalid/existing.mp3";
  f.scripts.mockResolvedValue([{ ...script, audio_data }]);
  f.content.mockResolvedValue([{ ...item, access_tier: "plus", audio_file_url: "script://stored" }]);
  expect((await f.call()).status).toBe(403);
  f.plans.mockResolvedValue([{ user_id: owner, id: "plan", plan: "pro" }]);
  expect((await f.call()).body).toEqual({ cached: true, audio_data_url: audio_data, voice_script_key: "stored" });
  expect((await f.call({ ...requests.voiceTTS, voice_script_key: "unlinked" })).status).toBe(403);
  expect(f.fetch).not.toHaveBeenCalled();
  expect(f.filter).not.toHaveBeenCalled();
});

it("denies duplicate recording keys and malformed audio sources", async () => {
  const f = fixture("voiceTTS");
  f.scripts.mockResolvedValueOnce([script, script]).mockResolvedValueOnce([{ ...script, audio_data: "javascript:void(0)" }]);
  expect((await f.call()).status).toBe(404);
  expect((await f.call()).status).toBe(502);
  expect(f.fetch).not.toHaveBeenCalled();
});

it("returns transient script text without publishing a shared record", async () => {
  const f = fixture("generateVoiceScript");
  expect((await f.call()).body).toEqual({
    voice_script_key: "gen_quiet", text: "Gather your thoughts.", already_existed: false, transient: true,
  });
  f.content.mockResolvedValue([{ ...item, voice_script_key: "stored" }]);
  expect((await f.call()).body).toEqual({ voice_script_key: "stored", text: script.text, already_existed: true });
  expect(f.complete).toHaveBeenCalledTimes(1);
});

it("binds the ephemeral session to the authenticated owner and redacts provider errors", async () => {
  const f = fixture("guideVoiceSession");
  expect((await f.call()).body).toEqual({ user_id: owner, client_secret: { value: "ephemeral" }, session_id: "session" });
  f.fetch.mockRejectedValueOnce(new Error("private"));
  const failed = await f.call();
  expect(failed.status).toBe(502);
  expect(JSON.stringify(failed.body)).not.toContain("private");
});
