// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { expect, it, vi } from "vitest";

const source = transformSync(readFileSync("base44/functions/generateMealPlan/entry.ts", "utf8")
  .replace(/^import .*;$/gm, ""), { loader: "ts", format: "cjs" }).code;
const owner = { id: "owner" };
const profile = { id: "row", user_id: owner.id, consent_ai_processing: true };
const recipe = { recipe_name: "Bean soup", ingredients: [{ name: "Beans" }], instructions: ["Cook gently."] };
const request = { user_id: owner.id, mode: "recipe", ingredients: ["Beans"] };

function fixture(data = recipe) {
  const me = vi.fn().mockResolvedValue(owner);
  const profiles = vi.fn().mockResolvedValue([profile]);
  const create = vi.fn().mockResolvedValue({
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify(data) } }],
  });
  let handler;
  runInNewContext(source, {
    createClientFromRequest: () => ({ auth: { me }, entities: { UserProfile: { filter: profiles } } }),
    OpenAI: class { chat = { completions: { create } }; },
    Deno: { serve: callback => { handler = callback; }, env: { get: () => "fixture" } },
    Response, setTimeout, clearTimeout,
  });
  const call = async (body = request) => {
    const response = await handler({ json: async () => body });
    return { status: response.status, data: await response.json() };
  };
  return { call, create, me, profiles };
}

it("rejects missing and different identities before profile reads or generation", async () => {
  const f = fixture();
  for (const user_id of [undefined, "another"]) {
    expect((await f.call({ ...request, user_id })).status).toBe(403);
  }
  expect(f.profiles).not.toHaveBeenCalled();
  expect(f.create).not.toHaveBeenCalled();
});

it("denies ambiguous, incomplete and conflicting consent before sending data", async () => {
  const f = fixture();
  for (const rows of [
    [], [profile, profile], [{ ...profile, user_id: "another" }],
    [{ ...profile, consent_ai_processing: "true" }],
    [profile, { ...profile, id: "second", consent_ai_processing: false }],
    Object.assign([profile], { partial: true }),
    Array.from({ length: 100 }, (_, index) => ({ ...profile, id: String(index) })),
  ]) {
    f.profiles.mockResolvedValueOnce(rows);
    expect((await f.call()).status).toBe(403);
  }
  expect(f.create).not.toHaveBeenCalled();
});

it("discards generated content after revocation or an account change", async () => {
  const f = fixture();
  f.profiles.mockResolvedValueOnce([profile]).mockResolvedValueOnce([{ ...profile, consent_ai_processing: false }]);
  expect((await f.call()).status).toBe(403);
  f.create.mockImplementationOnce(async () => {
    f.me.mockResolvedValue({ id: "other" });
    return { choices: [{ finish_reason: "stop", message: { content: JSON.stringify(recipe) } }] };
  });
  expect((await f.call()).status).toBe(403);
});

it("returns the recipe contract without sending account or profile data", async () => {
  const f = fixture();
  f.profiles.mockResolvedValue([{ ...profile, display_name: "Private name" }]);
  expect(await f.call()).toEqual({
    status: 200, data: { ok: true, user_id: owner.id, mode: "recipe", data: recipe },
  });
  const prompt = f.create.mock.calls[0][0].messages[1].content;
  expect(prompt).toContain("Beans");
  expect(prompt).not.toContain("Private name");
  expect(prompt).not.toContain(owner.id);
});

it.each([3, 5, 7])("supports a %i-day plan with chosen slots, pantry and saved meals", async days => {
  const plan = { days: Array.from({ length: days }, (_, index) => ({
    day_number: index + 1, meals: { lunch: { name: "Soup" } },
  })) };
  const f = fixture(plan);
  const result = await f.call({
    ...request, mode: "meal_plan", duration_days: days, included_meal_types: ["lunch"],
    usual_meals: { lunch: ["Beans"] }, loved_meals: ["Pasties"], weekly_budget: 25,
  });
  expect(result.data).toEqual({ ok: true, user_id: owner.id, mode: "meal_plan", data: plan });
  expect(f.create.mock.calls[0][0].messages[1].content).toContain("£25");
});

it("rejects malformed input and incomplete results and redacts provider exceptions", async () => {
  const f = fixture();
  expect((await f.call({ ...request, ingredients: [{ user_id: "other" }] })).status).toBe(400);
  expect(f.create).not.toHaveBeenCalled();
  f.create.mockRejectedValueOnce(new Error("private provider text"));
  const failed = await f.call();
  expect(failed.status).toBe(502);
  expect(JSON.stringify(failed.data)).not.toContain("private provider text");
  expect((await f.call({ ...request, mode: "meal_plan" })).status).toBe(502);
  f.profiles.mockRejectedValueOnce(new Error("private profile data"));
  expect((await f.call()).status).toBe(503);
});
