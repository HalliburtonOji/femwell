import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { loadExploreBookmarks } from "@/components/explore/exploreBookmarks";
import ContentPlayer from "./ContentPlayer";
import Explore from "./Explore";

vi.mock("@/lib/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn() },
    entities: {
      ContentItems: { filter: vi.fn(), list: vi.fn() },
      Entitlements: { filter: vi.fn() },
      UserProfile: { filter: vi.fn() },
    },
    functions: { invoke: vi.fn() },
  },
}));
vi.mock("@/components/explore/exploreBookmarks", () => ({
  loadExploreBookmarks: vi.fn(), saveExploreBookmark: vi.fn(),
}));

const file = "https://cdn.example.invalid/workout.mp4?token=fixture";
const item = {
  id: "one", content_key: "stretch&rest", title: "Morning stretch", content_type: "WORKOUT",
  play_mode: "VIDEO", access_tier: "free", source_url: file,
  modifications: "Use the shorter version", safety_notes: "Rest when needed",
};

function open(entry = "/ContentPlayer?key=stretch%26rest") {
  const router = createMemoryRouter([
    { path: "/Explore", element: <Explore /> },
    { path: "/ContentPlayer", element: <ContentPlayer /> },
  ], { initialEntries: [entry] });
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  vi.resetAllMocks();
  useAuth.mockReturnValue({ user: { id: "a" }, isAuthenticated: true });
  base44.auth.me.mockResolvedValue({ id: "a" });
  base44.entities.ContentItems.list.mockResolvedValue([item]);
  base44.entities.ContentItems.filter.mockResolvedValue([item]);
  base44.entities.Entitlements.filter.mockResolvedValue([]);
  base44.entities.UserProfile.filter.mockResolvedValue([]);
  loadExploreBookmarks.mockResolvedValue(new Set());
});

describe("Content player", () => {
  it("opens an upload only on request and restores focus on playback error", async () => {
    open("/ContentPlayer?id=one");
    const play = await screen.findByRole("button", { name: "Play video" });
    expect(base44.entities.ContentItems.filter).toHaveBeenCalledWith({ id: "one" }, "-created_date", 2);
    expect(document.querySelector("iframe, video, img")).toBeNull();
    fireEvent.click(play);
    const video = screen.getByLabelText(item.title);
    expect(video).toHaveAttribute("src", file);
    expect(video).toHaveAttribute("controls");
    expect(video).toHaveFocus();
    expect(screen.getAllByText(item.safety_notes)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Easier options" }));
    expect(screen.getAllByText(item.modifications)).toHaveLength(1);
    fireEvent.error(video);
    const retry = screen.getByRole("button", { name: "Retry video" });
    expect(retry).toHaveFocus();
    fireEvent.click(retry);
    expect(screen.getByLabelText(item.title)).toHaveAttribute("src", file);
    expect(base44.functions.invoke).not.toHaveBeenCalled();
  });

  it.each([
    ["https://youtu.be/abc123def45?start=1", "https://www.youtube-nocookie.com/embed/abc123def45"],
    ["https://vimeo.com/1234", "https://player.vimeo.com/video/1234"],
  ])("opens trusted embeds on request and strips source parameters", async (embed_url, target) => {
    base44.entities.ContentItems.filter.mockResolvedValue([{ ...item, embed_url }]);
    open();
    const play = await screen.findByRole("button", { name: "Play video" });
    expect(document.querySelector("iframe, video, img")).toBeNull();
    fireEvent.click(play);
    const frame = screen.getByTitle(item.title);
    expect(frame.src.startsWith(target + "?autoplay=1&playsinline=1")).toBe(true);
    expect(frame.src).not.toContain("start=");
  });

  it.each(["javascript:alert(1)", "https://youtube.com.example.invalid/watch?v=abc123def45"])(
    "does not expose an untrusted frame for %s", async embed_url => {
      base44.entities.ContentItems.filter.mockResolvedValue([{ ...item, embed_url, source_url: "" }]);
      open();
      await screen.findByText("No video available");
      expect(document.querySelector("iframe, video")).toBeNull();
      expect(screen.queryByRole("button", { name: "Play video" })).toBeNull();
      expect(screen.getByText(item.safety_notes)).toBeVisible();
    },
  );

  it("keeps locked content inaccessible", async () => {
    base44.entities.ContentItems.filter.mockResolvedValue([{ ...item, access_tier: "pro" }]);
    open();
    await screen.findByText("Requires pro plan");
    expect(document.querySelector("iframe, video")).toBeNull();
    expect(screen.queryByRole("button", { name: "Play video" })).toBeNull();
  });

  it("rechecks a bookmark without interrupting playback", async () => {
    loadExploreBookmarks.mockRejectedValueOnce(new Error("Offline")).mockResolvedValue(new Set([item.id]));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Play video" }));
    const video = screen.getByLabelText(item.title);
    fireEvent.click(screen.getByRole("button", { name: "Check saved sessions" }));
    await screen.findByRole("button", { name: "Remove from Saved" });
    expect(screen.getByLabelText(item.title)).toBe(video);
    expect(base44.entities.ContentItems.filter).toHaveBeenCalledTimes(1);
  });

  it("rejects foreign responses and ambiguous identities", async () => {
    base44.entities.ContentItems.filter.mockResolvedValueOnce([{ ...item, user_id: "b" }])
      .mockResolvedValueOnce([item, { ...item, id: "two" }]);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByRole("button", { name: "Play video" })).toBeNull();
  });

  it("restores focus on the exact filtered Explore link", async () => {
    const router = open("/Explore?type=WORKOUT");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "morning" } });
    fireEvent.click((await screen.findAllByRole("link", { name: item.title }))[0]);
    await screen.findByRole("button", { name: "Play video" });
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    const [link] = await screen.findAllByRole("link", { name: item.title });
    await waitFor(() => expect(link).toHaveFocus());
    expect(router.state.location.search).toBe("?type=WORKOUT");
    expect(screen.getByRole("searchbox")).toHaveValue("morning");
  });
});
