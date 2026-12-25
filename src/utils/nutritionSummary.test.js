import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nutritionDoctorSummary, nutritionToday, nutritionCycleMemory } from "./nutritionSummary";

const api = vi.hoisted(() => ({ me: vi.fn(), meals: vi.fn(), water: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.me },
    entities: { MealLog: { filter: api.meals }, HydrationLog: { filter: api.water } },
  },
}));

const owner = "owner";
const profile = { user_id: owner, hydration_target_ml: 1800, life_stage: "reproductive" };
const interval = { from: "2025-03-29", to: "2025-03-31" };
const meal = (id, day_key, calories, iron_mg) => ({
  id, user_id: owner, day_key, ai_analysis: { summary: { calories, protein_g: 10, iron_mg } },
});
const drink = (id, day_key, amount_ml) => ({ id, user_id: owner, day_key, amount_ml });
const summary = (dates = interval) => nutritionDoctorSummary(owner, profile, dates);

beforeEach(() => {
  vi.resetAllMocks();
  api.me.mockResolvedValue({ id: owner });
  api.meals.mockResolvedValue([]);
  api.water.mockResolvedValue([]);
});

afterEach(() => vi.useRealTimers());

describe("Doctor nutrition summary", () => {
  it("counts both historical bounds once per logged day and never includes adjacent records", async () => {
    api.meals.mockResolvedValue([
      meal("before", "2025-03-28", 5000),
      meal("first", interval.from, 400, 8),
      meal("second", interval.from, 500, 4),
      meal("last", interval.to, 700),
      meal("after", "2025-04-01", 6000),
    ]);
    api.water.mockResolvedValue([
      drink("outside", "2025-04-01", 10000),
      drink("first", interval.from, 300),
      drink("second", interval.from, 500),
      drink("third", interval.to, 1000),
    ]);
    const result = await summary();
    expect(result).toMatchObject({
      hasData: true, days: 3, loggedDays: 2, avgEnergy: 800,
      macroBalance: { protein_g: 15 },
      hydration: { avgMl: 900, targetMl: 1800, loggedDays: 2 },
      micros: [{ key: "iron_mg", loggedOn: 1, perDay: 6 }],
    });
    expect(result.gaps).toContain("Calcium was not logged in this period");
    for (const read of [api.meals, api.water]) {
      expect(read).toHaveBeenCalledWith({
        user_id: owner, day_key: { $gte: interval.from, $lte: interval.to },
      }, "-day_key", 100, 0);
    }
    expect(api.me).toHaveBeenLastCalledWith({ fresh: true });
  });

  it("allows a single selected day and distinguishes hydration-only from no records", async () => {
    const day = { from: interval.to, to: interval.to };
    expect(await summary(day)).toEqual({
      hasData: false, days: 1, loggedDays: 0, hydration: { avgMl: 0, targetMl: 1800, loggedDays: 0 },
    });
    api.water.mockResolvedValue([drink("first", interval.to, 900)]);
    expect(await summary(day)).toMatchObject({
      hasData: false, days: 1, loggedDays: 0, hydration: { avgMl: 900, loggedDays: 1 },
    });
  });

  it("keeps the numeric window ending today for legacy callers", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2025, 2, 31, 22));
    api.meals.mockResolvedValue([meal("first", interval.from, 500)]);
    expect(await summary(3)).toMatchObject({ days: 3, avgEnergy: 500, loggedDays: 1, micros: [] });
    expect(api.meals.mock.calls[0][0].day_key).toEqual({ $gte: interval.from, $lte: interval.to });
  });

  it.each([{ ...interval, to: "2025-02-30" }, { from: interval.to, to: interval.from }, 0])(
    "rejects invalid dates %j before any reads", async dates => {
      await expect(summary(dates)).rejects.toThrow("Invalid nutrition interval");
      expect(api.meals).not.toHaveBeenCalled();
      expect(api.water).not.toHaveBeenCalled();
    },
  );

  it("does not combine an unrelated profile or a changed account with the selected rows", async () => {
    await expect(nutritionDoctorSummary(owner, { user_id: "other" }, interval)).rejects.toThrow();
    expect(api.meals).not.toHaveBeenCalled();
    api.me.mockResolvedValueOnce({ id: owner }).mockResolvedValueOnce({ id: "other" });
    api.meals.mockResolvedValue([meal("first", interval.from, 500)]);
    await expect(summary()).rejects.toThrow("Account changed");
  });

  it.each(["meals", "water"])("rejects incomplete %s reads instead of showing a partial report", async source => {
    api[source].mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce(null);
    await expect(summary()).rejects.toThrow("Offline");
    await expect(summary()).rejects.toThrow("Incomplete nutrition data");
  });

  it("rejects a mixed-owner result, malformed dates and invalid hydration amounts", async () => {
    api.meals.mockResolvedValueOnce([{ ...meal("first", interval.from, 500), user_id: "other" }]);
    await expect(summary()).rejects.toThrow("Unverified nutrition data");
    api.water.mockResolvedValueOnce([drink("bad", "2025-02-30", 300)]);
    await expect(summary()).rejects.toThrow("Unverified nutrition data");
    api.water.mockResolvedValueOnce([drink("bad", interval.from, "300")]);
    await expect(summary()).rejects.toThrow("Invalid hydration record");
  });

  it("reads past the first page and rejects a repeated page or a failed later read", async () => {
    const page = Array.from({ length: 100 }, (_, i) => meal(String(i), interval.from, 10));
    api.meals.mockResolvedValueOnce(page).mockResolvedValueOnce([meal("last", interval.to, 400)]);
    expect(await summary()).toMatchObject({ loggedDays: 2, avgEnergy: 700 });
    expect(api.meals.mock.calls[1][3]).toBe(100);
    api.meals.mockResolvedValueOnce(page).mockResolvedValueOnce(page);
    await expect(summary()).rejects.toThrow("Unverified nutrition data");
    api.meals.mockResolvedValueOnce(page).mockRejectedValueOnce(new Error("Next page failed"));
    await expect(summary()).rejects.toThrow("Next page failed");
  });

  it("preserves quiet fallback behaviour for Today and cycle memory", async () => {
    api.meals.mockRejectedValue(new Error("Offline"));
    api.water.mockRejectedValue(new Error("Offline"));
    expect(await nutritionToday(owner, profile, interval.to)).toMatchObject({ hasData: false, mealCount: 0 });
    expect(await nutritionCycleMemory(owner, { ...profile, last_period_start_date: interval.from })).toMatchObject({ hasData: false });
    expect(api.me).not.toHaveBeenCalled();
  });
});
