import { askSky, readSkyHistory } from "../askSky";
import { useEffect, useRef, useState } from "react";

import SectionWrap from "../SectionWrap";

// ─────────────────────────────────────────────────────────────────────────────
// AskTheSky — Section 9.
// Renamed in UI from "Ask the stars" to "Ask the sky". Entity topic stays
// 'horoscope' so history persists across the rename — no data migration.
//
// Visual changes per demo §9:
//   - Title "Ask the sky" (italic on "sky")
//   - Notebook-ruled input (horizontal lines every 1.7em)
//   - Chips re-worded queer-safe
//   - Answer label "THE SKY SAYS"
// ─────────────────────────────────────────────────────────────────────────────

const ASK_CHIPS = [
  "Should I rest more today?",
  "Is now a good time to start the move?",
  "Why am I dreaming so vividly?",
];

export default function AskTheSky({ userId }) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);
  const [answerStatus, setAnswerStatus] = useState("");
  const owner = useRef(userId);
  useEffect(() => {
    owner.current = userId;
    setAnswer(""); setQuestion(""); setHistory([]); setError(""); setAnswerStatus(""); setAsking(false);
    return () => { owner.current = null; };
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    readSkyHistory(userId, () => !cancelled).then(result => {
      if (!result || cancelled) return;
      setHistory(previous => {
        const fresh = result.history;
        const retained = previous.filter(item => (result.partial || item._fromVisit) &&
          !fresh.some(entry => entry.id === item.id));
        return [...retained, ...fresh].slice(0, 5);
      });
    }).catch(() => {
      if (!cancelled) setError("Your earlier answers didn’t load.");
    });
    return () => { cancelled = true; };
  }, [userId]);

  const submit = async (q) => {
    const text = (q || question).trim();
    if (!text || asking) return;
    if (!userId) { setError("Sign in to ask."); return; }
    setError("");
    setAsking(true);
    setAnswer("");
    try {
      const active = () => owner.current === userId;
      const result = await askSky(userId, text, active);
      if (!result || !active()) return;
      setAnswer(result.answer);
      setQuestion(text);
      setAnswerStatus(result.id ? "" : "Your answer is here, but it couldn’t be kept in earlier answers.");
      if (result.id) setHistory(prev => [{ ...result, question: text }, ...prev].slice(0, 5));
    } catch (failure) {
      if (owner.current === userId) setError(failure.message || "Couldn't reach the sky.");
    } finally {
      if (owner.current === userId) setAsking(false);
    }
  };

  const openHistory = (h) => {
    setQuestion(h.question);
    setAnswer(h.answer);
    setAnswerStatus("");
    setError("");
  };

  return (
    <SectionWrap>
      <div style={askShellStyle}>
      <div style={askHeadStyle}>
        <p style={askEyebrowStyle}>
          Ask the <em style={askEmStyle}>sky</em>
        </p>
        <span style={askSubChipStyle}>grounded in your chart, today's sky</span>
      </div>

      <div style={askInputWrapStyle}>
        <input
          type="text"
          placeholder="Why does this week feel so unsettled, even though nothing's wrong?"
          value={question}
          maxLength={2000}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") submit(); }}
          style={askInputStyle}
          disabled={asking}
        />
        <button
          type="button"
          onClick={() => submit()}
          disabled={asking || !question.trim()}
          style={askSendBtnStyle}
        >
          {asking ? "Asking…" : "Ask"}
        </button>
      </div>

      <div style={askChipsStyle}>
        {ASK_CHIPS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => setQuestion(q)}
            style={askChipStyle}
            disabled={asking}
          >
            {q}
          </button>
        ))}
      </div>

      {error && <p style={askErrorStyle}>{error}</p>}

      {answer && (
        <div style={askAnswerStyle}>
          <p style={askAnswerLabelStyle}>The sky says</p>
          <p style={askAnswerBodyStyle}>{answer}</p>
          {answerStatus && <p role="status">{answerStatus}</p>}
        </div>
      )}

      {history.length > 0 && (
        <div style={askHistoryStyle}>
          <p style={askHistoryLabelStyle}>Recent asks</p>
          <div style={askHistoryRowStyle}>
            {history.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => openHistory(h)}
                style={askHistoryChipStyle}
              >
                {h.question.slice(0, 56)}{h.question.length > 56 ? "…" : ""}
              </button>
            ))}
          </div>
        </div>
      )}
      </div>
    </SectionWrap>
  );
}

const askShellStyle = {
  position: "relative",
  overflow: "hidden",
  borderRadius: 22,
  padding: "28px 24px",
  marginTop: 32,
  color: "var(--cream, #FAF4EA)",
  background: "radial-gradient(circle at 25% 30%, #3a2a4c 0%, #221a2e 60%, #15101e 100%)",
  boxShadow: "0 2px 4px rgba(43,30,22,0.10), 0 12px 32px rgba(43,30,22,0.18)",
};
const askHeadStyle = {
  display: "flex",
  alignItems: "baseline",
  justifyContent: "space-between",
  gap: 12,
  flexWrap: "wrap",
  marginBottom: 12,
};
const askEyebrowStyle = {
  fontWeight: 400,
  fontSize: 22,
  color: "var(--cream, #FAF4EA)",
  margin: 0,
  letterSpacing: "-0.005em",
};
const askEmStyle = {
  fontStyle: "italic",
  color: "rgba(255,250,242,0.92)",
};
const askSubChipStyle = {
  fontSize: 10,
  color: "rgba(247,239,225,0.55)",
};
// Notebook-ruled input: linear-gradient with horizontal lines every 1.7em.
const askInputWrapStyle = {
  display: "flex",
  gap: 8,
  marginBottom: 12,
  flexWrap: "wrap",
};
const askInputStyle = {
  flex: "1 1 240px",
  fontStyle: "italic",
  fontSize: 14,
  lineHeight: "1.7em",
  padding: "10px 14px",
  borderRadius: 8,
  border: "1px solid rgba(247,239,225,0.20)",
  // Horizontal ruled lines, every 1.7em
  backgroundColor: "rgba(247,239,225,0.05)",
  backgroundImage:
    "linear-gradient(to bottom, transparent 0, transparent calc(1.7em - 1px), rgba(247,239,225,0.18) calc(1.7em - 1px), rgba(247,239,225,0.18) 1.7em)",
  backgroundSize: "100% 1.7em",
  color: "var(--cream, #FAF4EA)",
  minHeight: 44,
  outline: "none",
};
const askSendBtnStyle = {
  fontWeight: 600,
  fontSize: 13,
  color: "var(--plum-deep, #2b1e16)",
  background: "var(--cream, #FAF4EA)",
  border: "none",
  borderRadius: 9999,
  padding: "12px 20px",
  cursor: "pointer",
  minHeight: 44,
  whiteSpace: "nowrap",
};
const askChipsStyle = {
  display: "flex",
  gap: 8,
  flexWrap: "wrap",
  marginBottom: 16,
};
const askChipStyle = {
  fontSize: 12,
  fontWeight: 500,
  color: "rgba(247,239,225,0.84)",
  background: "transparent",
  border: "1px solid rgba(247,239,225,0.20)",
  borderRadius: 9999,
  padding: "8px 14px",
  cursor: "pointer",
  minHeight: 36,
};
const askErrorStyle = {
  fontSize: 12,
  color: "#FFC4BC",
  background: "rgba(255,180,170,0.10)",
  padding: "8px 12px",
  borderRadius: 10,
  margin: "0 0 12px",
};
const askAnswerStyle = {
  background: "rgba(247,239,225,0.06)",
  border: "1px solid rgba(247,239,225,0.14)",
  borderRadius: 16,
  padding: "16px 18px 18px",
};
const askAnswerLabelStyle = {
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: "0.16em",
  textTransform: "uppercase",
  color: "rgba(232,196,208,0.92)",
  margin: "0 0 8px",
};
const askAnswerBodyStyle = {
  fontSize: 15.5,
  lineHeight: 1.6,
  color: "rgba(247,239,225,0.96)",
  margin: 0,
  fontStyle: "italic",
};
const askHistoryStyle = { marginTop: 16 };
const askHistoryLabelStyle = {
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: "0.16em",
  textTransform: "uppercase",
  color: "rgba(247,239,225,0.56)",
  margin: "0 0 8px",
};
const askHistoryRowStyle = { display: "flex", flexWrap: "wrap", gap: 6 };
const askHistoryChipStyle = {
  fontSize: 11,
  fontWeight: 500,
  color: "rgba(247,239,225,0.82)",
  background: "transparent",
  border: "1px solid rgba(247,239,225,0.18)",
  borderRadius: 9999,
  padding: "5px 11px",
  cursor: "pointer",
  minHeight: 28,
  maxWidth: "100%",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};
