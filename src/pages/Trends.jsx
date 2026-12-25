import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { format, subMonths } from "date-fns";
import { Link, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_PAGE_CSS } from "@/components/brand/cleanTokens";
import { Chip, Eyebrow } from "@/components/brand/cleanKit";
import ContentActionBar from "@/components/common/ContentActionBar";
import HealthOverviewSection from "@/components/trends/HealthOverviewSection";
import AIHealthSummaryCard from "@/components/trends/AIHealthSummaryCard";
import { MetricCharts, OtherCharts } from "@/components/trends/TrendCharts";
import { METRICS, readTrendRows, recent, symptomCounts, verifyOwner } from "@/components/trends/trendData";

const sources = [
  ["CycleEvents", "cycle data"], ["DailyCheckins", "check-ins"], ["SymptomLogs", "symptoms"],
  ["HabitLogs", "habits"], ["Correlations", "saved patterns"],
];

export default function Trends() {
  const { user, isAuthenticated } = useAuth();
  const owner = isAuthenticated && user?.id;
  const location = useLocation();
  const navigate = useNavigate();
  const direct = location.state?.trendsDirect ?? location.key === "default";
  return (
    <div className="fw-clean fw-sheet-safe fw-trends min-h-screen" style={{ ...CLEAN_BG, color: C.ink }}>
      <style>{CLEAN_CSS + CLEAN_PAGE_CSS + `
        .fw-trends :is(button,a,summary,select){min-height:44px;min-width:44px;scroll-margin:16px 0 var(--fw-sheet-safe)}
        .fw-trends summary{align-content:center}
        .fw-trends a{display:inline-flex;align-items:center}
        .fw-trends :focus-visible{outline:3px solid ${C.crimson};outline-offset:3px}
        .fw-trends .fw-display{filter:none;font-size:clamp(36px, 10vw, 48px)}
        .fw-trends section{overflow-wrap:anywhere}
      `}</style>
      <div className="max-w-2xl mx-auto px-4 pt-12 space-y-5">
        <header className="flex items-center gap-3">
          <button type="button" aria-label="Back" className="rounded-full grid place-items-center"
            style={{ background: C.surface, border: "1px solid " + C.hair }}
            onClick={() => direct ? navigate("/Profile", { replace: true }) : navigate(-1)}>
            <ArrowLeft size={20} aria-hidden />
          </button>
          <div>
            <Eyebrow align="left" style={{ color: "#806634", marginBottom: 3 }}>Health</Eyebrow>
            <h1 className="fw-display">Trends</h1>
          </div>
        </header>
        {owner ? <TrendReport key={owner} owner={owner} direct={direct} /> : <p role="status">Sign in to view your trends.</p>}
      </div>
    </div>
  );
}

function TrendReport({ owner, direct }) {
  const location = useLocation();
  const navigate = useNavigate();
  const isReturn = useNavigationType() === "POP";
  const previous = location.state?.trendsReturn;
  const returning = useRef(isReturn && previous?.owner === owner ? previous : null);
  const [months, setMonths] = useState(returning.current?.months === 6 ? 6 : 3);
  const [source, setSource] = useState(returning.current?.source === "symptoms" ? "symptoms" : "checkins");
  const [selection, setSelection] = useState(returning.current?.metric || "cramps");
  const [attempt, setAttempt] = useState(0);
  const [records, setRecords] = useState(null);
  const [error, setError] = useState(false);
  const root = useRef(null);
  const metricRef = useRef(null);
  const retryRef = useRef(null);

  useEffect(() => {
    document.body.classList.add("fw-clean-page");
    return () => document.body.classList.remove("fw-clean-page");
  }, []);

  useEffect(() => {
    let active = true;
    setError(false);
    setRecords(null);
    async function load() {
      try {
        await verifyOwner(owner);
        if (!active) return;
        const now = new Date();
        const start = format(subMonths(now, 6), "yyyy-MM-dd");
        const end = format(now, "yyyy-MM-dd");
        const results = await Promise.allSettled(sources.map(([name]) => readTrendRows(name, owner, start, end)));
        if (!active) return;
        await verifyOwner(owner);
        if (!active) return;
        setRecords(Object.fromEntries(sources.map(([name], index) => [name, results[index].value ?? null])));
      } catch {
        if (active) setError(true);
      }
    }
    load();
    return () => { active = false; };
  }, [owner, attempt]);

  const cutoff = format(subMonths(new Date(), months), "yyyy-MM-dd");
  const { checkins, symptoms, habits, symptomTypes } = useMemo(() => {
    const checkins = recent(records?.DailyCheckins || [], cutoff);
    const symptoms = recent(records?.SymptomLogs || [], cutoff);
    const habits = recent(records?.HabitLogs || [], cutoff);
    const symptomTypes = symptomCounts(symptoms).map(([name]) => [name, name.replace(/_/g, " ")]);
    return { checkins, symptoms, habits, symptomTypes };
  }, [records, cutoff]);
  const failed = records ? sources.filter(([name]) => !records[name]).map(([, label]) => label) : [];
  const showingSymptoms = source === "symptoms" && symptomTypes.length > 0;
  const choices = showingSymptoms ? symptomTypes : METRICS;
  const [metric, title] = choices.find(([name]) => name === selection) || choices[0];
  const available = showingSymptoms ? records?.SymptomLogs : records?.DailyCheckins;

  useLayoutEffect(() => {
    if (error) retryRef.current?.focus();
    if (!records) return;
    const entry = returning.current;
    if (!entry) {
      if (attempt) (retryRef.current || metricRef.current)?.focus({ preventScroll: true });
      return;
    }
    const frame = requestAnimationFrame(() => {
      returning.current = null;
      if (document.activeElement !== document.body) return;
      const target = Array.from(root.current?.querySelectorAll("a") || []).find(link => link.getAttribute("href") === entry.href);
      (target || metricRef.current)?.focus({ preventScroll: true });
      if (target && window.scrollY !== entry.scroll) window.scrollTo(0, entry.scroll);
    });
    return () => cancelAnimationFrame(frame);
  }, [records, error, attempt]);

  function remember(event) {
    const link = event.target.closest("a");
    if (!link || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || link.target) return;
    navigate(location.pathname + location.search, {
      replace: true,
      preventScrollReset: true,
      state: { ...location.state, trendsDirect: direct, trendsReturn: {
        owner, months, source, metric, href: link.getAttribute("href"), scroll: window.scrollY,
      } },
    });
  }

  const retry = (
    <button ref={retryRef} type="button" className="rounded-full px-4 font-semibold"
      style={{ background: C.ink, color: C.surface }} onClick={() => setAttempt(n => n + 1)}>Try again</button>
  );
  if (error) return <div role="alert" className="space-y-3"><p>We couldn’t verify your account. Try again.</p>{retry}</div>;
  if (!records) return <p role="status">Opening your trends…</p>;

  return (
    <div ref={root} onClickCapture={remember} className="space-y-5">
      <div role="group" aria-label="Time range" className="flex gap-2">
        {[3, 6].map(m => <Chip key={m} on={m === months} onClick={() => setMonths(m)}
          style={{ fontSize: 14, padding: "0 16px" }}>{m} months</Chip>)}
      </div>
      {failed.length > 0 && <div role="alert" className="space-y-3">
        <p>We couldn’t load {failed.join(", ")}. Available readings are shown below.</p>{retry}
      </div>}
      <HealthOverviewSection checkins={checkins} symptomLogs={symptoms} habitLogs={habits} cutoffDate={cutoff} timeRange={months} />
      <AIHealthSummaryCard timeRange={months} checkins={checkins} symptomLogs={symptoms} habitLogs={habits}
        cutoffDate={cutoff} unavailable={!records.DailyCheckins || !records.SymptomLogs || !records.HabitLogs} />
      <ContentActionBar label="What now" reflect={{ seed: "A pattern I noticed in myself lately — ", type: "reflection" }}
        belong="Others in your season" jess="my health trends" />
      <section className="space-y-3" aria-label="Explore readings">
        <div className="flex flex-wrap gap-2">
          <Chip on={!showingSymptoms} onClick={() => { setSource("checkins"); setSelection("cramps"); }}
            style={{ fontSize: 14 }}>Check-ins</Chip>
          <button type="button" aria-pressed={showingSymptoms} disabled={!symptomTypes.length}
            onClick={() => { setSource("symptoms"); setSelection(symptomTypes[0][0]); }}
            className="rounded-full px-3 text-sm font-semibold disabled:opacity-60"
            style={{ background: showingSymptoms ? C.ink : C.surface, color: showingSymptoms ? C.surface : C.ink, border: "1px solid " + C.hair }}>
            Symptom logs
          </button>
        </div>
        <label className="flex flex-col gap-1 text-sm font-semibold">
          Select metric
          <select ref={metricRef} value={metric} onChange={event => setSelection(event.target.value)}
            className="rounded-xl px-3 w-full" style={{ background: C.surface, border: "1px solid " + C.hair }}>
            {choices.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
      </section>
      {available && <MetricCharts key={JSON.stringify([source, metric, months])} events={records.CycleEvents}
        checkins={checkins} symptoms={symptoms} source={showingSymptoms ? "symptoms" : "checkins"} metric={metric} title={title} />}
      <OtherCharts key={months} checkins={checkins} habits={habits} correlations={records.Correlations || []} />
      <section className="flex items-center gap-3 justify-between rounded-[20px] p-4" style={{ background: C.surface }}>
        <div>
          <h2 className="text-lg">Skin &amp; hair trends</h2>
          <p className="text-sm" style={{ color: C.slate }}>Breakout patterns and shedding by phase.</p>
        </div>
        <Link className="rounded-full px-4 text-sm font-semibold" to="/SkinHairLegacy"
          state={{ lifestyleSource: "/Trends" }} aria-label="View skin and hair trends"
          style={{ background: C.ink, color: C.surface }}>View</Link>
      </section>
    </div>
  );
}
