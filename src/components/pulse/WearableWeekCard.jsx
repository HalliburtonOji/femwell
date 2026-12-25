import { useMemo } from "react";
import { subDays, format } from "date-fns";
import { Activity } from "lucide-react";
import { C, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { mean, readTrendRows } from "@/components/trends/trendData";
import { usePulseCardRows } from "./usePulseCardRows";

function readWearableWeek(owner) {
  const now = new Date();
  return readTrendRows("WearableSync", owner,
    format(subDays(now, 6), "yyyy-MM-dd"), format(now, "yyyy-MM-dd"));
}

function sleepHours(row) {
  const stages = [row.sleep_rem_hours, row.sleep_deep_hours, row.sleep_light_hours];
  if (!stages.every(value => Number.isFinite(value) && value >= 0)) return null;
  const hours = stages.reduce((total, value) => total + value, 0);
  return hours > 0 && hours <= 24 ? hours : null;
}

const measures = [
  ["Avg resting HR", "bpm", row => row.resting_heart_rate > 0 ? row.resting_heart_rate : null],
  ["Avg HRV", "ms", row => row.hrv_ms],
  ["Avg readiness", "/100", row => row.readiness_score <= 100 ? row.readiness_score : null],
  ["Avg sleep", "hrs", sleepHours],
];

function weeklyMetrics(records) {
  const dates = new Set();
  const metrics = [];
  for (const [label, unit, read] of measures) {
    const daily = new Map();
    for (const row of records) {
      const value = read(row);
      if (!Number.isFinite(value) || value < 0) continue;
      dates.add(row.date);
      const values = daily.get(row.date) || [];
      values.push(value);
      daily.set(row.date, values);
    }
    if (!daily.size) continue;
    // Multiple device imports for a single date should not outweigh another day.
    const value = mean([...daily.values()].map(values => values.reduce((total, n) => total + n, 0) / values.length));
    metrics.push({ label, unit, value: value.toFixed(1), days: daily.size });
  }
  return { metrics, days: dates.size };
}

export default function WearableWeekCard({ userId }) {
  const { owner, rows, failed, retry } = usePulseCardRows(userId, readWearableWeek);
  const { metrics, days } = useMemo(() => weeklyMetrics(rows || []), [rows]);

  if (!owner) return <p role="status">Sign in to see wearable readings.</p>;
  if (failed) return (
    <div role="alert">We couldn’t load your wearable readings.{" "}
      <button className="min-h-11 underline" onClick={retry}>Try again</button>
    </div>
  );
  if (!rows) return <p role="status">Checking your wearable readings…</p>;
  if (!metrics.length) return <p>No usable wearable readings in the last seven days.</p>;

  return (
    <section style={{ background: C.surface, border: "1px solid " + C.hair, boxShadow: CLEAN_SHADOW,
      borderRadius: 20, padding: 16, marginBottom: 16 }}>
      <h3 className="flex items-center gap-2 mb-3 font-semibold" style={{ color: C.ink }}>
        <Activity size={16} color={C.crimson} aria-hidden="true" /> Health metrics this week
      </h3>
      <div className="grid grid-cols-2 gap-2">
        {metrics.map(metric => (
          <div key={metric.label} className="rounded-xl p-2" style={{ background: C.sunk, color: C.ink }}>
            <p className="text-sm">{metric.label}</p>
            <p className="font-semibold text-lg">
              {metric.value}<span className="text-xs ml-1" style={{ color: C.slate }}>{metric.unit}</span>
            </p>
            <p className="text-xs" style={{ color: C.slate }}>{metric.days} day{metric.days === 1 ? "" : "s"}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm" style={{ color: C.slate }}>
        Based on {days} day{days === 1 ? "" : "s"} of data in the last seven days.
      </p>
    </section>
  );
}
