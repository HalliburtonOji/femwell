import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { PlannerDayView, DayActionsSheet } from "./PlannerDayView";

const api = vi.hoisted(() => ({ me: vi.fn(), filter: vi.fn(), update: vi.fn(), delete: vi.fn(), open: vi.fn() }));
vi.mock("@/api/base44Client", () => ({ base44: { auth: { me: api.me }, entities: { PlannerItems: api } } }));
vi.mock("@/components/loggerState", () => ({ openLogger: api.open }));

const date = "2026-03-15";
const stored = {
  user_id: "owner", date, id: "block", title: "A quiet hour", time: "19:10", notes: "d:7;A pause",
  source: "lifestyle", ref: "joy:kettle", category: "wellbeing", repeat: "weekly", is_completed: false,
};
let row;
beforeEach(() => {
  vi.resetAllMocks();
  row = { ...stored };
  api.me.mockResolvedValue({ id: "owner" });
  api.filter.mockImplementation(async () => row ? [row] : []);
  api.update.mockImplementation(async (_, patch) => { row = { ...row, ...patch }; return row; });
  api.delete.mockImplementation(async () => { row = null; });
});
afterEach(() => vi.useRealTimers());

const renderDay = (onClose = vi.fn()) => render(<PlannerDayView dateISO={date} userId="owner" onClose={onClose} />);
const button = (name, root = screen) => root.getByRole("button", { name, exact: true });
async function edit() {
  renderDay();
  const block = await screen.findByRole("button", { name: /A quiet hour/ });
  expect(block).toHaveAttribute("data-planner-block", "block");
  fireEvent.click(block);
  return within(screen.getByRole("dialog", { name: "Edit planned block" }));
}

describe("Today calendar day actions", () => {
  it("carries the selected date to all loggers and keeps symptoms off future days", () => {
    const props = { onClose: vi.fn(), onPlanDay: vi.fn() };
    const view = render(<DayActionsSheet dateISO="2020-02-28" {...props} />);
    for (const [label, action] of [["Add to plan", "event"], ["Log a meal", "meal"], ["Log a symptom", "symptom"]]) {
      expect(button(label)).toHaveAttribute("data-day-action", action);
      fireEvent.click(button(label));
      expect(api.open).toHaveBeenLastCalledWith(action, { date: "2020-02-28", scope: "today-calendar" });
    }
    fireEvent.click(button("Plan this day, hour by hour"));
    expect(props.onPlanDay).toHaveBeenCalledOnce();
    view.rerender(<DayActionsSheet dateISO="2099-01-02" {...props} />);
    expect(screen.queryByRole("button", { name: "Log a symptom" })).not.toBeInTheDocument();
  });

  it("sends the precise free hour while the header keeps the time optional", async () => {
    renderDay();
    const slot = await screen.findByRole("button", { name: "Add at 10 AM" });
    expect(slot).toHaveAttribute("data-planner-hour", "10");
    fireEvent.click(slot);
    expect(api.open).toHaveBeenLastCalledWith("event", { date, time: "10:00", scope: "today-calendar" });
    fireEvent.click(button("Add to this day"));
    expect(api.open).toHaveBeenLastCalledWith("event", { date, scope: "today-calendar" });
  });

  it("updates the today heading while retaining the open block and edit draft", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 15, 23, 50));
    const editor = await edit();
    const title = editor.getByRole("textbox", { name: "Title" });
    fireEvent.change(title, { target: { value: "Keep this draft" } });
    vi.setSystemTime(new Date(2026, 2, 16));
    act(() => window.dispatchEvent(new Event("focus")));
    expect(title).toHaveValue("Keep this draft");
    fireEvent.click(button("Close", editor));
    expect(screen.getByText("Plan this day, hour by hour")).toBeVisible();
    expect(api.filter).toHaveBeenCalledOnce();
  });

  it("keeps a failed read distinct from an empty day, then retries", async () => {
    api.filter.mockRejectedValueOnce(new Error("Offline"));
    renderDay();
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t load");
    expect(screen.queryByRole("button", { name: "Add at 10 AM" })).not.toBeInTheDocument();
    fireEvent.click(button("Try again"));
    expect(await screen.findByRole("button", { name: /A quiet hour/ })).toBeVisible();
    expect(api.filter).toHaveBeenCalledTimes(2);
  });

  it.each(["partial", "failed", "duplicate", "foreign"])("keeps %s schedule data hidden until verified retry", async type => {
    const rows = [row];
    if (type === "duplicate") rows.push(row);
    else if (type === "foreign") rows.push({ ...row, user_id: "other", id: "other" });
    else rows[type] = true;
    api.filter.mockResolvedValueOnce(rows);
    renderDay();
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t load");
    expect(screen.queryByText(row.title)).toBeNull();
    fireEvent.click(button("Try again"));
    expect(await screen.findByRole("button", { name: /A quiet hour/ })).toBeVisible();
    expect(api.me).toHaveBeenLastCalledWith({ fresh: true });
  });

  it("does not close the editor after a failed receipt, then reconciles without another write", async () => {
    const editor = await edit();
    api.update.mockImplementationOnce(async (_, patch) => {
      row = { ...row, ...patch };
      return { failed: true };
    });
    fireEvent.change(editor.getByRole("textbox", { name: "Title" }), { target: { value: "New title" } });
    fireEvent.click(button("Save", editor));
    expect(await editor.findByRole("alert")).toHaveTextContent("Your draft is still here");
    fireEvent.click(button("Save", editor));
    expect(await screen.findByRole("button", { name: /New title/ })).toBeVisible();
    expect(api.update).toHaveBeenCalledOnce();
  });

  it("moves both time fields on a legacy block", async () => {
    row.start_time = row.time;
    const editor = await edit();
    fireEvent.change(editor.getByRole("combobox", { name: "Hour" }), { target: { value: "9" } });
    fireEvent.click(button("Save", editor));
    expect(await screen.findByRole("button", { name: /09:00/ })).toBeVisible();
    expect(row).toMatchObject({ start_time: "09:00", time: "09:00" });
  });

  it.each([
    [{ hour: 10 }, /Add at 10 AM/],
    [{ hour: 10, blockId: "block" }, /A quiet hour/],
  ])("restores focus to the actual slot or saved block after the data arrives", async (returnTarget, name) => {
    const props = { dateISO: date, userId: "owner", onClose: vi.fn() };
    const view = render(<PlannerDayView {...props} returnTarget={returnTarget} />);
    const target = await screen.findByRole("button", { name });
    await waitFor(() => expect(target).toHaveFocus());
    const back = button("Back");
    back.focus();
    view.rerender(<PlannerDayView {...props} returnTarget={{ ...returnTarget }} />);
    expect(back).toHaveFocus();
  });

  it("times out a stalled read and ignores the late response after retry", async () => {
    vi.useFakeTimers();
    let finish;
    api.filter.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    renderDay();
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    expect(screen.getByRole("alert")).toBeVisible();
    fireEvent.click(button("Try again"));
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    await act(async () => { finish([]); });
    expect(screen.getByRole("button", { name: /A quiet hour/ })).toBeVisible();
  });

  it("preserves exact minutes, unusual duration, original category and provenance on a title-only save", async () => {
    const editor = await edit();
    expect(editor.getByRole("combobox", { name: "Hour" })).toHaveDisplayValue("7:10 PM");
    expect(editor.getByRole("combobox", { name: "Duration (min)" })).toHaveValue("7");
    fireEvent.change(editor.getByRole("textbox", { name: "Title" }), { target: { value: "An evening call" } });
    fireEvent.click(button("Save", editor));
    expect(await screen.findByRole("button", { name: /An evening call/ })).toBeVisible();
    expect(api.update).toHaveBeenCalledWith("block", { title: "An evening call" });
    expect(api.filter).toHaveBeenLastCalledWith({ user_id: "owner", id: "block", date }, "-created_date", 2);
    expect(row).toEqual({ ...stored, title: "An evening call" });
  });

  it("writes a supported category and retains user notes when changing the type and hour", async () => {
    const editor = await edit();
    fireEvent.click(button("Event", editor));
    fireEvent.change(editor.getByRole("combobox", { name: "Hour" }), { target: { value: "10" } });
    fireEvent.click(button("Save", editor));
    expect(await screen.findByRole("button", { name: /10:00.*Event/ })).toBeVisible();
    expect(row).toEqual({ ...stored, category: "personal", notes: "t:event;d:7;A pause", time: "10:00" });
  });

  it("keeps a rejected edit open, prevents double submission and confirms a lost acknowledgement on retry", async () => {
    const editor = await edit();
    api.update.mockImplementationOnce(async (_, patch) => {
      row = { ...row, ...patch };
      throw new Error("Offline");
    });
    fireEvent.change(editor.getByRole("textbox", { name: "Title" }), { target: { value: "Revised title" } });
    fireEvent.click(button("Save", editor));
    expect(button("Save", editor)).toBeDisabled();
    expect(await editor.findByRole("alert")).toHaveTextContent("Your draft is still here");
    expect(editor.getByRole("textbox", { name: "Title" })).toHaveValue("Revised title");
    fireEvent.click(button("Save", editor));
    expect(await screen.findByRole("button", { name: /Revised title/ })).toBeVisible();
    expect(api.update).toHaveBeenCalledOnce();
  });

  it("does not report a deletion while the original row remains", async () => {
    const editor = await edit();
    api.delete.mockResolvedValueOnce({ id: "block" });
    fireEvent.click(button("Delete", editor));
    expect(await editor.findByRole("alert")).toHaveTextContent("couldn’t confirm removal");
    fireEvent.click(button("Delete", editor));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit planned block" })).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /A quiet hour/ })).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Add at 7 PM" })).toBeVisible();
  });

  it("stops a changed account or changed source before a write", async () => {
    const editor = await edit();
    api.me.mockResolvedValueOnce({ id: "someone-else" });
    fireEvent.click(button("Delete", editor));
    expect(await editor.findByRole("alert")).toBeVisible();
    row = { ...row, ref: "joy:other" };
    fireEvent.click(button("Delete", editor));
    expect(await editor.findByRole("alert")).toHaveTextContent("This plan changed");
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("does not acknowledge a removal when the source is missing before the first attempt", async () => {
    const editor = await edit();
    row = null;
    fireEvent.click(button("Delete", editor));
    expect(await editor.findByRole("alert")).toHaveTextContent("This plan changed");
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("keeps the draft visible when the server returns the original title after a write", async () => {
    const editor = await edit();
    api.update.mockResolvedValueOnce({ id: "block" });
    fireEvent.change(editor.getByRole("textbox", { name: "Title" }), { target: { value: "New title" } });
    fireEvent.click(button("Save", editor));
    expect(await editor.findByRole("alert")).toHaveTextContent("Your draft is still here");
    expect(editor.getByRole("textbox", { name: "Title" })).toHaveValue("New title");
    expect(row.title).toBe(stored.title);
  });

  it("closes only the editor on Escape, then the schedule on the next Escape", async () => {
    const onClose = vi.fn();
    renderDay(onClose);
    const block = await screen.findByRole("button", { name: /A quiet hour/ });
    block.focus();
    fireEvent.click(block);
    fireEvent.keyDown(document.activeElement, { key: "Escape" });
    await waitFor(() => expect(block).toHaveFocus());
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(block, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
