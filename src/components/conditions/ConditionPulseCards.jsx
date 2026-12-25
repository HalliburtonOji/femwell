import { useMemo } from "react";
import { usePulseCardRows } from "@/components/pulse/usePulseCardRows";
import { readTrendRows, validDate } from "@/components/trends/trendData";
import { withTimeout } from "@/utils/safeEntity";
import { C, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { base44 } from "@/api/base44Client";
import { differenceInDays, parseISO, subMonths, format } from "date-fns";
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
  ReferenceLine,
} from "recharts";

const card = {
  backgroundColor: C.surface, border: `1px solid ${C.hair}`,
  borderRadius: 20, boxShadow: CLEAN_SHADOW, padding: 20, marginBottom: 16,
};
const sLabel = {
  fontSize: "0.6rem", fontWeight: 600, textTransform: "uppercase",
  letterSpacing: "0.12em", color: "var(--mauve)", };

// ── PCOS insights ─────────────────────────────────────────────────────────────
function PCOSInsights({ cycleEvents }) {
  const periodStarts = periodStartDates(cycleEvents);

  const last3Months = subMonths(new Date(), 3).toISOString().split("T")[0];
  const recentStarts = periodStarts.filter(d => d >= last3Months);

  const cycleLengths = [];
  for (let i = 1; i < periodStarts.length; i++) {
    const len = differenceInDays(parseISO(periodStarts[i]), parseISO(periodStarts[i - 1]));
    if (len >= 15 && len <= 90) cycleLengths.push(len);
  }

  const irregularCount = cycleLengths.filter(l => l < 21 || l > 35).length;
  const minLen = cycleLengths.length ? Math.min(...cycleLengths) : null;
  const maxLen = cycleLengths.length ? Math.max(...cycleLengths) : null;

  if (recentStarts.length < 2 && cycleLengths.length === 0) return null;

  return (
    <div style={card}>
      <p style={{ ...sLabel, marginBottom: 10, color: "var(--rose-dust)" }}>PCOS cycle patterns</p>
      {cycleLengths.length >= 2 && (
        <p style={{ fontSize: 13, color: "var(--plum)", lineHeight: 1.6, marginBottom: 8 }}>
          Your cycle range over logged history: {minLen} to {maxLen} days.
          {irregularCount > 0 ? ` ${irregularCount} irregular cycle${irregularCount > 1 ? "s" : ""} logged.` : " Cycles within standard range."}
        </p>
      )}
      {recentStarts.length < 3 && (
        <p style={{ fontSize: 12, color: "var(--mauve)", lineHeight: 1.55 }}>
          Irregular cycles are expected with PCOS. Keep logging period starts to see your personal pattern emerge.
        </p>
      )}
    </div>
  );
}

// ── PMDD severity chart ───────────────────────────────────────────────────────
function PMDDChart({ symptomLogs }) {
  const scores = useMemo(() => {
    const cutoff = format(subMonths(new Date(), 3), "yyyy-MM-dd");
    return symptomLogs.filter(row => row.symptom_type === "PMDD Severity" && row.date >= cutoff)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(row => ({ label: format(parseISO(row.date), "MMM d"), severity: row.severity }));
  }, [symptomLogs]);

  if (scores.length < 3) return null;

  return (
    <div style={card}>
      <p style={{ ...sLabel, marginBottom: 4, color: "var(--mauve)" }}>PMDD severity</p>
      <p style={{ fontSize: 12, color: "var(--mauve)", marginBottom: 14 }}>Last 3 months — daily severity score</p>
      <ResponsiveContainer width="100%" height={160}>
        <LineChart data={scores} margin={{ top: 4, right: 4, left: -28, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
          <XAxis dataKey="label" tick={{ fontSize: 9, fill: "var(--mauve)", }} interval="preserveStartEnd" />
          <YAxis domain={[0, 10]} tick={{ fontSize: 9, fill: "var(--mauve)", }} />
          <Tooltip contentStyle={{ borderRadius: 10, fontSize: 11, border: "1px solid var(--border)" }} formatter={(v) => [v, "Severity"]} />
          <ReferenceLine y={7} stroke="var(--rose-dust)" strokeDasharray="4 2" label={{ value: "7", fontSize: 9, fill: "var(--rose-dust)" }} />
          <Line isAnimationActive={false} type="monotone" dataKey="severity" stroke="var(--mauve)" strokeWidth={2} dot={{ r: 2, fill: "var(--mauve)" }} activeDot={{ r: 4 }} />
        </LineChart>
      </ResponsiveContainer>
      <p style={{ fontSize: 11, color: "var(--mauve)", marginTop: 8 }}>Dashed line at 7 — consider speaking with a specialist if scores regularly exceed this.</p>
    </div>
  );
}

// ── Perimenopause score ───────────────────────────────────────────────────────
function PerimenopauseScore({ symptomLogs }) {
  const score = useMemo(() => {
    const cutoff = format(subMonths(new Date(), 1), "yyyy-MM-dd");
    const types = ["Hot Flash", "Night Sweats", "Brain Fog", "Joint Pain"];
    const recent = symptomLogs.filter(row => row.date >= cutoff && types.some(type => row.symptom_type?.includes(type)));
    if (!recent.length) return null;
    return Math.round(recent.reduce((sum, row) => sum + (row.severity || 0), 0) / recent.length * 10) / 10;
  }, [symptomLogs]);

  if (score === null) return null;

  return (
    <div style={{ ...card, backgroundColor: "var(--ivory-dark)", borderColor: "var(--border-subtle)" }}>
      <p style={{ ...sLabel, marginBottom: 8 }}>Perimenopause index</p>
      <p style={{ fontSize: 26, fontWeight: 700, color: "var(--plum)", }}>{score} <span style={{ fontSize: 13, fontWeight: 400, color: "var(--mauve)", }}>/ 10</span></p>
      <p style={{ fontSize: 12, color: "var(--mauve)", marginTop: 4 }}>Average symptom severity across last 30 days of logged perimenopausal symptoms.</p>
    </div>
  );
}

// ── Endo pain insight ─────────────────────────────────────────────────────────
function readRecent(owner, name) {
  const today = new Date();
  return readTrendRows(name, owner, format(subMonths(today, 3), "yyyy-MM-dd"), format(today, "yyyy-MM-dd"));
}

const readPain = owner => readRecent(owner, "PainMap");
const readFertility = owner => readRecent(owner, "FertileWindowLog");

async function readPrediction(owner) {
  const rows = await withTimeout(base44.entities.CyclePredictions.filter({ user_id: owner }, "-created_at", 1));
  if (!Array.isArray(rows) || rows.length > 1 || rows.some(row => !row?.id || row.user_id !== owner)) {
    throw new Error("Invalid prediction");
  }
  return rows;
}

function Unavailable({ retry }) {
  return <p role="status">These readings are unavailable. <button className="min-h-11 underline" onClick={retry}>Try again</button></p>;
}

function EndoPainInsight({ userId, cycleEvents }) {
  const periodStarts = useMemo(() => periodStartDates(cycleEvents), [cycleEvents]);
  const { rows, failed, retry } = usePulseCardRows(periodStarts.length ? userId : null, readPain);
  const insight = useMemo(() => {
      const recent = (rows || []).filter(row => Number.isFinite(row.severity));
      if (recent.length < 5) return null;
      const byPhase = { menstrual: [], follicular: [], ovulatory: [], luteal: [] };
      for (const l of recent) {
        const past = periodStarts.filter(d => d <= l.date);
        const lastStart = past[past.length - 1];
        if (!lastStart) continue;
        const cDay = differenceInDays(parseISO(l.date), parseISO(lastStart)) + 1;
        const phase = cDay <= 5 ? "menstrual" : cDay <= 13 ? "follicular" : cDay <= 16 ? "ovulatory" : "luteal";
        byPhase[phase].push(l.severity || 0);
      }
      const avgs = Object.entries(byPhase).filter(([, v]) => v.length > 0).map(([k, v]) => ({ phase: k, avg: v.reduce((a, b) => a + b, 0) / v.length }));
      if (!avgs.length) return null;
      avgs.sort((a, b) => b.avg - a.avg);
      return { worst: avgs[0], count: recent.length, cycles: periodStarts.length };
  }, [rows, periodStarts]);

  if (failed) return <Unavailable retry={retry} />;
  if (!insight) return null;

  return (
    <div style={card}>
      <p style={{ ...sLabel, marginBottom: 8, color: "var(--rose-dust)" }}>Endometriosis pain patterns</p>
      <p style={{ fontSize: 13, color: "var(--plum)", lineHeight: 1.6 }}>
        Your pain tends to be highest during your <strong>{insight.worst.phase}</strong> phase — logged across {insight.count} entries.
        {insight.cycles >= 2 && ` Based on ${insight.cycles} logged cycles.`}
      </p>
    </div>
  );
}

// ── Fertility chart ───────────────────────────────────────────────────────────
function FertilityPulseChart({ userId, prediction }) {
  const { rows, failed, retry } = usePulseCardRows(userId, readFertility);
  const bbtData = useMemo(() => (rows || [])
    .filter(row => Number.isFinite(row.bbt_celsius) && row.bbt_celsius > 0)
    .map(row => ({ label: format(parseISO(row.date), "MMM d"), bbt: row.bbt_celsius, date: row.date })), [rows]);
  if (failed) return <Unavailable retry={retry} />;
  if (bbtData.length < 3) return null;

  const ovulationDate = prediction?.ovulation_predicted_date;
  const fertileStart = prediction?.fertile_window_start;
  const fertileEnd = prediction?.fertile_window_end;

  return (
    <div style={card}>
      <p style={{ ...sLabel, marginBottom: 4 }}>Basal body temperature</p>
      <p style={{ fontSize: 12, color: "var(--mauve)", marginBottom: 14 }}>3-month chart — degrees Celsius</p>
      <ResponsiveContainer width="100%" height={160}>
        <LineChart data={bbtData} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
          <XAxis dataKey="label" tick={{ fontSize: 9, fill: "var(--mauve)" }} interval="preserveStartEnd" />
          <YAxis domain={["auto", "auto"]} tick={{ fontSize: 9, fill: "var(--mauve)" }} />
          <Tooltip contentStyle={{ borderRadius: 10, fontSize: 11 }} formatter={(v) => [`${v}°C`, "BBT"]} />
          {validDate(ovulationDate) && (
            <ReferenceLine
              x={format(parseISO(ovulationDate), "MMM d")}
              stroke="var(--rose-dust)"
              strokeDasharray="4 2"
              label={{ value: "Ov", fontSize: 9, fill: "var(--rose-dust)" }}
            />
          )}
          <Line isAnimationActive={false} type="monotone" dataKey="bbt" stroke="var(--sage)" strokeWidth={2} dot={{ r: 2, fill: "var(--sage)" }} />
        </LineChart>
      </ResponsiveContainer>
      {validDate(fertileStart) && validDate(fertileEnd) && (
        <p style={{ fontSize: 11, color: "var(--mauve)", marginTop: 8 }}>
          Predicted fertile window: {format(parseISO(fertileStart), "MMM d")} – {format(parseISO(fertileEnd), "MMM d")}
        </p>
      )}
    </div>
  );
}

// ── Cycle patterns card ───────────────────────────────────────────────────────
function CyclePatternsCard({ profile, cycleEvents, prediction }) {
  const periodStarts = periodStartDates(cycleEvents);
  const lengths = [];
  for (let i = 1; i < periodStarts.length; i++) {
    const l = differenceInDays(parseISO(periodStarts[i]), parseISO(periodStarts[i - 1]));
    if (l >= 15 && l <= 90) lengths.push(l);
  }
  const minLen = lengths.length ? Math.min(...lengths) : null;
  const maxLen = lengths.length ? Math.max(...lengths) : null;
  const avgLen = lengths.length ? Math.round(lengths.reduce((a, b) => a + b, 0) / lengths.length) : (profile?.cycle_avg_length || null);

  if (!prediction && !avgLen) return null;

  const confidenceLabel = prediction?.confidence === "high" ? "High confidence" : prediction?.confidence === "medium" ? "Estimated" : "Low data";
  const nextDateStr = validDate(prediction?.period_start_predicted)
    ? format(parseISO(prediction.period_start_predicted), "d MMM yyyy")
    : null;

  return (
    <div style={card}>
      <p style={{ ...sLabel, marginBottom: 10 }}>Cycle patterns</p>
      <div className="grid grid-cols-2 gap-3">
        {minLen && maxLen && (
          <div style={{ backgroundColor: "var(--ivory-dark)", borderRadius: 12, padding: "10px 14px" }}>
            <p style={{ fontSize: 10, color: "var(--mauve)", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.1em", }}>Range (6 months)</p>
            <p style={{ fontSize: 18, fontWeight: 700, color: "var(--plum)", marginTop: 2 }}>{minLen}–{maxLen}d</p>
          </div>
        )}
        {avgLen && (
          <div style={{ backgroundColor: "var(--ivory-dark)", borderRadius: 12, padding: "10px 14px" }}>
            <p style={{ fontSize: 10, color: "var(--mauve)", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.1em", }}>Average</p>
            <p style={{ fontSize: 18, fontWeight: 700, color: "var(--plum)", marginTop: 2 }}>{avgLen}d</p>
          </div>
        )}
        {nextDateStr && (
          <div style={{ backgroundColor: "var(--rose-dust-subtle)", borderRadius: 12, padding: "10px 14px", gridColumn: "span 2" }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
              <div>
                <p style={{ fontSize: 10, color: "var(--rose-dust)", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.1em", }}>Predicted next period</p>
                <p style={{ fontSize: 16, fontWeight: 700, color: "var(--plum)", marginTop: 2 }}>{nextDateStr} <span style={{ fontSize: 11, color: "var(--mauve)" }}>(±2 days)</span></p>
              </div>
              <span style={{ fontSize: 10, fontWeight: 600, color: "var(--rose-dust)", backgroundColor: "rgba(196,132,154,0.15)", borderRadius: 9999, padding: "2px 8px", flexShrink: 0 }}>
                {confidenceLabel}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Main export ───────────────────────────────────────────────────────────────
export function periodStartDates(events) {
  return [...new Set(events.filter(row => row.type === "PeriodStart" || row.event_type === "period_start")
    .map(row => row.date).filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(parseISO(date).getTime())))].sort();
}

export default function ConditionPulseCards({ userId, profile, cycleEvents = [], symptomLogs = [] }) {
  const conditions = profile?.condition_flags || profile?.conditions;
  const flags = Array.isArray(conditions) ? conditions : [];
  const lifeStage = profile?.life_stage || "none";
  const hasPCOS = flags.includes("pcos");
  const hasEndo = flags.includes("endometriosis");
  const hasPMDD = flags.includes("pmdd");
  const hasPeri = flags.includes("perimenopause") || lifeStage === "menopause";
  const isTTC = lifeStage === "ttc";

  const visible = hasPCOS || hasEndo || hasPMDD || hasPeri || isTTC;
  const sameOwner = (!profile?.user_id || profile.user_id === userId) &&
    [cycleEvents, symptomLogs].every(records => records.every(row => !row.user_id || row.user_id === userId));
  const { owner, rows, failed, retry } = usePulseCardRows(visible && sameOwner ? userId : null, readPrediction);
  const prediction = rows?.[0];

  if (!owner) return null;

  return (
    <div>
      {failed && <Unavailable retry={retry} />}
      <CyclePatternsCard profile={profile} cycleEvents={cycleEvents} prediction={prediction} />
      {hasPCOS && <PCOSInsights cycleEvents={cycleEvents} />}
      {hasEndo && <EndoPainInsight userId={userId} cycleEvents={cycleEvents} />}
      {hasPMDD && <PMDDChart symptomLogs={symptomLogs} />}
      {hasPeri && <PerimenopauseScore symptomLogs={symptomLogs} />}
      {isTTC && <FertilityPulseChart userId={userId} prediction={prediction} />}
    </div>
  );
}
