import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import DMView from "./DMView";
import { CommunitySafetyContext } from "./CommunitySafetyContext";

const api = vi.hoisted(() => ({ conversations: vi.fn(), messages: vi.fn(), send: vi.fn(), report: vi.fn(), respond: vi.fn(), access: vi.fn(), leave: vi.fn(), block: vi.fn() }));
vi.mock("./dm", async original => ({ ...await original(), dmApi: api, readChatAccess: api.access }));
vi.mock("./communityRooms", () => ({ checkCommunityOwner: vi.fn() }));
vi.mock("@/components/brand/PresenceBloom", () => ({ default: () => null }));
vi.mock("./communityAnon", () => ({ communityHash: async () => "owner" }));

const chat = { id: "thread", status: "active", other_alias: "Quiet Fern", other_hash: "member" };
const safety = { ready: true, ownerId: "owner", blocked: new Set() };
function open(initialConversationId, onBack) {
  return render(<CommunitySafetyContext.Provider value={safety}>
    <DMView user={{ id: "owner" }} initialConversationId={initialConversationId} onBack={onBack} />
  </CommunitySafetyContext.Provider>);
}
beforeEach(() => {
  vi.resetAllMocks();
  api.access.mockResolvedValue({ author: "owner", blocked: new Set(), messaging: true });
  api.conversations.mockResolvedValue({ ok: true, conversations: [chat] });
  api.messages.mockResolvedValue({ ok: true, conversation: chat, messages: [] });
});

it("keeps the conversation open and reports success only for the confirmed thread", async () => {
  api.report.mockResolvedValueOnce({ ok: true, reported: true, target_id: chat.id });
  open("thread");
  await screen.findByRole("textbox", { name: "Message" });
  const report = () => {
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Report this chat" }));
  };
  report();
  expect(await screen.findByRole("status")).toHaveTextContent("Couldn’t confirm your report");
  expect(screen.getByRole("textbox", { name: "Message" })).toBeVisible();
  api.report.mockResolvedValueOnce({ ok: true, reported: true, confirmed: true, target_id: chat.id });
  report();
  expect(await screen.findByRole("status")).toHaveTextContent("Your report request was received");
  expect(api.report).toHaveBeenCalledTimes(2);
});

it("distinguishes an unavailable inbox and thread from an empty list", async () => {
  api.conversations.mockRejectedValueOnce(new Error("Offline"));
  api.messages.mockResolvedValueOnce({ ok: false });
  open();
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t load your conversations");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  fireEvent.click(await screen.findByRole("button", { name: /Quiet Fern/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t open this conversation");
  expect(screen.queryByRole("textbox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("textbox", { name: "Message" })).toBeVisible();
});

it("retains the draft until delivery is confirmed and restores menu focus", async () => {
  open("thread");
  const input = await screen.findByRole("textbox", { name: "Message" });
  const menu = screen.getByRole("button", { name: "More" });
  fireEvent.click(menu);
  expect(screen.getByRole("menuitem", { name: "How this works" })).toHaveFocus();
  fireEvent.keyDown(document.activeElement, { key: "Escape" });
  expect(menu).toHaveFocus();
  api.send.mockResolvedValueOnce({ ok: false });
  fireEvent.change(input, { target: { value: "Hello" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  expect(await screen.findByRole("status")).toHaveTextContent("couldn’t confirm delivery");
  expect(input).toHaveValue("Hello");
  api.send.mockResolvedValueOnce({ ok: true, delivered: true,
    message: { id: "message", body: "Hello", sender_hash: "owner" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(input).toHaveValue(""));
  expect(screen.getByText("Hello")).toBeVisible();
});

it("hides blocked entries and rejects a missing requested conversation", async () => {
  api.access.mockResolvedValue({ author: "owner", blocked: new Set(["member"]), messaging: true });
  open("thread");
  expect(await screen.findByRole("alert")).toHaveTextContent("isn’t available");
  expect(screen.queryByText("Quiet Fern")).toBeNull();
  expect(api.messages).not.toHaveBeenCalled();
});

it.each([{ sender_hash: "foreign" }, { held: true }, { hidden: true }, { status: "held" }, { conversation_id: "elsewhere" }])(
  "hides unverified messages with %o", async (conflict) => {
    api.messages.mockResolvedValue({ ok: true, conversation: chat,
      messages: [{ id: "m", sender_hash: "member", body: "Private", ...conflict }] });
    open(chat.id);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t open");
    expect(screen.queryByText("Private")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  }
);

it("keeps the decline action available while messages are paused", async () => {
  const pending = { ...chat, status: "pending", i_am_recipient: true, is_initiator: false };
  api.access.mockResolvedValue({ author: "owner", blocked: new Set(), messaging: false });
  api.conversations.mockResolvedValue({ ok: true, conversations: [pending] });
  api.messages.mockResolvedValue({ ok: true, conversation: pending, messages: [] });
  open(chat.id);
  expect(await screen.findByRole("button", { name: "Say yes" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "No thanks" })).toBeEnabled();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("checks a fresh block before sending and clears the private draft", async () => {
  open(chat.id);
  const input = await screen.findByRole("textbox");
  fireEvent.change(input, { target: { value: "Private" } });
  api.access.mockResolvedValue({ author: "owner", blocked: new Set(["member"]), messaging: true });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await screen.findByRole("alert");
  expect(api.send).not.toHaveBeenCalled();
  expect(screen.queryByRole("textbox")).toBeNull();
  api.access.mockResolvedValue({ author: "owner", blocked: new Set(), messaging: true });
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("textbox")).toHaveValue("");
});

it("requires a confirmed exit receipt and returns to the original launcher", async () => {
  const back = vi.fn();
  const saved = { ...chat, status: "left", i_left: true };
  api.leave.mockResolvedValueOnce({ ok: true, status: "left", conversation: { ...saved, i_left: "true" } })
    .mockResolvedValueOnce({ ok: true, status: "left", conversation: saved });
  open(chat.id, back);
  await screen.findByRole("textbox");
  const leave = () => {
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Leave quietly" }));
  };
  leave();
  expect(await screen.findByRole("status")).toHaveTextContent("Couldn’t confirm this change");
  expect(back).not.toHaveBeenCalled();
  leave();
  await waitFor(() => expect(back).toHaveBeenCalledOnce());
  expect(api.messages).toHaveBeenCalledOnce();
});
