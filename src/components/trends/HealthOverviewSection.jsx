import { useMemo } from "react";
import { useAuth } from "@/lib/AuthContext";
import { C } from "@/components/brand/cleanTokens";
import InsightStatCard from "./InsightStatCard";
import { habitRates, mean, readings, recent, symptomCounts } from "./trendData";

const metrics = [["mood", "Mood"], ["energy", "Energy"], ["sleep_quality", "Sleep quality"], ["stress", "Stress"]];

export default function HealthOverviewSection({ checkins, symptomLogs, habitLogs, cutoffDate, timeRange }) {
  const { user, isAuthenticated } = useAuth();
  const owner = isAuthenticated && user?.id;
  const overview = useMemo(() => {
    if (!owner || [checkins, symptomLogs, habitLogs].some(rows => rows.some(row => row.user_id !== owner))) return null;
    const daily = recent(checkins, cutoffDate);
    const symptoms = recent(symptomLogs, cutoffDate);
    const habits = recent(habitLogs, cutoffDate);
    if (!daily.length && !symptoms.length && !habits.length) return null;
    const strongest = habitRates(habits)[0];
    const top = symptomCounts(symptoms).slice(0, 2);
    const scores = metrics.map(([field, label]) => {
      const values = readings(daily, field);
      return { label, value: mean(values.map(row => row.value)), count: values.length };
    });
    return { strongest, top, scores };
  }, [owner, checkins, symptomLogs, habitLogs, cutoffDate]);

  if (!overview) return null;
  const { strongest, top, scores } = overview;
  const latestMeasure = scores.filter(score => score.count).sort((a, b) => b.count - a.count)[0];

  return (
    <section className="space-y-3">
      <h2 className="text-xl">Your last {timeRange} months</h2>
      <p className="text-sm" style={{ color: C.slate }}>Averages across days with a recorded score.</p>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {scores.map(({ label, value, count }) => (
          <InsightStatCard key={label} label={label} value={value ?? "—"}
            subtext={count ? count + (count === 1 ? " day" : " days") : "No readings"} />
        ))}
      </div>
      {strongest?.done > 0 && (
        <p className="text-sm leading-relaxed">
          <strong>{strongest.name}</strong> was marked complete on {strongest.done} of {strongest.days} recorded days.
        </p>
      )}
      {top.length > 0 && (
        <div className="text-sm leading-relaxed">
          <h3 className="font-semibold">Most frequent symptoms</h3>
          {top.map(([name, count]) => <p key={name}>{name.replace(/_/g, " ")} · {count} {count === 1 ? "entry" : "entries"}</p>)}
        </div>
      )}
      {latestMeasure && <p className="text-sm" style={{ color: C.slate }}>Your most recorded measure is {latestMeasure.label.toLowerCase()}. You can explore it by date below.</p>}
    </section>
  );
}
