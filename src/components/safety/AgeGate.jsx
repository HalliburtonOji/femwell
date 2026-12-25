// AgeGate — the 18+ boundary that wraps a peer surface (scaffolding).
//
// Renders its children only once the person has confirmed they're 18 or over;
// otherwise it shows the gate. Wrap any adults-only surface:
//   <AgeGate ownerId={user.id} surfaceName="the Community" onDecline={() => navigate(-1)}>
//     <Community />
//   </AgeGate>
//
// AGE ASSURANCE (Halli's decision, 2026-07-08): a LIGHT, self-declared 18+ affirmation
// only — NO facial age estimation, NO ID checks ("it's not a porn site, accept what we
// need to"). The minimum reasonable 18+ confirmation, recorded locally. A real legal
// check is still worth doing before public launch, but this is the direction.

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ShieldCheck } from "lucide-react";
import { PAPER_BG, T, UI, Script, Hand, Eyebrow, Rule, Z } from "../journal/Editorial";
import { useScrollLock } from "@/utils/useScrollLock";
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { ageKey, isAdultConfirmed, confirmAdult } from "./ageAssurance";

export default function AgeGate(props) {
  return <AccountAgeGate key={JSON.stringify(props.ownerId)} {...props} />;
}

function AccountAgeGate({ children, ownerId, surfaceName = "this space", onDecline, clean = false, zIndex = Z.gate }) {
  const [approved, setApproved] = useState(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const attempt = useRef(0);
  const verify = useCallback(async (affirm = false) => {
    const ticket = ++attempt.current;
    setChecking(true);
    setError("");
    try {
      if (!ageKey(ownerId)) throw new Error("Account unavailable");
      const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
      if (attempt.current !== ticket) return;
      if (account?.id !== ownerId) throw new Error("Account changed");
      if (affirm && !confirmAdult(ownerId)) {
        setError("We couldn’t save your confirmation on this device. Please try again.");
        return;
      }
      if (isAdultConfirmed(ownerId)) setApproved(ownerId);
    } catch {
      if (attempt.current === ticket) setError("We couldn’t confirm your account. Please try again.");
    } finally {
      if (attempt.current === ticket) setChecking(false);
    }
  }, [ownerId]);
  useLayoutEffect(() => {
    if (isAdultConfirmed(ownerId)) verify();
    return () => { attempt.current++; };
  }, [ownerId, verify]);
  useLayoutEffect(() => {
    if (!approved) return;
    const invalidate = event => {
      if (event.key === null || event.key === ageKey(approved)) {
        if (!isAdultConfirmed(approved)) setApproved(null);
      }
    };
    window.addEventListener("storage", invalidate);
    return () => window.removeEventListener("storage", invalidate);
  }, [approved]);
  const ok = !!approved && isAdultConfirmed(approved);
  const decline = () => {
    attempt.current++;
    setChecking(false);
    onDecline?.();
  };
  const intro = useRef(null);
  // An explicit Ideas route previews the clean gate at this owner. Existing
  // Community and letter routes retain their current appearance until reviewed.
  const calmPreview = clean || (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("appearance") === "calm");
  useScrollLock(!ok);   // lock background scroll while the gate is shown
  if (ok) return children;

  return (
    <Dialog.Root open onOpenChange={open => { if (!open) decline(); }}>
      <Dialog.Portal>
        <Dialog.Content aria-describedby={undefined} aria-label="Adults only — age check" className="fw-sheet-safe"
          onOpenAutoFocus={event => { event.preventDefault(); intro.current?.focus({ preventScroll: true }); }}
          onCloseAutoFocus={event => event.preventDefault()}
          style={{ position: "fixed", inset: 0, zIndex, overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", ...(calmPreview ? { background: "#F5F4F1", backgroundImage: "none", color: "#191510" } : PAPER_BG) }}>
      <Dialog.Title ref={intro} tabIndex={-1} className="sr-only">Adults only — age check</Dialog.Title>
      <div style={{ maxWidth: 480, margin: "0 auto", padding: calmPreview ? "clamp(44px,10vh,90px) 24px 60px" : "56px 24px 60px" }}>
        {calmPreview ? <>
          <p style={{ font: `700 12px/1.4 ${UI}`, letterSpacing: ".14em", textTransform: "uppercase", color: "#6E6A61", margin: "0 0 16px" }}>Before you go in</p>
          <div style={{ display: "flex", alignItems: "center", gap: 12, borderBottom: "1px solid #D9C79B", paddingBottom: 14, marginBottom: 22 }}><ShieldCheck size={21} color="#A8893F"/><h2 style={{ font: "400 46px/1.1 Ephesis,cursive", color: "#7A1A12", margin: 0 }}>Adults only</h2></div>
          <p style={{ font: "italic 600 27px/1.18 'FemWell Editorial','Cormorant Garamond',Georgia,serif", color: "#51444e", margin: "0 0 16px" }}>{surfaceName === "this space" ? "This space" : `${surfaceName.charAt(0).toUpperCase()}${surfaceName.slice(1)}`} is a grown-up space.</p>
          <p style={{ font: "500 16px/1.55 'FemWell Editorial','Cormorant Garamond',Georgia,serif", margin: "0 0 15px" }}>For women and everyone living a woman’s health journey. Confirm you’re 18 or over to come in.</p>
          <p style={{ font: `500 13px/1.5 ${UI}`, color: "#6E6A61", margin: "0 0 24px" }}>Your confirmation stays on this device. No ID or photo.</p>
        </> : <>
          <Eyebrow mb={12}>Before you go in</Eyebrow>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}><ShieldCheck size={20} style={{ color: T.gold }} /><Script size={40} style={{ width: "auto" }}>Adults only</Script></div>
          <Rule mb={18} />
          <Hand size={20} color={T.inkSoft} style={{ marginBottom: 10 }}>{surfaceName === "this space" ? "This space" : `${surfaceName.charAt(0).toUpperCase()}${surfaceName.slice(1)}`} is for women — and everyone living a woman{"’"}s health journey. It{"’"}s a candid, grown-up space, so you just need to be 18 or over to come in.</Hand>
          <p style={{ fontFamily: UI, fontSize: 12, color: T.muted, lineHeight: 1.55, marginBottom: 24 }}>Tapping below confirms you{"’"}re 18 or over. That{"’"}s all we ask — no ID, no photo.</p>
        </>}

        {error && <p role="alert" style={{ fontFamily: UI, fontSize: 14 }}>{error}</p>}
        <button type="button" disabled={checking} onClick={() => verify(true)} style={{
          width: "100%", background: calmPreview ? "#51444e" : T.ink, color: calmPreview ? "#fff" : T.paperHi, border: "none", borderRadius: calmPreview ? 16 : 12,
          padding: "14px 16px", fontFamily: UI, fontSize: 14, fontWeight: 700, letterSpacing: 0.3, cursor: "pointer", marginBottom: 12,
        }}>{checking ? "Checking your account…" : <>I{"’"}m 18 or over — come in</>}</button>
        <button type="button" onClick={decline} style={{
          width: "100%", background: "transparent", color: calmPreview ? "#191510" : T.ink, border: `1px solid ${calmPreview ? "#EAE7E0" : T.paperDeep}`, borderRadius: calmPreview ? 16 : 12,
          minHeight: 44, padding: "12px 16px", fontFamily: UI, fontSize: 13, fontWeight: 600, cursor: "pointer",
        }}>Not now</button>
      </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
