import { createClientFromRequest } from 'npm:@base44/sdk@0.8.20';
import OpenAI from 'npm:openai';

const openai = new OpenAI({ apiKey: Deno.env.get("OPENAI_API_KEY"), maxRetries: 0 });
const slots = ["breakfast", "lunch", "dinner", "snack"];
const denied = () => Response.json({ error: "Account or AI consent unavailable" }, { status: 403 });
const unavailable = () => Response.json({ error: "Meal planning is unavailable. Try again." }, { status: 503 });
const invalid = () => Response.json({ error: "Check the meal plan choices." }, { status: 400 });

function withTimeout(promise, ms) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("Request timed out")), ms);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

function valid(value) {
  return value && !value.error && !value.failed && !value.partial && value.ok !== false && value.success !== false;
}

function text(value) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 240;
}

function mealList(value) {
  if (value == null) return [];
  if (Array.isArray(value)) return value;
  if (typeof value !== "object" || !Object.keys(value).every(key => slots.includes(key)) ||
      !Object.values(value).every(Array.isArray)) return null;
  return Object.values(value).flat();
}

function validResult(data, mode, days, requested) {
  if (!valid(data) || typeof data !== "object" || Array.isArray(data)) return false;
  if (mode === "recipe") {
    return text(data.recipe_name) && Array.isArray(data.ingredients) && data.ingredients.length > 0 &&
      data.ingredients.every(row => text(row?.name)) && Array.isArray(data.instructions) &&
      data.instructions.length > 0 && data.instructions.every(line => typeof line === "string" && line.trim());
  }
  return Array.isArray(data.days) && data.days.length === days &&
    new Set(data.days.map(day => day?.day_number)).size === days &&
    data.days.every(day => Number.isInteger(day?.day_number) && day.day_number > 0 && day.day_number <= days &&
      requested.every(slot => text(day.meals?.[slot]?.name))) &&
    (data.shopping_list === undefined || (Array.isArray(data.shopping_list) &&
      data.shopping_list.length <= 25 && data.shopping_list.every(text)));
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const body = await withTimeout(req.json(), 4000).catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return invalid();
    const { user_id } = body;
    if (!text(user_id) || user_id !== user_id.trim()) return denied();

    async function verifyConsent() {
      const actor = await withTimeout(base44.auth.me(), 4000);
      if (!valid(actor) || actor.id !== user_id) return false;
      const rows = await withTimeout(base44.entities.UserProfile.filter({ user_id }, "-updated_date", 100), 5000);
      if (!valid(rows) || !Array.isArray(rows) || !rows.length || rows.length >= 100 ||
          rows.some(row => !valid(row) || !text(row.id) || row.user_id !== user_id ||
            row.consent_ai_processing !== true) || new Set(rows.map(row => row.id)).size !== rows.length) return false;
      const current = await withTimeout(base44.auth.me(), 4000);
      return valid(current) && current.id === user_id;
    }
    if (!await verifyConsent()) return denied();

    const {
      mode,
      wellness_goal,
      ingredients,
      usual_meals,
      loved_meals,
      duration_days = 7,
      dietary_preferences = [],
      cuisine_preference,
      included_meal_types,
      calorie_target,
      protein_target,
      weekly_budget,
      surprise_me = false,
    } = body;
    const usual = mealList(usual_meals);
    const loved = mealList(loved_meals);
    const requested = included_meal_types ?? slots;
    const lists = [ingredients ?? [], dietary_preferences, usual, loved];
    if (!["recipe", "meal_plan"].includes(mode) || ![3, 5, 7].includes(duration_days) ||
        !Array.isArray(requested) || !requested.length || new Set(requested).size !== requested.length ||
        !requested.every(slot => slots.includes(slot)) ||
        !lists.every(list => Array.isArray(list) && list.length <= 100 && list.every(text)) ||
        ![wellness_goal, cuisine_preference].every(value => value == null || value === "" || text(value)) ||
        ![calorie_target, protein_target, weekly_budget].every(value => value == null ||
          (typeof value === "number" && Number.isFinite(value) && value >= 0)) ||
        typeof surprise_me !== "boolean") return invalid();

    const goalDescriptions = {
      energy: "boost energy levels with complex carbs, iron, B vitamins, and balanced blood sugar",
      digestion: "support healthy digestion with fiber, probiotics, fermented foods, and anti-inflammatory ingredients",
      sleep: "promote better sleep with tryptophan-rich foods, magnesium, and avoiding stimulants",
      mood: "support mood with omega-3s, B vitamins, magnesium, and gut-healthy foods",
      hydration: "maximize hydration with water-rich foods, electrolytes, and minimal diuretics",
      hormone: "support hormone balance with phytoestrogens, zinc, healthy fats, and cruciferous vegetables",
    };

    const goalContext = goalDescriptions[wellness_goal] || "support general wellness and balanced nutrition";
    const ingredientList = (ingredients || []).join(", ") || "no specific ingredients provided";
    const usualMealsList = usual.join(", ") || "none";
    const lovedMealsList = loved.join(", ") || "none";
    const dietaryStr = dietary_preferences?.length ? dietary_preferences.join(", ") : "no specific dietary restrictions";
    const cuisineStr = cuisine_preference || "any cuisine";

    let nutritionNote = "";
    if (calorie_target) nutritionNote += ` Target ~${calorie_target} kcal per day.`;
    if (protein_target) nutritionNote += ` Aim for ~${protein_target}g protein per day.`;

    const budgetNum = Number(weekly_budget);
    const budgetNote = Number.isFinite(budgetNum) && budgetNum > 0
      ? `\nWeekly grocery budget: around £${Math.round(budgetNum)} total (UK prices). Favour affordable, in-season staples; reuse ingredients across meals to minimise waste and cost; keep premium/specialist items rare. Keep the shopping list realistically within this budget.`
      : "";

    let prompt;

    if (mode === "recipe") {
      const surpriseContext = surprise_me
        ? "Be creative and surprise the user with something delicious and unexpected — avoid common 'health food' clichés."
        : `Available ingredients: ${ingredientList}\nUser's usual meals: ${usualMealsList}`;

      prompt = `You are a professional nutritionist and chef creating a recipe for a women's wellness app.

    Wellness goal: ${wellness_goal ? `${wellness_goal} — ${goalContext}` : "general wellness"}
    Dietary preferences: ${dietaryStr}
    Cuisine preference: ${cuisineStr}
    ${surpriseContext}

    IMPORTANT DIVERSITY RULES — follow ALL of these:
    1. Do NOT use quinoa unless the user explicitly requested it.
    2. Do NOT default to clichés like buddha bowls, acai bowls, overnight oats, or chia pudding unless cuisine preference calls for it.
    3. If cuisine is "Any" or unspecified, choose a non-Western cuisine at least 60% of the time — e.g. Japanese, West African, Persian, Vietnamese, Peruvian, Ethiopian, Turkish, Korean, Moroccan, Indian.
    4. Vary the cooking method — choose from: braised, steamed, roasted, raw, poached, wok-fried, baked, grilled, slow-cooked, one-pot, pan-seared.
    5. The recipe must feel genuinely different from a standard "wellness recipe" — surprise the user.
    6. Pick an unexpected PRIMARY ingredient that is still delicious and achievable.

    Create ONE complete, delicious recipe that respects all dietary preferences, supports the wellness goal, and is achievable for a home cook. Include up to 2 add-on suggestions.

    Return ONLY valid JSON:
    {
    "recipe_name": "string",
    "tagline": "short enticing description (max 15 words)",
    "cuisine_type": "string",
    "difficulty": "Easy|Medium|Advanced",
    "prep_time_minutes": number,
    "cook_time_minutes": number,
    "servings": number,
    "ingredients": [{"name": "string", "quantity": "string", "unit": "string", "optional": false}],
    "instructions": ["string — each step must be a FULL SENTENCE with real detail"],
    "nutritional_summary": {"calories": number, "protein_g": number, "carbs_g": number, "fat_g": number, "fiber_g": number},
    "wellness_benefits": ["string (max 3)"],
    "addon_suggestions": [{"name": "string", "reason": "string"}],
    "tip": "one practical cooking tip"
}`;

    } else {
      const mealTypesStr = requested.join(", ");

      prompt = `You are a professional nutritionist creating a ${duration_days}-day meal plan for a women's wellness app.

Wellness goal: ${wellness_goal ? `${wellness_goal} — ${goalContext}` : "general wellness"}
Dietary preferences: ${dietaryStr}
Cuisine/food preferences: ${cuisineStr}
Available/preferred ingredients: ${ingredientList}
User's usual meals: ${usualMealsList}
Meals the user has LOVED before (rated highly / returns to): ${lovedMealsList}
Meal types to include each day: ${mealTypesStr}
${nutritionNote}${budgetNote}

Create a ${duration_days}-day meal plan that:
- Respects all dietary preferences strictly
- Incorporates the user's usual meals where appropriate
- Brings back the user's LOVED meals: include up to TWO of them across the week, placed in a fitting slot, even if that means gently bending the no-repeat rules below (loved meals are the welcome exception — familiarity is a feature, not a failure)
- Builds on available ingredients to minimise shopping
- Supports the wellness goal every day
- Is varied and enjoyable, not repetitive
- Aligns with nutritional targets if provided
- Includes only the specified meal types per day
- Includes "add-on suggestions" — simple extras to boost wellness benefits

Return ONLY valid JSON. Keep it COMPACT — names + macros only, NO cook steps, NO long
descriptions (the planner shows the meal name and its macros; full recipes are generated
separately on demand). This keeps the response fast.
{
  "plan_name": "string",
  "wellness_focus": "string",
  "days": [
    {
      "day_number": number,
      "day_label": "Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday",
      "meals": {
        "breakfast": {"name": "string", "cuisine": "string", "nutritional_summary": {"calories": number, "protein_g": number, "carbs_g": number, "fat_g": number}},
        "lunch": {"name": "string", "cuisine": "string", "nutritional_summary": {"calories": number, "protein_g": number, "carbs_g": number, "fat_g": number}},
        "dinner": {"name": "string", "cuisine": "string", "nutritional_summary": {"calories": number, "protein_g": number, "carbs_g": number, "fat_g": number}},
        "snack": {"name": "string", "cuisine": "string", "nutritional_summary": {"calories": number, "protein_g": number, "carbs_g": number, "fat_g": number}}
      }
    }
  ],
  "shopping_list": ["string"],
  "weekly_tip": "string"
}

Only include the meal types specified (${mealTypesStr}) in each day's meals object.

CRITICAL CUISINE DIVERSITY — follow ALL of these or the plan fails:
(0) Each day MUST have at least one non-Western meal. Rotate through these cuisines across the 7 days: Day 1: Nigerian/West African, Day 2: Indian/South Asian, Day 3: Thai/Vietnamese, Day 4: Mediterranean/Greek, Day 5: Lebanese/Middle Eastern, Day 6: Mexican/Caribbean, Day 7: Japanese/Korean. Include the cuisine name in each meal object as a 'cuisine' field.
(1) Apart from the user's LOVED meals (the welcome exception above), no protein source (chicken, beef, fish, eggs, tofu, lentils, etc.) should appear more than once in the full plan.
(2) No two meals should share the same primary cooking method (stir-fry, baked, roasted, grilled, raw, steamed, soup).
(3) Every meal MUST include its nutritional_summary (calories + protein_g + carbs_g + fat_g) — these drive the planner's macro preview.
(4) The shopping list must be deduplicated and a maximum of 25 items; prioritise staples used across multiple meals.`;
    }

    if (prompt.length > 18000) return invalid();
    let data;
    try {
      const response = await withTimeout(openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [
          { role: "system", content: "You are a professional nutritionist and chef. Always return valid JSON only, no markdown, no extra text." },
          { role: "user", content: prompt }
        ],
        response_format: { type: "json_object" }
      }), 40000);
      const choice = response?.choices?.[0];
      if (response?.error || response?.choices?.length !== 1 || choice?.finish_reason !== "stop" ||
          choice?.message?.refusal) throw new Error("Incomplete response");
      data = JSON.parse(choice.message.content);
      if (!validResult(data, mode, duration_days, requested)) throw new Error("Incomplete plan");
    } catch {
      return Response.json({ error: "Couldn’t prepare your meal choices. Try again." }, { status: 502 });
    }
    if (!await verifyConsent()) return denied();
    return Response.json({ ok: true, user_id, mode, data }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return unavailable();
  }
});
