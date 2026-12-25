import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import EchoWall from "./EchoWall";
import ShareAsEchoSheet from "./ShareAsEchoSheet";
import { echoesToday, hasReported, myEchoIds, rememberMine } from "./echoAnon";
import { CommunitySafetyContext } from "@/components/community/CommunitySafetyContext";
import { ageKey, confirmAdult, revokeAdult } from "@/components/safety/ageAssurance";

const api = vi.hoisted(() => ({ me: vi.fn(), filter: vi.fn(), invoke: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: { auth: { me: api.me }, entities: { Echo: { filter: api.filter } }, functions: { invoke: api.invoke } },
}));
vi.mock("./echoAnon", async original => ({
  ...await original(),
  anonAvailable: () => true,
  authorHash: async id => "hash-" + id,
  sourceEntryHash: async () => "source-hash",
}));

const user = { id: "owner" };
const other = { id: "other" };
const body = "It felt good to breathe a little today.";
const row = {
  id: "line", body, author_hash: "peer", hidden: false, visibility: "all",
  live_at: new Date(Date.now() - 60000).toISOString(),
  expires_at: new Date(Date.now() + 3600000).toISOString(),
};
const button = name => screen.getByRole("button", { name });
const report = { ok: true, confirmed: true, reported: true, target_id: row.id, hidden: false };

function renderEcho(element, blocked = new Set()) {
  const wrap = child => (
    <CommunitySafetyContext.Provider value={{ ownerId: child.props.user.id, ready: true, blocked }}>
      {child}
    </CommunitySafetyContext.Provider>
  );
  const view = render(wrap(element));
  return { ...view, rerender: next => view.rerender(wrap(next)) };
}

beforeEach(() => {
  localStorage.clear();
  confirmAdult(user.id);
  confirmAdult(other.id);
  vi.resetAllMocks();
  api.me.mockResolvedValue(user);
  api.filter.mockResolvedValue([row]);
});

it("retries an unavailable wall and filters hidden, blocked, muted and cooling rows", async () => {
  localStorage.setItem("fw_cm_hidden_authors", JSON.stringify(["hidden"]));
  localStorage.setItem("fw_cm_muted_words", JSON.stringify(["muted"]));
  api.filter.mockRejectedValueOnce(new Error()).mockResolvedValue([
    row,
    { ...row, id: "one", author_hash: "blocked", body: "Blocked line" },
    { ...row, id: "two", author_hash: "hidden", body: "Hidden line" },
    { ...row, id: "three", body: "Muted line" },
    { ...row, id: "four", body: "Cooling line", live_at: row.expires_at },
  ]);
  renderEcho(<EchoWall user={user} />, new Set(["blocked"]));
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByText(body, { exact: false })).toBeVisible();
  expect(screen.queryByText(/(Blocked|Hidden|Muted|Cooling) line/)).toBeNull();
});

it("keeps failed reports retryable and hides only a confirmed report for its owner", async () => {
  api.invoke.mockResolvedValueOnce({ data: { ...report, target_id: "wrong" } })
    .mockResolvedValue({ data: report });
  const view = renderEcho(<EchoWall user={user} />);
  fireEvent.click(await screen.findByRole("button", { name: "Report this echo" }));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(hasReported(row.id, user.id)).toBe(false);
  fireEvent.click(button("Report this echo"));
  await waitFor(() => expect(hasReported(row.id, user.id)).toBe(true));
  expect(screen.getByRole("status")).toHaveTextContent("Your report was received.");
  expect(screen.queryByText(body, { exact: false })).toBeNull();
  api.me.mockResolvedValue(other);
  view.rerender(<EchoWall user={other} />);
  expect(await screen.findByText(body, { exact: false })).toBeVisible();
  api.me.mockResolvedValue(user);
  view.rerender(<EchoWall user={user} />);
  await screen.findByText("Quiet, for now");
  expect(screen.queryByText(body, { exact: false })).toBeNull();
});

it("does not mark a reaction on failure or carry it to another account", async () => {
  api.invoke.mockResolvedValueOnce({ data: { ok: false } })
    .mockResolvedValue({ data: { ok: true, count: 1, field: "held_count" } });
  const view = renderEcho(<EchoWall user={user} />);
  fireEvent.click(await screen.findByRole("button", { name: "Hold" }));
  await screen.findByRole("alert");
  fireEvent.click(button("Hold"));
  await waitFor(() => expect(button("Hold")).toBeDisabled());
  api.me.mockResolvedValue(other);
  view.rerender(<EchoWall user={other} />);
  expect(await screen.findByRole("button", { name: "Hold" })).toBeEnabled();
});

it("requires confirmation before retracting an owned cooling line", async () => {
  rememberMine(row.id, user.id);
  api.filter.mockResolvedValue([{ ...row, author_hash: "hash-owner", live_at: new Date(Date.now() + 60000).toISOString() }]);
  api.invoke.mockResolvedValueOnce({ data: { ok: false } }).mockResolvedValue({ data: { ok: true } });
  renderEcho(<EchoWall user={user} />);
  fireEvent.click(await screen.findByRole("button", { name: "Pull it back" }));
  await screen.findByRole("alert");
  expect(myEchoIds(user.id)).toEqual([row.id]);
  fireEvent.click(button("Pull it back"));
  await waitFor(() => expect(myEchoIds(user.id)).toEqual([]));
  expect(screen.queryByText(body, { exact: false })).toBeNull();
});

it("rejects a stale wall read after the account changes", async () => {
  api.me.mockResolvedValueOnce(user).mockResolvedValue(other);
  renderEcho(<EchoWall user={user} />);
  expect(await screen.findByRole("button", { name: "Try again" })).toBeVisible();
  expect(screen.queryByText(body, { exact: false })).toBeNull();
});

function send() {
  fireEvent.click(button("Offer a line"));
  fireEvent.click(button("Share this line"));
}

it("keeps the draft after an unconfirmed send and records only the verified owner's receipt", async () => {
  const onShared = vi.fn();
  const receipt = payload => ({ data: { ok: true, confirmed: true, echo: { ...payload, hidden: false, id: row.id } } });
  api.invoke.mockResolvedValueOnce({ data: { ok: true, echo: row } })
    .mockImplementation((_, payload) => receipt(payload));
  renderEcho(<ShareAsEchoSheet user={user} seedText={body} sourceEntryId="entry" onShared={onShared} />);
  send();
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(screen.getByRole("textbox")).toHaveValue(body);
  expect(onShared).not.toHaveBeenCalled();
  expect(echoesToday(user.id)).toBe(0);
  send();
  await screen.findByRole("button", { name: "Done" });
  expect(onShared).toHaveBeenCalledTimes(1);
  expect(myEchoIds(user.id)).toEqual([row.id]);
  expect(myEchoIds(other.id)).toEqual([]);
  expect(echoesToday(user.id)).toBe(1);
  expect(echoesToday(other.id)).toBe(0);
});

it("clears a previous account's draft and ignores an in-flight send after switching", async () => {
  const onShared = vi.fn();
  let finish;
  api.invoke.mockImplementation((_, payload) => new Promise(resolve => {
    finish = () => resolve({ data: { ok: true, confirmed: true, echo: { ...payload, hidden: false, id: row.id } } });
  }));
  const view = renderEcho(<ShareAsEchoSheet user={user} seedText={body} onShared={onShared} />);
  send();
  await waitFor(() => expect(api.invoke).toHaveBeenCalled());
  api.me.mockResolvedValue(other);
  view.rerender(<ShareAsEchoSheet user={other} seedText={body} onShared={onShared} />);
  await act(async () => finish());
  expect(screen.getByRole("textbox")).toHaveValue("");
  expect(onShared).not.toHaveBeenCalled();
  expect(myEchoIds(user.id)).toEqual([]);
});

it("does not read the wall or open a draft without an owner-verified boundary", () => {
  render(<EchoWall user={user} />);
  render(<ShareAsEchoSheet user={user} seedText={body} />);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(api.filter).not.toHaveBeenCalled();
  expect(api.me).not.toHaveBeenCalled();
});

it("does not accept another account’s age confirmation", () => {
  revokeAdult(user.id);
  renderEcho(<EchoWall user={user} />);
  renderEcho(<ShareAsEchoSheet user={user} seedText={body} />);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(api.filter).not.toHaveBeenCalled();
  expect(api.invoke).not.toHaveBeenCalled();
});

it("hides the open wall on revocation and drops a late report receipt", async () => {
  let finish;
  api.invoke.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  renderEcho(<EchoWall user={user} />);
  fireEvent.click(await screen.findByRole("button", { name: "Report this echo" }));
  await waitFor(() => expect(api.invoke).toHaveBeenCalled());
  act(() => revokeAdult(user.id));
  expect(screen.queryByText(body, { exact: false })).toBeNull();
  await act(async () => finish({ data: report }));
  expect(hasReported(row.id, user.id)).toBe(false);
});

it("checks confirmation again after the account read, before invoking a write", async () => {
  let finish;
  api.me.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  renderEcho(<ShareAsEchoSheet user={user} seedText={body} />);
  send();
  await waitFor(() => expect(api.me).toHaveBeenCalled());
  localStorage.removeItem(ageKey(user.id));
  await act(async () => finish(user));
  expect(api.invoke).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(echoesToday(user.id)).toBe(0);
});

it("discards the draft and late posting acknowledgement after revocation", async () => {
  const onShared = vi.fn();
  let finish;
  api.invoke.mockImplementation((_, payload) => new Promise(resolve => {
    finish = () => resolve({ data: { ok: true, confirmed: true, echo: { ...payload, id: row.id } } });
  }));
  renderEcho(<ShareAsEchoSheet user={user} seedText={body} onShared={onShared} />);
  send();
  await waitFor(() => expect(api.invoke).toHaveBeenCalled());
  act(() => revokeAdult(user.id));
  expect(screen.queryByRole("dialog")).toBeNull();
  await act(async () => finish());
  expect(onShared).not.toHaveBeenCalled();
  expect(echoesToday(user.id)).toBe(0);
  expect(myEchoIds(user.id)).toEqual([]);
});
