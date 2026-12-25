import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";

export const PHASES = [
  { label: "Menstrual", days: "1–5", color: "#B7494D" },
  { label: "Follicular", days: "6–13", color: "#557D62" },
  { label: "Ovulatory", days: "14–16", color: "#A17A35" },
  { label: "Luteal", days: "17+", color: "#745F83" },
];

export const METRICS = [
  ["cramps", "Cramps"], ["mood", "Mood"], ["energy", "Energy"], ["stress", "Stress"],
  ["bloating", "Bloating"], ["headache", "Headache"], ["breast_tenderness", "Breast tenderness"],
  ["sleep_quality", "Sleep quality"], ["pain", "Pain"],
];

export function validDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(parseISO(value).getTime());
}

const failed = value => value?.error || value?.partial || value?.failed || value?.truncated ||
  value?.has_more || value?.hasMore || value?.ok === false || value?.success === false;

export function verifyTrendPage(rows, owner, limit, offset = 0) {
  if (!Array.isArray(rows) || failed(rows) || rows.length > limit ||
      (rows.length < limit && rows.total > offset + rows.length) ||
      rows.some(row => typeof row?.id !== "string" || !row.id.trim() || row.user_id !== owner || failed(row)) ||
      new Set(rows.map(row => row.id)).size !== rows.length) {
    throw new Error("Incomplete readings");
  }
  return rows;
}

export async function verifyOwner(owner) {
  const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (typeof owner !== "string" || !owner.trim() || account?.id !== owner || failed(account)) {
    throw new Error("Account changed");
  }
}

export async function readTrendRows(name, owner, from, to) {
  if (!owner || !validDate(from) || !validDate(to) || from > to) throw new Error("Invalid trend window");
  const correlations = name === "Correlations";
  const query = correlations ? { user_id: owner } : { user_id: owner, date: { $gte: from, $lte: to } };
  const rows = [];
  const seen = new Set();
  const limit = correlations ? 5 : 100;
  for (;;) {
    const page = await withTimeout(base44.entities[name].filter(
      query, correlations ? "-created_date" : "date", limit, rows.length,
    ), 7000, name);
    verifyTrendPage(page, owner, limit, rows.length);
    for (const row of page) {
      if (seen.has(row.id) || (!correlations && !validDate(row.date))) {
        throw new Error("Invalid record");
      }
      seen.add(row.id);
      rows.push(row);
    }
    if (correlations || page.length < limit) break;
    await verifyOwner(owner);
  }
  if (correlations) return rows;
  return rows.filter(row => row.date >= from && row.date <= to);
}

export function readings(rows, field, type) {
  const byDate = new Map();
  for (const row of rows) {
    if (type && row.symptom_type !== type) continue;
    const value = row[field];
    if (!Number.isFinite(value) || value < 0 || value > 10) continue;
    const totals = byDate.get(row.date) || { count: 0, total: 0 };
    totals.total += value;
    totals.count++;
    byDate.set(row.date, totals);
  }
  return Array.from(byDate, ([date, { total, count }]) => ({ date, value: total / count }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function mean(values) {
  return values.length ? Number((values.reduce((sum, val) => sum + val, 0) / values.length).toFixed(1)) : null;
}

export function groupPhases(series, events) {
  const starts = [...new Set(events.filter(row => row.type === "PeriodStart" || row.event_type === "period_start")
    .map(row => row.date))].sort();
  const values = PHASES.map(() => []);
  let start = -1;
  for (const point of series) {
    while (start + 1 < starts.length && starts[start + 1] <= point.date) start++;
    if (start < 0) continue;
    const day = differenceInCalendarDays(parseISO(point.date), parseISO(starts[start])) + 1;
    const phase = day <= 5 ? 0 : day <= 13 ? 1 : day <= 16 ? 2 : 3;
    values[phase].push(point.value);
  }
  return {
    hasStarts: starts.length > 0,
    groups: PHASES.map((phase, index) => ({ ...phase, average: mean(values[index]), count: values[index].length })),
  };
}

export function habitRates(habits) {
  const days = new Map();
  for (const row of habits) {
    const name = row.habit_type || row.habit_name;
    if (typeof name !== "string" || !name.trim()) continue;
    if (!days.has(name)) days.set(name, new Map());
    const completed = row.completed === true || row.is_completed === true;
    const dates = days.get(name);
    dates.set(row.date, completed || dates.get(row.date) || false);
  }
  return Array.from(days, ([name, dates]) => {
    const done = [...dates.values()].filter(Boolean).length;
    return { name, days: dates.size, done, rate: Math.round(done * 100 / dates.size) };
  }).sort((a, b) => b.rate - a.rate);
}

export function symptomCounts(rows) {
  const counts = new Map();
  for (const row of rows) {
    const type = row.symptom_type;
    if (typeof type === "string" && type.trim()) counts.set(type, (counts.get(type) || 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

export function recent(rows, cutoff) {
  const today = format(new Date(), "yyyy-MM-dd");
  return rows.filter(row => validDate(row.date) && row.date >= cutoff && row.date <= today);
}
