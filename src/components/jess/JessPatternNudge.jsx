// JessPatternNudge — Jess v2 J2-4
//
// Reads the user's last ~7 DailyCheckins and detects simple patterns
// worth a single, gentle nudge from Jess. The card surfaces ONCE per
// day per pattern; once dismissed (or auto-dismissed via the daily
// cache key flip), it stays hidden until tomorrow.
//
// Detected patterns (first-match wins, in this order):
//   1. mood-drop      — mood fell ≥ 2 pts vs. the 3-day rolling baseline
//   2. low-mood       — mood ≤ 2 for 3+ consecutive days
//   3. low-energy     — energy ≤ 2 for 3+ consecutive days
//   4. low-sleep      — sleep_hours < 5 for 3+ consecutive nights
//
// Hidden conditions (don't render anything):
//   • fewer than 3 days of check-ins in the last 7 days
//   • no pattern matched
//   • already shown today
//
// No "Not medical advice" disclaimer is needed inside the card body —
// the persistent chat footer (J2-3) and the URGENCY_REFERRAL guard
// cover the surface area. This is a wellness nudge, not advice.

import { useEffect, useRef, useState } from "react";
import { useSecondaryProfile } from "./useSecondaryJess";
import { X, HeartPulse, MessageCircle, Check } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import useSecondaryJess from "./useSecondaryJess";
import { format, subDays } from "date-fns";
import {
  loadDailyCache,
  saveDailyCache,
  todayKey,
} from "@/services/jessAgentService";

// QA Fix 3 — 48-hour suppression key flipped when the user taps
// "I'm okay". Stored separately from the daily-cache key so the
// dismissal persists across calendar-day boundaries.
const OK_SUPPRESS_MS = 48 * 60 * 60 * 1000;
function okSuppressKey(uid) { return uid ? `jess_pattern_nudge_ok_${uid}` : null; }
function isOkSuppressed(uid) {
  const k = okSuppressKey(uid);
  if (!k || typeof window === "undefined" || !window.localStorage) return false;
  try {
    const raw = window.localStorage.getItem(k);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts)) return false;
    return (Date.now() - ts) < OK_SUPPRESS_MS;
  } catch { return false; }
}
function markOkSuppressed(uid) {
  const k = okSuppressKey(uid);
  if (!k || typeof window === "undefined" || !window.localStorage) return;
  try { window.localStorage.setItem(k, String(Date.now())); } catch { /* swallow */ }
}

const C = {
  cream:    "#F4EDDB",
  paperHi:  "#EDE6D5",
  espresso: "#3A2C1A",
  muted:    "#9B8B7A",
  gold:     "#D4AF37",
  sage:     "#8FAF8F",
  border:   "#D4C9B4",
};

// ─── Pattern detection ──────────────────────────────────────────────
// Returns { pattern, detail } or null. `pattern` is one of:
// "mood-drop" | "low-mood" | "low-energy" | "low-sleep".
function detectPattern(checkins) {
  if (!Array.isArray(checkins) || checkins.length < 3) return null;

  // Sort newest-first, take the last 7 calendar days.
  const sorted = [...checkins]
    .filter(c => c?.date >= format(subDays(new Date(), 6), "yyyy-MM-dd") && c.date <= todayKey())
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, 7);
  if (sorted.length < 3 || new Set(sorted.map(row => row.date)).size !== sorted.length) return null;

  // 1. mood-drop — today vs. average of previous 3 days
  const todays = sorted[0];
  const baseline = sorted.slice(1, 4);
  if (todays.date === todayKey() && Number(todays.mood) > 0 && baseline.length >= 2) {
    const baseMoods = baseline.map((c) => Number(c.mood)).filter((n) => Number.isFinite(n) && n > 0);
    if (baseMoods.length >= 2) {
      const avg = baseMoods.reduce((a, b) => a + b, 0) / baseMoods.length;
      const drop = avg - Number(todays.mood);
      if (drop >= 2) {
        return { pattern: "mood-drop", detail: { from: Number(avg.toFixed(1)), to: todays.mood } };
      }
    }
  }

  // 2. low-mood — 3+ consecutive days mood ≤ 2
  if (consecutive(sorted, (c) => Number(c.mood) > 0 && Number(c.mood) <= 2, 3)) {
    return { pattern: "low-mood", detail: { days: 3 } };
  }

  // 3. low-energy — 3+ consecutive days energy ≤ 2
  if (consecutive(sorted, (c) => Number(c.energy) > 0 && Number(c.energy) <= 2, 3)) {
    return { pattern: "low-energy", detail: { days: 3 } };
  }

  // 4. low-sleep — 3+ consecutive nights sleep_hours < 5
  if (consecutive(sorted, (c) => Number(c.sleep_hours) > 0 && Number(c.sleep_hours) < 5, 3)) {
    return { pattern: "low-sleep", detail: { days: 3 } };
  }

  return null;
}

function consecutive(rows, pred, run) {
  let count = 0;
  let previous;
  for (const r of rows) {
    if (previous && r.date !== format(subDays(new Date(previous + "T12:00:00"), 1), "yyyy-MM-dd")) count = 0;
    previous = r.date;
    if (pred(r)) {
      count += 1;
      if (count >= run) return true;
    } else {
      count = 0;
    }
  }
  return false;
}

// Friendly summary used in the system prompt + the card eyebrow.
function patternSummary(p) {
  switch (p?.pattern) {
    case "mood-drop":  return "mood dipped today";
    case "low-mood":   return "low mood for a few days";
    case "low-energy": return "low energy for a few days";
    case "low-sleep":  return "short sleep for a few nights";
    default:           return "a pattern worth noticing";
  }
}

const FALLBACK = {
  "mood-drop":  "I noticed mood is lower today than the last few days. Be gentle with yourself — small comforts count.",
  "low-mood":   "It looks like the last few days have been heavier. I'm here if you want to talk about it.",
  "low-energy": "Energy has been low for a few days. Could be a sign you need rest, food, or a slower pace today.",
  "low-sleep":  "Sleep has been short for a few nights. Tonight, even 30 extra minutes can help reset things.",
};

export default function JessPatternNudge({ user }) {
  return user?.id ? <VerifiedCard key={user.id} user={user} /> : null;
}

function VerifiedCard({ user }) {
  const profile = useSecondaryProfile(user.id);
  const { guard, permission } = useSecondaryJess(user.id);
  const [hit, setHit]         = useState(null);   // { pattern, detail }
  const [text, setText]       = useState("");
  const [visible, setVisible] = useState(true);
  const [dismiss, setDismiss] = useState(false);
  const timer = useRef(null);

  const cacheKey = user?.id ? `jess_pattern_nudge_${user.id}_${todayKey()}` : null;

  useEffect(() => {
    if (!profile || !cacheKey || isOkSuppressed(user.id)) return;
    const cached = loadDailyCache(cacheKey);
    if (cached?.shown || cached?.suppress) return;
    let live = true;
    (async () => {
      const rows = await withTimeout(base44.entities.DailyCheckins.filter({ user_id: user.id }, "-date", 14), 6000, "Check-ins");
      if (!live || !Array.isArray(rows) || rows.some(row => !row?.id || row.user_id !== user.id)) return;
      await guard();
      if (!live) return;
      const detected = detectPattern(rows);
      if (!detected) {
        saveDailyCache(cacheKey, { suppress: true });
        return;
      }
      setHit(detected);
      setText(FALLBACK[detected.pattern]);
      saveDailyCache(cacheKey, { shown: true });
    })().catch(() => {});
    return () => { live = false; clearTimeout(timer.current); };
  }, [cacheKey, user.id, profile, guard]);

  function close() {
    setDismiss(true);
    timer.current = setTimeout(() => setVisible(false), 320);
    if (cacheKey) {
      const cached = loadDailyCache(cacheKey) || {};
      saveDailyCache(cacheKey, { ...cached, shown: true });
    }
  }

  // "Tell Jess" opens the assistant inline (the global overlay) with the
  // pattern as the seeded first turn — Jess answers it in context. No
  // full-page navigation to the /Assistant route.
  async function tellJess() {
    try { await permission(); } catch { return; }
    const prompt = `I want to talk about: ${patternSummary(hit)}`;
    close();
    window.dispatchEvent(new CustomEvent("fw_open_assistant", { detail: { ownerId: user.id, initialPrompt: prompt } }));
  }

  // QA Fix 3 — "I'm okay" suppresses this nudge family for 48h.
  function imOkay() {
    if (user?.id) markOkSuppressed(user.id);
    close();
  }

  if (!profile || !visible || !hit || !text) return null;

  return (
    <article style={{
      margin: "0 16px 12px",
      background: `linear-gradient(135deg, ${C.paperHi} 0%, rgba(143,175,143,0.18) 100%)`,
      border: `1px solid ${C.border}`,
      borderLeft: `3px solid ${C.sage}`,
      borderRadius: 16,
      padding: "12px 14px 12px",
      display: "flex", alignItems: "flex-start", gap: 12,
      boxShadow: "0 4px 14px rgba(58,44,26,0.08)",
      animation: dismiss
        ? "jess-nudge-leave 320ms ease-in forwards"
        : "jess-nudge-enter 420ms cubic-bezier(0.16,1,0.3,1)",
    }}>
      <div style={{
        width: 30, height: 30, borderRadius: 9999,
        background: C.sage,
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        flexShrink: 0, marginTop: 1,
      }} aria-hidden>
        <HeartPulse size={14} style={{ color: "#F4EDDB" }} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{
          margin: 0, fontSize: 10, fontWeight: 700,
          letterSpacing: "0.16em", textTransform: "uppercase",
          color: C.muted, }}>Jess noticed · {patternSummary(hit)}</p>
        <p style={{
          margin: "4px 0 0", fontSize: 14,
          color: C.espresso, lineHeight: 1.5,
        }}>{text}</p>
        {/* QA Fix 3 — two CTAs: open the assistant or mark "I'm okay"
            and suppress for 48h. The × in the top right still dismisses
            without setting the long suppression. */}
        <div style={{
          display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap",
        }}>
          <button
            type="button"
            onClick={tellJess}
            style={{
              padding: "6px 12px", minHeight: 32,
              background: C.espresso, color: C.cream, border: "none",
              borderRadius: 9999, cursor: "pointer",
              display: "inline-flex", alignItems: "center", gap: 6,
              fontSize: 12, fontWeight: 700,
            }}
          ><MessageCircle size={12} /> Tell Jess</button>
          <button
            type="button"
            onClick={imOkay}
            style={{
              padding: "6px 12px", minHeight: 32,
              background: "transparent", color: C.espresso,
              border: `1px solid ${C.border}`,
              borderRadius: 9999, cursor: "pointer",
              display: "inline-flex", alignItems: "center", gap: 6,
              fontSize: 12, fontWeight: 600,
            }}
          ><Check size={12} /> I'm okay</button>
        </div>
      </div>
      <button
        type="button"
        onClick={close}
        aria-label="Dismiss nudge"
        style={{
          width: 26, height: 26, borderRadius: 9999,
          background: "rgba(58,44,26,0.06)", border: "none",
          color: C.espresso, cursor: "pointer",
          display: "inline-flex", alignItems: "center", justifyContent: "center",
          flexShrink: 0, padding: 0,
        }}
      ><X size={12} /></button>
      <style>{`
        @keyframes jess-nudge-enter {
          from { opacity: 0; transform: translateY(-8px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes jess-nudge-leave {
          from { opacity: 1; transform: translateY(0); }
          to   { opacity: 0; transform: translateY(-6px); }
        }
      `}</style>
    </article>
  );
}
