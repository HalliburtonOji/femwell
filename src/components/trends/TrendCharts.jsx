import { useMemo, useState } from "react";
import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { C, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { groupPhases, habitRates, readings } from "./trendData";

const card = { border: "1px solid " + C.hair, background: C.surface, boxShadow: CLEAN_SHADOW };
const label = date => format(parseISO(date), "d MMM");
const tracks = [
  { key: "sleep", label: "Sleep quality", color: "#54725F" },
  { key: "mood", label: "Mood", color: "#755E83" },
  { key: "energy", label: "Energy", color: "#B34647" },
];
const STRESS = ["#F2F1EE", "#DEE7E0", "#BCCBC3", "#8F9E96", "#53695E", "#213A30"];

function Panel({ title, children }) {
  return (
    <section className="rounded-[20px] p-4 space-y-3" style={card}>
      <h2 className="text-lg">{title}</h2>
      {children}
    </section>
  );
}

function DayList({ series, lines }) {
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(30);
  return (
    <details onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="font-semibold text-sm cursor-pointer">View daily readings</summary>
      {open && (
        <div className="space-y-2">
          <table className="w-full text-sm text-left tabular-nums">
            <thead>
              <tr><th>Date</th>{lines.map(line => <th key={line.key}>{line.label}</th>)}</tr>
            </thead>
            <tbody>
              {series.slice(-limit).reverse().map(row => (
                <tr key={row.date} style={{ borderTop: "1px solid " + C.hair }}>
                  <td className="py-2">{label(row.date)}</td>
                  {lines.map(line => <td key={line.key}>{row[line.key] == null ? "—" : Number(row[line.key].toFixed(1))}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          {limit < series.length && <button className="underline" onClick={() => setLimit(n => n + 30)}>Show earlier days</button>}
        </div>
      )}
    </details>
  );
}

// One path per series, independent of the number of readings. The dates remain
// accessible through the table so a touch device never depends on hover.
function Timeline({ series, lines }) {
  const start = parseISO(series[0].date);
  const end = parseISO(series.at(-1).date);
  const days = Math.max(1, differenceInCalendarDays(end, start));
  const scale = Math.max(5, ...series.flatMap(row => lines.map(line => row[line.key] || 0)));
  return (
    <>
      <svg aria-hidden="true" viewBox="0 0 320 130" className="w-full">
        {[6, 65, 124].map(y => <line key={y} x1="4" x2="316" y1={y} y2={y} stroke={C.hair} />)}
        {lines.map(line => {
          const points = series.filter(row => row[line.key] != null).map(row => {
            const x = 4 + 312 * differenceInCalendarDays(parseISO(row.date), start) / days;
            const y = 124 - 118 * row[line.key] / scale;
            return [x, y];
          });
          return (
            <g key={line.key}>
              <polyline points={points.map(p => p.join(",")).join(" ")} fill="none" strokeWidth="2.5"
                strokeLinejoin="round" strokeLinecap="round" stroke={line.color} />
              {points.length <= 30 && points.map(([x, y]) => <circle key={x} cx={x} cy={y} r="3" fill={line.color} />)}
            </g>
          );
        })}
      </svg>
      <div className="flex justify-between text-sm" style={{ color: C.slate }}>
        <span>{label(series[0].date)}</span><span>{label(series.at(-1).date)}</span>
      </div>
      <DayList series={series} lines={lines} />
    </>
  );
}

function PhaseChart({ events, series, title }) {
  const { groups, hasStarts } = useMemo(() => groupPhases(series, events), [events, series]);
  if (!hasStarts) return (
    <Panel title="No cycle data yet">
      <button type="button" className="underline" onClick={() => window.dispatchEvent(new CustomEvent("fw_open_calendar"))}>
        Log a period in your calendar
      </button>
    </Panel>
  );
  const recorded = groups.filter(group => group.count > 0).sort((a, b) => b.average - a.average);
  const highest = recorded[0], lowest = recorded.at(-1);
  const distinct = recorded.length > 1 && highest.average !== lowest.average;
  const scale = Math.max(5, ...recorded.map(group => group.average));
  return (
    <Panel title={title + " by cycle phase"}>
      <p className="text-sm" style={{ color: C.slate }}>Estimated phase by days since a recorded period start.</p>
      {!recorded.length && <p>No readings match a recorded cycle yet.</p>}
      {groups.map(group => (
        <div key={group.label}>
          <div className="flex justify-between gap-2 text-sm">
            <span>{group.label} · days {group.days}</span>
            <strong>{group.count ? group.average + " · " + group.count + (group.count === 1 ? " day" : " days") : "—"}</strong>
          </div>
          {group.count > 0 && <div className="mt-1 rounded-full h-2" style={{ background: C.hair }}>
            <div className="rounded-full h-2" style={{ width: group.average * 100 / scale + "%", background: group.color }} />
          </div>}
        </div>
      ))}
      {distinct && <p className="text-sm leading-relaxed">In this selection the highest average was {highest.average} in {highest.label.toLowerCase()} and the lowest was {lowest.average} in {lowest.label.toLowerCase()}.</p>}
    </Panel>
  );
}

export function MetricCharts({ events, checkins, symptoms, source, metric, title }) {
  const series = useMemo(() => source === "checkins" ? readings(checkins, metric) : readings(symptoms, "severity", metric),
    [checkins, symptoms, source, metric]);
  return (
    <>
      {events && <PhaseChart events={events} series={series} title={title} />}
      <Panel title={title + " over time"}>
        {series.length === 0 ? <p>No data for this metric yet.</p> :
          series.length === 1 ? <p>{label(series[0].date)} · {Number(series[0].value.toFixed(1))}</p> :
            <Timeline key={metric} series={series} lines={[{ key: "value", label: title, color: "#745F83" }]} />}
      </Panel>
    </>
  );
}

export function OtherCharts({ checkins, habits, correlations }) {
  const rates = useMemo(() => habitRates(habits), [habits]);
  const { stress, comparison } = useMemo(() => {
    const mood = new Map(readings(checkins, "mood").map(row => [row.date, row.value]));
    const energy = new Map(readings(checkins, "energy").map(row => [row.date, row.value]));
    return {
      stress: readings(checkins, "stress"),
      comparison: readings(checkins, "sleep_quality").filter(row => mood.has(row.date))
        .map(row => ({ date: row.date, sleep: row.value, mood: mood.get(row.date), energy: energy.get(row.date) })).slice(-30),
    };
  }, [checkins]);
  return (
    <>
      {rates.length > 0 && <Panel title="Habit completion">
        {rates.map(habit => (
          <div key={habit.name} className="text-sm">
            <div className="flex justify-between gap-2">
              <span>{habit.name}</span><strong>{habit.rate}%</strong>
            </div>
            <div className="rounded-full h-2 mt-1" style={{ background: C.hair }}>
              <div className="rounded-full h-2" style={{ width: habit.rate + "%", background: "#557D62" }} />
            </div>
          </div>
        ))}
      </Panel>}
      {comparison.length > 3 && <Panel title="Sleep quality, mood and energy">
        <p className="text-sm" style={{ color: C.slate }}>Up to 30 days with sleep quality and mood recorded.</p>
        <div className="flex flex-wrap gap-3 text-sm">{tracks.map(track => (
          <span key={track.key} style={{ color: track.color }}>{track.label}</span>
        ))}</div>
        <Timeline series={comparison} lines={tracks} />
      </Panel>}
      {stress.length > 7 && <Panel title="Stress heatmap">
        <p className="text-sm" style={{ color: C.slate }}>Darker squares show higher recorded scores.</p>
        <div className="flex flex-wrap gap-1" aria-hidden="true">
          {stress.map(row => (
            <span key={row.date} title={label(row.date) + " · " + row.value.toFixed(1)} className="w-5 h-5 rounded"
              style={{ background: STRESS[Math.ceil(row.value / 2)] }} />
          ))}
        </div>
        <DayList series={stress} lines={[{ key: "value", label: "Stress" }]} />
      </Panel>}
      {correlations.length > 0 && <Panel title="Your saved patterns">
        {correlations.slice(0, 3).map(row => (
          <div key={row.id} className="text-sm leading-relaxed">
            <p>{row.explanation_text || [row.metric_a, row.metric_b].filter(Boolean).join(" and ").replace(/_/g, " ")}</p>
            {row.date_range && <p style={{ color: C.slate }}>{row.date_range}</p>}
          </div>
        ))}
      </Panel>}
    </>
  );
}
