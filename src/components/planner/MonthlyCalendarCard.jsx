import { useState, useEffect, useMemo, useRef } from "react";
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { checkPlannerOwner } from "@/components/planner-elite/plannerDay";
import { phaseForDay } from "@/hooks/useCycleDay";
import { useLocalDay } from "@/hooks/useLocalDay";
import {
  addDays, format, startOfMonth, endOfMonth, startOfWeek, endOfWeek,
  isSameMonth, isSameDay, parseISO, differenceInDays, addMonths
} from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import SwipeMonths from "@/components/calendar/SwipeMonths";
import { T, SERIF, UI, SCRIPT } from "@/components/journal/Editorial";

const OX = "#7A1A12"; // oxblood — the app-wide heading colour
// on-brand phase washes (crimson period · sage follicular/fertile · gold ovulatory · plum luteal)
const PHASE_COLORS = {
  menstrual: "#BC2E27", follicular: "#8FAF8F", ovulatory: "#A8893F", luteal: "#8E6E8E",
};

function getCyclePhase(date, lastPeriodDate, cycleLen = 28, periodLen = 5) {
  if (!lastPeriodDate) return null;
  const last = parseISO(lastPeriodDate);
  const diff = differenceInDays(date, last);
  if (diff < 0) return null;
  const day = (diff % cycleLen) + 1;
  return phaseForDay(day, periodLen, cycleLen);
}

const emptyMarkers = { checkins: {}, symptoms: {}, cycleEvents: {} };
const monthKey = date => format(date, "yyyy-MM");

async function readMarkers(entity, userId, from, to, active) {
  const rows = new Map();
  const limit = 200;
  const query = { user_id: userId, date: { $gte: from, $lte: to } };
  for (let skip = 0; skip < 2000; skip += limit) {
    const page = await withTimeout(base44.entities[entity].filter(query, "-date", limit, skip), 6000, "Calendar");
    if (!active() || !Array.isArray(page) || page.length > limit || page.error || page.partial ||
        page.failed || page.truncated || page.ok === false || page.success === false ||
        (page.length < limit && (page.has_more || page.hasMore || page.total > skip + page.length))) {
      throw new Error("Calendar unavailable.");
    }
    for (const row of page) {
      if (!row?.id || row.user_id !== userId || row.error || row.partial || row.failed || row.truncated ||
          row.ok === false || row.success === false || rows.has(row.id) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || row.date < from || row.date > to) {
        throw new Error("Calendar unavailable.");
      }
      rows.set(row.id, row);
    }
    if (page.length < limit) return [...rows.values()];
  }
  throw new Error("Calendar incomplete.");
}

function MonthView({ month, today, data, profile, onDayPress }) {
  const monthStart = startOfMonth(month);
  const monthEnd = endOfMonth(month);
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
  const isCurrentMonth = isSameMonth(month, today);

  const predictedNextPeriod = (() => {
    if (!profile?.last_period_start_date || !profile?.cycle_avg_length) return null;
    return addDays(parseISO(profile.last_period_start_date), profile.cycle_avg_length);
  })();

  const days = [];
  let d = gridStart;
  while (d <= gridEnd) { days.push(new Date(d)); d = addDays(d, 1); }

  // GO-LIVE 2026-07: on-brand cream card chrome (was a per-month Unsplash photo + dark
  // overlay + white text). Same data + onDayPress contract — every caller unchanged.
  return (
    <div style={{
      position: "relative", overflow: "hidden", borderRadius: 20,
      background: `linear-gradient(165deg, ${T.paperHi} 0%, ${OX}10 100%)`,
      border: `1px solid ${T.paperDeep}`, borderLeft: `4px solid ${OX}`,
      boxShadow: "0 4px 20px rgba(58,44,26,0.12), 0 1px 4px rgba(58,44,26,0.08)",
    }}>
      <div style={{ position: "relative", zIndex: 2, padding: "18px 15px 16px" }}>
        <div style={{ textAlign: "center", marginBottom: 14 }}>
          <p style={{ fontFamily: SCRIPT, fontSize: 40, fontWeight: 400, color: OX, lineHeight: 0.95, margin: 0 }}>
            {format(month, "MMMM")}
          </p>
          <p style={{ fontFamily: UI, fontSize: 9.5, letterSpacing: "0.14em", textTransform: "uppercase", color: T.gold, marginTop: 3 }}>
            {format(month, "yyyy")}{isCurrentMonth ? " · your month" : ""}
          </p>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2, marginBottom: 5 }}>
          {["Mo","Tu","We","Th","Fr","Sa","Su"].map(d => (
            <div key={d} style={{ textAlign: "center", fontSize: 9.5, fontWeight: 800, color: T.gold, letterSpacing: "0.04em" }}>{d}</div>
          ))}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 3 }}>
          {days.map((day, i) => {
            const ds = format(day, "yyyy-MM-dd");
            const inMonth = isSameMonth(day, month);
            const isToday = isSameDay(day, today);
            const phase = getCyclePhase(day, profile?.last_period_start_date, profile?.cycle_avg_length || 28, profile?.period_length || 5);
            const phaseColor = phase ? PHASE_COLORS[phase] : null;
            const hasPeriod = data.cycleEvents[ds]?.some(e => (e.type || e.event_type) === "PeriodStart");
            const hasCheckin = !!data.checkins[ds];
            const checkinMood = data.checkins[ds]?.mood;
            const hasSymptoms = (data.symptoms[ds]?.length || 0) > 0;
            const isPredicted = predictedNextPeriod && isSameDay(day, predictedNextPeriod);
            const moodColor = checkinMood ? (checkinMood >= 4 ? "#8FAF8F" : checkinMood >= 3 ? "#A8893F" : "#BC2E27") : T.sage;

            return (
              <button key={i} data-planner-date={inMonth ? ds : undefined} disabled={!inMonth} aria-label={format(day, "d MMMM yyyy")} onClick={() => inMonth && onDayPress(day, {
                ds, checkin: data.checkins[ds] || null, symptoms: data.symptoms[ds] || [],
                cycleEvents: data.cycleEvents[ds] || [], habitLogs: [], tasks: [], meds: [],
              })}
                style={{ minHeight: 48, padding: "4px 2px 3px", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", cursor: inMonth ? "pointer" : "default", borderRadius: 11,
                  background: isToday ? "rgba(122,26,18,0.06)" : phaseColor && inMonth ? `${phaseColor}20` : "transparent",
                  border: isToday ? `1.8px solid ${OX}` : "1px solid transparent",
                  boxShadow: isToday ? "0 1px 5px rgba(122,26,18,0.14)" : "none",
                  opacity: inMonth ? 1 : 0.14 }}>
                <span style={{ fontFamily: SERIF, fontSize: 15, fontWeight: isToday ? 700 : 500, color: isToday ? OX : T.ink, lineHeight: 1 }}>{format(day, "d")}</span>
                <div style={{ display: "flex", gap: 2, marginTop: 3, flexWrap: "wrap", justifyContent: "center", minHeight: 7 }}>
                  {hasPeriod && <div style={{ width: 4.5, height: 4.5, borderRadius: "50%", backgroundColor: "#BC2E27" }} />}
                  {isPredicted && !hasPeriod && <div style={{ width: 4.5, height: 4.5, borderRadius: "50%", border: "1.5px dashed #BC2E27" }} />}
                  {hasCheckin && <div style={{ width: 4.5, height: 4.5, borderRadius: "50%", backgroundColor: moodColor }} />}
                  {hasSymptoms && <div style={{ width: 3.5, height: 3.5, borderRadius: "50%", backgroundColor: "#A8893F" }} />}
                </div>
              </button>
            );
          })}
        </div>

        <div style={{ display: "flex", gap: 12, marginTop: 13, paddingTop: 11, borderTop: `1px solid ${T.gold}44`, justifyContent: "center", flexWrap: "wrap" }}>
          {[{ color: "#BC2E27", label: "Period" }, { color: "#8FAF8F", label: "Mood" }, { color: "#A8893F", label: "Symptoms" }].map(l => (
            <div key={l.label} style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <div style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: l.color }} />
              <span style={{ fontFamily: UI, fontSize: 9.5, fontWeight: 600, color: T.muted }}>{l.label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function MonthlyCalendarCard(props) {
  if (!props.userId) return <p role="status">Sign in to view the calendar.</p>;
  return <AccountCalendar key={props.userId} {...props} />;
}

function AccountCalendar({ userId, profile, onDayPress, refreshKey, initialDate }) {
  const today = parseISO(useLocalDay());
  const [month, setMonth] = useState(() => monthKey(initialDate || today));
  const [markers, setMarkers] = useState(null);
  const [retry, setRetry] = useState(0);
  const ctlRef = useRef(null); // SwipeMonths controls (arrows trigger the same slide)

  // Stable identity keeps a marker refresh from resetting a swipe in progress.
  const currentMonth = useMemo(() => parseISO(month + "-01"), [month]);
  const prevMonth = addMonths(currentMonth, -1);
  const nextMonth = addMonths(currentMonth, 1);
  const activeMarkers = markers?.month === month && markers.refreshKey === refreshKey &&
    markers.retry === retry ? markers : null;
  const data = activeMarkers?.data || emptyMarkers;

  useEffect(() => {
    let active = true;
    setMarkers(null);
    async function load() {
      await checkPlannerOwner(userId);
      if (!active) return;
      const from = format(currentMonth, "yyyy-MM-dd");
      const to = format(endOfMonth(currentMonth), "yyyy-MM-dd");
      const read = entity => readMarkers(entity, userId, from, to, () => active);
      const [checkins, symptoms, cycleEvents] = await Promise.all([
        read("DailyCheckins"), read("SymptomLogs"), read("CycleEvents"),
      ]);
      if (!active) return;
      await checkPlannerOwner(userId);
      if (!active) return;
      const toMap = arr => {
        const map = {};
        arr.forEach(item => { if (!map[item.date]) map[item.date] = []; map[item.date].push(item); });
        return map;
      };
      setMarkers({
        month, refreshKey, retry,
        data: {
          checkins: Object.fromEntries(checkins.map(c => [c.date, c])),
          symptoms: toMap(symptoms), cycleEvents: toMap(cycleEvents),
        },
      });
    }
    load().catch(() => { if (active) setMarkers({ month, refreshKey, retry, failed: true }); });
    return () => { active = false; };
  }, [userId, currentMonth, month, refreshKey, retry]);

  // arrows + preview strip trigger the SAME smooth carousel slide
  const goNext = () => ctlRef.current?.next?.();
  const goPrev = () => ctlRef.current?.prev?.();
  const goToday = () => setMonth(monthKey(today));

  return (
    <div>
      {activeMarkers?.failed && <p role="alert">Day logs couldn’t load. <button type="button"
        style={{ minHeight: 44 }} onClick={() => setRetry(value => value + 1)}>Try again</button></p>}
      {!activeMarkers && <p role="status" className="sr-only">Checking this month’s logs…</p>}
      {/* Navigation controls */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16, padding: "0 4px" }}>
        <button aria-label="Previous month" onClick={goPrev} style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: "var(--surface)", border: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
          <ChevronLeft style={{ width: 16, height: 16, color: "var(--plum)" }} />
        </button>

        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          {/* Deck indicator dots */}
          {[-1, 0, 1].map(offset => (
            <div key={offset} style={{ width: offset === 0 ? 20 : 6, height: 6, borderRadius: 9999, backgroundColor: offset === 0 ? "var(--rose-dust)" : "var(--border)", transition: "all 0.3s" }} />
          ))}
        </div>

        <div style={{ display: "flex", gap: 6 }}>
          {!isSameMonth(currentMonth, today) && (
            <button onClick={goToday} style={{ fontSize: 11, fontWeight: 600, color: "var(--rose-dust)", backgroundColor: "var(--rose-dust-subtle)", border: "1px solid var(--rose-dust-light)", borderRadius: 9999, padding: "4px 10px", cursor: "pointer", }}>
              Today
            </button>
          )}
          <button aria-label="Next month" onClick={goNext} style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: "var(--surface)", border: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
            <ChevronRight style={{ width: 16, height: 16, color: "var(--plum)" }} />
          </button>
        </div>
      </div>

      {/* Deck — stacked shadow cards behind + animated front card */}
      <div style={{ position: "relative" }}>
        {/* Shadow cards */}
        <div style={{ position: "absolute", top: 10, left: 10, right: -10, bottom: -10, borderRadius: 28, backgroundColor: "rgba(42,32,53,0.12)", zIndex: 0 }} />
        <div style={{ position: "absolute", top: 5, left: 5, right: -5, bottom: -5, borderRadius: 28, backgroundColor: "rgba(42,32,53,0.18)", zIndex: 1 }} />

        {/* Smooth month carousel — the whole month card slides (current out, next in) */}
        <div style={{ position: "relative", zIndex: 2, borderRadius: 28 }}>
          <SwipeMonths
            month={currentMonth}
            controlsRef={ctlRef}
            onChange={m => setMonth(monthKey(m))}
            render={(m) => (
              <MonthView month={m} today={today} data={data}
                profile={activeMarkers?.data && profile?.user_id === userId ? profile : null} onDayPress={onDayPress} />
            )}
          />
        </div>
      </div>

      {/* Month preview strip */}
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 12, padding: "0 4px" }}>
        <button onClick={goPrev} style={{ fontSize: 12, color: "var(--mauve)", background: "none", border: "none", cursor: "pointer", }}>
          ← {format(prevMonth, "MMMM")}
        </button>
        <button onClick={goNext} style={{ fontSize: 12, color: "var(--mauve)", background: "none", border: "none", cursor: "pointer", }}>
          {format(nextMonth, "MMMM")} →
        </button>
      </div>
    </div>
  );
}
