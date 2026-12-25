import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import Settings from "./Settings";

const api = vi.hoisted(() => {
  const names = ["UserProfile", "CycleEvents", "DailyCheckins", "SymptomLogs", "HabitLogs", "MedicationLogs", "NotificationLog"];
  return {
    viewer: "owner",
    auth: { me: vi.fn() },
    entities: Object.fromEntries(names.map(name => [name, { filter: vi.fn(), update: vi.fn(), create: vi.fn() }])),
  };
});
const download = vi.hoisted(() => vi.fn());
vi.mock("@/api/base44Client", () => ({ base44: api }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: api.viewer } }) }));
vi.mock("@/lib/settingsExport", async original => ({ ...await original(), downloadBlob: download }));

const profile = { user_id: "owner", id: "profile", display_name: "Flo" };
const open = section => render(<MemoryRouter initialEntries={["/Settings?section=" + section]}><Settings /></MemoryRouter>);

beforeEach(() => {
  vi.resetAllMocks();
  api.viewer = "owner";
  api.auth.me.mockResolvedValue({ id: "owner", email: "fixture@example.invalid" });
  Object.values(api.entities).forEach(entity => entity.filter.mockResolvedValue([]));
  api.entities.UserProfile.filter.mockResolvedValue([profile]);
});

describe("Settings exports and saved choices", () => {
  it("blocks another account even if the session returns a valid profile", async () => {
    api.auth.me.mockResolvedValue({ id: "different" });
    open("privacy");
    await screen.findByRole("alert");
    expect(api.entities.UserProfile.filter).not.toHaveBeenCalled();
    expect(screen.queryByText("Save Changes")).toBeNull();
  });

  it("keeps privacy choices after a wrong receipt and verifies the retry", async () => {
    const updated = vi.fn();
    window.addEventListener("femwell:profile-updated", updated, { once: true });
    open("privacy");
    const toggle = await screen.findByRole("switch", { name: "Public profile" });
    fireEvent.click(toggle);
    const save = screen.getByRole("button", { name: "Save Changes" });
    api.entities.UserProfile.update.mockResolvedValueOnce({ ...profile, id: "wrong" });
    fireEvent.click(save);
    await screen.findByRole("alert");
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(updated).not.toHaveBeenCalled();
    api.entities.UserProfile.update.mockImplementationOnce(async (id, patch) => {
      const saved = { ...profile, ...patch };
      api.entities.UserProfile.filter.mockResolvedValue([saved]);
      return saved;
    });
    fireEvent.click(save);
    await screen.findByText("Saved");
    expect(updated).toHaveBeenCalledWith(expect.objectContaining({ detail: { ownerId: "owner" } }));
    expect(api.entities.UserProfile.update).toHaveBeenLastCalledWith(profile.id, expect.objectContaining({ profile_is_public: true }));
  });

  it("stops a pending privacy save before the write if the account switches", async () => {
    const page = open("privacy");
    const toggle = await screen.findByRole("switch", { name: "Public profile" });
    fireEvent.click(toggle);
    let finish;
    api.entities.UserProfile.filter.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(finish).toBeDefined());
    api.viewer = "other";
    page.rerender(<MemoryRouter><Settings /></MemoryRouter>);
    await act(async () => finish([profile]));
    expect(api.entities.UserProfile.update).not.toHaveBeenCalled();
  });

  it("escapes spreadsheet formulas and embedded quotes in exported symptoms", async () => {
    const date = new Date().toISOString().slice(0, 10);
    api.entities.SymptomLogs.filter.mockResolvedValue([
      { id: "one", user_id: "owner", date, symptom_type: ' =SUM(1,2)\r"note"' },
    ]);
    open("data");
    fireEvent.click(await screen.findByRole("button", { name: "Export to CSV" }));
    await waitFor(() => expect(download).toHaveBeenCalledOnce());
    expect(download.mock.calls[0][0]).toContain(`"' =SUM(1,2)\r""note"""`);
  });

  it("refreshes the profile for export and refuses a partial current profile", async () => {
    open("data");
    const json = await screen.findByRole("button", { name: "Export to JSON" });
    api.entities.UserProfile.filter.mockResolvedValueOnce(Object.assign([profile], { partial: true }));
    fireEvent.click(json);
    await screen.findByRole("alert");
    expect(download).not.toHaveBeenCalled();
    api.entities.UserProfile.filter.mockResolvedValue([{ ...profile, display_name: "Updated" }]);
    fireEvent.click(json);
    await waitFor(() => expect(download).toHaveBeenCalledOnce());
    expect(JSON.parse(download.mock.calls[0][0]).profile.display_name).toBe("Updated");
  });

  it("blocks a delayed profile after an account switch and reloads only the new profile", async () => {
    let finish;
    api.entities.UserProfile.filter.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const page = open("account");
    await waitFor(() => expect(api.entities.UserProfile.filter).toHaveBeenCalledTimes(1));
    api.auth.me.mockResolvedValue({ id: "other" });
    api.entities.UserProfile.filter.mockResolvedValue([{ ...profile, user_id: "other", display_name: "Jo" }]);
    await act(async () => { finish([profile]); });
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t load");
    expect(screen.queryByLabelText("Display name")).toBeNull();
    api.viewer = "other";
    page.rerender(<MemoryRouter><Settings /></MemoryRouter>);
    expect(await screen.findByLabelText("Display name")).toHaveValue("Jo");
    expect(api.auth.me.mock.calls).toEqual(Array(4).fill([{ fresh: true }]));
  });

  it.each([true, false])("checks the owner immediately before writing a profile with existing=%s", async existing => {
    const entity = api.entities.UserProfile;
    const rows = existing ? [profile] : [];
    entity.filter.mockResolvedValue(rows);
    open("account");
    const name = await screen.findByLabelText("Display name");
    fireEvent.change(name, { target: { value: "Mira" } });
    entity.filter.mockImplementationOnce(async () => {
      api.auth.me.mockResolvedValue({ id: "other" });
      return rows;
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
    expect(entity.create).not.toHaveBeenCalled();
    expect(entity.update).not.toHaveBeenCalled();
  });

  it.each(["CSV", "JSON"])("blocks %s after a delayed read changes the account", async format => {
    open("data");
    const button = await screen.findByRole("button", { name: "Export to " + format });
    api.entities.CycleEvents.filter.mockImplementationOnce(async () => {
      api.auth.me.mockResolvedValue({ id: "other" });
      return [];
    });
    fireEvent.click(button);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t prepare");
    expect(download).not.toHaveBeenCalled();
    expect(api.auth.me).toHaveBeenLastCalledWith({ fresh: true });
  });

  it("discards a pending download when the data section closes", async () => {
    let finish;
    api.entities.CycleEvents.filter.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const page = open("data");
    fireEvent.click(await screen.findByRole("button", { name: "Export to JSON" }));
    await waitFor(() => expect(api.entities.CycleEvents.filter).toHaveBeenCalled());
    page.unmount();
    await act(async () => { finish([]); });
    expect(download).not.toHaveBeenCalled();
  });

  it("blocks partial JSON and retries the same five sources without changing the output", async () => {
    api.entities.HabitLogs.filter.mockRejectedValueOnce(new Error("Offline"));
    open("data");
    const json = await screen.findByRole("button", { name: "Export to JSON" });
    fireEvent.click(json);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t prepare");
    expect(download).not.toHaveBeenCalled();
    fireEvent.click(json);
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [body, filename, mime] = download.mock.calls[0];
    expect(filename).toMatch(/^femwell-data-.*\.json$/);
    expect(mime).toBe("application/json");
    expect(JSON.parse(body)).toMatchObject({
      profile, cycles: [], daily_checkins: [], symptom_logs: [], habit_logs: [], medication_logs: [],
    });
  });

  it("rejects a foreign row in CSV, then exports only the original three sources", async () => {
    api.entities.SymptomLogs.filter.mockResolvedValueOnce([{ id: "other", user_id: "wrong" }]);
    open("data");
    const csv = await screen.findByRole("button", { name: "Export to CSV" });
    fireEvent.click(csv);
    await screen.findByRole("alert");
    expect(download).not.toHaveBeenCalled();
    fireEvent.click(csv);
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download).toHaveBeenCalledWith("date,cycle_day,flow,mood,energy,symptoms\n", expect.stringMatching(/\.csv$/), "text/csv");
    expect(api.entities.HabitLogs.filter).not.toHaveBeenCalled();
    expect(api.entities.MedicationLogs.filter).not.toHaveBeenCalled();
  });

  it("rejects an unrelated profile instead of treating the account as empty", async () => {
    api.entities.UserProfile.filter.mockResolvedValueOnce([{ ...profile, user_id: "wrong" }]);
    open("account");
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t load");
    expect(screen.queryByText("Save Changes")).toBeNull();
    expect(api.entities.UserProfile.update).not.toHaveBeenCalled();
  });

  it("does not create a replacement profile when the original account read fails", async () => {
    api.entities.UserProfile.filter.mockRejectedValueOnce(new Error("Offline"));
    open("account");
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t load");
    expect(screen.queryByText("Save Changes")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByLabelText("Display name")).toHaveValue("Flo");
  });

  it.each(["Save consents", "Save reminders"])("keeps choices available when %s fails", async name => {
    api.entities.UserProfile.update.mockRejectedValueOnce(new Error("Offline"));
    open("privacy");
    const save = await screen.findByRole("button", { name });
    const toggle = save.closest("section").querySelector('[role="switch"]');
    fireEvent.click(toggle);
    const selection = toggle.getAttribute("aria-checked");
    fireEvent.click(save);
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
    expect(save).toBeEnabled();
    expect(toggle).toHaveAttribute("aria-checked", selection);
  });

  it("restores the analytics switch when an update cannot be confirmed", async () => {
    api.entities.UserProfile.update.mockResolvedValueOnce({ ...profile, analytics_consent: false });
    open("privacy");
    const toggle = await screen.findByRole("switch", { name: "Help improve FemWell" });
    fireEvent.click(toggle);
    await screen.findByRole("alert");
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("opens notifications only on request and restores the launcher", async () => {
    open("notifications");
    const opener = await screen.findByRole("button", { name: "View notifications" });
    expect(api.entities.NotificationLog.filter).not.toHaveBeenCalled();
    fireEvent.click(opener);
    const sheet = await screen.findByRole("dialog", { name: "Notifications" });
    await waitFor(() => expect(api.entities.NotificationLog.filter).toHaveBeenCalledWith({ user_id: "owner" }, "-sent_at", 50));
    fireEvent.keyDown(sheet, { key: "Escape" });
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("restores the notification launcher after returning from Planner for the same account", async () => {
    const note = { id: "plan", user_id: "owner", title: "A plan for now", is_read: true,
      action_route: "/Planner", notification_type: "program_reminder" };
    api.entities.NotificationLog.filter.mockResolvedValue([note]);
    function Journey() {
      const navigate = useNavigate();
      const { pathname } = useLocation();
      return pathname === "/Planner" ? <button onClick={() => navigate(-1)}>Back from Planner</button> : <Settings />;
    }
    render(<MemoryRouter initialEntries={["/Settings?section=notifications"]}><Journey /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "View notifications" }));
    fireEvent.click(await screen.findByRole("button", { name: /A plan for now/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Back from Planner" }));
    const launcher = await screen.findByRole("button", { name: "View notifications" });
    await waitFor(() => expect(launcher).toHaveFocus());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens timed reminders directly and restores the notifications link on Back", async () => {
    open("notifications");
    fireEvent.click(await screen.findByRole("link", { name: "Set reminder times" }));
    const reminders = await screen.findByRole("region", { name: "Reminders" });
    await waitFor(() => expect(reminders).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "Back to notifications" }));
    expect(await screen.findByRole("link", { name: "Set reminder times" })).toHaveFocus();
    expect(api.entities.NotificationLog.filter).not.toHaveBeenCalled();
  });

  it("retains saved notification preferences from older JSON records", async () => {
    api.entities.UserProfile.filter.mockResolvedValue([{
      ...profile, notification_preferences: JSON.stringify({ daily_checkin_reminder: false, marketing_emails: false }),
    }]);
    open("notifications");
    expect(await screen.findByRole("switch", { name: "Daily check-in reminder" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("switch", { name: "Marketing emails" })).toHaveAttribute("aria-checked", "false");
  });

  it("keeps notification changes editable after failure and confirms a successful retry", async () => {
    api.entities.UserProfile.update.mockRejectedValueOnce(new Error("Offline"));
    api.entities.UserProfile.update.mockImplementationOnce(async (_, patch) => {
      api.entities.UserProfile.filter.mockResolvedValue([{ ...profile, ...patch }]);
    });
    open("notifications");
    const toggle = await screen.findByRole("switch", { name: "Daily check-in reminder" });
    fireEvent.click(toggle);
    const save = screen.getByRole("button", { name: "Save Changes" });
    fireEvent.click(save);
    await screen.findByRole("alert");
    expect(toggle).toHaveAttribute("aria-checked", "false");
    fireEvent.click(save);
    expect(await screen.findByRole("status")).toHaveTextContent("Saved");
    expect(api.entities.UserProfile.update).toHaveBeenCalledWith("profile", {
      notification_preferences: expect.objectContaining({ daily_checkin_reminder: false, marketing_emails: false }),
    });
  });
});
