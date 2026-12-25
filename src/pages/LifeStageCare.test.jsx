import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import LifeStageCare from "./LifeStageCare";

const api = vi.hoisted(() => ({
  owner: "first", account: vi.fn(), read: vi.fn(), create: vi.fn(), update: vi.fn(), generate: vi.fn(),
  rows: {}, profile: {},
}));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: api.owner } }) }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.account },
    entities: new Proxy({}, { get: (_, name) => ({
      filter: query => api.read(name, query),
      create: payload => api.create(name, payload),
      update: (id, patch) => api.update(name, id, patch),
    }) }),
    integrations: { Core: { InvokeLLM: api.generate } },
    functions: { invoke: api.generate },
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/utils/jessContext", () => ({ buildJessContext: vi.fn(async () => ({ prompt: "" })) }));
import { toast } from "sonner";

const button = name => screen.getByRole("button", { name });
afterEach(() => window.history.replaceState(null, ""));
function Source() {
  const location = useLocation();
  return <p>{location.pathname + location.search}</p>;
}
function page(search = "") {
  return <MemoryRouter initialEntries={["/Track?view=care", "/LifeStageCare" + search]}>
    <Routes>
      <Route path="/LifeStageCare" element={<LifeStageCare />} />
      <Route path="*" element={<Source />} />
    </Routes>
  </MemoryRouter>;
}
beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  api.owner = "first";
  api.rows = {};
  api.profile = {};
  api.account.mockImplementation(async () => ({ id: api.owner }));
  api.read.mockImplementation(async (name, query) => {
    if (name === "UserProfile") return [{ id: "profile", user_id: query.user_id, ...api.profile }];
    return (api.rows[name] || []).filter(row => Object.entries(query).every(([field, value]) => row[field] === value));
  });
  api.create.mockImplementation(async (name, payload) => {
    const row = { ...payload, id: "saved-" + name };
    (api.rows[name] ??= []).push(row);
    return row;
  });
  api.update.mockImplementation(async (name, id, patch) => {
    const row = api.rows[name].find(row => row.id === id);
    Object.assign(row, patch);
    return row;
  });
});

it("opens only the selected setup and returns to the exact source", async () => {
  window.history.replaceState({ idx: 1 }, "");
  render(page("?tab=menopause&section=setup"));
  expect(await screen.findByText("Menopause setup")).toBeVisible();
  expect(api.read).not.toHaveBeenCalledWith("PregnancyProfile", expect.anything());
  expect(screen.getByRole("link", { name: /Menopause & after/ })).toHaveAttribute("href", "/Community?circle=menopause");
  fireEvent.click(button("Back"));
  expect(screen.getByText("/Track?view=care")).toBeVisible();
});

it("defaults to the verified life stage on a bare link and never starts generation on open", async () => {
  api.profile = { life_stage: "post-menopause" };
  render(page());
  await screen.findByText("HRT today");
  expect(button("Menopause")).toHaveAttribute("aria-pressed", "true");
  expect(api.generate).not.toHaveBeenCalled();
  expect(button("Get tips")).toBeDisabled();
});

it("keeps a failed read distinct from a new setup and retries the active stage", async () => {
  const read = api.read.getMockImplementation();
  api.read.mockImplementationOnce(read).mockImplementationOnce(async () => { throw new Error("Offline"); });
  render(page("?tab=pregnancy&section=setup"));
  expect(await screen.findByRole("alert")).toHaveTextContent("care records");
  expect(screen.queryByRole("button", { name: "Save setup" })).toBeNull();
  fireEvent.click(button("Try again"));
  expect(await screen.findByText("Pregnancy setup")).toBeVisible();
});

it("uses the account profile for the teen notice, never the pregnancy form", async () => {
  api.profile = { is_under_18: true };
  render(page("?tab=pregnancy&section=setup"));
  expect(await screen.findByRole("note")).toHaveAttribute("data-teen-nudge", "pregnancy");
});

it("does not display a foreign pregnancy record or register a successful save", async () => {
  const read = api.read.getMockImplementation();
  api.read.mockImplementation((name, query) => name === "PregnancyProfile"
    ? [{ user_id: "other", id: "foreign", notes: "Other account" }] : read(name, query));
  render(page("?tab=pregnancy&section=setup"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByDisplayValue("Other account")).toBeNull();
  expect(api.create).not.toHaveBeenCalled();
});

it("retains a daily draft through a lost acknowledgement and reconciles the original write", async () => {
  const create = api.create.getMockImplementation();
  api.create.mockImplementationOnce(async (...args) => {
    await create(...args);
    throw new Error("Connection lost");
  });
  render(page("?tab=pregnancy&section=checkin"));
  const input = await screen.findByPlaceholderText("Anything else from today");
  fireEvent.change(input, { target: { value: "A private note" } });
  fireEvent.click(button("Save today's log"));
  await screen.findByRole("alert");
  expect(input).toHaveValue("A private note");
  expect(toast.success).not.toHaveBeenCalled();
  fireEvent.click(button("Save today's log"));
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Today’s log saved"));
  expect(api.create).toHaveBeenCalledTimes(1);
  expect(api.update).not.toHaveBeenCalled();
});

it("withholds success if the store drops a menopause field and preserves the draft", async () => {
  const create = api.create.getMockImplementation();
  api.create.mockImplementationOnce(async (name, payload) => {
    const row = await create(name, payload);
    delete row.libido;
    return row;
  });
  render(page("?tab=menopause&section=checkin"));
  const note = await screen.findByPlaceholderText("Notes from today");
  fireEvent.change(note, { target: { value: "Draft" } });
  fireEvent.click(button("Save today's log"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(note).toHaveValue("Draft");
  expect(toast.success).not.toHaveBeenCalled();
});

it("keeps the device checklist private and ignores the unowned legacy key", async () => {
  localStorage.setItem("hospital_bag", JSON.stringify(["Phone charger"]));
  const view = render(page("?tab=pregnancy&section=bag"));
  const item = await screen.findByRole("button", { name: "Phone charger" });
  expect(item).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(item);
  await waitFor(() => expect(item).toHaveAttribute("aria-pressed", "true"));
  api.owner = "second";
  view.rerender(page("?tab=pregnancy&section=bag"));
  expect(await screen.findByRole("button", { name: "Phone charger" })).toHaveAttribute("aria-pressed", "false");
  expect(localStorage.getItem("hospital_bag")).toBe('["Phone charger"]');
});

it("drops the old owner’s in-flight saves before updating the new account", async () => {
  let finish;
  api.create.mockImplementationOnce((name, row) => new Promise(resolve => {
    finish = () => resolve({ ...row, id: "old" });
  }));
  const view = render(page("?tab=menopause&section=setup"));
  fireEvent.change(await screen.findByPlaceholderText("Important notes"), { target: { value: "First person" } });
  fireEvent.click(button("Save setup"));
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  api.owner = "second";
  view.rerender(page("?tab=menopause&section=setup"));
  expect(await screen.findByPlaceholderText("Important notes")).toHaveValue("");
  await act(async () => finish());
  expect(toast.success).not.toHaveBeenCalled();
});

it("keeps the cached report available when AI or health permission is off", async () => {
  api.profile = { consent_ai_processing: true, consent_health_data: false };
  const read = api.read.getMockImplementation();
  api.read.mockImplementation((name, query) => name === "MenopauseWeeklyReport"
    ? [{ id: "report", ...query, report_data: { ai_summary: "Saved earlier." } }] : read(name, query));
  render(page("?tab=menopause&section=report"));
  expect(await screen.findByText("Saved earlier.")).toBeVisible();
  expect(button("Refresh")).toBeDisabled();
  expect(button("Copy for appointment")).toBeEnabled();
  expect(api.generate).not.toHaveBeenCalled();
});

it("keeps the previous report after a stale same-ID readback and verifies the retry", async () => {
  api.profile = { consent_ai_processing: true, consent_health_data: true };
  const read = api.read.getMockImplementation();
  let value = "Earlier report";
  api.read.mockImplementation((name, query) => name === "MenopauseWeeklyReport"
    ? [{ id: "report", ...query, report_data: { ai_summary: value } }] : read(name, query));
  api.generate.mockImplementation(async (name, payload) => ({
    data: { success: true, confirmed: true, report: {
      user_id: payload.user_id, week_start: payload.week_start, id: "report",
      report_data: { ai_summary: "New report" },
    } },
  }));
  render(page("?tab=menopause&section=report"));
  expect(await screen.findByText("Earlier report")).toBeVisible();
  fireEvent.click(button("Refresh"));
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(screen.getByText("Earlier report")).toBeVisible();
  expect(screen.queryByText("New report")).toBeNull();
  value = "New report";
  fireEvent.click(button("Refresh"));
  expect(await screen.findByText("New report")).toBeVisible();
  expect(api.generate).toHaveBeenCalledWith("generateMenopauseWeeklySummary", expect.objectContaining({
    user_id: "first", report_id: "report", force: true,
  }));
});

it("withholds a late support reflection if consent changes during generation", async () => {
  api.profile = { consent_ai_processing: true, consent_health_data: true };
  let finish;
  api.generate.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  render(page("?tab=menopause"));
  fireEvent.click(await screen.findByRole("button", { name: "Generate support summary" }));
  await waitFor(() => expect(api.generate).toHaveBeenCalledOnce());
  api.profile.consent_health_data = false;
  await act(async () => finish("Private reflection"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText("Private reflection")).toBeNull();
});

it("rechecks AI consent before generating even if the first profile allowed it", async () => {
  api.profile = { consent_ai_processing: true, consent_health_data: true };
  render(page("?tab=menopause&section=report"));
  const generate = await screen.findByRole("button", { name: "Generate" });
  api.profile = { consent_ai_processing: false };
  fireEvent.click(generate);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(api.generate).not.toHaveBeenCalled();
});

it("keeps the HRT controls unselected until the actual medication row is verified", async () => {
  api.create.mockImplementationOnce(async () => ({ id: "claimed" }));
  render(page("?tab=menopause"));
  const taken = await screen.findByRole("button", { name: "Taken" });
  await waitFor(() => expect(taken).toBeEnabled());
  fireEvent.click(taken);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(taken).toHaveAttribute("aria-pressed", "false");
  expect(button("Not yet")).toHaveAttribute("aria-pressed", "false");
});

it("keeps the check-in answers and avoids a second write when MRS could have saved", async () => {
  api.create.mockRejectedValueOnce(new Error("Connection lost"));
  render(page("?tab=menopause"));
  const checkin = await screen.findByRole("button", { name: "Take monthly check-in" });
  await waitFor(() => expect(checkin).toBeEnabled());
  fireEvent.click(checkin);
  screen.getAllByRole("button", { name: "None" }).forEach(control => fireEvent.click(control));
  fireEvent.click(button(/See my score/));
  expect(await screen.findByRole("alert")).toHaveTextContent("draft");
  expect(api.create).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/11 of 11 answered/)).toBeVisible();
});

it("does not claim a weekly report was copied when the clipboard refuses it", async () => {
  const clipboard = { writeText: vi.fn().mockRejectedValue(new Error("Denied")) };
  const previous = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
  const read = api.read.getMockImplementation();
  api.read.mockImplementation((name, query) => name === "MenopauseWeeklyReport"
    ? [{ id: "report", ...query, report_data: { top_symptoms: ["Sleep"] } }] : read(name, query));
  try {
    render(page("?tab=menopause&section=report"));
    fireEvent.click(await screen.findByRole("button", { name: "Copy for appointment" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("copy the report");
    expect(screen.queryByText("Copied")).toBeNull();
    expect(api.generate).not.toHaveBeenCalled();
  } finally {
    if (previous) Object.defineProperty(navigator, "clipboard", previous);
    else delete navigator.clipboard;
  }
});

it("keeps a timed movement session available for retry after a rejected save", async () => {
  api.create.mockRejectedValueOnce({ status: 422 });
  render(page("?tab=pregnancy&section=kicks"));
  fireEvent.click(await screen.findByRole("button", { name: "Start session" }));
  fireEvent.click(button("Add movement"));
  fireEvent.click(button("End + Save session"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(toast.success).not.toHaveBeenCalled();
  fireEvent.click(button("Retry save"));
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Kick session saved"));
  expect(api.rows.PregnancyKickSession[0].kicks).toBe(1);
});
