import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Settings from "./Settings";

const api = vi.hoisted(() => {
  const names = ["UserProfile", "CycleEvents", "DailyCheckins", "SymptomLogs", "HabitLogs", "MedicationLogs", "NotificationLog"];
  return {
    auth: { me: vi.fn() },
    entities: Object.fromEntries(names.map(name => [name, { filter: vi.fn(), update: vi.fn() }])),
  };
});
const download = vi.hoisted(() => vi.fn());
vi.mock("@/api/base44Client", () => ({ base44: api }));
vi.mock("@/lib/settingsExport", async original => ({ ...await original(), downloadBlob: download }));

const profile = { user_id: "owner", id: "profile", display_name: "Flo" };
const open = section => render(<MemoryRouter initialEntries={["/Settings?section=" + section]}><Settings /></MemoryRouter>);

beforeEach(() => {
  vi.resetAllMocks();
  api.auth.me.mockResolvedValue({ id: "owner", email: "fixture@example.invalid" });
  Object.values(api.entities).forEach(entity => entity.filter.mockResolvedValue([]));
  api.entities.UserProfile.filter.mockResolvedValue([profile]);
});

describe("Settings exports and saved choices", () => {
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
