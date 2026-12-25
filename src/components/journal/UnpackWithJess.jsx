// UnpackWithJess — Q1 "talk it out, still locked" surface (JOURNAL_BUILD_SPEC §1.8).
//
// Opening the panel stays local. Only an explicit send shares entry text
// with Jess, whose conversation history can retain the request and response.
// Editorial styling, observer tone, UK voice, Lucide + no emoji.
import { useEffect, useRef, useState } from "react";
import { Sparkles, Lock, ArrowUp } from "lucide-react";
import { T, UI, SERIF, HAND, Eyebrow, Rule } from "./Editorial";
import { callJessAgent } from "@/services/jessAgentService";
import { readJessPrivacy } from "@/services/jessMemoryService";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { withTimeout } from "@/utils/safeEntity";
import useSecondaryJess from "@/components/jess/useSecondaryJess";

const SYSTEM =
  "You are Jess, a UK-based women's wellness companion, inside the user's PRIVATE journal. " +
  "She has chosen to UNPACK one of her own entries with you. This is a quiet reflective " +
  "space. " +
  "Your stance is to OBSERVE, never to companion, fix, reassure on a loop, or cheerlead: " +
  "(1) reflect back, gently and specifically, what you notice in her own words; " +
  "(2) offer at most ONE soft, open question that helps her go a layer deeper; " +
  "(3) keep it to 2-4 short sentences, warm and plain, never clinical; " +
  "(4) never give medical advice, never name a condition, never diagnose; " +
  "(5) no preamble, no sign-off, no quotation marks, no emoji; " +
  "(6) you are company for her own thinking, not a counsellor.";

const PHASE_WORD = { menstrual: "menstrual", follicular: "follicular", ovulatory: "ovulatory", luteal: "luteal" };

function buildUser({ entry, profile, phase, history }) {
  const text = (entry?.text || entry?.content || "").toString().slice(0, 1200).replace(/\s+/g, " ").trim();
  const convo = history.map((m) => `${m.role === "you" ? "She" : "You (Jess)"}: ${m.text}`).join("\n");
  return (
    `Her cycle phase: ${PHASE_WORD[phase] || "unknown"}.\n` +
    `Life stage: ${profile?.life_stage || "reproductive"}.\n` +
    `The journal entry she wants to unpack:\n"${text || "(no words)"}"\n\n` +
    (convo ? `The reflection so far:\n${convo}\n\n` : "") +
    (history.length
      ? "Respond to her latest message — reflect, then at most one soft question."
      : "Open the reflection: reflect back what you notice in her entry, then offer one soft question.")
  );
}

export default function UnpackWithJess({ entry, phase }) {
  const { user } = useAuth();
  if (!user?.id || !entry?.id || user.id !== entry.user_id) return null;
  return <Reflection key={JSON.stringify([user.id, entry.id, entry.updated_date])} entry={entry} phase={phase} />;
}

function Reflection({ entry, phase }) {
  const { active, guard, permission } = useSecondaryJess(entry.user_id);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const busy = useRef(false);
  const scrollRef = useRef(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [history, loading]);

  async function send() {
    if (busy.current || (history.length && !input.trim())) return;
    busy.current = true;
    setLoading(true);
    setError("");
    const next = input.trim() ? [...history, { role: "you", text: input.trim() }] : history;
    try {
      const profile = await permission();
      if (!readJessPrivacy(profile).read_journal) throw new Error("Journal permission unavailable");
      const rows = await withTimeout(base44.entities.JournalEntries.filter({
        id: entry.id, user_id: entry.user_id,
      }, "-created_date", 2), 5000, "Journal");
      const row = rows?.[0];
      if (!Array.isArray(rows) || rows.length !== 1 || row?.id !== entry.id || row.user_id !== entry.user_id ||
          row.text !== entry.text || row.content !== entry.content) throw new Error("Entry changed");
      await guard();
      const result = await callJessAgent({ system: SYSTEM, user: buildUser({ entry: row, profile, phase, history: next }), guard });
      const text = result?.text?.trim().replace(/^["']|["']$/g, "").trim();
      if (result?.error || !text) throw new Error("Reply unavailable");
      const updated = await permission();
      if (!readJessPrivacy(updated).read_journal) throw new Error("Journal permission unavailable");
      setHistory([...next, { role: "jess", text }]);
      setInput("");
    } catch (failure) {
      if (active()) {
        if (failure?.message === "AI insights unavailable") setError("Enable AI insights in Settings to use Jess.");
        else if (failure?.message === "Journal permission unavailable") setError("Allow Jess to read journal entries in Jess settings.");
        else setError("We couldn’t confirm this reflection. Your words are still here. Please try again.");
      }
    } finally {
      busy.current = false;
      if (active()) setLoading(false);
    }
  }

  return (
    <section style={{ marginTop: 18, paddingTop: 18, borderTop: `1px solid ${T.paperDeep}` }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <Sparkles size={14} style={{ color: T.gold }} aria-hidden />
        <Eyebrow color={T.gold}>Unpack with Jess</Eyebrow>
      </div>
      <div style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: UI, fontSize: 12, color: T.muted, fontStyle: "italic", marginBottom: 12 }}>
        <Lock size={11} /> Sending shares this entry with Jess. Your conversation may be saved.
      </div>

      <div ref={scrollRef} style={{ maxHeight: 260, overflowY: "auto", display: "flex", flexDirection: "column", gap: 12, paddingRight: 2 }}>
        {history.map((m, i) => (
          m.role === "jess" ? (
            <p key={i} style={{ margin: 0, fontFamily: SERIF, fontStyle: "italic", fontSize: 16.5, color: T.ink, lineHeight: 1.55 }}>{m.text}</p>
          ) : (
            <div key={i} style={{ alignSelf: "flex-end", maxWidth: "85%", background: T.paper, border: `1px solid ${T.paperDeep}`, borderRadius: 12, padding: "9px 12px" }}>
              <span style={{ fontFamily: HAND, fontSize: 17, color: T.inkSoft, lineHeight: 1.4 }}>{m.text}</span>
            </div>
          )
        ))}
        {loading && (
          <span style={{ fontFamily: UI, fontSize: 12.5, color: T.muted, fontStyle: "italic" }}>Jess is sitting with it…</span>
        )}
      </div>

      {error && <p role="alert">{error}</p>}
      {!history.length && <button type="button" onClick={send} disabled={loading}
        style={{ padding: 12, borderRadius: 12, background: T.ink, color: T.paper, minHeight: 44 }}>
        {loading ? "Waiting for Jess…" : "Send this entry to Jess"}
      </button>}
      {history.length > 0 && <div style={{ display: "flex", alignItems: "flex-end", gap: 8, marginTop: 14 }}>
        <textarea
          disabled={loading}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          rows={1}
          placeholder="Say a little more, if you'd like…"
          style={{ flex: 1, resize: "none", padding: "10px 12px", borderRadius: 12, border: `1px solid ${T.paperDeep}`, background: T.paperHi, fontFamily: SERIF, fontSize: 15.5, color: T.ink, lineHeight: 1.4, outline: "none", boxSizing: "border-box" }}
        />
        <button
          onClick={send}
          disabled={!input.trim() || loading}
          aria-label="Send to Jess"
          style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 999, border: "none", cursor: input.trim() && !loading ? "pointer" : "default", background: T.ink, color: T.paper, opacity: input.trim() && !loading ? 1 : 0.4, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
        >
          <ArrowUp size={16} />
        </button>
      </div>}
      <Rule w={36} c={T.paperDeep} mt={16} />
      <div style={{ fontFamily: UI, fontSize: 12, color: T.muted, fontStyle: "italic", textAlign: "center", marginTop: 8 }}>
        Jess observes — she is not a clinician. Not medical advice.
      </div>
    </section>
  );
}
