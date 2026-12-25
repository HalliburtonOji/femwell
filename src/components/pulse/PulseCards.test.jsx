import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { format, subDays } from "date-fns";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import PatternInsightCards from "./PatternInsightCards";
import WearableWeekCard from "./WearableWeekCard";

vi.mock("@/lib/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn() },
    entities: { WearableSync: { filter: vi.fn() }, InsightCards: { filter: vi.fn() } },
  },
}));

const owner = { id: "owner" };
const other = { id: "other" };
const day = n => format(subDays(new Date(), n), "yyyy-MM-dd");
const wearable = { id: "watch", user_id: owner.id, date: day(0), resting_heart_rate: 60 };
const insight = {
  id: "pattern", user_id: owner.id, title: "A pattern", insight_text: "A saved reading",
  source: "skin_cycle_engine", insight_date: day(1), recommended_action_route: "/SkinHair",
};
const watches = base44.entities.WearableSync.filter;
const patterns = base44.entities.InsightCards.filter;
const page = (Card, userId = owner.id) => <MemoryRouter><Card userId={userId} /></MemoryRouter>;
afterEach(() => vi.useRealTimers());

beforeEach(() => {
  vi.resetAllMocks();
  useAuth.mockReturnValue({ user: owner, isAuthenticated: true });
  base44.auth.me.mockResolvedValue(owner);
  watches.mockResolvedValue([wearable]);
  patterns.mockResolvedValue([insight]);
});

describe.each([
  { Card: WearableWeekCard, read: watches, row: wearable, text: "60.0" },
  { Card: PatternInsightCards, read: patterns, row: insight, text: "A pattern" },
])("Pulse card access", ({ Card, read, row, text }) => {
  it("refreshes its local day on return and hides expired observations", async () => {
    render(page(Card));
    await screen.findByText(text);
    vi.setSystemTime(subDays(new Date(), -8));
    read.mockResolvedValueOnce([]);
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(text)).toBeNull();
  });

  it("holds private results if the owner changes during a read", async () => {
    base44.auth.me.mockResolvedValueOnce(owner).mockResolvedValueOnce(other);
    render(page(Card));
    await screen.findByRole("alert");
    expect(screen.queryByText(text)).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("clears the previous account’s card immediately and never requests a foreign owner", async () => {
    const { rerender } = render(page(Card));
    await screen.findByText(text);
    useAuth.mockReturnValue({ user: other, isAuthenticated: true });
    rerender(page(Card));
    expect(screen.queryByText(text)).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
    useAuth.mockReturnValue({ user: owner, isAuthenticated: false });
    rerender(page(Card));
    expect(screen.queryByText(text)).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("rejects mixed rows and retries without treating a failed read as empty", async () => {
    read.mockResolvedValueOnce([row, { ...row, id: "foreign", user_id: other.id }]);
    render(page(Card));
    await screen.findByRole("alert");
    expect(screen.queryByText(text)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText(text);
    expect(read).toHaveBeenCalledTimes(2);
  });
});

it("uses all current wearable readings and weights dates equally", async () => {
  const values = Array.from({ length: 100 }, (_, index) => ({ ...wearable, id: "watch" + index }));
  watches.mockResolvedValueOnce(values).mockResolvedValueOnce([
    { ...wearable, id: "previous", date: day(6), resting_heart_rate: 70 },
    { ...wearable, id: "future", date: day(-1), resting_heart_rate: 120 },
    { ...wearable, id: "old", date: day(7), resting_heart_rate: 120 },
  ]);
  render(page(WearableWeekCard));
  expect(await screen.findByText("65.0")).toBeVisible();
  expect(screen.getByText(/Based on 2 days/)).toBeVisible();
  expect(watches).toHaveBeenLastCalledWith({
    user_id: owner.id, date: { $gte: day(6), $lte: day(0) },
  }, "date", 100, 100);
});

it("does not present partial sleep stages as a full night or use unreliable readings", async () => {
  watches.mockResolvedValue([
    { ...wearable, sleep_rem_hours: 2, sleep_deep_hours: 1, readiness_score: 105 },
    { ...wearable, id: "full", date: day(1), sleep_rem_hours: 2, sleep_deep_hours: 1, sleep_light_hours: 4 },
  ]);
  render(page(WearableWeekCard));
  const sleep = (await screen.findByText("Avg sleep")).parentElement;
  expect(within(sleep).getByText("7.0")).toBeVisible();
  expect(within(sleep).getByText("1 day")).toBeVisible();
  expect(screen.queryByText("Avg readiness")).toBeNull();
});

it("reports empty and retryable wearable states separately", async () => {
  watches.mockRejectedValueOnce(new Error("Offline")).mockResolvedValue([]);
  render(page(WearableWeekCard));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText(/No usable wearable readings/);
});

it("keeps current patterns and valid destinations while excluding expired, future and unsupported rows", async () => {
  patterns.mockResolvedValue([
    insight,
    { ...insight, id: "expired", title: "Expired", expires_at: day(1) },
    { ...insight, id: "future", title: "Tomorrow", insight_date: day(-1) },
    { ...insight, id: "foreign-route", title: "Unsafe link", recommended_action_route: "//example.invalid" },
    { ...insight, id: "other", title: "Other", source: "other" },
  ]);
  render(page(PatternInsightCards));
  await screen.findByText("A pattern");
  expect(screen.queryByText(/Expired|Tomorrow|Other/)).toBeNull();
  expect(screen.getByText("Unsafe link")).toBeVisible();
  expect(screen.getByRole("link", { name: "Learn more →" })).toHaveAttribute("href", "/SkinHair");
});

it("continues past an expired page and distinguishes a failed request from no current cards", async () => {
  const expired = Array.from({ length: 100 }, (_, i) => ({ ...insight, id: "expired" + i, expires_at: day(1) }));
  patterns.mockResolvedValueOnce(expired).mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce(expired).mockResolvedValue([insight]);
  render(page(PatternInsightCards));
  await screen.findByRole("alert");
  expect(screen.queryByText(/No current pattern insights/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("A pattern");
  await waitFor(() => expect(patterns).toHaveBeenCalledTimes(4));
});
