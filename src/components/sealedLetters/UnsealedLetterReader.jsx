import { useLayoutEffect } from "react";
import { X, MailOpen } from "lucide-react";
import { formatLetterDate } from "@/utils/sealedLetters";
import useLetterReader from "@/components/journal/sealed/useLetterReader";

export default function UnsealedLetterReader(props) {
  const { letter } = props;
  if (!letter) return null;
  return <Reader key={JSON.stringify([letter.user_id, letter.id, letter.unsealed_at])} {...props} />;
}

function Reader({ letter, onClose, onMarkSeen }) {
  const { stage, opened, reveal, seenError, retrySeen } = useLetterReader(letter, onMarkSeen);
  useLayoutEffect(() => {
    if (stage === "sealed") reveal();
  }, [stage]);

  return (
    <>
      <style>{`
        @keyframes fwLetterReveal {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @media (prefers-reduced-motion: reduce) {
          .fw-letter-reader { animation: none !important; }
        }
      `}</style>
      <div
        className="fw-letter-reader"
        style={{
          position: "relative",
          width: "100%",
          maxWidth: 720,
          borderRadius: 18,
          padding: "28px 26px",
          border: "1px solid var(--ink-line)",
          boxShadow: "var(--shadow-card)",
          backgroundColor: "var(--cream-2)",
          animation: "fwLetterReveal 280ms ease-out both",
          boxSizing: "border-box",
        }}
      >
        <button
          onClick={onClose}
          style={{ position: "absolute", top: 14, right: 14, padding: 4, background: "none", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
          aria-label="Close letter"
        >
          <X size={16} color="var(--mauve)" />
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 20 }}>
          <MailOpen size={14} color="var(--mauve)" />
          <span style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--mauve)" }}>
            FROM YOU {opened && formatLetterDate(letter.created_at)}
          </span>
        </div>

        <p style={{ fontSize: 18, fontStyle: "italic", lineHeight: 1.7, color: "var(--plum-deep)", whiteSpace: "pre-wrap", padding: "16px 0" }}>
          {opened?.text}
        </p>

        {stage === "invalid" && <p role="alert">This letter isn’t ready or available.</p>}
        {stage === "error" && <p role="alert">
          Try the browser you used to seal this letter. You’ll need its original key to read it.
          <button onClick={reveal}>Try again</button>
        </p>}
        {seenError && <p role="alert">We couldn’t mark this letter as read. <button onClick={retrySeen}>Try again</button></p>}
        {opened && <p style={{ fontSize: 11, color: "var(--mauve)", marginTop: 20 }}>
          Sealed {formatLetterDate(letter.created_at)} · Opened {formatLetterDate(opened.current.unsealed_at)}
        </p>}
      </div>
    </>
  );
}
