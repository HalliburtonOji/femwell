import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import DMView from "./DMView";

const api = vi.hoisted(() => ({ conversations: vi.fn(), messages: vi.fn(), send: vi.fn(), report: vi.fn() }));
vi.mock("./dm", () => ({ dmApi: api }));
vi.mock("./communityRooms", () => ({ checkCommunityOwner: vi.fn() }));
vi.mock("@/components/brand/PresenceBloom", () => ({ default: () => null }));
vi.mock("./communityAnon", () => ({ communityHash: async () => "owner" }));

const chat = { id: "thread", status: "active", other_alias: "Quiet Fern" };
beforeEach(() => {
  vi.resetAllMocks();
  api.conversations.mockResolvedValue({ ok: true, conversations: [chat] });
  api.messages.mockResolvedValue({ ok: true, conversation: chat, messages: [] });
});

it("keeps the conversation open and reports success only for the confirmed thread", async () => {
  api.report.mockResolvedValueOnce({ ok: true, reported: true, target_id: chat.id });
  render(<DMView user={{ id: "owner" }} initialConversationId="thread" />);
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
  render(<DMView user={{ id: "owner" }} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t load your conversations");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  fireEvent.click(await screen.findByRole("button", { name: /Quiet Fern/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t open this conversation");
  expect(screen.queryByRole("textbox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("textbox", { name: "Message" })).toBeVisible();
});

it("retains the draft until delivery is confirmed and restores menu focus", async () => {
  render(<DMView user={{ id: "owner" }} initialConversationId="thread" />);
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
