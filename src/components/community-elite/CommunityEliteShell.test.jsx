import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { confirmAdult } from "@/components/safety/ageAssurance";
import { answeredQotd } from "@/components/community/communityAnon";
import { qotdForDay } from "@/components/community/communityConfig";
import CommunityEliteShell from "./CommunityEliteShell";

const api = vi.hoisted(() => ({
  owner: "first", me: vi.fn(), profiles: vi.fn(), posts: vi.fn(),
  preferences: vi.fn(), update: vi.fn(), create: vi.fn(), answers: vi.fn(), invoke: vi.fn(),
}));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: api.owner } }) }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.me },
    entities: {
      UserProfile: { filter: api.profiles },
      CommunityPost: { filter: api.posts },
      ConnectionPref: { filter: api.preferences, update: api.update, create: api.create },
      QotdResponse: { filter: api.answers },
    },
    functions: { invoke: api.invoke },
  },
}));
vi.mock("@/components/community/communityAnon", async original => ({
  ...await original(), communityHash: async id => "hash-" + id,
}));
vi.mock("@/pages/Community", () => ({
  CommunityInner: ({ ownerId, embedded, initialView, onEmbeddedClose, onSafetyRefresh }) => (
    <>
      <button onClick={onEmbeddedClose}>{ownerId} {initialView} {embedded ? "embedded" : "full"}</button>
      <button onClick={onSafetyRefresh}>Change blocks</button>
    </>
  ),
  CrisisSheet: ({ onClose }) => <button onClick={onClose}>Support resources</button>,
}));
vi.mock("@/components/journal/echo/EchoWall", () => ({
  default: ({ user, blockedAuthors }) => <p>{user.id} ignored {[...blockedAuthors].join(",")}</p>,
}));
vi.mock("@/components/growth/GrowthLive", () => ({ ResonanceLive: () => null }));
vi.mock("@/components/brand/PageTop", () => ({ FwFloraHero: ({ title }) => <h1>{title}</h1> }));
vi.mock("@/components/brand/flora", async original => ({
  ...await original(), Bouquet: () => null, FlowerGlyph: () => null, CardCorner: () => null,
}));

const prompt = qotdForDay();
const prefs = { id: "prefs", user_id: "first", blocked_hashes: ["quiet"], mode: "open", reach: "season" };
const answer = { id: "answer", author_hash: "hash-first", prompt_day: prompt.day,
  prompt_key: prompt.key, hidden: false, body: "I had a little time to rest." };
const button = name => screen.getByRole("button", { name });
const click = name => fireEvent.click(button(name));
function Destination() {
  const location = useLocation();
  return <p>{location.pathname + location.search}</p>;
}
function page() {
  return <MemoryRouter initialEntries={["/Today", "/CommunityElite"]}>
    <Routes>
      <Route path="/CommunityElite" element={<CommunityEliteShell />} />
      <Route path="*" element={<Destination />} />
    </Routes>
  </MemoryRouter>;
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  window.scrollTo = vi.fn();
  api.owner = "first";
  api.me.mockImplementation(async () => ({ id: api.owner }));
  api.profiles.mockResolvedValue([]);
  api.posts.mockResolvedValue([{ id: "post", hidden: false, author_hash: "quiet", created_date: new Date().toISOString() }]);
  api.preferences.mockResolvedValue([prefs]);
  api.answers.mockResolvedValue([answer]);
  api.invoke.mockResolvedValue({ data: { ok: true, response: { id: answer.id } } });
});

it("waits for adult consent and verified preferences before reading anything from the room", async () => {
  api.preferences.mockResolvedValueOnce([{ ...prefs, user_id: "another" }]);
  render(page());
  expect(screen.getByRole("dialog", { name: /Adults only/ })).toBeVisible();
  expect(api.preferences).not.toHaveBeenCalled();
  expect(api.posts).not.toHaveBeenCalled();
  click(/18 or over/);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(api.posts).not.toHaveBeenCalled();
  click("Try again");
  await screen.findByRole("button", { name: "Answer the day" });
  expect(screen.getByText(/quiet here/)).toBeVisible();
  expect(screen.getAllByText(prompt.text).length).toBeGreaterThan(0);
  click(/Read the wall/);
  expect(screen.getByText("first ignored quiet")).toBeVisible();
});

it("rejects a foreign profile and retries without showing a fabricated empty room", async () => {
  confirmAdult("first");
  api.profiles.mockResolvedValueOnce([{ id: "profile", user_id: "second" }]);
  render(page());
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Answer the day" })).toBeNull();
  click("Try again");
  expect(await screen.findByRole("button", { name: "Answer the day" })).toBeVisible();
});

it("keeps the draft on a stale answer and verifies the exact readback before marking it shared", async () => {
  confirmAdult("first");
  api.answers.mockResolvedValueOnce([{ ...answer, body: "A different answer" }]);
  render(page());
  const opener = await screen.findByRole("button", { name: "Answer the day" });
  opener.focus();
  fireEvent.click(opener);
  const form = screen.getByRole("textbox", { name: "Your answer" });
  fireEvent.change(form, { target: { value: answer.body } });
  expect(api.invoke).not.toHaveBeenCalled();
  click("Add my answer");
  expect(await screen.findByRole("alert")).toHaveTextContent(/couldn’t confirm/);
  expect(form).toHaveValue(answer.body);
  expect(answeredQotd(prompt.day, "first")).toBe(false);
  click("Add my answer");
  expect(await screen.findByText("You’ve answered today.")).toBeVisible();
  expect(answeredQotd(prompt.day, "first")).toBe(true);
  expect(answeredQotd(prompt.day, "second")).toBe(false);
  expect(api.invoke).toHaveBeenCalledTimes(2);
  fireEvent.keyDown(document.activeElement, { key: "Escape" });
  await waitFor(() => expect(opener).toHaveFocus());
});

it("keeps the draft private on intercept and restores it from the support surface", async () => {
  confirmAdult("first");
  api.invoke.mockResolvedValue({ data: { intercept: true } });
  render(page());
  fireEvent.click(await screen.findByRole("button", { name: "Answer the day" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: answer.body } });
  click("Add my answer");
  fireEvent.click(await screen.findByRole("button", { name: "Support resources" }));
  expect(screen.getByRole("textbox")).toHaveValue(answer.body);
  expect(api.answers).not.toHaveBeenCalled();
  expect(answeredQotd(prompt.day, "first")).toBe(false);
});

it("holds connection settings until the verified readback confirms the change", async () => {
  confirmAdult("first");
  api.update.mockResolvedValue({ id: prefs.id });
  render(page());
  fireEvent.click(await screen.findByRole("button", { name: "Paused for now" }));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(button("Messages + letters")).toHaveAttribute("aria-pressed", "true");
  api.preferences.mockResolvedValueOnce([prefs]).mockResolvedValue([{ ...prefs, mode: "paused" }]);
  click("Paused for now");
  await waitFor(() => expect(button("Paused for now")).toHaveAttribute("aria-pressed", "true"));
  expect(api.update).toHaveBeenLastCalledWith(prefs.id, { mode: "paused", updated_at: expect.any(String) });
});

it("routes named rooms and the hub to their requested view and keeps private actions explicit", async () => {
  confirmAdult("first");
  render(page());
  await screen.findByRole("button", { name: "Answer the day" });
  click(/The Lounge/);
  click("first lounge embedded");
  click("All surfaces");
  const hub = screen.getByRole("dialog", { name: "Community menu" });
  fireEvent.click(within(hub).getByRole("button", { name: /The Library/ }));
  click("first library embedded");
  expect(api.invoke).not.toHaveBeenCalled();
  click(/Write a sealed letter/);
  expect(await screen.findByText("/SealedLetters?compose=1")).toBeVisible();
});

it("rechecks blocks after a room changes them and restores the original door", async () => {
  confirmAdult("first");
  render(page());
  const opener = await screen.findByRole("button", { name: /The Lounge/ });
  opener.focus();
  fireEvent.click(opener);
  click("Change blocks");
  api.preferences.mockResolvedValue([{ ...prefs, blocked_hashes: ["newly-blocked"] }]);
  click("first lounge embedded");
  const restored = await screen.findByRole("button", { name: /The Lounge/ });
  await waitFor(() => expect(restored).toHaveFocus());
  click(/Read the wall/);
  expect(screen.getByText("first ignored newly-blocked")).toBeVisible();
});

it("clears the draft and refuses a late answer after an account switch", async () => {
  confirmAdult("first");
  let finish;
  api.invoke.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const view = render(page());
  fireEvent.click(await screen.findByRole("button", { name: "Answer the day" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: answer.body } });
  click("Add my answer");
  await waitFor(() => expect(api.invoke).toHaveBeenCalled());
  api.owner = "second";
  api.preferences.mockResolvedValue([{ ...prefs, user_id: "second" }]);
  view.rerender(page());
  expect(screen.getByRole("dialog", { name: /Adults only/ })).toBeVisible();
  click(/18 or over/);
  await screen.findByRole("button", { name: "Answer the day" });
  await act(async () => finish({ data: { ok: true, response: { id: answer.id } } }));
  click("Answer the day");
  expect(screen.getByRole("textbox")).toHaveValue("");
  expect(answeredQotd(prompt.day, "first")).toBe(false);
  expect(answeredQotd(prompt.day, "second")).toBe(false);
});
