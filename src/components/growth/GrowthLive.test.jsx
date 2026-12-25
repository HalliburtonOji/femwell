import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DayOffLive, GardenGrowth, IntentionLive } from "./GrowthLive";
import { DAYOFF_ACTIVITIES } from "@/components/demos/growthKit";

const api = vi.hoisted(() => ({
  auth: { me: vi.fn() },
  entities: {
    Intention: { filter: vi.fn(), create: vi.fn(), update: vi.fn() },
    PersonalTasks: { filter: vi.fn(), create: vi.fn() },
    Goal: { filter: vi.fn() },
    BucketItem: { filter: vi.fn() },
    HabitLogs: { filter: vi.fn() },
  },
}));
vi.mock("@/api/base44Client", () => ({ base44: api }));
const { Intention, PersonalTasks } = api.entities;
const day = new Date().toLocaleDateString("en-CA");
const row = { id: "intent", day_key: day, user_id: "a", text: "Keep a little space", source: "freetext", reflection: "" };
const openIntent = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Set today's intention" }));
  const sheet = screen.getByRole("dialog", { name: "What do you want to plant today?" });
  fireEvent.change(within(sheet).getByRole("textbox"), { target: { value: row.text } });
  return within(sheet);
};

beforeEach(() => {
  vi.resetAllMocks();
  api.auth.me.mockResolvedValue({ id: "a" });
  Intention.filter.mockResolvedValue([]);
  Intention.create.mockResolvedValue(row);
  PersonalTasks.filter.mockResolvedValue([]);
});

describe("Garden growth", () => {
  it("reuses the Garden owner and verifies the account after both private reads, before checking missions", async () => {
    api.entities.Goal.filter.mockResolvedValue([{ id: "goal", user_id: "a", title: "My private goal" }]);
    api.entities.BucketItem.filter.mockResolvedValue([]);
    api.entities.HabitLogs.filter.mockResolvedValue([]);
    api.auth.me.mockResolvedValue({ id: "b" });
    render(<GardenGrowth ownerId="a" />);
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(api.auth.me).toHaveBeenCalledTimes(1);
    expect(api.auth.me).toHaveBeenCalledWith({ fresh: true });
    expect(api.entities.Goal.filter).not.toHaveBeenCalled();
    expect(api.entities.BucketItem.filter).not.toHaveBeenCalled();
    expect(api.entities.HabitLogs.filter).not.toHaveBeenCalled();
    expect(screen.queryByText("My private goal")).toBeNull();
    api.auth.me.mockResolvedValue({ id: "a" });
    fireEvent.click(retry);
    await screen.findByRole("button", { name: "Add a goal" });
    await waitFor(() => expect(api.entities.HabitLogs.filter).toHaveBeenCalledTimes(1));
  });
});

describe("Today’s intention", () => {
  it.each([[{ ...row, user_id: "b" }], [{ ...row, day_key: "2020-01-01" }], [row, row]])(
    "does not treat a foreign, stale or ambiguous response as an empty day %#", async (...rows) => {
      Intention.filter.mockResolvedValue(rows);
      render(<IntentionLive userId="a" />);
      await screen.findByRole("alert");
      expect(screen.queryByText(/Keep a little space/)).toBeNull();
      expect(screen.queryByRole("button", { name: /Set today's intention/ })).toBeNull();
      Intention.filter.mockResolvedValue([]);
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await screen.findByRole("button", { name: "Set today's intention" });
      expect(Intention.create).not.toHaveBeenCalled();
    });

  it("returns focus to the opener and keeps the draft after dismissal", async () => {
    render(<IntentionLive userId="a" />);
    const dialog = await openIntent();
    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    const opener = screen.getByRole("button", { name: "Set today's intention" });
    await waitFor(() => expect(opener).toHaveFocus());
    fireEvent.click(opener);
    expect(screen.getByRole("textbox")).toHaveValue(row.text);
  });

  it("retains a draft until the exact saved intention is visible and never duplicates on retry", async () => {
    render(<IntentionLive userId="a" />);
    const dialog = await openIntent();
    fireEvent.click(dialog.getByRole("button", { name: "Plant it" }));
    await dialog.findByRole("alert");
    expect(dialog.getByRole("textbox")).toHaveValue(row.text);
    expect(screen.queryByText("Tended today")).toBeNull();
    Intention.filter.mockResolvedValue([row]);
    fireEvent.click(dialog.getByRole("button", { name: "Plant it" }));
    await screen.findByRole("button", { name: "Reflect tonight" });
    expect(Intention.create).toHaveBeenCalledTimes(1);
    expect(api.auth.me).toHaveBeenLastCalledWith({ fresh: true });
  });

  it("keeps the reflection open while the service fails and confirms it on retry", async () => {
    Intention.filter.mockResolvedValue([row]);
    Intention.update.mockRejectedValueOnce(new Error("offline"));
    render(<IntentionLive userId="a" />);
    fireEvent.click(await screen.findByRole("button", { name: "Reflect tonight" }));
    const choose = screen.getByRole("button", { name: /It rested/ });
    fireEvent.click(choose);
    await screen.findByRole("alert");
    expect(screen.queryByText("Tended today")).toBeNull();
    Intention.update.mockImplementation(async (id, patch) => {
      const saved = { ...row, ...patch, id };
      Intention.filter.mockResolvedValue([saved]);
      return saved;
    });
    fireEvent.click(choose);
    await screen.findByText("Tended today");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("ignores a late owned row after switching to a different user", async () => {
    let finish;
    Intention.filter.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const view = render(<IntentionLive userId="a" />);
    api.auth.me.mockResolvedValue({ id: "b" });
    view.rerender(<IntentionLive userId="b" />);
    await screen.findByRole("button", { name: "Set today's intention" });
    await act(async () => finish([row]));
    expect(screen.queryByText(/Keep a little space/)).toBeNull();
  });
});

describe("A day for you", () => {
  it("requires an owner and never announces an anonymous save", () => {
    render(<DayOffLive />);
    expect(screen.getByRole("status")).toHaveTextContent("Sign in");
    expect(screen.queryByText("Saved for the day")).toBeNull();
    expect(PersonalTasks.create).not.toHaveBeenCalled();
  });

  it("keeps a failed day-off save retryable and remembers each activity independently", async () => {
    PersonalTasks.create.mockRejectedValueOnce(new Error("offline")).mockImplementation(async fields => {
      const saved = { id: "task", ...fields };
      PersonalTasks.filter.mockResolvedValue([saved]);
      return saved;
    });
    render(<DayOffLive userId="a" />);
    fireEvent.click(screen.getByRole("button", { name: "Save it for the day" }));
    await screen.findByRole("alert");
    expect(screen.queryByText("Saved for the day")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Saved for the day");
    for (let i = 0; i < DAYOFF_ACTIVITIES.length; i++) {
      fireEvent.click(screen.getByRole("button", { name: "Show me another" }));
    }
    expect(screen.getByText("Saved for the day")).toBeVisible();
    expect(PersonalTasks.create).toHaveBeenCalledTimes(2);
  });

  it("does not update a switched account after the final read settles", async () => {
    PersonalTasks.create.mockImplementation(async fields => {
      const saved = { id: "task", ...fields };
      PersonalTasks.filter.mockResolvedValue([saved]);
      api.auth.me.mockResolvedValue({ id: "b" });
      return saved;
    });
    render(<DayOffLive userId="a" />);
    fireEvent.click(screen.getByRole("button", { name: "Save it for the day" }));
    await screen.findByRole("alert");
    expect(screen.queryByText("Saved for the day")).toBeNull();
  });
});
