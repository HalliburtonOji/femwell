import { beforeEach, expect, it, vi } from "vitest";
import { generateMeal, mealRestrictions, mealScope } from "./mealGeneration";

const api = vi.hoisted(() => ({
  auth: { me: vi.fn() },
  entities: { UserProfile: { filter: vi.fn() } },
  functions: { invoke: vi.fn() },
}));
vi.mock("@/api/base44Client", () => ({ base44: api }));
const owner = "owner";
const consent = { id: "profile", user_id: owner, consent_ai_processing: true };
const request = { mode: "recipe", ingredients: ["oats"], dietary_preferences: ["No peanuts"] };
const recipe = { recipe_name: "Oats", ingredients: [{ name: "oats" }], instructions: ["Prepare the oats."] };
const result = { data: { ok: true, user_id: owner, mode: "recipe", data: recipe } };
const generate = () => generateMeal(owner, request, () => true);

beforeEach(() => {
  vi.resetAllMocks();
  api.auth.me.mockResolvedValue({ id: owner });
  api.entities.UserProfile.filter.mockResolvedValue([consent]);
  api.functions.invoke.mockResolvedValue(result);
});

it("sends only the displayed choices and the verified account", async () => {
  expect(await generate()).toEqual(result.data);
  expect(api.functions.invoke).toHaveBeenCalledExactlyOnceWith("generateMealPlan", { ...request, user_id: owner });
  expect(api.entities.UserProfile.filter).toHaveBeenCalledTimes(2);
  expect(mealScope(request)).toContain("No peanuts");
  expect(mealScope(request)).toContain("oats");
  expect(mealRestrictions({ allergens_avoid: "peanuts", diet_preferences: "Vegan" })).toEqual(["Vegan", "No peanuts"]);
});

it("blocks missing or conflicting consent before generation", async () => {
  api.entities.UserProfile.filter.mockResolvedValueOnce([consent, { ...consent, id: "two", consent_ai_processing: false }]);
  await expect(generate()).rejects.toThrow("AI insights are off");
  expect(api.functions.invoke).not.toHaveBeenCalled();
});

it("discards a result after consent is withdrawn", async () => {
  api.entities.UserProfile.filter.mockResolvedValueOnce([consent]).mockResolvedValueOnce([]);
  await expect(generate()).rejects.toThrow();
});

it.each([{ user_id: "wrong" }, { mode: "meal_plan" }, { ok: false }, { data: { ...recipe, instructions: [] } }])(
  "rejects an unverified recipe receipt", async patch => {
    api.functions.invoke.mockResolvedValueOnce({ data: { ...result.data, ...patch } });
    await expect(generate()).rejects.toThrow("Meal ideas unavailable");
  },
);
