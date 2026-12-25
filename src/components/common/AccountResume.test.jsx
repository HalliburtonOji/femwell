import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AccountResume from "./AccountResume";

const me = vi.hoisted(() => vi.fn());
vi.mock("@/api/base44Client", () => ({ base44: { auth: { me } } }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: "owner" } }) }));

const show = () => render(<AccountResume><button>Private draft</button></AccountResume>);
const restore = () => fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));

beforeEach(() => {
  me.mockReset().mockResolvedValue({ id: "owner" });
});

describe("account checks on return", () => {
  it("keeps the recovery panel outside a sheet’s hidden root and restores pointer input", async () => {
    me.mockRejectedValueOnce(new Error("offline"));
    const { container } = show();
    container.setAttribute("aria-hidden", "true");
    document.body.style.pointerEvents = "none";
    try {
      restore();
      const retry = await screen.findByRole("button", { name: "Try again" });
      expect(retry.closest("[aria-hidden=true]")).toBeNull();
      expect(retry.closest("dialog")).toHaveStyle({ pointerEvents: "auto" });
      expect(container).toHaveStyle({ visibility: "hidden" });
      fireEvent.click(retry);
      await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    } finally {
      document.body.style.pointerEvents = "";
    }
  });

  it("conceals drafts before the page is cached and checks once on return", async () => {
    show();
    const draft = screen.getByText("Private draft");
    fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
    expect(draft.closest("[inert]")).toHaveStyle({ visibility: "hidden" });
    expect(me).not.toHaveBeenCalled();
    restore();
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(draft).toBeVisible());
    expect(me).toHaveBeenCalledExactlyOnceWith({ fresh: true });
    expect(screen.getByText("Private draft")).toBe(draft);
  });

  it.each([{ failed: true }, { partial: true }, { ok: false }, { error: "unavailable" }])(
    "blocks a failed account response even with a matching ID and allows retry", async flags => {
      me.mockResolvedValueOnce({ id: "owner", ...flags });
      show();
      restore();
      expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t verify");
      expect(screen.getByText("Private draft")).not.toBeVisible();
      fireEvent.click(screen.getByText("Try again"));
      await screen.findByRole("button", { name: "Private draft" });
      expect(me).toHaveBeenCalledTimes(2);
    },
  );

  it("never restores a prior account after a mismatch, even on later returns", async () => {
    me.mockResolvedValueOnce({ id: "other" });
    show();
    restore();
    expect(await screen.findByRole("alert")).toHaveTextContent("account has changed");
    fireEvent(window, new PageTransitionEvent("pagehide", { persisted: true }));
    restore();
    expect(screen.queryByText("Private draft")).toBeNull();
    expect(me).toHaveBeenCalledOnce();
  });

  it("ignores a late account response after another tab changes the sign-in", async () => {
    let finish;
    me.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    show();
    restore();
    fireEvent(window, new StorageEvent("storage", { key: "base44_access_token" }));
    await act(async () => finish({ id: "owner" }));
    expect(screen.getByRole("alert")).toHaveTextContent("account has changed");
    expect(screen.queryByText("Private draft")).toBeNull();
  });
});
