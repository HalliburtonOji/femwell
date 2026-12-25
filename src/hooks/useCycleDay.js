// useCycleDay — shared cycle-day + phase derivation.
//
// Same algorithm previously inlined as `derivePlannerPhase` in
// `PlannerV2Shell.jsx`. Lifted to a hook so the Hero, AstraCard,
// TomorrowPreviewCard, and any future surface can share one source
// of truth.
//
// Public API:
//   computeCycleDay(profile)  → pure helper. Returns
//     { phase, cycleDay, dayInCycle, daysUntilPeriod, periodLen,
//       cycleLen, cycleLength }
//     (dayInCycle and cycleLength are aliases kept for callers that
//      use either name).
//   useCycleDay(profile)      → memoised React hook, same return shape.
//
// Optional second arg `dailyCheckins`: when an array of recent
// DailyCheckin rows is passed, the hook still uses the profile's
// last_period_start_date as the source of truth (cycle math doesn't
// move with check-ins), but consumers can pass it for future
// extensions (e.g. predicted-vs-confirmed period day flags) without
// changing the call signature.

import { useMemo } from "react";
import { differenceInCalendarDays, format, isValid, parseISO } from "date-fns";

// Single source of truth for "given a cycle day, what phase is it?".
// Matches the thresholds used inside computeCycleDay so every surface
// (Planner mini-calendar, TomorrowPreviewCard, Hero, Pulse) agrees.
export function phaseForDay(cycleDay, periodLen = 5, cycleLen = 28) {
  const d = Math.max(1, Math.min(cycleLen, Number(cycleDay) || 1));
  if (d <= periodLen) return "menstrual";
  if (d <= Math.floor(cycleLen * 0.43)) return "follicular";
  if (d <= Math.floor(cycleLen * 0.5))  return "ovulatory";
  return "luteal";
}

export function daysSincePeriodStart(anchor) {
  if (typeof anchor !== "string" || !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(anchor) || !isValid(parseISO(anchor))) return null;
  const elapsed = differenceInCalendarDays(new Date(), parseISO(anchor.slice(0, 10)));
  return elapsed >= 0 ? elapsed : null;
}

export function computeCycleDay(profile /*, dailyCheckins */) {
  const elapsed = daysSincePeriodStart(profile?.last_period_start_date);
  const cycleLen = Number(profile?.cycle_avg_length || 28);
  const periodLen = Number(profile?.period_length || 5);
  if (elapsed === null || !Number.isInteger(cycleLen) || cycleLen < 1 || !Number.isInteger(periodLen) || periodLen < 1) {
    // NO FAKE CYCLE. This used to return {phase:"follicular", cycleDay:1} — which is where
    // the "FOLLICULAR · DAY 1" on the morning brief came from. It is not a harmless default:
    // it tells a woman where she is in her cycle when we have no idea, and several callers
    // had already grown defensive `profile?.last_period_start_date ? ... : null` guards
    // around this hook rather than trust it.
    //
    // `hasCycle` is the flag consumers should branch on. `phase`/`cycleDay` are null so any
    // caller that forgets renders nothing rather than something invented — the existing
    // callers already guard with `cycleDay ? ... : ""` and `PHASE_LABEL[phase] || unknown`.
    return {
      hasCycle: false,
      phase: null,
      cycleDay: null,
      dayInCycle: null,
      daysUntilPeriod: null,
      periodLen: 5,
      cycleLen: 28,
      cycleLength: 28,
    };
  }
  const normDay = (elapsed % cycleLen) + 1;
  const daysUntilPeriod = cycleLen - normDay + 1;
  let phase;
  if (normDay <= periodLen) phase = "menstrual";
  else if (normDay <= Math.floor(cycleLen * 0.43)) phase = "follicular";
  else if (normDay <= Math.floor(cycleLen * 0.5))  phase = "ovulatory";
  else phase = "luteal";
  return {
    hasCycle: true,
    phase,
    cycleDay: normDay,
    dayInCycle: normDay,
    daysUntilPeriod,
    periodLen,
    cycleLen,
    cycleLength: cycleLen,
  };
}

export function useCycleDay(profile, dailyCheckins) {
  // Re-derive only on the profile fields that actually affect the math.
  // dailyCheckins is passed through for future use (period-day confirmation
  // signals) but isn't part of the dep array yet.
  const day = format(new Date(), "yyyy-MM-dd");
  return useMemo(
    () => computeCycleDay(profile, dailyCheckins),
    [profile?.last_period_start_date, profile?.cycle_avg_length, profile?.period_length, dailyCheckins, day],
  );
}
