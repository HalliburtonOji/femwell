import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Community, { CommunityInner } from "./Community";
import { qotdForDay } from "@/components/community/communityConfig";
import { answeredQotd, markQotd, hasReported, markReported } from "@/components/community/communityAnon";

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

it.each([
  ["qotd", "Your answer"],
  ["echo", "Leave a line"],
])("keeps Today’s %s composer behind age and preference checks", async (view, label) => {
  api.preferences.mockRejectedValueOnce(new Error("offline"));
  render(<MemoryRouter initialEntries={[{ pathname: "/Community", search: "?view=" + view,
    state: { fromToday: true } }]}><Community /></MemoryRouter>);
  expect(screen.queryByLabelText(label)).toBeNull();
  expect(api.other).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /18 or over/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("settings couldn’t load");
  expect(api.other).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  const target = await screen.findByRole(view === "echo" ? "button" : "textbox", { name: label });
  expect(target).toBeVisible();
  expect(screen.getByRole("button", { name: "Back to Today" })).toBeVisible();
  if (view === "echo") {
    fireEvent.click(target);
    expect(await screen.findByRole("dialog", { name: "Share as an echo" })).toBeVisible();
  }
  expect(api.invoke).not.toHaveBeenCalled();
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
  api.invoke.mockImplementationOnce(async (_, payload) => {
    api.other.mockResolvedValueOnce([{ ...payload, id: "answer", hidden: false }]);
    return { data: { ok: true, response: { id: "answer" } } };
  });
  fireEvent.click(share);
  expect(await screen.findByText(/You answered/)).toBeVisible();
  expect(screen.queryByRole("textbox", { name: "Your answer" })).toBeNull();
});

it("keeps a post visible until its own report is confirmed, including retries", async () => {
  api.posts.mockResolvedValue([{
    id: "post", author_hash: "member", room: "lounge", hidden: false,
    created_date: new Date().toISOString(), body: "Public line",
  }]);
  const receipt = { ok: true, reported: true, confirmed: true, target_id: "post" };
  api.invoke.mockResolvedValueOnce({ data: { ...receipt, target_id: "other" } });
  render(<MemoryRouter initialEntries={["/Community?room=lounge"]}><Community /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /18 or over/ }));
  expect(await screen.findByText("Public line", {}, { timeout: 5000 })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  fireEvent.click(screen.getByRole("button", { name: "Report" }));
  const retry = await screen.findByRole("button", { name: "Retry report" });
  expect(hasReported("post", "owner", "post")).toBe(false);
  expect(screen.getByText("Public line")).toBeVisible();
  api.invoke.mockResolvedValueOnce({ data: receipt });
  fireEvent.click(retry);
  await waitFor(() => expect(screen.queryByText("Public line")).toBeNull());
  expect(hasReported("post", "owner", "post")).toBe(true);
  expect(screen.getByText(/Your report was received/)).toBeVisible();
  expect(api.invoke).toHaveBeenCalledTimes(2);
});

it("isolates confirmed markers by owner and target type and ignores legacy IDs", () => {
  localStorage.setItem("fw_comm_reported_v1", JSON.stringify(["original"]));
  expect(hasReported("original", "owner", "post")).toBe(false);
  markReported("same", "owner", "comment");
  expect(hasReported("same", "owner", "comment")).toBe(true);
  expect(hasReported("same", "owner", "post")).toBe(false);
  expect(hasReported("same", "another", "comment")).toBe(false);
  expect(hasReported("same", null, "comment")).toBe(false);
});

it("retains the parent post when its reported comment shares the same ID", async () => {
  api.posts.mockResolvedValue([{
    id: "same", author_hash: "member", room: "lounge", hidden: false,
    created_date: new Date().toISOString(), body: "Public line",
  }]);
  api.other.mockResolvedValue([{ id: "same", post_id: "same", author_hash: "another", body: "A reply" }]);
  render(<MemoryRouter initialEntries={["/Community?room=lounge"]}><Community /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /18 or over/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Replies" }, { timeout: 5000 }));
  fireEvent.click(await screen.findByRole("button", { name: "Report" }));
  const retry = await screen.findByRole("button", { name: "Retry report" });
  expect(screen.getByText("A reply")).toBeVisible();
  api.invoke.mockResolvedValueOnce({ data: { ok: true, reported: true, confirmed: true, target_id: "same" } });
  fireEvent.click(retry);
  await waitFor(() => expect(screen.queryByText("A reply")).toBeNull());
  expect(screen.getByText("Public line")).toBeVisible();
  expect(screen.getByRole("button", { name: "Hide replies" })).toBeVisible();
  expect(hasReported("same", "owner", "comment")).toBe(true);
  expect(hasReported("same", "owner", "post")).toBe(false);
});

it("keeps the daily answer visible despite a report on a post with the same ID", async () => {
  const { day } = qotdForDay();
  markQotd(day, "owner");
  markReported("same", "owner", "post");
  api.other.mockResolvedValue([{ id: "same", prompt_day: day, author_hash: "another", body: "Daily answer" }]);
  render(<MemoryRouter><CommunityInner initialView="qotd" ownerId="owner" /></MemoryRouter>);
  expect(await screen.findByText("Daily answer")).toBeVisible();
});
