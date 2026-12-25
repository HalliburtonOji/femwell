import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import DoctorExport from "./DoctorExport";

const api = vi.hoisted(() => ({
  account: { id: "owner", full_name: "Flo" },
  me: vi.fn(),
  filter: vi.fn(),
  nutrition: vi.fn(),
  draft: vi.fn(),
  download: vi.fn(),
  pdf: vi.fn(),
  readBlob: vi.fn(),
}));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.me },
    entities: new Proxy({}, { get: (_, name) => ({ filter: (...args) => api.filter(name, ...args) }) }),
  },
}));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: api.account, isAuthenticated: true }) }));
vi.mock("@/utils/nutritionSummary", () => ({ nutritionDoctorSummary: api.nutrition }));
vi.mock("@/services/jessAgentService", () => ({ callJessAgent: api.draft }));
vi.mock("@/lib/settingsExport", () => ({ downloadBlob: api.download }));
vi.mock("pdfmake/build/pdfmake", () => ({ default: { createPdf: api.pdf } }));
vi.mock("pdfmake/build/vfs_fonts", () => ({ default: {}, vfs: {} }));

const button = name => screen.getByRole("button", { name });
const click = name => fireEvent.click(button(name));
const open = (url = "/DoctorExport") => {
  const router = createMemoryRouter([
    { path: "/DoctorExport", element: <DoctorExport /> },
    { path: "/Health", element: <p>Health letter</p> },
  ], { initialEntries: ["/Health", url] });
  return { ...render(<RouterProvider router={router} />), router };
};
const ready = async () => {
  await screen.findByRole("button", { name: "Organise" });
  await waitFor(() => expect(button("Organise")).toBeEnabled());
};
const checkConsent = () => fireEvent.click(screen.getByRole("checkbox", { name: /reviewed/ }));
const clipboard = vi.fn();
const profile = { user_id: "owner", id: "profile", life_stage: "perimenopause" };

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  api.account = { id: "owner", full_name: "Flo" };
  api.me.mockImplementation(async () => api.account);
  api.filter.mockImplementation(async name => name === "UserProfile" ? [profile] : []);
  api.nutrition.mockResolvedValue({ hasData: false, hydration: { loggedDays: 0 } });
  api.pdf.mockReturnValue({ getBlob: api.readBlob });
  api.readBlob.mockResolvedValue(new Blob(["example"]));
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: clipboard } });
  vi.spyOn(window, "print").mockImplementation(() => {});
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  delete navigator.clipboard;
});

describe("Care Bridge", () => {
  it("preserves a dated diary handoff and the exact owner question across review and copy", async () => {
    const question = "Can we discuss the pain on 1 February?\nWhat should I ask next?";
    sessionStorage.setItem("gp_draft_questions:owner", JSON.stringify([question]));
    open("/DoctorExport?preset=diary&day=2025-02-01");
    await ready();
    expect(screen.getByLabelText("From")).toHaveValue("2025-02-01");
    expect(screen.getByLabelText("To")).toHaveValue("2025-02-01");
    expect(api.filter).toHaveBeenCalledWith("DailyCheckins", {
      user_id: "owner", date: { $gte: "2025-02-01", $lte: "2025-02-01" },
    }, "date", 100, 0);
    expect(api.nutrition).not.toHaveBeenCalled();
    click("Organise");
    expect(screen.getByLabelText("Question 1")).toHaveValue(question);
    click("Generate");
    expect(screen.getByText("Custom · 1 February 2025")).toBeVisible();
    checkConsent();
    click("Copy as text");
    await screen.findByText("Copied to your clipboard.");
    expect(clipboard.mock.calls[0][0]).toContain(question);
  });

  it.each(["day=2999-01-01", "day=2025-02-30", "day=2025-02-01&day=2025-02-02", "from=2025-02-01"])(
    "does not substitute a broader window for an invalid handoff %s", async query => {
      open("/DoctorExport?preset=full&" + query);
      expect(await screen.findByRole("alert")).toHaveTextContent("Choose both dates");
      expect(button("Organise")).toBeDisabled();
      expect(api.nutrition).not.toHaveBeenCalled();
      expect(api.filter.mock.calls.map(([name]) => name)).toEqual(["UserProfile"]);
    },
  );

  it("leaves an empty report unexportable until the user adds actual content", async () => {
    api.filter.mockResolvedValue([]);
    open("/DoctorExport?preset=diary");
    await ready();
    click("3 Generate");
    expect(screen.getByText("Your summary is empty")).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
    click("2 Organise");
    click("Add a question");
    fireEvent.change(screen.getByLabelText("Question 1"), { target: { value: "A question for my GP" } });
    click("Generate");
    expect(screen.getByText("1. A question for my GP")).toBeVisible();
    expect(button("Copy as text")).toBeDisabled();
    checkConsent();
    expect(button("Copy as text")).toBeEnabled();
  });

  it("keeps inactive reminders and unconfirmed doses out of the taken list", async () => {
    const dose = { id: "dose", user_id: "owner", date: "2025-02-01", item_name: "Sample", taken: false };
    api.filter.mockImplementation(async name => ({
      MedicationLogs: [dose],
      MedicationReminders: [{ id: "r", user_id: "owner", medication_name: "Stopped", is_active: false }],
    })[name] || []);
    open("/DoctorExport?preset=diary&day=2025-02-01");
    await ready();
    click("3 Generate");
    expect(screen.getByText("Logged · Sample (not taken)")).toBeVisible();
    expect(screen.queryByText(/Stopped/)).toBeNull();
  });

  it("leaves the draft blank if Jess fails or returns an action instead of a summary", async () => {
    api.draft.mockResolvedValueOnce({ text: JSON.stringify({ message: "Saved", actions: [{ type: "LOG" }] }) });
    open();
    await ready();
    click("Organise");
    click("Let Jess draft my brief");
    await screen.findByText(/Jess couldn’t prepare/);
    expect(screen.getByLabelText("What I want to discuss")).toHaveValue("");
    expect(screen.queryByLabelText("Question 1")).toBeNull();
  });

  it("keeps settings and GP draft questions owner scoped, with explicit presets taking priority", async () => {
    localStorage.setItem("femwell_doctor_export_cfg_v1", JSON.stringify({ timeframe: "90d", sections: ["journal"] }));
    localStorage.setItem("femwell_doctor_export_cfg_v2:owner", JSON.stringify({ timeframe: "90d", sections: ["journal"], focus: [] }));
    sessionStorage.setItem("gp_draft_questions", JSON.stringify(["Legacy"]));
    sessionStorage.setItem("gp_draft_questions:owner", JSON.stringify(["First question", "Second question", null]));
    sessionStorage.setItem("gp_draft_questions:other", JSON.stringify(["Other question"]));
    open("/DoctorExport?preset=diary");
    await ready();
    expect(button("6 weeks")).toHaveAttribute("aria-pressed", "true");
    expect(button(/Journal reflections/)).toHaveAttribute("aria-pressed", "false");
    expect(api.filter).not.toHaveBeenCalledWith("JournalEntries", expect.anything(), expect.anything(), expect.anything(), expect.anything());
    click("Organise");
    expect(screen.getByLabelText("Question 1")).toHaveValue("First question");
    click("Pin question 2");
    expect(screen.getByLabelText("Question 1")).toHaveValue("Second question");
    expect(screen.getAllByPlaceholderText("Type a question…")).toHaveLength(2);
    click("Generate");
    expect(screen.getByText("1. Second question (priority)")).toBeVisible();
    click("Back to previous page");
    await screen.findByText("Health letter");
  });

  it("rejects partial and future dates and uses an inclusive historical day", async () => {
    open();
    await ready();
    click("Custom");
    const from = screen.getByLabelText("From");
    const to = screen.getByLabelText("To");
    fireEvent.change(from, { target: { value: "2025-02-01" } });
    expect(button("Organise")).toBeDisabled();
    fireEvent.change(to, { target: { value: "2025-01-31" } });
    expect(button("Organise")).toBeDisabled();
    fireEvent.change(to, { target: { value: "2999-01-01" } });
    expect(button("Organise")).toBeDisabled();
    fireEvent.change(to, { target: { value: "2025-02-01" } });
    await ready();
    expect(api.nutrition).toHaveBeenLastCalledWith("owner", profile, { from: "2025-02-01", to: "2025-02-01" });
    expect(screen.getByText(/1 February 2025 to 1 February 2025 · 1 day/)).toBeVisible();
  });

  it("blocks failed selected sources, retries only the failed source, and excludes journal text until chosen", async () => {
    api.nutrition.mockRejectedValueOnce(new Error("Offline"));
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("Nutrition and hydration");
    expect(button("3 Generate")).toBeDisabled();
    const initial = api.filter.mock.calls.length;
    click("Retry sections");
    await ready();
    expect(api.nutrition).toHaveBeenCalledTimes(2);
    expect(api.filter.mock.calls.length).toBe(initial);
    click("Organise");
    expect(button(/Include up to 6/)).toHaveAttribute("aria-pressed", "false");
    click(/Include up to 6/);
    await waitFor(() => expect(button("Generate")).toBeEnabled());
    expect(api.filter.mock.calls.filter(([name]) => name === "JournalEntries")).toHaveLength(1);
    click("Generate");
    expect(screen.getByText("Journal reflections (shared by choice)")).toBeVisible();
    click("1 Select");
    click(/Journal reflections/);
    click("3 Generate");
    expect(screen.queryByText("Journal reflections (shared by choice)")).toBeNull();
  });

  it("keeps the preview, PDF, print and copied text aligned with consent and the selected content", async () => {
    const date = new Date().toLocaleDateString("sv-SE");
    api.filter.mockImplementation(async name => ({
      UserProfile: [profile],
      DailyCheckins: [{ id: "check", user_id: "owner", date, mood: 4, sleep_hours: 7 }],
      CycleEvents: [{ id: "cycle", user_id: "owner", date, event_type: "PeriodStart", flow_level: "medium" }],
      SymptomLogs: [{ id: "log", user_id: "owner", date, symptom_type: "Headache", severity: 3 }],
    })[name] || []);
    api.nutrition.mockResolvedValue({ hasData: false, hydration: { loggedDays: 1, avgMl: 600, targetMl: 1500 } });
    open();
    await ready();
    click(/Sleep Hours/);
    click("3 Generate");
    expect(screen.getByText(/Period started · medium flow/)).toBeVisible();
    expect(screen.getByText(/Hydration · 600ml/)).toBeVisible();
    expect(screen.getByText(/Headache · 1 day/)).toBeVisible();
    expect(screen.queryByText("Sleep (monthly)")).toBeNull();
    for (const name of ["Download PDF (A4)", "Copy as text", "Print"]) expect(button(name)).toBeDisabled();
    checkConsent();
    click("Copy as text");
    await screen.findByText("Copied to your clipboard.");
    const body = clipboard.mock.calls[0][0];
    expect(body).toContain("Hydration · 600ml");
    expect(body).not.toContain("Sleep");
    click("Print");
    await waitFor(() => expect(window.print).toHaveBeenCalledOnce());
    await waitFor(() => expect(button("Download PDF (A4)")).toBeEnabled());
    click("Download PDF (A4)");
    await waitFor(() => expect(api.download).toHaveBeenCalledOnce());
    const pdf = api.pdf.mock.calls[0][0];
    expect(pdf.pageSize).toBe("A4");
    expect(JSON.stringify(pdf.content)).toContain("Hydration · 600ml");
    expect(JSON.stringify(pdf.content)).not.toContain("Sleep");
    click("1 Select");
    click("3 Generate");
    expect(button("Copy as text")).toBeDisabled();
  });

  it("drops the export on a late account change during PDF generation", async () => {
    let resolve;
    api.readBlob.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    open();
    await ready();
    click("3 Generate");
    checkConsent();
    click("Download PDF (A4)");
    await waitFor(() => expect(api.pdf).toHaveBeenCalledOnce());
    api.me.mockResolvedValue({ id: "other" });
    await act(async () => { resolve(new Blob(["example"])); });
    expect(await screen.findByRole("alert")).toHaveTextContent("verify your account");
    expect(api.download).not.toHaveBeenCalled();
    expect(screen.queryByText("Flo")).toBeNull();
    expect(api.me).toHaveBeenLastCalledWith({ fresh: true });
  });

  it("blocks a wrong-owner read and discards stale records after a late account change", async () => {
    api.filter.mockImplementation(async name => name === "UserProfile" ? [profile] :
      name === "DailyCheckins" ? [{ id: "wrong", user_id: "other" }] : []);
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent("Check-ins");
    expect(button("3 Generate")).toBeDisabled();
    api.filter.mockResolvedValue([]);
    api.me.mockResolvedValue({ id: "other" });
    click("Retry sections");
    await screen.findByText(/verify your account/);
    expect(screen.queryByRole("button", { name: "3 Generate" })).toBeNull();
  });

  it("sends selected sections alone to Jess, preserving drafts and excluding journal entries", async () => {
    const date = new Date().toLocaleDateString("sv-SE");
    api.filter.mockImplementation(async name => ({
      UserProfile: [profile],
      JournalEntries: [{ id: "j", user_id: "owner", session_date: date, text: "Private note" }],
    })[name] || []);
    api.draft.mockResolvedValue({ text: "A suggested brief.\nQ: First question\nQ: First question" });
    open();
    await ready();
    click(/Journal reflections/);
    click(/Overview Cycle/);
    await ready();
    click("Organise");
    fireEvent.change(screen.getByLabelText("What I want to discuss"), { target: { value: "My own brief" } });
    click("Let Jess draft my brief");
    await screen.findByText(/Review Jess/);
    expect(api.draft.mock.calls[0][0].user).not.toMatch(/Private note|perimenopause|My own brief/);
    expect(screen.getByLabelText("What I want to discuss")).toHaveValue("My own brief");
    expect(screen.getAllByPlaceholderText("Type a question…")).toHaveLength(1);
  });
});
