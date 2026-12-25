import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import JournalHub from "./JournalHub";
import JournalClassic from "./Journal";
import JournalClipboardDemo from "./JournalClipboardDemo";
import NewEntrySheet from "@/components/journal/NewEntrySheet";
import { acceptCharter, rememberHeld, heldCountLocal, rememberSent, mySentId } from "@/components/journal/witness/witnessAnon";
import { rememberPair, currentPair } from "@/components/journal/twin/twinAnon";
import { confirmAdult } from "@/components/safety/ageAssurance";

const api = vi.hoisted(() => ({
  me: vi.fn(), preferences: vi.fn(), echo: vi.fn(), privateRows: vi.fn(), invoke: vi.fn(),
}));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.me }, functions: { invoke: api.invoke },
    entities: new Proxy({}, { get: (_, name) => ({ filter: name === "ConnectionPref" ? api.preferences :
      name === "Echo" ? api.echo : api.privateRows }) }),
  },
}));
vi.mock("@/components/journal/UnpackWithJess", () => ({ default: () => null }));
vi.mock("@/components/share/ShareButton", () => ({ default: () => null }));
vi.mock("@/components/jess/JessNudge", () => ({ default: () => null }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: owner }) }));
vi.mock("@/components/journal/witness/witnessAnon", async original => ({
  ...await original(), witnessAvailable: () => true, witnessHash: async () => "witness",
}));
vi.mock("@/components/journal/witness/witnessCrypto", async original => ({
  ...await original(), openWitness: async () => "Someone’s entry",
}));
vi.mock("@/components/journal/witness/witnessKeys", async original => ({
  ...await original(), witnessKeysAvailable: () => false,
}));
vi.mock("@/components/journal/twin/twinAnon", async original => ({
  ...await original(), twinAvailable: () => true, twinHash: async () => "member",
}));
vi.mock("@/components/journal/echo/EchoWall", () => { throw new Error("Wall failed to load"); });
vi.mock("@/components/journal/echo/ShareAsEchoSheet", () => { throw new Error("Composer failed to load"); });

const owner = { id: "owner" };
const age = () => screen.getByRole("dialog", { name: /Adults only/ });
const agree = () => fireEvent.click(within(age()).getByRole("button", { name: /18 or over/ }));
const decline = () => fireEvent.click(within(age()).getByRole("button", { name: "Not now" }));
const mount = (Page, search = "") => render(<MemoryRouter initialEntries={["/Journal" + search]}><Page /></MemoryRouter>);

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  api.me.mockResolvedValue(owner);
  api.privateRows.mockResolvedValue([]);
  api.preferences.mockResolvedValue([]);
  api.echo.mockResolvedValue([]);
  api.invoke.mockResolvedValue({ data: { ok: true, empty: true } });
});

describe.each([JournalHub, JournalClassic, JournalClipboardDemo])("Journal sharing route", Page => {
  it.each(["witness", "twin"])("blocks direct %s until confirmation and returns to private writing on decline", async kind => {
    mount(Page, "?open=" + kind);
    await screen.findByRole("dialog", { name: /Adults only/ });
    expect(api.preferences).not.toHaveBeenCalled();
    expect(api.invoke).not.toHaveBeenCalled();
    expect(api.echo).not.toHaveBeenCalled();
    decline();
    await screen.findByRole("button", { name: "Jump to" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.preferences).not.toHaveBeenCalled();
  });

  it("does not request peer settings for private writing or letters", async () => {
    mount(Page);
    const menu = await screen.findByRole("button", { name: "Jump to" });
    fireEvent.click(menu);
    const dialog = await screen.findByRole("dialog", { name: "Journal menu" });
    fireEvent.click(within(dialog).getByRole("button", { name: /Sealed Letters/ }));
    expect(screen.queryByRole("dialog", { name: /Adults only/ })).toBeNull();
    expect(api.preferences).not.toHaveBeenCalled();
    expect(api.invoke).not.toHaveBeenCalled();
  });
});

it("holds a direct Witness request until preferences succeed, then keeps it behind the Charter", async () => {
  api.preferences.mockRejectedValueOnce(new Error("Offline"));
  mount(JournalHub, "?open=witness");
  await screen.findByRole("dialog", { name: /Adults only/ });
  agree();
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(api.invoke).not.toHaveBeenCalled();
  fireEvent.click(retry);
  await screen.findByText("I understand", {}, { timeout: 6000 });
  expect(api.invoke).not.toHaveBeenCalled();
  expect(api.preferences).toHaveBeenCalledTimes(2);
});

it("keeps an editor draft and restores the inline Echo button on decline", async () => {
  render(<MemoryRouter><NewEntrySheet user={owner} seedText="A private line" onClose={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);
  const trigger = screen.getByRole("button", { name: /Share a line from this as an echo/ });
  trigger.focus();
  fireEvent.click(trigger);
  expect(age()).toBeVisible();
  expect(api.preferences).not.toHaveBeenCalled();
  decline();
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(screen.getByRole("textbox", { name: "Your entry" })).toHaveValue("A private line");
  expect(api.invoke).not.toHaveBeenCalled();
});

it("retries a failed Echo Wall import inside Journal with a fresh settings check", async () => {
  confirmAdult(owner.id);
  mount(JournalHub);
  const trigger = await screen.findByRole("button", { name: "Echo Wall" });
  fireEvent.click(trigger);
  const retry = await screen.findByRole("button", { name: "Try again" }, { timeout: 6000 });
  expect(screen.getByRole("alert")).toHaveTextContent("couldn’t open Echo Wall");
  expect(api.echo).not.toHaveBeenCalled();
  fireEvent.click(retry);
  await waitFor(() => expect(api.echo).toHaveBeenCalled(), { timeout: 6000 });
  expect(api.preferences).toHaveBeenCalledTimes(2);
  const dialog = screen.getByRole("dialog", { name: "Echo Wall" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  await waitFor(() => expect(trigger).toHaveFocus());
});

it("dismisses a failed inline share import without losing the private editor draft", async () => {
  confirmAdult(owner.id);
  render(<MemoryRouter><NewEntrySheet user={owner} seedText="A private line" onClose={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);
  const trigger = screen.getByRole("button", { name: /Share a line from this as an echo/ });
  fireEvent.click(trigger);
  const alert = await screen.findByRole("alert", {}, { timeout: 6000 });
  expect(alert).toHaveTextContent("couldn’t open Share as an echo");
  fireEvent.keyDown(alert, { key: "Escape" });
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(screen.getByRole("textbox", { name: "Your entry" })).toHaveValue("A private line");
  expect(api.invoke).not.toHaveBeenCalled();
});

it("returns from the menu’s gate to the exact Witness control", async () => {
  mount(JournalHub);
  fireEvent.click(await screen.findByRole("button", { name: "Jump to" }));
  const menu = await screen.findByRole("dialog", { name: "Journal menu" });
  const trigger = within(menu).getByRole("button", { name: /Witness/ });
  trigger.focus();
  fireEvent.click(trigger);
  decline();
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(menu).toBeVisible();
});

it("returns from a failed preference read without ever loading the wall", async () => {
  mount(JournalHub);
  const trigger = await screen.findByRole("button", { name: "Echo Wall" });
  fireEvent.click(trigger);
  api.preferences.mockRejectedValueOnce(new Error("Offline"));
  agree();
  await screen.findByRole("alert");
  expect(api.echo).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  await waitFor(() => expect(trigger).toHaveFocus());
});

it("does not start a delayed claim after the sheet closes", async () => {
  let finish;
  mount(JournalHub, "?open=witness");
  await screen.findByRole("dialog", { name: /Adults only/ });
  agree();
  const accept = await screen.findByRole("button", { name: "I understand" }, { timeout: 6000 });
  const dialog = screen.getByRole("dialog", { name: "Witness" });
  api.me.mockClear();
  api.me.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  fireEvent.click(accept);
  await waitFor(() => expect(api.me).toHaveBeenCalledWith({ fresh: true }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  await act(async () => finish(owner));
  expect(api.invoke).not.toHaveBeenCalled();
});

async function chooseSharing(kind) {
  api.privateRows.mockResolvedValue([{ id: "entry", user_id: owner.id, text: "A private page", card_type: "reflection" }]);
  mount(JournalHub, "?entry=entry");
  const reader = await screen.findByRole("dialog", { name: "Reflection entry" });
  fireEvent.click(within(reader).getByRole("button", { name: /Share or seal/ }));
  const chooser = await screen.findByRole("dialog", { name: "What happens to this entry" });
  const trigger = within(chooser).getByRole("button", { name: kind });
  trigger.focus();
  fireEvent.click(trigger);
  return trigger;
}

it.each([/Share one line/, /Ask for a witness/])("restores the exact chooser control on decline for %s", async kind => {
  const trigger = await chooseSharing(kind);
  decline();
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(api.preferences).not.toHaveBeenCalled();
  expect(api.invoke).not.toHaveBeenCalled();
});

it("retains tracking after an unconfirmed cancellation and clears it only on a verified receipt", async () => {
  confirmAdult(owner.id);
  rememberSent(owner.id, "pending");
  api.invoke.mockResolvedValueOnce({ data: { ok: true, status: "pending", cancel_until: new Date(Date.now() + 600000).toISOString() } })
    .mockResolvedValueOnce({ data: { ok: true } })
    .mockResolvedValueOnce({ data: { ok: true, deleted: true } });
  await chooseSharing(/Ask for a witness/);
  const cancel = await screen.findByRole("button", { name: /Take it back/ }, { timeout: 6000 });
  fireEvent.click(cancel);
  expect(await screen.findByRole("alert")).toHaveTextContent("still be readable");
  expect(mySentId(owner.id)).toBe("pending");
  fireEvent.click(cancel);
  expect(await screen.findByRole("status")).toHaveTextContent("no longer available");
  expect(mySentId(owner.id)).toBeNull();
});

it.each([false, true])("records a report and only confirms hiding when the service returns hidden=%s", async hidden => {
  confirmAdult(owner.id);
  acceptCharter(owner.id);
  const request = { id: "handoff", entry_ciphertext: "fixture" };
  api.invoke.mockImplementation(async name => ({ data: name === "claimWitness" ? { ok: true, request } : { ok: true, hidden } }));
  const first = mount(JournalHub, "?open=witness");
  fireEvent.click(await screen.findByRole("button", { name: "Report this entry" }, { timeout: 6000 }));
  const receipt = await screen.findByText(/Your report was saved/, {}, { timeout: 6000 });
  expect(receipt.textContent.includes("hidden")).toBe(hidden);
  first.unmount();
  mount(JournalHub, "?open=witness");
  // Reopening also verifies the account and preferences before loading Witness.
  await screen.findByText(/Your report was saved/, {}, { timeout: 6000 });
  expect(screen.queryByRole("button", { name: "Report this entry" })).toBeNull();
  expect(screen.queryByText(/Someone’s entry/)).toBeNull();
}, 15000);

it("never transfers another account’s pairing, charter or held progress", () => {
  rememberPair(owner.id, "pair");
  rememberHeld(owner.id, "held");
  rememberSent(owner.id, "sent");
  expect(currentPair("second")).toBeNull();
  expect(heldCountLocal("second")).toBe(0);
  expect(mySentId("second")).toBeNull();
  expect(currentPair(owner.id)).toBe("pair");
  expect(heldCountLocal(owner.id)).toBe(1);
  expect(mySentId(owner.id)).toBe("sent");
});

const twinDay = {
  ok: true, pair_id: "pair", status: "active", paired: true, day: 1, currentDay: 1,
  mine: null, twin: null, twinAnswered: false,
};

it("retries the saved pairing without joining or clearing the marker after an uncertain read", async () => {
  confirmAdult(owner.id);
  rememberPair(owner.id, "pair");
  api.invoke.mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce({ data: { ok: true, gone: true } })
    .mockResolvedValueOnce({ data: twinDay });
  mount(JournalHub, "?open=twin");
  const retry = await screen.findByRole("button", { name: "Try again" }, { timeout: 6000 });
  expect(currentPair(owner.id)).toBe("pair");
  fireEvent.click(retry);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await screen.findByRole("textbox");
  expect(currentPair(owner.id)).toBe("pair");
  expect(api.invoke.mock.calls.map(([method]) => method)).toEqual(["getTwinDay", "getTwinDay", "getTwinDay"]);
});

it("keeps the draft and checks a failed post without sending twice", async () => {
  confirmAdult(owner.id);
  rememberPair(owner.id, "pair");
  api.invoke.mockResolvedValueOnce({ data: twinDay }).mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce({ data: twinDay });
  mount(JournalHub, "?open=twin");
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: "A quiet morning" } });
  fireEvent.click(screen.getByRole("button", { name: "Share with your twin" }));
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("textbox")).toHaveValue("A quiet morning");
  expect(screen.getByRole("alert")).toHaveTextContent("Your words are still here");
  expect(api.invoke.mock.calls.map(([method]) => method)).toEqual(["getTwinDay", "postTwinEntry", "getTwinDay"]);
});

it("retains a pending search after a failed cancellation and only clears it after matching confirmation", async () => {
  confirmAdult(owner.id);
  rememberPair(owner.id, "pair");
  api.invoke.mockResolvedValueOnce({ data: { ...twinDay, status: "pending", paired: false, day: 0, currentDay: 0 } })
    .mockResolvedValueOnce({ data: { ok: true, gone: true } })
    .mockResolvedValueOnce({ data: { ok: true, pair_id: "pair", status: "abandoned" } });
  mount(JournalHub, "?open=twin");
  const cancel = await screen.findByRole("button", { name: "Cancel the search" }, { timeout: 6000 });
  fireEvent.click(cancel);
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm your cancellation");
  expect(currentPair(owner.id)).toBe("pair");
  fireEvent.click(cancel);
  await screen.findByRole("button", { name: "Find my twin" });
  expect(currentPair(owner.id)).toBeNull();
});
