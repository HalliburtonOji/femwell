import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { format } from "date-fns";
import NutritionV2Shell from "./NutritionV2Shell";

const api = vi.hoisted(() => {
  const empty = { filter: vi.fn().mockResolvedValue([]) };
  const entities = Object.fromEntries([
    "UserProfile", "NutritionProfile", "BodyMetrics", "MealPlans", "MealTemplates",
    "ShoppingList", "PantryItem", "WeeklyInsights", "NutritionInsight",
  ].map(name => [name, empty]));
  entities.MealLog = { filter: vi.fn(), subscribe: vi.fn() };
  entities.HydrationLog = { filter: vi.fn(), create: vi.fn(), subscribe: vi.fn() };
  return { auth: { me: vi.fn() }, entities };
});
vi.mock("@/api/base44Client", () => ({ base44: api }));
vi.mock("@/components/planner/MonthlyCalendarCard", () => ({ default: () => null }));
vi.mock("@/components/planner/DayDetailSheet", () => ({ default: () => null }));
vi.mock("@/components/brand/PageTop", () => ({ FwFloraHero: ({ title }) => <h1>{title}</h1> }));
vi.mock("@/components/brand/flora", async original => ({
  ...await original(), Pollinator: () => null, FlowerGlyph: () => null, CardCorner: () => null,
}));

const today = format(new Date(), "yyyy-MM-dd");
const meal = {
  user_id: "owner", id: "breakfast", day_key: today, raw_text: "Porridge",
  meal_type: "breakfast", ai_analysis: { summary: { calories: 330, protein_g: 14 } },
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.auth.me.mockResolvedValue({ id: "owner" });
  api.entities.MealLog.filter.mockResolvedValue([meal, { ...meal, user_id: "other", id: "foreign" }]);
  api.entities.HydrationLog.filter.mockResolvedValue([]);
  api.entities.HydrationLog.create.mockResolvedValue({ id: "glass" });
});

describe("Nutrition, opened kitchen", () => {
  it("loads the week once and recovers just the failed source without showing an empty plate", async () => {
    api.entities.MealLog.filter.mockRejectedValueOnce(new Error("Offline"));
    render(<NutritionV2Shell />);
    expect(await screen.findByRole("alert")).toHaveTextContent("meals");
    expect(screen.getByText("Meals unavailable")).toBeInTheDocument();
    expect(screen.queryByText(/0 of 2000 kcal/)).toBeNull();
    expect(api.entities.MealLog.filter).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/330 of 2000 kcal/)).toBeInTheDocument();
    expect(api.entities.MealLog.filter).toHaveBeenCalledTimes(3);
    expect(api.entities.HydrationLog.filter).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/rising energy/)).toBeNull();
  });

  it("refreshes only hydration after a glass and returns the meal dialog to its opener", async () => {
    render(<NutritionV2Shell />);
    const water = await screen.findByRole("button", { name: "Add water" });
    api.entities.HydrationLog.filter.mockResolvedValue([{ user_id: "owner", day_key: today, amount_ml: 250 }]);
    fireEvent.click(water);
    expect(await screen.findByText("1 of 8 glasses today")).toBeInTheDocument();
    expect(api.entities.MealLog.filter).toHaveBeenCalledTimes(2);
    const trigger = screen.getByRole("button", { name: "Add a meal" });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Add a meal" });
    expect(await within(dialog).findByText("Porridge")).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement, { key: "Escape" });
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
