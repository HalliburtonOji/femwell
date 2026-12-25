import { useState } from "react";
import { Lock, MailOpen } from "lucide-react";
import { formatLetterDate } from "@/utils/sealedLetters";
import { useAuth } from "@/lib/AuthContext";
import { canRead, openingLabel, validDay } from "@/components/journal/sealed/verifiedLetters";

export default function SealedLetterRow({ letter, kind, onOpen }) {
  const [hovered, setHovered] = useState(false);
  const [showDate, setShowDate] = useState(false);

  const { user } = useAuth();
  if (!user?.id || letter?.user_id !== user.id || !validDay(letter.seal_date)) return null;
  const ready = kind === "unsealed" && canRead(letter, user.id);
  const preview = (typeof letter.title === "string" && letter.title.trim()) || (ready ? "A letter from you" : "A sealed letter");

  const handleHoverEnter = () => {
    if (ready) return;
    setHovered(true);
    setShowDate(true);
    setTimeout(() => setShowDate(false), 1200);
  };

  const handleHoverLeave = () => {
    setHovered(false);
    setShowDate(false);
  };

  const handleClick = () => {
    if (!ready) {
      navigator.vibrate?.(10);
      return;
    }
    onOpen?.(letter);
  };

  return (
    <div
      role={ready ? "button" : undefined}
      tabIndex={ready ? 0 : undefined}
      onKeyDown={event => {
        if (ready && ["Enter", " "].includes(event.key)) {
          event.preventDefault();
          handleClick();
        }
      }}
      onClick={handleClick}
      onMouseEnter={handleHoverEnter}
      onMouseLeave={handleHoverLeave}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "12px 16px",
        borderBottom: "1px solid var(--ink-line)",
        minHeight: 64,
        cursor: ready ? "pointer" : "default",
        backgroundColor: hovered ? "var(--cream-2)" : "transparent",
        transition: "background-color 0.15s",
      }}
    >
      {!ready ? (
        <Lock size={16} color="var(--mauve)" style={{ flexShrink: 0 }} />
      ) : (
        <MailOpen size={16} color="var(--rose-primary)" style={{ flexShrink: 0 }} />
      )}

      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{
          fontSize: 13,
          color: ready ? "var(--plum-deep)" : "var(--plum-mute)",
          opacity: !ready ? 0.7 : 1,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}>
          {preview}
        </p>
      </div>

      {!ready && (
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--mauve)", flexShrink: 0 }}>
          {showDate ? formatLetterDate(letter.seal_date) : openingLabel(letter.seal_date)}
        </span>
      )}

      {ready && !letter.unseal_seen_at && (
        <div style={{ width: 6, height: 6, borderRadius: 9999, backgroundColor: "var(--rose-primary)", flexShrink: 0 }} />
      )}
    </div>
  );
}
