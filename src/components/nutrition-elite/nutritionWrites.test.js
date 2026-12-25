import { beforeEach, describe, expect, it, vi } from "vitest";
import { base44 } from "@/api/base44Client";
import {
  changeKitchenRow, conflictsWithChoices, createKitchenRow, removeKitchenRow, saveShopping, validateMenu,
} from "./nutritionWrites";

const mock = vi.hoisted(() => ({
  auth: { me: vi.fn() },
  entities: { ShoppingList: { filter: vi.fn(), create: vi.fn(), delete: vi.fn(), update: vi.fn() } },
}));
vi.mock("@/api/base44Client", () => ({ base44: mock }));

const owner = "owner";
const week = "2026-12-21";
const scope = { user_id: owner, week_start: week };
const old = { ...scope, id: "old", source: "meal_plan", meal_plan_id: "earlier", ingredient_name: "Milk" };
const manual = { ...scope, id: "manual", source: "manual", ingredient_name: "Tomatoes" };
const ingredients = [{ name: "Pepper" }, { name: "Rice" }, { name: " RICE " }];
const shop = base44.entities.ShoppingList;
let rows;

beforeEach(() => {
  vi.resetAllMocks();
  rows = [old, manual];
  base44.auth.me.mockResolvedValue({ id: owner });
  shop.filter.mockImplementation(async query =>
    rows.filter(row => Object.entries(query).every(([key, value]) => row[key] === value)));
  shop.create.mockImplementation(async values => {
    const row = { ...values, id: "item-" + rows.length };
    rows.push(row);
    return row;
  });
  shop.delete.mockImplementation(async id => {
    rows = rows.filter(row => row.id !== id);
  });
});

describe("Kitchen receipts", () => {
  it("rejects an unconfirmed create and keeps the earlier shopping list", async () => {
    shop.create.mockResolvedValueOnce({ id: "new", user_id: owner });
    await expect(saveShopping(owner, week, ingredients, "plan", true)).rejects.toThrow();
    expect(shop.delete).not.toHaveBeenCalled();
    expect(rows).toEqual([old, manual]);
  });

  it("can resume a partial replacement without duplicates or deleting manual rows", async () => {
    shop.create.mockResolvedValueOnce(null);
    await expect(saveShopping(owner, week, ingredients, "plan", true)).rejects.toThrow();
    expect(shop.delete).not.toHaveBeenCalled();
    const result = await saveShopping(owner, week, ingredients, "plan", true);
    expect(result).toHaveLength(3);
    expect(result).toContainEqual(manual);
    expect(result.filter(row => row.meal_plan_id === "plan")).toHaveLength(2);
    expect(shop.delete).toHaveBeenCalledExactlyOnceWith(old.id);
    expect(shop.create).toHaveBeenCalledTimes(3);
    await saveShopping(owner, week, ingredients, "plan", true);
    expect(shop.create).toHaveBeenCalledTimes(3);
  });

  it("refuses to remove rows from a different account or week", async () => {
    shop.filter.mockResolvedValueOnce([{ ...old, user_id: "other" }]);
    await expect(saveShopping(owner, week, ingredients, "plan", true)).rejects.toThrow();
    shop.filter.mockResolvedValueOnce([{ ...old, week_start: "2026-12-14" }]);
    await expect(removeKitchenRow(shop, owner, { id: old.id, week_start: week })).rejects.toThrow();
    expect(shop.create).not.toHaveBeenCalled();
    expect(shop.delete).not.toHaveBeenCalled();
  });

  it("rejects a mismatched receipt or missing readback on a single create", async () => {
    shop.create.mockResolvedValueOnce({ id: "new", user_id: "someone else" });
    await expect(createKitchenRow(shop, owner, scope, () => true)).rejects.toThrow();
    shop.create.mockResolvedValueOnce({ id: "new", user_id: owner });
    await expect(createKitchenRow(shop, owner, scope, () => true)).rejects.toThrow();
  });

  it("rejects partial owner, list and receipt results before accepting an edit", async () => {
    base44.auth.me.mockResolvedValueOnce({ id: owner, failed: true });
    await expect(createKitchenRow(shop, owner, scope, () => true)).rejects.toThrow();
    expect(shop.create).not.toHaveBeenCalled();
    shop.filter.mockResolvedValueOnce(Object.assign([old], { partial: true }));
    await expect(removeKitchenRow(shop, owner, { id: old.id })).rejects.toThrow();
    expect(shop.delete).not.toHaveBeenCalled();
    shop.create.mockResolvedValueOnce({ ...old, confirmed: false });
    await expect(createKitchenRow(shop, owner, scope, () => true)).rejects.toThrow();
  });

  it("requires a matching updated value and a confirmed removal", async () => {
    shop.update.mockResolvedValue({ ...old, is_checked: true });
    await expect(changeKitchenRow(shop, owner, { id: old.id }, { is_checked: true },
      (row, written) => Boolean(row.is_checked) === !!written)).rejects.toThrow();
    shop.delete.mockResolvedValueOnce({ success: true });
    await expect(removeKitchenRow(shop, owner, { id: old.id })).rejects.toThrow();
  });
});

describe("Generated menus", () => {
  const weekMenu = () => ({
    days: Array.from({ length: 7 }, (_, index) => ({
      day_number: index + 1,
      meals: { breakfast: { name: "Oats" }, lunch: { name: "Rice" }, dinner: { name: "Lentils" }, snack: { name: "Pear" } },
    })),
    shopping_list: ["Lentils", "Rice"],
  });

  it("accepts exactly seven numbered days with all four meal slots", () => {
    const data = weekMenu();
    expect(validateMenu(data, [], [])[0]).toEqual({
      day: 0, breakfast: ["Oats"], lunch: ["Rice"], dinner: ["Lentils"], snack: ["Pear"],
    });
    data.days[6].day_number = 1;
    expect(() => validateMenu(data, [], [])).toThrow();
    data.days[6].day_number = 7;
    delete data.days[6].meals.snack;
    expect(() => validateMenu(data, [], [])).toThrow();
  });

  it("checks dish names, listed ingredients and shopping names for explicit conflicts", () => {
    const data = weekMenu();
    data.days[2].meals.dinner.name = "Chicken soup";
    expect(() => validateMenu(data, ["Vegan"], [])).toThrow();
    expect(conflictsWithChoices("Soup", ["Dairy-Free"], [], { ingredients: [{ name: "Yoghurt" }] })).toBe(true);
    expect(conflictsWithChoices("Eggs on toast", ["Egg-Free"], [])).toBe(true);
    data.days[2].meals.dinner.name = "Soup";
    data.shopping_list.push("Roasted almonds");
    expect(() => validateMenu(data, ["Nut-Free"], [])).toThrow();
    data.shopping_list = ["Peanut butter"];
    expect(() => validateMenu(data, [], ["peanuts"])).toThrow();
  });
});
