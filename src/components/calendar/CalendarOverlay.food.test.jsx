import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { format } from "date-fns";

const api = vi.hoisted(() => ({ invoke: vi.fn(), me: vi.fn(), profiles: vi.fn(), read: vi.fn(), create: vi.fn(), get: vi.fn() }));
vi.mock("@/api/base44Client", () => ({ base44: {
  auth: { me: api.me }, entities: { UserProfile: { filter: api.profiles }, HydrationLog: { create: api.create, get: api.get } }, functions: { invoke: api.invoke },
} }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: "owner" } }) }));
vi.mock("./loggerWrites", async importOriginal => ({
  ...await importOriginal(), loadMonthEntries: api.read, loadProfile: async () => null,
}));
import CalendarOverlay, { FoodLogSheet, cycleDayFor, cyclePhase, setLiveProfile } from "./CalendarOverlay";

const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

afterEach(() => { vi.restoreAllMocks(); api.invoke.mockReset(); api.me.mockReset(); api.profiles.mockReset(); setLiveProfile(null); });

it("releases the calendar and ignores a late month read when browser Back leaves its page", async () => {
  const read = deferred();
  api.me.mockResolvedValue({ id: "owner" });
  api.read.mockReturnValueOnce(read.promise);
  render(<CalendarOverlay launch={{ logToday: true }} />);
  await screen.findByRole("dialog", { name: /^Log / });
  await waitFor(() => expect(api.read).toHaveBeenCalledOnce());
  expect(document.body.style.position).toBe("fixed");
  fireEvent(window, new PopStateEvent("popstate"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.body.style.position).not.toBe("fixed");
  await act(async () => read.resolve({}));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("keeps a DayRun selection after a stale acknowledgement and checks it once on retry", async () => {
  api.me.mockResolvedValue({ id: "owner" });
  api.read.mockResolvedValue({});
  api.create.mockImplementationOnce(async body => ({ id: "glass", ...body, amount_ml: 100 }));
  render(<CalendarOverlay launch={{ logToday: true }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Log the day" }));
  fireEvent.click(screen.getByRole("button", { name: "Add a glass of water" }));
  const save = screen.getByRole("button", { name: /Save the day/ });
  fireEvent.click(save);
  fireEvent.click(save);
  expect((await screen.findByRole("alert")).textContent).toMatch(/confirmed/);
  expect(screen.getByText("1 glass")).toBeTruthy();
  expect(api.create).toHaveBeenCalledOnce();
  api.get.mockResolvedValueOnce({ id: "glass", ...api.create.mock.calls[0][0] });
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(api.get).toHaveBeenCalledWith("glass");
  expect(api.create).toHaveBeenCalledOnce();
});

it("returns to the original calendar action and keeps a typed note after Back", async () => {
  api.me.mockResolvedValue({ id: "owner" });
  api.read.mockResolvedValue({});
  render(<CalendarOverlay launch={{}} />);
  const click = name => fireEvent.click(screen.getByRole("button", { name }));
  await screen.findByRole("dialog", { name: "Calendar" });
  click("Log a period");
  click("Back");
  expect(screen.getByRole("button", { name: "Log a period" })).toHaveFocus();
  click("Log for today");
  const note = () => screen.getByRole("textbox", { name: "What do you want to note?" });
  fireEvent.change(note(), { target: { value: "My private draft" } });
  click("Continue");
  click("Back");
  expect(note()).toHaveFocus();
  expect(note()).toHaveValue("My private draft");
  click("Back to calendar");
  expect(screen.getByRole("button", { name: "Log for today" })).toHaveFocus();
});

it("retries unavailable calendar data without dismissing the selected day", async () => {
  api.read.mockClear();
  api.me.mockResolvedValueOnce({ id: "owner", success: false }).mockResolvedValue({ id: "owner" });
  api.read.mockResolvedValue({});
  render(<CalendarOverlay launch={{ logToday: true }} />);
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(api.read).not.toHaveBeenCalled();
  fireEvent.click(retry);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Try again" })).toBeNull());
  expect(screen.getByRole("dialog", { name: /^Log / })).toBeVisible();
});

it("counts UK spring clock-change dates as separate calendar days", () => {
  const previousTimezone = process.env.TZ;
  process.env.TZ = "Europe/London";
  try {
    setLiveProfile({ last_period_start_date: "2026-03-29", cycle_avg_length: 28, period_length: 1 });
    expect(cycleDayFor("2026-03-29")).toBe(1);
    expect(cycleDayFor("2026-03-30")).toBe(2);
    expect(cyclePhase("2026-03-29")).toBe("menstrual");
    expect(cyclePhase("2026-03-30")).toBe("follicular");
  } finally { process.env.TZ = previousTimezone; }
});

it("keeps reviewed food words and ignores a removed photo's late analysis", async () => {
  api.me.mockResolvedValue({ id: "owner" });
  api.profiles.mockResolvedValue([{ id: "profile", user_id: "owner", consent_ai_processing: true }]);
  const previousImage = globalThis.Image;
  globalThis.Image = class {
    width = 1;
    height = 1;
    set src(_) { queueMicrotask(() => this.onload?.()); }
  };
  const oldPhoto = deferred();
  const newPhoto = deferred();
  api.invoke.mockReturnValueOnce(oldPhoto.promise).mockReturnValueOnce(newPhoto.promise);
  const onConfirm = vi.fn();
  try {
    const { container } = render(<FoodLogSheet ownerId="owner" sheet={{ date: format(new Date(), "yyyy-MM-dd"), mode: "log", initialMeal: "lunch", photoUrl: "data:image/png;base64,QQ==", suggested: "Reviewed soup", initialWords: "Soup I made at home" }} onBack={vi.fn()} onClose={vi.fn()} onConfirm={onConfirm} />);
    expect(screen.getByText("Reviewed soup")).toBeVisible();
    expect(screen.getByPlaceholderText("Anything to remember about this meal…")).toHaveValue("Soup I made at home");
    expect(screen.queryByText("Favourites")).not.toBeInTheDocument();
    expect(screen.queryByText("Recent")).not.toBeInTheDocument();
    expect(api.invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Analyse photo with AI" }));
    await waitFor(() => expect(api.invoke).toHaveBeenCalledTimes(1));
    expect(api.invoke).toHaveBeenCalledWith("analyzeMealPhoto", expect.objectContaining({ user_id: "owner", mode: "meal" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove food photo" }));
    fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [new File(["new plate"], "plate.png", { type: "image/png" })] } });
    const analyse = await screen.findByRole("button", { name: "Analyse photo with AI" });
    expect(api.invoke).toHaveBeenCalledTimes(1);
    fireEvent.click(analyse);
    await waitFor(() => expect(api.invoke).toHaveBeenCalledTimes(2));
    await act(async () => newPhoto.resolve({ data: { items: [{ name: "Rice" }] } }));
    await act(async () => oldPhoto.resolve({ data: { items: [{ name: "Old peanuts" }] } }));
    expect(screen.getByText("Rice")).toBeVisible();
    expect(screen.queryByText("Old peanuts")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Log lunch/ }));
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ mealType: "lunch", notes: "Soup I made at home", items: [{ name: "Reviewed soup", portion: "Medium" }, { name: "Rice", portion: "Medium" }] }));
  } finally { globalThis.Image = previousImage; }
});

it("allows a manual food entry without sending a photo when consent is off", async () => {
  api.me.mockResolvedValue({ id: "owner" });
  api.profiles.mockResolvedValue([{ id: "profile", user_id: "owner", consent_ai_processing: false }]);
  const onConfirm = vi.fn();
  const previousImage = globalThis.Image;
  const resize = vi.fn();
  globalThis.Image = class { set src(_) { resize(); queueMicrotask(() => this.onerror?.()); } };
  try {
    render(<FoodLogSheet ownerId="owner" sheet={{ date: format(new Date(), "yyyy-MM-dd"), mode: "log",
      initialMeal: "lunch", photoUrl: "data:image/png;base64,QQ==", suggested: "Reviewed soup" }}
      onBack={vi.fn()} onClose={vi.fn()} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("button", { name: "Analyse photo with AI" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Photo analysis is unavailable");
    expect(api.invoke).not.toHaveBeenCalled();
    expect(resize).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Log lunch/ }));
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ items: [{ name: "Reviewed soup", portion: "Medium" }] }));
  } finally { globalThis.Image = previousImage; }
});
