// Community · MENTORSHIP (F1, 2026-08-06). A quiet, consented, ANONYMOUS pairing — a woman a little
// further along accompanies one earlier in a similar SEASON (never location). Peer companionship,
// NOT expert/clinical advice. Messaging reuses the DM thread (fully screened + identity-gated).
// One pairing at a time; either can end or report any time.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, HeartHandshake, ShieldCheck, EyeOff, Flag, MessageCircle, Sprout, Hand as HandIcon } from "lucide-react";
import { UI, Hand } from "@/components/journal/Editorial";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { mentorApi } from "./mentor";
import { confirmedReport } from "./communityReport";

const card = { background: C.surface, border: `1px solid ${C.hair}`, boxShadow: CLEAN_SHADOW, borderRadius: 16, padding: 22 };
const ghostBtn = {
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,
  minHeight: 44, minWidth: 44, padding: "10px 14px", borderRadius: 999,
  background: C.surface, border: `1px solid ${C.slate}`, color: C.ink,
  fontFamily: UI, fontSize: 14, fontWeight: 600, cursor: "pointer",
};
const primaryBtn = { ...ghostBtn, width: "100%", borderRadius: 12, borderColor: C.ink };
const heading = { margin: "0 0 6px", fontFamily: "'Fraunces', serif", fontSize: 20 };
const body = { fontFamily: UI, fontSize: 14, color: C.slate, lineHeight: 1.5, margin: "0 0 14px" };

// season/stage labels — the ONLY match signal (never location, never her details)
const SEASON_LABEL = {
  teen: "the teen years", reproductive: "the reproductive years", "pre-ttc": "thinking about trying",
  ttc: "trying to conceive", pregnant: "pregnancy", "pregnant-t1": "pregnancy", "pregnant-t2": "pregnancy",
  "pregnant-t3": "pregnancy", postpartum: "the postpartum stretch", perimenopause: "perimenopause",
  menopause: "menopause", "post-menopause": "after menopause",
};
const seasonWord = (s) => SEASON_LABEL[s] || "a similar season";

function readPair(result) {
  if (result?.ok !== true || result.error) throw new Error();
  const { pair } = result;
  if (pair === null) return null;
  if (!pair?.id || !["active", "seeking"].includes(pair.status) ||
      !["mentor", "mentee"].includes(pair.my_role)) throw new Error();
  return pair;
}

export default function MentorshipView(props) {
  // Reset private state before rendering a different account.
  return <MentorshipSession key={props.user?.id || "signed-out"} {...props} />;
}

function MentorshipSession({ user, lifeStage, onBack, onOpenMessages, restoreMessages }) {
  const [pair, setPair] = useState(null);
  const [reading, setReading] = useState(true);
  const [readError, setReadError] = useState(false);
  const [acting, setActing] = useState("");
  const [feedback, setFeedback] = useState(null);
  const request = useRef(0);
  const locked = useRef(false);
  const resultRef = useRef(null);
  const messageButton = useRef(null);
  const focusResult = useRef(false);
  const season = lifeStage || "";
  const owner = user?.id;

  useLayoutEffect(() => () => {
    request.current += 1;
    locked.current = false;
  }, []);
  const load = useCallback(async () => {
    if (!owner || locked.current) return;
    const current = ++request.current;
    locked.current = true;
    setReading(true);
    setReadError(false);
    setFeedback(null);
    try {
      const next = readPair(await mentorApi.mine({ id: owner }));
      if (current === request.current) setPair(next);
    } catch {
      if (current === request.current) setReadError(true);
    } finally {
      if (current === request.current) {
        locked.current = false;
        setReading(false);
      }
    }
  }, [owner]);
  useEffect(() => { load(); }, [load]);

  useLayoutEffect(() => {
    if (!reading && restoreMessages && pair?.conversation_id === restoreMessages) messageButton.current?.focus();
  }, [reading, pair?.conversation_id, restoreMessages]);

  useLayoutEffect(() => {
    if (focusResult.current && !reading && !acting) {
      focusResult.current = false;
      resultRef.current?.focus();
    }
  }, [reading, acting]);

  const act = async (action, role) => {
    if (!owner || locked.current || readError || reading) return;
    const current = ++request.current;
    locked.current = true;
    setActing(action);
    setFeedback(null);
    try {
      if (action === "optin") {
        const next = readPair(await mentorApi.optin(user, { role, season }));
        if (!next) throw new Error();
        if (current === request.current) setPair(next);
      } else if (action === "end") {
        const result = await mentorApi.end(user, pair.id, "left");
        if (current !== request.current) return;
        if (result?.ok !== true || result.ended !== true || result.error) throw new Error();
        const next = readPair(await mentorApi.mine(user));
        if (current !== request.current) return;
        setPair(next);
        if (next?.id === pair.id) throw new Error();
        setFeedback({ text: pair.status === "seeking" ? "You're no longer looking." : "Your pairing has ended." });
      } else {
        const result = await mentorApi.report(user, pair.id);
        if (current !== request.current) return;
        if (!confirmedReport(result, pair.id)) throw new Error();
        setFeedback({ text: "Your report request was received." });
      }
    } catch {
      if (current !== request.current) return;
      const text = {
        optin: "We couldn't confirm your choice. Check your pairing before trying again.",
        end: "We couldn't confirm that this has ended. Check your pairing before trying again.",
        report: "We couldn't confirm your report. Please try again.",
      }[action];
      setFeedback({ text, failed: true });
      if (action !== "report") setReadError(true);
    } finally {
      if (current === request.current) {
        locked.current = false;
        focusResult.current = true;
        setActing("");
      }
    }
  };

  const ready = owner && !reading && !readError;
  const progress = { optin: "Checking your choice…", end: "Checking your pairing…", report: "Sending your report…" };
  const partner = pair?.my_role === "mentor" ? pair.mentee_alias : pair?.mentor_alias;
  const canMessage = typeof pair?.conversation_id === "string" && pair.conversation_id.trim() && onOpenMessages;

  return (
    <div className="fw-clean fw-mentorship" style={{ minHeight: "100vh", ...CLEAN_BG }}>
      <style>{CLEAN_CSS + ".fw-mentorship button:focus-visible{outline:3px solid " + C.crimson + ";outline-offset:3px}"}</style>
      <div style={{ maxWidth: 460, margin: "0 auto", padding: "22px 18px calc(110px + env(safe-area-inset-bottom))" }}>
        <button type="button" onClick={onBack} style={ghostBtn}><ChevronLeft aria-hidden size={16} /> Community</button>
        <h1 style={{ ...heading, fontSize: 26, margin: "18px 0", display: "flex", alignItems: "center", gap: 8 }}>
          <HeartHandshake aria-hidden size={24} color={C.crimson} /> Walk with someone
        </h1>

        {/* what it is — set the frame BEFORE any opt-in: companionship, not advice */}
        <div style={{ marginBottom: 24 }}>
          <h2 style={heading}>What this is</h2>
          <Hand size={19} color={C.ink} carve={false} style={{ marginBottom: 14, lineHeight: 1.5 }}>
            A quiet pairing with one woman in {season ? seasonWord(season) : "a similar season"} — one a little further along, one earlier in it. Someone to check in with, at your own pace.
          </Hand>
          <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
            {[[ShieldCheck, "Anonymous both ways", "A botanical alias, never a name. Matched on your season — never your location, never your details."],
              [HeartHandshake, "Company, not expert advice", "She's a woman who's been there, not a clinician. For anything medical, your Health room and a real professional come first."],
              [EyeOff, "Yours to end, any time", "Every message is screened, and you can end or report the pairing whenever you like — no explanation owed."]].map(([Ic, h, b]) => (
              <div key={h} style={{ display: "flex", gap: 10 }}>
                <Ic aria-hidden size={19} color={C.slate} style={{ flexShrink: 0 }} />
                <div><strong style={{ fontFamily: UI, fontSize: 14, color: C.ink }}>{h}</strong><p style={{ ...body, margin: 0 }}>{b}</p></div>
              </div>
            ))}
          </div>
        </div>

        <section ref={resultRef} tabIndex={-1} aria-label="Your pairing" style={{ ...card, scrollMarginBlock: 24 }}>
          {!owner && <p role="status" style={body}>Sign in to see your pairing.</p>}
          {owner && reading && <p role="status" style={body}>Finding where you're up to…</p>}
          {acting && <p role="status" style={body}>{progress[acting]}</p>}
          {feedback && <p role={feedback.failed ? "alert" : "status"} style={body}>{feedback.text}</p>}
          {readError && (
            <>
              {!feedback && <p role="alert" style={body}>We couldn't load your pairing.</p>}
              <button type="button" style={ghostBtn} onClick={() => { focusResult.current = true; load(); }}>
                {feedback ? "Check your pairing" : "Try again"}
              </button>
            </>
          )}

          {/* NO PAIR → choose a role */}
          {ready && !pair && (
            <>
              <h2 style={heading}>Which feels right, right now?</h2>
              <p style={body}>You can only be in one pairing at a time — and you can swap or stop whenever.</p>
              <button type="button" disabled={!!acting} onClick={() => act("optin", "mentee")} style={{ ...primaryBtn, marginBottom: 10 }}><Sprout aria-hidden size={16} /> I'd like to be accompanied</button>
              <button type="button" disabled={!!acting} onClick={() => act("optin", "mentor")} style={primaryBtn}><HandIcon aria-hidden size={16} /> I'd like to accompany someone</button>
            </>
          )}

          {/* SEEKING → waiting for a match */}
          {ready && pair?.status === "seeking" && (
            <div style={{ textAlign: "center" }}>
              <Sprout aria-hidden size={22} color={C.slate} style={{ margin: "0 auto 10px" }} />
              <h2 style={heading}>We're looking for your person</h2>
              <p style={body}>
                You're {pair.my_role === "mentor" ? "offering to accompany" : "waiting to be paired with"} someone in {seasonWord(pair.season)}. It can take a little while — we'll pair you the moment there's a gentle match. Nothing else to do.
              </p>
              <button type="button" disabled={!!acting} onClick={() => act("end")} style={ghostBtn}>Stop looking for now</button>
            </div>
          )}

          {/* ACTIVE → paired */}
          {ready && pair?.status === "active" && (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                <HeartHandshake aria-hidden size={20} color={C.slate} style={{ flexShrink: 0 }} />
                <div style={{ overflowWrap: "anywhere" }}>
                  <div style={{ fontFamily: UI, fontSize: 14, color: C.slate }}>{pair.my_role === "mentor" ? "Someone earlier in her journey" : "A woman a little further along"}</div>
                  <h2 style={heading}>{partner || "Your pairing"}</h2>
                </div>
              </div>
              <p style={body}>You're paired, quietly. Say hello when you're ready — a sentence is plenty. Everything's screened and anonymous.</p>
              <button ref={messageButton} type="button" disabled={!!acting || !canMessage} onClick={() => onOpenMessages(pair.conversation_id)} style={{ ...primaryBtn, marginBottom: 12 }}><MessageCircle aria-hidden size={16} /> Open your messages</button>
              {!canMessage && <p role="status" style={body}>Messages are unavailable for this pairing.</p>}
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
                <button type="button" disabled={!!acting} onClick={() => act("end")} style={ghostBtn}>End pairing</button>
                <button type="button" disabled={!!acting} onClick={() => act("report")} style={ghostBtn}><Flag aria-hidden size={16} /> Report</button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
