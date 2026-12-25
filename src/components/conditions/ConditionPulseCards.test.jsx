import React from "react";
import { render, screen } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { format, subDays } from "date-fns";
import ConditionPulseCards, { periodStartDates } from "./ConditionPulseCards";

const filter = vi.hoisted(() => vi.fn().mockResolvedValue([]));
vi.mock("@/api/base44Client", () => ({ base44: { entities: {
  CyclePredictions: { filter }, SymptomLogs: { filter },
} } }));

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
  expect(filter).toHaveBeenCalledOnce();
  expect(filter).toHaveBeenCalledWith({ user_id: "owner" }, "-created_at", 1);
});
