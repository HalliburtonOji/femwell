import { useEffect, useState, useCallback, useRef } from "react";
import { base44 } from "@/api/base44Client";
import { Bell } from "lucide-react";
import { C } from "@/components/brand/cleanTokens";
import NotificationSheet, { belongsToUser } from "./NotificationSheet";
import { settingsAccount } from "@/components/profile/profileData";
import { withTimeout } from "@/utils/safeEntity";

export default function NotificationBellButton({ userId }) {
  return <AccountBell key={userId} userId={userId} />;
}

function AccountBell({ userId }) {
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  const request = useRef(0);

  const fetchUnread = useCallback(async () => {
    const current = ++request.current;
    try {
      await settingsAccount(userId);
      if (current !== request.current) return;
      const notes = await withTimeout(base44.entities.NotificationLog.filter({ user_id: userId, is_read: false }, "-sent_at", 50));
      await settingsAccount(userId);
      if (current !== request.current) return;
      const ids = new Set(notes.filter(note => belongsToUser(note, userId) && note.is_read === false).map(note => note.id));
      setUnreadCount(ids.size);
    } catch {
      if (current === request.current) setUnreadCount(0);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    fetchUnread();
    const interval = setInterval(() => { if (!document.hidden) fetchUnread(); }, 30000);
    return () => {
      request.current++;
      clearInterval(interval);
    };
  }, [userId, fetchUnread]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        disabled={!userId}
        aria-label={unreadCount ? `Notifications, ${unreadCount === 50 ? "50+" : unreadCount} unread` : "Notifications"}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        style={{ position: "relative", width: 44, height: 44, borderRadius: 9999, border: "1px solid " + C.hair, backgroundColor: C.surface, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
      >
        <Bell size={18} color={C.ink} aria-hidden />
        {unreadCount > 0 && (
          <span aria-hidden style={{
            position: "absolute", top: -2, right: -2, minWidth: 20, height: 20, borderRadius: 9999,
            backgroundColor: C.crimson, color: C.surface, fontSize: 11, fontWeight: 700,
            display: "flex", alignItems: "center", justifyContent: "center", border: "1.5px solid " + C.surface,
          }}>
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>
      <NotificationSheet
        open={open}
        opener={trigger.current}
        onClose={() => setOpen(false)}
        userId={userId}
        onRead={fetchUnread}
      />
    </>
  );
}
