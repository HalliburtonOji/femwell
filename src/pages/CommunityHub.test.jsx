import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { confirmAdult } from "@/components/safety/ageAssurance";
import { answeredQotd, markReported } from "@/components/community/communityAnon";
import { qotdForDay } from "@/components/community/communityConfig";
import { clubReached, SEED_PICK } from "@/components/community/bookClubConfig";
import CommunityHub from "./CommunityHub";

const api = vi.hoisted(() => ({
  id: "first", me: vi.fn(), filter: vi.fn(), invoke: vi.fn(),
}));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.me },
    functions: { invoke: api.invoke },
    entities: new Proxy({}, { get: (_, name) => ({ filter: (...args) => api.filter(name, ...args) }) }),
  },
}));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: api.id } }) }));
vi.mock("@/components/community/communityAnon", async original => ({
  ...await original(), communityHash: async id => "hash-" + id,
}));
vi.mock("./Community", () => ({
  CommunityInner: ({ ownerId, initialView, onEmbeddedClose }) => (
    <button onClick={onEmbeddedClose}>Return from {ownerId} {initialView}</button>
  ),
}));
vi.mock("@/components/journal/echo/EchoWall", () => ({
  default: ({ blockedAuthors, onShare }) => <button onClick={onShare}>Echo with {blockedAuthors.size} blocked</button>,
}));
vi.mock("@/components/hub/Centerpieces", () => ({ CommunityEmbraceRing: () => null }));
vi.mock("@/components/brand/flora", async original => ({
  ...await original(), VineMotifV2: () => null, FlowerGlyph: () => null, CardFrame: () => null,
}));

const prompt = qotdForDay();
const post = { id: "p", author_hash: "member", hidden: false, body: "A public post", room: "lounge" };
const pref = id => ({ id: "p-" + id, user_id: id, blocked_hashes: ["blocked"] });
const button = name => screen.getByRole("button", { name });
const open = (path = "/CommunityHub") => <MemoryRouter initialEntries={[path]}><CommunityHub /></MemoryRouter>;
const ready = async () => screen.findByRole("button", { name: /Answer today/ }, { timeout: 5000 });
const answer = async text => {
  fireEvent.click(await ready());
  const input = await screen.findByRole("textbox", { name: "Your answer" });
  fireEvent.change(input, { target: { value: text } });
  fireEvent.click(button("Share, then see the room"));
  return input;
};

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  api.id = "first";
  window.scrollTo = vi.fn();
  api.me.mockImplementation(async () => ({ id: api.id }));
  api.filter.mockImplementation(async (name, query) => name === "ConnectionPref" ? [pref(query.user_id)] : []);
});

it("holds the entire hub and all deep links behind age and validated preferences", async () => {
  api.filter.mockRejectedValueOnce(new Error("Offline"));
  render(open("/CommunityHub?surface=qotd"));
  expect(screen.getByRole("dialog", { name: /Adults only/ })).toBeVisible();
  expect(api.filter).not.toHaveBeenCalled();
  fireEvent.click(button(/18 or over/));
  expect(await screen.findByRole("alert")).toHaveTextContent("Community settings");
  expect(api.filter.mock.calls.map(([name]) => name)).toEqual(["ConnectionPref"]);
  fireEvent.click(button("Try again"));
  expect(await screen.findByRole("textbox", { name: "Your answer" })).toBeVisible();
  expect(api.filter.mock.calls.some(([name]) => name === "QotdResponse")).toBe(false);
});

it("filters private scopes, hidden, muted, blocked, reported and expired content before previews", async () => {
  confirmAdult(api.id);
  localStorage.setItem("fw_cm_hidden_authors", JSON.stringify(["hidden"]));
  localStorage.setItem("fw_cm_muted_words", JSON.stringify(["mute-me"]));
  markReported("reported", "first", "post");
  const rows = [
    post,
    { ...post, id: "blocked", author_hash: "blocked", body: "Blocked post" },
    { ...post, id: "hidden", author_hash: "hidden", body: "Hidden post" },
    { ...post, id: "reported", body: "Reported post" },
    { ...post, id: "club", club: "private", body: "Club post" },
    { ...post, id: "circle", circle: "private", body: "Circle post" },
    { ...post, id: "muted", body: "MUTE-ME" },
    { ...post, id: "held", status: "held", body: "Held post" },
    { ...post, id: "private", visibility: "private", body: "Private post" },
    { ...post, id: "expired", expires_at: "2001-01-01", body: "Old post" },
  ];
  api.filter.mockImplementation(async (name, query) =>
    name === "CommunityPost" ? rows : name === "ConnectionPref" ? [pref(query.user_id)] : []);
  render(open());
  expect(await screen.findByText(post.body)).toBeVisible();
  for (const hidden of rows.slice(1)) expect(screen.queryByText(hidden.body)).toBeNull();
  expect(api.filter).toHaveBeenCalledWith("CommunityPost", { hidden: false, room: { $in:
    ["lounge", "love", "money", "style", "lighter", "health"] } }, "-created_date", 200);
  expect(api.filter.mock.calls.some(([name]) => name === "QotdResponse")).toBe(false);
});

it("retains a rejected answer and requires a matching readback before opening the room", async () => {
  confirmAdult(api.id);
  const body = "The first light";
  const reply = { author_hash: "hash-first", id: "answer", body, hidden: false, prompt_day: prompt.day, prompt_key: prompt.key };
  api.invoke.mockResolvedValue({ data: { ok: true, response: { id: "answer" } } });
  let saved = false;
  api.filter.mockImplementation(async (name, query) => {
    if (name === "ConnectionPref") return [pref(query.user_id)];
    if (name !== "QotdResponse") return [];
    if (query.author_hash) return saved ? [reply] : [];
    return [reply, { ...reply, id: "hidden", author_hash: "blocked", body: "Hidden reply" }];
  });
  render(open());
  const draft = await answer(body);
  expect(await screen.findByRole("alert")).toHaveTextContent("Your words are still here");
  expect(draft).toHaveValue(body);
  expect(answeredQotd(prompt.day, "first")).toBe(false);
  saved = true;
  fireEvent.click(button("Share, then see the room"));
  const dialog = screen.getByRole("dialog", { name: "question of the day" });
  await waitFor(() => expect(draft).not.toBeInTheDocument());
  expect(await within(dialog).findByText(body)).toBeVisible();
  expect(screen.queryByText("Hidden reply")).toBeNull();
  expect(answeredQotd(prompt.day, "first")).toBe(true);
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(button(/Answer today/)).toHaveFocus());
});

it("drops the previous owner’s composer and restores only verified blocked authors for Echo", async () => {
  confirmAdult(api.id);
  const view = render(open());
  fireEvent.click(await ready());
  fireEvent.change(screen.getByLabelText("Your answer"), { target: { value: "Private draft" } });
  api.id = "second";
  confirmAdult(api.id);
  view.rerender(open());
  expect(screen.queryByDisplayValue("Private draft")).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "Open Echo Wall" }));
  expect(await screen.findByRole("button", { name: "Echo with 1 blocked" })).toBeVisible();
  expect(api.filter).toHaveBeenCalledWith("ConnectionPref", { user_id: "second" }, "-created_date", 1);
});

it("withdraws an old feed when ownership changes during the read", async () => {
  confirmAdult(api.id);
  let resolve;
  api.filter.mockImplementation(async (name, query) => {
    if (name === "CommunityPost") return new Promise(done => { resolve = done; });
    return name === "ConnectionPref" ? [pref(query.user_id)] : [];
  });
  render(open());
  await waitFor(() => expect(resolve).toBeTypeOf("function"));
  api.id = "another";
  await act(async () => { resolve([post]); });
  expect(await screen.findByRole("alert")).toHaveTextContent("Community settings");
  expect(screen.queryByText(post.body)).toBeNull();
});

it("keeps checkpoint progress private and ignores an older device-wide marker", async () => {
  confirmAdult(api.id);
  localStorage.setItem("fw_club_" + SEED_PICK.pick_key, "3");
  const view = render(open());
  fireEvent.click(await screen.findByRole("button", { name: /Start — mark/ }));
  await waitFor(() => expect(clubReached(SEED_PICK.pick_key, "first")).toBe(0));
  api.id = "second";
  confirmAdult(api.id);
  view.rerender(open());
  expect(await screen.findByRole("button", { name: /Start — mark/ })).toBeVisible();
  expect(clubReached(SEED_PICK.pick_key, "second")).toBe(-1);
});

it("advances through non-contiguous checkpoint indices in reading order", async () => {
  confirmAdult(api.id);
  const pick = { pick_key: "sparse", title: "Sparse checkpoints" };
  api.filter.mockImplementation(async (name, query) => {
    if (name === "ConnectionPref") return [pref(query.user_id)];
    if (name === "BookClubPick") return [pick];
    if (name === "ClubCheckpoint") return [
      { pick_key: pick.pick_key, index: 4, label: "Opening" },
      { pick_key: pick.pick_key, index: 9, label: "Closing" },
    ];
    return [];
  });
  render(open());
  fireEvent.click(await screen.findByRole("button", { name: /mark “Opening/ }));
  expect(await screen.findByText("Checkpoint 1 of 2")).toBeVisible();
  fireEvent.click(button(/Reached “Closing/));
  expect(await screen.findByText("You've reached the end")).toBeVisible();
  expect(clubReached(pick.pick_key, api.id)).toBe(9);
});
