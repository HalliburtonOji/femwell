import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { format } from "date-fns";
import ProfileClipboardDemo from "./ProfileClipboardDemo";

const api = vi.hoisted(() => ({
  viewer: "owner",
  auth: { me: vi.fn() },
  entities: {
    UserProfile: { filter: vi.fn(), update: vi.fn() },
    UserPreferences: { filter: vi.fn(), update: vi.fn() },
    DailyCheckins: { filter: vi.fn() },
  },
}));
vi.mock("@/api/base44Client", () => ({ base44: api }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: api.viewer } }) }));
vi.mock("@/components/profile/ProfileBloomprint", () => ({ default: () => null }));
vi.mock("@/components/brand/flora", async original => ({
  ...await original(), CardFrame: () => null, CardCorner: () => null,
  FlowerGlyph: () => null, Butterfly: () => null, RichBloomV2: () => null,
}));
vi.mock("@/components/brand/floraLibrary", () => ({ SpeciesBloom: () => null }));

let profile;
let prefs;
const today = format(new Date(), "yyyy-MM-dd");
const page = (routeActive = true) => <MemoryRouter><ProfileClipboardDemo routeActive={routeActive} /></MemoryRouter>;
const show = () => render(page());
const button = name => screen.getByRole("button", { name });

beforeEach(() => {
  vi.resetAllMocks();
  api.viewer = "owner";
  localStorage.clear();
  profile = { id: "primary", user_id: "owner", display_name: "Flo", life_stage: "reproductive", location_city: "Bath" };
  prefs = { id: "prefs", user_id: "owner", coach_tone: "gentle" };
  api.auth.me.mockResolvedValue({ id: "owner" });
  api.entities.UserProfile.filter.mockImplementation(async () => [
    { id: "other", user_id: "wrong", display_name: "Someone else", last_period_start_date: today },
    { id: "unused", user_id: "owner" }, profile,
  ]);
  api.entities.UserPreferences.filter.mockImplementation(async () => [prefs]);
  api.entities.DailyCheckins.filter.mockResolvedValue([{ id: "check", user_id: "owner", date: today, mood: 4 }]);
  api.entities.UserProfile.update.mockImplementation(async (_, patch) => { profile = { ...profile, ...patch }; });
  api.entities.UserPreferences.update.mockImplementation(async (_, patch) => { prefs = { ...prefs, ...patch }; });
});

describe("Profile owned edits and returns", () => {
  it("hides an open edit during account verification and restores the same owner’s unsaved field", async () => {
    const view = show();
    fireEvent.click(await screen.findByRole("button", { name: /City.*Bath/i }));
    fireEvent.change(screen.getByRole("textbox", { name: "Your city" }), { target: { value: "Leeds" } });
    let finish;
    api.entities.UserProfile.filter.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    act(() => window.dispatchEvent(new CustomEvent("fw_account_resumed", { detail: { owner: "owner" } })));
    await waitFor(() => expect(finish).toBeTypeOf("function"));
    expect(screen.queryByRole("textbox", { name: "Your city" })).toBeNull();
    await act(async () => finish([profile]));
    expect(await screen.findByRole("textbox", { name: "Your city" })).toHaveValue("Leeds");
    api.viewer = "another";
    api.auth.me.mockResolvedValue({ id: "another" });
    api.entities.UserProfile.filter.mockResolvedValue([{ ...profile, id: "another-profile", user_id: "another" }]);
    view.rerender(page());
    expect(screen.queryByRole("textbox", { name: "Your city" })).toBeNull();
    expect(api.entities.UserProfile.update).not.toHaveBeenCalled();
  });

  it.each(["SkinHair", "Deals", "Events"])("returns focus from %s after fresh verification", async destination => {
    function WarmProfile() {
      const { pathname } = useLocation();
      const navigate = useNavigate();
      return <>
        <ProfileClipboardDemo routeActive={pathname === "/Profile"} />
        {pathname !== "/Profile" && <button onClick={() => navigate(-1)}>Back from {pathname}</button>}
      </>;
    }
    render(<MemoryRouter initialEntries={["/Profile"]}><WarmProfile /></MemoryRouter>);
    await screen.findByRole("button", { name: /City.*Bath/i });
    const opener = screen.getAllByRole("link").find(link => link.pathname === "/" + destination);
    fireEvent.click(opener);
    const back = button("Back from /" + destination);
    let resolve;
    api.auth.me.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    fireEvent.click(back);
    expect(opener.closest("[inert]")).toBeTruthy();
    expect(opener).not.toHaveFocus();
    await act(async () => resolve({ id: "owner" }));
    await waitFor(() => expect(opener).toHaveFocus());
    expect(api.entities.UserProfile.filter).toHaveBeenCalledTimes(1);
  });

  it("joins the startup read once and refreshes only after a verified cached return", async () => {
    const startupProfiles = vi.fn().mockResolvedValue([profile]);
    render(<MemoryRouter><ProfileClipboardDemo startupProfiles={startupProfiles} /></MemoryRouter>);
    await screen.findByRole("button", { name: /City.*Bath/i });
    expect(startupProfiles).toHaveBeenCalledOnce();
    expect(api.entities.UserProfile.filter).not.toHaveBeenCalled();

    profile = { ...profile, location_city: "York" };
    act(() => window.dispatchEvent(new CustomEvent("fw_account_resumed", { detail: { owner: "other" } })));
    expect(api.entities.UserProfile.filter).not.toHaveBeenCalled();
    act(() => window.dispatchEvent(new CustomEvent("fw_account_resumed", { detail: { owner: "owner" } })));
    await screen.findByRole("button", { name: /City.*York/i });
    expect(api.entities.UserProfile.filter).toHaveBeenCalledOnce();
    expect(api.auth.me).toHaveBeenLastCalledWith({ fresh: true });
    expect(startupProfiles).toHaveBeenCalledOnce();
  });

  it("offers the Settings deletion review alongside support and restores the exact opener after Back", async () => {
    function ProfileJourney() {
      const location = useLocation();
      const navigate = useNavigate();
      return <>
        <ProfileClipboardDemo routeActive={location.pathname === "/Profile"} />
        {location.pathname === "/Settings" && <button onClick={() => navigate(-1)}>
          {location.state?.fromProfile && location.search + location.hash}
        </button>}
      </>;
    }
    render(<MemoryRouter initialEntries={["/Profile"]}><ProfileJourney /></MemoryRouter>);
    const opener = await screen.findByRole("button", { name: /Delete my data/i });
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "Delete my data" });
    expect(within(dialog).getByRole("link", { name: "Write to support" })).toHaveAttribute(
      "href", "mailto:support@femwells.com?subject=FemWell%20data%20deletion%20request");
    fireEvent.click(within(dialog).getByRole("link", { name: "Review deletion options" }));
    fireEvent.click(await screen.findByRole("button", { name: "?section=privacy#account-deletion" }));
    await waitFor(() => expect(opener).toHaveFocus());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.entities.UserProfile.update).not.toHaveBeenCalled();
  });

  it("opens the profile while tone preferences are pending, then enables verified choices", async () => {
    let finish;
    api.entities.UserPreferences.filter.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    show();
    await screen.findByRole("button", { name: /City.*Bath/i });
    expect(button(/^Tone/i)).toBeDisabled();
    await act(async () => finish([prefs]));
    expect(button(/^Tone/i)).toHaveTextContent("Gentle");
    expect(button(/^Tone/i)).toBeEnabled();
  });

  it("only retries the preference read after a failed tone lookup", async () => {
    api.entities.UserPreferences.filter.mockRejectedValueOnce(new Error("Offline"));
    show();
    const unavailable = await screen.findByRole("button", { name: /Tone.*Unavailable/i });
    fireEvent.click(unavailable);
    await screen.findByRole("button", { name: /Tone.*Gentle/i });
    expect(api.entities.UserProfile.filter).toHaveBeenCalledTimes(1);
    expect(api.entities.UserPreferences.filter).toHaveBeenCalledTimes(2);
  });

  it("only starts account reads for an owner who visits the profile", async () => {
    const view = render(page(false));
    expect(api.auth.me).not.toHaveBeenCalled();
    view.rerender(page());
    await screen.findByText("4/5");
    view.rerender(page(false));
    api.auth.me.mockClear();
    api.viewer = "other";
    view.rerender(page(false));
    expect(screen.queryByText("Bath")).toBeNull();
    expect(api.auth.me).not.toHaveBeenCalled();
  });

  it("shows account details while the summary is pending and rejects a changed owner", async () => {
    let finish;
    api.entities.DailyCheckins.filter.mockReturnValue(new Promise(done => { finish = done; }));
    show();
    await screen.findByRole("button", { name: /City.*Bath/i });
    expect(screen.getByText("Opening your check-ins…")).toBeVisible();
    api.auth.me.mockResolvedValue({ id: "different" });
    await act(async () => finish([{ id: "check", user_id: "owner", date: today, mood: 4 }]));
    expect(await screen.findByRole("alert")).toHaveTextContent("profile couldn’t open");
    expect(screen.queryByText("Bath")).toBeNull();
  });

  it("refreshes the cycle after a confirmed change while the warm page was hidden", async () => {
    const view = show();
    await screen.findByRole("button", { name: /City.*Bath/i });
    view.rerender(page(false));
    profile = { ...profile, cycle_avg_length: 30, period_length: 6, last_period_start_date: today };
    act(() => window.dispatchEvent(new Event("femwell:profile-updated")));
    view.rerender(page());
    expect(await screen.findByText("Day 1")).toBeVisible();
    expect(api.entities.UserProfile.filter).toHaveBeenCalledTimes(2);
    expect(api.auth.me).toHaveBeenLastCalledWith({ fresh: true });
  });

  it("keeps warm returns hidden until a fresh owner check, then restores the same controls", async () => {
    const view = show();
    const city = await screen.findByRole("button", { name: /City.*Bath/i });
    view.rerender(page(false));
    let resolve;
    api.auth.me.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    view.rerender(page());
    expect(city.closest("[inert]")).toHaveStyle({ visibility: "hidden" });
    expect(screen.queryByRole("button", { name: /City.*Bath/i })).toBeNull();
    await act(async () => resolve({ id: "owner" }));
    expect(button(/City.*Bath/i)).toBe(city);
    expect(api.entities.UserProfile.filter).toHaveBeenCalledTimes(1);
  });

  it("removes the old profile if a warm return discovers another account", async () => {
    const view = show();
    await screen.findByRole("button", { name: /City.*Bath/i });
    view.rerender(page(false));
    api.auth.me.mockResolvedValue({ id: "different" });
    view.rerender(page());
    expect(await screen.findByRole("alert")).toHaveTextContent("profile couldn’t open");
    expect(screen.queryByText("Bath")).toBeNull();
    fireEvent.click(button("Try again"));
    expect(await screen.findByRole("alert")).toHaveTextContent("profile couldn’t open");
    expect(api.entities.UserProfile.filter).toHaveBeenCalledTimes(1);
  });

  it("rejects a changed owner while the first profile read is in flight", async () => {
    api.auth.me.mockResolvedValueOnce({ id: "owner" }).mockResolvedValueOnce({ id: "different" });
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("profile couldn’t open");
    expect(screen.queryByText("Bath")).toBeNull();
  });

  it("retries only a failed summary and keeps the profile available", async () => {
    api.entities.DailyCheckins.filter.mockRejectedValueOnce(new Error("Offline"));
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("check-ins");
    expect(screen.queryByText("A clear page. Check in when you want to.")).toBeNull();
    fireEvent.click(button("Try again"));
    expect(await screen.findByText("4/5")).toBeVisible();
    expect(api.entities.UserProfile.filter).toHaveBeenCalledTimes(1);
    expect(api.entities.DailyCheckins.filter).toHaveBeenLastCalledWith(
      { user_id: "owner", date: { $gte: expect.any(String), $lte: today } }, "-date", 100, 0);
  });

  it("keeps a draft after an unconfirmed save and returns to the same city control after retry", async () => {
    api.entities.UserProfile.update.mockResolvedValueOnce({ id: "primary" });
    show();
    const city = await screen.findByRole("button", { name: /City.*Bath/i });
    city.focus();
    fireEvent.click(city);
    const dialog = screen.getByRole("dialog", { name: "Your city" });
    const input = within(dialog).getByRole("textbox");
    fireEvent.change(input, { target: { value: "York" } });
    fireEvent.click(button("Save"));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("still here");
    expect(input).toHaveValue("York");
    fireEvent.click(button("Save"));
    await waitFor(() => expect(city).toHaveFocus());
    expect(city).toHaveTextContent("York");
    expect(api.entities.UserProfile.update).toHaveBeenCalledWith("primary", { location_city: "York" });
  });

  it("mirrors only supported coach tones and never writes a development stage override", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: /Tone/i }));
    fireEvent.click(button(/Clinical/i));
    await waitFor(() => expect(button(/^Tone/i)).toHaveTextContent("Clinical"));
    expect(api.entities.UserPreferences.update).not.toHaveBeenCalled();
    fireEvent.click(button(/^Tone/i));
    fireEvent.click(button(/Straight talk/i));
    await waitFor(() => expect(prefs.coach_tone).toBe("straight"));
    expect(profile.tone_preference).toBe("straight");
    fireEvent.click(button(/Your Femwell stage/i));
    fireEvent.click(button(/Postpartum/i));
    fireEvent.click(button("Save change"));
    await waitFor(() => expect(profile.life_stage).toBe("postpartum"));
    expect(localStorage.getItem("femwell_dev_life_stage")).toBeNull();
  });
});
