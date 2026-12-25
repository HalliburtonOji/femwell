import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import NotificationBellButton from "./NotificationBellButton";
import NotificationSheet from "./NotificationSheet";

const api = vi.hoisted(() => ({ me: vi.fn(), filter: vi.fn(), update: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: { auth: { me: api.me }, entities: { NotificationLog: api } },
}));

const note = {
  id: "note-a",
  user_id: "owner-a",
  title: "Reading reminder",
  notification_type: "program_reminder",
  is_read: false,
};
const other = { ...note, id: "note-b", user_id: "owner-b", title: "Private reminder" };

beforeEach(() => {
  vi.resetAllMocks();
  api.me.mockResolvedValue({ id: note.user_id });
  api.filter.mockResolvedValue([note]);
  api.update.mockImplementation(async (id, changes) => {
    const updated = { ...note, ...changes, id };
    api.filter.mockResolvedValue([updated]);
    return updated;
  });
});

function Path() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

function sheet(userId, onRead = vi.fn()) {
  return (
    <MemoryRouter initialEntries={["/Today"]}>
      <NotificationSheet open userId={userId} onRead={onRead} onClose={vi.fn()} />
      <Path />
    </MemoryRouter>
  );
}

it.each(["Escape", "Close"])("opens from the bell, traps focus and restores it on %s", async action => {
  api.filter.mockResolvedValue([note, other]);
  render(<MemoryRouter><NotificationBellButton userId={note.user_id} /></MemoryRouter>);
  const bell = await screen.findByRole("button", { name: /Notifications, 1 unread/i });
  bell.focus();
  fireEvent.click(bell);
  const dialog = await screen.findByRole("dialog", { name: "Notifications" });
  const close = within(dialog).getByRole("button", { name: /Close notifications/i });
  const row = await within(dialog).findByRole("button", { name: /Reading reminder/i });
  expect(screen.queryByText(other.title)).toBeNull();
  await waitFor(() => expect(close).toHaveFocus());
  fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
  expect(row).toHaveFocus();
  fireEvent.keyDown(row, { key: "Tab" });
  expect(close).toHaveFocus();
  if (action === "Escape") fireEvent.keyDown(close, { key: "Escape" });
  else fireEvent.click(close);
  await waitFor(() => expect(bell).toHaveFocus());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(api.update).not.toHaveBeenCalled();
});

it("discards the list when the signed-in account changes during the request", async () => {
  api.me.mockResolvedValueOnce({ id: note.user_id }).mockResolvedValueOnce({ id: other.user_id });
  render(sheet(note.user_id));
  await screen.findByRole("alert");
  expect(screen.queryByText(note.title)).not.toBeInTheDocument();
  expect(api.update).not.toHaveBeenCalled();
});

it.each([[Object.assign([], { partial: true })], [[{ ...note, failed: true }]], [[{ ...note, partial: true }]]])(
  "does not display an incomplete notification list or start navigation", async rows => {
    api.filter.mockResolvedValueOnce(rows);
    render(sheet(note.user_id));
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t load");
    expect(screen.queryByText(note.title)).toBeNull();
    expect(api.update).not.toHaveBeenCalled();
  }
);

it("rechecks the exact notification before following even a previously read link", async () => {
  const reminder = { ...note, action_route: "/Planner", is_read: true };
  api.filter.mockResolvedValueOnce([reminder]).mockResolvedValueOnce([{ ...reminder, partial: true }]);
  render(sheet(note.user_id));
  fireEvent.click(await screen.findByRole("button", { name: /Reading reminder/i }));
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t open");
  expect(screen.getByTestId("path")).not.toHaveTextContent("/Planner");
});

it("offers a fresh owner-scoped list request after a failure", async () => {
  api.filter.mockRejectedValueOnce(new Error("offline"));
  render(sheet(note.user_id));
  const retry = await screen.findByRole("button", { name: /Try again/i });
  expect(screen.queryByText("No notifications yet")).toBeNull();
  fireEvent.click(retry);
  expect(await screen.findByText(note.title)).toBeVisible();
  expect(api.filter).toHaveBeenCalledTimes(2);
  expect(api.filter).toHaveBeenLastCalledWith({ user_id: note.user_id }, "-sent_at", 50);
});

it("keeps the badge and current route on failed read, then follows the confirmed action", async () => {
  const reminder = { ...note, action_route: "/Planner" };
  api.filter.mockResolvedValue([reminder]);
  api.update.mockRejectedValueOnce(new Error("offline"));
  api.update.mockImplementationOnce(async (id, changes) => {
    const saved = { ...reminder, ...changes, id };
    api.filter.mockImplementation(async query => query.is_read === false ? [] : [saved]);
    return saved;
  });
  render(
    <MemoryRouter initialEntries={["/Today"]}>
      <NotificationBellButton userId={note.user_id} />
      <Path />
    </MemoryRouter>
  );
  const bell = await screen.findByRole("button", { name: /Notifications, 1 unread/i });
  fireEvent.click(bell);
  const row = await screen.findByRole("button", { name: /Reading reminder/i });
  fireEvent.click(row);
  await screen.findByRole("alert");
  expect(screen.getByTestId("path")).toHaveTextContent("/Today");
  expect(bell).toHaveAttribute("aria-label", "Notifications, 1 unread");
  expect(api.filter).toHaveBeenCalledTimes(3);
  fireEvent.click(row);
  await waitFor(() => expect(screen.getByTestId("path")).toHaveTextContent("/Planner"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(bell).toHaveAccessibleName("Notifications");
});

it.each(["rejection", "wrong owner", "unconfirmed status"])(
  "keeps the row retryable after a read %s and acknowledges only the confirmed retry",
  async failure => {
    const onRead = vi.fn();
    if (failure === "rejection") api.update.mockRejectedValueOnce(new Error("offline"));
    if (failure === "wrong owner") api.update.mockResolvedValueOnce({ ...note, user_id: other.user_id, is_read: true });
    if (failure === "unconfirmed status") api.update.mockResolvedValueOnce(note);
    render(sheet(note.user_id, onRead));
    const row = await screen.findByRole("button", { name: /Reading reminder/i });
    fireEvent.click(row);
    expect(await screen.findByRole("alert")).toHaveTextContent(/Try again/i);
    expect(row).toHaveAccessibleName(/Unread/i);
    expect(onRead).not.toHaveBeenCalled();
    fireEvent.click(row);
    await waitFor(() => expect(onRead).toHaveBeenCalledTimes(1));
    expect(row).not.toHaveAccessibleName(/Unread/i);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(api.update).toHaveBeenCalledTimes(2);
    expect(api.update).toHaveBeenLastCalledWith(note.id, {
      is_read: true,
      opened_at: expect.any(String),
    });
    fireEvent.click(row);
    expect(api.update).toHaveBeenCalledTimes(2);
  }
);

it("ignores an old account's late list even when the next list contains foreign rows", async () => {
  let resolveOld;
  api.filter.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }));
  api.filter.mockResolvedValue([other, note, { ...note, user_id: undefined, title: "Unknown owner" }]);
  const { rerender } = render(sheet(note.user_id));
  await waitFor(() => expect(api.filter).toHaveBeenCalledTimes(1));
  api.me.mockResolvedValue({ id: other.user_id });
  rerender(sheet(other.user_id));
  expect(await screen.findByText(other.title)).toBeVisible();
  await act(async () => resolveOld([note]));
  expect(screen.getByText(other.title)).toBeVisible();
  expect(screen.queryByText(note.title)).toBeNull();
  expect(screen.queryByText("Unknown owner")).toBeNull();
  expect(api.update).not.toHaveBeenCalled();
});

it("does not acknowledge or navigate when the account changes during a read", async () => {
  let resolveRead;
  api.update.mockReturnValueOnce(new Promise(resolve => { resolveRead = resolve; }));
  const reminder = { ...note, action_route: "/Planner" };
  api.filter.mockResolvedValueOnce([reminder]).mockResolvedValueOnce([reminder]).mockResolvedValue([other]);
  const onRead = vi.fn();
  const { rerender } = render(sheet(note.user_id, onRead));
  fireEvent.click(await screen.findByRole("button", { name: /Reading reminder/i }));
  fireEvent.click(screen.getByRole("button", { name: /Reading reminder/i }));
  await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
  api.me.mockResolvedValue({ id: other.user_id });
  rerender(sheet(other.user_id, onRead));
  expect(screen.queryByText(note.title)).toBeNull();
  await act(async () => resolveRead({ ...note, is_read: true }));
  expect(api.update).toHaveBeenCalledTimes(1);
  expect(onRead).not.toHaveBeenCalled();
  expect(screen.getByTestId("path")).toHaveTextContent("/Today");
});

it("keeps an unconfirmed read retryable and reconciles without posting twice", async () => {
  api.update.mockResolvedValueOnce({ ...note, is_read: true });
  render(sheet(note.user_id));
  const row = await screen.findByRole("button", { name: /Reading reminder/i });
  fireEvent.click(row);
  expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
  expect(row).toHaveAccessibleName(/Unread/);
  api.filter.mockResolvedValue([{ ...note, is_read: true }]);
  fireEvent.click(row);
  await waitFor(() => expect(row).not.toHaveAccessibleName(/Unread/));
  expect(api.update).toHaveBeenCalledTimes(1);
});

it("keeps a pending notification action from racing a second destination", async () => {
  const first = { ...note, action_route: "/Planner" };
  const second = { ...note, id: "second", title: "Other action", action_route: "/Today" };
  let resolveRead;
  api.filter.mockResolvedValueOnce([first, second]).mockResolvedValueOnce([first]);
  api.update.mockImplementationOnce(() => new Promise(resolve => { resolveRead = resolve; }));
  render(sheet(note.user_id));
  const row = await screen.findByRole("button", { name: /Reading reminder/ });
  fireEvent.click(row);
  fireEvent.click(screen.getByRole("button", { name: /Other action/ }));
  await waitFor(() => expect(resolveRead).toBeTypeOf("function"));
  api.filter.mockResolvedValue([{ ...first, is_read: true }]);
  await act(async () => resolveRead({ ...first, is_read: true }));
  expect(api.update).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId("path")).toHaveTextContent("/Planner");
});

it("never opens unsupported destinations or reveals waitlist addresses", async () => {
  api.filter.mockResolvedValue([
    { ...note, action_route: "/AdminMigrations" },
    { ...note, id: "waitlist", notification_type: "waitlist", body: "private@example.test" },
  ]);
  render(sheet(note.user_id));
  expect(await screen.findByText("This link is unavailable.")).toBeVisible();
  expect(screen.queryByText("private@example.test")).toBeNull();
  expect(screen.getByTestId("path")).toHaveTextContent("/Today");
});

it("opens Track for the older Today tracking notification", async () => {
  api.filter.mockResolvedValue([{ ...note, action_route: "/Today?tab=track", is_read: true }]);
  render(sheet(note.user_id));
  fireEvent.click(await screen.findByRole("button", { name: /Reading reminder/ }));
  await waitFor(() => expect(screen.getByTestId("path")).toHaveTextContent("/Track"));
  expect(api.update).not.toHaveBeenCalled();
});

it("marks the old DM link unavailable instead of silently opening Community home", async () => {
  api.filter.mockResolvedValue([{ ...note, action_route: "/Community?view=dm", is_read: true }]);
  render(sheet(note.user_id));
  expect(await screen.findByText("This link is unavailable.")).toBeVisible();
  expect(screen.getByRole("button", { name: /Reading reminder/ })).toBeDisabled();
  expect(screen.getByTestId("path")).toHaveTextContent("/Today");
});

it("rejects a changed notification before writing or following its old action", async () => {
  api.filter.mockResolvedValueOnce([{ ...note, action_route: "/Planner" }])
    .mockResolvedValueOnce([{ ...note, action_route: "/Today" }]);
  render(sheet(note.user_id));
  fireEvent.click(await screen.findByRole("button", { name: /Reading reminder/i }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
  expect(api.update).not.toHaveBeenCalled();
  expect(screen.getByTestId("path")).toHaveTextContent("/Today");
});
