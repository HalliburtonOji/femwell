// V3 sprint Tasks 1b + 3 — compute consecutive-day streaks ending today,
// grouped by habit_name, from a list of HabitLogs rows.
//
//   const rows = await base44.entities.HabitLogs.filter({ user_id }, "-date", 60);
//   const streaks = computeStreaks(rows);
//   streaks["Sunlight + walk"] // → 5
//
// A streak counts back from today: today must be present (any habit row
// for that habit_name with completed=true OR is_completed=true), then
// each previous day continues the streak until the chain breaks.

import { format, isValid, parseISO, subDays } from "date-fns";
import { habitCompletedOf, habitNameOf } from "@/components/planner/cycle/habitLogNormalise";

export function habitDate(row) {
  const value = row?.date || row?.logged_at || row?.created_at;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value)) return null;
  const date = parseISO(value);
  if (!isValid(date)) return null;
  return row.date ? value.slice(0, 10) : format(date, "yyyy-MM-dd");
}

export function computeStreaks(rows, todayKey = format(new Date(), "yyyy-MM-dd")) {
  const byHabitDates = new Map(); // habit_name → Set<dateKey>
  for (const r of rows || []) {
    if (!habitCompletedOf(r)) continue;
    const name = habitNameOf(r);
    if (!name) continue;
    const day = habitDate(r);
    if (!day) continue;
    if (!byHabitDates.has(name)) byHabitDates.set(name, new Set());
    byHabitDates.get(name).add(day);
  }
  const out = Object.create(null);
  const today = parseISO(todayKey);
  if (!isValid(today)) return out;
  for (const [name, set] of byHabitDates.entries()) {
    let streak = 0;
    while (set.has(format(subDays(today, streak), "yyyy-MM-dd"))) streak++;
    if (streak > 0) out[name] = streak;
  }
  return out;
}

// Convenience: returns true if `name` has a completed row today.
export function isCompletedToday(rows, name) {
  const today = format(new Date(), "yyyy-MM-dd");
  return (rows || []).some(
    (r) => habitCompletedOf(r) && habitNameOf(r) === name && habitDate(r) === today,
  );
}
