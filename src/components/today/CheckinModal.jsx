import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { checkOwner, loggerReceipt, saveManualLog, readManualDay, syncWater, hydratingDrinks } from "../manualLogger";
import { WaterNotice } from "../WaterNotice";
import { base44 } from "@/api/base44Client";
import DailyCareForm from "../lifestages/DailyCareForm";
import { careDate } from "../lifestages/dailyCare";
import { useScrollLock } from "@/utils/useScrollLock";

// ── Slider row ────────────────────────────────────────────────────────────────
function SliderRow({ label, value, onChange, min = 1, max = 5, unit = "/5" }) {
  return (
    <div>
      <label style={{ fontSize: "13px", fontWeight: 600, color: "var(--plum)", display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
        <span>{label}</span>
        <span style={{ color: "var(--rose-dust)", fontWeight: 700 }}>{value}{unit}</span>
      </label>
      <input type="range" min={min} max={max} value={value} onChange={e => onChange(Number(e.target.value))} />
    </div>
  );
}

function Chip({ label, selected, onToggle }) {
  return (
    <button type="button" onClick={onToggle}
      style={{ borderRadius: "9999px", padding: "8px 14px", fontSize: "13px", fontWeight: 500, cursor: "pointer", transition: "all 0.15s", border: selected ? "1.5px solid var(--plum)" : "1.5px solid var(--border)", backgroundColor: selected ? "var(--plum)" : "var(--ivory-dark)", color: selected ? "white" : "var(--plum)" }}>
      {label}
    </button>
  );
}

function ChipSection({ title, children }) {
  return (
    <div style={{ marginBottom: "24px" }}>
      <p style={{ fontSize: "11px", fontWeight: 600, color: "var(--mauve)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: "10px" }}>{title}</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>{children}</div>
    </div>
  );
}

function useSingle(initial) {
  const [val, setVal] = useState(initial ?? null);
  const toggle = (v) => setVal(prev => prev === v ? null : v);
  return [val, toggle];
}

function useMulti(initial) {
  const [vals, setVals] = useState(Array.isArray(initial) ? initial : []);
  const toggle = (v) => setVals(prev => prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v]);
  return [vals, toggle];
}

// ── Drink data (mirrors NutritionTodayTab) ────────────────────────────────────
const DRINK_TYPES = [
  { id: "water",      label: "Water",      ml: 250 },
  { id: "coffee",     label: "Coffee",     ml: 240 },
  { id: "tea",        label: "Tea",        ml: 240 },
  { id: "soft_drink", label: "Soft drink", ml: 330 },
  { id: "juice",      label: "Juice",      ml: 250 },
  { id: "alcohol",    label: "Alcohol",    ml: 250 },
  { id: "smoothie",   label: "Smoothie",   ml: 300 },
  { id: "milk",       label: "Milk",       ml: 200 },
];
const DRINK_CALS = { water: 0, coffee: 5, tea: 2, soft_drink: 140, juice: 110, alcohol: 180, smoothie: 200, milk: 120 };

const TABS = [
  { id: "cycle",      label: "Cycle"       },
  { id: "body",       label: "Body"        },
  { id: "skin",       label: "Skin & Hair" },
  { id: "lifestyle",  label: "Lifestyle"   },
  { id: "vitals",     label: "Vitals"      },
  { id: "nutrition",  label: "Nutrition"   },
  { id: "pregnancy",  label: "Pregnancy"   },
  { id: "menopause",  label: "Menopause"   },
];

const CHECKIN_TABS = new Set(["cycle", "body", "skin", "lifestyle", "vitals"]);

const inp = { border: "1.5px solid var(--border)", borderRadius: 12, padding: "10px 12px", fontSize: 13, color: "var(--plum)", backgroundColor: "var(--ivory)", outline: "none", width: "100%", boxSizing: "border-box" };

export default function CheckinModal(props) {
  const date = props.dateStr || careDate();
  return <Checkin key={JSON.stringify([props.userId, date])} {...props} todayDs={date} />;
}

function Checkin({ existing, onClose, onSave, userId, todayDs, initialTab }) {
  const init = existing?.user_id && existing.user_id !== userId ? {} : existing || {};

  // Lock the background page while this modal is open (no scroll-bleed). The
  // modal only mounts when it's shown, so the lock is always active here.
  useScrollLock(true);

  // ── Checkin state ──────────────────────────────────────────────────────────
  const [periodFlow, togglePeriodFlow]           = useSingle(init.period_flow);
  const [periodEvents, togglePeriodEvents]       = useMulti(init.period_events);
  const [moodTags, toggleMoodTags]               = useMulti(init.mood_tags);
  const [symptoms, toggleSymptoms]               = useMulti(init.symptoms);
  const [discharge, toggleDischarge]             = useSingle(init.discharge);
  const [sexTags, toggleSexTags]                 = useMulti(init.sex_tags);
  const [activityTags, toggleActivityTags]       = useMulti(init.activity_tags);
  const [sleepQualityTag, toggleSleepQualityTag] = useSingle(init.sleep_quality_tag);
  const [digestionTags, toggleDigestionTags]     = useMulti(init.digestion_tags);
  const [skinCondition, toggleSkinCondition]     = useSingle(init.skin_condition);
  const [hairShedding, toggleHairShedding]       = useSingle(init.hair_shedding);
  const [medsTags, toggleMedsTags]               = useMulti(init.meds_tags);
  const [otherTags, toggleOtherTags]             = useMulti(init.other_tags);
  const [mood, setMood]     = useState(init.mood ?? 3);
  const [energy, setEnergy] = useState(init.energy ?? 3);
  const [stress, setStress] = useState(init.stress ?? 2);
  const [focus, setFocus]   = useState(init.focus ?? 3);
  const [sleep, setSleep]   = useState(init.sleep_hours ?? 7);
  const [pain, setPain]     = useState(init.pain ?? 1);
  const [cramps, setCramps] = useState(init.cramps ?? 1);
  const [notes, setNotes]   = useState(init.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [activeTab, setActiveTab] = useState(initialTab || "cycle");

  // ── Nutrition tab state ────────────────────────────────────────────────────
  const [mealType, setMealType]   = useState("lunch");
  const [mealText, setMealText]   = useState("");
  const mealPending = useRef(false);
  const [mealSaving, setMealSaving] = useState(false);
  const [mealSaved, setMealSaved] = useState(false);
  const [mealError, setMealError] = useState(false);
  const [waterError, setWaterError] = useState(false);
  const [waterSaved, setWaterSaved] = useState(null);
  // Drinks
  const [drinkLogs, setDrinkLogs]       = useState([]);
  const [drinkError, setDrinkError] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const active = useRef(false);
  const editingDrink = useRef(false);
  const drinkVersion = useRef(0);
  const [showCustomDrink, setShowCustomDrink] = useState(false);
  const [customDrinkName, setCustomDrinkName] = useState("");
  const [customDrinkMl, setCustomDrinkMl]     = useState(250);
  const [customDrinkCals, setCustomDrinkCals] = useState(0);
  const [loggingDrink, setLoggingDrink]       = useState(false);
  const [drinkSaved, setDrinkSaved]           = useState(false);

  const [visited, setVisited] = useState(() => new Set([initialTab]));
  useEffect(() => {
    if (!visited.has(activeTab)) setVisited(previous => new Set([...previous, activeTab]));
  }, [activeTab, visited]);

  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useEffect(() => {
    if (activeTab !== "nutrition" || !userId) return;
    const version = drinkVersion.current;
    let cancelled = false;
    const load = async () => {
      try {
        await checkOwner(userId);
        const rows = await readManualDay(userId, todayDs, "DrinkLog");
        await checkOwner(userId);
        if (cancelled || version !== drinkVersion.current) return;
        setDrinkLogs(rows);
        setLoadError(false);
      } catch {
        if (!cancelled) setLoadError(true);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [activeTab, userId, retry, todayDs]);

  // ── Save checkin ───────────────────────────────────────────────────────────
  const savingNow = useRef(false);
  const content = useRef(null);
  const original = useRef(null);
  const collectCheckin = () => {
    const exerciseDone = activityTags.length > 0 && !activityTags.includes("Didn't exercise");
    const exerciseType = activityTags.filter(t => t !== "Didn't exercise").join(", ");
    const hairSheddingMap = { "Normal shedding": "Normal", "More than usual": "More than usual", "A lot of shedding": "A lot" };
    const hairSheddingVal = hairShedding ? (hairSheddingMap[hairShedding] || hairShedding) : init.hair_shedding;
    const bloating = symptoms.includes("Bloating") ? 3 : init.bloating ?? 1;
    const headache = symptoms.includes("Headache") ? 3 : init.headache ?? 1;
    const breastTenderness = symptoms.includes("Tender breasts") ? 3 : init.breast_tenderness ?? 1;

    return {
      mood, energy, stress, sleep_hours: sleep, sleep_quality: init.sleep_quality ?? 3,
        focus, pain, cramps, bloating, headache, breast_tenderness: breastTenderness,
        digestion: init.digestion ?? 3, skin: init.skin ?? 3,
        libido: sexTags.includes("High sex drive") ? 5 : sexTags.includes("Low sex drive") ? 1 : init.libido ?? 3,
        social_connection: init.social_connection ?? 3, hydration_glasses: init.hydration_glasses ?? 6,
        exercise_done: exerciseDone, exercise_type: exerciseDone ? exerciseType : undefined,
        exercise_minutes: init.exercise_minutes ?? undefined, exercise_intensity: init.exercise_intensity ?? undefined,
        appetite: init.appetite ?? null, body_temp_feel: init.body_temp_feel ?? null,
        cervical_mucus: discharge || init.cervical_mucus || null,
        skin_condition: skinCondition, breakout_location: init.breakout_location ?? [],
        hair_shedding: hairSheddingVal, scalp_condition: init.scalp_condition ?? null,
        notes, period_flow: periodFlow, period_events: periodEvents, mood_tags: moodTags,
        symptoms, discharge, sex_tags: sexTags, activity_tags: activityTags,
        sleep_quality_tag: sleepQualityTag, digestion_tags: digestionTags,
        meds_tags: medsTags, other_tags: otherTags,
    };
  };
  if (!original.current) original.current = collectCheckin();
  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [activeTab]);

  const close = () => { if (!savingNow.current) onClose(); };
  const handleSave = async () => {
    if (savingNow.current) return;
    savingNow.current = true;
    setSaving(true);
    setSaveError(false);
    const payload = collectCheckin();
    const patch = Object.fromEntries(Object.entries(payload).filter(([key, value]) =>
      value !== undefined && JSON.stringify(original.current[key]) !== JSON.stringify(value)));
    try {
      await onSave(payload, patch);
      savingNow.current = false;
      setSaving(false);
      onClose();
    } catch {
      savingNow.current = false;
      setSaving(false);
      setSaveError(true);
    }
  };

  // ── Nutrition helpers ──────────────────────────────────────────────────────
  const logMeal = async () => {
    const raw_text = mealText.trim();
    if (!raw_text || !userId || mealPending.current) return;
    mealPending.current = true;
    setMealSaving(true);
    setMealSaved(false);
    setMealError(false);
    try {
      await saveManualLog(userId, "MealLog", {
        day_key: todayDs, meal_type: mealType, method: "text", raw_text, portion_size: "medium",
      }, () => active.current);
      setMealText("");
      setMealSaved(true);
      setTimeout(() => setMealSaved(false), 2500);
    } catch {
      setMealError(true);
    } finally {
      mealPending.current = false;
      setMealSaving(false);
    }
  };

  const logDrink = async (type, amount_ml, calories) => {
    if (!userId || editingDrink.current) return;
    if (!Number.isSafeInteger(amount_ml) || amount_ml <= 0 ||
        !Number.isFinite(calories) || calories < 0) {
      setDrinkError("Enter a positive amount in ml and zero or more kcal.");
      return;
    }
    editingDrink.current = true;
    drinkVersion.current++;
    setLoggingDrink(true);
    setDrinkSaved(false);
    setDrinkError("");
    setWaterSaved(null);
    setWaterError(false);
    const water = type === "water";
    try {
      const row = await saveManualLog(userId, water ? "HydrationLog" : "DrinkLog", {
        day_key: todayDs, amount_ml,
        ...(water ? { source: "manual" } : { drink_type: type, calories }),
      }, () => active.current);
      if (water) {
        setWaterSaved(amount_ml);
        setTimeout(() => setWaterSaved(null), 2000);
      } else {
        setDrinkLogs(prev => [...prev.filter(item => item.id !== row.id), row]);
        setDrinkSaved(true);
        setTimeout(() => setDrinkSaved(false), 2000);
      }
      if (hydratingDrinks.has(type)) syncWater(userId, todayDs, row);
      if (type === "other") {
        setCustomDrinkName("");
        setCustomDrinkMl(250);
        setCustomDrinkCals(0);
        setShowCustomDrink(false);
      }
    } catch {
      if (active.current) {
        if (water) setWaterError(true);
        else setDrinkError("We couldn’t confirm your drink. Try again.");
      }
    } finally {
      editingDrink.current = false;
      if (active.current) setLoggingDrink(false);
    }
  };

  const deleteDrink = async id => {
    if (editingDrink.current) return;
    editingDrink.current = true;
    drinkVersion.current++;
    setLoggingDrink(true);
    setDrinkError("");
    try {
      await checkOwner(userId);
      const rows = await readManualDay(userId, todayDs, "DrinkLog");
      const entry = rows.find(item => item.id === id);
      await checkOwner(userId);
      if (!active.current || !entry) throw new Error("Drink changed");
      const result = await base44.entities.DrinkLog.delete(id);
      if (result === false || (result && !loggerReceipt(result))) throw new Error("Removal failed");
      const remaining = await readManualDay(userId, todayDs, "DrinkLog");
      await checkOwner(userId);
      if (!active.current || remaining.some(item => item.id === id)) throw new Error("Unconfirmed removal");
      setDrinkLogs(remaining);
      if (hydratingDrinks.has(entry.drink_type)) syncWater(userId, todayDs);
    } catch {
      if (active.current) setDrinkError("We couldn’t confirm removal. Try again.");
    } finally {
      editingDrink.current = false;
      if (active.current) setLoggingDrink(false);
    }
  };

  const isCheckinTab = CHECKIN_TABS.has(activeTab);

  return (
    <>
      <style>{`
        .checkin-sheet :is(input, textarea) { min-width: 0; max-width: 100%; font-size: 16px !important; }
        .checkin-sheet button { min-height: 44px; overflow-wrap: anywhere; }
        .checkin-sheet :focus-visible { outline: 2px solid var(--plum) !important; outline-offset: 2px; }
        @media (prefers-reduced-motion: reduce) { .checkin-sheet { animation: none !important; } }
        .checkin-sheet { animation: sheet-up 0.3s cubic-bezier(0.32,0.72,0,1) forwards; }
        @keyframes sheet-up { from { transform: translateY(100%); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
        .checkin-content::-webkit-scrollbar { display: none; }
        .checkin-content { -ms-overflow-style: none; scrollbar-width: none; }
        .checkin-rail::-webkit-scrollbar { display: none; }
        .checkin-rail { -ms-overflow-style: none; scrollbar-width: none; }
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>

      <div onClick={close} style={{ position: "fixed", inset: 0, zIndex: 100, backgroundColor: "rgba(42,32,53,0.4)" }} />

      <div role="dialog" aria-modal="true" aria-label="Log your day" className="checkin-sheet"
        onKeyDown={event => {
          if (event.key === "Escape") { event.preventDefault(); close(); return; }
          if (event.key !== "Tab") return;
          const controls = [...event.currentTarget.querySelectorAll("button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href], select:not(:disabled)")]
            .filter(control => control.getClientRects().length);
          const first = controls[0], last = controls.at(-1);
          if (event.target === (event.shiftKey ? first : last)) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus();
          }
        }}
        style={{ position: "fixed", bottom: 0, left: 0, right: 0, zIndex: 101, backgroundColor: "var(--surface)", borderRadius: "28px 28px 0 0", boxShadow: "var(--shadow-lg)", maxHeight: "calc(90svh - env(safe-area-inset-bottom, 0px))", display: "flex", flexDirection: "column" }}>

        {/* Header */}
        <div style={{ flexShrink: 0, padding: "12px 20px 0" }}>
          <div style={{ width: 32, height: 4, borderRadius: 9999, backgroundColor: "var(--border)", margin: "0 auto 16px" }} />
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "14px" }}>
            <div>
              <h2 style={{ fontSize: "18px", color: "var(--plum)", fontWeight: 600, margin: 0 }}>Log your day</h2>
              <p style={{ fontSize: "12px", color: "var(--mauve)", marginTop: 4 }}>Tap a section to log.</p>
            </div>
            <button autoFocus aria-label="Close log" onClick={close} disabled={saving} style={{ width: 44, height: 44, borderRadius: 9999, border: "none", backgroundColor: "var(--ivory-dark)", color: "var(--mauve)", fontSize: "18px", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>x</button>
          </div>
          <div style={{ height: 1, backgroundColor: "var(--border-subtle)" }} />
        </div>

        {/* Body: left rail + right content */}
        <div style={{ flex: 1, overflow: "hidden", display: "flex" }}>

          {/* Vertical tab rail */}
          <div className="checkin-rail" style={{ flexShrink: 0, width: 72, overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", padding: "10px 5px", display: "flex", flexDirection: "column", gap: 2, borderRight: "1px solid var(--border-subtle)" }}>
            {TABS.map(t => (
              <button key={t.id} type="button" onClick={() => setActiveTab(t.id)} aria-pressed={activeTab === t.id} disabled={saving}
                style={{ width: "100%", padding: "9px 3px", borderRadius: 10, border: "none", backgroundColor: activeTab === t.id ? "var(--plum)" : "transparent", color: activeTab === t.id ? "white" : "var(--mauve)", fontSize: 12, fontWeight: 600, textAlign: "center", cursor: "pointer", lineHeight: 1.3, wordBreak: "break-word", transition: "all 0.15s" }}>
                {t.label}
              </button>
            ))}
          </div>

          {/* Scrollable content */}
          <div ref={content} className="checkin-content" style={{ minWidth: 0, flex: 1, overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", padding: "16px 16px 8px" }}>

            {/* CYCLE */}
            {activeTab === "cycle" && (<>
              <ChipSection title="Period flow">
                {["No period","Spotting","Light","Medium","Heavy","Very heavy"].map(v => <Chip key={v} label={v} selected={periodFlow === v} onToggle={() => togglePeriodFlow(v)} />)}
              </ChipSection>
              <ChipSection title="Period start / end">
                {["Period started today","Period ended today"].map(v => <Chip key={v} label={v} selected={periodEvents.includes(v)} onToggle={() => togglePeriodEvents(v)} />)}
              </ChipSection>
              <ChipSection title="Mood">
                {["Calm","Happy","Energetic","Frisky","Mood swings","Irritated","Sad","Anxious","Depressed","Feeling guilty","Obsessive thoughts","Low energy","Apathetic","Confused","Very self-critical"].map(v => <Chip key={v} label={v} selected={moodTags.includes(v)} onToggle={() => toggleMoodTags(v)} />)}
              </ChipSection>
              <ChipSection title="Symptoms">
                {["Everything is fine","Cramps","Tender breasts","Headache","Acne","Backache","Fatigue","Cravings","Insomnia","Abdominal pain","Bloating","Nausea","Vaginal dryness","Constipation","Diarrhea"].map(v => <Chip key={v} label={v} selected={symptoms.includes(v)} onToggle={() => toggleSymptoms(v)} />)}
              </ChipSection>
              <ChipSection title="Vaginal discharge">
                {["No discharge","Creamy","Watery","Sticky","Egg white","Spotting","Unusual","Clumpy white","Gray"].map(v => <Chip key={v} label={v} selected={discharge === v} onToggle={() => toggleDischarge(v)} />)}
              </ChipSection>
              <ChipSection title="Sex and sex drive">
                {["Didn't have sex","Protected sex","Unprotected sex","Oral sex","High sex drive","Neutral sex drive","Low sex drive","Sensual touch"].map(v => <Chip key={v} label={v} selected={sexTags.includes(v)} onToggle={() => toggleSexTags(v)} />)}
              </ChipSection>
            </>)}

            {/* BODY */}
            {activeTab === "body" && (<>
              <ChipSection title="Physical activity">
                {["Didn't exercise","Yoga","Gym","Pilates","Running","Swimming","Cycling","Walking","Aerobics","Team sports"].map(v => <Chip key={v} label={v} selected={activityTags.includes(v)} onToggle={() => toggleActivityTags(v)} />)}
              </ChipSection>
              <ChipSection title="Sleep">
                {["Great sleep","Good sleep","Restless sleep","Couldn't sleep"].map(v => <Chip key={v} label={v} selected={sleepQualityTag === v} onToggle={() => toggleSleepQualityTag(v)} />)}
              </ChipSection>
              <ChipSection title="Digestion">
                {["Normal digestion","Bloated","Nausea","Constipation","Diarrhea"].map(v => <Chip key={v} label={v} selected={digestionTags.includes(v)} onToggle={() => toggleDigestionTags(v)} />)}
              </ChipSection>
              <div style={{ display: "flex", flexDirection: "column", gap: 16, marginBottom: 24 }}>
                <SliderRow label="Cramps" value={cramps} onChange={setCramps} />
                <SliderRow label="Pain level" value={pain} onChange={setPain} />
              </div>
            </>)}

            {/* SKIN */}
            {activeTab === "skin" && (<>
              <ChipSection title="Skin">
                {["Clear","Mild breakout","Moderate breakout","Very oily","Very dry"].map(v => <Chip key={v} label={v} selected={skinCondition === v} onToggle={() => toggleSkinCondition(v)} />)}
              </ChipSection>
              <ChipSection title="Hair">
                {["Normal shedding","More than usual","A lot of shedding"].map(v => <Chip key={v} label={v} selected={hairShedding === v} onToggle={() => toggleHairShedding(v)} />)}
              </ChipSection>
              <ChipSection title="Medication and supplements">
                {["Oral contraceptive taken on time","Oral contraceptive missed","Iron supplement","Vitamin D","Magnesium","Other supplement"].map(v => <Chip key={v} label={v} selected={medsTags.includes(v)} onToggle={() => toggleMedsTags(v)} />)}
              </ChipSection>
            </>)}

            {/* LIFESTYLE */}
            {activeTab === "lifestyle" && (<>
              <ChipSection title="Other">
                {["Stress","Meditation","Journaling","Breathing exercises","Kegel exercises","Travel","Alcohol","Disease or injury"].map(v => <Chip key={v} label={v} selected={otherTags.includes(v)} onToggle={() => toggleOtherTags(v)} />)}
              </ChipSection>
              <div style={{ marginBottom: 24 }}>
                <p style={{ fontSize: "11px", fontWeight: 600, color: "var(--mauve)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: "10px" }}>Notes (optional)</p>
                <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Anything else on your mind today?"
                  style={{ width: "100%", border: "1px solid var(--border)", borderRadius: "16px", padding: "12px", fontSize: "14px", color: "var(--plum)", background: "var(--ivory)", minHeight: "80px", resize: "none", outline: "none", boxSizing: "border-box" }} />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 16, marginBottom: 24 }}>
                <SliderRow label="Energy" value={energy} onChange={setEnergy} />
                <SliderRow label="Stress" value={stress} onChange={setStress} />
                <SliderRow label="Focus" value={focus} onChange={setFocus} />
              </div>
            </>)}

            {/* VITALS */}
            {activeTab === "vitals" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 16, marginBottom: 24 }}>
                <SliderRow label="Mood" value={mood} onChange={setMood} />
                <SliderRow label="Sleep hours" value={sleep} onChange={setSleep} min={4} max={12} unit="h" />
              </div>
            )}

            {/* NUTRITION */}
            {activeTab === "nutrition" && (
              <div>
                {/* Meal */}
                <div style={{ marginBottom: 22 }}>
                  <p style={{ fontSize: 11, fontWeight: 600, color: "var(--mauve)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 10 }}>Meal</p>
                  <div style={{ display: "flex", gap: 6, marginBottom: 8, flexWrap: "wrap" }}>
                    {["breakfast","lunch","dinner","snack"].map(mt => (
                      <button key={mt} onClick={() => setMealType(mt)}
                        style={{ padding: "5px 12px", borderRadius: 9999, fontSize: 11, fontWeight: 600, border: "none", cursor: "pointer", textTransform: "capitalize", backgroundColor: mealType === mt ? "var(--plum)" : "var(--ivory-dark)", color: mealType === mt ? "white" : "var(--mauve)" }}>
                        {mt}
                      </button>
                    ))}
                  </div>
                  <textarea value={mealText} disabled={mealSaving} onChange={e => { setMealSaved(false); setMealText(e.target.value); }}
                    placeholder="e.g. oats with banana and almond milk..."
                    rows={2} style={{ ...inp, resize: "none", marginBottom: 8 }} />
                  <button onClick={logMeal} disabled={!mealText.trim() || mealSaving}
                    style={{ padding: "9px 18px", borderRadius: 9999, backgroundColor: "var(--plum)", color: "white", border: "none", fontSize: 12, fontWeight: 600, cursor: !mealText.trim() ? "default" : "pointer", opacity: !mealText.trim() ? 0.5 : 1, }}>
                    {mealSaving ? "Saving…" : mealSaved ? "Logged" : "Log meal"}
                  </button>
                  {mealError && <p style={{ fontSize: 11, color: "var(--rose-dust)", marginTop: 6 }}>Couldn't log meal. Please try again.</p>}
                </div>

                {/* Water */}
                <div style={{ marginBottom: 22 }}>
                  <p style={{ fontSize: 11, fontWeight: 600, color: "var(--mauve)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 10 }}>Water</p>
                  <div style={{ display: "flex", gap: 8 }}>
                    {[250, 500, 750].map(ml => (
                      <button key={ml} onClick={() => logDrink("water", ml, 0)} disabled={loggingDrink}
                        style={{ flex: 1, padding: "10px 8px", borderRadius: 12, backgroundColor: waterSaved === ml ? "var(--sage-subtle)" : "var(--ivory-dark)", color: waterSaved === ml ? "var(--sage)" : "var(--plum)", border: `1px solid ${waterSaved === ml ? "var(--sage-light)" : "var(--border)"}`, fontSize: 13, fontWeight: 600, cursor: "pointer", }}>
                        {waterSaved === ml ? "Added" : `+${ml}ml`}
                      </button>
                    ))}
                  </div>
                  {waterError && <p role="alert">We couldn’t confirm your water. Try again.</p>}
                  <WaterNotice ownerId={userId} day={todayDs} />
                </div>

                {/* Drinks */}
                <div style={{ marginBottom: 16 }}>
                  <p style={{ fontSize: 11, fontWeight: 600, color: "var(--mauve)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 10 }}>Drinks</p>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
                    {DRINK_TYPES.map(d => (
                      <button key={d.id} onClick={() => logDrink(d.id, d.ml, DRINK_CALS[d.id])} disabled={loggingDrink}
                        style={{ padding: "6px 12px", borderRadius: 9999, border: "1px solid var(--border)", backgroundColor: "var(--ivory-dark)", cursor: loggingDrink ? "default" : "pointer", opacity: loggingDrink ? 0.5 : 1 }}>
                        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--plum)", }}>{d.label}</span>
                        {DRINK_CALS[d.id] > 0 && <span style={{ fontSize: 10, color: "var(--mauve)", marginLeft: 4 }}>~{DRINK_CALS[d.id]} kcal</span>}
                      </button>
                    ))}
                  </div>

                  {/* Custom drink toggle */}
                  <button onClick={() => setShowCustomDrink(v => !v)}
                    style={{ fontSize: 12, fontWeight: 600, color: "var(--rose-dust)", background: "none", border: "none", cursor: "pointer", marginBottom: showCustomDrink ? 10 : 0 }}>
                    {showCustomDrink ? "Hide custom drink" : "+ Custom drink"}
                  </button>
                  {showCustomDrink && (
                    <div style={{ backgroundColor: "var(--ivory)", borderRadius: 14, padding: 12, border: "1px solid var(--border)", marginBottom: 8 }}>
                      <p>We save the amount and calories under Other. The custom name is temporary.</p>
                      <input disabled={loggingDrink} value={customDrinkName} onChange={e => setCustomDrinkName(e.target.value)} placeholder="Drink name (e.g. matcha latte)" style={{ ...inp, marginBottom: 8 }} />
                      <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                        <div style={{ flex: 1 }}>
                          <p style={{ fontSize: 10, color: "var(--mauve)", marginBottom: 4 }}>Size (ml)</p>
                          <input type="number" disabled={loggingDrink} min="1" value={customDrinkMl} onChange={e => setCustomDrinkMl(e.target.value)} style={{ ...inp }} />
                        </div>
                        <div style={{ flex: 1 }}>
                          <p style={{ fontSize: 10, color: "var(--mauve)", marginBottom: 4 }}>Calories</p>
                          <input type="number" disabled={loggingDrink} min="0" value={customDrinkCals} onChange={e => setCustomDrinkCals(e.target.value)} style={{ ...inp }} />
                        </div>
                      </div>
                      <button onClick={() => logDrink("other", Number(customDrinkMl), Number(customDrinkCals))}
                        disabled={!customDrinkName.trim() || loggingDrink}
                        style={{ width: "100%", padding: "9px", borderRadius: 9999, backgroundColor: "var(--plum)", color: "white", border: "none", fontSize: 12, fontWeight: 600, cursor: "pointer", opacity: !customDrinkName.trim() ? 0.5 : 1 }}>
                        {loggingDrink ? "Logging..." : "Log drink"}
                      </button>
                    </div>
                  )}

                  {drinkSaved && <p style={{ fontSize: 11, color: "var(--sage)", marginTop: 4 }}>Drink logged</p>}
                  {drinkError && <p role="alert">{drinkError}</p>}
                  {loadError && <p role="alert">We couldn’t load today’s drinks. <button onClick={() => setRetry(n => n + 1)}>Try again</button></p>}

                  {/* Today's drinks list */}
                  {drinkLogs.length > 0 && (
                    <div style={{ marginTop: 10 }}>
                      <p style={{ fontSize: 10, color: "var(--mauve)", marginBottom: 6 }}>Today</p>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        {drinkLogs.map(log => (
                          <div key={log.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", backgroundColor: "var(--ivory)", borderRadius: 10, padding: "6px 10px" }}>
                            <div>
                              <span style={{ fontSize: 12, fontWeight: 600, color: "var(--plum)", textTransform: "capitalize" }}>{String(log.drink_type || "Other").replace(/_/g, " ")}</span>
                              {log.calories > 0 && <span style={{ fontSize: 10, color: "var(--mauve)", marginLeft: 6 }}>{log.calories} kcal</span>}
                              {log.amount_ml && <span style={{ fontSize: 10, color: "var(--mauve)", marginLeft: 6 }}>{log.amount_ml}ml</span>}
                            </div>
                            <button disabled={loggingDrink} aria-label={`Remove ${log.drink_type || "drink"}`} onClick={() => deleteDrink(log.id)} style={{ border: "none", background: "none", cursor: "pointer", color: "var(--mauve)", fontSize: 14, lineHeight: 1 }}>x</button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <a href="/Nutrition" onClick={onClose}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600, color: "var(--rose-dust)", textDecoration: "none" }}>
                  Open full Nutrition
                </a>
              </div>
            )}

            {["Pregnancy", "Menopause"].map(name => {
              const stage = name.toLowerCase();
              return visited.has(stage) && (
                <div key={stage} hidden={activeTab !== stage}>
                  <DailyCareForm name={name} owner={userId} date={todayDs} onClose={onClose} />
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="fw-sheet-safe" style={{ flexShrink: 0, padding: "12px 20px 28px", borderTop: "1px solid var(--border-subtle)" }}>
          {isCheckinTab ? (
            <>
              {saveError && (
                <p role="alert" style={{ fontSize: 12, color: "var(--rose-dust)", textAlign: "center", marginBottom: 8 }}>
                  We couldn’t confirm your check-in. Check today’s log before retrying.
                </p>
              )}
              <button onClick={handleSave} disabled={saving}
                style={{ width: "100%", height: 52, borderRadius: 9999, backgroundColor: "var(--plum)", color: "white", border: "none", fontSize: "15px", fontWeight: 600, cursor: saving ? "default" : "pointer", opacity: saving ? 0.75 : 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                {saving && <div style={{ width: 16, height: 16, border: "2px solid rgba(255,255,255,0.4)", borderTopColor: "white", borderRadius: "50%", animation: "spin 0.7s linear infinite" }} />}
                {saving ? "Saving..." : "Save check-in"}
              </button>
            </>
          ) : (
            <button onClick={close}
              style={{ width: "100%", height: 52, borderRadius: 9999, backgroundColor: "var(--ivory-dark)", color: "var(--plum)", border: "1.5px solid var(--border)", fontSize: "15px", fontWeight: 600, cursor: "pointer" }}>
              Done
            </button>
          )}
        </div>

      </div>
    </>
  );
}
