import { useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { format } from "date-fns";
import { base44 } from "@/api/base44Client";
import { C, CLEAN_BG, CLEAN_CSS } from "@/components/brand/cleanTokens";
import { useScrollLock } from "@/utils/useScrollLock";
import { callJessAgent } from "@/services/jessAgentService";
import { classifySensitiveTopic, getCrisisConfig } from "@/services/jessSensitiveTopics";
import { saveVoiceRecord, useJessVoice, useVoiceDialog } from "./useJessVoice";

export default function JessVoiceLogger({ open, onClose, user }) {
  useScrollLock(open);
  return open ? <VoiceLogger key={user?.id} owner={user?.id} onClose={onClose} /> : null;
}

const button = {
  minWidth: 44, minHeight: 44, padding: "8px 16px", borderRadius: 24, background: C.surface,
  color: C.ink, border: "1px solid " + C.hair, fontWeight: 600,
};
const row = { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" };
const primary = { ...button, background: C.ink, color: C.surface };

const extraction = [
  "Extract explicitly stated items from the user’s message. Return only JSON with an items array.",
  "Each item contains type, data and numeric confidence from 0 to 1. Never guess or create records.",
  "mood: mood_level 1–5. energy: energy_level 1–5. symptom: symptom_name, severity 1–5.",
  "meal: meal_type breakfast, lunch, dinner or snack, description. water: amount_ml.",
  "medication: medication_name, dosage, taken true. supplement: supplement_name, taken true.",
  "task: title. journal: content. Return an empty list if the message does not clearly identify an item.",
].join("\n");

function reviewedItem(item, owner, now) {
  const { type, data, confidence } = item || {};
  if (!data || !(confidence >= 0.6 && confidence <= 1) || typeof confidence !== "number") return null;
  const date = format(now, "yyyy-MM-dd");
  const daily = { user_id: owner, date };
  const dated = { user_id: owner, day_key: date, logged_at: now.toISOString() };
  const text = value => typeof value === "string" ? value.trim() : "";
  const score = value => Number.isInteger(value) && value >= 1 && value <= 5;
  const record = (entity, label, payload, daily = false) => ({ entity, label, payload, receipt: { daily }, saved: false });
  if (type === "mood" && score(data.mood_level)) {
    return record("DailyCheckins", "Mood " + data.mood_level + " of 5", { ...daily, mood: data.mood_level, mood_score: data.mood_level }, true);
  }
  if (type === "energy" && score(data.energy_level)) {
    return record("DailyCheckins", "Energy " + data.energy_level + " of 5", { ...daily, energy: data.energy_level, energy_level: data.energy_level }, true);
  }
  if (type === "symptom" && text(data.symptom_name) && score(data.severity)) {
    return record("SymptomLogs", text(data.symptom_name) + " · Severity " + data.severity + " of 5",
      { ...daily, symptom_type: text(data.symptom_name), severity: data.severity });
  }
  if (type === "meal" && ["breakfast", "lunch", "dinner", "snack"].includes(data.meal_type) && text(data.description)) {
    return record("MealLog", data.meal_type + " · " + text(data.description),
      { ...dated, meal_type: data.meal_type, raw_text: text(data.description), method: "voice" });
  }
  if (type === "water" && Number.isFinite(data.amount_ml) && data.amount_ml > 0) {
    return record("HydrationLog", "Water · " + data.amount_ml + " ml", { ...dated, amount_ml: data.amount_ml, source: "manual" });
  }
  if (type === "medication" && data.taken === true && text(data.medication_name)) {
    const item_name = text(data.medication_name);
    const dose = text(data.dosage);
    return record("MedicationLogs", "Taken · " + [item_name, dose].filter(Boolean).join(" · "),
      { ...daily, item_name, ...(dose && { dose }), taken: true });
  }
  if (type === "supplement" && data.taken === true) {
    const names = { "folic acid": "folic_acid", "vitamin d": "vitamin_d", "omega-3": "omega3", iron: "iron" };
    const name = text(data.supplement_name).toLowerCase();
    if (Object.hasOwn(names, name)) return record("SupplementLog", "Taken · " + name, { ...daily, [names[name]]: true }, true);
  }
  if (type === "task" && text(data.title)) {
    return record("PersonalTasks", "Task · " + text(data.title), { ...daily, title: text(data.title) });
  }
  if (type === "journal" && text(data.content)) {
    return record("JournalEntries", "Journal · " + text(data.content),
      { user_id: owner, session_date: date, text: text(data.content), card_type: "free" });
  }
  return null;
}

function VoiceLogger({ owner, onClose }) {
  const dialog = useVoiceDialog();
  const { draft, setDraft, status, error, setError, listen, stop, begin, blocked, canListen } = useJessVoice(owner);
  const [items, setItems] = useState([]);
  const [support, setSupport] = useState(null);
  const idle = status === "idle";
  const listening = status === "listening" || status === "starting";

  async function review() {
    if (!idle || !draft.trim() || blocked) return;
    const { valid, guard } = begin("processing");
    setSupport(null);
    try {
      await guard();
      const crisis = getCrisisConfig(classifySensitiveTopic(draft));
      if (crisis?.referralCard) {
        setSupport(crisis.referralCard);
        return;
      }
      const reply = await callJessAgent({ system: extraction, user: draft.trim(), guard });
      if (!valid()) return;
      await guard();
      const parsed = JSON.parse(reply.text.replace(/^```(?:json)?\s*|\s*```$/gi, ""));
      if (!Array.isArray(parsed.items)) throw new Error("Invalid review");
      const now = new Date();
      const items = parsed.items.map(item => reviewedItem(item, owner, now)).filter(Boolean);
      if (items.length !== parsed.items.length) setError("Some details couldn’t be matched. Check the suggestions below.");
      if (!items.length) setError("We couldn’t identify a complete entry. Edit the message and try again.");
      setItems(items);
    } catch {
      if (valid()) setError("We couldn’t review this message. Your words are still here. Try again.");
    } finally {
      if (valid()) stop();
    }
  }

  async function save(item) {
    if (!idle || blocked || item.saved) return;
    const { valid, guard } = begin("saving");
    try {
      await saveVoiceRecord(base44.entities[item.entity], item.payload, item.receipt, guard);
      if (valid()) setItems(previous => previous.map(row => row === item ? { ...row, saved: true } : row));
    } catch {
      if (valid()) setError("We couldn’t confirm this save. Check again before adding another entry.");
    } finally {
      if (valid()) stop();
    }
  }

  return (
    <dialog ref={dialog} role="dialog" aria-modal="true" aria-label="Voice logger" className="fw-clean"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onKeyDown={event => { if (event.key === "Escape" && !event.isComposing) { event.preventDefault(); onClose(); } }}
      style={{ ...CLEAN_BG, position: "fixed", inset: 0, zIndex: 9999, color: C.ink, overflowY: "auto", border: 0, margin: 0,
        width: "100%", height: "100%", maxHeight: "none", maxWidth: "none", boxSizing: "border-box",
        padding: "max(16px, env(safe-area-inset-top)) 16px max(24px, env(safe-area-inset-bottom))" }}>
      <style>{CLEAN_CSS}</style>
      <div style={{ maxWidth: 520, margin: "auto", overflowWrap: "anywhere" }}>
        <header style={{ ...row, justifyContent: "space-between" }}>
          <h2 style={{ fontSize: 22 }}>Voice logger</h2>
          <button type="button" style={button} onClick={onClose} aria-label="Close voice logger">Close</button>
        </header>
        {blocked ? <p role="alert">We couldn’t verify your account. Sign in again.</p> : <>
          {!items.length ? <>
            <p>{canListen ? "Your browser may process speech online. Check the words before asking Jess to review them."
              : "Type what you’d like Jess to review."}</p>
            <textarea value={draft} disabled={!idle} onChange={event => { setDraft(event.target.value); setSupport(null); setError(""); }}
              aria-label="What to log" maxLength={1500} rows={4} style={{ width: "100%", border: "1px solid " + C.hair,
                borderRadius: 16, background: C.surface, padding: 12, fontSize: 16 }} />
            <div style={{ ...row, marginTop: 12 }}>
              {canListen && <button type="button" style={{ ...row, ...button }} disabled={!idle && !listening}
                onClick={listening ? stop : listen}>
                {listening ? <MicOff size={18} aria-hidden /> : <Mic size={18} aria-hidden />}
                {listening ? "Stop listening" : "Start listening"}
              </button>}
              <button type="button" style={primary} disabled={!idle || !draft.trim()} onClick={review}>Review with Jess</button>
            </div>
          </> : <>
            <h3>Check each entry before saving</h3>
            <p>{draft}</p>
            {items.map((item, index) => (
              <div key={index} style={{ margin: "12px 0", borderRadius: 16, padding: 16, background: C.surface }}>
                <p>{item.label}</p>
                <div style={row}>
                  {item.saved ? <span role="status">Saved</span> : <>
                    <button type="button" style={primary} disabled={!idle} onClick={() => save(item)}>
                      {item.receipt.started ? "Check save" : "Save entry"}
                    </button>
                    {!item.receipt.started && <button type="button" style={button} disabled={!idle}
                      onClick={() => setItems(previous => previous.filter(row => row !== item))}>Remove</button>}
                  </>}
                </div>
              </div>
            ))}
            {!items.some(item => item.receipt.started) && <button type="button" style={button}
              onClick={() => { setItems([]); setError(""); }}>Edit message</button>}
          </>}
          {support && <div role="alert"><h3>{support.title}</h3>{support.lines.map(line => <p key={line}>{line}</p>)}</div>}
          {error && <p role="alert" style={{ color: C.crimson }}>{error}</p>}
          {!idle && <p role="status">{listening ? "Listening…" : status === "saving" ? "Checking save…" : "Reviewing…"}</p>}
        </>}
      </div>
    </dialog>
  );
}
