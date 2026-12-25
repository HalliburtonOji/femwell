import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Volume2, VolumeX } from "lucide-react";
import { callJessAgent } from "@/services/jessAgentService";
import { parseJessResponse } from "@/services/jessActions";
import { classifySensitiveTopic, getCrisisConfig, GROUNDING_5_4_3_2_1 } from "@/services/jessSensitiveTopics";
import { C, CLEAN_BG, CLEAN_CSS } from "@/components/brand/cleanTokens";
import { useScrollLock } from "@/utils/useScrollLock";
import { useJessVoice, useVoiceDialog } from "./useJessVoice";
import { createJessHistory } from "./jessHistory";

export default function JessVoiceMode({ open, ...props }) {
  useScrollLock(open);
  return open ? <VoiceSession key={props.user?.id} {...props} /> : null;
}

const button = {
  minHeight: 44, minWidth: 44, borderRadius: 24, padding: "8px 16px", fontWeight: 600,
  background: C.surface, color: C.ink, border: "1px solid " + C.hair,
};
const primary = { ...button, background: C.ink, color: C.surface };
const row = { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" };

function VoiceSession({ onClose, user, phase, cycleDay }) {
  const voice = useJessVoice(user?.id);
  const { draft, setDraft, status, error, setError, listen, speak, stop, begin, blocked, canListen, canSpeak } = voice;
  const [turns, setTurns] = useState([]);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const receipt = useRef(null);
  const pendingSave = useRef(null);
  const thread = useRef(null);
  const dialog = useVoiceDialog();
  const speaking = status === "speaking";
  const listening = status === "listening" || status === "starting";
  const idle = status === "idle";
  const transcript = turns.map(t => (t.role === "user" ? "User" : "Jess") + ": " + t.text).join("\n\n");
  const full = transcript.length >= 4000;

  useEffect(() => {
    if (thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [turns]);

  async function send() {
    const text = draft.trim();
    if (!idle || blocked || pending || saved || full || !text) return;
    const { valid, guard, mayReferencePast } = begin("thinking");
    try {
      await guard();
      const config = getCrisisConfig(classifySensitiveTopic(text));
      const card = config?.referralCard;
      const support = card ? [card.title, ...card.lines].join("\n") : "";
      let reply = "";
      if (!config?.suppressAI) {
        const history = mayReferencePast()
          ? turns.slice(-4).map(t => t.role + ": " + t.text).join("\n") : "";
        const system = [
          "[VOICE MODE] Keep replies warm, conversational and brief. Return JSON with a message and an empty actions array.",
          "This is a conversation only. Never write health data or claim to have saved or changed anything.",
          config?.modeDirective, config?.groundingFirst ? GROUNDING_5_4_3_2_1 : "",
          history && "Earlier messages in this session:\n" + history,
        ].filter(Boolean).join("\n");
        const result = await callJessAgent({ system, user: text, guard });
        if (!valid()) return;
        await guard();
        const parsed = parseJessResponse(result?.text);
        if (parsed.actions.length) {
          reply = "Please use the relevant tracker or journal to save an entry.";
        } else {
          reply = parsed.message?.trim();
        }
      }
      if (!reply && !support) throw new Error("No reply");
      const answer = [reply, support].filter(Boolean).join("\n\n");
      setTurns(previous => [...previous, { role: "user", text }, { role: "jess", text: answer }]);
      setDraft("");
    } catch {
      if (valid()) setError("We couldn’t get a reply. Your message is still here. Try sending it again.");
    } finally {
      if (valid()) stop();
    }
  }

  async function save() {
    if (!turns.length || !idle || saved || blocked || transcript.length > 4000) return;
    const { valid } = begin("saving");
    setPending(true);
    if (!receipt.current) {
      receipt.current = {
        payload: {
          user_id: user.id, conversation_type: "voice_session",
          name: "Voice session · " + new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
          message_count: turns.length, preview_text: transcript.slice(0, 200), transcript,
        },
      };
    }
    try {
      const { payload } = receipt.current;
      await createJessHistory(user.id, payload, valid, pendingSave);
      if (valid()) setSaved(true);
    } catch {
      if (valid()) setError("We couldn’t confirm the save. Check again before leaving.");
    } finally {
      if (valid()) stop();
    }
  }

  const label = listening ? "Stop listening" : "Start listening";
  const phaseLabel = phase && cycleDay > 0 ? " · Day " + cycleDay + " · " + phase : "";
  return (
    <dialog ref={dialog} role="dialog" aria-modal="true" aria-label="Jess voice mode" className="fw-clean"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onKeyDown={event => {
        if (event.key === "Escape" && !event.isComposing) {
          event.preventDefault();
          onClose();
        }
      }}
      style={{ ...CLEAN_BG, position: "fixed", inset: 0, zIndex: 300, overflowY: "auto", border: 0, margin: 0,
        width: "100%", height: "100%", maxHeight: "none", maxWidth: "none", boxSizing: "border-box",
        overscrollBehavior: "contain", color: C.ink, padding: "max(16px, env(safe-area-inset-top)) 16px max(24px, env(safe-area-inset-bottom))" }}>
      <style>{CLEAN_CSS + ".fw-voice button:disabled{opacity:.55}.fw-voice button:focus-visible{outline:2px solid #BC2E27;outline-offset:2px}"}</style>
      <div className="fw-voice" style={{ maxWidth: 520, margin: "0 auto", overflowWrap: "anywhere" }}>
        <header style={{ ...row, justifyContent: "space-between" }}>
          <h2 style={{ fontSize: 22, margin: 0 }}>Talk to Jess</h2>
          <button type="button" style={button} onClick={onClose}>Done</button>
        </header>
        {blocked ? <p role="alert">We couldn’t verify this account. Close voice mode and sign in again.</p> : <>
          {phaseLabel && <p style={{ color: C.slate, fontSize: 14 }}>Jess{phaseLabel}</p>}
          <div ref={thread} role="log" aria-label="Voice conversation" style={{ overflowY: "auto", maxHeight: "38dvh", margin: "14px 0" }}>
            {turns.map((turn, index) => (
              <div key={index} style={{ margin: "8px 0", padding: 14, borderRadius: 16, whiteSpace: "pre-wrap",
                background: turn.role === "user" ? C.sunk : C.surface, border: "1px solid " + C.hair }}>
                <strong>{turn.role === "user" ? "You" : "Jess"}</strong>
                <p style={{ margin: "4px 0 0" }}>{turn.text}</p>
                {turn.role === "jess" && canSpeak && index === turns.length - 1 &&
                  <button type="button" style={{ ...button, ...row, marginTop: 8 }} onClick={() => speaking ? stop() : speak(turn.text)}
                    disabled={!idle && !speaking}>
                    {speaking ? <VolumeX size={18} aria-hidden /> : <Volume2 size={18} aria-hidden />}
                    {speaking ? "Stop playback" : "Read aloud"}
                  </button>}
              </div>
            ))}
          </div>
          {error && <p role="alert" style={{ color: C.crimson }}>{error}</p>}
          {saved ? <p role="status">Voice session saved to your conversations.</p> : <>
            {!pending && !full && <>
              <p style={{ fontSize: 15, lineHeight: 1.5 }}>
                {canListen ? "Your browser may process speech online. Check the words before sending them to Jess."
                  : "Your browser doesn’t support speech recognition. You can type your message here."}
              </p>
              <textarea aria-label="Your message" value={draft} onChange={e => { setError(""); setDraft(e.target.value); }}
                disabled={!idle} maxLength={1500} rows={3} placeholder="Speak or type your message"
                style={{ width: "100%", minHeight: 90, border: "1px solid " + C.hair, borderRadius: 16,
                  padding: 12, background: C.surface, fontSize: 16, color: C.ink }} />
              <div style={{ ...row, marginTop: 10 }}>
                {canListen && <button type="button" style={{ ...button, ...row }} disabled={!idle && !listening}
                  onClick={listening ? stop : listen}>
                  {listening ? <MicOff size={19} aria-hidden /> : <Mic size={19} aria-hidden />}{label}
                </button>}
                <button type="button" style={primary} disabled={!idle || !draft.trim()} onClick={send}>Send to Jess</button>
              </div>
            </>}
            <p role="status">{status === "thinking" ? "Waiting for Jess…" : listening ? "Listening…" :
              status === "saving" ? "Checking your save…" : speaking ? "Reading aloud…" : ""}</p>
            {turns.length > 0 && <div style={{ ...row, borderTop: "1px solid " + C.hair, paddingTop: 12 }}>
              {transcript.length > 4000 ? <p role="alert">This session is too long to save in full.</p> :
                <button type="button" style={button} disabled={!idle || !!draft.trim()} onClick={save}>
                  {pending ? "Check save" : "Save conversation"}
                </button>}
              {!pending && <span style={{ color: C.slate, fontSize: 14 }}>Done closes without saving this transcript.</span>}
            </div>}
          </>}
        </>}
      </div>
    </dialog>
  );
}
