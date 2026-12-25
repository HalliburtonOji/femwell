import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import UnifiedLogger from "./UnifiedLogger";
import QuickMealLog from "../today/QuickMealLog";
import CheckinModal from "../today/CheckinModal";
import NutritionTodayTab from "./NutritionTodayTab";

const api = vi.hoisted(() => ({ me: vi.fn(), profiles: vi.fn(), invoke: vi.fn(), meal: vi.fn(), update: vi.fn() }));
vi.mock("@/api/base44Client", () => ({ base44: {
  auth: { me: api.me },
  entities: new Proxy({
    UserProfile: { filter: api.profiles },
    MealLog: { create: api.meal, update: api.update, filter: async () => [] },
  }, { get: (target, key) => target[key] || { filter: async () => [] } }),
  functions: { invoke: api.invoke },
} }));
vi.mock("@/utils/nutritionMigrations", () => ({ runNutritionMigrationsIfNeeded: async () => {} }));
vi.mock("@/utils/appEvents", () => ({ logAppEvent: vi.fn() }));
vi.mock("./WeeklyCaloriesChart", () => ({ default: () => null }));
vi.mock("./MacroDashboard", () => ({ default: () => null }));

const user = { id: "owner" };
const permitted = { id: "profile", user_id: user.id, consent_ai_processing: true };
const click = name => fireEvent.click(screen.getByRole("button", { name }));
const text = (field, value) => fireEvent.change(field, { target: { value } });

beforeEach(() => {
  vi.resetAllMocks();
  api.me.mockResolvedValue(user);
  api.profiles.mockResolvedValue([{ ...permitted, consent_ai_processing: false }]);
  api.meal.mockImplementation(async payload => ({ ...payload, id: "meal" }));
});

it("keeps a blank editable draft and saves the manual meal when consent is off", async () => {
  const onLogged = vi.fn();
  render(<UnifiedLogger initialView="type" user={user} onLogged={onLogged} />);
  text(screen.getByRole("textbox"), "Spiced lentils");
  click("Continue to draft");
  await screen.findByRole("button", { name: "Add to today" });
  expect(screen.getByDisplayValue("Spiced lentils")).toBeVisible();
  expect(api.invoke).not.toHaveBeenCalled();
  click("Add to today");
  await waitFor(() => expect(onLogged).toHaveBeenCalledOnce());
  expect(api.meal).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ raw_text: "Spiced lentils", method: "text" }));
  expect(api.meal.mock.calls[0][0]).not.toHaveProperty("ai_analysis");
});

it("does not send photo data without consent and keeps a typing fallback", async () => {
  const { container } = render(<UnifiedLogger initialView="photo" user={user} />);
  fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [
    new File(["plate"], "photo.png", { type: "image/png" }),
  ] } });
  fireEvent.click(await screen.findByRole("button", { name: "Type it instead" }));
  expect(screen.getByRole("textbox")).toBeVisible();
  expect(api.invoke).not.toHaveBeenCalled();
});

it("discards returned estimates if the account loses permission before they arrive", async () => {
  api.profiles.mockResolvedValue([permitted]);
  api.invoke.mockImplementationOnce(async () => {
    api.profiles.mockResolvedValue([{ ...permitted, consent_ai_processing: false }]);
    return { data: { summary: { calories: 333 } } };
  });
  render(<UnifiedLogger initialView="type" user={user} />);
  text(screen.getByRole("textbox"), "A warm soup");
  click("Continue to draft");
  await screen.findByRole("button", { name: "Add to today" });
  expect(screen.getByDisplayValue("A warm soup")).toBeVisible();
  expect(api.invoke).toHaveBeenCalledExactlyOnceWith("analyzeMeal", { user_id: "owner", raw_text: "A warm soup" });
  expect(screen.queryByDisplayValue("333")).toBeNull();
});

it.each([
  ["quick meal", <QuickMealLog user={user} />, /oats with banana/, "Log meal"],
  ["check-in", <CheckinModal userId="owner" initialTab="nutrition" onClose={vi.fn()} />,
    /oats with banana/, "Log meal"],
  ["nutrition tab", <NutritionTodayTab user={user} dayKey="2026-01-20" />, /What did you eat/, "Log Meal"],
])("keeps %s manual writes without an analysis request", async (_, component, field, action) => {
  render(component);
  const input = await screen.findByPlaceholderText(field);
  text(input, "Bread and cheese");
  click(action);
  await waitFor(() => expect(input).toHaveValue(""));
  await waitFor(() => expect(api.profiles).toHaveBeenCalled());
  expect(api.meal).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ raw_text: "Bread and cheese", user_id: "owner" }));
  expect(api.invoke).not.toHaveBeenCalled();
});
