import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { format, startOfWeek } from "date-fns";
import UnifiedInsightsTab from "./UnifiedInsightsTab";
import UnifiedShoppingTab from "./UnifiedShoppingTab";

const api = vi.hoisted(() => ({
  auth: { me: vi.fn() },
  entities: Object.fromEntries(["MealLog", "DailyCheckins", "HydrationLog", "NutritionInsight", "WeeklyInsights",
    "UserProfile", "ShoppingList", "MealPlans"].map(name => [name, { filter: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() }])),
  integrations: { Core: { InvokeLLM: vi.fn(), SendEmail: vi.fn() } },
}));
vi.mock("@/api/base44Client", () => ({ base44: api }));
const user = { id: "owner", email: "fixture@example.invalid" };
const consent = { user_id: user.id, id: "profile", consent_ai_processing: true };
const day_key = format(new Date(), "yyyy-MM-dd");
const week_start = format(startOfWeek(new Date(), { weekStartsOn: 1 }), "yyyy-MM-dd");
const meal = { id: "meal", user_id: user.id, day_key, raw_text: "Private food description" };
const plan = { id: "plan", user_id: user.id, week_start, is_active: true, plan_days: [{ day: 0, lunch: ["Custom bowl"] }] };
const { WeeklyInsights, ShoppingList, MealPlans, UserProfile } = api.entities;
const ai = api.integrations.Core.InvokeLLM;
const button = name => screen.getByRole("button", { name });

function records(entity, initial) {
  let rows = initial;
  entity.filter.mockImplementation(async query => rows.filter(row =>
    Object.entries(query).every(([key, value]) => row[key] === value)));
  entity.create.mockImplementation(async values => {
    const row = { id: String(rows.length + 1), ...values };
    rows.push(row);
    return row;
  });
  entity.update.mockImplementation(async (id, patch) => {
    rows = rows.map(row => row.id === id ? { ...row, ...patch } : row);
    return rows.find(row => row.id === id);
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  api.auth.me.mockResolvedValue(user);
  for (const entity of Object.values(api.entities)) entity.filter.mockResolvedValue([]);
  UserProfile.filter.mockResolvedValue([consent]);
  api.entities.MealLog.filter.mockResolvedValue([meal]);
  records(WeeklyInsights, [{ id: "health", user_id: user.id, week_start, insight_text: "Personal health", avg_mood: 2 }]);
  records(ShoppingList, [{ id: "manual", user_id: user.id, week_start, source: "manual", ingredient_name: "Milk" }]);
  records(MealPlans, [plan]);
});

it("keeps the local story when AI consent is denied", async () => {
  UserProfile.filter.mockResolvedValue([{ ...consent, consent_ai_processing: false }]);
  render(<UnifiedInsightsTab user={user} />);
  await screen.findByText(/A gentle start/);
  expect(ai).not.toHaveBeenCalled();
  fireEvent.click(button("Refine wording"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Turn on AI insights");
  expect(screen.getByText(/A gentle start/)).toBeVisible();
  expect(ai).not.toHaveBeenCalled();
  expect(WeeklyInsights.create).not.toHaveBeenCalled();
});

it("shares aggregate counts and saves a separate nutrition story", async () => {
  ai.mockResolvedValue("One meal across one day.");
  render(<UnifiedInsightsTab user={user} profile={{ life_stage: "pregnant" }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Refine wording" }));
  await screen.findByText("One meal across one day.");
  const prompt = ai.mock.calls[0][0].prompt;
  expect(prompt).toContain("Meals logged: 1");
  for (const value of [user.id, user.email, meal.raw_text, "pregnant", "Personal health"]) expect(prompt).not.toContain(value);
  expect(WeeklyInsights.update).not.toHaveBeenCalled();
  expect(WeeklyInsights.create).toHaveBeenCalledWith(expect.objectContaining({ user_id: user.id, summary_type: "nutrition" }));
});

it("discards a response after the owner changes", async () => {
  let finish;
  ai.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const view = render(<UnifiedInsightsTab user={user} />);
  fireEvent.click(await screen.findByRole("button", { name: "Refine wording" }));
  await waitFor(() => expect(finish).toBeDefined());
  view.rerender(<UnifiedInsightsTab user={{ id: "other" }} />);
  await act(async () => finish("Old story"));
  expect(screen.queryByText("Old story")).toBeNull();
  expect(WeeklyInsights.create).not.toHaveBeenCalled();
});

it("preserves the existing story if the weekly record lookup fails", async () => {
  WeeklyInsights.filter.mockRejectedValue(new Error("Offline"));
  render(<UnifiedInsightsTab user={user} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Some records");
  expect(screen.getByText(/A gentle start/)).toBeVisible();
  expect(button("Refine wording")).toBeDisabled();
});

it("asks before using AI for unknown meals and keeps the local option available", async () => {
  UserProfile.filter.mockResolvedValue([{ ...consent, consent_ai_processing: false }]);
  render(<UnifiedShoppingTab user={user} />);
  fireEvent.click(await screen.findByRole("button", { name: "Build from plan" }));
  expect(await screen.findByText("Custom bowl")).toBeVisible();
  expect(ai).not.toHaveBeenCalled();
  fireEvent.click(button("Suggest ingredients with AI"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Turn on AI insights");
  expect(ai).not.toHaveBeenCalled();
  expect(ShoppingList.create).not.toHaveBeenCalled();
  fireEvent.click(button("Keep meal names"));
  await waitFor(() => expect(screen.queryByText("Keep meal names")).toBeNull());
  expect(ShoppingList.create).toHaveBeenCalledWith(expect.objectContaining({ ingredient_name: "Custom bowl", user_id: user.id }));
  expect(ShoppingList.delete).not.toHaveBeenCalled();
  expect(screen.getByText("Milk")).toBeVisible();
});

it("never publishes another account’s shopping list", async () => {
  ShoppingList.filter.mockResolvedValue([{ user_id: "other", week_start, ingredient_name: "Wrong", id: "foreign" }]);
  render(<UnifiedShoppingTab user={user} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("verify your shopping list");
  expect(screen.queryByText("Wrong")).toBeNull();
});

it("retains the list and blocks shopping writes after consent changes mid-request", async () => {
  ai.mockImplementationOnce(async () => {
    UserProfile.filter.mockResolvedValue([{ ...consent, consent_ai_processing: false }]);
    return { items: [{ name: "Tomatoes" }] };
  });
  render(<UnifiedShoppingTab user={user} />);
  fireEvent.click(await screen.findByRole("button", { name: "Build from plan" }));
  fireEvent.click(await screen.findByRole("button", { name: "Suggest ingredients with AI" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Turn on AI insights");
  expect(ShoppingList.create).not.toHaveBeenCalled();
  expect(ShoppingList.delete).not.toHaveBeenCalled();
  expect(screen.getByText("Milk")).toBeVisible();
});
