import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import Health from "./Health";
import { format } from "date-fns";

const api = vi.hoisted(() => ({
  account: { id: "first" },
  auth: { me: vi.fn() },
  entities: {
    UserProfile: { filter: vi.fn(), update: vi.fn() },
    SymptomLogs: { filter: vi.fn() },
    DailyCheckins: { filter: vi.fn() },
    HabitLogs: { filter: vi.fn() },
    HydrationLog: { filter: vi.fn() },
  },
}));
vi.mock("@/api/base44Client", () => ({ base44: api }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: api.account }) }));
vi.mock("@/components/brand/PageTop", () => ({ FwFloraHero: ({ title }) => <h1>{title}</h1> }));

const note = { title: "A note", text: "Private words", sectionTitle: "Section", letterTitle: "Letter" };
const profile = user_id => ({ id: user_id + "-profile", user_id, display_name: user_id });

function Routes() {
  const location = useLocation();
  const navigate = useNavigate();
  return location.pathname === "/Health" ? <Health/> :
    <button onClick={() => navigate(-1)}>Back from {location.pathname}</button>;
}
const show = () => <MemoryRouter initialEntries={["/Health"]}><Routes/></MemoryRouter>;
const opener = () => screen.getByRole("button", { name: "Open my GP question list" });
const ready = async () => waitFor(() => expect(opener()).toBeEnabled());
const openList = () => {
  fireEvent.click(opener());
  return within(screen.getByRole("dialog", { name: "Your GP question list" }));
};

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  api.account = { id: "first" };
  api.auth.me.mockImplementation(async () => api.account);
  Object.values(api.entities).forEach(entity => entity.filter.mockResolvedValue([]));
  api.entities.UserProfile.filter.mockImplementation(async ({ user_id }) => [profile(user_id)]);
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("Health and GP drafts", () => {
  it("shows each day once and a single today marker for a short cycle", async () => {
    api.entities.UserProfile.filter.mockResolvedValue([{
      ...profile("first"), cycle_avg_length: 21, period_length: 5,
      last_period_start_date: format(new Date(), "yyyy-MM-dd"),
    }]);
    render(show());
    await ready();
    expect(screen.getByText(/21-day cycle/)).toBeVisible();
    expect(screen.getAllByTitle(/^Day \d+ ·/)).toHaveLength(21);
    expect(screen.getAllByTitle(/^Day 1 ·/)).toHaveLength(1);
    expect(screen.getByTitle("Day 1 · menstrual")).toHaveClass("fw-pulse-wrapper");
  });

  it("keeps old unowned values untouched and isolates both kinds of draft on account change", async () => {
    const legacy = JSON.stringify([{ ...note, text: "Old question" }]);
    sessionStorage.setItem("gp_questions", legacy);
    sessionStorage.setItem("gp_draft_questions", legacy);
    sessionStorage.setItem("gp_questions:first", JSON.stringify([note]));
    sessionStorage.setItem("health_notes_draft:first", JSON.stringify([{ ...note, text: "First draft" }]));
    const view = render(show());
    await ready();
    expect(openList().getByText(/Private words/)).toBeVisible();
    expect(screen.getByText("First draft")).toBeVisible();
    expect(screen.queryByText(/Old question/)).toBeNull();
    api.account = { id: "second" };
    view.rerender(show());
    expect(screen.queryByText(/Private words/)).toBeNull();
    await ready();
    expect(openList().getByText(/Nothing here yet/)).toBeVisible();
    expect(screen.queryByText("First draft")).toBeNull();
    expect(sessionStorage.getItem("gp_questions")).toBe(legacy);
    expect(sessionStorage.getItem("gp_draft_questions")).toBe(legacy);
    expect(sessionStorage.getItem("gp_questions:second")).toBeNull();
  });

  it("sends confirmed human-readable questions and restores the source letter on return", async () => {
    render(show());
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Jump to Your Care" }));
    const save = screen.getAllByRole("button", { name: /key insight for my GP/ })[0];
    fireEvent.click(save);
    await screen.findByText("Saved for your GP list");
    fireEvent.click(save);
    await screen.findByText("Already on your GP list");
    const list = openList();
    const question = list.getByText(/could this be relevant for me/).textContent;
    fireEvent.click(list.getByRole("button", { name: /Send to GP Export/ }));
    const back = await screen.findByText("Back from /DoctorExport");
    expect(JSON.parse(sessionStorage.getItem("gp_draft_questions:first"))).toEqual([question]);
    fireEvent.click(back);
    await ready();
    expect(screen.getByRole("button", { name: "Jump to Your Care" })).toHaveAttribute("aria-current", "true");
    await waitFor(() => expect(opener()).toHaveFocus());
    fireEvent.click(openList().getByRole("button", { name: /Remove question/ }));
    await screen.findByText(/Nothing here yet/);
    expect(JSON.parse(sessionStorage.getItem("gp_questions:first"))).toEqual([]);
    expect(JSON.parse(sessionStorage.getItem("gp_draft_questions:first"))).toEqual([]);
  });

  it("keeps the list open if the export handoff write cannot be confirmed", async () => {
    sessionStorage.setItem("gp_questions:first", JSON.stringify([note]));
    render(show());
    await ready();
    const list = openList();
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {});
    fireEvent.click(list.getByRole("button", { name: /Send to GP Export/ }));
    expect(await list.findByRole("alert")).toHaveTextContent("couldn’t confirm");
    expect(list.getByText(/Private words/)).toBeVisible();
    expect(screen.queryByText("Back from /DoctorExport")).toBeNull();
  });

  it("withdraws stale details if the account changes during the last read", async () => {
    let done;
    api.entities.HydrationLog.filter.mockReturnValue(new Promise(resolve => { done = resolve; }));
    sessionStorage.setItem("gp_questions:first", JSON.stringify([note]));
    render(show());
    await waitFor(() => expect(api.entities.HydrationLog.filter).toHaveBeenCalled());
    api.auth.me.mockResolvedValue({ id: "second" });
    await act(async () => done([]));
    expect(await screen.findByRole("alert")).toHaveTextContent("verify your account");
    expect(screen.queryByText(/Private words/)).toBeNull();
    expect(api.auth.me).toHaveBeenCalledWith({ fresh: true });
  });

  it("distinguishes unavailable hydration from a verified empty week", async () => {
    api.entities.HydrationLog.filter.mockRejectedValueOnce(new Error("offline"));
    render(show());
    expect(await screen.findByText("Hydration unavailable.")).toBeVisible();
    expect(screen.getByText("No cycle dates yet.")).toBeVisible();
    expect(screen.queryByText(/0.0L/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No drinks logged this week yet.")).toBeVisible();
  });

  it("retains an unconfirmed health note in the owner’s tab until the profile readback succeeds", async () => {
    api.entities.UserProfile.update.mockResolvedValue(profile("first"));
    const view = render(show());
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Jump to Cycle & Life Stage" }));
    fireEvent.click(screen.getAllByRole("button", { name: /read more/i })[0]);
    const paragraph = document.querySelector('[id^="letter-section-"] p');
    fireEvent.touchStart(paragraph, { touches: [{ clientX: 60 }] });
    expect(await screen.findByText(/couldn’t confirm your note/)).toBeVisible();
    const [draft] = JSON.parse(sessionStorage.getItem("health_notes_draft:first"));
    expect(draft.text).toBe(paragraph.textContent);
    view.unmount();
    render(show());
    await ready();
    const list = openList();
    expect(list.getByText("Drafts in this tab")).toBeVisible();
    api.entities.UserProfile.filter.mockResolvedValue([{ ...profile("first"), health_notes: [draft] }]);
    fireEvent.click(list.getByRole("button", { name: "Retry note" }));
    expect(await list.findByText("Your saved notes")).toBeVisible();
    expect(list.queryByText("Drafts in this tab")).toBeNull();
    expect(api.entities.UserProfile.update).toHaveBeenCalledTimes(1);
  });
});
