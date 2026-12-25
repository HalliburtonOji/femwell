import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { format } from "date-fns";
import NutritionV2Shell from "./NutritionV2Shell";
import NutritionElite from "@/pages/NutritionElite";
import { MemoryRouter, useLocation } from "react-router-dom";

const api = vi.hoisted(() => {
  const entities = Object.fromEntries([
    "UserProfile", "NutritionProfile", "BodyMetrics", "MealPlans", "MealTemplates",
    "ShoppingList", "PantryItem", "WeeklyInsights", "NutritionInsight",
  ].map(name => [name, { filter: vi.fn().mockResolvedValue([]) }]));
  for (const name of ["MealPlans", "ShoppingList", "PantryItem", "MealTemplates", "JournalEntries"]) {
    entities[name] = { filter: vi.fn().mockResolvedValue([]), create: vi.fn(), update: vi.fn(), delete: vi.fn() };
  }
  entities.UserProfile = { filter: vi.fn() };
  entities.MealLog = { filter: vi.fn(), subscribe: vi.fn(), create: vi.fn(), delete: vi.fn() };
  entities.NutritionProfile = { filter: vi.fn(), create: vi.fn(), update: vi.fn() };
  entities.HydrationLog = { filter: vi.fn(), create: vi.fn(), subscribe: vi.fn() };
  entities.DrinkLog = { filter: vi.fn(), subscribe: vi.fn() };
  entities.DailyCheckins = { filter: vi.fn(), create: vi.fn(), update: vi.fn() };
  return { auth: { me: vi.fn() }, entities, functions: { invoke: vi.fn() }, account: { id: "owner" } };
});
vi.mock("@/api/base44Client", () => ({ base44: api }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: api.account, isAuthenticated: true }) }));
vi.mock("@/components/planner/MonthlyCalendarCard", () => ({ default: ({ onDayPress }) =>
  <button data-planner-date="2027-02-02" onClick={() => onDayPress(new Date(2027, 1, 2), { ds: "2027-02-02" })}>Choose day</button> }));
vi.mock("@/components/planner/DayDetailSheet", () => ({ default: ({ onClose }) =>
  <button onClick={onClose}>Close day log</button> }));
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
  api.account = { id: "owner" };
  api.auth.me.mockResolvedValue({ id: "owner" });
  api.entities.UserProfile.filter.mockResolvedValue([{ id: "profile", user_id: "owner", consent_ai_processing: true }]);
  api.entities.NutritionProfile.filter.mockResolvedValue([]);
  api.entities.MealLog.filter.mockResolvedValue([meal, { ...meal, user_id: "other", id: "foreign" }]);
  api.entities.HydrationLog.filter.mockResolvedValue([]);
  api.entities.DrinkLog.filter.mockResolvedValue([]);
  api.entities.DailyCheckins.filter.mockResolvedValue([]);
  api.entities.DailyCheckins.create.mockImplementation(async values => {
    const row = { ...values, id: "day" };
    api.entities.DailyCheckins.filter.mockResolvedValue([row]);
    return row;
  });
  api.entities.HydrationLog.create.mockImplementation(async values => ({ ...values, id: "glass" }));
  for (const name of ["MealPlans", "ShoppingList", "PantryItem", "MealTemplates", "JournalEntries"]) {
    api.entities[name].filter.mockResolvedValue([]);
  }
});

describe("Nutrition, opened kitchen", () => {
  it("returns from the day log to the calendar date, then to the Open week control", async () => {
    render(<NutritionV2Shell />);
    fireEvent.click(await screen.findByRole("button", { name: "Board 3" }, { timeout: 8000 }));
    const opener = await screen.findByText("Open week", {}, { timeout: 8000 });
    fireEvent.click(opener);
    const calendar = await screen.findByRole("dialog", { name: "Calendar" });
    const date = within(calendar).getByRole("button", { name: "Choose day" });
    fireEvent.click(date);
    fireEvent.click(within(calendar).getByRole("button", { name: "Close day log" }));
    await waitFor(() => expect(date).toHaveFocus());
    fireEvent.keyDown(date, { key: "Escape" });
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("returns to the kitchen launcher when Open in calendar closes the week planner", async () => {
    api.entities.MealPlans.filter.mockResolvedValue([{
      id: "meal-week", user_id: "owner", week_start: today, plan_days: [{ day: 0, dinner: ["Soup"] }],
    }]);
    render(<MemoryRouter initialEntries={["/Nutrition?tab=plan"]}><NutritionElite /></MemoryRouter>);
    const planner = await screen.findByRole("dialog", { name: "Plan your week" });
    fireEvent.click(within(planner).getByRole("button", { name: "Open in calendar" }));
    const calendar = await screen.findByRole("dialog", { name: "Calendar" });
    const close = within(calendar).getByRole("button", { name: "Close calendar" });
    await waitFor(() => expect(close).toHaveFocus());
    fireEvent.click(close);
    await waitFor(() => expect(screen.getByRole("button", { name: "Plan" })).toHaveFocus());
  });

  it.each([["?tab=hydration", "Add water"], ["?log=hydration", "Add water"], ["?tab=today", "Add a meal"]])(
    "takes %s to the existing kitchen action without logging", async (query, name) => {
      render(<MemoryRouter initialEntries={["/Nutrition" + query]}><NutritionElite /></MemoryRouter>);
      const target = await screen.findByRole("button", { name });
      await waitFor(() => expect(target).toHaveFocus());
      expect(api.entities.HydrationLog.create).not.toHaveBeenCalled();
      expect(api.entities.MealLog.create).not.toHaveBeenCalled();
    });

  it("opens the weekly planner and closes to the kitchen, retaining unrelated link parameters", async () => {
    function Location() { return <output>{useLocation().search}</output>; }
    render(<MemoryRouter initialEntries={["/Nutrition?tab=plan&mode=preview"]}>
      <NutritionElite /><Location />
    </MemoryRouter>);
    const dialog = await screen.findByRole("dialog", { name: "Plan your week" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close plan your week" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("?mode=preview")).toBeVisible();
    await waitFor(() => expect(screen.getByRole("button", { name: "Plan" })).toHaveFocus());
  });

  it("keeps legacy preferences untouched and restores only choices made under the active account", async () => {
    const legacy = {
      fw_nutri_numbers_off: "1", fw_nutri_condition: "endo", fw_nutri_glp1: "1",
      ["fw_nutri_fullness_" + today]: "satisfied", fw_nutri_allergens: '["legacy nuts"]',
      fw_nutri_goalmode: "energy", fw_nutri_shared_count: "20",
    };
    Object.entries(legacy).forEach(([key, value]) => localStorage.setItem(key, value));
    api.entities.NutritionProfile.filter.mockImplementation(async ({ user_id }) => [
      { id: user_id + "-profile", user_id, allergens_avoid: user_id === "owner" ? "peanuts" : "sesame" },
    ]);
    const view = render(<NutritionV2Shell />);
    const toggle = await screen.findByRole("button", { name: /Numbers are on/ });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "Endometriosis" }));
    fireEvent.click(screen.getByRole("button", { name: "Show me these tips" }));
    fireEvent.click(screen.getByRole("button", { name: "Still hungry" }));
    fireEvent.click(screen.getByRole("button", { name: "Plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Open the planner" }));
    const planner = screen.getByRole("dialog", { name: "Plan your week" });
    expect(within(planner).getByRole("button", { name: "Remove peanuts" })).toBeVisible();
    expect(within(planner).queryByText("legacy nuts")).toBeNull();
    fireEvent.click(within(planner).getByRole("button", { name: "Indian" }));
    api.account = { id: "other" };
    api.auth.me.mockResolvedValue(api.account);
    view.rerender(<NutritionV2Shell />);
    expect(screen.queryByText("peanuts")).toBeNull();
    await screen.findByRole("button", { name: /Numbers are on/ });
    expect(screen.queryByText("Tips are on")).toBeNull();
    expect(screen.queryByText(/Saved for today/)).toBeNull();
    expect(screen.queryByText(/You've shared/)).toBeNull();
    expect(screen.queryByText("No peanuts")).toBeNull();
    expect(screen.getByText("No sesame")).toBeVisible();
    api.account = { id: "owner" };
    api.auth.me.mockResolvedValue(api.account);
    view.rerender(<NutritionV2Shell />);
    await screen.findByRole("button", { name: /Numbers are off/ });
    expect(screen.getByText("Tips are on")).toBeVisible();
    expect(screen.getByText(/Saved for today/)).toBeVisible();
    expect(screen.getByText("Indian")).toBeVisible();
    expect(screen.getByText("No peanuts")).toBeVisible();
    for (const [key, value] of Object.entries(legacy)) expect(localStorage.getItem(key)).toBe(value);
  });

  it("holds back private data when the owner changes while preferences load", async () => {
    let resolve;
    api.entities.NutritionProfile.filter.mockReturnValue(new Promise(done => { resolve = done; }));
    render(<NutritionV2Shell />);
    await waitFor(() => expect(api.entities.NutritionProfile.filter).toHaveBeenCalled());
    api.auth.me.mockResolvedValue({ id: "other" });
    await act(async () => resolve([{ id: "profile", user_id: "owner", allergens_avoid: "peanuts" }]));
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t open");
    expect(screen.queryByText("No peanuts")).toBeNull();
    expect(api.auth.me).toHaveBeenCalledWith({ fresh: true });
    expect(localStorage.length).toBe(0);
  });

  it("does not create a profile or generate a plan from unknown allergies", async () => {
    api.entities.NutritionProfile.filter.mockRejectedValueOnce(new Error("offline"));
    render(<NutritionV2Shell />);
    expect(await screen.findByRole("alert")).toHaveTextContent("preferences");
    fireEvent.click(screen.getByRole("button", { name: "Plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Open the planner" }));
    const planner = screen.getByRole("dialog", { name: "Plan your week" });
    fireEvent.click(within(planner).getByRole("button", { name: "Vegan" }));
    fireEvent.click(within(planner).getByRole("button", { name: "Generate my varied week" }));
    expect(api.entities.NutritionProfile.create).not.toHaveBeenCalled();
    expect(api.functions.invoke).not.toHaveBeenCalled();
  });

  it("opens kitchen actions before a slow background insight and combines same-turn events", async () => {
    let resolve;
    api.entities.WeeklyInsights.filter.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    render(<NutritionV2Shell />);
    expect(await screen.findByRole("button", { name: "Add water" })).toBeVisible();
    expect(resolve).toBeDefined();
    const notify = api.entities.MealLog.subscribe.mock.calls.at(-1)[0];
    await act(async () => {
      notify();
      notify();
      notify();
      resolve([]);
    });
    expect(api.entities.MealLog.filter).toHaveBeenCalledTimes(4);
    expect(api.entities.HydrationLog.filter).toHaveBeenCalledTimes(1);
  });

  it("does not present a partial meal page as a complete daily total", async () => {
    api.entities.MealLog.filter.mockResolvedValueOnce(Object.assign([meal], { partial: true }));
    render(<NutritionV2Shell />);
    expect(await screen.findByText("Meals unavailable")).toBeVisible();
    expect(screen.queryByText(/330 of 2000 kcal/)).toBeNull();
  });

  it("keeps denied AI generation separate from a deliberate library choice", async () => {
    api.entities.UserProfile.filter.mockResolvedValue([{ id: "profile", user_id: "owner", consent_ai_processing: false }]);
    render(<NutritionV2Shell />);
    fireEvent.click(await screen.findByRole("button", { name: "Plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Open the planner" }));
    const planner = within(screen.getByRole("dialog", { name: "Plan your week" }));
    fireEvent.click(planner.getByRole("button", { name: "Generate my varied week" }));
    await planner.findByText(/Turn on AI insights/);
    expect(api.functions.invoke).not.toHaveBeenCalled();
    expect(api.entities.MealPlans.create).not.toHaveBeenCalled();
    expect(planner.getByRole("button", { name: "Build a week from the recipe library" })).toBeEnabled();
    fireEvent.click(planner.getByRole("button", { name: "Vegan" }));
    expect(planner.queryByRole("button", { name: "Build a week from the recipe library" })).toBeNull();
  });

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

  it("includes only owned hydrating drinks and refreshes partial glasses without rounding", async () => {
    const base = { user_id: "owner", day_key: today, amount_ml: 240 };
    api.entities.DrinkLog.filter.mockResolvedValue([
      { ...base, id: "tea", drink_type: "tea" },
      { ...base, id: "legacy", drink_type: "water", amount_ml: 100 },
      { ...base, id: "other", drink_type: "alcohol" },
    ]);
    render(<NutritionV2Shell />);
    expect(await screen.findByText("1.36 of 8 glasses today")).toBeVisible();
    api.entities.DrinkLog.filter.mockResolvedValue([{ ...base, id: "tea", drink_type: "tea" }]);
    const notify = api.entities.DrinkLog.subscribe.mock.calls.at(-1)[0];
    await act(async () => { notify(); notify(); });
    expect(await screen.findByText("0.96 of 8 glasses today")).toBeVisible();
    expect(api.entities.DrinkLog.filter).toHaveBeenCalledTimes(2);
  });

  it("resumes a partial copy without replaying the first meal or rereading yesterday", async () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const previous = [
      { ...meal, id: "one", day_key: format(yesterday, "yyyy-MM-dd") },
      { ...meal, id: "two", day_key: format(yesterday, "yyyy-MM-dd"), raw_text: "Soup", meal_type: "lunch" },
    ];
    const saved = [];
    const log = api.entities.MealLog;
    log.filter.mockImplementation(async query => {
      if (query.id) return saved.filter(row => row.id === query.id);
      if (query.created_at) return saved.filter(row => row.created_at === query.created_at);
      if (typeof query.day_key === "string") return previous;
      return [meal, ...saved];
    });
    log.create.mockImplementation(async data => {
      const row = { ...data, id: "copy-" + saved.length };
      saved.push(row);
      if (saved.length === 2) throw new Error("Lost response");
      return row;
    });
    const first = render(<NutritionV2Shell />);
    const [copy] = await screen.findAllByRole("button", { name: "Same as yesterday" });
    fireEvent.click(copy);
    await screen.findByText(/Couldn’t confirm every meal/);
    first.unmount();
    render(<NutritionV2Shell />);
    const [retry] = await screen.findAllByRole("button", { name: "Same as yesterday" });
    fireEvent.click(retry);
    await screen.findByText("Yesterday’s meals copied");
    expect(log.create).toHaveBeenCalledTimes(2);
    expect(log.filter.mock.calls.filter(([query]) => typeof query.day_key === "string")).toHaveLength(1);
    expect(JSON.stringify(localStorage)).not.toContain("Soup");
    expect(JSON.stringify(sessionStorage)).not.toContain("Soup");
  });

  it("refreshes only hydration after a glass and returns the meal dialog to its opener", async () => {
    render(<NutritionV2Shell />);
    const water = await screen.findByRole("button", { name: "Add water" });
    api.entities.HydrationLog.filter.mockResolvedValue([{ id: "glass", user_id: "owner", day_key: today, amount_ml: 250 }]);
    fireEvent.click(water);
    expect(await screen.findByText("1 of 8 glasses today")).toBeInTheDocument();
    expect(api.entities.HydrationLog.create).toHaveBeenCalledWith(expect.objectContaining({ source: "manual" }));
    expect(api.entities.MealLog.filter).toHaveBeenCalledTimes(2);
    const trigger = screen.getByRole("button", { name: "Add a meal" });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Add a meal" });
    expect(await within(dialog).findByText("Porridge")).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement, { key: "Escape" });
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("rejects stale hydration and does not accept duplicate taps", async () => {
    render(<NutritionV2Shell />);
    const water = await screen.findByRole("button", { name: "Add water" });
    fireEvent.click(water);
    fireEvent.click(water);
    await screen.findByText(/Couldn’t confirm the water/);
    expect(api.entities.HydrationLog.create).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("+250 ml water")).toBeNull();
  });

  it("uses the wrapped menu and recovers a lost receipt without a duplicate fallback plan", async () => {
    const plans = [];
    const menu = { days: Array.from({ length: 7 }, (_, index) => ({
      day_number: index + 1,
      meals: { breakfast: { name: "Oats" }, lunch: { name: "Rice" }, dinner: { name: "Lentils" }, snack: { name: "Pear" } },
    })) };
    api.functions.invoke.mockResolvedValueOnce({ data: { ok: true, user_id: "owner", mode: "meal_plan", data: menu } });
    api.entities.MealPlans.create.mockImplementationOnce(async values => {
      plans.push({ ...values, id: "week" });
      throw new Error("Lost receipt");
    });
    api.entities.MealPlans.filter.mockImplementation(async query =>
      plans.filter(row => Object.entries(query).every(([key, value]) => row[key] === value)));
    render(<NutritionV2Shell />);
    fireEvent.click(await screen.findByRole("button", { name: "Plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Open the planner" }));
    const planner = within(screen.getByRole("dialog", { name: "Plan your week" }));
    const generate = () => planner.getByRole("button", { name: "Generate my varied week" });
    fireEvent.click(generate());
    await planner.findByText(/Couldn’t confirm your week/);
    expect(api.entities.MealPlans.create).toHaveBeenCalledTimes(1);
    expect(plans[0].plan_days[0].breakfast).toEqual(["Oats"]);
    fireEvent.click(generate());
    await planner.findByText("Your week is saved.");
    expect(api.functions.invoke).toHaveBeenCalledTimes(1);
    expect(api.functions.invoke).toHaveBeenCalledWith("generateMealPlan",
      expect.objectContaining({ user_id: "owner", mode: "meal_plan", duration_days: 7 }));
    expect(api.entities.MealPlans.create).toHaveBeenCalledTimes(1);
  });

  it("pages a busy week and refuses to display a repeated page as a total", async () => {
    const fullPage = Array.from({ length: 250 }, (_, i) => ({ ...meal, id: "meal-" + i }));
    const filter = api.entities.MealLog.filter;
    filter.mockImplementation(async (query, sort, limit, offset) => {
      if (limit === 12) return [];
      if (!offset) return fullPage;
      return [meal];
    });
    render(<NutritionV2Shell />);
    await screen.findByText(/82830 of 2000 kcal/);
    expect(screen.getAllByRole("button", { name: "Remove" })).toHaveLength(12);
    fireEvent.click(screen.getByRole("button", { name: "Show more meals" }));
    expect(screen.getAllByRole("button", { name: "Remove" })).toHaveLength(24);
    expect(filter).toHaveBeenCalledWith(expect.objectContaining({ user_id: "owner" }), "-logged_at", 250, 250);
    filter.mockResolvedValue(fullPage);
    const onUpdate = api.entities.MealLog.subscribe.mock.calls.at(-1)[0];
    await act(() => onUpdate());
    expect(await screen.findByText("Meals unavailable")).toBeVisible();
  });

  it("reconciles a lost preference create and clears the goal explicitly", async () => {
    const profile = api.entities.NutritionProfile;
    let stored;
    profile.filter.mockImplementation(async () => stored ? [stored] : []);
    profile.create.mockImplementationOnce(async values => {
      stored = { ...values, id: "profile" };
      throw new Error("Lost acknowledgement");
    });
    profile.update.mockImplementationOnce(async (id, patch) => {
      stored = { ...stored, ...patch };
      return stored;
    });
    render(<NutritionV2Shell />);
    fireEvent.click(await screen.findByRole("button", { name: "Plan" }));
    fireEvent.click(screen.getByRole("button", { name: "Open the planner" }));
    const planner = within(screen.getByRole("dialog", { name: "Plan your week" }));
    const goal = () => planner.getByRole("button", { name: "Energy" });
    fireEvent.click(goal());
    await screen.findByText(/couldn’t confirm the change to your nutrition profile/);
    fireEvent.click(goal());
    await waitFor(() => expect(profile.update).toHaveBeenCalledWith("profile", expect.objectContaining({ goal_mode: null })));
    expect(profile.create).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByText(/couldn’t confirm the change to your nutrition profile/)).toBeNull());
  });
});
