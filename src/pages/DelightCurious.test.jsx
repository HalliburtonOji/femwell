import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { queryClientInstance } from "@/lib/query-client";
import Delight from "./Delight";
import Curious from "./Curious";

const items = vi.hoisted(() => vi.fn());
vi.mock("@/api/base44Client", () => ({ base44: {
  auth: { me: async () => ({ id: "reader" }) },
  entities: {
    LifestyleItems: { filter: items },
    UserProfile: { filter: async () => [] },
    SavedItems: { filter: async () => [] },
  },
} }));
vi.mock("@/hooks/usePodcastPlayer", () => ({ usePodcastPlayer: () => null }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: "reader" } }) }));

const article = title => ({ id: title, status: "PUBLISHED", category: "Culture", media_type: "ARTICLE", title });
const other = ["Music playlist", "Ancient history"];

beforeEach(() => {
  queryClientInstance.clear();
  items.mockReset();
});

function openRoom(Room, entry, titles) {
  items.mockImplementation(async query => query.media_type === "PODCAST" ? [] : titles.map(article));
  const { container } = render(<MemoryRouter initialEntries={[entry]}><Room /></MemoryRouter>);
  const picker = container.querySelector(".fw-good-section");
  return () => Array.from(picker.querySelectorAll(".fw-folio-card__title"), node => node.textContent);
}

it.each([
  [Delight, "/Delight", "A laugh", "Nothing for this mood", "Today's extra pick"],
  [Curious, "/Curious", "Science & nature", "No read on this trail", "More trails"],
])("keeps %s empty for an unmatched topic until the reader chooses to browse", async (Room, path, topic, message, browse) => {
  const picks = openRoom(Room, path, other);
  fireEvent.click(screen.getByRole("button", { name: topic }));
  expect(await screen.findByText(new RegExp(message))).toBeVisible();
  expect(picks()).toEqual([]);
  const disclosure = screen.getByText(new RegExp(browse));
  expect(disclosure.closest("details").open).toBe(false);
  fireEvent.click(disclosure);
  expect(disclosure.closest("details").open).toBe(true);
  expect(screen.getAllByText(other[0]).some(node => node.closest("details[open]"))).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Surprise me" }));
  expect(picks()).toHaveLength(Room === Curious ? 2 : 1);
  expect(picks()).toContain(other[0]);
});

it("restores the routed Delight mood and keeps its only matching item", async () => {
  const entry = { pathname: "/Delight", state: { goodLifeReturn: { source: "/Lifestyle", room: "Delight", topic: "laugh" } } };
  const picks = openRoom(Delight, entry, [...other, "Comedy hour"]);
  expect(screen.getByRole("button", { name: "A laugh" })).toHaveAttribute("aria-pressed", "true");
  await waitFor(() => expect(picks()).toEqual(["Comedy hour"]));
  fireEvent.click(screen.getByRole("button", { name: "Music" }));
  expect(picks()).toEqual(["Music playlist"]);
});

it.each([["The science of rain"], ["The science of rain", "Ocean currents"]].map(titles => [titles]))(
  "opens the science trail directly and limits it to %j", async titles => {
    const picks = openRoom(Curious, "/Curious?topic=science", [...other, "Workspace design", ...titles]);
    expect(screen.getByRole("button", { name: "Science & nature" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(picks()).toEqual(titles));
    expect(document.querySelector(".fw-cur-rabbit").closest("details").open).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "History & people" }));
    expect(picks()).toEqual(["Ancient history"]);
  }
);
