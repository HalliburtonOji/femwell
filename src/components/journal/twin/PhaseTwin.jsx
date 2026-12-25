// PhaseTwin — the 12-day Phase Twin container (Q4).
//
// Two women in the same cycle phase are paired for 12 days. Each day one shared
// prompt; you write your answer; your twin's answer stays BLURRED until you write
// yours (the gate is server-enforced in getTwinDay, mirrored here in the UI). Day
// 12 archives the pairing. Anonymous, hashes-only — no names, no chat, one prompt
// and one answer each, mutual. Editorial cream/ink, Lucide only, no emoji.

import { useState, useEffect, useRef, useMemo } from "react";
import { Users, Lock, Check, X, ArrowRight, ShieldAlert, Phone, MessageSquareText } from "lucide-react";
import { usePeerRequest } from "../usePeerRequest";
import { T, UI, Script, Hand, Eyebrow, Rule } from "../Editorial";
import { twinHash, twinAvailable, currentPair, rememberPair, forgetPair } from "./twinAnon";
import { TWIN_DAYS, MAX_ANSWER_CHARS, promptForDay, PHASE_COHORT } from "./twinConfig";
import { crisisCheck } from "../echo/echoScrub";
import { CRISIS_RESOURCES } from "../echo/echoConfig";

function validDay(data, pairId, requestedDay) {
  if (data.pair_id !== pairId) return false;
  if (data.gone === true) return !data.status && !data.mine && !data.twin;
  if (data.gone !== undefined) return false;
  if (data.status === "pending") {
    return data.paired === false && data.day === 0 && data.currentDay === 0 &&
      data.mine === null && data.twin === null && data.twinAnswered === false;
  }
  if (!["active", "archived"].includes(data.status) || data.paired !== true ||
      !Number.isInteger(data.currentDay) || data.currentDay < 1 || data.currentDay > TWIN_DAYS ||
      data.day !== (requestedDay || data.currentDay) || data.day > data.currentDay) return false;
  const answer = row => row === null || (row?.day === data.day && typeof row.body === "string");
  return answer(data.mine) && answer(data.twin) && data.twinAnswered === Boolean(data.twin?.body.trim()) &&
    (!data.twin || !!data.mine?.body.trim());
}

export default function PhaseTwin({ user, phase = null, profile = null, onClose }) {
  const invoke = usePeerRequest(user?.id);
  const available = useMemo(() => twinAvailable(), []);
  const [view, setView] = useState("loading"); // loading|intro|pending|day|archived|error
  const [pair, setPair] = useState(null);
  const [dayData, setDayData] = useState(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [staleNote, setStaleNote] = useState(false);   // M11: an earlier pairing closed
  const pollRef = useRef(null);
  const readNumber = useRef(0);
  const [retry, setRetry] = useState(null);
  const cohort = PHASE_COHORT[phase] || PHASE_COHORT.unknown;

  const join = async () => {
    const wh = await twinHash(user?.id);
    const r = await invoke("joinTwin", {
      user_id: user?.id, twin_hash: wh, phase: phase || "unknown",
      life_stage: profile?.life_stage || undefined, language: profile?.language || "en-GB",
    });
    return r.pair;
  };

  const loadDay = async (pairId, day, submitted, polling = false) => {
    clearTimeout(pollRef.current);
    const number = ++readNumber.current;
    setRetry(null);
    setError("");
    if (!polling) setView("loading");
    try {
      const wh = await twinHash(user.id);
      const data = await invoke("getTwinDay", { user_id: user.id, twin_hash: wh, pair_id: pairId, day });
      if (number !== readNumber.current) return;
      if (!validDay(data, pairId, day)) throw new Error("Pairing unconfirmed");
      if (data.gone === true) {
        if (currentPair(user.id) === pairId) forgetPair(user.id);
        setPair(null);
        setDayData(null);
        setStaleNote(true);
        setView("intro");
        return;
      }
      setPair({ id: pairId, status: data.status, day: data.day, currentDay: data.currentDay });
      if (data.status === "pending") {
        setView("pending");
        // Only the explicit join button can create a new pairing.
        pollRef.current = setTimeout(() => loadDay(pairId, undefined, undefined, true), 15000);
        return;
      }
      setDayData(data);
      if (submitted && data.mine?.body !== submitted) {
        setDraft(submitted);
        setError("We couldn’t confirm your answer. Your words are still here.");
      } else {
        setDraft(data.mine?.body || "");
      }
      setView(data.status === "archived" ? "archived" : "day");
    } catch {
      if (number !== readNumber.current) return;
      setRetry({ pairId, day, submitted });
      setView("error");
    }
  };

  useEffect(() => {
    if (!available) { setView("error"); return; }
    const pid = currentPair(user.id);
    if (pid) loadDay(pid); else setView("intro");
    return () => {
      readNumber.current += 1;
      clearTimeout(pollRef.current);
    };
  }, []);

  const handleJoin = async () => {
    if (busy) return; setBusy(true);
    try {
      const pr = await join();
      if (typeof pr?.id !== "string" || !pr.id.trim() || !["active", "pending"].includes(pr.status) ||
          !["a", "b"].includes(pr.role) || (pr.status === "pending" && pr.role !== "a") ||
          pr.paired !== (pr.status === "active")) {
        throw new Error("Pairing unconfirmed");
      }
      rememberPair(user.id, pr.id);
      await loadDay(pr.id);
    } catch { setView("error"); }
    finally { setBusy(false); }
  };

  const handleShare = async () => {
    if (busy || draft.trim().length < 1 || !pair?.id) return;
    // Crisis interception (B1) — a heavy disclosure never goes to a stranger.
    if (crisisCheck(draft).intercept) { setView("crisis"); return; }
    setBusy(true);
    setError("");
    const submitted = draft.trim();
    const day = pair.currentDay || pair.day;
    try {
      const wh = await twinHash(user?.id);
      const prompt = promptForDay(day);
      const data = await invoke("postTwinEntry", {
        user_id: user?.id, twin_hash: wh, pair_id: pair.id, day, prompt_key: prompt.key, body: submitted,
      });
      if (data.intercept) { setView("crisis"); return; }
      if (data.pair_id !== pair.id || data.day !== day) throw new Error("Answer unconfirmed");
      await loadDay(pair.id, day, submitted);
    } catch {
      setRetry({ pairId: pair.id, day, submitted });
      setView("error");
    }
    finally { setBusy(false); }
  };

  const handleLeave = async () => {
    if (busy || !pair?.id) return;
    clearTimeout(pollRef.current);
    readNumber.current += 1;
    setBusy(true);
    setError("");
    try {
      const wh = await twinHash(user.id);
      const result = await invoke("cancelTwin", { user_id: user.id, twin_hash: wh, pair_id: pair.id });
      if (result.pair_id !== pair.id || (result.gone !== true && result.status !== "abandoned")) throw new Error("Pairing still active");
      if (currentPair(user.id) === pair.id) forgetPair(user.id);
      clearTimeout(pollRef.current);
      setPair(null);
      setDayData(null);
      setDraft("");
      setView("intro");
    } catch {
      setError("We couldn’t confirm your cancellation. Check your pairing or try again.");
    } finally {
      setBusy(false);
    }
  };

  const close = (
    <button onClick={onClose} aria-label="Close" style={{
      position: "absolute", top: 26, right: 18, width: 34, height: 34, borderRadius: "50%",
      background: T.paperHi, border: `1px solid ${T.paperDeep}`, cursor: "pointer",
      display: "flex", alignItems: "center", justifyContent: "center" }}>
      <X size={16} style={{ color: T.muted }} />
    </button>
  );
  const head = (sub) => (
    <>
      <Eyebrow mb={10}>Phase Twin · {sub}</Eyebrow>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <Users size={20} style={{ color: T.gold }} />
        <Script size={42} style={{ width: "auto" }}>Phase Twin</Script>
      </div>
    </>
  );
  const progress = (day) => (
    <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 14, marginBottom: 18 }}>
      {Array.from({ length: TWIN_DAYS }).map((_, i) => (
        <div key={i} style={{ width: 18, height: 5, borderRadius: 3, background: i < day ? T.gold : T.paperDeep }} />
      ))}
    </div>
  );

  const mineWritten = !!(dayData?.mine && (dayData.mine.body || "").trim());
  const day = pair?.day || dayData?.day || 1;
  const prompt = promptForDay(day);

  return (
    <div>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "40px 22px 60px", position: "relative" }}>
        {close}
        {error && <p role="alert">{error}</p>}

        {view === "loading" && (
          <div style={{ paddingTop: 90, textAlign: "center" }}>
            <Hand size={22} color={T.inkSoft}>Finding your pairing…</Hand>
          </div>
        )}

        {view === "intro" && (
          <>
            {head("Twelve days, alongside someone")}
            {staleNote && (
              <div style={{ marginTop: 12, marginBottom: 4, background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderRadius: 10, padding: "10px 13px" }}>
                <span style={{ fontFamily: UI, fontSize: 12.5, color: T.muted, fontWeight: 600 }}>Your earlier pairing has closed. You can find a new twin whenever you{"’"}re ready.</span>
              </div>
            )}
            <Hand size={20} color={T.inkSoft} style={{ marginTop: 8, marginBottom: 16 }}>
              You{"’"}ll be paired with {cohort} for twelve days. One shared question a day. You answer; her answer stays sealed until you write yours. No names, no chat — just two people moving through the same season, side by side.
            </Hand>
            <Rule mb={18} />
            <button onClick={handleJoin} disabled={busy} style={primaryBtn}>
              <Users size={16} style={{ color: T.paperHi }} /> {busy ? "Pairing…" : "Find my twin"}
            </button>
          </>
        )}

        {view === "pending" && (
          <>
            {head("Looking for your twin")}
            <Hand size={21} color={T.inkSoft} style={{ marginTop: 14, marginBottom: 20 }}>
              We{"’"}re matching you with someone in your phase. This can take a little while — you can close this and we{"’"}ll have her waiting when you come back.
            </Hand>
            <button onClick={onClose} style={secondaryBtn}>Close for now</button>
            <button onClick={handleLeave} disabled={busy} style={{ ...ghostBtn, marginTop: 12 }}>Cancel the search</button>
            {error && <button disabled={busy} onClick={() => loadDay(pair.id)} style={secondaryBtn}>Check pairing</button>}
          </>
        )}

        {view === "day" && (
          <>
            {head(`Day ${day} of ${TWIN_DAYS}`)}
            {progress(day)}
            <Eyebrow mb={8} color={T.gold}>Today, together</Eyebrow>
            <Hand size={23} color={T.ink} style={{ marginBottom: 18 }}>{prompt.text}</Hand>

            {/* your answer */}
            <Eyebrow mb={8}>Your answer</Eyebrow>
            <textarea
              value={draft} disabled={busy} onChange={(e) => setDraft(e.target.value)} maxLength={MAX_ANSWER_CHARS}
              placeholder="Write yours…"
              style={{ width: "100%", minHeight: 120, background: T.paperHi, border: `1px solid ${T.paperDeep}`,
                padding: "14px 16px", borderRadius: 3, resize: "none", fontFamily: "Cormorant Garamond,serif",
                fontSize: 19, lineHeight: 1.55, color: T.ink, outline: "none", boxSizing: "border-box", marginBottom: 10 }} />
            <button onClick={handleShare} disabled={busy || draft.trim().length < 1} style={{ ...primaryBtn, opacity: (busy || draft.trim().length < 1) ? 0.5 : 1 }}>
              {mineWritten ? "Update my answer" : "Share with your twin"}
            </button>

            {/* her answer — blurred until you write */}
            <div style={{ marginTop: 26 }}>
              <Eyebrow mb={8}>Her answer</Eyebrow>
              {!mineWritten ? (
                <div style={{ position: "relative", background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderRadius: 3, padding: "18px 18px", overflow: "hidden" }}>
                  <div style={{ filter: "blur(7px)", userSelect: "none", pointerEvents: "none", fontFamily: "Cormorant Garamond,serif", fontSize: 19, color: T.inkSoft, lineHeight: 1.55 }}>
                    She has written something honest and a little tender, the kind of thing you only say to someone in the same season as you.
                  </div>
                  <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6, background: "rgba(244,239,227,0.55)" }}>
                    <Lock size={18} style={{ color: T.gold }} />
                    <span style={{ fontFamily: UI, fontSize: 12.5, color: T.muted, fontWeight: 700, letterSpacing: 0.3, textAlign: "center", padding: "0 24px" }}>
                      Write yours first — then hers unlocks.
                    </span>
                  </div>
                </div>
              ) : dayData?.twin?.body ? (
                <div style={{ background: T.paperHi, border: `1px solid ${T.gold}`, borderRadius: 3, padding: "18px 18px" }}>
                  <Hand size={20} color={T.ink}>{dayData.twin.body}</Hand>
                </div>
              ) : (
                <div style={{ background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderRadius: 3, padding: "16px 18px" }}>
                  <Hand size={18} color={T.muted}>She hasn{"’"}t written today yet. Hers will appear here when she does.</Hand>
                </div>
              )}
            </div>
          </>
        )}

        {view === "archived" && (
          <>
            {head("Twelve days, held alongside someone")}
            {progress(TWIN_DAYS)}
            <div style={{ marginTop: 4, marginBottom: 20, background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderRadius: 3, padding: "18px 18px 20px", textAlign: "center" }}>
              <Check size={26} style={{ color: T.sage, marginBottom: 8 }} />
              <Hand size={21} color={T.ink}>Your twelve days together are complete. You moved through a whole phase beside someone who was in it too — and never had to perform it.</Hand>
            </div>
            <button onClick={() => { forgetPair(user.id); setPair(null); setDayData(null); setDraft(""); setView("intro"); }} style={primaryBtn}>
              <Users size={16} style={{ color: T.paperHi }} /> Find a new twin
            </button>
            <button onClick={onClose} style={{ ...secondaryBtn, marginTop: 12 }}>Done</button>
          </>
        )}

        {view === "crisis" && (
          <>
            <Eyebrow mb={10}>Someone is there, right now</Eyebrow>
            <div style={{ background: T.ink, borderRadius: 14, padding: "20px 20px 22px", marginTop: 12, marginBottom: 18 }}>
              <ShieldAlert size={22} style={{ color: T.blush, marginBottom: 8 }} />
              <Hand size={21} color={T.paperHi} carve={false}>
                This reads as heavy. A twin isn{"’"}t the right shape for tonight — you deserve more than one person can hold, not less. These people are there now.
              </Hand>
            </div>
            {CRISIS_RESOURCES.map((r) => (
              <div key={r.name} style={{ background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderRadius: 12, padding: "12px 14px", marginBottom: 10, display: "flex", gap: 10, alignItems: "flex-start" }}>
                {r.sms ? <MessageSquareText size={16} style={{ color: T.gold, marginTop: 2 }} /> : <Phone size={16} style={{ color: T.gold, marginTop: 2 }} />}
                <div>
                  <div style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, color: T.ink }}>{r.name}</div>
                  <div style={{ fontFamily: UI, fontSize: 12.5, color: T.muted }}>{r.detail}</div>
                </div>
              </div>
            ))}
            <button onClick={() => setView(pair?.status === "active" ? "day" : "intro")} style={{ ...secondaryBtn, marginTop: 8 }}>Back</button>
            <button onClick={onClose} style={{ ...primaryBtn, marginTop: 12 }}>Close</button>
          </>
        )}

        {view === "error" && (
          <>
            {head("Not just now")}
            <Hand size={21} color={T.inkSoft} style={{ marginTop: 14, marginBottom: 20 }}>
              {!available ? "This browser can’t pair you safely. Try a recent browser over https."
                : retry?.submitted ? "We couldn’t confirm your answer. Try again to check it without resending."
                : retry ? "We couldn’t check your pairing. Try again to reopen it."
                : "We couldn’t confirm your match. Check your connection before trying again."}
            </Hand>
            {retry && <button onClick={() => loadDay(retry.pairId, retry.day, retry.submitted)} style={primaryBtn}>Try again</button>}
            <button onClick={onClose} style={secondaryBtn}>Close</button>
          </>
        )}

        {view === "day" && (
          <button onClick={onClose} style={{ ...ghostBtn, marginTop: 26 }}>
            Close — come back tomorrow <ArrowRight size={13} />
          </button>
        )}
      </div>
    </div>
  );
}

const primaryBtn = {
  width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
  background: T.ink, color: T.paperHi, border: "none", borderRadius: 12, padding: "13px 16px",
  fontFamily: UI, fontSize: 14, fontWeight: 700, letterSpacing: 0.3, cursor: "pointer",
};
const secondaryBtn = {
  width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
  background: "transparent", color: T.ink, border: `1px solid ${T.paperDeep}`, borderRadius: 12,
  padding: "12px 16px", fontFamily: UI, fontSize: 13, fontWeight: 600, cursor: "pointer",
};
const ghostBtn = {
  display: "inline-flex", alignItems: "center", gap: 6, background: "transparent", border: "none",
  cursor: "pointer", padding: 0, fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: T.muted,
};
