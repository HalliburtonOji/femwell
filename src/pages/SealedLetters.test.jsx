import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import SealedLetters from "./SealedLetters";

const api = vi.hoisted(() => ({
  owner: "a", rows: [], me: vi.fn(), filter: vi.fn(), update: vi.fn(), create: vi.fn(),
  key: vi.fn(), decrypt: vi.fn(), encrypt: vi.fn(),
}));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: api.owner } }) }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.me },
    entities: { SealedLetters: { filter: api.filter, update: api.update, create: api.create } },
  },
}));
vi.mock("@/utils/journalCrypto", () => ({
  cryptoAvailable: () => true,
  hasDeviceKey: api.key,
  isEncryptedEnvelope: body => body.startsWith("FWSL1::"),
  decryptText: api.decrypt, encryptText: api.encrypt,
}));

const stamp = "2020-01-02T01:00:00.000Z";
const letter = (fields = {}) => ({
  id: "mine", user_id: "a", title: "Future self", body: "Private words",
  seal_date: "2020-01-01", unsealed_at: stamp, unseal_seen_at: stamp, ...fields,
});
const click = name => fireEvent.click(screen.getByRole("button", { name }));
const view = (...paths) => <MemoryRouter initialEntries={paths}>
  <Routes>
    <Route path="/SealedLetters" element={<SealedLetters />} />
    <Route path="/Profile" element={<p>Profile</p>} />
    <Route path="/Today" element={<Source />} />
  </Routes>
</MemoryRouter>;
function Source() {
  return <p>{useLocation().search}</p>;
}
beforeEach(() => {
  vi.resetAllMocks();
  api.owner = "a";
  api.rows = [letter()];
  api.me.mockImplementation(async () => ({ id: api.owner }));
  api.filter.mockImplementation(async (query, sort, limit, skip) => api.rows
    .filter(row => Object.entries(query).every(([key, value]) => row[key] === value))
    .slice(skip, skip + limit).map(row => ({ ...row })));
  api.update.mockImplementation(async (id, patch) => Object.assign(api.rows.find(row => row.id === id), patch));
  api.create.mockImplementation(async payload => {
    const row = { ...payload, id: "saved" };
    api.rows.push(row);
    return row;
  });
  api.key.mockReturnValue(true);
  api.encrypt.mockResolvedValue("FWSL1::encrypted");
  api.decrypt.mockResolvedValue("Decrypted words");
});

it("reads only the requested verified legacy letter and returns to the exact source", async () => {
  api.rows.push(letter({ id: "else", body: "Another letter", title: "Other title" }));
  render(view("/Today?section=journal", "/SealedLetters?open=mine"));
  expect(await screen.findByText("Private words")).toBeVisible();
  expect(screen.queryByText(/Another letter|Other title/)).toBeNull();
  expect(api.filter).toHaveBeenCalledWith({ id: "mine", user_id: "a" }, "-created_date", 2, 0);
  expect(api.me).toHaveBeenLastCalledWith({ fresh: true });
  expect(api.decrypt).not.toHaveBeenCalled();
  expect(api.update).not.toHaveBeenCalled();
  click("Back");
  expect(screen.getByText("?section=journal")).toBeVisible();
});

it.each([
  { seal_date: "2099-01-01", unsealed_at: null },
  { seal_date: "2099-01-01", unsealed_at: stamp },
  { seal_date: "2020-02-31" },
  { unsealed_at: "invalid" },
  { unsealed_at: "2099-04-01T01:00:00.000Z" },
  { id: "other" },
  { user_id: "b" },
])("denies an unavailable direct letter %j", async fields => {
  api.rows = [letter(fields)];
  api.filter.mockResolvedValue(api.rows);
  render(view("/SealedLetters?open=mine"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText("Private words")).toBeNull();
  expect(api.update).not.toHaveBeenCalled();
  expect(api.decrypt).not.toHaveBeenCalled();
});

it("requires a confirmed unseal before reading a due letter and retries safely", async () => {
  api.rows = [letter({ unsealed_at: null, body: "FWSL1::cipher" })];
  api.update.mockImplementationOnce(async (id, patch) => ({ ...api.rows[0], ...patch }));
  render(view("/SealedLetters?open=mine"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(api.decrypt).not.toHaveBeenCalled();
  click("Try again");
  expect(await screen.findByText("Decrypted words")).toBeVisible();
  expect(api.decrypt).toHaveBeenCalledWith("FWSL1::cipher");
});

it("retries a missing device key against the selected row and marks seen only after reveal", async () => {
  api.rows = [letter({ body: "FWSL1::cipher", unseal_seen_at: null })];
  api.key.mockReturnValue(false);
  render(view("/SealedLetters"));
  fireEvent.click(await screen.findByRole("button", { name: /Future self/ }));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(api.decrypt).not.toHaveBeenCalled();
  expect(api.update).not.toHaveBeenCalled();
  api.key.mockReturnValue(true);
  click("Try again");
  expect(await screen.findByText("Decrypted words")).toBeVisible();
  await waitFor(() => expect(api.update).toHaveBeenCalledWith("mine", { unseal_seen_at: expect.any(String) }));
  expect(screen.queryByText(/FWSL1::/)).toBeNull();
});

it("drops the pending reveal when a fresh account check changes during decryption", async () => {
  api.rows = [letter({ body: "FWSL1::cipher", unseal_seen_at: null })];
  let finish;
  api.decrypt.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  render(view("/SealedLetters?open=mine"));
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  api.me.mockResolvedValue({ id: "b" });
  await act(async () => finish("Decrypted words"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText("Decrypted words")).toBeNull();
  expect(api.update).not.toHaveBeenCalled();
});

it("drops a private reader immediately on account change and handles direct Back", async () => {
  const page = render(view("/SealedLetters?open=mine"));
  await screen.findByText("Private words");
  api.owner = "b";
  page.rerender(view("/SealedLetters?open=mine"));
  expect(screen.queryByText("Private words")).toBeNull();
  await screen.findByRole("alert");
  click("Back");
  expect(screen.getByText("Profile")).toBeVisible();
});

async function compose() {
  api.rows = [];
  render(view("/SealedLetters"));
  fireEvent.click(await screen.findByRole("button", { name: "Write your first letter" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Your letter" }), { target: { value: "My future words" } });
  click("In 1 month");
  click("Seal it");
}

it("keeps a failed draft and retries with only the encrypted body", async () => {
  api.create.mockRejectedValueOnce(new Error("Offline"));
  await compose();
  expect(await screen.findByRole("alert")).toHaveTextContent("Your words are still here");
  expect(screen.getByRole("textbox", { name: "Your letter" })).toHaveValue("My future words");
  click("Seal it");
  expect(await screen.findByText(/Letter sealed/)).toBeVisible();
  expect(api.create).toHaveBeenLastCalledWith({
    user_id: "a", title: "", body: "FWSL1::encrypted", seal_date: expect.any(String), created_at: expect.any(String),
  });
  expect(screen.queryByText("My future words")).toBeNull();
});

it("rechecks the same receipt on retry after a failed readback without writing twice", async () => {
  api.filter.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
  await compose();
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText(/Letter sealed/)).toBeNull();
  click("Seal it");
  expect(await screen.findByText(/Letter sealed/)).toBeVisible();
  expect(api.create).toHaveBeenCalledTimes(1);
});

it("refuses to write when the signed-in owner changes while encrypting", async () => {
  api.encrypt.mockImplementationOnce(async () => {
    api.me.mockResolvedValue({ id: "b" });
    return "FWSL1::encrypted";
  });
  await compose();
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(api.create).not.toHaveBeenCalled();
});

it("recovers a saved letter after a lost receipt without a second write", async () => {
  api.create.mockImplementationOnce(async payload => {
    api.rows.push({ ...payload, id: "saved" });
    throw new Error("Lost connection");
  });
  await compose();
  expect(await screen.findByText(/Letter sealed/)).toBeVisible();
  expect(api.create).toHaveBeenCalledTimes(1);
  expect(api.filter).toHaveBeenLastCalledWith({
    user_id: "a", created_at: api.rows[0].created_at,
  }, "-created_date", 2, 0);
});

it("hides a revealed letter if the account changes while marking it seen", async () => {
  api.rows = [letter({ unseal_seen_at: null })];
  api.update.mockImplementationOnce(async (id, patch) => {
    api.me.mockResolvedValue({ id: "b" });
    return { ...api.rows[0], ...patch };
  });
  render(view("/SealedLetters?open=mine"));
  expect(await screen.findByRole("alert")).toHaveTextContent("verify your account");
  expect(screen.queryByText("Private words")).toBeNull();
  expect(screen.queryByText(/Future self/)).toBeNull();
});

it("drops an ambiguous direct link without fetching or exposing another letter", async () => {
  render(view("/SealedLetters?open=mine&open=another"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(api.filter).not.toHaveBeenCalled();
  expect(screen.queryByText("Private words")).toBeNull();
});

it("returns a cancelled Community composer to the exact previous view", async () => {
  render(view("/Today?section=letters", { pathname: "/SealedLetters", search: "?compose=1", state: { fromCommunityElite: true } }));
  await screen.findByRole("textbox", { name: "Your letter" });
  click("Cancel");
  expect(screen.getByText("?section=letters")).toBeVisible();
  expect(api.create).not.toHaveBeenCalled();
});

it("restores the selected letter when a reader closes and ignores late seen failures", async () => {
  api.rows = [letter({ unseal_seen_at: null })];
  let finish;
  api.update.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(view("/SealedLetters"));
  fireEvent.click(await screen.findByRole("button", { name: /Future self/ }));
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  click("Close letter");
  await act(async () => finish({ ok: false }));
  expect(screen.queryByText("Private words")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  await waitFor(() => expect(screen.getByRole("button", { name: /Future self/ })).toHaveFocus());
});

it("rejects a partial response without revealing a body or changing unseal state", async () => {
  api.filter.mockResolvedValue(Object.assign([letter({ unsealed_at: null })], { partial: true }));
  render(view("/SealedLetters?open=mine"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText("Private words")).toBeNull();
  expect(api.update).not.toHaveBeenCalled();
});
