import { useState } from "react";
import { format, parseISO, differenceInCalendarDays } from "date-fns";
import { careInsight, useStageAction } from "./stageData";
import useCareForms from "./useCareForms";
import { DailyPermissions } from "./DailyCareForm";
import StageTools from "./StageTools";
import { hasAiConsent } from "@/utils/consent";
import SupportMetricSlider from "./SupportMetricSlider";
import SupportInsightCard from "./SupportInsightCard";
import { Check, Loader2 } from "lucide-react";
import PregnancyWeekCard from "./PregnancyWeekCard";
import KickTrackerSection from "./KickTrackerSection";
import ContractionTimerSection from "./ContractionTimerSection";
import TeenSafetyNudge from "@/components/compliance/TeenSafetyNudge";

const FOCUSES = ["Sleep", "Nausea", "Movement", "Nutrition", "Birth prep", "Calm", "Pelvic health", "Breastfeeding prep"];
const inp = { width: "100%", padding: 12, borderRadius: 12, border: "1px solid var(--border)", backgroundColor: "var(--ivory)", color: "var(--plum)", fontSize: 13, outline: "none", resize: "none", boxSizing: "border-box" };
const card = { backgroundColor: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 16, boxShadow: "var(--shadow-sm)" };

// Baby size comparisons by week
const BABY_SIZE = {
  4: { fruit: "Poppy seed", size: "0.4mm", emoji: "🌱" }, 6: { fruit: "Sweet pea", size: "6mm", emoji: "🫛" },
  8: { fruit: "Raspberry", size: "1.6cm", emoji: "🍓" }, 10: { fruit: "Strawberry", size: "3cm", emoji: "🍓" },
  12: { fruit: "Lime", size: "5cm", emoji: "🍋‍🟩" }, 14: { fruit: "Lemon", size: "8.5cm", emoji: "🍋" },
  16: { fruit: "Avocado", size: "11.5cm", emoji: "🥑" }, 18: { fruit: "Sweet potato", size: "14cm", emoji: "🍠" },
  20: { fruit: "Banana", size: "16cm", emoji: "🍌" }, 22: { fruit: "Papaya", size: "27cm", emoji: "🫐" },
  24: { fruit: "Corn", size: "30cm", emoji: "🌽" }, 26: { fruit: "Lettuce", size: "35cm", emoji: "🥬" },
  28: { fruit: "Aubergine", size: "37cm", emoji: "🍆" }, 30: { fruit: "Cucumber", size: "40cm", emoji: "🥒" },
  32: { fruit: "Squash", size: "42cm", emoji: "🎃" }, 34: { fruit: "Cantaloupe", size: "45cm", emoji: "🍈" },
  36: { fruit: "Honeydew", size: "47cm", emoji: "🍈" }, 38: { fruit: "Leek", size: "49cm", emoji: "🧅" },
  40: { fruit: "Watermelon", size: "51cm", emoji: "🍉" },
};

function getBabySize(week) {
  const weeks = Object.keys(BABY_SIZE).map(Number).sort((a, b) => a - b);
  const w = weeks.reduce((prev, cur) => (cur <= week ? cur : prev), weeks[0]);
  return BABY_SIZE[w] || BABY_SIZE[40];
}

const TRIMESTER_INFO = {
  first:  { weeks: "Weeks 1–12", color: "#C4849A", bg: "#F5ECF0", tip: "Nausea, fatigue, and implantation are common. Folate, rest, and hydration are your priorities." },
  second: { weeks: "Weeks 13–26", color: "#7A9E8E", bg: "#EBF2EF", tip: "Energy often returns. Baby's movements begin. Focus on iron, calcium, and gentle exercise." },
  third:  { weeks: "Weeks 27–40", color: "#B89E6A", bg: "#F5F0E6", tip: "Preparing for birth. Rest often, focus on birth prep, pelvic floor, and nesting." },
  postpartum: { weeks: "After birth", color: "#8A7E88", bg: "#F0EBF0", tip: "Recovery and bonding. Prioritise sleep, nutrition, and asking for support." },
};

const NUTRITION_BY_TRIMESTER = {
  first:  ["Folic acid 400mcg daily", "Iron-rich foods (spinach, lentils)", "Vitamin B6 for nausea relief", "Avoid raw fish, soft cheese, alcohol", "Stay hydrated — aim 2L+ water"],
  second: ["Iron 27mg/day (meat, beans, fortified cereals)", "Calcium 1000mg/day (dairy, leafy greens)", "Omega-3 DHA for brain development", "Protein 70–100g/day", "Vitamin D 600 IU/day"],
  third:  ["Magnesium for leg cramps", "Fibre for constipation", "Iron continues to be key", "Smaller more frequent meals", "Vitamin K for birth preparation"],
  postpartum: ["Iodine for breastfeeding", "Continue prenatal vitamins", "Collagen & zinc for healing", "Oat-based foods to support milk", "Iron to recover from birth blood loss"],
};

const HOSPITAL_BAG = [
  "Birth plan copies", "ID & insurance cards", "Phone charger", "Maternity notes / records",
  "Comfortable outfit for labour", "Nightgown / pyjamas (front-opening)", "Toiletries & lip balm",
  "Snacks & drinks for partner", "Baby's first outfit", "Car seat (installed)", "Nappies & wipes",
  "Receiving blankets", "Going-home outfit for you", "Breast pads & nipple cream",
];

function HospitalBagChecklist({ ownerId }) {
  const key = "hospital_bag:" + ownerId;
  const read = () => {
    const items = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(items) || items.some(item => !HOSPITAL_BAG.includes(item))) throw new Error("Bag unavailable");
    return items;
  };
  const [checked, setChecked] = useState(() => {
    try { return read(); } catch { return null; }
  });
  const action = useStageAction(ownerId, "We couldn’t confirm this checklist on your device. Try again.");
  const toggle = (item) => {
    action.run(() => {
      const current = read();
      const next = current.includes(item) ? current.filter(i => i !== item) : [...current, item];
      localStorage.setItem(key, JSON.stringify(next));
      if (JSON.stringify(read()) !== JSON.stringify(next)) throw new Error("Bag not saved");
      return next;
    }, setChecked);
  };
  if (!checked) return <div role="alert">We couldn’t read this checklist.
    <button onClick={() => action.run(read, setChecked)} disabled={action.saving}>Try again</button>
  </div>;
  return (
    <div style={card}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <p style={{ fontSize: 14, fontWeight: 700, color: "var(--plum)" }}>Hospital bag checklist</p>
        <span style={{ fontSize: 11, color: "var(--mauve)" }}>{checked.length}/{HOSPITAL_BAG.length}</span>
      </div>
      {action.error && <p role="alert">{action.error}</p>}
      <p>Saved on this device.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {HOSPITAL_BAG.map(item => (
          <button key={item} onClick={() => toggle(item)} disabled={action.saving} aria-pressed={checked.includes(item)}
            style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 10, backgroundColor: checked.includes(item) ? "var(--sage-subtle)" : "var(--ivory)", border: "none", cursor: "pointer", textAlign: "left" }}>
            <div style={{ width: 18, height: 18, borderRadius: 5, backgroundColor: checked.includes(item) ? "var(--sage)" : "var(--border)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              {checked.includes(item) && <Check style={{ width: 10, height: 10, color: "white" }} />}
            </div>
            <span style={{ fontSize: 12, color: checked.includes(item) ? "var(--mauve)" : "var(--plum)", textDecoration: checked.includes(item) ? "line-through" : "none", }}>{item}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export default function PregnancySupportTab({ user, accountProfile, initial, section, onSection }) {
  const { profile, profileForm, setProfileForm, logForm, setLogForm, logs, setup, daily,
    toggleFocus, saveProfile, saveTodayLog } = useCareForms(user, initial, "Pregnancy",
    { due_date: "", pregnancy_week: "", trimester: "first", care_focus: [], birth_preferences: "", notes: "" },
    { energy: 3, mood: 3, sleep_quality: 3, nausea: 1, pelvic_pain: 1, swelling: 1, movement_notes: "", notes: "" }, accountProfile);
  const [aiInsight, setAiInsight] = useState(null);
  const insight = useStageAction(user.id, "We couldn’t confirm your AI settings or load this update. Please try again.");
  const loadingAi = insight.saving;
  const canGenerate = hasAiConsent(accountProfile) && accountProfile.consent_health_data === true;

  const [setupError, setSetupError] = useState("");
  const saveSetup = () => {
    const { pregnancy_week: weekInput, ...fields } = profileForm;
    const week = Number(weekInput);
    if (weekInput !== "" && (!Number.isInteger(week) || week < 1 || week > 42)) {
      setSetupError("Enter a whole week from 1 to 42.");
      return;
    }
    setSetupError("");
    if (weekInput !== "") fields.pregnancy_week = week;
    else if (profile?.pregnancy_week != null) fields.pregnancy_week = null;
    saveProfile(fields);
  };
  const getWeeklyAiUpdate = async () => {
    if (!profile?.pregnancy_week) return;
    const prompt = `Write a warm weekly reflection for pregnancy week ${profile.pregnancy_week} (${profile.trimester} trimester).
Use three short paragraphs about everyday routines, a gentle self-care idea and something to celebrate.
Avoid medical claims, predictions about the baby, diagnosis or treatment advice.`;
    insight.run(check => careInsight(user.id, prompt, check), setAiInsight);
  };

  const week = profile?.trimester === "postpartum" ? null : profile?.pregnancy_week || null;
  const babySize = week ? getBabySize(week) : null;
  const triInfo = TRIMESTER_INFO[profile?.trimester || "first"];
  const dueDate = profile?.trimester !== "postpartum" && profile?.due_date ? parseISO(profile.due_date) : null;
  const daysUntilDue = dueDate ? differenceInCalendarDays(dueDate, new Date()) : null;
  const nutritionTips = NUTRITION_BY_TRIMESTER[profile?.trimester || "first"];

  const SECTIONS = [
    { id: "overview", label: "Overview" },
    { id: "checkin", label: "Daily log" },
    { id: "nutrition", label: "Nutrition" },
    { id: "kicks", label: "Kicks" },
    { id: "contractions", label: "Contractions" },
    { id: "bag", label: "Bag" },
    { id: "setup", label: "Setup" },
  ];

  const activeSection = SECTIONS.some(item => item.id === section) ? section : "overview";
  return (
    <div className="space-y-4">
      {/* Sprint C C3 — teen safety nudge for pregnancy surface. Sits at top
          so under-18 users see the trusted-adult prompt before any week-by-
          week pregnancy detail loads. */}
      <TeenSafetyNudge profile={accountProfile} surface="pregnancy" />
      <StageTools sections={SECTIONS} active={activeSection} onSelect={onSection} />
      {/* Hero stats */}
      <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
        {[
          { label: "Week", value: week ? `Week ${week}` : "—", color: triInfo.color, bg: triInfo.bg },
          { label: "Trimester", value: profile?.trimester?.replace("_", " ") || "Set up", color: triInfo.color, bg: triInfo.bg },
          { label: "Due in", value: daysUntilDue !== null ? (daysUntilDue > 0 ? `${daysUntilDue}d` : daysUntilDue === 0 ? "Today" : "—") : "—", color: "#7A9E8E", bg: "#EBF2EF" },
          { label: "Baby size", value: babySize ? babySize.emoji : "—", color: "var(--mauve)", bg: "var(--mauve-subtle)" },
        ].map(s => (
          <div key={s.label} style={{ backgroundColor: s.bg, border: `1px solid ${s.color}30`, borderRadius: 16, padding: "14px", textAlign: "center" }}>
            <p style={{ fontSize: 22, fontWeight: 700, color: s.color, }}>{s.value}</p>
            <p style={{ fontSize: 10, color: s.color, opacity: 0.7, textTransform: "uppercase", letterSpacing: "0.1em", }}>{s.label}</p>
          </div>
        ))}
      </div>

      {/* Baby size card */}
      {babySize && (
        <div style={{ backgroundColor: "var(--rose-dust-subtle)", border: "1px solid var(--rose-dust-light)", borderRadius: 16, padding: "16px 20px", display: "flex", alignItems: "center", gap: 16 }}>
          <span style={{ fontSize: 42 }}>{babySize.emoji}</span>
          <div>
            <p style={{ fontSize: 15, fontWeight: 700, color: "var(--plum)", }}>Your baby is the size of a {babySize.fruit}</p>
            <p style={{ fontSize: 12, color: "var(--mauve)", marginTop: 2 }}>About {babySize.size} — Week {week}</p>
            <p style={{ fontSize: 12, color: "var(--rose-dust)", marginTop: 4 }}>{triInfo.tip}</p>
          </div>
        </div>
      )}

      {/* Overview */}
      {activeSection === "overview" && (
        <div className="space-y-4">
          {week && <PregnancyWeekCard profile={profile} />}
          <SupportInsightCard user={user} accountProfile={accountProfile} mode="pregnancy" profile={profile} logs={logs} />

          {/* Weekly AI update */}
          <div style={card}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <p style={{ fontSize: 14, fontWeight: 700, color: "var(--plum)" }}>{week ? `Week ${week} update` : "Weekly update"}</p>
              <button onClick={getWeeklyAiUpdate} disabled={loadingAi || !week || !canGenerate}
                style={{ fontSize: 11, fontWeight: 600, backgroundColor: "var(--rose-dust)", color: "white", border: "none", borderRadius: 9999, padding: "5px 12px", cursor: "pointer", display: "flex", alignItems: "center", gap: 5, opacity: !week ? 0.4 : 1 }}>
                {loadingAi ? <Loader2 style={{ width: 12, height: 12, animation: "spin 0.7s linear infinite" }} /> : null}
                {loadingAi ? "Generating…" : "Get update"}
              </button>
            </div>
            {insight.error && <p role="alert">{insight.error}</p>}
            {!canGenerate ? <p>Enable AI insights and Health data in Settings to use this tool.</p> : aiInsight ? (
              <p style={{ fontSize: 13, color: "var(--plum)", lineHeight: 1.7, whiteSpace: "pre-line" }}>{aiInsight}</p>
            ) : (
              <p style={{ fontSize: 12, color: "var(--mauve)" }}>Tap "Get update" for a personalised week-by-week summary.</p>
            )}
          </div>

          {/* Recent logs */}
          <div style={card}>
            <p style={{ fontSize: 14, fontWeight: 700, color: "var(--plum)", marginBottom: 12 }}>Recent logs</p>
            {logs.length === 0 ? <p style={{ fontSize: 12, color: "var(--mauve)", textAlign: "center", padding: "12px 0" }}>No logs yet — save your first one in Daily log.</p> : (
              <div className="space-y-2">
                {logs.slice(0, 5).map(item => (
                  <div key={item.id} style={{ backgroundColor: "var(--ivory)", borderRadius: 10, padding: "10px 14px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <p style={{ fontSize: 12, fontWeight: 600, color: "var(--plum)" }}>{format(parseISO(item.date), "EEE MMM d")}</p>
                      <p style={{ fontSize: 11, color: "var(--rose-dust)" }}>Nausea {item.nausea == null ? "—" : item.nausea + "/5"}</p>
                    </div>
                    <p style={{ fontSize: 11, color: "var(--mauve)", marginTop: 2 }}>Energy {item.energy == null ? "—" : item.energy + "/5"} · Mood {item.mood == null ? "—" : item.mood + "/5"} · Sleep {item.sleep_quality == null ? "—" : item.sleep_quality + "/5"}</p>
                    {item.movement_notes && <p style={{ fontSize: 11, color: "var(--plum)", marginTop: 4, fontStyle: "italic" }}>"{item.movement_notes}"</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Daily log */}
      {activeSection === "checkin" && (
        <fieldset disabled={daily.saving || !daily.allowed.health} style={{ ...card, minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
          <p style={{ fontSize: 14, fontWeight: 700, color: "var(--plum)" }}>Today's support check-in</p>
          <SupportMetricSlider disabled={!daily.allowed.mood} label="Energy" value={logForm.energy} onChange={v => setLogForm(c => ({ ...c, energy: v }))} />
          <SupportMetricSlider disabled={!daily.allowed.mood} label="Mood" value={logForm.mood} onChange={v => setLogForm(c => ({ ...c, mood: v }))} />
          <SupportMetricSlider label="Sleep quality" value={logForm.sleep_quality} onChange={v => setLogForm(c => ({ ...c, sleep_quality: v }))} />
          <SupportMetricSlider label="Nausea (1=none, 5=severe)" value={logForm.nausea} onChange={v => setLogForm(c => ({ ...c, nausea: v }))} />
          <SupportMetricSlider label="Pelvic discomfort" value={logForm.pelvic_pain} onChange={v => setLogForm(c => ({ ...c, pelvic_pain: v }))} />
          <SupportMetricSlider label="Swelling" value={logForm.swelling} onChange={v => setLogForm(c => ({ ...c, swelling: v }))} />
          <textarea rows={2} placeholder="Movement, kicks, or body notes" value={logForm.movement_notes} onChange={e => setLogForm(c => ({ ...c, movement_notes: e.target.value }))} style={inp} />
          <textarea rows={2} placeholder="Anything else from today" value={logForm.notes} onChange={e => setLogForm(c => ({ ...c, notes: e.target.value }))} style={{ ...inp, backgroundColor: "var(--rose-dust-subtle)" }} />
          <DailyPermissions permissions={daily.allowed} />
          {daily.error && <p role="alert">{daily.error}</p>}
          {daily.saved && <p role="status">Today’s log saved</p>}
          <button onClick={saveTodayLog} className="btn-primary w-full py-3 text-sm">{daily.saving ? "Saving..." : "Save today's log"}</button>
        </fieldset>
      )}

      {/* Nutrition */}
      {activeSection === "nutrition" && (
        <div className="space-y-4">
          <div style={card}>
            <p style={{ fontSize: 14, fontWeight: 700, color: "var(--plum)", marginBottom: 4 }}>Nutrition for {profile?.trimester?.replace("_", " ") || "pregnancy"}</p>
            <p style={{ fontSize: 12, color: "var(--mauve)", marginBottom: 12 }}>Evidence-based priorities for this trimester</p>
            {nutritionTips.map((tip, i) => (
              <div key={i} style={{ display: "flex", gap: 10, marginBottom: 8, alignItems: "flex-start" }}>
                <div style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: triInfo.color, flexShrink: 0, marginTop: 5 }} />
                <p style={{ fontSize: 13, color: "var(--plum)", lineHeight: 1.5 }}>{tip}</p>
              </div>
            ))}
          </div>
          <div style={{ ...card, backgroundColor: "#FFF8EE", borderColor: "#F5DFA8" }}>
            <p style={{ fontSize: 13, fontWeight: 700, color: "#7A5A20", marginBottom: 6 }}>⚠️ Always avoid during pregnancy</p>
            {["Raw/undercooked meat, fish, or eggs", "Unpasteurised dairy and soft cheeses", "High-mercury fish (swordfish, shark, tilefish)", "Alcohol", "High-dose vitamin A supplements", "Liver and liver products (excess vitamin A)", "Unwashed raw produce", "Deli meats unless heated through"].map((item, i) => (
              <p key={i} style={{ fontSize: 12, color: "#7A5A20", lineHeight: 1.6 }}>• {item}</p>
            ))}
          </div>
        </div>
      )}

      {/* Kick counter */}
      {activeSection === "kicks" && <KickTrackerSection user={user} />}

      {/* Contraction timer */}
      {activeSection === "contractions" && <ContractionTimerSection user={user} />}

      {/* Hospital bag */}
      {activeSection === "bag" && <HospitalBagChecklist ownerId={user.id} />}

      {/* Setup */}
      {activeSection === "setup" && (
        <fieldset disabled={setup.saving} style={{ ...card, minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
          <p style={{ fontSize: 14, fontWeight: 700, color: "var(--plum)" }}>Pregnancy setup</p>
          <div>
            <p style={{ fontSize: 11, color: "var(--mauve)", marginBottom: 4 }}>Due date</p>
            <input type="date" aria-label="Due date" value={profileForm.due_date} onChange={e => setProfileForm(c => ({ ...c, due_date: e.target.value }))} style={{ ...inp, resize: undefined }} />
          </div>
          <div>
            <p style={{ fontSize: 11, color: "var(--mauve)", marginBottom: 4 }}>Current pregnancy week</p>
            <input type="number" aria-label="Current pregnancy week" min="1" max="42" placeholder="e.g. 20" value={profileForm.pregnancy_week} onChange={e => setProfileForm(c => ({ ...c, pregnancy_week: e.target.value }))} style={{ ...inp, resize: undefined }} />
          </div>
          <select aria-label="Trimester" value={profileForm.trimester} onChange={e => setProfileForm(c => ({ ...c, trimester: e.target.value }))} style={{ ...inp, resize: undefined }}>
            <option value="first">First trimester (Weeks 1–12)</option>
            <option value="second">Second trimester (Weeks 13–26)</option>
            <option value="third">Third trimester (Weeks 27–40)</option>
            <option value="postpartum">Postpartum</option>
          </select>
          <div>
            <p style={{ fontSize: 11, color: "var(--mauve)", marginBottom: 8 }}>Care focus areas</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {FOCUSES.map(f => (
                <button key={f} aria-pressed={profileForm.care_focus.includes(f)} onClick={() => toggleFocus(f)}
                  style={{ padding: "6px 14px", borderRadius: 9999, fontSize: 12, fontWeight: 600, cursor: "pointer", border: "none",
                    backgroundColor: profileForm.care_focus.includes(f) ? "var(--rose-dust)" : "var(--ivory-dark)",
                    color: profileForm.care_focus.includes(f) ? "white" : "var(--mauve)" }}>
                  {f}
                </button>
              ))}
            </div>
          </div>
          <textarea rows={2} placeholder="Birth preferences or support notes" value={profileForm.birth_preferences} onChange={e => setProfileForm(c => ({ ...c, birth_preferences: e.target.value }))} style={inp} />
          <textarea rows={2} placeholder="Important notes" value={profileForm.notes} onChange={e => setProfileForm(c => ({ ...c, notes: e.target.value }))} style={{ ...inp, backgroundColor: "var(--rose-dust-subtle)" }} />
          {(setupError || setup.error) && <p role="alert">{setupError || setup.error}</p>}
          <button onClick={saveSetup} className="btn-primary w-full py-3 text-sm">{setup.saving ? "Saving..." : "Save setup"}</button>
        </fieldset>
      )}
    </div>
  );
}
