import { useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { X, Plus, Check, Clock, Droplets, Activity, Heart, Pill, ClipboardList } from "lucide-react";
import { format } from "date-fns";
import { useLocalDay } from "@/hooks/useLocalDay";
import { checkPlannerOwner } from "@/components/planner-elite/plannerDay";
import { changeTrackEntry, createTrackEntry, rowsFor } from "@/pages/trackData";
import { createDayTask, changeDayTask, readDayTasks } from "./dayTasks";

const TABS = [
  { id: "summary",  label: "Summary",  Icon: ClipboardList },
  { id: "checkin",  label: "Check-in", Icon: Heart },
  { id: "cycle",    label: "Cycle",    Icon: Droplets },
  { id: "symptoms", label: "Symptoms", Icon: Activity },
  { id: "tasks",    label: "Tasks",    Icon: Check },
  { id: "meds",     label: "Meds",     Icon: Pill },
];

const CATEGORY_STYLES = {
  work:     { bg: "#E8F0FF", color: "#5B7FC4", label: "Work" },
  personal: { bg: "var(--rose-dust-subtle)", color: "var(--rose-dust)", label: "Personal" },
  wellness: { bg: "var(--sage-subtle)", color: "var(--sage)", label: "Wellness" },
  social:   { bg: "var(--mauve-subtle)", color: "var(--mauve)", label: "Social" },
};

const FLOW_OPTIONS   = ["light", "medium", "heavy"];
const PERIOD_TYPES   = [{ v: "PeriodStart", l: "Period Start" }, { v: "PeriodEnd", l: "Period End" }, { v: "Spotting", l: "Spotting" }];
const SEVERITY_LABELS = ["", "Mild", "Moderate", "Significant", "Severe", "Extreme"];
const COMMON_SYMPTOMS = ["cramps", "bloating", "headache", "fatigue", "mood swings", "breast tenderness", "back pain", "acne", "nausea", "insomnia", "anxiety", "brain fog", "hot flashes", "night sweats"];

const sLabel = { fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--mauve)", marginBottom: 8 };
const inp = { border: "1.5px solid var(--border)", borderRadius: 12, padding: "10px 12px", fontSize: 13, color: "var(--plum)", backgroundColor: "var(--ivory)", outline: "none", width: "100%", boxSizing: "border-box" };

// ── Summary Tab ──────────────────────────────────────────────────────────────
function SummaryTab({ dayData }) {
  const { checkin, symptoms, habitLogs, tasks, meds, cycleEvents } = dayData;
  const hasAnything = checkin || symptoms?.length || habitLogs?.some(h => h.completed) || tasks?.length || meds?.length || cycleEvents?.length;

  if (!hasAnything) return (
    <div style={{ textAlign: "center", padding: "32px 0" }}>
      <p style={{ fontSize: 13, color: "var(--mauve)", }}>Nothing logged for this day yet.</p>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {/* Check-in summary */}
      {checkin && (
        <div style={{ backgroundColor: "var(--ivory)", borderRadius: 14, padding: "12px 14px" }}>
          <p style={sLabel}>Check-in</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
            {[["Mood", checkin.mood, "/5"], ["Energy", checkin.energy, "/5"], ["Stress", checkin.stress, "/5"], ["Sleep", checkin.sleep_hours, "h"]].map(([l, v, u]) => (
              <div key={l} style={{ textAlign: "center" }}>
                <p style={{ fontSize: 18, fontWeight: 700, color: "var(--plum)", lineHeight: 1 }}>{v ?? "—"}<span style={{ fontSize: 10, color: "var(--mauve)" }}>{u}</span></p>
                <p style={{ fontSize: 10, color: "var(--mauve)", marginTop: 2, }}>{l}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Cycle events */}
      {cycleEvents?.length > 0 && (
        <div style={{ backgroundColor: "var(--rose-dust-subtle)", borderRadius: 14, padding: "12px 14px" }}>
          <p style={{ ...sLabel, color: "var(--rose-dust)" }}>Cycle</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {cycleEvents.map(e => (
              <span key={e.id} style={{ fontSize: 12, fontWeight: 500, padding: "4px 10px", borderRadius: 9999, backgroundColor: "var(--surface)", border: "1px solid var(--border)", color: "var(--rose-dust)", }}>
                {e.type.replace(/([A-Z])/g, ' $1').trim()}{e.flow_level ? ` · ${e.flow_level}` : ""}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Symptoms */}
      {symptoms?.length > 0 && (
        <div style={{ backgroundColor: "var(--ivory)", borderRadius: 14, padding: "12px 14px" }}>
          <p style={sLabel}>Symptoms</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {symptoms.map(s => (
              <span key={s.id} style={{ fontSize: 12, fontWeight: 500, padding: "4px 10px", borderRadius: 9999, backgroundColor: "var(--rose-dust-subtle)", color: "var(--rose-dust)", textTransform: "capitalize" }}>
                {s.symptom_type}{s.severity ? ` · ${SEVERITY_LABELS[s.severity] || s.severity}` : ""}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Habits */}
      {habitLogs?.some(h => h.completed) && (
        <div style={{ backgroundColor: "var(--ivory)", borderRadius: 14, padding: "12px 14px" }}>
          <p style={sLabel}>Habits completed</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {habitLogs.filter(h => h.completed).map(h => (
              <span key={h.id} style={{ fontSize: 12, fontWeight: 500, padding: "4px 10px", borderRadius: 9999, backgroundColor: "var(--sage-subtle)", color: "var(--sage)", }}>
                {h.habit_name || h.habit_type}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Tasks */}
      {tasks?.length > 0 && (
        <div style={{ backgroundColor: "var(--ivory)", borderRadius: 14, padding: "12px 14px" }}>
          <p style={sLabel}>Tasks — {tasks.filter(t => t.completed).length}/{tasks.length} done</p>
          {tasks.map(t => (
            <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
              <div style={{ width: 16, height: 16, borderRadius: 5, backgroundColor: t.completed ? "var(--sage)" : "var(--border)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                {t.completed && <Check style={{ width: 9, height: 9, color: "white" }} />}
              </div>
              <span style={{ fontSize: 13, color: t.completed ? "var(--mauve)" : "var(--plum)", textDecoration: t.completed ? "line-through" : "none" }}>{t.title}</span>
            </div>
          ))}
        </div>
      )}

      {/* Meds */}
      {meds?.length > 0 && (
        <div style={{ backgroundColor: "var(--ivory)", borderRadius: 14, padding: "12px 14px" }}>
          <p style={sLabel}>Medications</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {meds.map(m => (
              <span key={m.id} style={{ fontSize: 12, fontWeight: 500, padding: "4px 10px", borderRadius: 9999, backgroundColor: "var(--mauve-subtle)", color: "var(--mauve)", }}>
                {m.item_name}{m.dose ? ` · ${m.dose}` : ""}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Check-in Tab ─────────────────────────────────────────────────────────────
function CheckinTab({ dayData, save, saving }) {
  const existing = dayData.checkin;
  const [values, setValues] = useState({
    mood: existing?.mood ?? "", energy: existing?.energy ?? "",
    stress: existing?.stress ?? "", sleep_hours: existing?.sleep_hours ?? "",
    notes: existing?.notes ?? "",
  });

  const sliders = [
    { key: "mood", label: "Mood" },
    { key: "energy", label: "Energy" },
    { key: "stress", label: "Stress" },
  ];

  const handleSave = async () => {
    const payload = {
      ...values,
      mood: values.mood !== "" ? Number(values.mood) : undefined,
      energy: values.energy !== "" ? Number(values.energy) : undefined,
      stress: values.stress !== "" ? Number(values.stress) : undefined,
      sleep_hours: values.sleep_hours !== "" ? Number(values.sleep_hours) : undefined,
    };
    const fields = Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== undefined));
    if (fields.sleep_hours != null && (fields.sleep_hours < 0 || fields.sleep_hours > 24)) return;
    await save("DailyCheckins", fields, existing, "Check-in saved");
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {sliders.map(({ key, label }) => (
        <div key={key}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--plum)", }}>{label}</span>
            <span style={{ fontSize: 12, fontWeight: 700, color: "var(--rose-dust)", }}>{values[key] === "" ? "—" : values[key]}/5</span>
          </div>
          <input type="range" min="1" max="5" value={values[key] === "" ? 3 : values[key]} aria-label={label}
            onChange={e => setValues(v => ({ ...v, [key]: Number(e.target.value) }))} />
        </div>
      ))}
      <div>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--plum)", display: "block", marginBottom: 4 }}>Sleep (hours)</span>
        <input type="number" min="0" max="24" step="0.5" aria-label="Sleep (hours)" placeholder="e.g. 7.5"
          value={values.sleep_hours}
          onChange={e => setValues(v => ({ ...v, sleep_hours: e.target.value }))}
          style={{ ...inp, width: "auto" }} />
      </div>
      <div>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--plum)", display: "block", marginBottom: 4 }}>Notes</span>
        <textarea placeholder="How are you feeling today?" aria-label="Notes" maxLength={500} rows={3}
          value={values.notes}
          onChange={e => setValues(v => ({ ...v, notes: e.target.value }))}
          style={{ ...inp, resize: "none" }} />
      </div>
      {(Number(values.sleep_hours) > 24 || Number(values.sleep_hours) < 0) &&
        <p role="alert">Enter sleep hours between 0 and 24.</p>}
      <button onClick={handleSave} disabled={saving || Number(values.sleep_hours) > 24 || Number(values.sleep_hours) < 0}
        style={{ backgroundColor: "var(--plum)", color: "white", border: "none", borderRadius: 12, padding: "12px", fontSize: 13, fontWeight: 600, cursor: "pointer", opacity: saving ? 0.5 : 1 }}>
        {saving ? "Saving..." : existing ? "Update Check-in" : "Save Check-in"}
      </button>
    </div>
  );
}

// ── Cycle Tab ────────────────────────────────────────────────────────────────
function CycleTab({ dayData, save, remove, saving, future }) {
  const events = dayData.cycleEvents || [];
  const [type, setType] = useState("PeriodStart");
  const [flow, setFlow] = useState("medium");
  const [adding, setAdding] = useState(false);

  const handleSave = async () => {
    const fields = { type, ...(type === "PeriodEnd" ? {} : { flow_level: flow }) };
    if (await save("CycleEvents", fields, null, "Cycle event logged")) setAdding(false);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {events.length === 0 && !adding && (
        <p style={{ fontSize: 13, color: "var(--mauve)", }}>No cycle events logged.</p>
      )}
      {events.map(e => (
        <div key={e.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", backgroundColor: "var(--rose-dust-subtle)", borderRadius: 12, padding: "10px 14px" }}>
          <div>
            <span style={{ fontSize: 13, fontWeight: 600, color: "var(--plum)", }}>{e.type.replace(/([A-Z])/g, ' $1').trim()}</span>
            {e.flow_level && <span style={{ fontSize: 12, color: "var(--mauve)", marginLeft: 6, textTransform: "capitalize" }}>{e.flow_level}</span>}
          </div>
          <button aria-label={"Remove " + e.type} disabled={saving} onClick={() => remove("CycleEvents", e)} style={{ border: "none", background: "none", cursor: "pointer" }}>
            <X style={{ width: 13, height: 13, color: "var(--mauve)" }} />
          </button>
        </div>
      ))}

      {!future && adding && (
        <div style={{ backgroundColor: "var(--ivory)", borderRadius: 14, padding: 14, border: "1px solid var(--border)" }}>
          <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
            {PERIOD_TYPES.map(t => (
              <button key={t.v} onClick={() => setType(t.v)}
                style={{ padding: "6px 12px", borderRadius: 9999, fontSize: 12, fontWeight: 600, border: "none", cursor: "pointer", backgroundColor: type === t.v ? "var(--plum)" : "var(--border)", color: type === t.v ? "white" : "var(--mauve)" }}>
                {t.l}
              </button>
            ))}
          </div>
          {type !== "PeriodEnd" && (
            <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
              {FLOW_OPTIONS.map(f => (
                <button key={f} onClick={() => setFlow(f)}
                  style={{ flex: 1, padding: "6px", borderRadius: 9999, fontSize: 12, fontWeight: 600, border: "none", cursor: "pointer", textTransform: "capitalize", backgroundColor: flow === f ? "var(--rose-dust-subtle)" : "var(--ivory-dark)", color: flow === f ? "var(--rose-dust)" : "var(--mauve)" }}>
                  {f}
                </button>
              ))}
            </div>
          )}
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => setAdding(false)} style={{ flex: 1, padding: "9px", borderRadius: 12, border: "1.5px solid var(--border)", backgroundColor: "transparent", color: "var(--mauve)", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Cancel</button>
            <button onClick={handleSave} disabled={saving} style={{ flex: 2, padding: "9px", borderRadius: 12, border: "none", backgroundColor: "var(--plum)", color: "white", fontSize: 13, fontWeight: 600, cursor: "pointer", opacity: saving ? 0.5 : 1 }}>
              {saving ? "Saving..." : "Save"}
            </button>
          </div>
        </div>
      )}

      {!future && !adding && (
        <button onClick={() => setAdding(true)}
          style={{ display: "flex", alignItems: "center", gap: 8, backgroundColor: "var(--rose-dust-subtle)", border: "1px dashed var(--rose-dust-light)", borderRadius: 12, padding: "11px 14px", cursor: "pointer", width: "100%" }}>
          <Plus style={{ width: 14, height: 14, color: "var(--rose-dust)" }} />
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--rose-dust)", }}>Log cycle event</span>
        </button>
      )}
    </div>
  );
}

// ── Symptoms Tab ─────────────────────────────────────────────────────────────
function SymptomsTab({ dayData, save, remove, saving, future }) {
  const symptoms = dayData.symptoms || [];
  const [adding, setAdding] = useState(false);
  const [type, setType] = useState("");
  const [custom, setCustom] = useState("");
  const [severity, setSeverity] = useState(3);
  const [notes, setNotes] = useState("");

  const handleSave = async () => {
    const t = custom.trim() || type;
    if (!t) return;
    const fields = { symptom_type: t, severity, notes: notes.trim() };
    if (await save("SymptomLogs", fields, null, "Symptom logged")) {
      setAdding(false); setType(""); setCustom(""); setSeverity(3); setNotes("");
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {symptoms.length === 0 && !adding && (
        <p style={{ fontSize: 13, color: "var(--mauve)", }}>No symptoms logged.</p>
      )}
      {symptoms.map(s => (
        <div key={s.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", backgroundColor: "var(--ivory)", borderRadius: 12, padding: "10px 14px" }}>
          <div>
            <span style={{ fontSize: 13, fontWeight: 600, color: "var(--plum)", textTransform: "capitalize" }}>{s.symptom_type}</span>
            <span style={{ fontSize: 11, color: "var(--mauve)", marginLeft: 6 }}>{SEVERITY_LABELS[s.severity] || ""}</span>
          </div>
          <button aria-label={"Remove " + s.symptom_type} disabled={saving} onClick={() => remove("SymptomLogs", s)} style={{ border: "none", background: "none", cursor: "pointer" }}>
            <X style={{ width: 13, height: 13, color: "var(--mauve)" }} />
          </button>
        </div>
      ))}

      {!future && adding && (
        <div style={{ backgroundColor: "var(--ivory)", borderRadius: 14, padding: 14, border: "1px solid var(--border)" }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
            {COMMON_SYMPTOMS.map(s => (
              <button key={s} onClick={() => { setType(s); setCustom(""); }}
                style={{ padding: "5px 10px", borderRadius: 9999, fontSize: 11, fontWeight: 600, border: "none", cursor: "pointer", textTransform: "capitalize", backgroundColor: type === s ? "var(--plum)" : "var(--ivory-dark)", color: type === s ? "white" : "var(--plum)" }}>
                {s}
              </button>
            ))}
          </div>
          <input placeholder="Or custom symptom..." value={custom}
            onChange={e => { setCustom(e.target.value); setType(""); }}
            style={{ ...inp, marginBottom: 10 }} />
          <div style={{ marginBottom: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: "var(--plum)", }}>Severity</span>
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--rose-dust)" }}>{SEVERITY_LABELS[severity]}</span>
            </div>
            <input type="range" min="1" max="5" value={severity} onChange={e => setSeverity(Number(e.target.value))} />
          </div>
          <textarea placeholder="Notes (optional)" rows={2} value={notes} onChange={e => setNotes(e.target.value)} style={{ ...inp, resize: "none", marginBottom: 10 }} />
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => setAdding(false)} style={{ flex: 1, padding: "9px", borderRadius: 12, border: "1.5px solid var(--border)", backgroundColor: "transparent", color: "var(--mauve)", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Cancel</button>
            <button onClick={handleSave} disabled={(!type && !custom.trim()) || saving} style={{ flex: 2, padding: "9px", borderRadius: 12, border: "none", backgroundColor: "var(--plum)", color: "white", fontSize: 13, fontWeight: 600, cursor: "pointer", opacity: ((!type && !custom.trim()) || saving) ? 0.5 : 1 }}>
              {saving ? "Saving..." : "Save"}
            </button>
          </div>
        </div>
      )}

      {!future && !adding && (
        <button onClick={() => setAdding(true)} style={{ display: "flex", alignItems: "center", gap: 8, backgroundColor: "var(--ivory)", border: "1px dashed var(--border)", borderRadius: 12, padding: "11px 14px", cursor: "pointer", width: "100%" }}>
          <Plus style={{ width: 14, height: 14, color: "var(--rose-dust)" }} />
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--rose-dust)", }}>Log a symptom</span>
        </button>
      )}
    </div>
  );
}

// ── Tasks Tab ────────────────────────────────────────────────────────────────
function TasksTab({ dayData, save, remove, saving }) {
  const tasks = dayData.tasks || [];
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [time, setTime] = useState("");
  const [category, setCategory] = useState("personal");

  const handleSave = async () => {
    if (!title.trim()) return;
    if (await save("PersonalTasks", { title: title.trim(), time, category }, null, "Task added")) {
      setTitle(""); setTime(""); setCategory("personal"); setAdding(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {tasks.length === 0 && !adding && (
        <p style={{ fontSize: 13, color: "var(--mauve)", }}>No tasks for this day.</p>
      )}

      {tasks.map(task => {
        const cat = CATEGORY_STYLES[task.category] || CATEGORY_STYLES.personal;
        return (
          <div key={task.id} style={{ display: "flex", alignItems: "center", gap: 10, backgroundColor: "var(--ivory)", borderRadius: 12, padding: "10px 12px" }}>
            <button aria-label={"Complete " + task.title} aria-pressed={!!task.completed} disabled={saving} onClick={() => save("PersonalTasks", { completed: !task.completed }, task)} style={{ width: 22, height: 22, borderRadius: 7, border: task.completed ? "none" : "1.5px solid var(--border)", backgroundColor: task.completed ? "var(--sage)" : "transparent", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>
              {task.completed && <Check style={{ width: 11, height: 11, color: "white" }} />}
            </button>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ fontSize: 13, fontWeight: 500, color: task.completed ? "var(--mauve)" : "var(--plum)", textDecoration: task.completed ? "line-through" : "none" }}>{task.title}</p>
              <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
                {task.time && <span style={{ fontSize: 10, color: "var(--mauve)" }}>{task.time}</span>}
                <span style={{ fontSize: 10, fontWeight: 600, color: cat.color, backgroundColor: cat.bg, padding: "1px 7px", borderRadius: 9999, }}>{cat.label}</span>
              </div>
            </div>
            <button aria-label={"Remove " + task.title} disabled={saving} onClick={() => remove("PersonalTasks", task)} style={{ border: "none", background: "none", cursor: "pointer" }}>
              <X style={{ width: 12, height: 12, color: "var(--mauve)" }} />
            </button>
          </div>
        );
      })}

      {adding && (
        <div style={{ backgroundColor: "var(--ivory)", borderRadius: 14, padding: 14, border: "1px solid var(--border)" }}>
          <input autoFocus value={title} onChange={e => setTitle(e.target.value)} onKeyDown={e => e.key === "Enter" && handleSave()} placeholder="Task title..." style={{ ...inp, marginBottom: 8 }} />
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <Clock style={{ width: 13, height: 13, color: "var(--mauve)", flexShrink: 0 }} />
            <input type="time" value={time} onChange={e => setTime(e.target.value)} style={{ ...inp, width: "auto" }} />
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
            {Object.entries(CATEGORY_STYLES).map(([cat, { bg, color, label }]) => (
              <button key={cat} onClick={() => setCategory(cat)}
                style={{ padding: "5px 12px", borderRadius: 9999, fontSize: 11, fontWeight: 600, cursor: "pointer", border: category === cat ? `1.5px solid ${color}` : "1.5px solid var(--border)", backgroundColor: category === cat ? bg : "transparent", color: category === cat ? color : "var(--mauve)" }}>
                {label}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => { setAdding(false); setTitle(""); }} style={{ flex: 1, padding: "9px", borderRadius: 12, border: "1.5px solid var(--border)", backgroundColor: "transparent", color: "var(--mauve)", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Cancel</button>
            <button onClick={handleSave} disabled={!title.trim() || saving} style={{ flex: 2, padding: "9px", borderRadius: 12, border: "none", backgroundColor: "var(--plum)", color: "white", fontSize: 13, fontWeight: 600, cursor: "pointer", opacity: (!title.trim() || saving) ? 0.5 : 1 }}>
              {saving ? "Saving..." : "Save task"}
            </button>
          </div>
        </div>
      )}

      {!adding && (
        <button onClick={() => setAdding(true)} style={{ display: "flex", alignItems: "center", gap: 8, backgroundColor: "var(--ivory)", border: "1px dashed var(--border)", borderRadius: 12, padding: "11px 14px", cursor: "pointer", width: "100%" }}>
          <Plus style={{ width: 14, height: 14, color: "var(--rose-dust)" }} />
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--rose-dust)", }}>Add task</span>
        </button>
      )}
    </div>
  );
}

// ── Meds Tab ─────────────────────────────────────────────────────────────────
function MedsTab({ dayData, dateStr, save, remove, saving, future }) {
  const meds = dayData.meds || [];
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [dose, setDose] = useState("");
  const [notes, setNotes] = useState("");

  const handleSave = async () => {
    if (!name.trim()) return;
    const fields = { item_name: name.trim(), dose: dose.trim(), notes: notes.trim(), taken: true };
    if (await save("MedicationLogs", fields, null, "Medication logged")) {
      setName(""); setDose(""); setNotes(""); setAdding(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {meds.length === 0 && !adding && (
        <p style={{ fontSize: 13, color: "var(--mauve)", }}>No medications logged.</p>
      )}
      {meds.map(m => (
        <div key={m.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", backgroundColor: "var(--ivory)", borderRadius: 12, padding: "10px 14px" }}>
          <div>
            <span style={{ fontSize: 13, fontWeight: 600, color: "var(--plum)", }}>{m.item_name}</span>
            {m.dose && <span style={{ fontSize: 11, color: "var(--mauve)", marginLeft: 6 }}>{m.dose}</span>}
          </div>
          <button aria-label={"Remove " + m.item_name} disabled={saving} onClick={() => remove("MedicationLogs", m)} style={{ border: "none", background: "none", cursor: "pointer" }}>
            <X style={{ width: 13, height: 13, color: "var(--mauve)" }} />
          </button>
        </div>
      ))}

      {!future && adding && (
        <div style={{ backgroundColor: "var(--ivory)", borderRadius: 14, padding: 14, border: "1px solid var(--border)" }}>
          <p>Mark as taken on {dateStr}.</p>
          <input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="Medication name *" style={{ ...inp, marginBottom: 8 }} />
          <input value={dose} onChange={e => setDose(e.target.value)} placeholder="Dose (e.g. 500mg) — optional" style={{ ...inp, marginBottom: 8 }} />
          <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notes — optional" rows={2} style={{ ...inp, resize: "none", marginBottom: 10 }} />
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => setAdding(false)} style={{ flex: 1, padding: "9px", borderRadius: 12, border: "1.5px solid var(--border)", backgroundColor: "transparent", color: "var(--mauve)", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>Cancel</button>
            <button onClick={handleSave} disabled={!name.trim() || saving} style={{ flex: 2, padding: "9px", borderRadius: 12, border: "none", backgroundColor: "var(--plum)", color: "white", fontSize: 13, fontWeight: 600, cursor: "pointer", opacity: (!name.trim() || saving) ? 0.5 : 1 }}>
              {saving ? "Saving..." : "Save"}
            </button>
          </div>
        </div>
      )}

      {!future && !adding && (
        <button onClick={() => setAdding(true)} style={{ display: "flex", alignItems: "center", gap: 8, backgroundColor: "var(--mauve-subtle)", border: "1px dashed var(--mauve-light)", borderRadius: 12, padding: "11px 14px", cursor: "pointer", width: "100%" }}>
          <Plus style={{ width: 14, height: 14, color: "var(--mauve)" }} />
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--mauve)", }}>Log medication</span>
        </button>
      )}
    </div>
  );
}

// ── Main DayDetailSheet ───────────────────────────────────────────────────────
const sectionFor = {
  DailyCheckins: "checkin", SymptomLogs: "symptoms", HabitLogs: "habitLogs",
  PersonalTasks: "tasks", MedicationLogs: "meds", CycleEvents: "cycleEvents",
};
const pending = new Map();

async function readDay(userId, date, active) {
  await checkPlannerOwner(userId);
  if (!active()) return null;
  const [checkins, symptoms, habitLogs, tasks, meds, cycleEvents] = await Promise.all([
    rowsFor("DailyCheckins", userId, { date }),
    rowsFor("SymptomLogs", userId, { date }),
    rowsFor("HabitLogs", userId, { date }),
    readDayTasks(userId, date, active),
    rowsFor("MedicationLogs", userId, { date }),
    rowsFor("CycleEvents", userId, { date }),
  ]);
  await checkPlannerOwner(userId);
  if (checkins.length > 1) throw new Error("Duplicate check-ins");
  return { checkin: checkins[0] || null, symptoms, habitLogs, tasks, meds, cycleEvents };
}

export default function DayDetailSheet(props) {
  if (!props.date) return null;
  const dateStr = format(props.date, "yyyy-MM-dd");
  return <DaySheet key={JSON.stringify([props.userId, dateStr])} {...props} dateStr={dateStr} />;
}

function DaySheet({ date, dateStr, userId, onClose, onDataChanged, onSchedule }) {
  const [activeTab, setActiveTab] = useState("summary");
  const [dayData, setDayData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [removal, setRemoval] = useState(null);
  const busy = useRef(false);
  const request = useRef(0);
  const dateDisplay = format(date, "EEEE, MMMM d");
  const future = dateStr > useLocalDay();

  useLayoutEffect(() => {
    const current = ++request.current;
    const active = () => request.current === current;
    setFailed(false);
    setDayData(null);
    readDay(userId, dateStr, active).then(data => {
      if (active()) setDayData(data);
    }).catch(() => {
      if (active()) setFailed(true);
    });
    return () => { request.current++; };
  }, [userId, dateStr, attempt]);

  async function save(entity, fields, original, message) {
    if (busy.current || !dayData || (fields && future && entity !== "PersonalTasks")) return false;
    const current = request.current;
    const active = () => request.current === current;
    const section = sectionFor[entity];
    const payload = { user_id: userId, date: dateStr, ...fields };
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      let row;
      if (entity === "PersonalTasks") {
        row = original
          ? await changeDayTask(userId, dateStr, original, fields?.completed ?? null, active)
          : await createDayTask(userId, dateStr, fields, active);
      } else if (original) {
        row = await changeTrackEntry(entity, original, fields, pending, active);
      } else {
        row = await createTrackEntry(entity, payload, pending, active);
      }
      if (!active()) return false;
      setDayData(previous => {
        if (section === "checkin") return { ...previous, checkin: row };
        const remaining = previous[section].filter(item => item.id !== (original?.id || row?.id));
        return { ...previous, [section]: row ? [row, ...remaining] : remaining };
      });
      if (message) toast.success(message);
      setRemoval(null);
      onDataChanged?.();
      return true;
    } catch {
      if (active()) setError("We couldn’t confirm this change. Check your entry and try again.");
      return false;
    } finally {
      busy.current = false;
      if (active()) setSaving(false);
    }
  }

  const tabProps = { dayData, dateStr, save, saving, future, remove: (entity, row) => {
    setError("");
    setRemoval({ entity, row });
  } };

  return (
    <>
      <div onClick={saving ? undefined : onClose} style={{ position: "fixed", inset: 0, backgroundColor: "rgba(42,32,53,0.55)", backdropFilter: "blur(8px)", zIndex: 60 }} />
      <div role="dialog" aria-label={dateDisplay} style={{
        position: "fixed", bottom: 0, left: 0, right: 0, zIndex: 61,
        backgroundColor: "var(--surface)", borderRadius: "28px 28px 0 0",
        maxHeight: "86vh", display: "flex", flexDirection: "column",
        boxShadow: "0 -20px 60px rgba(42,32,53,0.22)",
        paddingBottom: "env(safe-area-inset-bottom, 20px)",
      }}>
        {/* Drag handle */}
        <div style={{ display: "flex", justifyContent: "center", paddingTop: 14, paddingBottom: 6, flexShrink: 0 }}>
          <div style={{ width: 36, height: 4, borderRadius: 9999, backgroundColor: "var(--border)" }} />
        </div>

        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 20px 14px", flexShrink: 0 }}>
          <div>
            <p style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--mauve)", }}>Day Log</p>
            <h3 style={{ fontSize: 20, fontWeight: 700, color: "var(--plum)", marginTop: 2 }}>{dateDisplay}</h3>
          </div>
          {onSchedule && <button data-open-schedule autoFocus disabled={saving} onClick={onSchedule} style={{ fontSize: 13, fontWeight: 600, padding: "6px 10px" }}>Hour by hour</button>}
          <button aria-label="Close day log" disabled={saving} onClick={onClose} style={{ width: 44, height: 44, borderRadius: 9999, backgroundColor: "var(--ivory-dark)", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <X style={{ width: 14, height: 14, color: "var(--mauve)" }} />
          </button>
        </div>

        {/* Tab bar */}
        <div style={{ display: "flex", gap: 2, overflowX: "auto", padding: "0 16px 12px", flexShrink: 0, scrollbarWidth: "none" }}>

          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              disabled={saving}
              aria-pressed={activeTab === id}
              onClick={() => { setActiveTab(id); setError(""); setRemoval(null); }}
              style={{
                display: "flex", alignItems: "center", gap: 5,
                minHeight: 44, padding: "7px 12px", borderRadius: 9999, border: "none",
                fontSize: 11, fontWeight: 600, cursor: "pointer",
                whiteSpace: "nowrap",
                flexShrink: 0,
                backgroundColor: activeTab === id ? "var(--plum)" : "var(--ivory-dark)",
                color: activeTab === id ? "white" : "var(--mauve)",
                transition: "all 0.15s",
              }}
            >
              <Icon style={{ width: 11, height: 11 }} />
              {label}
            </button>
          ))}
        </div>

        {/* Tab content */}
        <div className="fw-sheet-safe" style={{ flex: 1, overflowY: "auto", padding: "0 20px 24px" }}>
          {failed && <p role="alert">We couldn’t verify this day. <button onClick={() => setAttempt(n => n + 1)}>Try again</button></p>}
          {!dayData && !failed && <p role="status">Checking this day…</p>}
          {error && <p role="alert">{error}</p>}
          {removal && <div role="group" aria-label="Confirm removal">
            <p>Remove this entry from {dateDisplay}?</p>
            {removal.entity === "CycleEvents" && removal.row.type === "PeriodStart" &&
              <p>Check the last period date in Cycle settings after removing this event.</p>}
            <button disabled={saving} onClick={() => setRemoval(null)}>Cancel removal</button>
            <button disabled={saving} onClick={() => save(removal.entity, null, removal.row, "Entry removed")}>Confirm removal</button>
          </div>}
          {dayData && <fieldset disabled={saving || !!removal} style={{ minWidth: 0, border: 0, padding: 0, margin: 0 }}>
            {future && !["summary", "tasks"].includes(activeTab) &&
              <p>Choose today or a past date to add a health log.</p>}
            {activeTab === "summary" && <SummaryTab {...tabProps} />}
            {activeTab === "checkin" && (future ? <SummaryTab {...tabProps} /> : <CheckinTab {...tabProps} />)}
            {activeTab === "cycle" && <CycleTab {...tabProps} />}
            {activeTab === "symptoms" && <SymptomsTab {...tabProps} />}
            {activeTab === "tasks" && <TasksTab {...tabProps} />}
            {activeTab === "meds" && <MedsTab {...tabProps} />}
          </fieldset>}
        </div>
      </div>
    </>
  );
}
