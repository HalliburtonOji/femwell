import React, { useRef, useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { base44 } from "@/api/base44Client";
import MenuSheet from "./MenuSheet";
import MobileBottomNav from "./MobileBottomNav";

vi.mock("@/api/base44Client", () => ({ base44: { auth: { logout: vi.fn(), me: vi.fn() } } }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: "owner" } }) }));
vi.mock("@/utils/useScrollLock", () => ({ useScrollLock: vi.fn() }));

function MenuHost() {
  const [open, setOpen] = useState(false);
  const opener = useRef(null);
  const { pathname } = useLocation();
  return (
    <>
      <button ref={opener} onClick={() => setOpen(true)}>Open menu</button>
      <output data-testid="path">{pathname}</output>
      <MenuSheet open={open} onClose={() => setOpen(false)} returnFocusRef={opener} />
    </>
  );
}

function renderMenu() {
  render(<MemoryRouter initialEntries={["/Journal"]}><MenuHost /></MemoryRouter>);
  return screen.getByRole("button", { name: "Open menu" });
}

function press(key, shiftKey = false) {
  return fireEvent.keyDown(document.activeElement, { key, shiftKey });
}

describe("Menu sheet", () => {
  it("restores the opener after a search field unmounts on Back", async () => {
    function Shell() {
      const navigate = useNavigate();
      const { pathname } = useLocation();
      return <>
        <MobileBottomNav currentPageName={pathname.slice(1)} />
        {pathname === "/Search" && <input aria-label="Search query" autoFocus onKeyDown={() => navigate(-1)} />}
      </>;
    }
    render(<MemoryRouter initialEntries={["/Deals"]}><Shell /></MemoryRouter>);
    const opener = screen.getByRole("button", { name: "Open menu" });
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const search = screen.getByRole("textbox", { name: "Search query" });
    expect(search).toHaveFocus();
    fireEvent.keyDown(search, { key: "Escape" });
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("does not sign out an account that changed while confirmation was open", async () => {
    base44.auth.me.mockResolvedValueOnce({ id: "different" });
    fireEvent.click(renderMenu());
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, sign out" }));
    await screen.findByRole("alert");
    expect(base44.auth.logout).not.toHaveBeenCalled();
  });

  it("cancels a pending account check on exit", async () => {
    let release;
    base44.auth.me.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    fireEvent.click(renderMenu());
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, sign out" }));
    await waitFor(() => expect(release).toBeTypeOf("function"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => release({ id: "owner" }));
    expect(base44.auth.logout).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Sign out" })).toHaveFocus();
  });
  it("toggles on a second tap, shields page and player controls and releases them on route changes", () => {
    function Shell() {
      const navigate = useNavigate();
      const { pathname } = useLocation();
      return <>
        <main><button onClick={() => navigate(-1)}>Back</button></main>
        <div aria-label="Podcast mini player"><button>Play</button></div>
        <MobileBottomNav currentPageName={pathname.slice(1)} />
        <output data-testid="page">{pathname}</output>
      </>;
    }
    render(<MemoryRouter initialEntries={["/Profile", "/Today"]}><Shell /></MemoryRouter>);
    const opener = screen.getByRole("button", { name: "Open menu" });
    const back = screen.getByRole("button", { name: "Back" });
    const main = screen.getByRole("main");
    const player = screen.getByLabelText("Podcast mini player");
    fireEvent.click(opener);
    expect(main.inert).toBe(true);
    expect(player.inert).toBe(true);
    expect(opener.closest("nav").inert).not.toBe(true);
    fireEvent.click(opener);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(main.inert).toBe(false);
    fireEvent.click(opener);
    fireEvent.click(back);
    expect(screen.getByTestId("page")).toHaveTextContent("/Profile");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(player.inert).toBe(false);
  });

  it("lets a backdrop tap dismiss the menu", () => {
    const opener = renderMenu();
    fireEvent.click(opener);
    const backdrop = screen.getByRole("presentation");
    expect(backdrop.inert).not.toBe(true);
    fireEvent.click(backdrop);
    expect(opener).toHaveFocus();
  });
  it("leaves focus and keyboard navigation alone while closed", () => {
    const { rerender } = render(<MemoryRouter><button>Continue writing</button></MemoryRouter>);
    const writing = screen.getByRole("button", { name: "Continue writing" });
    writing.focus();
    rerender(
      <MemoryRouter>
        <button>Continue writing</button>
        <MenuHost />
      </MemoryRouter>
    );
    expect(writing).toHaveFocus();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(press("Tab")).toBe(true);
    expect(press("Escape")).toBe(true);
  });

  it("wraps Tab in both directions and restores focus on Escape", () => {
    const opener = renderMenu();
    fireEvent.click(opener);
    const first = screen.getByRole("button", { name: /Log today/i });
    const last = screen.getByRole("button", { name: "Sign out" });
    expect(first).toHaveFocus();
    expect(press("Tab", true)).toBe(false);
    expect(last).toHaveFocus();
    expect(press("Tab")).toBe(false);
    expect(first).toHaveFocus();
    press("Escape");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(press("Tab")).toBe(true);
  });

  it.each(["Cancel", "Escape"])("returns to Sign out after %s during confirmation", action => {
    fireEvent.click(renderMenu());
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel).toHaveFocus();
    if (action === "Escape") press("Escape");
    else fireEvent.click(cancel);
    expect(screen.getByRole("dialog", { name: "Menu" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toHaveFocus();
    expect(base44.auth.logout).not.toHaveBeenCalled();
  });

  it.each([
    [/Log today/i, "fw_open_calendar"],
    [/Ask Jess/i, "fw_open_assistant"],
  ])("hands %s to the existing overlay with the menu trigger as its opener", (name, event) => {
    const opener = renderMenu();
    const handoff = vi.fn(() => document.activeElement);
    window.addEventListener(event, handoff);
    try {
      fireEvent.click(opener);
      fireEvent.click(screen.getByRole("button", { name }));
      expect(handoff).toHaveBeenCalledTimes(1);
      expect(handoff).toHaveReturnedWith(opener);
      if (event === "fw_open_calendar") expect(handoff.mock.calls[0][0].detail).toEqual({ logToday: true });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.getByTestId("path").textContent).toBe("/Journal");
    } finally {
      window.removeEventListener(event, handoff);
    }
  });

  it("opens Search without launching the calendar or Jess", () => {
    const openOverlay = vi.fn();
    window.addEventListener("fw_open_calendar", openOverlay);
    window.addEventListener("fw_open_assistant", openOverlay);
    try {
      fireEvent.click(renderMenu());
      const menu = screen.getByRole("dialog", { name: "Menu" });
      const search = screen.getByRole("button", { name: "Search" });
      expect(menu).toContainElement(search);
      fireEvent.click(search);
      expect(screen.getByTestId("path").textContent).toBe("/Search");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(openOverlay).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("fw_open_calendar", openOverlay);
      window.removeEventListener("fw_open_assistant", openOverlay);
    }
  });

  it.each([
    ["Explore", "/Explore"],
    [/Log a meal/i, "/Nutrition"],
    ["Health", "/Health"],
    ["Programs", "/ProgramsHub"],
    [/Your house/i, "/HouseWorldDemo"],
    ["Care Bridge", "/DoctorExport"],
    ["Partner Sync", "/PartnerSettings"],
  ])("opens %s at %s and closes the sheet", (name, path) => {
    fireEvent.click(renderMenu());
    fireEvent.click(screen.getByRole("button", { name }));
    expect(screen.getByTestId("path").textContent).toBe(path);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
