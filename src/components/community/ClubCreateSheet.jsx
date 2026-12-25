// Community · START A CLUB — the member-created-club composer (F2, 2026-08-06).
// SHIPPED BEHIND clubsConfig.CLUBS_USER_CREATE_ENABLED — only mounted when the flag is on. The OSA/ICO
// floor is set HERE in the copy (you become the NAMED, accountable host; the space + every message is
// screened + 18+; anything unsafe is removed) and enforced SERVER-side (club.create screens name+line+
// intro, records host_user_id, and the report/auto-hide/remove path). Anonymous alias only — no location.
import React, { useLayoutEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X, ShieldCheck, UserCheck, EyeOff } from "lucide-react";
import { C, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { UI } from "@/components/journal/Editorial";
import { clubApi } from "./club";

const CATS = [["Together", "meet-ups & shared activities"], ["Reading", "a book or shared read"], ["Games", "play together"]];
const field = {
  display: "block", width: "100%", minHeight: 46, boxSizing: "border-box", background: C.surface,
  border: `1px solid ${C.slate}`, borderRadius: 10, padding: "11px 12px", fontFamily: UI,
  fontSize: 16, color: C.ink, margin: "5px 0 14px",
};
const primaryBtn = {
  width: "100%", minHeight: 48, background: C.ink, color: C.surface, border: "none",
  borderRadius: 12, padding: "13px 16px", fontFamily: UI, fontSize: 15, fontWeight: 700, cursor: "pointer",
};
const unconfirmed = "We couldn’t confirm whether your space was created. Check the clubs directory before trying again to avoid starting it twice.";

export default function ClubCreateSheet(props) {
  // Never carry a draft or a pending response into another member's account.
  return <ClubComposer key={props.user?.id} {...props} />;
}

function ClubComposer({ user, onClose, onCreated }) {
  const [name, setName] = useState("");
  const [line, setLine] = useState("");
  const [intro, setIntro] = useState("");
  const [category, setCategory] = useState("Together");
  const [busy, setBusy] = useState(false);
  const [invalidName, setInvalidName] = useState(false);
  const [msg, setMsg] = useState("");
  const [disabled, setDisabled] = useState(false);
  const [created, setCreated] = useState(null);
  const title = useRef(null);
  const nameField = useRef(null);
  const feedback = useRef(null);
  const pending = useRef(false);
  const opener = useRef(null);

  useLayoutEffect(() => () => { pending.current = false; }, []);
  useLayoutEffect(() => {
    if (created || msg || busy) feedback.current?.focus();
  }, [created, msg, busy]);

  const close = () => {
    pending.current = false;
    if (created) onCreated?.(created);
    onClose?.();
  };

  const submit = async (event) => {
    event.preventDefault();
    if (pending.current || disabled || created || !user?.id) return;
    if (name.trim().length < 2) {
      setInvalidName(true);
      nameField.current?.focus();
      return;
    }
    pending.current = true;
    setBusy(true);
    setMsg("");
    try {
      const r = await clubApi.create(user, { name, line, intro, category });
      if (!pending.current) return;
      if (r?.disabled) {
        setDisabled(true);
        setMsg(r.message || "Starting your own space is coming soon.");
      } else if (r?.held) {
        setMsg(r.message || "That didn’t pass our community care rules. Try describing it more gently.");
      } else if (r?.ok === true && r.club?.id && r.club.mine === true && !r.club.hidden) {
        setCreated(r.club);
      } else {
        setMsg(r?.ok === false && r.message ? r.message : unconfirmed);
      }
    } catch {
      if (pending.current) setMsg(unconfirmed);
    } finally {
      if (pending.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay style={{ position: "fixed", inset: 0, zIndex: 2000, background: "rgba(25,21,16,0.45)" }} />
        <Dialog.Content
          className="fw-clean fw-sheet-safe"
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            opener.current = document.activeElement;
            title.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
          }}
          style={{
            position: "fixed", bottom: 0, left: "50%", transform: "translateX(-50%)", zIndex: 2001,
            width: "100%", maxWidth: 460, boxSizing: "border-box", background: C.surface, color: C.ink,
            boxShadow: CLEAN_SHADOW, borderRadius: "18px 18px 0 0", padding: "16px 18px",
            maxHeight: "90dvh", overflowY: "auto", overscrollBehavior: "contain", fontFamily: UI, fontSize: 14,
          }}
        >
          <style>{CLEAN_CSS}</style>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
            <Dialog.Title ref={title} tabIndex={-1} style={{ margin: 0, fontFamily: "'Fraunces', serif", fontSize: 22 }}>Start a space</Dialog.Title>
            <Dialog.Close aria-label="Close" style={{ width: 44, height: 44, display: "grid", placeItems: "center", background: "transparent", border: "none", cursor: "pointer", color: C.ink }}><X size={20} /></Dialog.Close>
          </div>

          {created ? (
            <>
              <p ref={feedback} tabIndex={-1} role="status" style={{ overflowWrap: "anywhere" }}>
                Your space “{created.name || name.trim()}” has been created.
              </p>
              <button type="button" onClick={close} style={primaryBtn}>Done</button>
            </>
          ) : (
            <form onSubmit={submit}>
              {/* the floor, said plainly — you're the accountable host; it's screened + 18+ */}
              <div style={{ background: C.ground, borderRadius: 12, padding: "12px 13px", marginBottom: 16 }}>
                {[[UserCheck, "You'll be the host", "You're the named, responsible person for this space. Keep it kind — a host who lets it turn unsafe can be asked to step down."],
                  [ShieldCheck, "Screened + 18+", "The name and every message are checked; anything unsafe or unkind is removed. Members are anonymous and 18+."],
                  [EyeOff, "Anonymous, no location", "You're a botanical alias here — never a name, never a place."]].map(([Ic, h, b]) => (
                  <div key={h} style={{ display: "flex", gap: 9, marginBottom: 8 }}>
                    <Ic aria-hidden="true" size={18} color={C.ink} style={{ flexShrink: 0, marginTop: 1 }} />
                    <div><strong>{h}</strong><div style={{ color: C.slate, lineHeight: 1.45 }}>{b}</div></div>
                  </div>
                ))}
              </div>

              <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                <label>Name your space
                  <input ref={nameField} value={name} maxLength={80} aria-required="true"
                    aria-invalid={invalidName} aria-describedby={invalidName ? "club-name-error" : undefined}
                    onChange={(e) => {
                      setName(e.target.value);
                      setInvalidName(false);
                    }} style={field} />
                </label>
                {invalidName && <p role="alert" id="club-name-error">Give your space a name with at least two characters.</p>}
                <label>One line — what's it for?
                  <input value={line} maxLength={160} onChange={(e) => setLine(e.target.value)} style={field} />
                </label>
                <div role="group" aria-label="Space category" style={{ display: "flex", gap: 8, marginBottom: 14 }}>
                  {CATS.map(([c, sub]) => (
                    <button key={c} type="button" onClick={() => setCategory(c)} aria-pressed={category === c} title={sub}
                      style={{
                        flex: 1, minHeight: 46, background: category === c ? C.ink : C.surface,
                        border: `1px solid ${C.slate}`, borderRadius: 10, padding: "9px 6px", fontFamily: UI,
                        fontSize: 14, fontWeight: 700, color: category === c ? C.surface : C.ink, cursor: "pointer",
                      }}>{c}</button>
                  ))}
                </div>
                <label>Welcome message (optional)
                  <textarea value={intro} maxLength={600} onChange={(e) => setIntro(e.target.value)} placeholder="A warm welcome for whoever wanders in" rows={3} style={{ ...field, resize: "vertical" }} />
                </label>
              </fieldset>
              <p ref={feedback} tabIndex={-1} role="status" style={{ color: C.ink, lineHeight: 1.45, overflowWrap: "anywhere" }}>
                {!user?.id ? "Sign in to start a space." : busy ? "Starting your space…" : msg}
              </p>
              <button type="submit" disabled={busy || disabled || !user?.id} style={primaryBtn}>
                {busy ? "Starting…" : msg && !disabled ? "Try again" : "Start this space"}
              </button>
              <p style={{ color: C.slate, textAlign: "center", margin: "10px 0 0" }}>By starting a space you agree to keep it safe and kind for the women in it.</p>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
