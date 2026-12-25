import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, it, expect, vi } from "vitest";
import { format, subDays } from "date-fns";
import ConditionPulseCards, { periodStartDates } from "./ConditionPulseCards";

const filter = vi.hoisted(() => vi.fn().mockResolvedValue([]));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ isAuthenticated: true, user: { id: "owner" } }) }));
vi.mock("@/api/base44Client", () => ({ base44: { auth: { me: async () => ({ id: "owner" }) }, entities: {
  CyclePredictions: { filter }, SymptomLogs: { filter }, PainMap: { filter }, FertileWindowLog: { filter },
} } }));

beforeEach(() => filter.mockReset().mockResolvedValue([]));

it("counts both recorded start formats once and omits malformed dates", () => {
  expect(periodStartDates([
    { date: "2026-01-03", type: "PeriodStart" },
    { date: "2026-01-03", event_type: "period_start" },
    { date: "2025-12-01", event_type: "period_start" },
    { date: "2025-12-02", type: "Spotting" },
    { date: "2025-02-29", type: "PeriodStart" },
  ])).toEqual(["2025-12-01", "2026-01-03"]);
});

it("uses the supplied symptoms and loads one existing prediction without writing", async () => {
  const symptomLogs = [1, 2, 3].map(n => ({
    symptom_type: "Hot Flash", date: format(subDays(new Date(), n), "yyyy-MM-dd"), severity: n,
  }));
  render(<ConditionPulseCards userId="owner" profile={{ condition_flags: ["pmdd", "perimenopause"] }}
    cycleEvents={[]} symptomLogs={symptomLogs} />);
  expect(await screen.findByText("Perimenopause index")).toBeVisible();
  await waitFor(() => expect(filter).toHaveBeenCalledOnce());
  expect(filter).toHaveBeenCalledWith({ user_id: "owner" }, "-created_at", 1);
});

it.each(["endometriosis", "ttc"])("blocks a foreign %s reading even when the query matches", async condition => {
  const date = format(subDays(new Date(), 1), "yyyy-MM-dd");
  filter.mockImplementation(async (query, sort) => sort === "date"
    ? Array.from({ length: 5 }, (_, i) => ({ id: String(i), user_id: "other", date, severity: 5, bbt_celsius: 36 }))
    : []);
  render(<ConditionPulseCards userId="owner" profile={{ condition_flags: [condition], life_stage: condition }}
    cycleEvents={[{ user_id: "owner", type: "PeriodStart", date }]} />);
  expect(await screen.findByText(/These readings are unavailable/)).toBeVisible();
  expect(screen.queryByText(/Endometriosis pain patterns|Basal body temperature/)).toBeNull();
});

it("does not read for another account", () => {
  render(<ConditionPulseCards userId="other" profile={{ condition_flags: ["pmdd"] }} />);
  expect(filter).not.toHaveBeenCalled();
});
