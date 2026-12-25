import { useState, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useAuth } from "@/lib/AuthContext";
import { C, CLEAN_BG, CLEAN_CSS } from "@/components/brand/cleanTokens";
import { openPulseLog, pulseView } from "@/components/pulse/pulseLinks";
import { loadPulse } from "@/components/pulse/pulseData";
import { groupPhases, habitRates, readings, validDate } from "@/components/trends/trendData";
import { pickProfile } from "@/utils/userProfile";

import { subMonths, parseISO, format } from "date-fns";
import {
  BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, LineChart, Line,
} from "recharts";
import { ChevronLeft, ChevronRight, Activity } from "lucide-react";
import { Link, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import HealthOverviewSection from "../components/trends/HealthOverviewSection";
import AIHealthSummaryCard from "../components/trends/AIHealthSummaryCard";
import PredictiveAnalysisCard from "../components/trends/PredictiveAnalysisCard";
import ContentActionBar from "@/components/common/ContentActionBar";
import PeriodCountdownCard from "../components/pulse/PeriodCountdownCard";
import PatternInsightCards from "../components/pulse/PatternInsightCards";
import ConditionPulseCards from "../components/conditions/ConditionPulseCards";
import WearableWeekCard from "../components/pulse/WearableWeekCard";

const PHASES = [
  { key: "Menstrual",  label: "Menstrual",  color: "#0B0805", days: "Days 1–5"  },
  { key: "Follicular", label: "Follicular", color: "#4A4030", days: "Days 6–13" },
  { key: "Ovulatory",  label: "Ovulatory",  color: "#6B5D4A", days: "Days 14–16"},
  { key: "Luteal",     label: "Luteal",     color: "#8C7B66", days: "Days 17+"  },
];

const CHECKIN_METRICS = [
  { id: "cramps",            label: "Cramps",             color: "#0B0805" },
  { id: "mood",              label: "Mood",               color: "#2E261B" },
  { id: "energy",            label: "Energy",             color: "#4A4030" },
  { id: "stress",            label: "Stress",             color: "#6B5D4A" },
  { id: "bloating",          label: "Bloating",           color: "#756450" },
  { id: "headache",          label: "Headache",           color: "#B3A48E" },
  { id: "breast_tenderness", label: "Breast Tenderness",  color: "#5A4C3A" },
  { id: "sleep_quality",     label: "Sleep Quality",      color: "#8C7B66" },
  { id: "pain",              label: "Pain",               color: "#1A140D" },
];

function renderInlineMarkdown(line) {
  const parts = line.split(/(\*\*.*?\*\*)/g);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    return <span key={index}>{part}</span>;
  });
}

function MarkdownBlock({ text }) {
  const lines = String(text || "").split("\n").filter(Boolean);
  return (
    <div className="space-y-3">
      {lines.map((line, index) => {
        if (line.startsWith("## ")) {
          return <p key={index} className="text-base font-bold" style={{ color: "var(--plum)", }}>{line.replace(/^##\s*/, "")}</p>;
        }
        if (line.startsWith("# ")) {
          return <p key={index} className="text-sm font-semibold" style={{ color: "var(--plum)", }}>{line.replace(/^#\s*/, "")}</p>;
        }
        return <p key={index} className="text-sm leading-relaxed" style={{ color: "var(--mauve)", }}>{renderInlineMarkdown(line)}</p>;
      })}
    </div>
  );
}

export default function Pulse() {
  const { user, isAuthenticated } = useAuth();
  if (!isAuthenticated || !user?.id) return <p role="status">Sign in to see your Pulse.</p>;
  return <PulseHub key={user.id} user={user} />;
}

function PulseHub({ user }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    loadPulse(user.id, 12).then(snapshot => {
      if (active) setData(snapshot);
    }).catch(() => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [user.id, attempt]);

  function retry() {
    setError(false);
    setData(null);
    setAttempt(n => n + 1);
  }

  return (
    <div className="fw-clean fw-sheet-safe fw-pulse-hub min-h-screen" style={{ ...CLEAN_BG, color: C.ink }}>
      <style>{CLEAN_CSS + `
        .fw-pulse-hub {
          --ivory: ${C.ground};
          --ivory-dark: ${C.sunk};
          --surface: ${C.surface};
          --border: ${C.hair};
          --border-subtle: ${C.hair};
          --plum: ${C.ink};
          --mauve: ${C.slate};
          --rose-dust: ${C.crimson};
          --rose-dust-subtle: #fcf0ef;
          --sage: #486849;
          --sage-subtle: #eff5ee;
          overflow-wrap: anywhere;
        }
        .fw-pulse-hub :is(button,a){min-height:44px;min-width:44px;scroll-margin:16px 0 var(--fw-sheet-safe)}
        .fw-pulse-hub a{align-items:center}
        .fw-pulse-hub :focus-visible{outline:3px solid ${C.crimson};outline-offset:3px}
        .fw-pulse-hub .fw-display{filter:none;font-size:clamp(36px,10vw,48px)}
        .fw-pulse-hub .recharts-wrapper{max-width:100%}
        @media print { .no-print { display: none !important; } body { background: white; } }
      `}</style>
      <div className="max-w-3xl mx-auto px-4 pb-28">
        {error && <p className="pt-12" role="alert">We couldn’t verify your account. <button onClick={retry}>Try again</button></p>}
        {!data && !error && <p className="pt-12" role="status">Opening your Pulse…</p>}
        {data && <PulseDetails user={user} data={data} retry={retry} />}
      </div>
    </div>
  );
}

function PulseDetails({ user, data, retry }) {
  const location = useLocation();
  const navigate = useNavigate();
  const isReturn = useNavigationType() === "POP";
  const previous = location.state?.pulseHubReturn;
  const returning = useRef(isReturn && previous?.owner === user.id ? previous : null);
  const root = useRef(null);
  const view = useRef(pulseView(location.search, location.hash));
  const metrics = useRef(null);
  const [timeRange, setTimeRange] = useState(returning.current?.months === 6 ? 6 : 3);
  const [dataSource, setDataSource] = useState(returning.current?.source === "symptoms" ? "symptoms" : "checkins");
  const [selection, setSelectedMetric] = useState(returning.current?.metric || view.current?.metric || "cramps");
  const [weekIndex, setWeeklyIndex] = useState(() => Math.max(0,
    data.weekly?.findIndex(row => row.id === returning.current?.weekId) ?? 0));

  const failed = Object.values(data).includes(null);
  const profile = pickProfile(data.profiles);
  const weeklyItems = data.weekly || [];
  const weeklyIndex = Math.min(weekIndex, weeklyItems.length - 1);
  const checkins = data.checkins || [];
  const cycleEvents = data.events || [];
  const symptomLogs = data.symptoms || [];
  const habitLogs = data.habits || [];
  const weekCheckins = useMemo(() => checkins.filter(row => row.date >= data.week), [checkins, data.week]);
  const weekStats = {
    journalCount: data.journals,
    mealCount: data.meals,
    habitCount: habitLogs.filter(row => row.date >= data.week && (row.completed === true || row.is_completed === true)).length,
  };
  const symptomTypes = useMemo(() => [...new Set(symptomLogs.map(row => row.symptom_type)
    .filter(value => typeof value === "string" && value.trim()))], [symptomLogs]);
  const showSymptoms = dataSource === "symptoms" && symptomTypes.length > 0;
  const selectedMetric = showSymptoms
    ? (symptomTypes.includes(selection) ? selection : symptomTypes[0])
    : (CHECKIN_METRICS.some(metric => metric.id === selection) ? selection : "cramps");
  const cutoffDate = format(subMonths(new Date(), timeRange), "yyyy-MM-dd");
  const { phaseData, timeSeriesData, hasCycleData } = useMemo(() => {
    const rows = showSymptoms ? symptomLogs : checkins;
    const series = readings(rows.filter(row => row.date >= cutoffDate),
      showSymptoms ? "severity" : selectedMetric, showSymptoms ? selectedMetric : undefined);
    const { groups, hasStarts } = groupPhases(series, cycleEvents);
    return {
      hasCycleData: hasStarts,
      phaseData: groups.map(group => ({ phase: group.label, avg: group.average || 0, count: group.count, color: group.color })),
      timeSeriesData: series.map(row => ({ label: format(parseISO(row.date), "MMM d"), value: row.value })),
    };
  }, [checkins, symptomLogs, cycleEvents, cutoffDate, selectedMetric, showSymptoms]);
  const habitData = useMemo(() => habitRates(habitLogs.filter(row => row.date >= cutoffDate)), [habitLogs, cutoffDate]);
  const sleepData = useMemo(() => checkins.filter(row => row.date >= cutoffDate &&
    Number.isFinite(row.sleep_quality) && Number.isFinite(row.mood))
    .slice(-30).map(row => ({ label: format(parseISO(row.date), "MMM d"), sleep: row.sleep_quality, mood: row.mood, energy: row.energy })),
  [checkins, cutoffDate]);
  const hasPhaseData = phaseData.some((d) => d.count > 0);

  const currentMetricMeta = CHECKIN_METRICS.find((m) => m.id === selectedMetric);
  const currentLabel = !showSymptoms
    ? (currentMetricMeta?.label || selectedMetric)
    : (selectedMetric?.replace(/_/g, " ") || "");
  const currentColor = !showSymptoms ? (currentMetricMeta?.color || "#2E261B") : "#2E261B";

  const patternInsight = (() => {
    if (!hasPhaseData) return null;
    const withData = phaseData.filter((d) => d.count > 0);
    if (withData.length < 2) return null;
    const highest = [...withData].sort((a, b) => b.avg - a.avg)[0];
    const lowest  = [...withData].sort((a, b) => a.avg - b.avg)[0];
    if (highest === lowest) return null;
    return highest.avg === lowest.avg ? null : { highest, lowest };
  })();

  const currentWeeklyItem = weeklyItems[weeklyIndex] || null;

  const weeklyPeriodLabel = useMemo(() => {
    if (!validDate(currentWeeklyItem?.week_start)) return "";
    if (currentWeeklyItem.summary_type === 'monthly') {
      return format(parseISO(currentWeeklyItem.week_start), 'MMMM yyyy');
    }
    const start = parseISO(currentWeeklyItem.week_start);
    const end = validDate(currentWeeklyItem.week_end) ? parseISO(currentWeeklyItem.week_end) : null;
    return end
      ? `Week of ${format(start, "MMM dd")} \u2013 ${format(end, "MMM dd")}`
      : `Week of ${format(start, "MMM dd")}`;
  }, [currentWeeklyItem]);

  const skinMode = useMemo(() => {
    const logs = weekCheckins.filter(c => c.skin_condition);
    if (!logs.length) return null;
    return Object.entries(
      logs.reduce((acc, c) => {
        acc[c.skin_condition] = (acc[c.skin_condition] || 0) + 1;
        return acc;
      }, {})
    ).sort((a, b) => b[1] - a[1])[0][0];
  }, [weekCheckins]);

  const hairMode = useMemo(() => {
    const logs = weekCheckins.filter(c => c.hair_shedding);
    if (!logs.length) return null;
    return Object.entries(
      logs.reduce((acc, c) => {
        acc[c.hair_shedding] = (acc[c.hair_shedding] || 0) + 1;
        return acc;
      }, {})
    ).sort((a, b) => b[1] - a[1])[0][0];
  }, [weekCheckins]);

  function remember(event) {
    const link = event.target.closest("a");
    if (!link || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || link.target) return;
    navigate(location.pathname + location.search + location.hash, {
      replace: true, preventScrollReset: true,
      state: { ...location.state, pulseHubReturn: {
        owner: user.id, months: timeRange, source: dataSource, metric: selectedMetric,
        weekId: currentWeeklyItem?.id, link: link.dataset.pulseTrigger || link.getAttribute("href"),
        scroll: window.scrollY, rail: metrics.current?.scrollLeft,
      } },
    });
  }

  useLayoutEffect(() => {
    const entry = returning.current;
    if (!entry && !view.current) return;
    const frame = requestAnimationFrame(() => {
      returning.current = null;
      if (document.activeElement !== document.body) return;
      if (!entry) {
        const section = root.current.querySelector("[data-pulse-board='" + view.current.board + "']");
        section?.focus({ preventScroll: true });
        section?.scrollIntoView?.({ block: "start" });
        if (view.current.metric) {
          metrics.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        }
        return;
      }
      if (metrics.current && Number.isFinite(entry.rail)) metrics.current.scrollLeft = entry.rail;
      const target = Array.from(root.current.querySelectorAll("a"))
        .find(link => (link.dataset.pulseTrigger || link.getAttribute("href")) === entry.link);
      target?.focus({ preventScroll: true });
      if (target && Number.isFinite(entry.scroll) && window.scrollY !== entry.scroll) window.scrollTo(0, entry.scroll);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div ref={root} onClickCapture={remember}>
        {failed && <div className="pt-8" role="alert">Some Pulse details couldn’t load. <button onClick={retry}>Try again</button></div>}

        {/* Page header */}
        <div style={{ paddingTop: "32px", paddingBottom: "8px", display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
          <div>
            <p style={{
              fontSize: "0.6rem", fontWeight: 700, textTransform: "uppercase",
              letterSpacing: "0.14em", color: "var(--mauve)",
              }}>
              Your health intelligence
            </p>
            <h1 className="fw-display" style={{
              lineHeight: 1.1, marginTop: "4px"
            }}>
              Pulse
            </h1>
          </div>
          <button
            onClick={() => window.print()}
            className="no-print"
            style={{
              border: "1px solid var(--border)", background: "var(--surface)",
              color: "var(--plum)", borderRadius: "9999px", padding: "7px 14px",
              fontSize: "12px", fontWeight: 500, cursor: "pointer", flexShrink: 0,
            }}
          >
            Export PDF
          </button>
        </div>

        {/* ── EMPTY STATE (< 3 checkins) ── */}
        {data.checkins && checkins.length < 3 && (
          <div style={{ marginTop: 32, backgroundColor: "var(--surface)", border: "1px solid var(--border)", borderRadius: 24, padding: "36px 24px", textAlign: "center", boxShadow: "var(--shadow-sm)" }}>
            <div style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: "var(--rose-dust-subtle)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 14px" }}><Activity style={{ width: 22, height: 22, color: "var(--rose-dust)" }} /></div>
            <h3 style={{ fontSize: 20, fontWeight: 700, color: "var(--plum)", marginBottom: 8 }}>Check in daily to unlock insights</h3>
            <p style={{ fontSize: 14, color: "var(--mauve)", lineHeight: 1.6, marginBottom: 20 }}>After a few check-ins, you'll see patterns in your mood, energy and sleep</p>
            <button onClick={openPulseLog} style={{ backgroundColor: "var(--plum)", color: "white", borderRadius: 9999, padding: "12px 28px", fontSize: 14, fontWeight: 600, textDecoration: "none", display: "inline-block" }}>
              Log today
            </button>
          </div>
        )}

        {/* ── PERIOD COUNTDOWN ── */}
        {profile && (
          <div style={{ marginTop: "24px" }}>
            <PeriodCountdownCard profile={profile} />
          </div>
        )}

        {/* ── PREDICTIVE ANALYSIS ── */}
        {data.profiles && data.checkins && (
          <div style={{ marginTop: "16px" }}>
            <PredictiveAnalysisCard profile={profile} checkins={checkins} />
          </div>
        )}

        {/* ── AI PATTERN CARDS ── */}
        <div data-pulse-board="1" tabIndex={-1}>
          <div style={{ marginTop: "24px" }}>
            <PatternInsightCards userId={user.id} />
          </div>

          {/* ── CONDITION-SPECIFIC INSIGHTS ── */}
          {profile && data.events && data.symptoms && (
            <div style={{ marginTop: "16px" }}>
              <ConditionPulseCards
                userId={user.id}
                profile={profile}
                symptomLogs={symptomLogs}
                cycleEvents={cycleEvents}
              />
            </div>
          )}

          {/* ── WEARABLE METRICS ── */}
          <div style={{ marginTop: "16px" }}>
            <WearableWeekCard userId={user.id} />
          </div>

        </div>

        {/* ── THIS WEEK ── */}
        <div data-pulse-board="0" tabIndex={-1} style={{ marginTop: "32px", marginBottom: "14px" }}>
          <p style={{
            fontSize: "0.55rem", fontWeight: 700, textTransform: "uppercase",
            letterSpacing: "0.14em", color: "var(--rose-dust)",
            }}>This week</p>
          <p style={{
            fontSize: "18px", fontWeight: 700, color: "var(--plum)",
            marginTop: "3px"
          }}>Weekly summary</p>
        </div>

        {!data.weekly ? <p role="status">Weekly summaries are unavailable.</p> : weeklyItems.length === 0 ? (
          <div style={{
            backgroundColor: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "20px", padding: "20px",
            boxShadow: "var(--shadow-sm)"
          }}>
            <p style={{ fontSize: "13px", lineHeight: 1.6,
                        color: "var(--mauve)", }}>
              Your first weekly summary will appear here automatically every Sunday.
              Keep logging check-ins to build your personal health picture.
            </p>
          </div>
        ) : (
          <div style={{
            backgroundColor: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "24px", padding: "20px",
            boxShadow: "var(--shadow-sm)"
          }}>
            {/* Navigator */}
            <div className="flex items-center justify-between" style={{ marginBottom: "16px" }}>
              <button
                aria-label="Newer summary"
                onClick={() => setWeeklyIndex(i => Math.max(0, i - 1))}
                disabled={weeklyIndex === 0}
                style={{
                  width: "34px", height: "34px", borderRadius: "9999px",
                  backgroundColor: "var(--ivory-dark)", color: "var(--plum)",
                  border: "none", cursor: "pointer", display: "flex",
                  alignItems: "center", justifyContent: "center",
                  opacity: weeklyIndex === 0 ? 0.3 : 1,
                }}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div aria-live="polite" style={{ textAlign: "center" }}>
                {currentWeeklyItem?.summary_type === 'monthly' && (
                  <div style={{ marginBottom: 4 }}>
                    <span style={{ backgroundColor: "var(--sage-subtle)", color: "var(--sage)", borderRadius: 9999, padding: "3px 10px", fontSize: 10, fontWeight: 600, }}>Monthly summary</span>
                  </div>
                )}
                <p style={{
                  fontSize: currentWeeklyItem?.summary_type === 'monthly' ? "18px" : "13px",
                  fontWeight: 600,
                  color: "var(--plum)",
                  fontFamily: currentWeeklyItem?.summary_type === 'monthly' ? "'Fraunces', serif" : "'Inter', sans-serif",
                }}>{weeklyPeriodLabel}</p>
              </div>
              <button
                aria-label="Older summary"
                onClick={() => setWeeklyIndex(i => Math.min(weeklyItems.length - 1, i + 1))}
                disabled={weeklyIndex >= weeklyItems.length - 1}
                style={{
                  width: "34px", height: "34px", borderRadius: "9999px",
                  backgroundColor: "var(--ivory-dark)", color: "var(--plum)",
                  border: "none", cursor: "pointer", display: "flex",
                  alignItems: "center", justifyContent: "center",
                  opacity: weeklyIndex >= weeklyItems.length - 1 ? 0.3 : 1,
                }}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* AI text */}
            <div style={{
              maxHeight: "52vh", overflowY: "auto",
              borderRadius: "18px", padding: "16px",
              backgroundColor: "var(--ivory)",
              border: "1px solid var(--border-subtle)"
            }}>
              <MarkdownBlock text={currentWeeklyItem.insight_text || currentWeeklyItem.ai_summary} />
            </div>

            {/* This week at a glance */}
            {(skinMode || hairMode || weekStats.journalCount > 0 || weekStats.habitCount > 0 || weekStats.mealCount > 0) && (
              <div style={{
                borderTop: "1px solid var(--border)",
                marginTop: "16px", paddingTop: "16px"
              }}>
                <p style={{
                  fontSize: "0.55rem", fontWeight: 700,
                  textTransform: "uppercase", letterSpacing: "0.14em",
                  color: "var(--mauve)", marginBottom: "10px"
                }}>This week at a glance</p>
                <div className="flex gap-3 flex-wrap">
                  {skinMode && (
                    <div style={{ backgroundColor: "var(--rose-dust-subtle)", borderRadius: "12px", padding: "10px 14px" }}>
                      <p style={{ fontSize: "10px", color: "var(--rose-dust)", fontWeight: 700, letterSpacing: "0.1em", }}>SKIN</p>
                      <p style={{ fontSize: "14px", color: "var(--plum)", fontWeight: 700, marginTop: "2px" }}>{skinMode}</p>
                      <p style={{ fontSize: "10px", color: "var(--mauve)", }}>most logged</p>
                    </div>
                  )}
                  {hairMode && (
                    <div style={{ backgroundColor: "var(--sage-subtle)", borderRadius: "12px", padding: "10px 14px" }}>
                      <p style={{ fontSize: "10px", color: "var(--sage)", fontWeight: 700, letterSpacing: "0.1em", }}>HAIR SHEDDING</p>
                      <p style={{ fontSize: "14px", color: "var(--plum)", fontWeight: 700, marginTop: "2px" }}>{hairMode}</p>
                      <p style={{ fontSize: "10px", color: "var(--mauve)", }}>most logged</p>
                    </div>
                  )}
                  {weekStats.journalCount > 0 && (
                    <div style={{ backgroundColor: "var(--ivory-dark)", borderRadius: "12px", padding: "10px 14px" }}>
                      <p style={{ fontSize: "10px", color: "var(--mauve)", fontWeight: 700, letterSpacing: "0.1em", }}>JOURNAL</p>
                      <p style={{ fontSize: "20px", color: "var(--plum)", fontWeight: 700, marginTop: "2px" }}>{weekStats.journalCount}</p>
                      <p style={{ fontSize: "10px", color: "var(--mauve)", }}>entries</p>
                    </div>
                  )}
                  {weekStats.habitCount > 0 && (
                    <div style={{ backgroundColor: "var(--ivory-dark)", borderRadius: "12px", padding: "10px 14px" }}>
                      <p style={{ fontSize: "10px", color: "var(--mauve)", fontWeight: 700, letterSpacing: "0.1em", }}>HABITS</p>
                      <p style={{ fontSize: "20px", color: "var(--plum)", fontWeight: 700, marginTop: "2px" }}>{weekStats.habitCount}</p>
                      <p style={{ fontSize: "10px", color: "var(--mauve)", }}>completed</p>
                    </div>
                  )}
                  {weekStats.mealCount > 0 && (
                    <div style={{ backgroundColor: "var(--ivory-dark)", borderRadius: "12px", padding: "10px 14px" }}>
                      <p style={{ fontSize: "10px", color: "var(--mauve)", fontWeight: 700, letterSpacing: "0.1em", }}>MEALS</p>
                      <p style={{ fontSize: "20px", color: "var(--plum)", fontWeight: 700, marginTop: "2px" }}>{weekStats.mealCount}</p>
                      <p style={{ fontSize: "10px", color: "var(--mauve)", }}>logged</p>
                    </div>
                  )}
                  <Link
                    to="/SkinHairLegacy" state={{ lifestyleSource: "/PulseHub" }}
                    style={{ backgroundColor: "var(--ivory-dark)", borderRadius: "12px", padding: "10px 14px", display: "flex", alignItems: "center", textDecoration: "none" }}
                  >
                    <p style={{ fontSize: "12px", fontWeight: 600, color: "var(--plum)", }}>Full skin & hair trends</p>
                  </Link>
                </div>
              </div>
            )}

            <p style={{ fontSize: "11px", color: "var(--mauve)", marginTop: "14px", }}>
              Generated automatically every Sunday
            </p>
          </div>
        )}

        {/* Smart suggestions */}
        {currentWeeklyItem?.ai_suggestion && (
          <div style={{
            backgroundColor: "var(--surface)", border: "1px solid var(--border)",
            borderRadius: "20px", padding: "20px", marginBottom: "20px",
            boxShadow: "var(--shadow-sm)"
          }}>
            <p style={{ fontSize: "16px", fontWeight: 600, color: "var(--plum)", marginBottom: "10px" }}>This week, try</p>
            <p style={{ fontSize: "14px", color: "var(--plum)", lineHeight: 1.6, marginBottom: "14px" }}>{currentWeeklyItem.ai_suggestion}</p>
            <div className="flex flex-wrap gap-2">
              {[
                { label: "Find a book",      href: "/Lifestyle?section=books" },
                { label: "Browse lifestyle", href: "/Lifestyle" },
              ].map(chip => (
                <Link key={chip.label} to={chip.href} className="inline-flex" style={{
                  backgroundColor: "var(--rose-dust-subtle)", color: "var(--rose-dust)",
                  borderRadius: "9999px", padding: "6px 14px", fontSize: "11px", fontWeight: 600,
                  textDecoration: "none",
                }}>{chip.label}</Link>
              ))}
              <button onClick={openPulseLog} style={{
                background: "var(--rose-dust-subtle)", color: "var(--rose-dust)",
                borderRadius: "9999px", padding: "6px 14px", fontSize: "11px", fontWeight: 600,
              }}>Log today</button>
            </div>
          </div>
        )}

        {/* Section divider */}
        <div style={{ borderTop: "1px solid var(--border-subtle)", margin: "36px 0 32px" }} />

        {/* ── OVER TIME ── */}
        <div data-pulse-board="2" tabIndex={-1} style={{ marginBottom: "18px" }}>
          <p style={{
            fontSize: "0.55rem", fontWeight: 700, textTransform: "uppercase",
            letterSpacing: "0.14em", color: "var(--rose-dust)",
            }}>Over time</p>
          <p style={{
            fontSize: "18px", fontWeight: 700, color: "var(--plum)",
            marginTop: "3px"
          }}>Your patterns</p>
        </div>

        {/* Time range pills */}
        <div className="flex gap-2" style={{ marginBottom: "16px" }}>
          {[3, 6].map((m) => (
            <button
              key={m}
              aria-pressed={timeRange === m}
              onClick={() => setTimeRange(m)}
              style={{
                backgroundColor: timeRange === m ? "var(--plum)" : "var(--surface)",
                color: timeRange === m ? "white" : "var(--mauve)",
                border: timeRange === m ? "none" : "1px solid var(--border)",
                borderRadius: "9999px", padding: "7px 16px",
                fontSize: "12px", fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {m} months
            </button>
          ))}
        </div>

        {data.checkins && data.symptoms && data.habits && <HealthOverviewSection
          checkins={checkins}
          symptomLogs={symptomLogs}
          habitLogs={habitLogs}
          cutoffDate={cutoffDate}
          timeRange={timeRange}
        />}

        <AIHealthSummaryCard
          unavailable={failed}
          timeRange={timeRange}
          checkins={checkins}
          symptomLogs={symptomLogs}
          habitLogs={habitLogs}
          cutoffDate={cutoffDate}
        />

        {/* Connectivity — reflect privately + a count-free belonging door (never your numbers) */}
        <ContentActionBar
          label="What now"
          reflect={{ seed: "A pattern I noticed in myself lately — ", type: "reflection" }}
          belong="Others in your season"
          jess="my health patterns lately"
        />

        {/* Data source toggle */}
        <div className="flex gap-1 mb-4" style={{
          borderRadius: "16px", padding: "4px",
          backgroundColor: "var(--surface)", border: "1px solid var(--border)"
        }}>
          <button
            aria-pressed={!showSymptoms}
            onClick={() => { setDataSource("checkins"); setSelectedMetric("cramps"); }}
            style={{
              flex: 1, padding: "8px", borderRadius: "12px",
              fontSize: "12px", fontWeight: 600, border: "none", cursor: "pointer",
              backgroundColor: !showSymptoms ? "var(--plum)" : "transparent",
              color: !showSymptoms ? "white" : "var(--mauve)",
              }}
          >
            Daily Check-ins
          </button>
          <button
            aria-pressed={showSymptoms}
            onClick={() => { setDataSource("symptoms"); setSelectedMetric(symptomTypes[0] || ""); }}
            disabled={symptomTypes.length === 0}
            style={{
              flex: 1, padding: "8px", borderRadius: "12px",
              fontSize: "12px", fontWeight: 600, border: "none", cursor: "pointer",
              backgroundColor: showSymptoms ? "var(--plum)" : "transparent",
              color: showSymptoms ? "white" : "var(--mauve)",
              }}
          >
            Symptom Logs
          </button>
        </div>

        {/* Metric chips */}
        <div className="mb-5">
          <p style={{ fontSize: "12px", color: "var(--mauve)", marginBottom: "8px", }}>Select metric</p>
          <div ref={metrics} className="flex gap-2 overflow-x-auto py-1">
            {(!showSymptoms ? CHECKIN_METRICS : symptomTypes.map((t) => ({ id: t, label: t.replace(/_/g, " "), color: "#2E261B" }))).map((m) => (
              <button
                key={m.id}
                aria-pressed={selectedMetric === m.id}
                onClick={() => setSelectedMetric(m.id)}
                style={{
                  flexShrink: 0, borderRadius: "9999px", padding: "6px 12px",
                  fontSize: "11px", fontWeight: 600, whiteSpace: "nowrap",
                  border: "none", cursor: "pointer", textTransform: "capitalize",
                  backgroundColor: selectedMetric === m.id ? C.ink : "var(--ivory-dark)",
                  color: selectedMetric === m.id ? "white" : "var(--mauve)",
                  }}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* No cycle data */}
        {data.events && !hasCycleData && (
          <div style={{
            backgroundColor: "var(--surface)", border: "1px solid var(--border)",
            borderRadius: "20px", padding: "20px", marginBottom: "16px",
            boxShadow: "var(--shadow-sm)", textAlign: "center"
          }}>
            <p style={{ fontSize: "14px", fontWeight: 500, color: "var(--plum)", marginBottom: "4px", }}>No cycle data yet</p>
            <button className="underline" onClick={openPulseLog}>Log your period to see phase patterns</button>
          </div>
        )}

        {/* Phase bar chart */}
        {hasCycleData && (
          <div style={{
            backgroundColor: "var(--surface)", border: "1px solid var(--border)",
            borderRadius: "20px", padding: "16px", marginBottom: "16px",
            boxShadow: "var(--shadow-sm)"
          }}>
            <h3 style={{ fontSize: "14px", fontWeight: 700, color: "var(--plum)", marginBottom: "2px", textTransform: "capitalize", }}>{currentLabel} by Cycle Phase</h3>
            <p style={{ fontSize: "12px", color: "var(--mauve)", marginBottom: "16px", }}>Average score — last {timeRange} months</p>
            {hasPhaseData ? (
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={phaseData} margin={{ top: 5, right: 5, left: -20, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0e4e8" />
                  <XAxis dataKey="phase" tick={{ fontSize: 11, fill: "#9B8B7A" }} />
                  <YAxis tick={{ fontSize: 11, fill: "#9B8B7A" }} domain={[0, 10]} />
                  <Tooltip
                    formatter={(val) => [val, currentLabel]}
                    contentStyle={{ borderRadius: "12px", border: "1px solid #D8CFBC", fontSize: 12 }}
                  />
                  <Bar isAnimationActive={false} dataKey="avg" radius={[6, 6, 0, 0]}>
                    {phaseData.map((entry, i) => (
                      <Cell key={i} fill={PHASES[i].color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex items-center justify-center h-40" style={{ color: "var(--mauve)" }}>
                <p style={{ fontSize: "14px", textAlign: "center", }}>Not enough data yet —<br />keep logging daily!</p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-1 mt-3">
              {PHASES.map((p) => (
                <div key={p.key} className="flex items-center gap-1.5">
                  <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: p.color }} />
                  <span style={{ fontSize: "10px", color: "var(--mauve)", }}>{p.label} <span style={{ color: "var(--border)" }}>({p.days})</span></span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Pattern insight */}
        {patternInsight && (
          <div style={{
            backgroundColor: "var(--rose-dust-subtle)", border: "1px solid var(--rose-dust-light)",
            borderRadius: "20px", padding: "16px", marginBottom: "16px",
            borderLeft: `4px solid ${PHASES.find((p) => p.key === patternInsight.highest.phase)?.color}`
          }}>
            <p style={{ fontSize: "10px", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--rose-dust)", marginBottom: "6px", }}>Pattern Insight</p>
            <p style={{ fontSize: "14px", color: "var(--plum)", lineHeight: 1.6, }}>
              Your <strong style={{ textTransform: "capitalize" }}>{currentLabel}</strong> tends to peak during the{" "}
              <strong style={{ color: PHASES.find((p) => p.key === patternInsight.highest.phase)?.color }}>
                {patternInsight.highest.phase}
              </strong>{" "}
              phase (avg {patternInsight.highest.avg}) and is lowest in the{" "}
              <strong style={{ color: PHASES.find((p) => p.key === patternInsight.lowest.phase)?.color }}>
                {patternInsight.lowest.phase}
              </strong>{" "}
              phase (avg {patternInsight.lowest.avg}).
            </p>
          </div>
        )}

        {/* Time series line chart */}
        {timeSeriesData.length > 1 && (
          <div style={{
            backgroundColor: "var(--surface)", border: "1px solid var(--border)",
            borderRadius: "20px", padding: "16px", marginBottom: "16px",
            boxShadow: "var(--shadow-sm)"
          }}>
            <h3 style={{ fontSize: "14px", fontWeight: 700, color: "var(--plum)", marginBottom: "2px", textTransform: "capitalize", }}>{currentLabel} over time</h3>
            <p style={{ fontSize: "12px", color: "var(--mauve)", marginBottom: "16px", }}>Daily readings — {timeRange} months</p>
            <ResponsiveContainer width="100%" height={180}>
              <LineChart data={timeSeriesData} margin={{ top: 5, right: 5, left: -20, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0e4e8" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#9B8B7A" }} interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 11, fill: "#9B8B7A" }} domain={[0, 10]} />
                <Tooltip
                  formatter={(val) => [val, currentLabel]}
                  contentStyle={{ borderRadius: "12px", border: "1px solid #D8CFBC", fontSize: 12 }}
                />
                <Line
                  isAnimationActive={false}
                  type="monotone"
                  dataKey="value"
                  stroke={currentColor}
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: currentColor, strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}

        {(showSymptoms ? data.symptoms : data.checkins) && timeSeriesData.length === 0 && (
          <div style={{
            backgroundColor: "var(--surface)", border: "1px solid var(--border)",
            borderRadius: "20px", padding: "20px", marginBottom: "16px",
            boxShadow: "var(--shadow-sm)", textAlign: "center"
          }}>
            <p style={{ fontSize: "14px", fontWeight: 500, color: "var(--plum)", marginBottom: "4px", }}>No data for this metric yet</p>
            <p style={{ fontSize: "12px", color: "var(--mauve)", }}>Keep logging daily check-ins to see trends here.</p>
          </div>
        )}

        {/* Habit Completion Rates */}
        {habitData.length > 0 && (
            <div style={{
              backgroundColor: "var(--surface)", border: "1px solid var(--border)",
              borderRadius: "20px", padding: "16px", marginBottom: "16px",
              boxShadow: "var(--shadow-sm)"
            }}>
              <h3 style={{ fontSize: "14px", fontWeight: 700, color: "var(--plum)", marginBottom: "2px", }}>Habit Completion Rates</h3>
              <p style={{ fontSize: "12px", color: "var(--mauve)", marginBottom: "16px", }}>Last {timeRange} months</p>
              <div className="space-y-3">
                {habitData.map((h) => (
                  <div key={h.name}>
                    <div className="flex justify-between items-center mb-1">
                      <span style={{ fontSize: "12px", fontWeight: 500, color: "var(--plum)", textTransform: "capitalize", }}>{h.name}</span>
                      <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--rose-dust)", }}>{h.rate}%</span>
                    </div>
                    <div style={{ width: "100%", height: "8px", backgroundColor: "var(--rose-dust-subtle)", borderRadius: "4px", overflow: "hidden" }}>
                      <div style={{ height: "100%", backgroundColor: "var(--rose-dust)", borderRadius: "4px", width: `${h.rate}%`, transition: "width 0.5s" }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
        )}

        {/* Sleep vs Mood Correlation */}
        {sleepData.length > 3 && (
            <div style={{
              backgroundColor: "var(--surface)", border: "1px solid var(--border)",
              borderRadius: "20px", padding: "16px", marginBottom: "16px",
              boxShadow: "var(--shadow-sm)"
            }}>
              <h3 style={{ fontSize: "14px", fontWeight: 700, color: "var(--plum)", marginBottom: "2px", }}>Sleep Quality vs Mood & Energy</h3>
              <p style={{ fontSize: "12px", color: "var(--mauve)", marginBottom: "16px", }}>Last 30 data points</p>
              <ResponsiveContainer width="100%" height={180}>
                <LineChart data={sleepData} margin={{ top: 5, right: 5, left: -20, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0e4e8" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#9B8B7A" }} interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 11, fill: "#9B8B7A" }} domain={[0, 10]} />
                  <Tooltip contentStyle={{ borderRadius: "12px", border: "1px solid #D8CFBC", fontSize: 12 }} />
                  <Line isAnimationActive={false} type="monotone" dataKey="sleep" stroke="#8C7B66" strokeWidth={2} dot={false} name="Sleep" />
                  <Line isAnimationActive={false} type="monotone" dataKey="mood" stroke="#2E261B" strokeWidth={2} dot={false} name="Mood" />
                  <Line isAnimationActive={false} type="monotone" dataKey="energy" stroke="#4A4030" strokeWidth={2} dot={false} name="Energy" />
                </LineChart>
              </ResponsiveContainer>
              <div className="flex gap-4 mt-2 justify-center">
                {[{c:"#8C7B66",l:"Sleep"},{c:"#2E261B",l:"Mood"},{c:"#4A4030",l:"Energy"}].map(x => (
                  <div key={x.l} className="flex items-center gap-1">
                    <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: x.c }} />
                    <span style={{ fontSize: "10px", color: "var(--mauve)", }}>{x.l}</span>
                  </div>
                ))}
              </div>
            </div>
        )}

        {/* Skin & Hair tracker card */}
        <div
          style={{
            backgroundColor: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "22px",
            padding: "20px",
            marginBottom: "16px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div>
            <p style={{ fontSize: "0.6rem", fontWeight: 600, textTransform: "uppercase",
                        letterSpacing: "0.12em", color: "var(--mauve)",
                        }}>
              Dedicated tracker
            </p>
            <p style={{ fontSize: "14px", fontWeight: 700, color: "var(--plum)",
                        marginTop: "2px" }}>
              Skin &amp; Hair Trends
            </p>
            <p style={{ fontSize: "12px", color: "var(--mauve)",
                        marginTop: "4px" }}>
              Phase-by-phase breakout patterns, shedding data and more
            </p>
          </div>
          <Link
            to="/SkinHairLegacy" state={{ lifestyleSource: "/PulseHub" }} data-pulse-trigger="tracker"
            aria-label="View skin and hair tracker"
            style={{ backgroundColor: "var(--plum)", color: "white",
                     borderRadius: "9999px", padding: "8px 18px",
                     fontSize: "12px", fontWeight: 600,
                     textDecoration: "none", flexShrink: 0 }}
          >
            View
          </Link>
        </div>

    </div>
  );
}
