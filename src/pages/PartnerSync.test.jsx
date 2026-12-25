import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import PartnerSync from "./PartnerSync";
import Partner from "./Partner";

const api = vi.hoisted(() => ({
  auth: { me: vi.fn() },
  functions: { invoke: vi.fn() },
  entities: { UserProfile: { filter: vi.fn(), update: vi.fn() }, DailyCheckins: { filter: vi.fn() } },
}));
const owner = vi.hoisted(() => ({ id: "owner" }));
vi.mock("@/api/base44Client", () => ({ base44: api }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: owner, isAuthenticated: true }) }));

const profile = {
  id: "profile", user_id: owner.id, partner_share_code: "ABC123", life_stage: "menopause",
  partner_sharing_settings: { show_phase: false, show_mood_energy: false, show_tips: true },
};
const profiles = api.entities.UserProfile;
const checkins = api.entities.DailyCheckins;
const write = vi.fn();
const share = vi.fn();
const sync = () => render(<MemoryRouter initialEntries={["/PartnerSync"]}><PartnerSync /></MemoryRouter>);
const publicView = (code = "ABC123") => render(
  <MemoryRouter initialEntries={["/partner?code=" + code]}><Partner /></MemoryRouter>,
);
const button = name => screen.getByRole("button", { name });
const open = async () => {
  sync();
  await screen.findByText("Copy link");
};

beforeEach(() => {
  vi.resetAllMocks();
  api.auth.me.mockResolvedValue(owner);
  profiles.filter.mockResolvedValue([profile]);
  checkins.filter.mockResolvedValue([]);
  vi.stubGlobal("navigator", { clipboard: { writeText: write }, share });
});
afterEach(() => vi.unstubAllGlobals());

describe("Partner Sync", () => {
  it("offers the token route without writing a code or enabling sharing", async () => {
    profiles.filter.mockResolvedValue([{ id: "profile", user_id: owner.id }]);
    sync();
    await screen.findByText("Share what you choose");
    expect(screen.getByRole("link", { name: "Manage partner links" })).toHaveAttribute("href", "/PartnerSettings");
    expect(profiles.update).not.toHaveBeenCalled();
    expect(screen.queryByText("Copy link")).toBeNull();
  });

  it("finds the unique existing code despite an empty profile and never fills missing flags", async () => {
    profiles.filter.mockResolvedValue([
      { id: "empty", user_id: owner.id },
      { ...profile, partner_sharing_settings: { show_phase: false } },
    ]);
    sync();
    expect(await screen.findByRole("switch")).toHaveAttribute("aria-checked", "false");
    expect(button("Hide Support tips")).toBeVisible();
    expect(screen.queryByText("Copy link")).toBeNull();
    expect(profiles.update).not.toHaveBeenCalled();
  });

  it("does not expose a link or write if the account changes", async () => {
    await open();
    api.auth.me.mockResolvedValueOnce(owner).mockResolvedValueOnce({ id: "other" });
    fireEvent.click(button("Copy link"));
    await screen.findByRole("alert");
    expect(write).not.toHaveBeenCalled();
    expect(screen.queryByText(/ABC123/)).toBeNull();
    expect(profiles.update).not.toHaveBeenCalled();
  });

  it("changes only the chosen setting after matching receipt and readback", async () => {
    await open();
    const updated = { ...profile, partner_sharing_settings: { ...profile.partner_sharing_settings, show_tips: false } };
    profiles.update.mockResolvedValue(updated);
    profiles.filter.mockResolvedValueOnce([profile]).mockResolvedValueOnce([updated]);
    fireEvent.click(screen.getByRole("switch", { name: "Support tips" }));
    expect(await screen.findByText("Sharing choices saved.")).toBeVisible();
    expect(profiles.update).toHaveBeenCalledWith(profile.id, { partner_sharing_settings: updated.partner_sharing_settings });
    expect(screen.getByRole("switch", { name: "Support tips" })).toHaveAttribute("aria-checked", "false");
  });

  it("requires a retry when the update is acknowledged but the old settings remain", async () => {
    await open();
    profiles.update.mockResolvedValue({ ...profile, partner_sharing_settings: { ...profile.partner_sharing_settings, show_tips: false } });
    fireEvent.click(screen.getByRole("switch", { name: "Support tips" }));
    await screen.findByRole("alert");
    expect(screen.queryByText("Sharing choices saved.")).toBeNull();
    fireEvent.click(button("Try again"));
    expect(await screen.findByRole("switch", { name: "Support tips" })).toHaveAttribute("aria-checked", "true");
    expect(profiles.update).toHaveBeenCalledTimes(1);
  });

  it("does not copy after native share cancellation", async () => {
    await open();
    share.mockRejectedValue({ name: "AbortError" });
    fireEvent.click(button("Share"));
    await waitFor(() => expect(share).toHaveBeenCalled());
    await waitFor(() => expect(button("Share")).toBeEnabled());
    expect(write).not.toHaveBeenCalled();
    fireEvent.click(button("Copy link"));
    await screen.findByText("Link copied.");
    expect(write).toHaveBeenCalledWith(window.location.origin + "/partner?code=ABC123");
  });

  it("previews the public choices, omitting hidden mood and cycle details", async () => {
    await open();
    fireEvent.click(button("Preview partner view"));
    await screen.findByRole("dialog");
    expect(screen.getByText("Ways to show up")).toBeVisible();
    expect(screen.queryByText(/menopause/i)).toBeNull();
    expect(checkins.filter).not.toHaveBeenCalled();
    fireEvent.click(button("Close preview"));
    await waitFor(() => expect(button("Preview partner view")).toHaveFocus());
  });
});

describe("Legacy public partner link", () => {
  const invoke = api.functions.invoke;
  const success = data => ({ data: { success: true, data } });
  const snapshot = { settings: profile.partner_sharing_settings, mood: null, energy: null, phase: null };

  it.each(["", "bad", "ABC123&code=XYZ123"])("rejects invalid or ambiguous code %s before reading", code => {
    publicView(code);
    expect(screen.getByRole("alert")).toBeVisible();
    expect(invoke).not.toHaveBeenCalled();
  });

  it.each([
    { data: { error: "private" } },
    success(null),
    success({ settings: { show_mood_energy: true } }),
    success({ settings: { ...snapshot.settings, show_phase: "false" } }),
  ])("withholds incomplete or failed projections", async result => {
    invoke.mockResolvedValue(result);
    publicView();
    await screen.findByRole("alert");
    expect(profiles.filter).not.toHaveBeenCalled();
    expect(checkins.filter).not.toHaveBeenCalled();
    expect(screen.queryByText("Ways to show up")).toBeNull();
  });

  it("reads only the service projection and ignores any hidden values", async () => {
    invoke.mockResolvedValue(success({ ...snapshot, phase: "menopause", mood: 5, energy: 5 }));
    publicView();
    await screen.findByText("Ways to show up");
    expect(screen.queryByText(/menopause|bright|peak/i)).toBeNull();
    expect(invoke).toHaveBeenCalledWith("getPartnerView", {
      partner_share_code: "ABC123", date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
    expect(profiles.filter).not.toHaveBeenCalled();
    expect(checkins.filter).not.toHaveBeenCalled();
  });

  it("recovers from a failed read and shows only the permitted fields", async () => {
    invoke.mockRejectedValueOnce(new Error("Offline")).mockResolvedValue(success({
      ...snapshot, settings: { ...snapshot.settings, show_mood_energy: true }, mood: 5, energy: 3,
    }));
    publicView();
    await screen.findByRole("alert");
    expect(screen.queryByText("bright")).toBeNull();
    fireEvent.click(button("Try again"));
    await screen.findByText("bright");
    expect(screen.getByText("steady")).toBeVisible();
    expect(checkins.filter).not.toHaveBeenCalled();
  });

  it("ignores results after navigating away", async () => {
    let finish;
    invoke.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const view = publicView();
    await waitFor(() => expect(invoke).toHaveBeenCalled());
    view.unmount();
    await act(async () => finish(success(snapshot)));
    expect(profiles.filter).not.toHaveBeenCalled();
    expect(checkins.filter).not.toHaveBeenCalled();
  });
});
