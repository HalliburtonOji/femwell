import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Onboarding from "./Onboarding";

const api = vi.hoisted(() => ({
  auth: { me: vi.fn() },
  entities: { UserProfile: {}, PregnancyProfile: {}, MenopauseProfile: {} },
}));
const owner = { id: "owner", email: "owner@example.invalid" };
vi.mock("@/api/base44Client", () => ({ base44: api }));
vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ user: { id: "owner" }, isAuthenticated: true }),
}));
vi.mock("../components/guide/GuideVoiceMode", () => ({ default: () => null }));

const rows = {};
const profiles = api.entities.UserProfile;
const pregnancies = api.entities.PregnancyProfile;
const menopause = api.entities.MenopauseProfile;
const button = name => screen.getByRole("button", { name });
const tap = name => fireEvent.click(button(name));

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  api.auth.me.mockResolvedValue(owner);
  for (const [name, table] of Object.entries(api.entities)) {
    rows[name] = [];
    table.filter = vi.fn(async () => rows[name].map(row => ({ ...row })));
    table.create = vi.fn(async patch => {
      const row = { ...patch, id: name + "-1" };
      rows[name].push(row);
      return row;
    });
    table.update = vi.fn(async (id, patch) => {
      const row = rows[name].find(value => value.id === id);
      Object.assign(row, patch);
      return { ...row };
    });
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderRoute(query = "?mode=signup") {
  const router = createMemoryRouter([
    { path: "/Onboarding", element: <Onboarding /> },
    { path: "/Today", element: <h1>Today</h1> },
  ], { initialEntries: ["/Onboarding" + query] });
  render(<RouterProvider router={router} />);
  return router;
}

async function openCycle(query) {
  const router = renderRoute(query);
  fireEvent.click(await screen.findByText("Get started"));
  return router;
}

async function chooseBasics() {
  fireEvent.change(screen.getByLabelText("First day of your last period"), { target: { value: "2026-01-02" } });
  tap("Continue");
  await screen.findByText("What should we call you?");
}

function reachStage() {
  tap("Continue");
  tap("Calm");
  tap("Continue");
  tap("Continue");
  tap("Food");
  tap("Continue");
  tap("Continue");
}

function reachFinish() {
  tap("Continue");
  tap("None of the above");
  tap("Continue");
  tap("Continue");
  tap("Continue");
  tap("Skip");
  tap(/Open FemWell/);
}

describe("Onboarding receipts", () => {
  it("shows the availability notice and skips the microphone while the voice service is unavailable", async () => {
    const getUserMedia = vi.fn();
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    rows.UserProfile = [{ id: "profile", user_id: owner.id, consent_ai_processing: true }];
    await openCycle();
    tap("Skip for now");
    reachStage();
    tap("Continue");
    tap("None of the above");
    tap("Continue");
    tap("Continue");
    tap("Continue");
    expect(screen.getByText(/Voice check-ins are temporarily unavailable/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /Start voice/ })).toBeNull();
    expect(button("Skip")).toBeEnabled();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("keeps a clear skip path when AI consent is missing", async () => {
    await openCycle();
    tap("Skip for now");
    reachStage();
    tap("Continue");
    tap("None of the above");
    tap("Continue");
    tap("Continue");
    tap("Continue");
    expect(screen.queryByRole("button", { name: /Start voice/ })).toBeNull();
    expect(button("Skip")).toBeEnabled();
  });

  it("discloses the location service and sends only rounded coordinates on an explicit request", async () => {
    const getCurrentPosition = vi.fn(success => success({ coords: { latitude: 51.50721, longitude: -0.12753 } }));
    const lookup = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ address: { city: "London" } }) });
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });
    vi.stubGlobal("fetch", lookup);
    await openCycle();
    tap("Skip for now");
    tap("Continue");
    tap("Calm");
    tap("Continue");
    expect(button("Use my location")).toHaveAccessibleDescription(/approximate coordinates.*Nominatim/);
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(lookup).not.toHaveBeenCalled();
    tap("Use my location");
    await screen.findByDisplayValue("London");
    expect(lookup).toHaveBeenCalledExactlyOnceWith(
      "https://nominatim.openstreetmap.org/reverse?lat=51.51&lon=-0.13&format=json&zoom=10",
      expect.objectContaining({ credentials: "omit" }),
    );
  });

  it("keeps a manual city and discards a late location result", async () => {
    let finish;
    const getCurrentPosition = vi.fn(success => { finish = success; });
    const lookup = vi.fn();
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });
    vi.stubGlobal("fetch", lookup);
    await openCycle();
    tap("Skip for now");
    tap("Continue");
    tap("Calm");
    tap("Continue");
    tap("Use my location");
    await waitFor(() => expect(getCurrentPosition).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Your city"), { target: { value: "Bristol" } });
    await act(async () => finish({ coords: { latitude: 51.50721, longitude: -0.12753 } }));
    expect(lookup).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Your city")).toHaveValue("Bristol");
  });

  it("rejects ambiguous routes and avoids reading the account", async () => {
    renderRoute("?mode=signup&mode=redo");
    await screen.findByText("Today");
    expect(profiles.filter).not.toHaveBeenCalled();
  });

  it("keeps foreign rows and account changes out of onboarding", async () => {
    rows.UserProfile = [{ id: "foreign", user_id: "other", display_name: "Private name" }];
    renderRoute();
    await screen.findByRole("alert");
    expect(screen.queryByText("Private name")).toBeNull();
    rows.UserProfile = [];
    tap("Try again");
    fireEvent.click(await screen.findByText("Get started"));
    api.auth.me.mockResolvedValueOnce(owner).mockResolvedValueOnce({ id: "other" });
    tap(/not sure/);
    tap("Continue");
    await screen.findByRole("alert");
    expect(profiles.create).not.toHaveBeenCalled();
    expect(profiles.update).not.toHaveBeenCalled();
  });

  it("does not create a period or profile on Skip and returns to the previous step", async () => {
    const router = await openCycle();
    tap("Skip for now");
    expect(profiles.create).not.toHaveBeenCalled();
    await act(async () => router.navigate(-1));
    expect(screen.getByLabelText("First day of your last period")).toHaveValue("");
    tap(/not sure/);
    tap("Continue");
    await screen.findByText("What should we call you?");
    expect(rows.UserProfile[0]).toMatchObject({ cycle_avg_length: 28, period_length: 5 });
    expect(rows.UserProfile[0]).not.toHaveProperty("last_period_start_date");
  });

  it("retains the cycle draft after a lost receipt and retries without creating a second profile", async () => {
    await openCycle();
    profiles.create.mockImplementationOnce(async patch => {
      rows.UserProfile.push({ ...patch, id: "saved" });
      throw new Error("Lost receipt");
    });
    fireEvent.change(screen.getByLabelText("First day of your last period"), { target: { value: "2026-01-02" } });
    tap("Continue");
    await screen.findByRole("alert");
    expect(screen.getByLabelText("First day of your last period")).toHaveValue("2026-01-02");
    tap("Continue");
    await screen.findByText("What should we call you?");
    expect(profiles.create).toHaveBeenCalledTimes(1);
    expect(profiles.update).not.toHaveBeenCalled();
  });

  it("cancels a pending read when the user leaves before the write starts", async () => {
    const router = await openCycle();
    let finish;
    profiles.filter.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    tap(/not sure/);
    tap("Continue");
    await waitFor(() => expect(profiles.filter).toHaveBeenCalledTimes(2));
    await act(async () => router.navigate("/Today"));
    await act(async () => finish([]));
    expect(profiles.create).not.toHaveBeenCalled();
    expect(screen.getByText("Today")).toBeVisible();
  });

  it("confirms the stage before completion, keeps the same profile and retries partial writes", async () => {
    await openCycle();
    await chooseBasics();
    rows.UserProfile.unshift({ id: "newer", user_id: owner.id, created_date: "2026-12-25" });
    reachStage();
    tap(/^Pregnancy /);
    fireEvent.change(screen.getByLabelText("Current week"), { target: { value: "7" } });
    pregnancies.create.mockImplementationOnce(async patch => {
      rows.PregnancyProfile.push({ ...patch, id: "pregnancy" });
      return { ...patch, id: "foreign" };
    });
    reachFinish();
    await screen.findByRole("alert");
    expect(profiles.update).not.toHaveBeenCalled();
    expect(rows.UserProfile.every(profile => !profile.onboarding_complete)).toBe(true);
    tap(/Open FemWell/);
    await screen.findByText("Today");
    expect(pregnancies.create).toHaveBeenCalledTimes(1);
    expect(rows.PregnancyProfile[0]).toMatchObject({ user_id: owner.id, pregnancy_week: 7, trimester: "first" });
    expect(profiles.update).toHaveBeenCalledTimes(1);
    expect(rows.UserProfile[0]).not.toHaveProperty("onboarding_complete");
    expect(rows.UserProfile[1]).toMatchObject({
      onboarding_complete: true, life_stage: "pregnancy", condition_flags: ["pregnancy"],
      last_period_start_date: "2026-01-02",
    });
  });

  it("rechecks a stale stage receipt and only completes after the saved details match", async () => {
    await openCycle();
    tap("Skip for now");
    reachStage();
    tap(/^Menopause /);
    menopause.create.mockResolvedValueOnce({ id: "missing", user_id: owner.id });
    reachFinish();
    await screen.findByRole("alert");
    expect(profiles.create).not.toHaveBeenCalled();
    tap(/Open FemWell/);
    await screen.findByText("Today");
    expect(rows.MenopauseProfile[0]).toMatchObject({ stage: "menopause", user_id: owner.id });
    expect(rows.UserProfile[0]).toMatchObject({ onboarding_complete: true, life_stage: "menopause" });
    expect(rows.UserProfile[0]).not.toHaveProperty("last_period_start_date");
  });

  it("keeps unsupported new stages out of the profile until the user chooses a supported option", async () => {
    await openCycle();
    tap("Skip for now");
    reachStage();
    tap(/^Teen /);
    expect(button("Continue")).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("isn’t available to save");
    tap(/^Not now /);
    expect(button("Continue")).toBeEnabled();
  });

  it("preserves an older row, its unsupported stage and existing private settings during redo", async () => {
    rows.UserProfile = [
      { id: "empty", user_id: owner.id },
      { id: "rich", user_id: owner.id, life_stage: "postpartum", onboarding_complete: true,
        display_name: "Alex", last_period_start_date: "2026-01-02", modules_enabled: ["journal"],
        notification_preferences: { daily_checkin_reminder: false }, condition_flags: ["legacy"] },
    ];
    await openCycle("?mode=redo");
    tap("Skip for now");
    expect(screen.getByLabelText("Your first name")).toHaveValue("Alex");
    reachStage();
    expect(button(/^Postpartum /)).toHaveAttribute("aria-pressed", "true");
    reachFinish();
    await screen.findByText("Today");
    expect(profiles.update).toHaveBeenCalledTimes(1);
    expect(profiles.update.mock.calls[0][1]).not.toHaveProperty("life_stage");
    expect(rows.UserProfile[1]).toMatchObject({
      life_stage: "postpartum", modules_enabled: ["journal"], condition_flags: ["legacy"],
      notification_preferences: { daily_checkin_reminder: false },
    });
  });

  it("keeps the user on the final step if the saved completion flag is missing", async () => {
    await openCycle();
    await chooseBasics();
    reachStage();
    profiles.update.mockResolvedValueOnce({ ...rows.UserProfile[0], onboarding_complete: true });
    reachFinish();
    await screen.findByRole("alert");
    expect(screen.queryByText("Today")).toBeNull();
    tap(/Open FemWell/);
    await waitFor(() => expect(screen.getByText("Today")).toBeVisible());
    expect(profiles.create).toHaveBeenCalledTimes(1);
  });
});
