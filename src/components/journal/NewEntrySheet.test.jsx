import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import NewEntrySheet from "./NewEntrySheet";
import { createEntry } from "./journalWrites";

const mock = vi.hoisted(() => ({ me: vi.fn(), filter: vi.fn(), create: vi.fn(), update: vi.fn() }));
vi.mock("@/api/base44Client", () => ({ base44: { auth: { me: mock.me }, entities: { JournalEntries: mock } } }));
vi.mock("./echo/ShareAsEchoSheet", () => ({ default: () => null }));

const existing = {
  user_id: "owner", id: "original", card_type: "reflection", card_color: "mint", tags: ["Clarity"],
  text: "A question", created_at: "2025-01-05T14:17:30.000Z", session_date: "2025-01-05",
  content_key: "sky-lesson:earthshine:v1", content_id: "lesson", is_pinned: true,
};
function mount(props = {}) {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  render(<NewEntrySheet user={{ id: "owner" }} onSaved={onSaved} onClose={onClose} {...props} />);
  return { onSaved, onClose };
}
beforeEach(() => {
  vi.resetAllMocks();
  mock.me.mockResolvedValue({ id: "owner" });
  mock.filter.mockResolvedValue([existing]);
  mock.update.mockImplementation(async (id, fields) => {
    const updated = { ...existing, ...fields };
    mock.filter.mockResolvedValue([updated]);
    return updated;
  });
});

it("confirms the original local day when retrying after midnight", async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date(2026, 11, 24, 23, 59));
    const pending = { current: null };
    let saved;
    mock.create.mockImplementation(async fields => {
      saved = { ...fields, id: "midnight" };
      return saved;
    });
    mock.filter.mockResolvedValueOnce([]);
    await expect(createEntry("owner", { text: "Before midnight" }, pending)).rejects.toThrow("Save not confirmed");
    mock.filter.mockResolvedValue([saved]);
    vi.setSystemTime(new Date(2026, 11, 25, 0, 1));
    await expect(createEntry("owner", { text: "Before midnight" }, pending)).resolves.toMatchObject({
      id: "midnight", session_date: "2026-12-24",
    });
    expect(mock.create).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it("reconciles a revised draft against the original uncertain save without duplicating it", async () => {
  const pending = { current: null };
  let saved;
  mock.create.mockImplementation(async payload => {
    saved = { ...payload, id: "one" };
    return saved;
  });
  mock.filter.mockResolvedValueOnce([]);
  await expect(createEntry("owner", { text: "First line" }, pending)).rejects.toThrow("Save not confirmed");
  mock.filter.mockImplementation(async () => [saved]);
  mock.update.mockImplementation(async (id, patch) => {
    saved = { ...saved, ...patch };
    return saved;
  });
  await expect(createEntry("owner", { text: "Revised line" }, pending)).resolves.toMatchObject({
    id: "one", text: "Revised line",
  });
  expect(mock.create).toHaveBeenCalledTimes(1);
  expect(mock.update).toHaveBeenCalledWith("one", { text: "Revised line" });
});

it("keeps an uncertain draft pending when its readback is marked partial", async () => {
  const pending = { current: null };
  mock.create.mockImplementation(async payload => {
    const row = { ...payload, id: "one" };
    mock.filter.mockResolvedValue([{ ...row, partial: true }]);
    return row;
  });
  await expect(createEntry("owner", { text: "First line" }, pending)).rejects.toThrow("Entry unavailable");
  await expect(createEntry("owner", { text: "Revised line" }, pending)).rejects.toThrow("Entry unavailable");
  expect(mock.create).toHaveBeenCalledTimes(1);
  expect(mock.update).not.toHaveBeenCalled();
});

it("keeps the edit’s original day, creation time, source, thread and pin", async () => {
  const { onSaved, onClose } = mount({ editEntry: existing });
  const sheet = screen.getByRole("dialog", { name: "Edit journal entry" });
  fireEvent.change(within(sheet).getByRole("textbox", { name: "Your entry" }), { target: { value: "A clearer question" } });
  fireEvent.click(within(sheet).getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(onSaved).toHaveBeenCalledWith({ ...existing, text: "A clearer question" });
  const fields = mock.update.mock.calls[0][1];
  expect(fields).not.toHaveProperty("session_date");
  expect(fields).not.toHaveProperty("created_at");
  expect(fields).not.toHaveProperty("content_key");
  expect(fields).not.toHaveProperty("content_id");
});

it("keeps the exact edited draft when an update cannot be confirmed", async () => {
  mock.update.mockResolvedValue({});
  const { onSaved, onClose } = mount({ editEntry: existing });
  const field = screen.getByRole("textbox", { name: "Your entry" });
  fireEvent.change(field, { target: { value: "A revised note" } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your words are still here");
  expect(field).toHaveValue("A revised note");
  expect(onSaved).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

it("refuses to write if the same ID belongs to a different account", async () => {
  mock.filter.mockResolvedValue([{ ...existing, user_id: "other" }]);
  mount({ editEntry: existing });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Your words are still here");
  expect(mock.update).not.toHaveBeenCalled();
});

it("saves a new entry only after verifying and opens the follow-up", async () => {
  mock.create.mockImplementation(async payload => {
    const row = { ...payload, id: "saved" };
    mock.filter.mockResolvedValue([row]);
    return row;
  });
  const { onSaved } = mount({ seedText: "A fresh start" });
  fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
  expect(await screen.findByRole("dialog", { name: "Entry saved" })).toBeVisible();
  expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ text: "A fresh start", id: "saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Add another line" }));
  expect(screen.getByRole("textbox", { name: "Your entry" })).toHaveValue("");
});
