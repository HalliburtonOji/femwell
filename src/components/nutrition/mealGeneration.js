import { base44 } from "@/api/base44Client";
import { requireAiConsent } from "@/utils/aiConsent";
import { withTimeout } from "@/utils/safeEntity";
import { useLayoutEffect, useRef } from "react";

export const mealSlots = ["breakfast", "lunch", "dinner", "snack"];
const word = value => typeof value === "string" && value.trim();

export function useMealOwner(owner) {
  const current = useRef(null);
  useLayoutEffect(() => {
    current.current = owner;
    return () => { current.current = null; };
  }, [owner]);
  return () => !!owner && current.current === owner;
}

function validPlan(data, fields) {
  const { duration_days: duration, included_meal_types: slots } = fields;
  if (!Array.isArray(data?.days) || data.days.length !== duration || !slots?.length ||
      (data.shopping_list != null && (!Array.isArray(data.shopping_list) || !data.shopping_list.every(word)))) return false;
  const dates = new Set();
  for (const day of data.days) {
    if (!Number.isInteger(day?.day_number) || day.day_number < 1 || day.day_number > duration ||
        !day.meals || Object.keys(day.meals).length !== slots.length ||
        !slots.every(slot => word(day.meals[slot]?.name))) return false;
    dates.add(day.day_number);
  }
  return dates.size === duration;
}

function validRecipe(data) {
  return word(data?.recipe_name) && Array.isArray(data.ingredients) && data.ingredients.length > 0 &&
    data.ingredients.every(item => word(item?.name)) && Array.isArray(data.instructions) &&
    data.instructions.length > 0 && data.instructions.every(word);
}

export async function generateMeal(owner, fields, active, timeout = 60000) {
  await requireAiConsent(owner, active);
  if (!active()) throw new Error("Account changed");
  const response = await withTimeout(base44.functions.invoke("generateMealPlan", {
    ...fields, user_id: owner,
  }), timeout, "Meal ideas");
  const receipt = response?.data;
  if (!active() || receipt?.ok !== true || receipt.error || receipt.user_id !== owner ||
      receipt.mode !== fields.mode || !(fields.mode === "recipe"
        ? validRecipe(receipt.data) : validPlan(receipt.data, fields))) throw new Error("Meal ideas unavailable");
  await requireAiConsent(owner, active);
  if (!active()) throw new Error("Account changed");
  return receipt;
}

export function generationError(error) {
  return error?.message === "AI insights are off"
    ? "Turn on AI insights in Settings to generate ideas."
    : "Couldn’t confirm these ideas. Check your choices and try again.";
}

export function mealRestrictions(profile, selected = []) {
  const list = value => typeof value === "string" ? value.split(",").map(item => item.trim()).filter(Boolean) : [];
  const allergens = list(profile?.allergens_avoid).map(name => /(-|\s)free$/i.test(name) ? name : "No " + name);
  return [...new Set([...selected, ...list(profile?.diet_preferences), ...allergens])];
}

export function mealScope(fields) {
  const lists = [fields.ingredients, fields.usual_meals, fields.loved_meals]
    .flatMap(value => Object.values(value || {}).flat());
  const values = [
    fields.mode === "recipe" ? "one recipe" : fields.duration_days + " days",
    ...(fields.included_meal_types || []),
    fields.wellness_goal, fields.cuisine_preference, ...(fields.dietary_preferences || []),
    ...new Set(lists),
    fields.weekly_budget && "£" + fields.weekly_budget + " weekly",
    fields.calorie_target && fields.calorie_target + " kcal",
    fields.protein_target && fields.protein_target + " g protein",
  ].filter(Boolean);
  return "AI uses " + values.join(" · ") + ".";
}
