import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import JessVoiceMode from "./JessVoiceMode";
import JessVoiceLogger from "./JessVoiceLogger";

const api = vi.hoisted(() => ({
  me: vi.fn(), profile: vi.fn(), create: vi.fn(), get: vi.fn(), add: vi.fn(),
  save: vi.fn(), read: vi.fn(), log: vi.fn(), logged: vi.fn(), update: vi.fn(),
}));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.me },
    agents: { createConversation: api.create, getConversation: api.get, addMessage: api.add },
    entities: {
      UserProfile: { filter: api.profile }, JessConversation: { create: api.save, filter: api.read },
      HydrationLog: { create: api.log, filter: api.logged },
      DailyCheckins: { create: api.log, filter: api.logged, update: api.update },
    },
  },
}));

const user = { id: "owner" };
const profile = { id: "profile", user_id: user.id, consent_ai_processing: true, jess_privacy: { reference_past: false } };
const button = name => screen.getByRole("button", { name });
const tap = name => fireEvent.click(button(name));
const type = text => fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
const mode = (props = {}) => <JessVoiceMode open user={user} onClose={vi.fn()} {...props} />;
let rec;
const synth = { speak: vi.fn(), cancel: vi.fn(), getVoices: () => [] };
class Recognition {
  constructor() { rec = this; }
  start = vi.fn(() => this.onstart());
  abort = vi.fn();
}

beforeEach(() => {
  vi.resetAllMocks();
  rec = null;
  vi.stubGlobal("SpeechRecognition", Recognition);
  vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(text) { this.text = text; } });
  vi.stubGlobal("speechSynthesis", synth);
  api.me.mockResolvedValue(user);
  api.profile.mockResolvedValue([profile]);
  api.create.mockResolvedValue({ id: "thread" });
  api.get.mockResolvedValue({ id: "thread", messages: [{ role: "assistant", content: '{"message":"I hear you.","actions":[]}' }] });
  api.add.mockResolvedValue({ id: "message" });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("requires an explicit microphone tap, reviews a transcript and never restarts on silence", async () => {
  render(mode());
  expect(rec).toBeNull();
  tap("Start listening");
  await screen.findByRole("button", { name: "Stop listening" });
  act(() => {
    rec.onresult({ results: [[{ transcript: "A private" }]] });
    rec.onresult({ results: [[{ transcript: "A private line" }]] });
    rec.onend();
  });
  expect(screen.getByRole("textbox")).toHaveValue("A private line");
  expect(rec.start).toHaveBeenCalledOnce();
  expect(api.create).not.toHaveBeenCalled();
  expect(api.save).not.toHaveBeenCalled();
  expect(synth.speak).not.toHaveBeenCalled();
});

it("keeps typed text after permission denial and ignores late events after dismissal", async () => {
  const view = render(mode());
  type("Keep this");
  tap("Start listening");
  await screen.findByRole("button", { name: "Stop listening" });
  act(() => rec.onerror({ error: "not-allowed" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Microphone access is blocked");
  expect(screen.getByRole("textbox")).toHaveValue("Keep this");
  tap("Start listening");
  await screen.findByRole("button", { name: "Stop listening" });
  const late = rec.onresult;
  view.rerender(mode({ open: false }));
  expect(rec.abort).toHaveBeenCalledOnce();
  act(() => late({ results: [[{ transcript: "Late result" }]] }));
  view.rerender(mode());
  expect(screen.getByRole("textbox")).toHaveValue("");
  expect(api.create).not.toHaveBeenCalled();
});

it("does not send a message after consent or privacy changes while the agent is opening", async () => {
  api.profile.mockResolvedValueOnce([profile]).mockResolvedValueOnce([{ ...profile, consent_ai_processing: false }]);
  render(mode());
  type("Something personal");
  tap("Send to Jess");
  expect(await screen.findByRole("alert")).toHaveTextContent("AI insights");
  expect(api.add).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox")).toHaveValue("Something personal");
  api.profile.mockResolvedValueOnce([profile]).mockResolvedValueOnce([{ ...profile, jess_privacy: { reference_past: true } }]);
  tap("Send to Jess");
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(2));
  expect(await screen.findByRole("alert")).toHaveTextContent("AI insights");
  expect(api.add).not.toHaveBeenCalled();
});

it("does not send when AI permission is missing or react to a stale caller", async () => {
  api.profile.mockResolvedValue([{ ...profile, consent_ai_processing: undefined }]);
  render(mode());
  type("A draft");
  tap("Send to Jess");
  await screen.findByRole("alert");
  expect(api.create).not.toHaveBeenCalled();
  api.me.mockResolvedValue({ id: "different" });
  tap("Start listening");
  await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
  expect(rec).toBeNull();
  expect(api.me).toHaveBeenCalledWith({ fresh: true });
});

it("does not transfer a pending agent message after a settings event", async () => {
  let release;
  api.create.mockReturnValue(new Promise(resolve => { release = resolve; }));
  render(mode());
  type("Keep this private");
  tap("Send to Jess");
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  act(() => window.dispatchEvent(new CustomEvent("jess-memory-change", { detail: { owner: user.id } })));
  await act(async () => release({ id: "thread" }));
  expect(api.get).not.toHaveBeenCalled();
  expect(api.add).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox")).toHaveValue("Keep this private");
});

it("separates speaking and saving, avoids memory transfer and checks a lost receipt without creating twice", async () => {
  vi.useFakeTimers();
  render(mode());
  type("My first message");
  tap("Send to Jess");
  await act(async () => vi.advanceTimersByTimeAsync(2100));
  expect(screen.getByText("I hear you.")).toBeVisible();
  expect(synth.speak).not.toHaveBeenCalled();
  expect(api.save).not.toHaveBeenCalled();
  tap("Read aloud");
  await act(async () => vi.advanceTimersByTimeAsync(0));
  expect(synth.speak).toHaveBeenCalledOnce();
  tap("Stop playback");
  expect(synth.cancel).toHaveBeenCalledOnce();
  type("A second thought");
  tap("Send to Jess");
  await act(async () => vi.advanceTimersByTimeAsync(2100));
  expect(api.add.mock.calls[1][1].content).not.toContain("My first message");
  api.save.mockResolvedValue({ id: "record" });
  api.read.mockResolvedValueOnce([]).mockImplementation(async () => [{ id: "record", ...api.save.mock.calls[0][0] }]);
  tap("Save conversation");
  await act(async () => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByRole("alert")).toHaveTextContent("couldn’t confirm");
  tap("Check save");
  await act(async () => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByText(/Voice session saved/)).toBeVisible();
  expect(api.save).toHaveBeenCalledOnce();
  expect(api.save.mock.calls[0][0]).toMatchObject({ user_id: user.id, message_count: 4, conversation_type: "voice_session" });
});

it("keeps generated health actions out of voice chat and clears private turns on account change", async () => {
  vi.useFakeTimers();
  api.get.mockResolvedValue({ id: "thread", messages: [{ role: "assistant", content: '{"message":"Saved it","actions":[{"type":"LOG_HYDRATION"}]}' }] });
  const view = render(mode());
  type("I drank water");
  tap("Send to Jess");
  await act(async () => vi.advanceTimersByTimeAsync(2100));
  expect(screen.getByText(/relevant tracker/)).toBeVisible();
  expect(api.log).not.toHaveBeenCalled();
  view.rerender(mode({ user: { id: "another" } }));
  expect(screen.queryByText("I drank water")).toBeNull();
});

it("only saves a reviewed legacy logger item with owned readback", async () => {
  vi.useFakeTimers();
  api.get.mockResolvedValue({ id: "thread", messages: [{ role: "assistant",
    content: '{"items":[{"type":"water","confidence":0.9,"data":{"amount_ml":250}},{"type":"water","confidence":0.3,"data":{"amount_ml":100}}]}' }] });
  api.log.mockResolvedValue({ id: "water" });
  api.logged.mockImplementation(async () => [{ id: "water", ...api.log.mock.calls[0][0] }]);
  render(<JessVoiceLogger open user={user} onClose={vi.fn()} />);
  type("I drank 250 ml");
  tap("Review with Jess");
  await act(async () => vi.advanceTimersByTimeAsync(2100));
  expect(screen.getByText("Water · 250 ml")).toBeVisible();
  expect(api.log).not.toHaveBeenCalled();
  tap("Save entry");
  await act(async () => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByText("Saved")).toBeVisible();
  expect(api.log).toHaveBeenCalledOnce();
  expect(api.log.mock.calls[0][0]).toMatchObject({ user_id: "owner", source: "manual", amount_ml: 250 });
});
