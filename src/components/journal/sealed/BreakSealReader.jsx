// BreakSealReader — the break-seal ritual + on-device decryption (Phase 2).
//
// A ready letter arrives as a closed wax seal. Breaking it is a deliberate,
// one-way gesture: tap, the seal gives, and the words are decrypted on THIS
// device and revealed. If the device no longer holds the key (cleared storage,
// different browser), we say so honestly rather than show nothing.

import { X, Lock, Feather } from "lucide-react";
import { T, UI, SERIF, HAND, PRESS, Eyebrow, Rule, Heart, Script, Hand } from "../Editorial";
import JournalDialog from "../JournalDialog";
import { C } from "@/components/brand/cleanTokens";
import useLetterReader from "./useLetterReader";
import { formatLetterDate } from "@/utils/sealedLetters";
import { isAnniversaryLetter } from "./sealedThreads";


export default function BreakSealReader(props) {
  const { letter } = props;
  if (!letter) return null;
  return <Reader key={JSON.stringify([letter.user_id, letter.id, letter.unsealed_at])} {...props} />;
}

function Reader({ letter, onClose, onSeen, onWriteBack, onInvalid, restoreFocus }) {
  const { stage, opened, reveal, seenError, retrySeen } = useLetterReader(letter, onSeen, onInvalid);

  return (
    <JournalDialog title="A letter from you" onClose={onClose} restoreFocus={restoreFocus}>
      <style>{`
        @keyframes fwSealReveal { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes fwSealGive { 0% { transform: scale(1); } 40% { transform: scale(1.08); } 100% { transform: scale(0.6); opacity: 0; } }
        @media (prefers-reduced-motion: reduce) { .fw-seal-anim { animation: none !important; } }
      `}</style>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
          <Eyebrow color={T.gold}>A letter from you</Eyebrow>
          <button onClick={onClose} aria-label="Close" style={{ background: "transparent", border: "none", cursor: "pointer", color: C.slate, padding: 0, display: "inline-flex" }}><X size={18} /></button>
        </div>
        <Rule w={28} c={T.gold} mb={18} />

        {(stage === "sealed" || stage === "opening") && (
          <div style={{ textAlign: "center", padding: "12px 0 8px" }}>
            <div className="fw-seal-anim" style={{
              width: 76, height: 76, borderRadius: "50%", margin: "0 auto 18px",
              display: "flex", alignItems: "center", justifyContent: "center",
              background: T.wax, border: `1.5px solid ${T.gold}`,
              animation: stage === "opening" ? "fwSealGive 620ms ease-in forwards" : "none",
            }}>
              <Heart size={26} />
            </div>
            {letter.title ? <Script size={34} style={{ marginBottom: 6 }}>{letter.title}</Script> : null}
            <Hand size={20} color={C.ink} style={{ marginBottom: 4 }}>
              {stage === "opening" ? "Breaking the seal…" : "The date arrived. This was sealed until now."}
            </Hand>
            <div style={{ fontFamily: UI, fontSize: 12, color: C.slate, fontWeight: 600, letterSpacing: 0.4, marginBottom: 22 }}>
              Sealed {formatLetterDate(letter.created_at || letter.created_date)}
            </div>
            {stage === "sealed" && (
              <button onClick={reveal} style={{
                background: "transparent", border: `1px solid ${T.gold}`, padding: "11px 26px", cursor: "pointer",
                fontFamily: HAND, fontWeight: 600, fontSize: 19, color: C.ink, textShadow: PRESS, borderRadius: 3,
              }}>Break the seal</button>
            )}
          </div>
        )}

        {seenError && <p role="alert">We couldn’t mark this letter as read. <button onClick={retrySeen}>Try again</button></p>}
        {stage === "revealed" && (
          <div className="fw-seal-anim" style={{ animation: "fwSealReveal 360ms ease-out both" }}>
            {letter.title ? <Script size={30} style={{ marginBottom: 12 }}>{letter.title}</Script> : null}
            <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 22, color: C.ink, lineHeight: 1.64, whiteSpace: "pre-wrap", margin: "0 0 18px" }}>
              {opened.text}
            </p>
            <div style={{ fontFamily: UI, fontSize: 12, color: C.slate, fontWeight: 600, letterSpacing: 0.4 }}>
              Sealed {formatLetterDate(letter.created_at || letter.created_date)} · Opened {formatLetterDate(opened.current.unsealed_at)}
            </div>
            {opened.encrypted && <div style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 14, fontFamily: UI, fontSize: 12, color: C.slate, letterSpacing: 0.5, fontWeight: 600 }}>
              <Lock size={11} /> Your letter was decrypted in this browser.
            </div>}

            {/* v2: write back into the same thread (continue the correspondence / annual ritual) */}
            {onWriteBack && (
              <div style={{ marginTop: 20, paddingTop: 16, borderTop: `1px solid ${C.hair}` }}>
                <button onClick={() => onWriteBack(opened.current)} style={{
                  display: "inline-flex", alignItems: "center", gap: 7, background: "transparent",
                  border: `1px solid ${T.gold}`, padding: "10px 22px", cursor: "pointer",
                  fontFamily: HAND, fontWeight: 600, fontSize: 18, color: C.ink, textShadow: PRESS, borderRadius: 3,
                }}>
                  <Feather size={14} /> {isAnniversaryLetter(letter) ? "Seal one for next year" : "Reply to your past self"}
                </button>
              </div>
            )}
          </div>
        )}

        {stage === "invalid" && <p role="alert">This letter isn’t ready or available.</p>}
        {stage === "error" && (
          <div style={{ textAlign: "center", padding: "8px 0 6px" }}>
            <Hand size={20} color={C.ink} style={{ marginBottom: 10 }}>
              Try the browser you used to seal this letter. You’ll need its original key to read it.
            </Hand>
            <button onClick={reveal}>Try again</button>
            <button onClick={onClose} style={{
              marginTop: 6, background: "transparent", border: `1px solid ${T.gold}`, padding: "9px 22px", cursor: "pointer",
              fontFamily: HAND, fontWeight: 600, fontSize: 18, color: C.ink, textShadow: PRESS, borderRadius: 3,
            }}>Close</button>
          </div>
        )}
    </JournalDialog>
  );
}
