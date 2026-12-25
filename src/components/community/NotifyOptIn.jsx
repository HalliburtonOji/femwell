// Community · NOTIFY OPT-IN (F3, 2026-08-06). A gentle, opt-in toggle for background nudges (someone
// replied / your turn / a new message). In-app markers stay the primary path — this is best-effort.
// On iOS-not-installed, web push can't work, so we show a soft, DISMISSIBLE "add to home screen" nudge
// instead of a permission prompt that would do nothing. Never nags: dismissal is remembered.
import React, { useEffect, useId, useState } from "react";
import { Bell, BellOff, Share, X } from "lucide-react";
import { UI } from "@/components/journal/Editorial";
import { C, CLEAN_CSS } from "@/components/brand/cleanTokens";
import { pushSupported, iosNeedsInstall, isPushOn, enablePush, disablePush, notifyPermission } from "./push";

const NUDGE_KEY = "fw_ios_install_nudge_dismissed";
const panel = { background: C.surface, border: `1px solid ${C.hair}`, borderRadius: 12, padding: "12px 14px", fontFamily: UI };
const caption = { fontSize: 14, fontWeight: 600, lineHeight: 1.4, color: C.slate };
const control = { minHeight: 44, minWidth: 44, padding: 0, display: "grid", placeItems: "center", background: "transparent", border: "none", flexShrink: 0 };

export default function NotifyOptIn({ user }) {
  const [nudgeDismissed, setNudgeDismissed] = useState(() => { try { return localStorage.getItem(NUDGE_KEY) === "1"; } catch { return false; } });

  // iOS, not installed → the gentle install nudge (not a dead toggle)
  if (iosNeedsInstall()) {
    if (nudgeDismissed) return null;
    return (
      <div className="fw-clean" style={panel}>
        <style>{CLEAN_CSS}</style>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <Bell size={18} color={C.slate} aria-hidden="true" style={{ flexShrink: 0 }} />
          <div style={{ ...caption, color: C.ink, flex: 1 }}>Want a gentle nudge when someone replies?</div>
          <button type="button" onClick={() => { try { localStorage.setItem(NUDGE_KEY, "1"); } catch { /* ignore */ } setNudgeDismissed(true); }}
            aria-label="Dismiss home screen tip" style={{ ...control, cursor: "pointer", color: C.slate }}><X size={18} aria-hidden="true" /></button>
        </div>
        <div style={caption}>
          On iPhone, tap <Share size={14} aria-hidden="true" style={{ verticalAlign: "-1px" }} /> <b>Share</b>, then <b>Add to Home Screen</b>. Open FemWell from your home screen to turn nudges on here. The in-app markers always show your turn.
        </div>
      </div>
    );
  }

  if (!pushSupported()) return null; // silently absent where the browser can't do it
  return <PushSwitch key={user?.id} user={user} />;
}

function PushSwitch({ user }) {
  const descriptionId = useId();
  const [on, setOn] = useState(null);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const blocked = notifyPermission() === "denied";
  const unavailable = on === null || busy || blocked || !user?.id;

  useEffect(() => {
    let active = true;
    isPushOn().then((subscribed) => {
      if (active) setOn(subscribed);
    }).catch(() => {
      if (active) setMsg("We couldn't check nudges on this device. Reopen these settings to try again.");
    }).finally(() => {
      if (active) setChecking(false);
    });
    return () => { active = false; };
  }, []);

  const toggle = async () => {
    if (unavailable || notifyPermission() === "denied") return;
    setBusy(true);
    setMsg("");
    try {
      const result = on ? await disablePush(user) : await enablePush(user);
      // The unsubscribe helper can resolve even when the device subscription remains.
      if (!result?.ok || (on && await isPushOn())) {
        setMsg(result?.reason === "denied" ? "Allow notifications in your browser settings to turn nudges on."
          : `Couldn't turn nudges ${on ? "off" : "on"} just now. Please try again.`);
        return;
      }
      setOn(!on);
    } catch {
      setMsg("Couldn't update nudges just now. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fw-clean" style={panel}>
      <style>{CLEAN_CSS}</style>
      <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
        <span aria-hidden="true" style={{ width: 32, height: 32, borderRadius: 999, background: C.ground, display: "grid", placeItems: "center", flexShrink: 0 }}>
          {on && !blocked ? <Bell size={18} color={C.crimson} /> : <BellOff size={18} color={C.slate} />}
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ ...caption, color: C.ink }}>Gentle nudges</div>
          <div id={descriptionId} style={caption}>A quiet ping on this device when someone replies or it's your turn. Off by default. In-app markers always show too.</div>
        </div>
        <button type="button" onClick={toggle} role="switch" aria-label="Gentle nudges" aria-describedby={descriptionId}
          aria-checked={on === true && !blocked} aria-disabled={unavailable} aria-busy={busy || checking}
          style={{ ...control, width: 48, cursor: unavailable ? "default" : "pointer" }}>
          <span style={{ display: "flex", justifyContent: on && !blocked ? "flex-end" : "flex-start", width: 46, padding: 3, borderRadius: 999, background: on && !blocked ? C.crimson : C.slate }}>
            <span style={{ width: 21, height: 21, borderRadius: 999, background: C.surface }} />
          </span>
        </button>
      </div>
      <div role="status" style={{ ...caption, color: C.ink }}>
        {blocked ? "Notifications are blocked in your browser settings."
          : !user?.id ? "Sign in to manage nudges."
          : checking ? "Checking nudges on this device…"
          : busy ? "Updating nudges…" : msg}
      </div>
    </div>
  );
}
