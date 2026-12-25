import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { recipeByTitle, shoppingCategoryFor } from "@/data/recipeLibrary";
import { loggerReceipt } from "../manualLogger";

export async function verifyNutritionOwner(owner) {
  const account = await withTimeout(base44.auth.me({ fresh: true }), 5000, "Account");
  if (!owner || account?.id !== owner || !loggerReceipt(account)) throw new Error("Account changed");
  return account;
}

function matches(row, fields) {
  return Object.entries(fields).every(([key, expected]) => row[key] === expected);
}

function validReceipt(row, owner, id) {
  return typeof row?.id === "string" && !!row.id.trim() && (!id || row.id === id) &&
    row.user_id === owner && loggerReceipt(row);
}

// Never use a broad result as permission to change an item. Scope by owner and
// check the returned identity, even when a provider ignored a filter.
export async function readKitchenRows(entity, owner, scope) {
  const query = { ...scope, user_id: owner };
  const rows = await withTimeout(entity.filter(query), 6000, "Kitchen");
  if (!Array.isArray(rows) || !loggerReceipt(rows) || (scope.id && rows.length > 1) ||
      rows.some(row => !validReceipt(row, owner) || !matches(row, query)) ||
      new Set(rows.map(row => row.id)).size !== rows.length) throw new Error("Unexpected kitchen records");
  await verifyNutritionOwner(owner);
  return rows;
}

export async function createKitchenRow(entity, owner, values, expected, attempt, active = () => true) {
  await verifyNutritionOwner(owner);
  if (!active()) throw new Error("Kitchen closed");
  if (attempt?.data) {
    if (attempt.data.user_id !== owner || attempt.busy) throw new Error("Unconfirmed save");
    const scope = attempt.id ? { id: attempt.id } : { created_at: attempt.data.created_at };
    const rows = await readKitchenRows(entity, owner, scope);
    if (!active() || rows.length > 1 || (rows.length && !expected(rows[0]))) throw new Error("Unconfirmed save");
    if (rows.length) return rows[0];
    if (attempt.id || !attempt.rejected) throw new Error("Unconfirmed save");
  }
  const data = attempt?.data || { ...values, user_id: owner };
  if (attempt) {
    attempt.data = data;
    attempt.busy = true;
    attempt.rejected = false;
  }
  const request = Promise.resolve().then(() => {
    if (!active()) throw new Error("Kitchen closed");
    return entity.create(data);
  }).then(row => {
    if (attempt && row?.id) attempt.id = row.id;
    return row;
  }, error => {
    if (attempt) attempt.rejected = true;
    throw error;
  }).finally(() => {
    if (attempt) attempt.busy = false;
  });
  const receipt = await withTimeout(request, 8000, "Save");
  if (!validReceipt(receipt, owner) || !active()) throw new Error("Unconfirmed save");
  const [saved] = await readKitchenRows(entity, owner, { id: receipt.id });
  if (!saved || !expected(saved)) throw new Error("Unconfirmed save");
  return saved;
}

export async function changeKitchenRow(entity, owner, scope, patch, expected) {
  const [current] = await readKitchenRows(entity, owner, scope);
  if (!current || !expected(current)) throw new Error("Record changed");
  const receipt = await withTimeout(entity.update(current.id, patch), 8000, "Save");
  if (!validReceipt(receipt, owner, current.id)) throw new Error("Unconfirmed update");
  const [saved] = await readKitchenRows(entity, owner, scope);
  if (!saved || !expected(saved, true)) throw new Error("Unconfirmed update");
  return saved;
}

export async function removeKitchenRow(entity, owner, scope) {
  const [current] = await readKitchenRows(entity, owner, scope);
  if (!current) throw new Error("Record unavailable");
  const removed = await withTimeout(entity.delete(current.id), 6000, "Remove");
  if (removed === false || (removed && !loggerReceipt(removed))) throw new Error("Remove failed");
  if ((await readKitchenRows(entity, owner, scope)).length) throw new Error("Unconfirmed removal");
}

const normalise = value => value.trim().toLowerCase().replace(/\s+/g, " ");

// Confirm all intended ingredients before removing the previous generated list.
// A partial retry starts from the latest stored list and skips existing rows.
export async function saveShopping(owner, week, ingredients, planId = "", replace = false) {
  const entity = base44.entities.ShoppingList;
  const scope = { week_start: week };
  const source = planId ? "meal_plan" : "manual";
  const wanted = new Map();
  for (const ingredient of ingredients) {
    const name = ingredient.name?.trim();
    if (!name) throw new Error("Missing ingredient");
    wanted.set(normalise(name), {
      ...scope, ingredient_name: name, quantity_text: ingredient.quantity_text || "",
      category: shoppingCategoryFor(name), is_checked: false, source,
      ...(planId ? { meal_plan_id: planId } : {}),
    });
  }
  if (!wanted.size || (replace && !planId)) throw new Error("Missing shopping list");
  const before = await readKitchenRows(entity, owner, scope);
  const belongs = item => item.source === source && (!planId || item.meal_plan_id === planId);
  const keys = rows => new Set(rows.filter(belongs).map(row => normalise(row.ingredient_name)));
  const existing = keys(before);
  const receipts = [];
  for (const [name, values] of wanted) {
    if (existing.has(name)) continue;
    const receipt = await withTimeout(entity.create({ ...values, user_id: owner }), 6000, "Shopping");
    if (!validReceipt(receipt, owner) || !belongs(receipt) || receipt.week_start !== week ||
        normalise(receipt.ingredient_name) !== name) throw new Error("Unconfirmed shopping");
    receipts.push({ id: receipt.id, name });
  }
  const saved = await readKitchenRows(entity, owner, scope);
  const confirmed = keys(saved);
  if ([...wanted.keys()].some(name => !confirmed.has(name)) ||
      receipts.some(receipt => !saved.some(item => item.id === receipt.id && belongs(item) &&
        normalise(item.ingredient_name) === receipt.name))) throw new Error("Unconfirmed shopping");

  if (!replace) return saved;
  const old = before.filter(row => row.source === "meal_plan" && row.meal_plan_id !== planId);
  if (!old.length) return saved;
  for (const item of old) {
    const current = saved.find(row => row.id === item.id);
    if (!current) continue;
    if (!matches(current, { source: "meal_plan", meal_plan_id: item.meal_plan_id, ingredient_name: item.ingredient_name })) {
      throw new Error("List changed");
    }
    await verifyNutritionOwner(owner);
    const receipt = await withTimeout(entity.delete(item.id), 6000, "Remove");
    if (receipt === false || (receipt && !loggerReceipt(receipt))) throw new Error("Remove failed");
  }
  const final = await readKitchenRows(entity, owner, scope);
  const names = keys(final);
  if ([...wanted.keys()].some(name => !names.has(name)) ||
      old.some(previous => final.some(item => item.id === previous.id))) throw new Error("Incomplete shopping");
  return final;
}

// These checks catch explicit conflicts only. The meal generator returns names,
// not a full ingredient declaration. Never represent the result as allergy-safe.
const exclusions = {
  nut: /\b(nuts?|peanuts?|almonds?|walnuts?|cashews?|pistachios?|hazelnuts?|pecans?|pesto)\b/i,
  dairy: /\b(dairy|milk|cheese|yogh?urt|cream|butter|whey|paneer|ghee)\b/i,
  egg: /\b(eggs?|omelett?e?s?|mayonnaise|mayo)\b/i,
  gluten: /\b(gluten|wheat|barley|rye|bread|toast|pasta|noodles?|couscous|flour|wraps?)\b/i,
  shellfish: /\b(shellfish|shrimps?|prawns?|crabs?|lobsters?|mussels?|oysters?|scallops?)\b/i,
  vegetarian: /\b(chicken|turkey|beef|pork|meat|steak|bacon|lamb|fish|salmon|tuna|prawns?|anchovies|cod|sausages?)\b/i,
};

export function conflictsWithChoices(name, dietary, allergens, recipe = recipeByTitle(name)) {
  const description = [name, ...(recipe?.ingredients || []).map(item => item.name)].join(" ").toLowerCase();
  if (recipe && dietary.includes("Vegan") && !recipe.diet.includes("vegan")) return true;
  if (recipe && dietary.includes("Vegetarian") && !recipe.diet.some(tag => tag === "veg" || tag === "vegan")) return true;
  if (recipe && dietary.includes("Gluten-Free") && !recipe.diet.includes("gf")) return true;
  const terms = [...dietary.filter(item => item !== "High-Protein"), ...allergens]
    .map(value => normalise(value).replace(/^no\s+/, "").replace(/[- ]free$/, "").replace(/s$/, ""));
  if (terms.includes("vegan")) terms.push("vegetarian", "egg", "dairy", "shellfish", "honey");
  return terms.some(term => term && (Object.hasOwn(exclusions, term)
    ? exclusions[term].test(description)
    : description.includes(term)));
}

export function validateMenu(data, dietary, allergens) {
  const days = data?.days;
  if (!Array.isArray(days) || days.length !== 7) throw new Error("Incomplete week");
  const plan = days.map(({ day_number, meals }) => {
    if (!Number.isInteger(day_number) || day_number < 1 || day_number > 7) throw new Error("Invalid day");
    const result = { day: day_number - 1 };
    for (const slot of ["breakfast", "lunch", "dinner", "snack"]) {
      const name = meals?.[slot]?.name?.trim();
      if (!name || conflictsWithChoices(name, dietary, allergens)) throw new Error("Meal unavailable");
      result[slot] = [name];
    }
    return result;
  });
  if (new Set(plan.map(day => day.day)).size !== 7) throw new Error("Duplicate day");
  if (data.shopping_list !== undefined && (!Array.isArray(data.shopping_list) ||
      data.shopping_list.some(name => typeof name !== "string" || !name.trim() ||
        conflictsWithChoices(name, dietary, allergens)))) throw new Error("Invalid shopping list");
  return plan.sort((a, b) => a.day - b.day);
}
