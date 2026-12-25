import { addDays, format, parseISO, subDays, subMonths } from "date-fns";
import { base44 } from "@/api/base44Client";
import { readTrendRows, validDate, verifyOwner, verifyTrendPage } from "@/components/trends/trendData";
import { withTimeout } from "@/utils/safeEntity";

// For weekly counts, the oldest entries may have only a creation date.
// Query both the recorded date and the timestamp, then count each row once.
async function readPulseRows(owner, name, sort, query = {}) {
  const records = new Map();
  const pageSize = 100;
  for (;;) {
    const page = await withTimeout(base44.entities[name].filter(
      { user_id: owner, ...query }, sort, pageSize, records.size,
    ), 7000, name);
    verifyTrendPage(page, owner, pageSize, records.size);
    for (const row of page) {
      if (records.has(row.id)) throw new Error("Invalid Pulse record");
      records.set(row.id, row);
    }
    if (page.length < pageSize) return [...records.values()];
    await verifyOwner(owner);
  }
}

async function countWeek(owner, name, from, to, tomorrow) {
  const journal = name === "JournalEntries";
  const dateKey = journal ? "session_date" : "day_key";
  const range = { $gte: from, $lte: to };
  const timestamps = { $gte: from, $lt: tomorrow };
  const alternatives = [{ [dateKey]: range }, { created_date: timestamps }];
  if (!journal) alternatives.push({ logged_at: timestamps });
  const rows = await readPulseRows(owner, name, "-created_date", { $or: alternatives });
  return rows.filter(row => {
    const value = row[dateKey] || (!journal && row.logged_at) || row.created_date;
    const date = typeof value === "string" ? value.slice(0, 10) : "";
    if (!validDate(date)) throw new Error("Invalid weekly entry date");
    return date >= from && date <= to;
  }).length;
}

// Match Insights: only the latest check-in for each local day contributes.
// Symptoms and habits are independent observations and may share a date.
function dailyCheckins(rows) {
  const days = new Map();
  const stamp = row => row.updated_date || row.updated_at || row.created_date || "";
  for (const row of rows) {
    const previous = days.get(row.date);
    if (!previous || stamp(row) > stamp(previous)) days.set(row.date, row);
  }
  return [...days.values()];
}

export async function loadPulse(owner, weeklyLimit = 1, day) {
  await verifyOwner(owner);
  const now = day ? parseISO(day) : new Date();
  const today = format(now, "yyyy-MM-dd");
  const tomorrow = format(addDays(now, 1), "yyyy-MM-dd");
  const week = format(subDays(now, 6), "yyyy-MM-dd");
  const from = format(subMonths(now, 6), "yyyy-MM-dd");
  const sources = {
    profiles: readPulseRows(owner, "UserProfile", "-created_date"),
    events: readPulseRows(owner, "CycleEvents", "-date").then(rows => {
      if (rows.some(row => !validDate(row.date))) throw new Error("Invalid cycle date");
      return rows.filter(row => row.date <= today);
    }),
    checkins: readTrendRows("DailyCheckins", owner, from, today).then(dailyCheckins),
    symptoms: readTrendRows("SymptomLogs", owner, from, today),
    habits: readTrendRows("HabitLogs", owner, from, today),
    journals: countWeek(owner, "JournalEntries", week, today, tomorrow),
    meals: countWeek(owner, "MealLog", week, today, tomorrow),
    weekly: withTimeout(base44.entities.WeeklyInsights.filter({ user_id: owner }, "-week_start", weeklyLimit))
      .then(rows => verifyTrendPage(rows, owner, weeklyLimit)),
  };
  const results = await Promise.allSettled(Object.values(sources));
  await verifyOwner(owner);
  const data = Object.fromEntries(Object.keys(sources).map((key, index) => [key, results[index].value ?? null]));
  return { ...data, today, week };
}
