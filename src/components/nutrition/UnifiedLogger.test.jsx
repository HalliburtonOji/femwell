import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import UnifiedLogger from "./UnifiedLogger";
import QuickMealLog from "../today/QuickMealLog";
import CheckinModal from "../today/CheckinModal";
import NutritionTodayTab from "./NutritionTodayTab";

const api = vi.hoisted(() => ({ me: vi.fn(), profiles: vi.fn(), invoke: vi.fn(), meal: vi.fn(), update: vi.fn(), read: vi.fn(),
  water: vi.fn(), waterRead: vi.fn(), drink: vi.fn(), checkin: vi.fn() }));
vi.mock("@/api/base44Client", () => ({ base44: {
  auth: { me: api.me },
  entities: new Proxy({
    UserProfile: { filter: api.profiles },
    MealLog: { create: api.meal, update: api.update, filter: api.read },
    HydrationLog: { create: api.water, filter: api.waterRead },
    DrinkLog: { create: api.drink, filter: async () => [] },
    DailyCheckins: { update: api.checkin, filter: async () => [] },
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
  api.read.mockImplementation(async ({ id }) => id ? [await api.meal.mock.results[0].value] : []);
  api.waterRead.mockResolvedValue([]);
});

it("reconciles a meal with a lost readback without creating it twice", async () => {
  const dayKey = "2026-01-21";
  let rejected = false;
  api.read.mockImplementation(async ({ id }) => {
    if (!id) return [];
    if (!rejected) { rejected = true; throw new Error("Offline"); }
    return [await api.meal.mock.results[0].value];
  });
  render(<NutritionTodayTab user={user} dayKey={dayKey} />);
  const draft = await screen.findByPlaceholderText(/What did you eat/);
  await waitFor(() => expect(screen.getByRole("button", { name: "Water" })).toBeEnabled());
  text(draft, "Toast");
  click("Log Meal");
  await screen.findByText(/couldn’t confirm this meal/);
  expect(draft).toHaveValue("Toast");
  click("Log Meal");
  await waitFor(() => expect(draft).toHaveValue(""));
  expect(api.meal).toHaveBeenCalledTimes(1);
});

it("writes a historical water entry only to hydration and never updates another day’s check-in", async () => {
  const dayKey = "2026-01-22";
  api.water.mockImplementation(async payload => ({ ...payload, id: "water" }));
  api.waterRead.mockImplementation(async ({ id }) => id ? [await api.water.mock.results[0].value] : []);
  render(<NutritionTodayTab user={user} dayKey={dayKey} checkin={{ id: "current", user_id: user.id, date: "2026-01-23" }} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Water" })).toBeEnabled());
  click("Water");
  click(/Large 400ml/);
  click("Log drink");
  await screen.findByText(/Water · 400 ml/);
  expect(api.water).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ user_id: user.id, day_key: dayKey, source: "manual", amount_ml: 400 }));
  expect(api.drink).not.toHaveBeenCalled();
  expect(api.checkin).not.toHaveBeenCalled();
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
  expect(api.invoke).not.toHaveBeenCalled();
  click("Analyse photo with AI");
  fireEvent.click(await screen.findByRole("button", { name: "Type it instead" }));
  expect(screen.getByRole("textbox")).toBeVisible();
  expect(api.invoke).not.toHaveBeenCalled();
});

it("retries an unavailable estimate without logging the meal again", async () => {
  api.profiles.mockResolvedValue([permitted]);
  const data = { summary: { calories: 110 }, items: [{ name: "Oats", calories: 110 }] };
  api.invoke.mockResolvedValueOnce({ data: { ...data, analysis_unavailable: true } }).mockResolvedValue({ data });
  api.update.mockImplementation(async (id, payload) => ({ ...await api.meal.mock.results[0].value, ...payload, id }));
  render(<NutritionTodayTab user={user} dayKey="2026-01-20" />);
  text(await screen.findByPlaceholderText(/What did you eat/), "Oats");
  click("Log Meal");
  const estimate = await screen.findByRole("button", { name: "Estimate this meal with AI" });
  expect(api.invoke).not.toHaveBeenCalled();
  fireEvent.click(estimate);
  fireEvent.click(estimate);
  const retry = await screen.findByRole("button", { name: "Retry AI estimate" });
  expect(api.invoke).toHaveBeenCalledOnce();
  expect(api.update).not.toHaveBeenCalled();
  fireEvent.click(retry);
  await waitFor(() => expect(retry).not.toBeInTheDocument());
  expect(api.meal).toHaveBeenCalledOnce();
  expect(api.update).toHaveBeenCalledExactlyOnceWith("meal", { ai_analysis: data });
});

it("keeps a changed meal untouched and recovers a lost receipt without a second AI request", async () => {
  api.profiles.mockResolvedValue([permitted]);
  const data = { summary: { calories: 110 }, items: [{ name: "Oats", calories: 110 }] };
  api.invoke.mockImplementationOnce(async () => {
    api.read.mockResolvedValueOnce([{ ...await api.meal.mock.results[0].value, raw_text: "Oats and fruit" }]);
    return { data };
  });
  render(<NutritionTodayTab user={user} dayKey="2026-01-20" />);
  text(await screen.findByPlaceholderText(/What did you eat/), "Oats");
  click("Log Meal");
  fireEvent.click(await screen.findByRole("button", { name: "Estimate this meal with AI" }));
  const retry = await screen.findByRole("button", { name: "Retry AI estimate" });
  expect(api.update).not.toHaveBeenCalled();
  expect(api.invoke).toHaveBeenCalledOnce();
  api.read.mockResolvedValueOnce([{ ...await api.meal.mock.results[0].value, ai_analysis: data }]);
  fireEvent.click(retry);
  await waitFor(() => expect(retry).not.toBeInTheDocument());
  expect(api.meal).toHaveBeenCalledOnce();
  expect(api.invoke).toHaveBeenCalledOnce();
  expect(api.update).not.toHaveBeenCalled();
});

it("does not confirm a mismatched write receipt and recovers the saved estimate on retry", async () => {
  api.profiles.mockResolvedValue([permitted]);
  const data = { summary: { calories: 110 }, items: [{ name: "Oats", calories: 110 }] };
  api.invoke.mockResolvedValue({ data });
  api.update.mockImplementationOnce(async (_, payload) => {
    const written = { ...await api.meal.mock.results[0].value, ...payload };
    api.read.mockResolvedValueOnce([written]);
    return { ...written, user_id: "other" };
  });
  render(<NutritionTodayTab user={user} dayKey="2026-01-20" />);
  text(await screen.findByPlaceholderText(/What did you eat/), "Oats");
  click("Log Meal");
  fireEvent.click(await screen.findByRole("button", { name: "Estimate this meal with AI" }));
  const retry = await screen.findByRole("button", { name: "Retry AI estimate" });
  expect(api.update).toHaveBeenCalledOnce();
  fireEvent.click(retry);
  await waitFor(() => expect(retry).not.toBeInTheDocument());
  expect(api.meal).toHaveBeenCalledOnce();
  expect(api.invoke).toHaveBeenCalledOnce();
  expect(api.update).toHaveBeenCalledOnce();
});

it("keeps typed edits available when the estimate is malformed", async () => {
  api.profiles.mockResolvedValue([permitted]);
  api.invoke.mockResolvedValue({ data: { summary: { calories: "100" }, items: [{ name: "Soup" }] } });
  render(<UnifiedLogger initialView="type" user={user} />);
  text(screen.getByRole("textbox"), "Warm soup");
  click("Estimate with AI");
  await screen.findByRole("alert");
  expect(screen.getByRole("textbox")).toHaveValue("Warm soup");
  expect(api.meal).not.toHaveBeenCalled();
});

it("discards returned estimates if the account loses permission before they arrive", async () => {
  api.profiles.mockResolvedValue([permitted]);
  api.invoke.mockImplementationOnce(async () => {
    api.profiles.mockResolvedValue([{ ...permitted, consent_ai_processing: false }]);
    return { data: { summary: { calories: 333 } } };
  });
  render(<UnifiedLogger initialView="type" user={user} />);
  text(screen.getByRole("textbox"), "A warm soup");
  click("Estimate with AI");
  await screen.findByRole("alert");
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
  api.profiles.mockResolvedValue([permitted]);
  render(component);
  const input = await screen.findByPlaceholderText(field);
  text(input, "Bread and cheese");
  click(action);
  await waitFor(() => expect(input).toHaveValue(""));
  expect(api.meal).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ raw_text: "Bread and cheese", user_id: "owner" }));
  expect(api.invoke).not.toHaveBeenCalled();
});
