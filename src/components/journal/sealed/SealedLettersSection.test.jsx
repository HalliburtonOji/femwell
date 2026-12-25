import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import SealedLettersSection from "./SealedLettersSection";
import SealedLetterComposeSheet from "@/components/sealedLetters/SealedLetterComposeSheet";
import UnsealedLetterReader from "@/components/sealedLetters/UnsealedLetterReader";
import SealedLetterList from "@/components/sealedLetters/SealedLetterList";
import { daysUntilNextPhase, resolveTrigger } from "./sealedTriggers";
import { canRead, openingLabel } from "./verifiedLetters";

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
  readEnvelopeMeta: () => null,
}));

const stamp = "2020-01-02T01:00:00.000Z";
const letter = (fields = {}) => ({
  id: "mine", user_id: "a", title: "Future self", body: "Private words",
  seal_date: "2020-01-01", unsealed_at: stamp, unseal_seen_at: stamp, ...fields,
});
const click = name => fireEvent.click(screen.getByRole("button", { name }));
const view = () => <SealedLettersSection user={{ id: api.owner }} />;
const open = async () => {
  fireEvent.click(await screen.findByRole("button", { name: /Future self/ }));
  click("Break the seal");
};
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


it("keeps an overdue letter sealed until exact readback and asks for a deliberate reveal", async () => {
  api.rows = [letter({ unsealed_at: null })];
  api.update.mockImplementationOnce(async (id, patch) => ({ ...api.rows[0], ...patch }));
  render(view());
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Future self/ })).toBeNull();
  expect(screen.queryByText("Private words")).toBeNull();
  click("Try again");
  await open();
  expect(await screen.findByText("Private words")).toBeVisible();
  expect(screen.queryByText(/Decrypted on this device/)).toBeNull();
  expect(api.me).toHaveBeenLastCalledWith({ fresh: true });
});

it("never exposes a future-dated row despite an unseal timestamp", async () => {
  api.rows = [letter({ seal_date: "2099-02-01" })];
  render(view());
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Future self/ })).toBeNull();
  expect(screen.queryByText("Private words")).toBeNull();
  expect(api.update).not.toHaveBeenCalled();
});

it("hides unrelated records from an inconsistent response and blocks changes", async () => {
  api.filter.mockResolvedValue([letter({ user_id: "b", unsealed_at: null })]);
  render(view());
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText("Future self")).toBeNull();
  expect(api.update).not.toHaveBeenCalled();
});

it("clears an open reader immediately when the mounted owner changes", async () => {
  const page = render(view());
  await open();
  await screen.findByText("Private words");
  api.owner = "b";
  page.rerender(view());
  expect(screen.queryByText("Private words")).toBeNull();
  expect(screen.queryByText("Future self")).toBeNull();
  await screen.findByText("Write a sealed letter");
});

it("blocks a stale account after decryption and hides the related list", async () => {
  api.rows = [letter({ body: "FWSL1::cipher", unseal_seen_at: null })];
  api.decrypt.mockImplementation(async () => {
    api.me.mockResolvedValue({ id: "b" });
    return "Decrypted words";
  });
  render(view());
  await open();
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText("Decrypted words")).toBeNull();
  expect(screen.queryByText("Future self")).toBeNull();
  expect(api.update).not.toHaveBeenCalled();
});

it("retries a missing device key, confirms seen and keeps reply threading", async () => {
  api.rows = [letter({ body: "FWSL1::cipher", unseal_seen_at: null })];
  api.key.mockReturnValue(false);
  render(view());
  await open();
  expect(await screen.findByRole("button", { name: "Try again" })).toBeVisible();
  expect(api.decrypt).not.toHaveBeenCalled();
  expect(api.update).not.toHaveBeenCalled();
  api.key.mockReturnValue(true);
  click("Try again");
  expect(await screen.findByText("Decrypted words")).toBeVisible();
  await waitFor(() => expect(api.update).toHaveBeenCalledWith("mine", { unseal_seen_at: expect.any(String) }));
  click("Reply to your past self");
  fireEvent.change(screen.getByRole("textbox", { name: "Your letter" }), { target: { value: "A reply to my past" } });
  click("In 1 month");
  click("Seal it");
  await waitFor(() => expect(api.encrypt).toHaveBeenCalledWith("A reply to my past",
    expect.objectContaining({ type: "future" }), { thread: { rootId: "mine", replyTo: "mine", seq: 1 } }));
  await waitFor(() => expect(screen.queryByRole("textbox", { name: "Your letter" })).toBeNull());
});

it("keeps the legacy reader closed for held and unrelated letters", async () => {
  render(<>
    <SealedLetterList kind="sealed" letters={[letter({ seal_date: "2099-01-01" })]} />
    <UnsealedLetterReader letter={letter({ user_id: "b" })} />
  </>);
  expect(screen.getByRole("alert")).toBeVisible();
  expect(screen.queryByText("Private words")).toBeNull();
  expect(api.filter).not.toHaveBeenCalled();
  expect(api.update).not.toHaveBeenCalled();
});

it("checks the current row and marks seen only after successful legacy read", async () => {
  api.rows = [letter({ unseal_seen_at: null })];
  const onSeen = vi.fn();
  render(<UnsealedLetterReader letter={api.rows[0]} onMarkSeen={onSeen} />);
  expect(await screen.findByText("Private words")).toBeVisible();
  await waitFor(() => expect(onSeen).toHaveBeenCalledWith(expect.objectContaining({
    user_id: "a", id: "mine", unseal_seen_at: expect.any(String),
  })));
});

async function compose() {
  const onSealed = vi.fn();
  const onClose = vi.fn();
  render(<SealedLetterComposeSheet open onClose={onClose} onSealed={onSealed} />);
  fireEvent.change(screen.getByRole("textbox", { name: "Your letter" }), { target: { value: "My future words" } });
  click("In 1 month");
  click("Seal it");
  return { onSealed, onClose };
}

it("uses encrypted Community writes and confirms exactly once after retry", async () => {
  api.filter.mockResolvedValueOnce([]);
  const { onSealed, onClose } = await compose();
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByRole("textbox", { name: "Your letter" })).toHaveValue("My future words");
  expect(onSealed).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  click("Seal it");
  await waitFor(() => expect(onSealed).toHaveBeenCalledTimes(1));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(api.create).toHaveBeenCalledTimes(1);
  expect(api.create).toHaveBeenCalledWith(expect.objectContaining({ user_id: "a", body: "FWSL1::encrypted" }));
});

it("drops a write if the account changes during encryption", async () => {
  api.encrypt.mockImplementation(async () => {
    api.me.mockResolvedValue({ id: "b" });
    return "FWSL1::encrypted";
  });
  const { onSealed } = await compose();
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(api.create).not.toHaveBeenCalled();
  expect(onSealed).not.toHaveBeenCalled();
});

it("uses local calendar days for phase and opening dates", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2026, 2, 9, 16));
    const profile = { last_period_start_date: "2026-03-07", cycle_avg_length: 28, period_length: 5 };
    expect(daysUntilNextPhase(profile, "follicular")).toBe(3);
    expect(resolveTrigger({ type: "phase", phase: "follicular", profile }).sealDate).toBe("2026-03-12");
    expect(openingLabel("2026-03-10")).toBe("Opens tomorrow");
    expect(openingLabel("2026-03-09")).toBe("Waiting to open");
    expect(openingLabel("2029-04-14")).toBe("Opens 14 April 2029");
    expect(daysUntilNextPhase({ ...profile, last_period_start_date: "invalid" }, "follicular")).toBeNull();
    expect(resolveTrigger({ type: "cycle", profile: { cycle_avg_length: -1 } })).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it.each(["2020-01-01T", "2020-01-01T12:00:00", "2020-02-31T12:00:00Z"])(
  "rejects a malformed unseal receipt %s", unsealed_at => {
    expect(canRead(letter({ unsealed_at }), "a")).toBe(false);
  },
);

it("doesn’t mark unread letters seen on a browser without a working decryption key", async () => {
  api.rows = [letter({ body: "FWSL1::cipher", unseal_seen_at: null })];
  api.decrypt.mockRejectedValueOnce(new Error("Wrong device"));
  render(view());
  await open();
  expect(await screen.findByRole("button", { name: "Try again" })).toBeVisible();
  expect(screen.queryByText("Decrypted words")).toBeNull();
  expect(api.update).not.toHaveBeenCalled();
  click("Try again");
  expect(await screen.findByText("Decrypted words")).toBeVisible();
  await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
});
