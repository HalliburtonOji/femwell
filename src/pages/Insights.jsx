import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { format, parseISO, subDays } from "date-fns";
import { ArrowLeft, CalendarDays, X } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { useAuth } from "@/lib/AuthContext";
import { pickProfile } from "@/utils/userProfile";
import { readExportRows } from "@/utils/readExportRows";
import { symptomLabel } from "@/utils/symptomLabels";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_PAGE_CSS } from "@/components/brand/cleanTokens";
import { Body, Card, Cta, Eyebrow, Meta, Summary } from "@/components/brand/cleanKit";
import { readTrendRows, validDate, verifyOwner } from "@/components/trends/trendData";
import PhaseOverlayChart from "@/components/insights/PhaseOverlayChart";
import CorrelationsCard from "@/components/insights/CorrelationsCard";
import ContentActionBar from "@/components/common/ContentActionBar";

const dayKey = date => format(date, "yyyy-MM-dd");
const score = value => Number.isFinite(value) && value >= 1 && value <= 5 ? value : null;
const dateLabel = date => format(parseISO(date), "d MMM");

function dailyRows(rows) {
  const days = new Map();
  for (const row of rows) {
    const previous = days.get(row.date);
    const updated = row.updated_date || row.updated_at || row.created_date || "";
    if (previous && previous.updated >= updated) continue;
    const symptoms = Array.isArray(row.symptoms) ? row.symptoms : [];
    days.set(row.date, {
      date: row.date, updated,
      mood: score(row.mood_score ?? row.mood),
      energy: score(row.energy_level ?? row.energy),
      sleep_hours: Number.isFinite(row.sleep_hours) && row.sleep_hours >= 0 && row.sleep_hours <= 24
        ? row.sleep_hours : null,
      symptoms: [...new Set(symptoms.filter(value => typeof value === "string" && value.trim()))],
      symptom_severity: score(row.symptom_severity),
      notes: typeof row.notes === "string" ? row.notes : "",
    });
  }
  return [...days.values()];
}

async function readInsights(owner) {
  await verifyOwner(owner);
  const today = new Date();
  const dates = Array.from({ length: 60 }, (_, i) => dayKey(subDays(today, i)));
  const [rows, profiles] = await Promise.all([
    readTrendRows("DailyCheckins", owner, dates.at(-1), dates[0]),
    readExportRows("UserProfile", owner),
  ]);
  await verifyOwner(owner);
  const profile = pickProfile(profiles);
  const hasCycle = validDate(profile?.last_period_start_date) && profile.last_period_start_date <= dates[0] &&
    Number.isInteger(profile.cycle_avg_length) && profile.cycle_avg_length > 0 &&
    Number.isInteger(profile.period_length) && profile.period_length > 0 &&
    profile.period_length < profile.cycle_avg_length;
  return { dates, checkins: dailyRows(rows), profile: hasCycle ? profile : null };
}

function average(rows, field) {
  const values = rows.map(row => row[field]).filter(Number.isFinite);
  return values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;
}

function symptomCounts(rows) {
  const totals = new Map();
  for (const row of rows) {
    for (const symptom of row.symptoms) totals.set(symptom, (totals.get(symptom) || 0) + 1);
  }
  return [...totals].sort((a, b) => b[1] - a[1]);
}

function Overview({ dates, checkins }) {
  const current = checkins.filter(row => row.date >= dates[29]);
  const previous = checkins.filter(row => row.date < dates[29]);
  const [top] = symptomCounts(current);
  return (
    <Card>
      <Eyebrow align="left">Last 30 days</Eyebrow>
      <Summary Icon={CalendarDays}>
        {current.length} {current.length === 1 ? "day" : "days"} logged
        {" · "}{dateLabel(dates[29])} – {dateLabel(dates[0])}
      </Summary>
      <div className="grid grid-cols-2 gap-3">
        {["mood", "energy"].map(field => {
          const value = average(current, field);
          const prior = average(previous, field);
          return (
            <div key={field} className="rounded-xl p-3" style={{ background: C.sunk }}>
              <Meta>Average {field}</Meta>
              <p className="text-xl">{value == null ? "—" : `${(value * 2).toFixed(1)}/10`}</p>
              {prior != null && value != null && <Meta>Previous 30 days {(prior * 2).toFixed(1)}/10</Meta>}
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-sm">
        {top ? `Most logged symptom · ${symptomLabel(top[0])} on ${top[1]} ${top[1] === 1 ? "day" : "days"}`
          : "No symptoms logged in the last 30 days."}
      </p>
    </Card>
  );
}

function DayDetails({ row }) {
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/40" />
      <Dialog.Content aria-describedby={undefined}
        className="fw-clean fixed left-1/2 top-1/2 z-[91] w-[calc(100%-32px)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl p-5"
        style={{ background: C.surface, color: C.ink, maxHeight: "75dvh", overflowWrap: "anywhere" }}>
        <Dialog.Close aria-label="Close" className="absolute right-3 top-3 grid h-11 w-11 place-items-center">
          <X size={18} aria-hidden />
        </Dialog.Close>
        <Dialog.Title className="mb-4 pr-12 text-xl">{format(parseISO(row.date), "EEEE d MMMM")}</Dialog.Title>
        {row.symptoms.length > 0 && <Body>{row.symptoms.map(symptomLabel).join(" · ")}</Body>}
        {row.symptom_severity != null && <p>Overall severity {row.symptom_severity}/5</p>}
        {row.mood != null && <p>Mood {row.mood}/5</p>}
        {row.energy != null && <p>Energy {row.energy}/5</p>}
        {row.sleep_hours != null && <p>Sleep {row.sleep_hours}h</p>}
        {row.notes && <p className="mt-3 whitespace-pre-wrap">{row.notes}</p>}
      </Dialog.Content>
    </Dialog.Portal>
  );
}

function RecentDays({ dates, checkins }) {
  const recent = dates.slice(0, 14).reverse();
  const byDate = new Map(checkins.map(row => [row.date, row]));
  const symptoms = symptomCounts(checkins.filter(row => row.date >= recent[0])).slice(0, 5);
  return (
    <Card>
      <Eyebrow align="left">Last 14 days</Eyebrow>
      <h2 className="text-lg">Your check-ins</h2>
      <Meta>{dateLabel(recent[0])} – {dateLabel(recent.at(-1))}</Meta>
      <div className="mt-3 grid grid-cols-7 gap-1">
        {recent.map(date => {
          const row = byDate.get(date);
          const label = dateLabel(date);
          if (!row) return <span className="grid place-items-center text-xs" key={date}
            style={{ color: C.slate }} aria-label={label + " · No check-in"}>{parseISO(date).getDate()}</span>;
          return (
            <Dialog.Root key={date}>
              <Dialog.Trigger aria-label={label + " check-in"} className="min-h-11 rounded-xl text-sm"
                style={{ background: C.ink, color: C.surface }}>
                {parseISO(date).getDate()}
              </Dialog.Trigger>
              <DayDetails row={row} />
            </Dialog.Root>
          );
        })}
      </div>
      {symptoms.length > 0 && (
        <div className="mt-4">
          <Meta>Overall severity · 1 to 5 · dot means unrated</Meta>
          <div className="mt-2 grid gap-0.5 text-center text-xs"
            style={{ gridTemplateColumns: "repeat(14, minmax(0, 1fr))", color: C.slate }}>
            {recent.map(date => <span key={date}>{parseISO(date).getDate()}</span>)}
          </div>
          {symptoms.map(([slug]) => (
            <div key={slug} className="mt-3">
              <p className="text-sm">{symptomLabel(slug)}</p>
              <div className="mt-1 grid gap-0.5" style={{ gridTemplateColumns: "repeat(14, minmax(0, 1fr))" }}>
                {recent.map(date => {
                  const row = byDate.get(date);
                  const logged = row?.symptoms.includes(slug);
                  const severity = logged ? row.symptom_severity : null;
                  const text = logged ? severity ?? "·" : "";
                  const label = logged ? severity == null ? "Unrated" : `Severity ${severity}/5` : "No entry";
                  return <span key={date} title={dateLabel(date) + " · " + label}
                    className="grid h-6 place-items-center rounded text-xs"
                    style={{ background: severity ? `rgba(188,46,39,${severity / 6})` : C.sunk,
                      color: severity >= 4 ? C.surface : C.ink }}>{text}</span>;
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function WeeklyComparison({ dates, checkins }) {
  const current = checkins.filter(row => row.date >= dates[6]);
  const previous = checkins.filter(row => row.date < dates[6] && row.date >= dates[13]);
  const fields = [["Mood", "mood", "/5"], ["Energy", "energy", "/5"], ["Sleep", "sleep_hours", "h"]];
  return (
    <Card>
      <Eyebrow align="left">Weekly trends</Eyebrow>
      <table className="w-full text-left text-sm">
        <thead><tr><th>Average</th><th>Last 7 days</th><th>Previous 7</th></tr></thead>
        <tbody>{fields.map(([label, key, unit]) => (
          <tr key={key} style={{ borderTop: `1px solid ${C.hair}` }}>
            <th className="py-3 font-medium">{label}</th>
            {[current, previous].map((rows, i) => {
              const value = average(rows, key);
              return <td key={i}>{value == null ? "—" : value.toFixed(1) + unit}</td>;
            })}
          </tr>
        ))}</tbody>
      </table>
    </Card>
  );
}

function InsightAccount({ owner, heading }) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useLayoutEffect(() => {
    let active = true;
    readInsights(owner).then(data => {
      if (active) setResult(data);
    }).catch(() => {
      if (active) setResult(false);
    });
    return () => { active = false; };
  }, [owner, attempt]);

  if (result == null) return <p role="status">Opening your insights…</p>;
  if (result === false) return (
    <Card>
      <p role="alert" className="mb-4">We couldn’t load your insights. Please try again.</p>
      <Cta onClick={() => {
        heading.current?.focus();
        setResult(null);
        setAttempt(n => n + 1);
      }}>Try again</Cta>
    </Card>
  );
  if (!result.checkins.length) return (
    <Card framed>
      <Body>Your check-ins from the last 60 days will appear here.</Body>
      <Link to="/Today" className="inline-flex min-h-11 items-center font-semibold underline">Start logging</Link>
    </Card>
  );
  return (
    <div className="grid grid-cols-1 gap-4" style={{ overflowWrap: "anywhere" }}>
      <Overview {...result} />
      <RecentDays {...result} />
      {result.profile && result.checkins.some(row => row.mood != null || row.energy != null) && (
        <section>
          <PhaseOverlayChart checkins={result.checkins} profile={result.profile} />
          <Meta>Phase estimates use your recorded cycle and period lengths.</Meta>
        </section>
      )}
      <WeeklyComparison {...result} />
      <CorrelationsCard checkins={result.checkins} />
      <ContentActionBar
        label="What now"
        reflect={{ seed: "A pattern I noticed in myself this week — ", type: "reflection" }}
        belong="Others in your season"
        jess="my health patterns this week"
      />
    </div>
  );
}

export default function Insights() {
  const { user, isAuthenticated } = useAuth();
  const owner = isAuthenticated && user?.id;
  const location = useLocation();
  const navigate = useNavigate();
  const heading = useRef(null);
  useEffect(() => {
    document.body.classList.add("fw-clean-page");
    return () => document.body.classList.remove("fw-clean-page");
  }, []);
  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, [owner]);
  const back = () => {
    if (location.key !== "default") navigate(-1);
    else navigate("/Today", { replace: true });
  };
  return (
    <div className="fw-clean fw-insights fw-sheet-safe min-h-screen" style={{ ...CLEAN_BG, color: C.ink }}>
      <style>{CLEAN_CSS + CLEAN_PAGE_CSS + `.fw-insights :focus-visible {outline: 3px solid ${C.crimson}; outline-offset: 2px}`}</style>
      <div className="mx-auto max-w-2xl px-4 pt-12">
        <header className="mb-5 flex items-center gap-3">
          <button type="button" aria-label="Back" onClick={back} className="grid h-11 w-11 place-items-center rounded-full"
            style={{ background: C.surface, border: `1px solid ${C.hair}` }}>
            <ArrowLeft size={20} aria-hidden />
          </button>
          <div>
            <Eyebrow align="left" style={{ color: "#806634", marginBottom: 3 }}>Your check-ins</Eyebrow>
            <h1 className="text-2xl" ref={heading} tabIndex={-1}>Insights</h1>
          </div>
        </header>
        {owner ? <InsightAccount key={owner} owner={owner} heading={heading} /> :
          <p role="status">Sign in to view your insights.</p>}
      </div>
    </div>
  );
}
