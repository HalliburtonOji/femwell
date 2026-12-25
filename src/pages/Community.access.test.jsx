import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import Community, { CommunityInner } from "./Community";
import { qotdForDay } from "@/components/community/communityConfig";
import { readConnectionPrefs } from "@/components/community/communityRooms";
import { answeredQotd, markQotd, hasReported, markReported, reactedKinds } from "@/components/community/communityAnon";

const api = vi.hoisted(() => ({
  me: vi.fn(), posts: vi.fn(), preferences: vi.fn(), other: vi.fn(), invoke: vi.fn(), answers: vi.fn(),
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
      filter: key === "CommunityPost" ? api.posts : key === "ConnectionPref" ? api.preferences :
        key === "QotdResponse" ? api.answers : api.other,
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
  api.answers.mockResolvedValue([]);
  api.invoke.mockResolvedValue({ data: {} });
  window.history.replaceState({}, "", "/Community");
});

it("opens a direct Messages link only after consent and filters blocked members", async () => {
  api.invoke.mockResolvedValue({ data: { ok: true, conversations: [
    { id: "chat", status: "active", other_hash: "member", other_alias: "Quiet Fern" },
    { id: "hidden", status: "active", other_hash: "blocked", other_alias: "Hidden member" },
  ] } });
  render(<MemoryRouter initialEntries={["/Community?view=dm"]}><Community /></MemoryRouter>);
  const consent = await screen.findByRole("button", { name: /18 or over/ });
  expect(api.invoke).not.toHaveBeenCalled();
  fireEvent.click(consent);
  expect(await screen.findByRole("button", { name: /Quiet Fern/ })).toBeVisible();
  expect(screen.queryByText("Hidden member")).toBeNull();
  expect(api.invoke).toHaveBeenCalledWith("createCommunityPost", expect.objectContaining({
    action: "dm.conversations", user_id: "owner",
  }));
});

it("does not share the daily answer marker across accounts", () => {
  markQotd("today", "owner");
  expect(answeredQotd("today", "owner")).toBe(true);
  expect(answeredQotd("today", "another")).toBe(false);
});

it("accepts only a verified empty settings response and rejects flagged or invalid data", async () => {
  const valid = {id:"prefs",user_id:"owner",blocked_hashes:[]};
  for (const bad of [
    Object.assign([], {failed:true}), Object.assign([], {error:"offline"}),
    Object.assign([], {ok:false}), Object.assign([], {partial:true}),
    [{...valid,success:false}], [{...valid,blocked_hashes:[" "]}],
  ]) {
    api.preferences.mockResolvedValueOnce(bad);
    await expect(readConnectionPrefs("owner")).rejects.toThrow("Preferences unavailable");
  }
  api.preferences.mockResolvedValue([]);
  await expect(readConnectionPrefs("owner")).resolves.toBeNull();
  api.me.mockResolvedValueOnce({id:"owner"}).mockResolvedValueOnce({id:"other"});
  await expect(readConnectionPrefs("owner")).rejects.toThrow("Account changed");
});

it.each(["feed","answers"])("withdraws the %s after an account change during a read", async surface => {
  const row = { id:"public", hidden:false, author_hash:"member", body:"Old account line",
    room:"lounge", prompt_day:qotdForDay().day };
  let finish;
  if (surface === "answers") markQotd(row.prompt_day, "owner");
  const read = surface === "feed" ? api.posts : api.answers;
  read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<MemoryRouter><CommunityInner ownerId="owner" initialView={surface === "feed" ? "lounge" : "qotd"} /></MemoryRouter>);
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  api.me.mockResolvedValue({ id:"different" });
  await act(async () => { finish([row]); });
  expect(await screen.findByRole("alert")).toHaveTextContent("settings couldn’t load");
  expect(screen.queryByText(row.body)).toBeNull();
});

it("shows only public, current-day answers by visible authors", async () => {
  const row = { id:"public", hidden:false, author_hash:"member", body:"A public answer", prompt_day:qotdForDay().day };
  markQotd(row.prompt_day,"owner");
  localStorage.setItem("fw_cm_hidden_authors",JSON.stringify(["hidden"]));
  localStorage.setItem("fw_cm_muted_words",JSON.stringify(["muted"]));
  const extras = [
    { author_hash:"blocked" }, { author_hash:"hidden" }, { author_hash:null }, { hidden:true },
    { status:"held" }, { club:"private" }, { visibility:"private" }, { prompt_day:"old" },
    { expires_at:"2001-01-01" }, { body:"MUTED line" },
  ].map((change,i) => ({ ...row, id:String(i), body:"Other answer " + i, ...change }));
  api.answers.mockResolvedValue([row,...extras]);
  render(<MemoryRouter><CommunityInner ownerId="owner" initialView="qotd" /></MemoryRouter>);
  expect(await screen.findByText(row.body)).toBeVisible();
  for (const other of extras) expect(screen.queryByText(other.body)).toBeNull();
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

it("mounts a bounded batch, keeps exact drafts and focuses the first newly shown post", async () => {
  const rows = Array.from({ length: 25 }, (_, index) => ({
    id: "entry-" + index, body: "Room line " + index, hidden: false, room: "lounge", author_hash: "reader",
  }));
  api.posts.mockResolvedValue([...rows, { ...rows[0], id:"private", body:"Private line", author_hash:"blocked" }]);
  render(<MemoryRouter initialEntries={["/Community?room=lounge"]}><Community /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /18 or over/ }));
  const showMore = await screen.findByRole("button", { name: "Show more posts (13 left)" }, { timeout: 5000 });
  expect(screen.getAllByRole("button", { name:"Replies" })).toHaveLength(12);
  expect(screen.queryByText("Room line 12")).toBeNull();
  fireEvent.click(screen.getAllByRole("button", { name:"Replies" })[0]);
  const first = await screen.findByRole("textbox", { name:"Your reply" });
  fireEvent.change(first,{target:{value:"First draft"}});
  fireEvent.click(showMore);
  expect(document.activeElement).toHaveTextContent("Room line 12");
  expect(screen.queryByText("Room line 24")).toBeNull();
  fireEvent.click(screen.getAllByRole("button", { name:"Replies" })[11]);
  const second = screen.getAllByRole("textbox", { name:"Your reply" })[1];
  fireEvent.change(second,{target:{value:"Another draft"}});
  fireEvent.click(screen.getByRole("button",{name:"Show more posts (1 left)"}));
  expect(document.activeElement).toHaveTextContent("Room line 24");
  expect(first).toHaveValue("First draft");
  expect(second).toHaveValue("Another draft");
  expect(screen.queryByText("Private line")).toBeNull();
  expect(screen.queryByRole("button",{name:/Show more posts/})).toBeNull();
  expect(api.posts).toHaveBeenCalledTimes(1);
});

it("checks my eight newest visible posts with one bounded reply query", async () => {
  const rows = Array.from({ length: 10 }, (_, index) => ({
    id: "entry-" + index, body: "My line " + index, hidden: false, room: "lounge", author_hash: "fixture-owner",
  }));
  api.posts.mockResolvedValue(rows);
  api.other.mockImplementation(async query => query?.post_id?.$in ? [
    { id:"blocked", post_id:"entry-0", hidden:false, author_hash:"blocked", body:"Private" },
    { id:"outside", post_id:"entry-9", hidden:false, author_hash:"another", body:"Outside" },
    { id:"visible", post_id:"entry-4", hidden:false, author_hash:"reader", body:"A reply" },
  ] : []);
  render(<MemoryRouter initialEntries={["/Community?room=lounge"]}><Community /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /18 or over/ }));
  expect(await screen.findByText("A reply came in on your line", {}, { timeout: 5000 })).toBeVisible();
  const reads = api.other.mock.calls.filter(([query]) => query?.post_id?.$in);
  expect(reads).toEqual([[{ post_id:{ $in:rows.slice(0,8).map(row=>row.id) },hidden:false }, "-created_date", 480]]);
});

it("opens a new room query on the same mounted Community and keeps the verified feed", async () => {
  const row = { id:"a", author_hash:"reader", hidden:false, room:"lounge", body:"Warm room" };
  api.posts.mockResolvedValue([row, { ...row, id:"b", room:"money", body:"Another room" }]);
  function Controls() {
    const navigate = useNavigate();
    return <><button onClick={() => navigate("/Community?room=lounge")}>Lounge link</button>
      <button onClick={() => navigate("/Community?room=money")}>Money link</button></>;
  }
  render(<MemoryRouter initialEntries={["/Community"]}><Controls /><Community /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: /18 or over/ }));
  await screen.findByRole("button",{name:"Answer today"},{timeout:5000});
  fireEvent.click(screen.getByRole("button",{name:"Lounge link"}));
  expect(await screen.findByText("Warm room")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Money link"}));
  expect(await screen.findByText("Another room")).toBeVisible();
  expect(screen.queryByText("Warm room")).toBeNull();
  expect(api.posts).toHaveBeenCalledTimes(1);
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
    api.answers.mockResolvedValueOnce([{ ...payload, id: "answer", hidden: false }]);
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
  api.answers.mockResolvedValue([{ id: "same", prompt_day: day, author_hash: "another", body: "Daily answer", hidden: false }]);
  render(<MemoryRouter><CommunityInner initialView="qotd" ownerId="owner" /></MemoryRouter>);
  expect(await screen.findByText("Daily answer")).toBeVisible();
});

const roomPost = { id: "post", author_hash: "member", room: "lounge", hidden: false, body: "A room post" };
async function openRoom() {
  api.posts.mockResolvedValue([{ ...roomPost, created_date: new Date().toISOString() }]);
  render(<MemoryRouter><CommunityInner ownerId="owner" initialView="lounge" /></MemoryRouter>);
  await screen.findByText(roomPost.body, {}, { timeout: 5000 });
}
const press = name => fireEvent.click(screen.getByRole("button", { name }));

it("checks messaging preferences and the exact recipient before confirming a chat request", async () => {
  api.posts.mockResolvedValue([{ ...roomPost, created_date: new Date().toISOString() }]);
  render(<MemoryRouter initialEntries={["/Community?room=lounge"]}><Community /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: /18 or over/ }));
  await screen.findByText(roomPost.body);
  press("More");
  press("Ask to chat privately");
  const context = screen.getByRole("textbox", { name: "Reason for asking, optional" });
  fireEvent.change(context, { target: { value: "A gentle hello" } });
  api.preferences.mockResolvedValueOnce([{ id: "prefs", user_id: "owner", mode: "letters" }]);
  press("Send request");
  expect(await screen.findByRole("alert")).toHaveTextContent("Messaging is off");
  expect(api.invoke).not.toHaveBeenCalled();
  const conversation = { id: "chat", other_hash: "member", status: "pending", is_initiator: true, i_am_recipient: false };
  api.invoke.mockResolvedValueOnce({ data: { ok: true, conversation: { ...conversation, other_hash: "another" } } });
  press("Send request");
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(context).toHaveValue("A gentle hello");
  api.invoke.mockResolvedValueOnce({ data: { ok: true, conversation } });
  press("Send request");
  expect(await screen.findByText("Request sent")).toBeVisible();
  expect(api.invoke).toHaveBeenLastCalledWith("createCommunityPost", expect.objectContaining({
    action: "dm.request", user_id: "owner", target_post_id: "post", context: "A gentle hello",
  }));
  press("Done");
  await waitFor(() => expect(screen.getByRole("button", { name: "More" })).toHaveFocus());
});

it("keeps the draft and reply target until the exact comment is confirmed", async () => {
  api.other.mockResolvedValue([{ id: "parent", post_id: "post", author_hash: "friend", hidden: false, body: "A reply" }]);
  await openRoom();
  press("Replies");
  fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
  const field = screen.getByRole("textbox", { name: "Your reply" });
  fireEvent.change(field, { target: { value: "My reply" } });
  const comment = { id: "new", post_id: "post", parent_id: "parent", by: "member", status: "visible", body: "My reply" };
  api.invoke.mockResolvedValueOnce({ data: { ok: true, comment: { ...comment, parent_id: "wrong" } } });
  fireEvent.click(screen.getAllByRole("button", { name: "Reply" }).at(-1));
  await screen.findByRole("alert");
  expect(field).toHaveValue("My reply");
  expect(api.invoke).toHaveBeenCalledOnce();
  api.invoke.mockResolvedValueOnce({ data: { ok: true, comment } });
  fireEvent.click(screen.getAllByRole("button", { name: "Reply" }).at(-1));
  expect(await screen.findByText("My reply")).toBeVisible();
  expect(field).toHaveValue("");
  expect(api.invoke).toHaveBeenLastCalledWith("screenContent", { kind: "comment", id: "new" });
});

it("confirms a saved reaction only after the matching read and keeps it account scoped", async () => {
  await openRoom();
  const saved = screen.getByRole("button", { name: "saved" });
  api.invoke.mockResolvedValue({ data: { ok: true } });
  fireEvent.click(saved);
  await screen.findByRole("alert");
  expect(saved).toHaveAttribute("aria-pressed", "false");
  api.other.mockResolvedValueOnce([{ id: "reaction", author_hash: "fixture-owner", target_type: "post", target_id: "post", kind: "saved" }]);
  fireEvent.click(saved);
  await waitFor(() => expect(saved).toHaveAttribute("aria-pressed", "true"));
  expect(reactedKinds("post", "owner").has("saved")).toBe(true);
  expect(reactedKinds("post", "other").has("saved")).toBe(false);
  expect(api.posts).toHaveBeenCalledOnce();
});

it("rejects a partial feed and retries without exposing hidden rows", async () => {
  api.posts.mockResolvedValueOnce(Object.assign([roomPost], { partial: true }));
  api.posts.mockResolvedValueOnce([roomPost, { ...roomPost, body: "Duplicate line" }]);
  render(<MemoryRouter><CommunityInner ownerId="owner" initialView="lounge" /></MemoryRouter>);
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(screen.queryByText(roomPost.body)).toBeNull();
  fireEvent.click(retry);
  expect(await screen.findByText(roomPost.body)).toBeVisible();
  expect(screen.queryByText("Duplicate line")).toBeNull();
});

it("discards replies if the active account changes during their read", async () => {
  await openRoom();
  api.other.mockImplementationOnce(async () => {
    api.me.mockResolvedValue({ id: "another" });
    return [{ id: "comment", post_id: "post", author_hash: "friend", hidden: false, body: "Private reply" }];
  });
  press("Replies");
  expect(await screen.findByRole("alert")).toHaveTextContent("settings couldn’t load");
  expect(screen.queryByText("Private reply")).toBeNull();
  expect(screen.queryByText(roomPost.body)).toBeNull();
});

it("opens older unanswered threads without requesting a generated reply", async () => {
  api.posts.mockResolvedValue([{ ...roomPost, body: "Does anyone have a suggestion?", created_date: "2025-01-01" }]);
  render(<MemoryRouter><CommunityInner ownerId="owner" initialView="lounge" /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "Replies" }));
  await waitFor(() => expect(api.other).toHaveBeenCalledWith({ post_id: "post", hidden: false }, "created_date", 100));
  expect(await screen.findByRole("textbox", { name: "Your reply" })).toBeVisible();
  expect(api.invoke).not.toHaveBeenCalled();
});

it("keeps the authored first-post welcome and rejects a mismatched post receipt", async () => {
  render(<MemoryRouter initialEntries={["/Community?room=lounge"]}><Community /></MemoryRouter>);
  press(/18 or over/);
  fireEvent.click(await screen.findByRole("button", { name: /^Add to Lounge$/i }));
  const field = screen.getByRole("textbox", { name: "Message for this room" });
  fireEvent.change(field, { target: { value: "My first post" } });
  const post = { ...roomPost, body: "My first post", comments_mode: "open" };
  api.invoke.mockResolvedValueOnce({ data: { ok: true, post: { ...post, body: "Different words" } } });
  press("Post");
  await screen.findByRole("alert");
  expect(field).toHaveValue("My first post");
  expect(api.invoke).toHaveBeenCalledOnce();
  api.invoke.mockImplementationOnce(async (_, payload) => ({ data: { ok: true, post: { id: post.id, ...payload } } }));
  press("Post");
  expect(await screen.findByText(/first line here/, {}, { timeout: 5000 })).toBeVisible();
  expect(api.invoke.mock.calls.map(([name]) => name)).toEqual(["createCommunityPost", "createCommunityPost", "screenContent"]);
});
