// SealedLetterCompose — write a letter to a future you, then seal it (Phase 2).
//
// Editorial full-screen composer (same cream/ink system as NewEntrySheet). The
// writer chooses one of 4 unlock triggers; on "Seal it" the body is encrypted
// on-device (real AES-GCM via journalCrypto) and only the CIPHERTEXT is written
// to base44 — the server never sees the words. Lives inside the Journal.

import { useState, useLayoutEffect, useMemo, useRef } from "react";
import { Lock, ShieldAlert } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { settingsAccount } from "@/components/profile/profileData";
import { readLetters, validDay } from "./verifiedLetters";
import { T, UI, HAND, SERIF, PRESS, Script, Hand, Eyebrow, Rule, Chip } from "../Editorial";
import { encryptText, cryptoAvailable, isEncryptedEnvelope } from "@/utils/journalCrypto";
import { TRIGGER_TYPES, futureChips, phaseTriggerOptions, resolveTrigger } from "./sealedTriggers";
import { formatLetterDate } from "@/utils/sealedLetters";
import JournalDialog from "../JournalDialog";
import { C } from "@/components/brand/cleanTokens";
import { withTimeout } from "@/utils/safeEntity";
import { addDays, format } from "date-fns";

const todayISO = () => format(new Date(), "yyyy-MM-dd");

const inputStyle = {
  width: "100%", padding: "11px 13px", borderRadius: 3, boxSizing: "border-box",
  background: C.surface, border: `1px solid ${C.hair}`,
  fontFamily: UI, fontSize: 14, color: C.ink, outline: "none",
};

export default function SealedLetterCompose(props) {
  const { user } = useAuth();
  const expected = props.user?.id || props.profile?.user_id;
  if (!user?.id || (expected && expected !== user.id)) {
    return <JournalDialog title="Write a sealed letter" onClose={props.onClose}>
      <p role="alert">Sign in to write a letter.</p>
      <button onClick={props.onClose}>Close</button>
    </JournalDialog>;
  }
  const profile = props.profile?.user_id === user.id ? props.profile : null;
  return <Composer key={user.id} {...props} user={user} profile={profile} />;
}

function Composer({
  profile, user, onClose, onSealed, seedBody = "", restoreFocus,
  thread = null, seedTriggerType = null, replyToLabel = "",   // v2: writing back into a thread
}) {
  const pending = useRef(null);
  const lock = useRef(false);
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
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
  const hasCycle = phaseOpts.some(option => option.dateISO);

  const resolved = resolveTrigger({ type: triggerType, futureDate, phase, profile });
  const sealDate = resolved?.sealDate || null;
  const canSeal =
    canEncrypt && !sealing && body.trim().length >= 10 && validDay(sealDate) && sealDate > todayISO();

  const handleSeal = async () => {
    setError("");
    if (body.trim().length < 10) { setError("A few words at least — write something for her."); return; }
    if (!validDay(sealDate) || sealDate <= todayISO()) { setError("Pick when it opens — a future date or your next phase."); return; }
    if (!canEncrypt) { setError("This device can't encrypt right now, so the letter won't be stored. Try a different browser."); return; }
    if (lock.current) return;
    lock.current = true;
    setSealing(true);
    try {
      const owner = user.id;
      await settingsAccount(owner);
      if (!active.current) return;
      if (!pending.current) {
        const envelope = await withTimeout(encryptText(body.trim(), resolved.trigger, thread ? { thread } : null), 6000, "Seal");
        if (!isEncryptedEnvelope(envelope)) throw new Error("Unable to seal");
        await settingsAccount(owner);
        if (!active.current) return;
        if (sealDate <= todayISO()) throw new Error("Choose a future date");
        const payload = {
          user_id: owner, body: envelope, seal_date: sealDate, title: title.trim(), created_at: new Date().toISOString(),
        };
        const request = base44.entities.SealedLetters.create(payload).catch(() => null);
        pending.current = { payload, request };
      }
      const { payload, request } = pending.current;
      const receipt = await withTimeout(request, 6000, "Seal letter");
      if (!active.current) return;
      if (receipt?.user_id != null && receipt.user_id !== owner) throw new Error("Account changed");
      const [saved] = await readLetters(owner, receipt?.id ? { id: receipt.id } : { created_at: payload.created_at });
      if (!active.current) return;
      if (!saved && (!receipt || receipt.error || receipt.success === false || receipt.ok === false)) pending.current = null;
      if (!saved || receipt?.error || receipt?.success === false || receipt?.ok === false || saved.unsealed_at ||
          !["user_id", "body", "seal_date", "title"].every(key => saved[key] === payload[key])) {
        throw new Error("Letter not confirmed");
      }
      pending.current = null;
      onSealed?.(saved);
      onClose?.();
    } catch {
      if (active.current) setError("We couldn’t confirm your letter. Your words are still here. Try again.");
    } finally {
      lock.current = false;
      if (active.current) setSealing(false);
    }
  };

  return (
    <JournalDialog full title="Write a sealed letter" onClose={onClose} busy={sealing}
      restoreFocus={restoreFocus} focusSelector="textarea:not(:disabled)">
      <fieldset disabled={sealing} style={{ margin: "0 auto", border: 0, padding: 0, maxWidth: 620, minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <Eyebrow>A sealed letter</Eyebrow>
          <button onClick={onClose} style={{ background: "transparent", border: "none", cursor: "pointer", fontFamily: UI, fontSize: 13, color: C.slate, fontWeight: 600 }}>Close</button>
        </div>

        <Script size={46} style={{ marginBottom: 6 }}>{thread ? "Reply to your past self" : "A letter to your future self"}</Script>
        <Hand size={20} color={C.ink} style={{ marginBottom: 18 }}>
          {thread
            ? `Your reply will stay with ${replyToLabel || "your last letter"}. Choose when to read it.`
            : "Write to yourself and choose when to read your letter."}
        </Hand>

        {!canEncrypt && (
          <div style={{ display: "flex", gap: 10, alignItems: "flex-start", background: C.surface, border: `1px solid ${C.hair}`, borderRadius: 3, padding: "12px 14px", marginBottom: 16 }}>
            <ShieldAlert size={16} style={{ color: T.crimson, flexShrink: 0, marginTop: 1 }} />
            <span style={{ fontFamily: UI, fontSize: 12.5, color: C.ink, lineHeight: 1.5 }}>
              This browser can’t encrypt your letter. Try a browser that supports device encryption.
            </span>
          </div>
        )}

        <fieldset disabled={!!pending.current} style={{ border: 0, minWidth: 0, margin: 0, padding: 0 }}>
          {/* the letter — M8: don't let her pour out a long letter that can't be sealed */}
          <textarea
            aria-label="Your letter"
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
            placeholder="Optional title" style={{ ...inputStyle, marginBottom: 8 }} />
          <p style={{ marginBottom: 20, fontSize: 13 }}>The title stays visible in your list. Only the letter itself is encrypted.</p>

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
                <input type="date" aria-label="Opening date" value={futureDate}
                  min={format(addDays(new Date(), 1), "yyyy-MM-dd")}
                  onChange={(e) => { setFutureDate(e.target.value); setError(""); }}
                  style={{ ...inputStyle, maxWidth: 220 }} />
              )}
            </div>
          )}

          {triggerType === "phase" && (
            <div style={{ marginBottom: 18 }}>
              {!hasCycle ? (
                <Hand size={17} color={C.ink}>
                  Check your cycle dates in Settings or choose a date instead.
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

          {triggerType === "cycle" && !sealDate && <p>Check your average cycle length in Settings or choose a date instead.</p>}
          {sealDate && (
            <div style={{ fontFamily: UI, fontSize: 12, color: C.slate, fontWeight: 600, letterSpacing: 0.4, marginBottom: 18 }}>
              {validDay(sealDate) && sealDate > todayISO() ? "Opens " + formatLetterDate(sealDate) : "Choose a future date."}
            </div>
          )}

        </fieldset>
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
          <Lock size={11} /> Open this letter in the same browser. Clearing site data removes the key you’ll need to read it.
        </div>
      </fieldset>
    </JournalDialog>
  );
}
