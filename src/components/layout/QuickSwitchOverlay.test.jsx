import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { pageScrollY, useScrollLock } from "@/utils/useScrollLock";
import QuickSwitchOverlay from "./QuickSwitchOverlay";

vi.mock("@/lib/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn() },
    entities: {
      UserProfile: { filter: vi.fn() }, UserPrograms: { filter: vi.fn() },
      Programs: { list: vi.fn() }, ContentItems: { list: vi.fn() },
    },
  },
}));

const originalShow = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  localStorage.clear();
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  useAuth.mockReturnValue({ user: { id: "account" } });
  base44.auth.me.mockResolvedValue({ id: "account" });
  base44.entities.UserProfile.filter.mockResolvedValue([]);
  base44.entities.UserPrograms.filter.mockResolvedValue([]);
  base44.entities.Programs.list.mockResolvedValue([]);
  base44.entities.ContentItems.list.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  HTMLDialogElement.prototype.showModal = originalShow;
  HTMLDialogElement.prototype.close = originalClose;
  vi.restoreAllMocks();
});

it("reads shortcuts only after opening and retains the owner’s exact programme and reset", async () => {
  localStorage.setItem("quick_switch_recent_pages", JSON.stringify(["Journal"]));
  base44.entities.UserPrograms.filter.mockResolvedValue([{ user_id: "account", program_id: "p", status: "active", current_day: 3 }]);
  base44.entities.Programs.list.mockResolvedValue([{ id: "p", program_key: "a&b" }]);
  base44.entities.ContentItems.list.mockResolvedValue([{ content_type: "BREATHWORK", content_key: "reset&play", duration_minutes: 2 }]);
  render(<MemoryRouter><QuickSwitchOverlay currentPageName="Today" /></MemoryRouter>);
  expect(base44.auth.me).not.toHaveBeenCalled();
  const opener = screen.getByRole("button", { name: "Open Quick Switch" });
  fireEvent.click(opener);
  expect(await screen.findByRole("link", { name: "Day 3" })).toHaveAttribute("href", "/ProgramDay?key=a%26b&day=3");
  expect(screen.getByRole("link", { name: "A short reset" })).toHaveAttribute("href", "/ContentPlayer?key=reset%26play");
  expect(screen.queryByRole("link", { name: "Journal" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close Quick Switch" }));
  expect(opener).toHaveFocus();
});

it("does not offer a private shortcut when the account changes", async () => {
  base44.auth.me.mockResolvedValueOnce({ id: "account" }).mockResolvedValue({ id: "other" });
  base44.entities.UserProfile.filter.mockResolvedValue([{ user_id: "account", ai_assistant_name: "Private name" }]);
  render(<MemoryRouter><QuickSwitchOverlay currentPageName="Today" /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Open Quick Switch" }));
  await screen.findByRole("alert");
  expect(screen.queryByText("Private name")).toBeNull();
  expect(screen.getByRole("link", { name: "Continue Program" })).toHaveAttribute("href", "/ProgramsHub");
});

it("retains the actual page offset until the last overlay closes", async () => {
  const scroll = window.scrollTo;
  const oldOffset = window.scrollY;
  const setOffset = value => Object.defineProperty(window, "scrollY", { configurable: true, value });
  function Locks({ first, second }) {
    useScrollLock(first);
    useScrollLock(second);
    return null;
  }
  setOffset(350);
  const view = render(<Locks first second={false} />);
  setOffset(0);
  expect(pageScrollY()).toBe(350);
  view.rerender(<Locks first second />);
  view.rerender(<Locks first={false} second />);
  expect(pageScrollY()).toBe(350);
  expect(scroll).not.toHaveBeenCalled();
  view.unmount();
  await waitFor(() => expect(scroll).toHaveBeenCalledWith(0, 350));
  setOffset(oldOffset);
});
