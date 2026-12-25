import { useState, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import SearchResultTarget from "@/components/SearchResultTarget";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { getLoggerState, subscribeLoggerState, openLogger } from "@/components/loggerState";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_PAGE_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { habitNameOf, habitCompletedOf } from "@/components/planner/cycle/habitLogNormalise";
import { changeTrackEntry, createTrackEntry, readHabitHistory, readTrackDay } from "./trackData";
import { addDays, format, isValid, parseISO } from "date-fns";
import { Plus, ChevronLeft, ChevronRight, Droplets, Activity, Heart, Pill, Play, Trash2, Sparkles } from "lucide-react";
import HabitCard from "../components/habits/HabitCard";
import StreakMilestoneToast from "../components/habits/StreakMilestoneToast";
import RitualBuilder, { SavedRituals } from "../components/planner/RitualBuilder";
import { computeStreaks, habitDate } from "@/utils/habitStreaks";
import { useHealthRefresh } from "@/utils/healthWrites";

const TABS = ["Cycle", "Symptoms", "Habits", "Meds", "Sessions"];

const FLOW_OPTIONS = [
  { value: "light",  label: "Light",  desc: "minimal" },
  { value: "medium", label: "Medium", desc: "moderate" },
  { value: "heavy",  label: "Heavy",  desc: "significant" },
];

const PERIOD_TYPES = [
  { value: "PeriodStart", label: "Period Start" },
  { value: "PeriodEnd",   label: "Period End"   },
  { value: "Spotting",    label: "Spotting"     },
];

const CYCLE_TYPE_ACCENTS = {
  PeriodStart: "var(--rose-dust)",
  PeriodEnd:   "var(--sage)",
  Spotting:    "var(--mauve)",
};

const COMMON_SYMPTOMS = [
  "cramps", "bloating", "headache", "fatigue", "mood swings",
  "breast tenderness", "back pain", "acne", "nausea", "insomnia",
  "anxiety", "brain fog", "hot flashes", "night sweats", "joint pain",
];

const SEVERITY_LABELS = ["", "Mild", "Moderate", "Significant", "Severe", "Extreme"];

const SESSION_TYPE_LABEL = {
  MEDITATION: "Meditation",
  BREATHWORK: "Breathwork",
  WORKOUT:    "Workout",
  MOBILITY:   "Mobility",
  GUIDE:      "Guide",
};

// Shared styles
const card = {
  backgroundColor: C.surface,
  border: `1px solid ${C.hair}`,
  boxShadow: CLEAN_SHADOW,
};
const sLabel = {
  fontSize: "12px",
  fontWeight: 600,
  textTransform: "uppercase",
  letterSpacing: "0.12em",
  color: "var(--mauve)",
};

function EmptyState({ icon: Icon, heading, sub }) {
  return (
    <div className="rounded-[20px] p-10 text-center" style={card}>
      <div className="w-10 h-10 rounded-2xl flex items-center justify-center mx-auto mb-3"
        style={{ backgroundColor: "var(--ivory-dark)", color: "var(--mauve)" }}>
        <Icon className="w-5 h-5" strokeWidth={1.5} />
      </div>
      <p className="text-sm font-medium mb-1" style={{ color: "var(--plum)", }}>{heading}</p>
      {sub && <p className="text-xs" style={{ color: "var(--mauve)", }}>{sub}</p>}
    </div>
  );
}

function AddButton({ label, onClick, icon: Icon = Plus }) {
  return (
    <button onClick={onClick}
      className="w-full flex items-center gap-3 rounded-[20px] p-4 transition-all"
      style={card}
      onMouseEnter={e => e.currentTarget.style.backgroundColor = "var(--ivory-dark)"}
      onMouseLeave={e => e.currentTarget.style.backgroundColor = "var(--surface)"}
    >
      <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
        style={{ backgroundColor: "var(--rose-dust-subtle)", color: "var(--rose-dust)" }}>
        <Icon className="w-4 h-4" />
      </div>
      <p className="text-sm font-medium" style={{ color: "var(--plum)", }}>{label}</p>
    </button>
  );
}

const focusAliases = {
  cycle: "Cycle", period: "Cycle", symptom: "Symptoms", symptoms: "Symptoms",
  habit: "Habits", habits: "Habits", med: "Meds", meds: "Meds", medication: "Meds",
  medications: "Meds", session: "Sessions", sessions: "Sessions",
};

const dateKey = date => format(date, "yyyy-MM-dd");

function validDate(value, today) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && isValid(parseISO(value)) && value <= today;
}

export default function Track() {
  return <SearchResultTarget kind="symptoms"><TrackRoute /></SearchResultTarget>;
}

function TrackRoute() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const focus = (params.get("focus") || params.get("tab") || "").trim().toLowerCase();
  const tab = Object.hasOwn(focusAliases, focus) ? focusAliases[focus] : "Cycle";
  const today = dateKey(new Date());
  const day = params.get("date") || params.get("day");
  const selected = validDate(day, today) ? day : today;
  const direct = location.state?.trackDirect ?? location.key === "default";

  function select(nextTab, date) {
    const query = new URLSearchParams({ focus: nextTab.toLowerCase(), date });
    navigate({ pathname: location.pathname, search: "?" + query }, {
      replace: true, state: { ...location.state, trackDirect: direct, selectedFromTrack: true },
    });
  }

  function back() {
    if (direct) navigate("/Today", { replace: true });
    else navigate(-1);
  }

  if (!user?.id) return <p role="status">Sign in to open Track.</p>;
  return <TrackDay key={JSON.stringify([user.id, tab, selected])} owner={user.id}
    activeTab={tab} selectedDate={selected} todayStr={today} select={select} back={back}
    openCycle={tab === "Cycle" && Object.hasOwn(focusAliases, focus) && !location.state?.selectedFromTrack} />;
}

function TrackDay({ owner, activeTab, selectedDate, todayStr, select, back, openCycle }) {
  const [data, setData] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [writeError, setWriteError] = useState("");
  const [saving, setSaving] = useState(false);
  const [removal, setRemoval] = useState(null);
  const [addingCycleEvent, setAddingCycleEvent] = useState(openCycle);
  const [cycleEventType, setCycleEventType] = useState("PeriodStart");
  const [flowLevel, setFlowLevel] = useState("medium");
  const [addingSymptom, setAddingSymptom] = useState(false);
  const [symptomType, setSymptomType] = useState("");
  const [customSymptom, setCustomSymptom] = useState("");
  const [severity, setSeverity] = useState(3);
  const [symptomNotes, setSymptomNotes] = useState("");
  const [addingHabit, setAddingHabit] = useState(false);
  const [newHabitName, setNewHabitName] = useState("");
  const [milestone, setMilestone] = useState(null);
  const [ritualBuilderOpen, setRitualBuilderOpen] = useState(false);
  const logger = useSyncExternalStore(subscribeLoggerState, getLoggerState);
  const loggerRequest = useRef(null);
  const pending = useRef(new Map());
  const busy = useRef(false);
  const mounted = useRef(false);
  const refreshAfterWrite = useRef(false);
  const revision = useRef(0);
  const active = () => mounted.current;

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const refresh = () => {
    if (busy.current) {
      refreshAfterWrite.current = true;
      return;
    }
    revision.current++;
    setRemoval(null);
    setMilestone(null);
    setData(null);
    setAttempt(value => value + 1);
  };
  useHealthRefresh(owner, sources => {
    if (!sources || sources.some(source => ["SymptomLogs", "CycleEvents", "HabitLogs", "MedicationLogs"].includes(source))) {
      refresh();
    }
  });

  useEffect(() => {
    let alive = true;
    const current = revision.current;
    setLoadError(false);
    setData(null);
    const load = async () => {
      try {
        const day = await readTrackDay(owner, selectedDate, activeTab);
        if (!alive || revision.current !== current) return;
        const history = activeTab === "Habits" ? await readHabitHistory(owner) : [];
        if (!alive || revision.current !== current) return;
        setData({ ...day, history });
      } catch {
        if (alive && revision.current === current) setLoadError(true);
      }
    };
    load();
    return () => { alive = false; };
  }, [owner, selectedDate, activeTab, attempt]);

  useEffect(() => {
    if (logger?.open) {
      loggerRequest.current = logger.sequence;
      return;
    }
    if (loggerRequest.current === null) return;
    const saved = logger?.sequence === loggerRequest.current &&
      ["med", "habit", "ritual", "symptom", "cycle"].includes(logger?.savedType);
    loggerRequest.current = null;
    if (saved) refresh();
  }, [logger]);

  function logMedication() {
    openLogger("med", { scope: "today-calendar", date: selectedDate });
    loggerRequest.current = getLoggerState().sequence;
  }

  const cycleEvents = data?.Cycle || [];
  const symptomLogs = data?.Symptoms || [];
  const allHabitLogs = data?.history || [];
  const habitLogs = activeTab === "Habits" ? allHabitLogs.filter(row => habitDate(row) === selectedDate) : data?.Habits || [];
  const medLogs = data?.Meds || [];
  const sessionHistory = (data?.Sessions || []).filter(row => !row.is_deleted);
  const allHabitNames = [...new Set(allHabitLogs.map(habitNameOf).filter(name => typeof name === "string" && name.trim()))];
  const streaks = useMemo(() => computeStreaks(allHabitLogs, selectedDate), [data?.history, selectedDate]);
  const isToday = selectedDate === todayStr;
  const displayDate = isToday ? "Today" : format(parseISO(selectedDate), "EEE, d MMM");

  const changeDate = offset => select(activeTab, dateKey(addDays(parseISO(selectedDate), offset)));

  async function submit(task, onSuccess) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setWriteError("");
    try {
      await task();
      if (!active()) return;
      onSuccess();
      setAttempt(value => value + 1);
    } catch {
      if (active()) setWriteError("We couldn’t confirm this change. Check your entry and try again.");
    } finally {
      busy.current = false;
      if (active()) {
        setSaving(false);
        if (refreshAfterWrite.current) {
          refreshAfterWrite.current = false;
          refresh();
        }
      }
    }
  }

  function create(entity, details, onSuccess) {
    const fields = { user_id: owner, date: selectedDate, ...details };
    submit(() => createTrackEntry(entity, fields, pending.current, active), onSuccess);
  }

  function saveCycleEvent() {
    const flow = cycleEventType === "PeriodEnd" ? {} : { flow_level: flowLevel };
    create("CycleEvents", { type: cycleEventType, ...flow }, () => setAddingCycleEvent(false));
  }

  function saveSymptom() {
    const type = customSymptom.trim() || symptomType;
    if (!type) return;
    create("SymptomLogs", { symptom_type: type, severity, notes: symptomNotes.trim() }, () => {
      setAddingSymptom(false);
      setSymptomType("");
      setCustomSymptom("");
      setSeverity(3);
      setSymptomNotes("");
    });
  }

  function handleAddHabit() {
    const name = newHabitName.trim();
    if (!name) return;
    if (allHabitNames.some(existing => existing.trim().toLowerCase() === name.toLowerCase())) {
      setWriteError("This habit is already in your list.");
      return;
    }
    create("HabitLogs", { habit_type: name, habit_name: name, completed: false, is_completed: false }, () => {
      setNewHabitName("");
      setAddingHabit(false);
    });
  }

  function handleHabitComplete(name) {
    if (!isToday || selectedDate !== dateKey(new Date())) {
      setWriteError("The day has changed. Open today’s log to continue.");
      return;
    }
    const existing = habitLogs.filter(row => habitNameOf(row) === name);
    if (existing.length > 1) {
      setWriteError("There are multiple entries for this habit. Check its history first.");
      return;
    }
    const acknowledge = () => {
      const streak = computeStreaks([...allHabitLogs, { habit_type: name, date: selectedDate, completed: true }], selectedDate)[name];
      if ([7, 14, 30, 60, 100].includes(streak)) setMilestone({ streak, habitName: name });
    };
    if (!existing.length) return create("HabitLogs", { habit_type: name, habit_name: name, completed: true, is_completed: true }, acknowledge);
    const original = data.history.find(row => row.id === existing[0].id);
    submit(() => changeTrackEntry("HabitLogs", original, { completed: true, is_completed: true }, pending.current, active), acknowledge);
  }

  function remove() {
    const { entity, rows } = removal;
    submit(async () => {
      for (const row of rows) {
        await changeTrackEntry(entity, row, entity === "ContentHistory" ? { is_deleted: true } : null, pending.current, active);
      }
    }, () => setRemoval(null));
  }

  const unavailable = loadError || (data && !data[activeTab]);
  const canShow = data && !unavailable;
  const savingHabit = saving;
  // Daily summary counts
  const completeCount = new Set(habitLogs.filter(habitCompletedOf).map(habitNameOf).filter(Boolean)).size;
  const dailySummary = data ? [
    cycleEvents.length > 0 && `${cycleEvents.length} cycle ${cycleEvents.length === 1 ? "event" : "events"}`,
    symptomLogs.length > 0 && `${symptomLogs.length} ${symptomLogs.length === 1 ? "symptom" : "symptoms"}`,
    completeCount > 0 && `${completeCount} habit${completeCount === 1 ? "" : "s"} done`,
    sessionHistory.length > 0 && `${sessionHistory.length} ${sessionHistory.length === 1 ? "session" : "sessions"}`,
  ].filter(Boolean) : [];

  return (
    <div className="fw-clean fw-sheet-safe fw-track min-h-screen pb-28" style={{ ...CLEAN_BG, color: C.ink }}>
      <style>{CLEAN_CSS + CLEAN_PAGE_CSS + `
        .fw-track { --plum: ${C.ink}; --mauve: ${C.slate}; --ivory:${C.sunk}; --border:${C.hair};
          --rose-dust:${C.crimson}; --rose-dust-light:${C.goldHair}; --rose-dust-subtle:#fbefed;
          --mauve-subtle:${C.sunk}; --sage:#507a61; --sage-light:#dce9df; --sage-subtle:#eaf2ec;
          --surface:white; --ivory-dark:${C.sunk}; --border-subtle:${C.hair}; --shadow-sm:${CLEAN_SHADOW};
          overflow-wrap:anywhere; }
        .fw-track :is(button,a) { min-height:44px; }
        .fw-track :is(button,a,input,textarea):focus-visible { outline:3px solid ${C.crimson}; outline-offset:2px; }
        .fw-track :is(input,textarea) { font-size:16px; }
        .fw-track button:disabled { opacity:0.5; cursor:default; }
        .fw-track .text-xs { font-size:14px; line-height:1.45; }
        .fw-track .text-sm { font-size:16px; }
        .fw-track [data-habits] button { min-width:44px; }
      `}</style>
      <div className="max-w-2xl mx-auto px-4 pt-12">
        <div className="flex items-center gap-3 mb-5">
          <button aria-label="Back" onClick={back} disabled={saving}
            className="w-11 rounded-full grid place-items-center" style={card}>
            <ChevronLeft size={21} aria-hidden />
          </button>
          <div>
            <p style={sLabel}>Daily log</p>
            <h1 className="fw-display leading-tight">Track</h1>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-[20px] px-3 py-2 mb-3" style={card}>
          <button aria-label="Previous day" onClick={() => changeDate(-1)} disabled={saving}
            className="w-11 grid place-items-center"><ChevronLeft size={19} aria-hidden /></button>
          <div className="text-center" aria-live="polite">
            <p className="text-sm">{displayDate}</p>
            <p className="text-xs" style={{ color: C.slate }}>{format(parseISO(selectedDate), "d MMMM yyyy")}</p>
          </div>
          <button aria-label="Next day" onClick={() => changeDate(1)} disabled={isToday || saving}
            className="w-11 grid place-items-center"><ChevronRight size={19} aria-hidden /></button>
        </div>
        {/* Daily summary strip */}
        {dailySummary.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-4">
            {dailySummary.map((item) => (
              <span key={item} className="text-xs px-2.5 py-1 rounded-full font-medium"
                style={{ backgroundColor: "var(--sage-subtle)", color: "var(--sage)", }}>
                {item}
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-2 mb-5" role="group" aria-label="Track section">
          {TABS.map(tab => (
            <button key={tab} onClick={() => select(tab, selectedDate)} aria-pressed={activeTab === tab}
              disabled={saving} className="px-3 py-2 rounded-full text-xs font-semibold"
              style={{ border: "1px solid " + C.hair, background: activeTab === tab ? C.ink : C.surface,
                color: activeTab === tab ? C.surface : C.ink }}>
              {tab}
            </button>
          ))}
        </div>
        {unavailable ? <div role="alert" className="p-4 rounded-2xl" style={card}>
          This section couldn’t load. <button onClick={() => setAttempt(value => value + 1)}>Try again</button>
        </div> : !data ? <p role="status">Opening your log…</p> : null}
        {writeError && <p role="alert" className="mb-3" style={{ color: C.crimson }}>{writeError}</p>}
        {removal && <div className="p-4 rounded-2xl mb-3" style={card} role="group" aria-label="Confirm removal">
          <p>{removal.label}</p>
          {removal.entity === "CycleEvents" && removal.rows[0].type === "PeriodStart" &&
            <p className="text-xs" style={{ color: C.slate }}>Check the last period date in Cycle settings after removing this event.</p>}
          <div className="flex gap-3 mt-2">
            <button disabled={saving} onClick={() => setRemoval(null)}>Cancel</button>
            <button disabled={saving} onClick={remove} style={{ color: C.crimson }}>Confirm removal</button>
          </div>
        </div>}
        <fieldset disabled={saving || !!removal} className="min-w-0">
        {/* ── CYCLE TAB ───────────────────────────────────────────────── */}
        {canShow && activeTab === "Cycle" && (
          <div className="space-y-2.5">
            {cycleEvents.length > 0 ? cycleEvents.map((e) => (
              <div key={e.id} className="flex items-center justify-between rounded-[20px] overflow-hidden" style={card}>
                <div className="flex items-center gap-3.5 flex-1 p-4">
                  <div className="w-1.5 self-stretch rounded-full flex-shrink-0"
                    style={{ backgroundColor: CYCLE_TYPE_ACCENTS[e.type] || "var(--rose-dust)", minHeight: "40px" }} />
                  <div>
                    <p className="font-semibold text-sm" style={{ color: "var(--plum)", }}>
                      {PERIOD_TYPES.find(item => item.value === e.type)?.label || e.event_type || "Cycle event"}
                    </p>
                    {e.flow_level && (
                      <p className="text-xs mt-0.5 capitalize" style={{ color: "var(--mauve)", }}>
                        {e.flow_level} flow
                      </p>
                    )}
                  </div>
                </div>
                <button onClick={() => setRemoval({ entity: "CycleEvents", rows: [e], label: "Remove this cycle event?" })}
                  className="px-4 text-xs font-medium h-full py-4 flex-shrink-0"
                  style={{ color: "var(--mauve)", }}>
                  Remove
                </button>
              </div>
            )) : (
              <EmptyState icon={Droplets} heading="Nothing logged yet" sub="Tap below to record a cycle event for this day." />
            )}

            <Link to="/CycleSettings" className="inline-flex items-center text-sm">Cycle settings</Link>
            {addingCycleEvent ? (
              <div className="rounded-[24px] p-5 space-y-4" style={card}>
                <p className="font-semibold text-sm" style={{ color: C.ink }}>Log cycle event</p>

                <div>
                  <p style={sLabel} className="mb-2">Event type</p>
                  <div className="grid grid-cols-3 gap-2">
                    {PERIOD_TYPES.map((t) => (
                      <button key={t.value} onClick={() => setCycleEventType(t.value)} aria-pressed={cycleEventType === t.value}
                        className="py-2.5 rounded-xl text-xs font-semibold transition-all"
                        style={{
                          backgroundColor: cycleEventType === t.value ? "var(--plum)" : "var(--ivory)",
                          color: cycleEventType === t.value ? "white" : "var(--mauve)",
                          border: `1px solid ${cycleEventType === t.value ? "var(--plum)" : "var(--border)"}`,
                          }}>
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                {(cycleEventType === "PeriodStart" || cycleEventType === "Spotting") && (
                  <div>
                    <p style={sLabel} className="mb-2">Flow</p>
                    <div className="flex flex-wrap gap-2">
                      {FLOW_OPTIONS.map((f) => (
                        <button key={f.value} onClick={() => setFlowLevel(f.value)} aria-pressed={flowLevel === f.value}
                          className="flex-1 py-3 rounded-xl text-xs transition-all"
                          style={{
                            backgroundColor: flowLevel === f.value ? "var(--rose-dust-subtle)" : "var(--ivory)",
                            border: `1.5px solid ${flowLevel === f.value ? "var(--rose-dust)" : "var(--border)"}`,
                            color: flowLevel === f.value ? "var(--rose-dust)" : "var(--mauve)",
                            }}>
                          <span className="block font-semibold">{f.label}</span>
                          <span className="block text-[10px] mt-0.5 opacity-70">{f.desc}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex gap-2 pt-1">
                  <button onClick={() => setAddingCycleEvent(false)}
                    className="flex-1 py-2.5 rounded-xl text-sm font-semibold"
                    style={{ border: "1.5px solid var(--border)", color: "var(--plum)", }}>
                    Cancel
                  </button>
                  <button onClick={saveCycleEvent}
                    className="flex-1 py-2.5 rounded-xl text-sm font-semibold"
                    style={{ backgroundColor: "var(--plum)", color: "white", }}>
                    Save
                  </button>
                </div>
              </div>
            ) : (
              <AddButton label="Log cycle event" onClick={() => setAddingCycleEvent(true)} />
            )}
          </div>
        )}

        {/* ── SYMPTOMS TAB ────────────────────────────────────────────── */}
        {canShow && activeTab === "Symptoms" && (
          <div className="space-y-2.5">
            {symptomLogs.length > 0 ? symptomLogs.map((s) => (
              <div key={s.id} className="flex items-start justify-between rounded-[20px] p-4" style={card}>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-sm capitalize" style={{ color: C.ink }}>{s.symptom_type || s.symptom_name || "Symptom"}</p>
                  <p className="text-xs mt-0.5" style={{ color: "var(--mauve)", }}>
                    {SEVERITY_LABELS[s.severity] || (s.severity != null ? `Severity ${s.severity}` : null)}
                  </p>
                  {s.notes && (
                    <p className="text-xs mt-1 leading-relaxed" style={{ color: "var(--mauve)", fontStyle: "italic", }}>
                      {s.notes}
                    </p>
                  )}
                </div>
                <button onClick={() => setRemoval({ entity: "SymptomLogs", rows: [s], label: "Remove this symptom entry?" })}
                  className="text-xs font-medium ml-3 flex-shrink-0"
                  style={{ color: "var(--mauve)", }}>
                  Remove
                </button>
              </div>
            )) : (
              <EmptyState icon={Activity} heading="Nothing logged yet" sub="Note anything your body has been telling you today." />
            )}

            {addingSymptom ? (
              <div className="rounded-[24px] p-5 space-y-4" style={card}>
                <p className="font-semibold text-sm" style={{ color: "var(--plum)", }}>Log a Symptom</p>

                <div>
                  <p style={sLabel} className="mb-2.5">Common symptoms</p>
                  <div className="flex flex-wrap gap-1.5">
                    {COMMON_SYMPTOMS.map((s) => (
                      <button key={s} onClick={() => { setSymptomType(s); setCustomSymptom(""); }} aria-pressed={symptomType === s}
                        className="px-3 py-1.5 rounded-full text-xs font-medium capitalize transition-all"
                        style={{
                          backgroundColor: symptomType === s ? "var(--plum)" : "var(--ivory)",
                          color: symptomType === s ? "white" : "var(--plum)",
                          border: `1px solid ${symptomType === s ? "var(--plum)" : "var(--border)"}`,
                          }}>
                        {s}
                      </button>
                    ))}
                  </div>
                </div>

                <input type="text" placeholder="Or describe your own…" value={customSymptom}
                  onChange={(e) => { setCustomSymptom(e.target.value); setSymptomType(""); }}
                  className="w-full p-3.5 rounded-2xl text-sm focus:outline-none"
                  style={{ backgroundColor: "var(--ivory)", border: "1.5px solid var(--border)", color: "var(--plum)", }}
                  onFocus={e => e.target.style.borderColor = "var(--rose-dust-light)"}
                  onBlur={e => e.target.style.borderColor = "var(--border)"} />

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p style={sLabel}>Intensity</p>
                    <span className="text-xs font-semibold" style={{ color: "var(--rose-dust)", }}>
                      {SEVERITY_LABELS[severity]}
                    </span>
                  </div>
                  <input type="range" aria-label="Intensity" min="1" max="5" value={severity} onChange={(e) => setSeverity(Number(e.target.value))} />
                </div>

                <textarea placeholder="Notes (optional — how it felt, what you noticed)" value={symptomNotes}
                  onChange={(e) => setSymptomNotes(e.target.value)} rows={2}
                  className="w-full p-3.5 rounded-2xl text-sm resize-none focus:outline-none"
                  style={{ backgroundColor: "var(--ivory)", border: "1.5px solid var(--border)", color: "var(--plum)", }}
                  onFocus={e => e.target.style.borderColor = "var(--rose-dust-light)"}
                  onBlur={e => e.target.style.borderColor = "var(--border)"} />

                <div className="flex flex-wrap gap-2">
                  <button onClick={() => setAddingSymptom(false)}
                    className="flex-1 py-2.5 rounded-xl text-sm font-semibold"
                    style={{ border: "1.5px solid var(--border)", color: "var(--plum)", }}>
                    Cancel
                  </button>
                  <button onClick={saveSymptom} disabled={!symptomType && !customSymptom.trim()}
                    className="flex-1 py-2.5 rounded-xl text-sm font-semibold"
                    style={{ backgroundColor: "var(--plum)", color: "white", opacity: (!symptomType && !customSymptom.trim()) ? 0.45 : 1 }}>
                    Save
                  </button>
                </div>
              </div>
            ) : (
              <AddButton label="Log a symptom" onClick={() => setAddingSymptom(true)} />
            )}
          </div>
        )}

        {/* ── HABITS TAB ──────────────────────────────────────────────── */}
        {canShow && activeTab === "Habits" && (
          <div className="space-y-2.5">
            {milestone && (
              <StreakMilestoneToast streak={milestone.streak} habitName={milestone.habitName} onDismiss={() => setMilestone(null)} />
            )}

            {/* Ritual Builder entry — opens the same wizard as the
                Planner Rituals row. Dashed-border espresso pill that
                matches the Planner RowAddFooter style. */}
            <button
              type="button"
              disabled={saving} onClick={event => { event.currentTarget.focus(); setRitualBuilderOpen(true); }}
              style={{
                display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                width: "100%", padding: "12px 16px", borderRadius: 16,
                background: "transparent",
                border: "1.5px dashed rgba(58,44,26,0.30)",
                color: "var(--plum)", cursor: "pointer",
                fontSize: 13.5, fontWeight: 700,
                letterSpacing: "0.01em",
              }}
            >
              <Sparkles size={14} style={{ color: "var(--rose-dust)" }} />
              Build a ritual
            </button>
            <SavedRituals userId={owner} />

            <div data-habits className="space-y-2.5">
            {allHabitNames.length > 0 ? allHabitNames.map((habitName) => (
              <HabitCard key={habitName} habit={habitName}
                habitLogs={habitLogs} allHabitLogs={allHabitLogs}
                selectedDate={selectedDate} todayStr={todayStr}
                streak={streaks[habitName]} saving={saving}
                onComplete={handleHabitComplete} onDelete={name => setRemoval({
                  entity: "HabitLogs", rows: data.history.filter(row => habitNameOf(row) === name),
                  label: "Remove " + name + " and its entire history?",
                })} />
            )) : (
              <EmptyState icon={Heart} heading="No habits yet" sub="Build gentle daily routines and track your consistency over time." />
            )}

            </div>
            {addingHabit ? (
              <div className="rounded-[24px] p-5 space-y-3.5" style={card}>
                <p className="font-semibold text-sm" style={{ color: "var(--plum)", }}>New Habit</p>
                <input type="text" placeholder="Name your habit…" aria-label="Habit name" value={newHabitName} disabled={savingHabit}
                  onChange={(e) => setNewHabitName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleAddHabit()}
                  className="w-full p-3.5 rounded-2xl text-sm focus:outline-none"
                  style={{ backgroundColor: "var(--ivory)", border: "1.5px solid var(--border)", color: "var(--plum)", }}
                  autoFocus
                  onFocus={e => e.target.style.borderColor = "var(--rose-dust-light)"}
                  onBlur={e => e.target.style.borderColor = "var(--border)"} />
                <div className="flex flex-wrap gap-1.5">
                  {["Drink water", "Morning walk", "Meditate", "Stretch", "Read", "Journal", "No screen before bed"].map((s) => (
                    <button key={s} disabled={savingHabit} onClick={() => setNewHabitName(s)}
                      className="text-xs px-3 py-1.5 rounded-full transition-all"
                      style={{ backgroundColor: "var(--ivory)", color: "var(--plum)", border: "1px solid var(--border)", }}
                      onMouseEnter={e => { e.currentTarget.style.backgroundColor = "var(--rose-dust-subtle)"; e.currentTarget.style.borderColor = "var(--rose-dust-light)"; }}
                      onMouseLeave={e => { e.currentTarget.style.backgroundColor = "var(--ivory)"; e.currentTarget.style.borderColor = "var(--border)"; }}>
                      {s}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button disabled={savingHabit} onClick={() => { setAddingHabit(false); setNewHabitName(""); setWriteError(""); }}
                    className="flex-1 py-2.5 rounded-xl text-sm font-semibold"
                    style={{ border: "1.5px solid var(--border)", color: "var(--plum)", }}>
                    Cancel
                  </button>
                  <button onClick={handleAddHabit} disabled={!newHabitName.trim() || savingHabit}
                    className="flex-1 py-2.5 rounded-xl text-sm font-semibold"
                    style={{ backgroundColor: "var(--plum)", color: "white", opacity: (!newHabitName.trim() || savingHabit) ? 0.45 : 1 }}>
                    {savingHabit ? "Adding…" : "Add Habit"}
                  </button>
                </div>
              </div>
            ) : (
              <AddButton label="Add a habit" onClick={() => setAddingHabit(true)} />
            )}
          </div>
        )}

        {/* ── MEDS TAB ────────────────────────────────────────────────── */}
        {canShow && activeTab === "Meds" && (
          <div className="space-y-2.5">
            <AddButton label="Log medication" onClick={logMedication} icon={Pill} />
            {medLogs.length > 0 ? medLogs.map((m) => (
              <div key={m.id} className="flex items-center gap-3.5 rounded-[20px] p-4" style={card}>
                <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
                  style={{ backgroundColor: "var(--mauve-subtle)", color: "var(--mauve)" }}>
                  <Pill className="w-4 h-4" strokeWidth={1.5} />
                </div>
                <div>
                  <p className="font-semibold text-sm" style={{ color: "var(--plum)", }}>
                    {m.item_name || m.medication_name || "Medication"}
                  </p>
                  {typeof m.taken === "boolean" && <p className="text-xs">{m.taken ? "Taken" : "Not taken"}</p>}
                  {(m.dose || m.dosage) && (
                    <p className="text-xs mt-0.5" style={{ color: "var(--mauve)", }}>{m.dose || m.dosage}</p>
                  )}
                </div>
              </div>
            )) : (
              <div className="rounded-[24px] p-8 text-center" style={card}>
                <div className="w-10 h-10 rounded-2xl flex items-center justify-center mx-auto mb-3"
                  style={{ backgroundColor: "var(--mauve-subtle)", color: "var(--mauve)" }}>
                  <Pill className="w-5 h-5" strokeWidth={1.5} />
                </div>
                <p className="text-sm font-medium mb-1" style={{ color: "var(--plum)", }}>
                  Medication log
                </p>
                <p className="text-xs leading-relaxed" style={{ color: "var(--mauve)", }}>
                  Your logged medications and supplements will appear here.
                </p>
              </div>
            )}
          </div>
        )}

        {/* ── SESSIONS TAB ────────────────────────────────────────────── */}
        {canShow && activeTab === "Sessions" && (
          <div className="space-y-2.5">
            {sessionHistory.length > 0 ? sessionHistory.map((s) => {
              const content = data.content?.get(s.content_id);
              const durationMin = s.duration_seconds ? Math.round(s.duration_seconds / 60) : s.duration_done;
              const typeLabel = content?.content_type ? (SESSION_TYPE_LABEL[content.content_type] || content.content_type) : null;
              const isManual = s.completion_method === "MANUAL";
              return (
                <div key={s.id} className="flex items-center gap-3.5 rounded-[20px] p-4" style={card}>
                  <div className="w-10 h-10 rounded-2xl flex items-center justify-center flex-shrink-0"
                    style={{ backgroundColor: "var(--rose-dust-subtle)", color: "var(--rose-dust)" }}>
                    <Play className="w-4 h-4" strokeWidth={1.5} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm truncate" style={{ color: "var(--plum)", }}>
                      {content?.title || s.content_key || "Session"}
                    </p>
                    <div className="flex items-center gap-2 mt-1">
                      {typeLabel && (
                        <span className="text-[10px] font-medium" style={{ color: "var(--mauve)", }}>{typeLabel}</span>
                      )}
                      {durationMin > 0 && (
                        <span className="text-[10px]" style={{ color: "var(--mauve)", }}>{durationMin} min</span>
                      )}
                      <span className="text-[10px] px-2 py-0.5 rounded-full font-medium"
                        style={{
                          backgroundColor: isManual ? "#FFF8EE" : "var(--sage-subtle)",
                          color: isManual ? "#A07830" : "var(--sage)",
                          }}>
                        {isManual ? "Logged" : "Completed"}
                      </span>
                    </div>
                  </div>
                  <button
                    aria-label="Remove session"
                    onClick={() => setRemoval({ entity: "ContentHistory", rows: [s], label: "Remove this session?" })}
                    className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 transition-colors"
                    style={{ backgroundColor: "var(--ivory-dark)", color: "var(--mauve)" }}
                    onMouseEnter={e => e.currentTarget.style.backgroundColor = "var(--rose-dust-subtle)"}
                    onMouseLeave={e => e.currentTarget.style.backgroundColor = "var(--ivory-dark)"}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            }) : (
              <EmptyState icon={Play} heading="No sessions today" sub="Complete a session in Explore or mark one from Today to see it here." />
            )}
          </div>
        )}
        </fieldset>
      </div>

      {/* Ritual Builder wizard — opened from the Habits tab entry button. */}
      <RitualBuilder
        open={ritualBuilderOpen}
        onClose={() => setRitualBuilderOpen(false)}
        userId={owner}
      />
    </div>
  );
}
