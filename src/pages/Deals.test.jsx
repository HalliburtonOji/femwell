import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { base44 } from "@/api/base44Client";
import Deals from "./Deals";

vi.mock("@/api/base44Client", () => ({
  base44: { entities: { Deals: { filter: vi.fn() } } },
}));

const book = {
  id: "book", title: "A notebook", brand: "Paper", description: "Plain pages",
  category: "Books", is_active: true, is_verified: true, discount_text: "10% off",
  image_url: "https://img.example.invalid/book.jpg",
  external_url: "https://shop.example.invalid/book?code=ten",
};
const extra = { id: "bag", title: "Canvas bag", brand: "Thread", category: "Other", is_active: true };

function renderPage(entries = ["/Deals"]) {
  const router = createMemoryRouter([
    { path: "/Deals", element: <Deals /> },
    { path: "/Community", element: <p>Community</p> },
    { path: "/Lifestyle", element: <p>Good life</p> },
    { path: "/Money", element: <p>Money</p> },
  ], { initialEntries: entries });
  render(<RouterProvider router={router} />);
  return router;
}

const button = name => screen.getByRole("button", { name });

beforeEach(() => {
  vi.resetAllMocks();
  base44.entities.Deals.filter.mockResolvedValue([book, extra]);
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("Wellbeing picks", () => {
  it("hides withdrawn, draft and expired offers even if is_active was left set", async () => {
    base44.entities.Deals.filter.mockResolvedValue([
      book, { ...extra, id: "old", title: "Expired", expires_at: "2021-11-04" },
      { ...extra, id: "draft", title: "Draft offer", status: "draft" },
      { ...extra, id: "hidden", title: "Hidden", is_published: false },
    ]);
    renderPage();
    await screen.findByText(book.title);
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Other" })).toBeNull();
  });

  it("shows the active offers with the original details, a safe shop link and lazy image", async () => {
    base44.entities.Deals.filter.mockResolvedValue([book, extra, { ...book, id: "old", title: "Old", is_active: false }]);
    renderPage();
    await screen.findByText(book.title);
    expect(base44.entities.Deals.filter).toHaveBeenCalledWith({ is_active: true }, "-created_date", 60);
    expect(screen.queryByText("Old")).toBeNull();
    for (const value of [book.brand, book.description, book.discount_text, "FemWell verified"]) {
      expect(screen.getByText(value)).toBeInTheDocument();
    }
    const link = screen.getByRole("link", { name: /Shop now A notebook/ });
    expect(link).toHaveAttribute("href", book.external_url);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    const image = screen.getByAltText("");
    expect(image).toHaveAttribute("loading", "lazy");
    fireEvent.error(image);
    expect(image).not.toBeVisible();
  });

  it("keeps the category in the route, handles Other, and resets without refetching", async () => {
    const router = renderPage(["/Deals?category=Books"]);
    await screen.findByText(book.title);
    expect(screen.queryByText(extra.title)).toBeNull();
    fireEvent.click(button("Other"));
    expect(button("Other")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(extra.title)).toBeInTheDocument();
    expect(router.state.location.search).toBe("?category=Other");
    fireEvent.click(button("Period care"));
    expect(screen.getByRole("status")).toHaveTextContent("No deals in this category yet.");
    fireEvent.click(button("Show all deals"));
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(base44.entities.Deals.filter).toHaveBeenCalledTimes(1);
  });

  it("keeps a failed read distinct from an empty shelf, with retry", async () => {
    base44.entities.Deals.filter.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce([]);
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t load");
    fireEvent.click(button("Try again"));
    expect(await screen.findByText("No deals available right now.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each(["javascript:alert(1)", "data:text/html,unsafe", "https://example.invalid@elsewhere.invalid", "not a URL"])(
    "does not offer the unsafe merchant link %s", async external_url => {
      base44.entities.Deals.filter.mockResolvedValue([{ ...book, external_url }]);
      renderPage();
      await screen.findByText("Shop link unavailable.");
      expect(screen.queryByRole("link", { name: /Shop now/ })).toBeNull();
    },
  );

  it("restores the category, horizontal rail and discussion focus on Back", async () => {
    const router = renderPage(["/Money", "/Deals"]);
    await screen.findByText(book.title);
    fireEvent.click(button("Books"));
    const rail = screen.getByRole("group", { name: "Deal categories" });
    rail.scrollLeft = 95;
    const link = screen.getByRole("link", { name: "Discuss in Community" });
    expect(link.getAttribute("href")).toContain("/Community?room=style&seed=");
    fireEvent.click(link);
    await screen.findByText("Community");
    await act(async () => { await router.navigate(-1); });
    await waitFor(() => expect(screen.getByRole("link", { name: "Discuss in Community" })).toHaveFocus());
    expect(screen.getByRole("group", { name: "Deal categories" }).scrollLeft).toBe(95);
    expect(button("Books")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(button("Back"));
    await screen.findByText("Money");
  });

  it("keeps the Jess handoff and direct route fallback after changing category", async () => {
    const assistant = vi.fn();
    window.addEventListener("fw_open_assistant", assistant, { once: true });
    renderPage();
    await screen.findByText(book.title);
    fireEvent.click(button("Fitness"));
    fireEvent.click(button("Ask Jess"));
    expect(assistant.mock.calls[0][0].detail.context).toBe("whether something's worth buying");
    fireEvent.click(button("Back"));
    await screen.findByText("Good life");
  });
});
