import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import * as Dialog from "@radix-ui/react-dialog";
import { X, Bell, Droplets, Flame, Heart, CalendarDays } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { C, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { settingsAccount } from "@/components/profile/profileData";

const TYPE_ICONS = {
  daily_checkin_reminder: Bell,
  hydration_nudge: Droplets,
  streak_alert: Flame,
  medication_reminder: Heart,
  phase_change: CalendarDays,
  insight_ready: Bell,
  panic_followup: Heart,
  symptom_alert: Bell,
  program_reminder: CalendarDays,
  community_reply: Bell,
  community_message: Bell,
  community_turn: Bell,
  community_nudge: Bell,
};

// Notification body and destination arrive as data. Only app-owned routes
// emitted by the reminder, insight and Community surfaces may open here.
const destinations = new Set([
  "/Today", "/Today?open_log=1", "/Today?tab=track", "/Track", "/Track?focus=cycle",
  "/Track?focus=meds", "/Planner", "/ProgramsHub", "/Pulse", "/Insights", "/Health",
  "/Nutrition", "/Community", "/Community?view=games",
]);

export function belongsToUser(note, userId) {
  return !!userId && note?.user_id === userId && typeof note.id === "string" &&
    Boolean(note.id.trim()) && note.notification_type !== "waitlist";
}

function complete(value) {
  return !!value && !value.error && !value.failed && !value.partial && !value.partialFailure &&
    value.ok !== false && value.success !== false;
}

export function ownedNotifications(notes, userId) {
  if (!Array.isArray(notes) || !complete(notes)) throw new Error("Notifications unavailable");
  const owned = notes.filter(note => belongsToUser(note, userId));
  if (owned.some(note => !complete(note)) || new Set(owned.map(note => note.id)).size !== owned.length) {
    throw new Error("Notifications unavailable");
  }
  return owned;
}

async function readOne(userId, id) {
  const rows = await withTimeout(base44.entities.NotificationLog.filter({ user_id: userId, id }, "-sent_at", 2));
  await settingsAccount(userId);
  if (!Array.isArray(rows) || rows.length !== 1 || !ownedNotifications(rows, userId).length || rows[0].id !== id) {
    throw new Error("Notification unavailable");
  }
  return rows[0];
}

export default function NotificationSheet({ open, userId, ...props }) {
  if (!open || !userId) return null;
  return <OpenSheet key={userId} userId={userId} {...props} />;
}

function OpenSheet({ onClose, userId, onRead, opener, onNavigate }) {
  const [notifications, setNotifications] = useState([]);
  const [status, setStatus] = useState("loading");
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(new Set());
  const [busyId, setBusyId] = useState(null);
  const pending = useRef(null);
  const active = useRef(false);
  const leaving = useRef(false);
  const trigger = useRef(opener || document.activeElement);
  const closeButton = useRef(null);
  const navigate = useNavigate();

  useLayoutEffect(() => {
    active.current = true;
    const closeOnBack = () => {
      active.current = false;
      leaving.current = true;
      onClose();
    };
    window.addEventListener("popstate", closeOnBack);
    return () => {
      active.current = false;
      window.removeEventListener("popstate", closeOnBack);
    };
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    async function loadNotifications() {
      try {
        await settingsAccount(userId);
        if (cancelled || !active.current) return;
        const notes = await withTimeout(base44.entities.NotificationLog.filter({ user_id: userId }, "-sent_at", 50));
        if (cancelled || !active.current) return;
        await settingsAccount(userId);
        if (cancelled || !active.current) return;
        const owned = ownedNotifications(notes, userId);
        setNotifications(owned);
        setStatus("ready");
      } catch {
        if (!cancelled && active.current) setStatus("error");
      }
    }
    loadNotifications();
    return () => { cancelled = true; };
  }, [userId, attempt]);

  const handleTap = async (notif) => {
    if (!active.current || pending.current) return;
    if (notif.is_read === true && !destinations.has(notif.action_route)) return;
    pending.current = notif.id;
    setBusyId(notif.id);
    try {
      await settingsAccount(userId);
      if (!active.current) return;
      const current = await readOne(userId, notif.id);
      if (!active.current) return;
      if (current.action_route !== notif.action_route || current.title !== notif.title ||
        current.body !== notif.body || current.notification_type !== notif.notification_type) {
        throw new Error("Notification changed");
      }
      if (current.is_read !== true) {
        const saved = await withTimeout(base44.entities.NotificationLog.update(notif.id, {
          is_read: true, opened_at: new Date().toISOString(),
        }));
        if (!active.current) return;
        if (!belongsToUser(saved, userId) || saved.id !== notif.id ||
            saved.is_read !== true || !complete(saved)) {
          throw new Error("Read status unconfirmed");
        }
        const verified = await readOne(userId, notif.id);
        if (!active.current) return;
        if (verified.is_read !== true || verified.action_route !== current.action_route) {
          throw new Error("Read status unconfirmed");
        }
      }
      setNotifications(prev => prev.map(n => n.id === notif.id ? { ...n, is_read: true } : n));
      setFailed(previous => {
        const next = new Set(previous);
        next.delete(notif.id);
        return next;
      });
      if (notif.is_read !== true) onRead?.();
      if (destinations.has(current.action_route)) {
        leaving.current = true;
        active.current = false;
        onClose();
        onNavigate?.();
        navigate(current.action_route === "/Today?tab=track" ? "/Track" : current.action_route);
      } else {
        closeButton.current?.focus({ preventScroll: true });
      }
    } catch (error) {
      if (!active.current) return;
      if (error?.message === "Account changed") {
        setNotifications([]);
        setStatus("error");
      } else setFailed(previous => new Set(previous).add(notif.id));
    } finally {
      pending.current = null;
      if (active.current) setBusyId(null);
    }
  };

  return (
    <Dialog.Root open onOpenChange={next => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay style={{ position: "fixed", inset: 0, zIndex: 9991, background: "rgba(25,21,16,.34)" }} />
        <Dialog.Content
          className="fw-clean fw-notifications"
          aria-describedby={undefined}
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (!leaving.current && trigger.current?.isConnected) trigger.current.focus({ preventScroll: true });
          }}
          style={{
            position: "fixed", inset: "auto 0 0", zIndex: 9992, margin: "auto", maxWidth: 480,
            maxHeight: "88dvh", display: "flex", flexDirection: "column",
            background: C.surface, borderRadius: "24px 24px 0 0", boxShadow: CLEAN_SHADOW,
          }}
        >
          <style>{CLEAN_CSS}{`
            .fw-notifications button { min-height:44px; min-width:44px; text-shadow:none; }
            .fw-notifications button:focus-visible { outline:2px solid ${C.ink}; outline-offset:-3px; }
          `}</style>
          <div style={{
            display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8,
            padding: "14px 18px", borderBottom: "1px solid " + C.hair,
          }}>
            <Dialog.Title style={{ fontSize: 22, margin: 0 }}>Notifications</Dialog.Title>
            <Dialog.Close ref={closeButton} aria-label="Close notifications" style={{
              borderRadius: 24, background: C.sunk, border: "1px solid " + C.hair,
              color: C.ink, display: "grid", placeItems: "center",
            }}>
              <X size={18} aria-hidden />
            </Dialog.Close>
          </div>

          <div className="fw-sheet-safe" style={{
            overflowY: "auto", overscrollBehavior: "contain", minHeight: 0,
            color: C.slate, textAlign: "center", fontSize: 15, overflowWrap: "anywhere",
          }}>
            {status === "loading" ? (
              <p role="status" style={{ padding: 32 }}>Loading notifications…</p>
            ) : status === "error" ? (
              <div style={{ padding: 24 }}>
                <p role="alert">We couldn’t load your notifications.</p>
                <button type="button" style={{
                  background: C.sunk, color: C.ink, border: "1px solid " + C.hair,
                  borderRadius: 22, padding: "0 20px", marginTop: 12,
                }} onClick={() => {
                  closeButton.current?.focus();
                  setStatus("loading");
                  setAttempt(previous => previous + 1);
                }}>Try again</button>
              </div>
            ) : notifications.length === 0 ? (
              <div role="status" style={{ padding: 32 }}>
                <Bell size={28} className="mx-auto mb-3" aria-hidden />
                <p>No notifications yet</p>
              </div>
            ) : notifications.map(notif => {
              const Icon = Object.hasOwn(TYPE_ICONS, notif.notification_type) ? TYPE_ICONS[notif.notification_type] : Bell;
              const date = new Date(notif.sent_at);
              const timeAgo = notif.sent_at && Number.isFinite(date.getTime())
                ? formatDistanceToNow(date, { addSuffix: true }) : "";
              const read = notif.is_read === true;
              return (
                <button
                  type="button" key={notif.id} onClick={() => handleTap(notif)}
                  aria-busy={busyId === notif.id}
                  aria-disabled={!!busyId && busyId !== notif.id}
                  disabled={read && !destinations.has(notif.action_route)}
                  style={{
                    width: "100%", display: "flex", alignItems: "flex-start", gap: 12, padding: "14px 18px",
                    background: read ? C.surface : C.sunk, border: "none", borderBottom: "1px solid " + C.hair,
                    cursor: read && !destinations.has(notif.action_route) ? "default" : "pointer", textAlign: "left", color: C.ink,
                  }}
                >
                  <span style={{
                    width: 36, height: 36, borderRadius: 12, background: C.ground,
                    display: "grid", placeItems: "center", flexShrink: 0,
                  }}>
                    <Icon size={18} aria-hidden />
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontWeight: read ? 500 : 700 }}>{notif.title || "Notification"}</span>
                      {!read && (
                        <span style={{ width: 8, height: 8, borderRadius: 8, background: C.crimson, flexShrink: 0 }}>
                          <span className="sr-only">Unread</span>
                        </span>
                      )}
                    </span>
                    {notif.body && <span style={{ display: "block", fontSize: 14, color: C.slate, lineHeight: 1.5 }}>{notif.body}</span>}
                    {timeAgo && <span style={{ display: "block", fontSize: 13, color: C.slate, marginTop: 4 }}>{timeAgo}</span>}
                    {notif.action_route && !destinations.has(notif.action_route) &&
                      <span style={{ display: "block", fontSize: 13, color: C.slate }}>This link is unavailable.</span>}
                    {failed.has(notif.id) && (
                      <span role="alert" style={{ display: "block", marginTop: 6, color: C.crimson }}>
                        {read ? "We couldn’t open this notification. Try again." : "We couldn’t mark this as read. Try again."}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
