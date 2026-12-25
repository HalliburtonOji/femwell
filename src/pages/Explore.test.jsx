import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { loadExploreBookmarks, saveExploreBookmark } from "@/components/explore/exploreBookmarks";
import Explore from "./Explore";

vi.mock("@/lib/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: { auth: { me: vi.fn() }, entities: {
    ContentItems: { list: vi.fn() },
    Entitlements: { filter: vi.fn() },
    UserProfile: { filter: vi.fn() },
  } },
}));
vi.mock("@/components/explore/exploreBookmarks", () => ({
  loadExploreBookmarks: vi.fn(),
  saveExploreBookmark: vi.fn(),
}));

const item = {
  id: "walk", content_key: "walk&breathe", content_type: "WORKOUT", level: "Beginner",
  title: "Calm walk", duration_minutes: 8, access_tier: "free",
};
const paid = { ...item, id: "run", content_key: "run", title: "Calm run", access_tier: "pro" };
const video = "v4uk1cD8ar8";

function renderExplore(entry = "/Explore") {
  const router = createMemoryRouter([
    { path: "/Explore", element: <Explore /> },
    { path: "/ContentPlayer", element: <p>Player</p> },
  ], { initialEntries: [entry] });
  const view = render(<RouterProvider router={router} />);
  return { router, view };
}

function button(name) {
  return screen.getByRole("button", { name });
}

beforeEach(() => {
  vi.resetAllMocks();
  useAuth.mockReturnValue({ user: { id: "owner" }, isAuthenticated: true });
  base44.auth.me.mockResolvedValue({ id: "owner" });
  base44.entities.ContentItems.list.mockResolvedValue([item, paid]);
  base44.entities.Entitlements.filter.mockResolvedValue([]);
  base44.entities.UserProfile.filter.mockResolvedValue([]);
  loadExploreBookmarks.mockResolvedValue(new Set());
});

describe("Explore", () => {
  it("returns to the exact result and restores the owner’s query, topic, type and advanced filters", async () => {
    const { router } = renderExplore("/Explore?type=WORKOUT");
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "  walk " } });
    fireEvent.click(button("Calm"));
    fireEvent.click(button("Filters"));
    fireEvent.click(button("beginner"));
    fireEvent.click(button("≤ 10 min"));
    fireEvent.click(button("Apply"));
    expect(button("Filters")).toHaveFocus();
    const [link] = await screen.findAllByRole("link", { name: "Calm walk" });
    expect(link).toHaveAttribute("href", "/ContentPlayer?key=walk%26breathe");
    fireEvent.click(link);
    await screen.findByText("Player");
    expect(router.state.location.pathname).toBe("/ContentPlayer");
    await act(() => router.navigate(-1));
    expect(router.state.location.state?.exploreReturn?.result).toBe("card:walk");
    const [restored] = await screen.findAllByRole("link", { name: "Calm walk" });
    await waitFor(() => expect(restored).toHaveFocus());
    expect(screen.getByRole("searchbox")).toHaveValue("  walk ");
    for (const name of ["Calm", "Fitness", "Filters"]) {
      expect(button(name)).toHaveAttribute("aria-pressed", "true");
    }
    fireEvent.click(button("Clear all"));
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(button("Filters")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("YouTube videos")).toBeVisible();
  });

  it("keeps a failed saved-items read distinct from an empty list and retries without losing selection", async () => {
    loadExploreBookmarks.mockRejectedValueOnce(new Error("Offline")).mockResolvedValue(new Set([item.id]));
    renderExplore("/Explore?type=Saved");
    expect(await screen.findByRole("alert")).toHaveTextContent("saved items");
    expect(screen.queryByText(/Your saved sessions/)).toBeNull();
    fireEvent.click(button("Retry"));
    const [result] = await screen.findAllByRole("link", { name: "Calm walk" });
    expect(result).toBeVisible();
    expect(button("Saved")).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps foreign account data out of phase suggestions and entitlement checks", async () => {
    base44.entities.UserProfile.filter.mockResolvedValue([
      { user_id: "other", last_period_start_date: new Date().toISOString() },
    ]);
    base44.entities.Entitlements.filter.mockResolvedValue([{ user_id: "other", plan: "pro" }]);
    renderExplore("/Explore?type=WORKOUT");
    expect(await screen.findByRole("alert")).toHaveTextContent("access, phase suggestions");
    expect(screen.getByRole("link", { name: "Calm run · Locked" })).toBeVisible();
  });

  it("checks the account again after late entitlements settle, before showing saved results", async () => {
    let finishPlans;
    base44.entities.Entitlements.filter.mockReturnValue(new Promise(resolve => { finishPlans = resolve; }));
    loadExploreBookmarks.mockImplementation(async () => {
      const verified = await base44.auth.me({ fresh: true });
      if (verified.id !== "owner") throw new Error("Account changed");
      return new Set([item.id]);
    });
    renderExplore("/Explore?type=Saved");
    await waitFor(() => expect(base44.auth.me).toHaveBeenCalledTimes(1));
    base44.auth.me.mockResolvedValueOnce({ id: "other" });
    await act(() => finishPlans([{ user_id: "owner", plan: "pro" }]));
    expect(base44.auth.me).toHaveBeenNthCalledWith(2, { fresh: true });
    expect(screen.getByRole("alert")).toHaveTextContent("account");
    expect(screen.queryByText("Calm walk")).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
    fireEvent.click(button("Retry"));
    expect(await screen.findByText("Calm walk")).toBeVisible();
  });

  it("keeps failed removals visible, then removes only the confirmed bookmark", async () => {
    loadExploreBookmarks.mockResolvedValue(new Set([item.id]));
    saveExploreBookmark.mockRejectedValueOnce(new Error("Unconfirmed")).mockResolvedValue(false);
    renderExplore("/Explore?type=Saved");
    const remove = await screen.findByRole("button", { name: "Remove from Saved Calm walk" });
    fireEvent.click(remove);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t confirm");
    expect(remove).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(remove);
    await waitFor(() => expect(screen.queryByRole("link", { name: "Calm walk" })).toBeNull());
    expect(saveExploreBookmark).toHaveBeenCalledWith("owner", item, false);
  });

  it("opens a saved video at its play control without starting playback", async () => {
    loadExploreBookmarks.mockResolvedValue(new Set(["youtube:" + video]));
    renderExplore("/Explore?type=Saved&video=" + video);
    const play = await screen.findByRole("button", { name: /Play Sleep Reset/ });
    await waitFor(() => expect(play).toHaveFocus());
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("does not reuse another owner’s saved query or filters", async () => {
    renderExplore({ pathname: "/Explore", state: { exploreReturn: {
      owner: "different", search: "private", type: "Saved", collection: "anxiety",
    } } });
    expect(await screen.findByText("App sessions")).toBeVisible();
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(button("All")).toHaveAttribute("aria-pressed", "true");
  });
});
