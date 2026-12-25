// SealedLetterCompose — write a letter to a future you, then seal it (Phase 2).
//
// Editorial full-screen composer (same cream/ink system as NewEntrySheet). The
// writer chooses one of 4 unlock triggers; on "Seal it" the body is encrypted
// on-device (real AES-GCM via journalCrypto) and only the CIPHERTEXT is written
// to base44 — the server never sees the words. Lives inside the Journal.

import { useState, useMemo, useRef } from "react";
import { Lock, ShieldAlert } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { T, UI, HAND, SERIF, PRESS, Script, Hand, Eyebrow, Rule, Chip } from "../Editorial";
import { encryptText, cryptoAvailable } from "@/utils/journalCrypto";
import { TRIGGER_TYPES, futureChips, phaseTriggerOptions, resolveTrigger } from "./sealedTriggers";
import { formatLetterDate } from "@/utils/sealedLetters";
import JournalDialog from "../JournalDialog";
import { C } from "@/components/brand/cleanTokens";
import { withTimeout } from "@/utils/safeEntity";
import { format } from "date-fns";

const todayISO = () => format(new Date(), "yyyy-MM-dd");

const inputStyle = {
  width: "100%", padding: "11px 13px", borderRadius: 3, boxSizing: "border-box",
  background: C.surface, border: `1px solid ${C.hair}`,
  fontFamily: UI, fontSize: 14, color: C.ink, outline: "none",
};

export default function SealedLetterCompose({
  profile, user, onClose, onSealed, seedBody = "",
  thread = null, seedTriggerType = null, replyToLabel = "",   // v2: writing back into a thread
}) {
  const pending = useRef(null);
  const lock = useRef(false);
  const [body, setBody] = useState(seedBody || "");
  const [title, setTitle] = useState("");
  const [triggerType, setTriggerType] = useState(seedTriggerType || "future");
  const [futureDate, setFutureDate] = useState("");
  const [phase, setPhase] = useState("follicular");
  const [customDate, setCustomDate] = useState(false);
  const [sealing, setSealing] = useState(false);
  const [error, setError] = useState("");

  const canEncrypt = useMemo(() => cryptoAvailable(), []);
  const chips = useMemo(() => futureChips(), []);
  const phaseOpts = useMemo(() => phaseTriggerOptions(profile), [profile]);
  const hasCycle = !!profile?.last_period_start_date;

  const resolved = resolveTrigger({ type: triggerType, futureDate, phase, profile });
  const sealDate = resolved?.sealDate || null;
  const canSeal =
    canEncrypt && !sealing && body.trim().length >= 10 && !!sealDate && sealDate > todayISO();

  const handleSeal = async () => {
    setError("");
    if (body.trim().length < 10) { setError("A few words at least — write something for her."); return; }
    if (!resolved?.sealDate || resolved.sealDate <= todayISO()) { setError("Pick when it opens — a future date or your next phase."); return; }
    if (!canEncrypt) { setError("This device can't encrypt right now, so the letter won't be stored. Try a different browser."); return; }
    if (lock.current) return;
    lock.current = true;
    setSealing(true);
    try {
      const account = await withTimeout(base44.auth.me(), 3500, "Account");
      const owner = user?.id || profile?.user_id || account?.id;
      if (!owner || owner !== account?.id) throw new Error("Account changed");
      const key = JSON.stringify([owner, body.trim(), title.trim(), resolved.sealDate, resolved.trigger, thread]);
      let attempt = pending.current;
      if (attempt?.key !== key) {
        const envelope = await withTimeout(encryptText(body.trim(), resolved.trigger, thread ? { thread } : null), 6000, "Seal");
        const payload = { user_id: owner, body: envelope, seal_date: resolved.sealDate, title: title.trim() };
        attempt = { key, payload };
        pending.current = attempt;
        const write = base44.entities.SealedLetters.create(payload).then(result => {
          if (result?.id && (!result.user_id || result.user_id === owner)) attempt.id = result.id;
        });
        try {
          await withTimeout(write, 6000, "Seal letter");
        } catch (error) {
          if ([400, 401, 403, 404, 422].includes(error?.response?.status || error?.status)) pending.current = null;
          throw error;
        }
      }
      if (!attempt.id) throw new Error("Letter unavailable");
      const rows = await withTimeout(base44.entities.SealedLetters.filter({ user_id: owner, id: attempt.id }, "-created_date", 2), 5000, "Letter");
      const [saved] = rows;
      const verified = await withTimeout(base44.auth.me(), 3500, "Account");
      if (verified?.id !== owner || rows.length !== 1 || saved?.id !== attempt.id
        || !Object.entries(attempt.payload).every(([key, value]) => saved[key] === value)) {
        throw new Error("Letter not confirmed");
      }
      pending.current = null;
      onSealed?.(saved);
      onClose?.();
    } catch {
      setError("We couldn’t confirm your letter. Your words are still here. Try again.");
    } finally {
      lock.current = false;
      setSealing(false);
    }
  };

  return (
    <JournalDialog full title="Write a sealed letter" onClose={onClose} busy={sealing}>
      <fieldset disabled={sealing} style={{ margin: "0 auto", border: 0, padding: 0, maxWidth: 620, minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <Eyebrow>A sealed letter</Eyebrow>
          <button onClick={onClose} style={{ background: "transparent", border: "none", cursor: "pointer", fontFamily: UI, fontSize: 13, color: C.slate, fontWeight: 600 }}>Close</button>
        </div>

        <Script size={46} style={{ marginBottom: 6 }}>{thread ? "Write back to her" : "A letter to a future you"}</Script>
        <Hand size={20} color={C.ink} style={{ marginBottom: 18 }}>
          {thread
            ? `Answering ${replyToLabel || "your last letter"} — this seals into the same thread, so you can follow the whole correspondence later.`
            : "Write what you want her to know. Pick when she gets to read it. Sealed and encrypted until then — not even Jess can peek."}
        </Hand>

        {!canEncrypt && (
          <div style={{ display: "flex", gap: 10, alignItems: "flex-start", background: C.surface, border: `1px solid ${C.hair}`, borderRadius: 3, padding: "12px 14px", marginBottom: 16 }}>
            <ShieldAlert size={16} style={{ color: T.crimson, flexShrink: 0, marginTop: 1 }} />
            <span style={{ fontFamily: UI, fontSize: 12.5, color: C.ink, lineHeight: 1.5 }}>
              <strong>This browser can{"’"}t encrypt on-device</strong>, so a sealed letter can{"’"}t be made here — and we won{"’"}t store your words unencrypted. Rather than lose them, write it as a normal journal entry for now (it{"’"}s still private to you), or come back on a recent browser over https.
            </span>
          </div>
        )}

        {/* the letter — M8: don't let her pour out a long letter that can't be sealed */}
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          disabled={!canEncrypt}
          placeholder={canEncrypt ? "Dear future me…" : "Sealing isn’t available on this browser — see above."}
          style={{
            opacity: canEncrypt ? 1 : 0.55,
            width: "100%", minHeight: 240, background: C.surface, border: `1px solid ${C.hair}`,
            padding: "18px 20px", borderRadius: 3, resize: "none", fontFamily: SERIF, fontSize: 21,
            lineHeight: 1.6, color: C.ink, outline: "none", boxSizing: "border-box", marginBottom: 12,
          }} />

        <input aria-label="Letter title" value={title} onChange={(e) => setTitle(e.target.value)}
          placeholder="(optional) Give it a name" style={{ ...inputStyle, marginBottom: 24 }} />

        {/* trigger type — 4 editorial underline tabs */}
        <Eyebrow mb={10}>When it opens</Eyebrow>
        <div style={{ display: "flex", gap: 16, marginBottom: 14, flexWrap: "wrap" }}>
          {TRIGGER_TYPES.map((t) => {
            const on = t.id === triggerType;
            return (
              <button key={t.id} onClick={() => { setTriggerType(t.id); setError(""); }} style={{
                background: "transparent", border: "none", padding: "0 0 2px", cursor: "pointer",
                fontFamily: UI, fontSize: 12.5, letterSpacing: 0.4, color: on ? C.ink : C.slate,
                fontWeight: on ? 800 : 600, borderBottom: on ? `1px solid ${T.gold}` : "none",
              }}>{t.title}</button>
            );
          })}
        </div>
        <Hand size={17} color={C.slate} style={{ marginBottom: 12 }}>
          {TRIGGER_TYPES.find((t) => t.id === triggerType)?.blurb}
        </Hand>

        {/* per-trigger detail */}
        {triggerType === "future" && (
          <div style={{ marginBottom: 18 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
              {chips.map((c) => (
                <Chip key={c.label} active={futureDate === c.dateISO && !customDate}
                  onClick={() => { setFutureDate(c.dateISO); setCustomDate(false); setError(""); }}>{c.label}</Chip>
              ))}
              <Chip active={customDate} onClick={() => setCustomDate((v) => !v)}>Custom</Chip>
            </div>
            {customDate && (
              <input type="date" value={futureDate}
                min={new Date(Date.now() + 86400000).toISOString().split("T")[0]}
                onChange={(e) => { setFutureDate(e.target.value); setError(""); }}
                style={{ ...inputStyle, maxWidth: 220 }} />
            )}
          </div>
        )}

        {triggerType === "phase" && (
          <div style={{ marginBottom: 18 }}>
            {!hasCycle ? (
              <Hand size={17} color={C.ink}>
                Add your cycle in Settings and you can seal a letter until your next phase. For now, choose a date instead.
              </Hand>
            ) : (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {phaseOpts.map((p) => (
                  <Chip key={p.phase} active={phase === p.phase} onClick={() => { setPhase(p.phase); setError(""); }}>
                    {p.label}{p.dateISO ? ` · ${formatLetterDate(p.dateISO)}` : ""}
                  </Chip>
                ))}
              </div>
            )}
          </div>
        )}

        {(triggerType === "cycle" || triggerType === "anniversary") && sealDate && (
          <div style={{ marginBottom: 18 }}>
            <Chip active>{`Opens ${formatLetterDate(sealDate)}`}</Chip>
          </div>
        )}

        {sealDate && (
          <div style={{ fontFamily: UI, fontSize: 12, color: C.slate, fontWeight: 600, letterSpacing: 0.4, marginBottom: 18 }}>
            {resolved?.trigger?.label} · {formatLetterDate(sealDate)}
          </div>
        )}

        {error && <div role="alert" style={{ fontFamily: UI, fontSize: 14, color: C.crimson, marginBottom: 14 }}>{error}</div>}

        <Rule w={28} c={T.gold} mb={18} />

        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <button onClick={handleSeal} disabled={!canSeal} style={{
            background: "transparent", border: `1px solid ${T.gold}`, padding: "11px 26px",
            cursor: canSeal ? "pointer" : "default", fontFamily: HAND, fontWeight: 600, fontSize: 19,
            color: C.ink, textShadow: PRESS, borderRadius: 3, opacity: canSeal ? 1 : 0.5,
          }}>{sealing ? "Sealing…" : "Seal it"}</button>
        </div>

        <div style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 18, fontFamily: UI, fontSize: 12, color: C.slate, letterSpacing: 0.5, fontWeight: 600 }}>
          <Lock size={11} /> Encrypted on this device with a key only this device holds. The server stores only the cipher.
        </div>
      </fieldset>
    </JournalDialog>
  );
}
