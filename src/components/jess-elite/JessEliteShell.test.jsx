import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { resolveJessHandoff } from "@/components/assistant/jessHandoff";
import JessEliteShell from "./JessEliteShell";
import JessClipboardDemo from "@/pages/JessClipboardDemo";
import Assistant from "@/pages/Assistant";

const account = vi.hoisted(() => ({ id: "alice", me: vi.fn() }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: account.id } }) }));
vi.mock("@/api/base44Client", () => ({ base44: { auth: { me: account.me } } }));
vi.mock("@/components/assistant/AssistantOverlay", () => ({
  default: ({ open, onClose, ...props }) => open ? (
    <div role="dialog"><output data-testid="launch">{JSON.stringify(props)}</output><button onClick={onClose}>Close Jess</button></div>
  ) : null,
}));
vi.mock("@/components/assistant/JessDemoPanel", () => ({
  default: props => <output data-testid="launch">{JSON.stringify(props)}</output>,
}));

const route = (Surface, state) => <MemoryRouter initialEntries={[{ pathname: "/Jess", state }]}><Surface /></MemoryRouter>;
const button = name => screen.getByRole("button", { name, exact: true });
const launch = async () => JSON.parse((await screen.findByTestId("launch")).textContent);

beforeEach(() => {
  account.id = "alice";
  account.me.mockReset().mockImplementation(async () => ({ id: account.id }));
  sessionStorage.clear();
  window.scrollTo = vi.fn();
});

it.each([JessEliteShell, JessClipboardDemo])("keeps voice, open and send distinct on %s", async Surface => {
  render(route(Surface));
  const input = screen.getByRole("textbox", { name: "Message for Jess" });
  expect(button("Send")).toBeDisabled();
  fireEvent.change(input, { target: { value: "My private draft" } });
  fireEvent.click(button("Voice"));
  expect(await launch()).toMatchObject({ expectedOwnerId:"alice", initialPrompt:null, initialView:"voice" });
  fireEvent.click(button("Close Jess"));
  expect(input).toHaveValue("My private draft");
  fireEvent.click(button("Open the live Jess"));
  expect(await launch()).toMatchObject({ initialPrompt:null, initialDraft:"My private draft" });
  fireEvent.click(button("Close Jess"));
  fireEvent.click(button("Help me wind down"));
  expect(await launch()).toMatchObject({ initialPrompt:"Help me wind down", initialDraft:null });
  fireEvent.click(button("Close Jess"));
  fireEvent.keyDown(input, { key:"Enter", isComposing:true });
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.keyDown(input, { key:"Enter" });
  expect(await launch()).toMatchObject({ initialPrompt:"My private draft", initialDraft:null });
  expect(account.me).toHaveBeenCalledTimes(4);
});

it.each([["Past conversations","history"],["Jess settings","settings"]])("opens only %s with no automatic send", async (label, initialView) => {
  render(route(JessEliteShell));
  fireEvent.change(screen.getByRole("textbox"), { target:{value:"Keep this"} });
  fireEvent.click(button(label));
  expect(await launch()).toMatchObject({ initialView, initialPrompt:null, initialDraft:null });
  fireEvent.click(button("Close Jess"));
  expect(screen.getByRole("textbox")).toHaveValue("Keep this");
});

it("drops stale launch results and private drafts when the account changes", async () => {
  let finish;
  account.me.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const view = render(route(JessEliteShell));
  fireEvent.change(screen.getByRole("textbox"), { target:{value:"Old draft"} });
  fireEvent.click(button("Send"));
  account.id = "bob";
  view.rerender(route(JessEliteShell));
  await act(async () => finish({id:"alice"}));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("textbox")).toHaveValue("");
});

it("a cancelled verification cannot reopen the assistant", async () => {
  let finish;
  account.me.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  render(route(JessEliteShell));
  fireEvent.change(screen.getByRole("textbox"), { target:{value:"Still editing"} });
  fireEvent.click(button("Send"));
  fireEvent.keyDown(window, { key:"Escape" });
  await act(async () => finish({id:"alice"}));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("textbox")).toHaveValue("Still editing");
});

it("keeps the draft on a failed verification and retries only on a new action", async () => {
  account.me.mockResolvedValueOnce({ id:"bob" });
  render(route(JessEliteShell));
  fireEvent.change(screen.getByRole("textbox"), { target:{value:"My question"} });
  fireEvent.click(button("Send"));
  expect(await screen.findByRole("alert")).toHaveTextContent("verify");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("textbox")).toHaveValue("My question");
  fireEvent.click(button("Send"));
  expect(await launch()).toMatchObject({ initialPrompt:"My question" });
});

it.each([JessEliteShell, Assistant])("only imports an explicitly owned editable question on %s", async Surface => {
  sessionStorage.setItem("jess_initial_prompt","Legacy private question");
  const state = { jessHandoff: { ownerId:"alice", initialDraft:"My own question", initialPrompt:"Do not send" } };
  render(route(Surface,state));
  expect(await launch()).toMatchObject({ initialPrompt:null, initialDraft:"My own question" });
  expect(sessionStorage.getItem("jess_initial_prompt")).toBe("Legacy private question");
});

it("rejects a foreign route and leaves legacy session text untouched", async () => {
  sessionStorage.setItem("jess_chat_prompt","Another account");
  render(route(Assistant,{jessHandoff:{ownerId:"bob",initialDraft:"Foreign"}}));
  expect(await launch()).toMatchObject({ initialPrompt:null, initialDraft:null, expectedOwnerId:"alice" });
  expect(sessionStorage.getItem("jess_chat_prompt")).toBe("Another account");
});

it("verifies Sky handoffs and keeps the full reading editable", async () => {
  expect(await resolveJessHandoff("alice", { seed:"A quiet sky" })).toMatchObject({
    initialPrompt:null, initialDraft:"Help me think about this sky reading: A quiet sky",
  });
  await expect(resolveJessHandoff("bob", { seed:"Private" })).rejects.toThrow("changed");
  await expect(resolveJessHandoff("alice", { ownerId:"bob", prompt:"Private" })).rejects.toThrow("unavailable");
});
