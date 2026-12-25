// CommunityHubSheet — the central "jump to any area" switcher for Community, matching the
// Journal's JournalHubSheet pattern + editorial styling (bottom sheet, "Jump to" header, a
// 2-col grid of areas). A single central control to reach any Community section — alongside
// the existing doors/tabs. Witness/Phase Twin live on the Journal side, so they deep-link there.
// No emoji; Lucide only.

import { useId, useLayoutEffect, useRef } from "react";
import {
  X, Waves, MessageCircle, Users, HeartHandshake, BookOpen, Dices,
  Heart, Briefcase, Sparkles, Moon, Stethoscope, Eye, HelpCircle,
} from "lucide-react";
import { C, CLEAN_BG } from "@/components/brand/cleanTokens";
import { UI, HAND } from "@/components/journal/Editorial";
import JournalDialog from "@/components/journal/JournalDialog";
import { TWIN_ENABLED } from "@/components/journal/twin/twinConfig";

// id values are Community view keys, except witness/twin which route to the Journal.
const AREAS = [
  { id: "qotd",    icon: HelpCircle,    label: "Question of the day", sub: "Today's one line, and the room's" },
  { id: "echo",    icon: Waves,         label: "Echo Wall",           sub: "Anonymous lines, fading in 48h" },
  { id: "lounge",  icon: MessageCircle, label: "The Lounge",          sub: "Vent, spill it, be heard" },
  { id: "circles", icon: Users,         label: "Circles",             sub: "Cohorts by who you are" },
  { id: "clubs",   icon: HeartHandshake,label: "Clubs",               sub: "Groups for what you do together" },
  { id: "library", icon: BookOpen,      label: "The Library",         sub: "Read together, book clubs" },
  { id: "games",   icon: Dices,         label: "The Games Room",      sub: "Jess's nightly round" },
  { id: "love",    icon: Heart,         label: "Love & Relationships",sub: "Dating, friendship, marriage" },
  { id: "money",   icon: Briefcase,     label: "Money & Work",        sub: "Careers, pay, pensions" },
  { id: "style",   icon: Sparkles,      label: "Style",               sub: "Fashion as confidence" },
  { id: "lighter", icon: Moon,          label: "The Lighter Side",    sub: "Fun, telly, the stars" },
  { id: "health",  icon: Stethoscope,   label: "Health",              sub: "The clinical room, NHS-grounded" },
  { id: "witness", icon: Eye,           label: "Witness",             sub: "Hold space for one sister (in your Journal)" },
  ...(TWIN_ENABLED ? [{ id: "twin", icon: Users, label: "Phase Twin", sub: "Twelve days, paired (in your Journal)" }] : []),
];

export default function CommunityHubSheet({ open, onClose, onSelect }) {
  const opener = useRef(null);
  const descriptionId = useId();

  // The shared Jump to button lives outside the Radix root.
  useLayoutEffect(() => {
    if (open) opener.current = document.activeElement;
  }, [open]);

  if (!open) return null;

  function restoreFocus() {
    const target = opener.current;
    if (target?.isConnected && document.activeElement === document.body) {
      target.focus({ preventScroll: true });
    }
  }

  return (
    <JournalDialog title="Community menu" onClose={onClose} restoreFocus={restoreFocus}
      style={{ ...CLEAN_BG, padding: "20px 16px", maxHeight: "82dvh" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
        <div>
          <div style={{ fontFamily: UI, fontSize: 12, fontWeight: 600, letterSpacing: 1.5, textTransform: "uppercase", color: C.slate }}>Your Community</div>
          <h2 style={{ fontFamily: HAND, fontSize: 26, lineHeight: 1.2 }}>Jump to</h2>
        </div>
        <button type="button" onClick={onClose} aria-label="Close"
          style={{ display: "grid", placeItems: "center", background: C.surface, border: `1px solid ${C.hair}`, borderRadius: "50%", cursor: "pointer", color: C.ink }}>
          <X size={20} aria-hidden="true" />
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10 }}>
        {AREAS.map(({ id, icon: Icon, label, sub }) => (
          <button key={id} type="button" aria-label={label} aria-describedby={`${descriptionId}-${id}`}
            onClick={() => { onSelect(id); onClose(); }}
            style={{
              background: C.surface, border: `1px solid ${C.hair}`, borderRadius: 12,
              padding: "14px 12px", textAlign: "left", cursor: "pointer",
              display: "flex", alignItems: "flex-start", flexDirection: "column", gap: 6,
            }}>
            <Icon size={20} aria-hidden="true" style={{ color: C.slate }} />
            <span style={{ fontFamily: HAND, fontWeight: 600, fontSize: 19, color: C.ink, lineHeight: 1.2 }}>{label}</span>
            <span id={`${descriptionId}-${id}`} style={{ fontFamily: UI, fontSize: 13, color: C.slate, lineHeight: 1.4 }}>{sub}</span>
          </button>
        ))}
      </div>
    </JournalDialog>
  );
}
