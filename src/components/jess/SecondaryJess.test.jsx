import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import JessNudge from "./JessNudge";
import JessPatientSummary from "./JessPatientSummary";
import JessWeeklySummary from "./JessWeeklySummary";
import JessDailyOpener from "./JessDailyOpener";
import JessPatternNudge from "./JessPatternNudge";
import JessPhasePrep from "./JessPhasePrep";
import AssistantOrb from "@/components/assistant/AssistantOrb";
import JessAstraBanner from "@/components/horoscope/JessAstraBanner";
import UnpackWithJess from "@/components/journal/UnpackWithJess";

const api = vi.hoisted(() => ({
  owner: "first", auth: vi.fn(), profile: vi.fn(), journal: vi.fn(), daily: vi.fn(), send: vi.fn(), invoke: vi.fn(),
}));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: api.owner } }) }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.auth },
    entities: {
      UserProfile: { filter: api.profile },
      JournalEntries: { filter: api.journal },
      DailyCheckins: { filter: api.daily },
    },
    functions: { invoke: api.invoke },
  },
}));
vi.mock("@/services/jessAgentService", async original => ({ ...await original(), callJessAgent: api.send }));

const entry = { id: "entry", user_id: "first", text: "A private journal line" };
const profile = { id: "profile", user_id: "first", consent_ai_processing: true,
  jess_privacy: { read_journal: true, reference_past: true } };
const button = name => screen.getByRole("button", { name });
const unpack = () => <UnpackWithJess entry={entry} />;
const handoff = { from: "jess", ts: Date.now(), ownerId: "first", recentTopics: ["A private topic"] };
const seed = value => sessionStorage.setItem("jess_astra_handoff", JSON.stringify(value));

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({ idx: 2 }, "", "/Lifestyle?section=sky&from=jess");
  api.owner = "first";
  api.auth.mockImplementation(async () => ({ id: api.owner }));
  api.profile.mockImplementation(async () => [{ ...profile, user_id: api.owner }]);
  api.journal.mockResolvedValue([entry]);
  api.daily.mockResolvedValue([]);
  api.send.mockResolvedValue({ text: "What felt important to you?" });
});
afterEach(() => window.history.replaceState(null, "", "/"));

it("opens the journal panel locally and sends the verified entry only after an explicit tap", async () => {
  render(unpack());
  expect(screen.getByText(/conversation may be saved/)).toBeVisible();
  expect(api.send).not.toHaveBeenCalled();
  expect(api.journal).not.toHaveBeenCalled();
  fireEvent.click(button("Send this entry to Jess"));
  expect(await screen.findByText("What felt important to you?")).toBeVisible();
  expect(api.send).toHaveBeenCalledWith(expect.objectContaining({
    user: expect.stringContaining(entry.text), guard: expect.any(Function),
  }));
  expect(api.journal).toHaveBeenCalledWith({ user_id: "first", id: "entry" }, "-created_date", 2);
});

it.each([
  { consent_ai_processing: false },
  { jess_privacy: { read_journal: false } },
  { user_id: "second" },
])("does not share an entry without verified AI and journal permissions", async overrides => {
  api.profile.mockResolvedValue([{ ...profile, ...overrides }]);
  render(unpack());
  fireEvent.click(button("Send this entry to Jess"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(api.journal).not.toHaveBeenCalled();
  expect(api.send).not.toHaveBeenCalled();
});

it("refuses a changed journal entry before invoking Jess", async () => {
  api.journal.mockResolvedValue([{ ...entry, text: "Edited" }]);
  render(unpack());
  fireEvent.click(button("Send this entry to Jess"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(api.send).not.toHaveBeenCalled();
});

it("retains the private follow-up draft if the service cannot confirm the reply", async () => {
  render(unpack());
  fireEvent.click(button("Send this entry to Jess"));
  const draft = await screen.findByRole("textbox");
  fireEvent.change(draft, { target: { value: "I want to keep this" } });
  api.send.mockResolvedValueOnce({ error: "unavailable", text: "" });
  fireEvent.click(button("Send to Jess"));
  await screen.findByRole("alert");
  expect(draft).toHaveValue("I want to keep this");
  expect(localStorage.length).toBe(0);
});

it("drops an unfinished turn and its guard when the owner changes", async () => {
  let finish;
  api.send.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const view = render(unpack());
  fireEvent.click(button("Send this entry to Jess"));
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  api.owner = "second";
  view.rerender(unpack());
  await expect(api.send.mock.calls[0][0].guard()).rejects.toThrow();
  await act(async () => finish({ text: "Late answer" }));
  expect(screen.queryByText("Late answer")).toBeNull();
});

it("keeps ordinary cross-link dismissals separate on a shared device", () => {
  const page = () => <MemoryRouter><JessNudge id="one" line="A note" to="Journal?compose=1" /></MemoryRouter>;
  localStorage.setItem("fw_jessnudge_one", "1");
  const view = render(page());
  fireEvent.click(button("Not now"));
  expect(screen.queryByText("A note")).toBeNull();
  api.owner = "second";
  view.rerender(page());
  expect(screen.getByText("A note")).toBeVisible();
  expect(screen.getByRole("link")).toHaveAttribute("href", "/Journal?compose=1");
});

it("only shows a current owned handoff with a verified account and removes that record on dismissal", async () => {
  seed(handoff);
  render(<JessAstraBanner />);
  expect(await screen.findByText("A private topic")).toBeVisible();
  fireEvent.click(button("Dismiss banner"));
  expect(sessionStorage.getItem("jess_astra_handoff")).toBeNull();
  expect(window.location.search).toBe("?section=sky");
  expect(window.history.state.idx).toBe(2);
});

it.each([{ ownerId: undefined }, { ownerId: "second" }, { ts: undefined },
  { ts: Date.now() - 7200000 }, { ts: Date.now() + 60000 }])("ignores unowned, foreign and invalid handoffs", overrides => {
  seed({ ...handoff, ...overrides });
  render(<JessAstraBanner />);
  expect(screen.queryByText("A private topic")).toBeNull();
  expect(api.profile).not.toHaveBeenCalled();
  expect(sessionStorage.getItem("jess_astra_handoff")).not.toBeNull();
});

it("hides topics on an opt-out and clears them immediately after a privacy change", async () => {
  seed(handoff);
  render(<JessAstraBanner />);
  expect(await screen.findByText("A private topic")).toBeVisible();
  api.profile.mockResolvedValue([{ ...profile, jess_privacy: { reference_past: false } }]);
  await act(async () => window.dispatchEvent(new CustomEvent("jess-memory-change", { detail: { owner: "first" } })));
  expect(screen.queryByText("A private topic")).toBeNull();
});

it("does not create agent turns on mount or open an automatic suggestion", async () => {
  localStorage.setItem("jess_weekly_force", "true");
  const user = { id: "first" };
  render(<>
    <AssistantOrb currentPageName="Today" />
    <JessDailyOpener user={user} />
    <JessPhasePrep user={user} />
    <JessPatternNudge user={user} />
    <JessWeeklySummary user={user} />
    <JessPatientSummary user={user} symptoms={[]} checkins={[{ ...entry, date: new Date().toISOString() }]} />
  </>);
  expect(await screen.findByRole("button", { name: "Generate summary" })).toBeVisible();
  expect(screen.getByRole("button", { name: /Ask Jess for a weekly summary/ })).toBeVisible();
  expect(api.send).not.toHaveBeenCalled();
  expect(api.invoke).not.toHaveBeenCalled();
  fireEvent.click(button("Generate summary"));
  expect(await screen.findByText("What felt important to you?")).toBeVisible();
  expect(api.send).toHaveBeenCalledTimes(1);
});
