import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import ProgramsHub from "./ProgramsHub";

vi.mock("@/lib/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn() },
    functions: { invoke: vi.fn() },
    entities: {
      Programs: { filter: vi.fn() },
      ProgramDays: { filter: vi.fn() },
      ProgramTasks: { filter: vi.fn() },
      Entitlements: { filter: vi.fn() },
      UserPrograms: { filter: vi.fn(), update: vi.fn() },
      UserProfile: { filter: vi.fn() },
      ProgramRecommendations: { filter: vi.fn() },
    },
  },
}));

const owner = { id: "member" };
const source = "/ProgramsHubClassic";
const sleep = { id: "1", program_key: "sleep&rest", title: "Sleep well", duration_days: 3, is_featured: true };
const plus = { id: "2", program_key: "plus", title: "Calm", access_tier: "plus" };
const done = { id: "3", program_key: "done", title: "Move", duration_days: 4 };
const membership = { id: "m", user_id: owner.id, program_id: sleep.id, status: "active", current_day: 2 };
const { entities } = base44;

function renderHub() {
  const router = createMemoryRouter([
    { path: source, element: <ProgramsHub /> },
    { path: "/ProgramDay", element: <p>Day</p> },
    { path: "/ProgramDetail", element: <p>Detail</p> },
    { path: "/Upgrade", element: <p>Upgrade</p> },
  ], { initialEntries: [source] });
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  useAuth.mockReturnValue({ user: owner, isAuthenticated: true });
  base44.auth.me.mockResolvedValue(owner);
  Object.values(entities).forEach(entity => entity.filter.mockResolvedValue([]));
  entities.Programs.filter.mockResolvedValue([sleep, plus, done]);
  entities.UserPrograms.filter.mockResolvedValue([membership]);
  entities.ProgramDays.filter.mockResolvedValue([{ id: "day", program_key: sleep.program_key, day_number: 1 }]);
  entities.ProgramTasks.filter.mockResolvedValue([{ id: "task", program_key: sleep.program_key, task_type: "READ" }]);
});

describe("Classic programmes", () => {
  it("only loads the active and featured programme once and makes no automatic recommendation writes", async () => {
    renderHub();
    await screen.findAllByText("1 read-up");
    expect(entities.ProgramDays.filter).toHaveBeenCalledTimes(1);
    expect(entities.ProgramTasks.filter).toHaveBeenCalledWith({ program_key: sleep.program_key }, "order_index", 100, 0);
    expect(base44.functions.invoke).not.toHaveBeenCalled();
  });

  it("keeps the search private and restores it, the need, sort and opener on return", async () => {
    const router = renderHub();
    fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "well" } });
    fireEvent.click(screen.getByRole("button", { name: "Sleep" }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "shortest" } });
    const links = screen.getAllByRole("link", { name: "Continue day 2 · Sleep well" });
    fireEvent.click(links.at(-1));
    await screen.findByText("Day");
    const params = new URLSearchParams(router.state.location.search);
    expect(params.get("return_to")).toBe(source);
    expect(params.get("key")).toBe(sleep.program_key);
    expect(router.state.location.search).not.toContain("well");
    await act(() => router.navigate(params.get("return_to"), { replace: true }));
    expect(await screen.findByRole("searchbox")).toHaveValue("well");
    expect(screen.getByRole("button", { name: "Sleep" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("combobox")).toHaveValue("shortest");
    expect(screen.getAllByRole("link", { name: "Continue day 2 · Sleep well" }).at(-1)).toHaveFocus();
  });

  it("sends a restart to the confirmation page and gates a locked programme even with an active membership", async () => {
    entities.UserPrograms.filter.mockResolvedValue([
      { ...membership, program_id: done.id, status: "completed" },
      { ...membership, id: "locked", program_id: plus.id },
    ]);
    renderHub();
    const restart = await screen.findAllByRole("link", { name: "Restart · Move" });
    expect(restart[0]).toHaveAttribute("href", "/ProgramDetail?key=done&return_to=%2FProgramsHubClassic");
    expect(screen.getAllByRole("link", { name: "Unlock · Calm" })[0]).toHaveAttribute("href", "/Upgrade?return_to=%2FProgramsHubClassic");
    expect(screen.queryByRole("link", { name: "Continue day 2 · Calm" })).toBeNull();
    expect(entities.UserPrograms.update).not.toHaveBeenCalled();
  });

  it("keeps failed loads separate from an empty catalogue and allows retry", async () => {
    entities.Programs.filter.mockRejectedValueOnce(new Error("Offline"));
    renderHub();
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("searchbox");
  });

  it("rejects a foreign membership and never renders it", async () => {
    entities.UserPrograms.filter.mockResolvedValue([{ ...membership, user_id: "other" }]);
    renderHub();
    await screen.findByRole("alert");
    expect(screen.queryByText("Sleep well")).toBeNull();
  });

  it("clears the catalogue if the signed-in owner changes while activities are loading", async () => {
    entities.ProgramTasks.filter.mockImplementationOnce(async () => {
      base44.auth.me.mockResolvedValue({ id: "other" });
      return [];
    });
    renderHub();
    await screen.findByRole("searchbox");
    await screen.findByRole("alert");
    expect(screen.queryByText("Sleep well")).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("does not restore someone else’s filters after returning to the catalogue", async () => {
    const router = renderHub();
    fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "well" } });
    fireEvent.click(screen.getAllByRole("link", { name: "Details · Sleep well" })[0]);
    await screen.findByText("Detail");
    const other = { id: "other" };
    useAuth.mockReturnValue({ user: other, isAuthenticated: true });
    base44.auth.me.mockResolvedValue(other);
    entities.UserPrograms.filter.mockResolvedValue([]);
    await act(() => router.navigate(source, { replace: true }));
    expect(await screen.findByRole("searchbox")).toHaveValue("");
    expect(screen.queryByText("Continue your journey")).toBeNull();
  });

  it.each([
    { partial: true, recommendations: [{ program_id: done.id }] },
    { recommendations: [{ program_id: "missing" }] },
    { recommendations: [{ program_id: sleep.id }] },
    { recommendations: [{ program_id: done.id, user_id: "another" }] },
  ])("rejects unconfirmed or unavailable picks %j", async data => {
    base44.functions.invoke.mockResolvedValue({ data: { success: true, ...data } });
    renderHub();
    fireEvent.click(await screen.findByRole("button", { name: "Refresh recommendations" }));
    await screen.findByRole("alert");
    expect(entities.ProgramRecommendations.filter).not.toHaveBeenCalled();
  });

  it("only shows refreshed picks on confirmed readback", async () => {
    base44.functions.invoke.mockResolvedValue({ data: { success: true, recommendations: [{ program_id: done.id }] } });
    renderHub();
    fireEvent.click(await screen.findByRole("button", { name: "Refresh recommendations" }));
    await screen.findByRole("alert");
    entities.ProgramRecommendations.filter.mockResolvedValue([{ id: "pick", user_id: owner.id, program_id: done.id }]);
    fireEvent.click(screen.getByRole("button", { name: "Refresh recommendations" }));
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Start · Move" })).toHaveLength(2));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
