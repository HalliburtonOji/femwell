import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Community from "./Community";
import { answeredQotd, markQotd } from "@/components/community/communityAnon";

const api = vi.hoisted(() => ({
  me: vi.fn(), posts: vi.fn(), preferences: vi.fn(), other: vi.fn(), invoke: vi.fn(),
}));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: "owner" } }) }));
vi.mock("@/components/community/communityAnon", async original => ({
  ...await original(),
  communityHash: async userId => "fixture-" + userId,
}));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.me },
    functions: { invoke: api.invoke },
    entities: new Proxy({}, { get: (_, key) => ({
      filter: key === "CommunityPost" ? api.posts : key === "ConnectionPref" ? api.preferences : api.other,
    }) }),
  },
}));
vi.mock("@/components/growth/GrowthLive", () => ({ ResonanceLive: () => null }));

beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  api.me.mockResolvedValue({ id: "owner" });
  api.preferences.mockResolvedValue([{ id: "prefs", user_id: "owner", blocked_hashes: ["blocked"] }]);
  api.other.mockResolvedValue([]);
  api.posts.mockResolvedValue([]);
  api.invoke.mockResolvedValue({ data: {} });
  window.history.replaceState({}, "", "/Community");
});

it("does not share the daily answer marker across accounts", () => {
  markQotd("today", "owner");
  expect(answeredQotd("today", "owner")).toBe(true);
  expect(answeredQotd("today", "another")).toBe(false);
});

it("holds the entire peer surface until an explicit confirmation and successful block-list read", async () => {
  api.preferences.mockRejectedValueOnce(new Error("Offline"));
  render(<MemoryRouter initialEntries={["/Community"]}><Community /></MemoryRouter>);
  const gate = screen.getByRole("dialog", { name: /Adults only/ });
  expect(gate).toBeVisible();
  expect(api.posts).not.toHaveBeenCalled();
  expect(api.preferences).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /18 or over/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("settings couldn’t load");
  expect(api.posts).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("button", { name: "Answer today" }, { timeout: 5000 })).toBeVisible();
  expect(api.posts).toHaveBeenCalledTimes(1);
});

it("excludes private scopes, blocked authors and hidden posts from open rooms", async () => {
  const post = { author_hash: "member", room: "lounge", hidden: false, created_date: new Date().toISOString() };
  api.posts.mockResolvedValue([
    { ...post, id: "visible", body: "Public line" },
    { ...post, id: "blocked", author_hash: "blocked", body: "Blocked line" },
    { ...post, id: "hidden", hidden: true, body: "Hidden line" },
    { ...post, id: "private", club: "club", body: "Private line" },
  ]);
  render(<MemoryRouter initialEntries={["/Community?room=lounge"]}><Community /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /18 or over/ }));
  expect(await screen.findByText("Public line", {}, { timeout: 5000 })).toBeVisible();
  expect(screen.queryByText(/Blocked line|Hidden line|Private line/)).toBeNull();
  await waitFor(() => expect(api.preferences).toHaveBeenCalledTimes(1));
});

it("retains the answer after rejection and only opens the room after confirmation", async () => {
  render(<MemoryRouter initialEntries={["/Community"]}><Community /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /18 or over/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Answer today" }, { timeout: 5000 }));
  const draft = screen.getByRole("textbox", { name: "Your answer" });
  fireEvent.change(draft, { target: { value: "A neighbour’s kindness" } });
  api.invoke.mockResolvedValueOnce({ data: { ok: false } });
  const share = screen.getByRole("button", { name: "Share, then see the room" });
  fireEvent.click(share);
  expect(await screen.findByRole("alert")).toHaveTextContent("Your words are still here");
  expect(draft).toHaveValue("A neighbour’s kindness");
  api.invoke.mockResolvedValueOnce({ data: { ok: true, response: { id: "answer" } } });
  fireEvent.click(share);
  expect(await screen.findByText(/You answered/)).toBeVisible();
  expect(screen.queryByRole("textbox", { name: "Your answer" })).toBeNull();
});
