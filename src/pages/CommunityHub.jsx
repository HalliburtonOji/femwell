import { useState, useEffect, useRef, useMemo, useCallback, useLayoutEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ChevronLeft, ChevronRight, Send, Waves, MessageCircle, Users, HeartHandshake,
  BookOpen, Dices, Heart, Briefcase, Sparkles, Stethoscope, HelpCircle, Phone,
  ShieldAlert, Lock, Check, X,
} from "lucide-react";
import { base44 } from "@/api/base44Client";
import { pickProfile, readProfileRows } from "@/utils/userProfile";
import { withTimeout } from "@/utils/safeEntity";
import { useAuth } from "@/lib/AuthContext";
import {
  T, UI, SERIF, Eyebrow, Rule, Script, Hand, Heart as BrandHeart, InkFilter, EditorialFooter,
  useEditorialFonts, PAPER_BG,
} from "@/components/journal/Editorial";
import PeerBoundary from "@/components/community/PeerBoundary";
import JournalDialog from "@/components/journal/JournalDialog";
import { SurfaceCard } from "@/components/nutrition/hub/HubShell";
import { CommunityEmbraceRing } from "@/components/hub/Centerpieces";
import { VineMotifV2, FlowerGlyph, floraKeyframes, cwOf } from "@/components/brand/flora";
import JumpToButton from "@/components/layout/JumpToButton";
import CommunityHubSheet from "@/components/community/CommunityHubSheet";
import EchoWall from "@/components/journal/echo/EchoWall";
import ShareAsEchoSheet from "@/components/journal/echo/ShareAsEchoSheet";
import { computeCycleDay } from "@/hooks/useCycleDay";
import { CommunityInner } from "./Community";
import {
  answeredQotd, markQotd, hasReported,
} from "@/components/community/communityAnon";
import {
  MASTHEAD, UK_RESOURCES, FOOTER_LINE, PRESENCE_WINDOW_HRS,
  qotdForDay, presenceLine, crisisCheck,
} from "@/components/community/communityConfig";
import { checkCommunityOwner, updateMembership } from "@/components/community/communityRooms";
import { submitDailyAnswer } from "@/components/community/dailyAnswer";
import { CIRCLES, CIRCLE_KEYS, suggestedCircles, isJoined, markJoined } from "@/components/community/circlesConfig";
import { loadBookClubPick, setClubReached } from "@/components/community/bookClubConfig";
import { useClubCheckpoint } from "@/components/community/useClubCheckpoint";
import { createPageUrl } from "@/utils";

const COL = 430;     // phone column (matches NutritionHub)
const CARD_W = 365;
const GAP = 14;
const PLUM = "#241a26"; // the single permitted dark surface (matches Community.jsx)
const HANDFAM = '"Cormorant Garamond","Fraunces",Georgia,serif';

// ── the surface registry — drives the label rail, the slider cards AND the sheets.
// `open` describes how the primary action behaves:
//   · "echo"  → renders the REAL EchoWall in a HubSheet (exported, standalone, real writes)
//   · "qotd"  → opens the QOTD HubSheet (direct answer via answerQotd, then sees the room)
//   · {nav}   → deep-links into the proven /Community route (keeps every write/anon/crisis
//               path exactly as Community.jsx runs it — zero logic duplication)
const SURFACES = [
  { id: "qotd",    label: "Question",   eyebrow: "Today's one line, and the room's", sheetTitle: "question of the day", Icon: HelpCircle,    open: "qotd" },
  { id: "lounge",  label: "Lounge",     eyebrow: "Vent, spill it, be heard",         sheetTitle: "the lounge",          Icon: MessageCircle, open: "room" },
  { id: "echo",    label: "Echo Wall",  eyebrow: "Anonymous lines, fading in 48h",   sheetTitle: "echo wall",           Icon: Waves,         open: "echo" },
  { id: "lighter", label: "Lighter",    eyebrow: "Fun, telly, the stars",            sheetTitle: "the lighter side",    Icon: Dices,         open: "room" },
  { id: "library", label: "Library",    eyebrow: "Read together, spoiler-safe",      sheetTitle: "the library",         Icon: BookOpen,      open: "room" },
  { id: "circles", label: "Circles",    eyebrow: "Cohorts by who you are",           sheetTitle: "circles & clubs",     Icon: Users,         open: "room" },
  { id: "love",    label: "Love",       eyebrow: "Dating, friendship, marriage",     sheetTitle: "love & relationships",Icon: Heart,         open: "room" },
  { id: "money",   label: "Money",      eyebrow: "Careers, pay, pensions",           sheetTitle: "money & work",        Icon: Briefcase,     open: "room" },
  { id: "style",   label: "Style",      eyebrow: "Fashion as confidence",            sheetTitle: "style",               Icon: Sparkles,      open: "room" },
  { id: "health",  label: "Health",     eyebrow: "The clinical room, NHS-grounded",  sheetTitle: "the health room",     Icon: Stethoscope,   open: "room" },
  { id: "talk",    label: "Talk It Out",eyebrow: "Quietly, one to one",              sheetTitle: "talk it out",         Icon: HeartHandshake,nav: "?open=witness", journal: true },
];

// ?tab=/?surface= → surface id, so a deep link lands on the matching card.
const idForParam = (p) => SURFACES.find((s) => s.id === p)?.id || null;
const OPEN_ROOMS = ["lounge", "love", "money", "style", "lighter", "health"];

function readFilter(key) {
  const raw = localStorage.getItem(key);
  if (!raw) return [];
  const values = JSON.parse(raw);
  if (!Array.isArray(values) || values.some(value => typeof value !== "string" || !value.trim())) {
    throw new Error("Community settings unavailable");
  }
  return values;
}

function publicLines(rows, blocked) {
  const hidden = new Set(readFilter("fw_cm_hidden_authors"));
  const muted = readFilter("fw_cm_muted_words").map(word => word.toLowerCase());
  return rows.filter(row => row?.id && row.hidden === false && !row.circle && !row.club &&
    !row.private && !row.is_private && (!row.visibility || row.visibility === "public") &&
    !["removed", "held", "declined", "blocked", "private"].includes(row.status) &&
    (!row.expires_at || Date.parse(row.expires_at) > Date.now()) &&
    typeof row.author_hash === "string" && row.author_hash.trim() &&
    !blocked.has(row.author_hash) && !hidden.has(row.author_hash) &&
    typeof row.body === "string" && row.body.trim() &&
    !muted.some(word => row.body.toLowerCase().includes(word)));
}

function usePeerRead(ownerId, refresh, read, enabled = true) {
  const [data, setData] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setData(null);
    async function load() {
      let result;
      try {
        result = await read();
      } catch {
        result = false;
      }
      if (!active) return;
      try {
        await checkCommunityOwner(ownerId);
        if (active) setData(result);
      } catch {
        if (active) refresh();
      }
    }
    load();
    return () => { active = false; };
  }, [ownerId, refresh, read, enabled, attempt]);
  return [data, () => setAttempt(n => n + 1)];
}

function HubDialog({ title, eyebrow, onClose, restoreFocus, busy, children }) {
  return (
    <JournalDialog title={title} onClose={onClose} restoreFocus={restoreFocus} busy={busy}
      style={{ maxWidth: 640, padding: 0 }}>
      <div style={{ background: T.dusk, color: T.paper, padding: "16px 18px", display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ flex: 1 }}>
          {eyebrow && <Eyebrow color={T.wax}>{eyebrow}</Eyebrow>}
          <Script size={30} color={T.paper} carve={false}>{title}</Script>
        </div>
        <button aria-label="Close" disabled={busy} onClick={onClose} style={{ ...navBtn(false), flexShrink: 0 }}>
          <X size={18} aria-hidden />
        </button>
      </div>
      <div style={{ padding: "16px 18px" }}>{children}</div>
    </JournalDialog>
  );
}

// ── the season / belonging line, keyed to life stage (count-free; mirrors Community) ─
const SEASONS = {
  "teen":           "Others finding their feet are here too. You don't have to have it figured out.",
  "reproductive":   "Other women riding the same monthly tides are here. You're in good company.",
  "pre-ttc":        "Others getting ready, in their own time, are here too. No rush, no race.",
  "ttc":            "Others in the two-week waits and the hoping are here. You're not waiting alone.",
  "pregnant-t1":    "Others early in it — the wonder and the worry — are here too.",
  "pregnant-t2":    "Others carrying alongside you are here. You're in company.",
  "pregnant-t3":    "Others near the end of the wait are here too. Nearly there, together.",
  "postpartum":     "Others in the newborn fog and the healing are here. You're held.",
  "perimenopause":  "Others naming what no one warned them about are here. You're not imagining it.",
  "menopause":      "Others through it and out the other side are here. Honest, together.",
  "post-menopause": "Others in this next chapter are here too. There's a lot of life in it.",
};

const primaryBtn = {
  display: "inline-flex", alignItems: "center", gap: 7, background: T.ink, color: T.paperHi,
  border: "none", borderRadius: 10, padding: "11px 18px", fontFamily: UI, fontSize: 13.5,
  fontWeight: 700, letterSpacing: 0.3, cursor: "pointer",
};
const inputStyle = {
  width: "100%", background: T.paperHi, border: `1px solid ${T.paperDeep}`,
  padding: "12px 14px", borderRadius: 3, resize: "none", fontFamily: SERIF, fontSize: 18,
  lineHeight: 1.5, color: T.ink, outline: "none", boxSizing: "border-box",
};

function CrisisSheet({ onClose, restoreFocus }) {
  return (
    <JournalDialog title="Support resources" onClose={onClose} restoreFocus={restoreFocus}>
        <div style={{ background: PLUM, borderRadius: 12, padding: "18px 18px 20px", marginBottom: 16 }}>
          <ShieldAlert size={22} style={{ color: T.blush, marginBottom: 8 }} />
          <Hand size={20} color="#F5E6D3" carve={false}>This reads as heavy — and a room of strangers isn{"’"}t the right shape for it. These people are there now, any time.</Hand>
        </div>
        {UK_RESOURCES.map((r) => (
          <div key={r.name} style={{ display: "flex", gap: 10, alignItems: "flex-start", background: T.paper, border: `1px solid ${T.paperDeep}`, borderRadius: 10, padding: "11px 13px", marginBottom: 9 }}>
            <Phone size={15} style={{ color: T.gold, marginTop: 2 }} />
            <div>
              <div style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, color: T.ink }}>{r.name}</div>
              <div style={{ fontFamily: UI, fontSize: 12.5, color: T.muted }}>{r.detail}</div>
            </div>
          </div>
        ))}
        <button onClick={onClose} style={{ ...primaryBtn, width: "100%", justifyContent: "center", marginTop: 8 }}>Close</button>
    </JournalDialog>
  );
}

function QotdSheet({ ownerId, qotd, answers, retry, onCrisis, answered, onAnswered, refresh, busy, setBusy }) {
  const [draft, setDraft] = useState("");
  const [err, setErr] = useState(false);
  const sending = useRef(false);
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const send = async () => {
    const text = draft.trim();
    if (!text || sending.current) return;
    if (crisisCheck(text).intercept) { onCrisis(); return; }
    sending.current = true;
    setBusy(true);
    setErr(false);
    try {
      const data = await submitDailyAnswer(ownerId, qotd, text);
      if (!active.current) return;
      if (data?.intercept) { onCrisis(); return; }
      if (data?.ok !== true || (!data.response?.id && data.already !== true)) {
        throw new Error("Answer unconfirmed");
      }
      await checkCommunityOwner(ownerId);
      if (!active.current) return;
      markQotd(qotd.day, ownerId);
      onAnswered();
      setDraft("");
    } catch {
      if (!active.current) return;
      try {
        await checkCommunityOwner(ownerId);
        if (active.current) setErr(true);
      } catch {
        if (active.current) refresh();
      }
    } finally {
      sending.current = false;
      if (active.current) setBusy(false);
    }
  };

  return (
    <div>
      <Eyebrow color={T.gold} mb={8}>Question of the day</Eyebrow>
      <Script size={28} style={{ marginBottom: 14 }}>{qotd.text}</Script>
      {!answered ? (
        <>
          <textarea aria-label="Your answer" disabled={busy} value={draft} onChange={(e) => { setDraft(e.target.value); if (err) setErr(false); }} maxLength={280} placeholder="A line is plenty…" style={{ ...inputStyle, minHeight: 64, fontSize: 16 }} />
          {err && <div role="alert" style={{ fontFamily: UI, fontSize: 12, color: T.crimson, marginTop: 6 }}>We couldn’t confirm your answer. Your words are still here.</div>}
          <button onClick={send} disabled={!draft.trim() || busy} style={{ ...primaryBtn, marginTop: 10, opacity: (!draft.trim() || busy) ? 0.5 : 1 }}>
            <Send size={13} /> {busy ? "Sharing…" : "Share, then see the room"}
          </button>
        </>
      ) : (
        <>
          <Hand size={17} color={T.muted} style={{ marginBottom: 10 }}>You answered. Here{"’"}s the room today —</Hand>
          {answers === null && <Hand size={16} color={T.muted}>Gathering today{"’"}s answers…</Hand>}
          {answers === false && <div role="alert">We couldn’t open today’s answers. <button onClick={retry}>Try again</button></div>}
          {answers && answers.length === 0 && <Hand size={16} color={T.muted}>No visible answers just now.</Hand>}
          {answers && answers.map((a) => (
            <div key={a.id} style={{ borderTop: `1px solid ${T.paperDeep}`, padding: "8px 0" }}>
              <Hand size={17} color={T.inkSoft}>{a.body}</Hand>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

// ── per-card rich preview — built ONLY from real data the hub loaded (guarded), with
// honest empty states. The card's primary button opens the full surface (sheet or the
// real /Community deep-link). No mock figures, no counts shown as scores.
function CardPreview({ surface, posts, qotdPreview, presence, season, profile, userId, answers, answered, refresh, retryPosts }) {
  switch (surface.id) {
    case "qotd": return <QotdPreview qotd={qotdPreview} answers={answers} mine={answered} />;
    case "echo": return <EchoPreview />;
    case "circles": return <CirclesPreview profile={profile} userId={userId} refresh={refresh} />;
    case "library": return <LibraryPreview userId={userId} refresh={refresh} />;
    case "lighter": return <LighterPreview />;
    case "talk": return <TalkPreview />;
    default:
      if (posts === null) return <p role="status">Opening this room…</p>;
      if (posts === false) return <div role="alert">Room previews couldn’t load. <button onClick={retryPosts}>Try again</button></div>;
      return <RoomPreview surface={surface} posts={posts} presence={presence} season={season} />;
  }
}

// QOTD card preview — today's prompt + REAL room state: whether you've answered, a
// k-anon sense of how many have, and one anonymous answer to draw you in. Read-only +
// guarded; the full answer flow stays in the sheet (proven answerQotd write path).
function QotdPreview({ qotd, answers, mine }) {
  const sample = mine && answers?.[0];
  const presence = !mine ? "" : answers === false ? "Answers couldn’t load. Open the question to retry." :
    answers === null ? "Gathering answers…" : presenceLine(new Set(answers.map(row => row.author_hash)).size);

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
        <Eyebrow color={T.gold}>Today{"’"}s question</Eyebrow>
        {mine ? (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: T.sage }}>
            <Check size={11} /> You answered
          </span>
        ) : null}
      </div>
      <Script size={26} style={{ marginBottom: 12 }}>{qotd.text}</Script>

      {sample ? (
        <div style={{ borderLeft: `2px solid ${T.gold}`, paddingLeft: 11, marginBottom: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 3 }}>
            <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase", color: T.muted }}>One from the room</span>
            {sample.phase || sample.life_stage ? (
              <span style={{ fontFamily: UI, fontSize: 8.5, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: T.gold, border: `1px solid ${T.gold}`, borderRadius: 999, padding: "1px 7px" }}>
                {String(sample.phase || sample.life_stage).replace(/-/g, " ")}
              </span>
            ) : null}
          </div>
          <div style={{ fontFamily: HANDFAM, fontStyle: "italic", fontSize: 15.5, color: T.ink, lineHeight: 1.3 }}>{(sample.body || "").slice(0, 120)}</div>
        </div>
      ) : (
        <Hand size={15} color={T.muted} style={{ marginBottom: 12 }}>A line is plenty. Share yours, then see how the room answered — no names, no scoreboard.</Hand>
      )}

      <div style={{ marginTop: "auto", paddingTop: 4, fontFamily: UI, fontSize: 12, color: T.muted, fontWeight: 600, letterSpacing: 0.2 }}>
        {mine ? presence : "Answer to see the room."}
      </div>
    </div>
  );
}

// A topic-room preview — the latest REAL CommunityPost lines for that room (read-only,
// guarded). The full feed + composer + reactions + replies open in the real /Community room.
function RoomPreview({ surface, posts, presence, season }) {
  const roomPosts = (posts || []).filter((p) => p && p.room === surface.id);
  const feed = roomPosts.slice(0, 3);
  // theme chips — real domain counts in this room (browse-by-theme at a glance)
  const domainCounts = Object.create(null);
  roomPosts.forEach((p) => { const d = typeof p.domain === "string" ? p.domain.trim() : ""; if (d) domainCounts[d] = (domainCounts[d] || 0) + 1; });
  const themes = Object.entries(domainCounts).sort((a, b) => b[1] - a[1]).slice(0, 4);
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <Hand size={15} color={T.muted} style={{ marginBottom: 12 }}>{surface.eyebrow}.</Hand>
      {themes.length > 0 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
          {themes.map(([d, n]) => (
            <span key={d} style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.3, color: T.ink, background: T.wax, border: `1px solid ${T.paperDeep}`, borderRadius: 999, padding: "3px 9px" }}>
              {d} {n}
            </span>
          ))}
        </div>
      ) : null}
      {feed.length > 0 ? (
        <div style={{ display: "grid", gap: 11 }}>
          {feed.map((p) => (
            <div key={p.id} style={{ borderLeft: `2px solid ${T.gold}`, paddingLeft: 11 }}>
              {p.domain ? <div style={{ fontFamily: UI, fontSize: 12, letterSpacing: 0.5, color: T.muted, textTransform: "uppercase", marginBottom: 3 }}>{p.domain}</div> : null}
              <div style={{ fontFamily: HANDFAM, fontStyle: "italic", fontSize: 15.5, color: T.ink, lineHeight: 1.3 }}>{p.body}</div>
            </div>
          ))}
        </div>
      ) : (
        <Empty>Quiet in here right now. Open the room to leave the first word — someone always comes by.</Empty>
      )}
      <div style={{ marginTop: "auto", paddingTop: 14, fontFamily: UI, fontSize: 12, color: T.muted, lineHeight: 1.5 }}>
        {presence}{season ? ` · ${season}` : ""}
      </div>
    </div>
  );
}

// Echo Wall preview — the door, with a real-data feed living one tap away in the sheet.
function EchoPreview() {
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <Waves size={16} color={T.gold} />
        <Eyebrow color={T.gold}>Echo Wall</Eyebrow>
      </div>
      <Hand size={15} color={T.inkSoft} style={{ marginBottom: 12 }}>
        Anonymous one-liners, held by the room — each fades 48h after it goes live. Kind one-way reactions, no replies, no names.
      </Hand>
      <Empty>Open the wall to read the lines being held right now, leave one of your own, or pull yours back while it{"’"}s still cooling.</Empty>
    </div>
  );
}

// Circles preview — REAL: the circles suggested for your season/interests + how many
// you're already in, drawn straight from the curated circle set + device-local joins.
function CirclesPreview({ profile, userId, refresh }) {
  const [, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const joinInFlight = useRef(false);
  const [joinError, setJoinError] = useState(false);
  const suggested = suggestedCircles(profile);                 // from life_stage + interests
  const joinedKeys = CIRCLE_KEYS.filter((k) => isJoined(k, userId));
  // lead with suggested-not-yet-joined, then fill from the full set, up to 3
  const lead = suggested.filter((c) => !isJoined(c.key, userId));
  const fill = CIRCLES.filter((c) => !lead.some((s) => s.key === c.key) && !isJoined(c.key, userId));
  const show = [...lead, ...fill].slice(0, 3);
  const joinNow = async circle => {
    if (!userId || circle.sensitive || joinInFlight.current) return;
    joinInFlight.current = true;
    setBusy(true);
    setJoinError(false);
    try {
      await updateMembership(userId, "circle", circle.key, true, false);
      markJoined(circle.key, userId);
      if (!isJoined(circle.key, userId)) throw new Error("Membership not stored");
      setTick(value => value + 1);
    } catch {
      try { await checkCommunityOwner(userId); setJoinError(true); }
      catch { refresh(); }
    } finally {
      joinInFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <Hand size={15} color={T.muted} style={{ marginBottom: 10 }}>Smaller rooms by what you{"’"}re living and what you love. Lurk freely; join the ones that are yours.</Hand>
      <div style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase", color: T.gold, marginBottom: 10 }}>
        {joinedKeys.length > 0 ? `You're in ${joinedKeys.length} · ${CIRCLES.length} circles` : `${CIRCLES.length} circles · ${suggested.length > 0 ? "some picked for your season" : "find yours"}`}
      </div>
      <div style={{ display: "grid", gap: 10 }}>
        {joinError && <p role="alert">Couldn’t confirm your membership. Please try again.</p>}
        {show.map((c) => (
          <div key={c.key} style={{ borderLeft: `2px solid ${T.gold}`, paddingLeft: 11 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontFamily: SERIF, fontSize: 15, color: T.ink, fontWeight: 600 }}>{c.name}</span>
              {suggested.some((s) => s.key === c.key) ? (
                <span style={{ fontFamily: UI, fontSize: 8.5, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: T.sage }}>for you</span>
              ) : null}
              {c.sensitive ? <Lock size={10} style={{ color: T.muted }} /> : null}
              {!c.sensitive ? (
                <button aria-label={"Join " + c.name} disabled={!userId || busy} onClick={() => joinNow(c)} style={{
                  marginLeft: "auto", flexShrink: 0, fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase",
                  color: T.paper, background: T.ink, border: "none", borderRadius: 999, padding: "3px 11px", cursor: "pointer",
                }}>Join</button>
              ) : null}
            </div>
            <div style={{ fontFamily: SERIF, fontSize: 12.5, color: T.muted, fontStyle: "italic", marginTop: 1 }}>{c.line}</div>
          </div>
        ))}
      </div>
      <div style={{ marginTop: "auto", paddingTop: 12, fontFamily: UI, fontSize: 12, color: T.muted }}>
        Open Circles to join, lurk, or start a post — and find the Jess-hosted Clubs.
      </div>
    </div>
  );
}

// Library preview — REAL: this season's actual Book Club pick + your spoiler-safe progress,
// and a one-tap "mark my checkpoint" to advance it (device-local, latecomer/spoiler-safe).
function LibraryPreview({ userId, refresh }) {
  const read = useCallback(() => withTimeout(loadBookClubPick(), 8000, "Book club"), []);
  const [pick, retry] = usePeerRead(userId, refresh, read);
  if (pick === false) return <div role="alert">The book club couldn’t load. <button onClick={retry}>Try again</button></div>;
  if (!pick) return <p role="status">Finding this season’s read…</p>;
  return <BookProgress key={pick.pick_key} pick={pick} userId={userId} refresh={refresh} />;
}

function BookProgress({ pick, userId, refresh }) {
  const reached = useClubCheckpoint(pick.pick_key, userId);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (reached === null) return <p role="status">Checking your reading progress…</p>;
  const total = pick.checkpoints.length;
  const completed = pick.checkpoints.filter(cp => cp.index <= reached).length;
  const progress = !total ? "No checkpoints listed yet" : !completed ? "Not started" :
    completed === total ? "You've reached the end" : `Checkpoint ${completed} of ${total}`;
  const next = pick.checkpoints.find(cp => cp.index > reached);
  const markNext = async () => {
    if (busy || !next) return;
    setBusy(true);
    setFailed(false);
    try {
      await checkCommunityOwner(userId);
      const confirmed = setClubReached(pick.pick_key, next.index, userId);
      if (confirmed < next.index) setFailed(true);
    } catch {
      refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <Hand size={15} color={T.muted} style={{ marginBottom: 12 }}>Read together — at our own pace, spoiler-safe. A Jess-hosted book club, plus readers{"’"} corners for whatever you{"’"}re reading.</Hand>
      <div style={{ background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderRadius: 12, padding: "13px 14px" }}>
        <div style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.6, textTransform: "uppercase", color: T.gold, marginBottom: 5 }}>This season{"’"}s read · Jess hosts</div>
        <div style={{ fontFamily: HANDFAM, fontStyle: "italic", fontSize: 19, color: T.ink, lineHeight: 1.2 }}>{pick.title}</div>
        <div style={{ fontFamily: SERIF, fontSize: 13, color: T.muted, marginTop: 2 }}>{pick.author} · {pick.cadence}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 10 }}>
          <BookOpen size={13} style={{ color: T.gold }} />
          <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: reached >= 0 ? T.ink : T.muted }}>{progress}</span>
        </div>
        {failed && <p role="alert">We couldn’t confirm your checkpoint. Try again.</p>}
        {next ? (
          <button onClick={markNext} disabled={busy} style={{
            marginTop: 11, display: "inline-flex", alignItems: "center", gap: 7, background: T.ink, color: T.paper, border: "none",
            borderRadius: 10, padding: "9px 13px", cursor: "pointer", fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase",
          }}>
            <Check size={13} /> {!completed ? "Start — mark “" : "Reached “"}{next.label}{"”"}
          </button>
        ) : null}
      </div>
      <div style={{ marginTop: "auto", paddingTop: 12, fontFamily: UI, fontSize: 12, color: T.muted }}>
        Open the Library for the spoiler-safe discussion + readers{"’"} corners.
      </div>
    </div>
  );
}

function LighterPreview() {
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <Hand size={15} color={T.muted} style={{ marginBottom: 12 }}>Play, lightly — Jess hosts a round, no winners, no scores, just a little fun together. Fun, telly, the stars.</Hand>
      <Empty>Open The Lighter Side for tonight{"’"}s round and the room{"’"}s gentle reveal — always kind, always aggregate, never a leaderboard.</Empty>
    </div>
  );
}

function TalkPreview() {
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <HeartHandshake size={16} color={T.gold} />
        <Eyebrow color={T.gold}>Quietly, one to one</Eyebrow>
      </div>
      <Hand size={15} color={T.inkSoft} style={{ marginBottom: 12 }}>
        Hand a line to a single matched sister — one read, one fixed response, then it seals. It lives in your Journal, where the on-device scrub and encryption are.
      </Hand>
      <Empty>Opens the Witness flow in your Journal — anonymous, one-shot, not for crisis (anything heavy routes to support).</Empty>
    </div>
  );
}

function Empty({ children }) {
  return (
    <div style={{ border: `1px dashed ${T.paperDeep}`, borderRadius: 12, padding: "14px 13px" }}>
      <div style={{ fontFamily: SERIF, fontSize: 13, color: T.muted, fontStyle: "italic", lineHeight: 1.4 }}>{children}</div>
    </div>
  );
}

function navBtn(disabled) {
  return {
    display: "inline-flex", alignItems: "center", justifyContent: "center", width: 38, height: 38,
    borderRadius: 999, border: `1px solid ${T.paperDeep}`, background: T.paperHi,
    color: disabled ? T.paperDeep : T.ink, cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1,
  };
}

function CommunityHubInner({ ownerId, blocked, refresh, user }) {
  useEditorialFonts();
  const navigate = useNavigate();
  const location = useLocation();
  const restored = location.state?.hubReturn?.ownerId === ownerId ? location.state.hubReturn : null;
  const params = new URLSearchParams(location.search);
  const direct = idForParam(params.get("surface") || params.get("tab"));
  const initialId = restored?.id || direct;
  const initialIndex = Math.max(0, SURFACES.findIndex(s => s.id === initialId));
  const initial = restored ? null : SURFACES.find(s => s.id === direct);
  const [active, setActive] = useState(initialIndex);
  const [openSheet, setOpenSheet] = useState(initial?.open && initial.open !== "room" ? initial.id : null);
  const [openRoom, setOpenRoom] = useState(initial?.open === "room" ? initial.id : null);
  const [showEcho, setShowEcho] = useState(false);
  const [echoTick, setEchoTick] = useState(0);
  const [hubMenuOpen, setHubMenuOpen] = useState(false);
  const [crisis, setCrisis] = useState(false);
  const [busy, setBusy] = useState(false);
  const trackRef = useRef(null);
  const menuButton = useRef(null);
  const crisisOpener = useRef(null);
  const settingsChanged = useRef(false);
  const opener = useRef(null);
  const echoOpener = useRef(null);
  const last = SURFACES.length - 1;
  const qotd = useMemo(() => qotdForDay(), []);
  const [answered, setAnswered] = useState(() => answeredQotd(qotd.day, ownerId));
  const loadProfile = useCallback(async () => {
    const rows = await withTimeout(readProfileRows(ownerId), 6000, "Community profile");
    if (!Array.isArray(rows) || rows.some(row => !row?.id || row.user_id !== ownerId)) throw new Error("Profile unavailable");
    return pickProfile(rows) || {};
  }, [ownerId]);
  const [profile, retryProfile] = usePeerRead(ownerId, refresh, loadProfile);
  const lifeStage = profile?.life_stage || null;
  const season = lifeStage ? SEASONS[lifeStage] : null;
  const loadPosts = useCallback(async () => {
    const rows = await withTimeout(base44.entities.CommunityPost.filter({
      hidden: false, room: { $in: OPEN_ROOMS },
    }, "-created_date", 200), 6500, "Community previews");
    if (!Array.isArray(rows)) throw new Error("Community unavailable");
    return rows.filter(row => OPEN_ROOMS.includes(row?.room));
  }, []);
  const [feed, retryPosts] = usePeerRead(ownerId, refresh, loadPosts);
  const posts = useMemo(() => {
    if (!Array.isArray(feed)) return feed;
    try {
      return publicLines(feed, blocked).filter(row => !hasReported(row.id, ownerId, "post"));
    } catch {
      return false;
    }
  }, [feed, blocked, ownerId, openRoom]);
  const loadAnswers = useCallback(async () => {
    const rows = await withTimeout(base44.entities.QotdResponse.filter({
      prompt_day: qotd.day, hidden: false,
    }, "-created_date", 30), 6000, "Answers");
    if (!Array.isArray(rows)) throw new Error("Answers unavailable");
    return publicLines(rows, blocked).filter(row => row.prompt_day === qotd.day);
  }, [qotd.day, blocked]);
  const [answers, retryAnswers] = usePeerRead(ownerId, refresh, loadAnswers, answered);
  const presence = useMemo(() => {
    if (!Array.isArray(posts)) return "";
    const cutoff = Date.now() - PRESENCE_WINDOW_HRS * 3600e3;
    return presenceLine(new Set(posts.filter(row => Date.parse(row.created_date) >= cutoff).map(row => row.author_hash)).size);
  }, [posts]);

  useLayoutEffect(() => {
    const track = trackRef.current;
    const card = track?.children[initialIndex];
    if (!card) return;
    track.scrollLeft = card.offsetLeft - 18;
    if (restored) {
      const target = restored.fromFeed ? document.querySelector("[data-hub-feed]") :
        restored.fromMenu ? document.querySelector('.fw-community-hub [aria-label="Jump to"]') : card.querySelector("button:last-child");
      const frame = requestAnimationFrame(() => {
        if (document.activeElement === document.body) {
          target?.focus({ preventScroll: true });
          window.scrollTo(0, restored.scroll);
        }
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [initialIndex, restored]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    let timer;
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const width = track.firstElementChild?.offsetWidth || CARD_W;
        setActive(Math.max(0, Math.min(last, Math.round(track.scrollLeft / (width + GAP)))));
      }, 80);
    };
    track.addEventListener("scroll", onScroll, { passive: true });
    return () => { track.removeEventListener("scroll", onScroll); clearTimeout(timer); };
  }, [last]);

  const goTo = index => {
    const next = Math.max(0, Math.min(last, index));
    const track = trackRef.current;
    const card = track?.children[next];
    setActive(next);
    if (card) track.scrollTo({
      left: card.offsetLeft - 18,
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  };
  const remember = (id, target, fromFeed = false) => {
    navigate(location, {
      replace: true, preventScrollReset: true,
      state: { ...location.state, hubReturn: {
        ownerId, id, scroll: window.scrollY, fromFeed, fromMenu: !target || target === menuButton.current,
      } },
    });
  };
  const restoreFocus = () => {
    const target = opener.current;
    if (target?.isConnected) target.focus({ preventScroll: true });
    else document.querySelector('.fw-community-hub [aria-label="Jump to"]')?.focus({ preventScroll: true });
  };
  const closeRoom = () => {
    setOpenRoom(null);
    if (settingsChanged.current) {
      remember(idForParam(openRoom) || SURFACES[active].id, opener.current);
      refresh();
    } else {
      retryPosts();
    }
  };
  const openSurface = (surface, target = document.activeElement) => {
    opener.current = target;
    setActive(SURFACES.indexOf(surface));
    if (surface.open === "room") setOpenRoom(surface.id);
    else if (surface.open) setOpenSheet(surface.id);
    else {
      remember(surface.id, target);
      navigate(createPageUrl("Journal" + surface.nav));
    }
  };

  const onHubSelect = id => {
    const target = menuButton.current;
    if (id === "witness" || id === "twin") {
      remember(SURFACES[active].id, target);
      navigate(createPageUrl("Journal?open=" + id));
      return;
    }
    const meta = SURFACES.find(s => s.id === id);
    if (meta) openSurface(meta, target);
    else {
      opener.current = target;
      setOpenRoom(id);
    }
  };
  const openMeta = openSheet ? SURFACES.find(s => s.id === openSheet) : null;

  return (
    <div className="fw-community-hub" style={{ ...PAPER_BG, minHeight: "100vh", fontFamily: SERIF, color: T.ink, paddingBottom: 120, position: "relative" }}>
      <style>{`
        .fw-community-hub button { min-height:44px; min-width:44px; }
        .fw-community-hub button:focus-visible { outline:3px solid ${T.crimson}; outline-offset:-3px; }
        .fw-community-hub .hub-surface-card { max-width:calc(100% - 0px); overflow-wrap:anywhere; }
        .fw-community-hub .commhub-track { position:relative; }
        .fw-community-hub .commhub-track::-webkit-scrollbar { display:none; }
      `}</style>
      <InkFilter />
      {/* botanical page texture — one low-opacity vine per fold (Community char = sage/meadow), clipped */}
      <div aria-hidden style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none", zIndex: 0 }}>
        <style>{floraKeyframes}</style>
        <div style={{ position: "absolute", top: 150, right: -26 }}><VineMotifV2 color={T.sage} color2={T.gold} opacity={0.1} w={150} /></div>
        <div style={{ position: "absolute", top: 720, left: -28 }}><VineMotifV2 color={T.gold} color2={T.sage} opacity={0.08} w={140} flip /></div>
        <div style={{ position: "absolute", top: 1320, right: -24 }}><VineMotifV2 color={T.sage} color2={T.gold} opacity={0.08} w={140} /></div>
      </div>
      <div style={{ maxWidth: COL, margin: "0 auto", position: "relative", zIndex: 1 }}>

        {/* ── HUB header — rich Community summary + the embrace centerpiece ──── */}
        <JumpToButton pinned onClick={event => { menuButton.current = event.currentTarget; setHubMenuOpen(true); }} />
        <header style={{ padding: "20px 18px 4px" }}>
          {/* spacer reserving the pinned Jump-to's zone (it floats top-left, follows scroll) */}
          <div style={{ minHeight: 34, marginBottom: 14 }} />

          <Eyebrow mb={4}>{MASTHEAD.eyebrow}</Eyebrow>
          {/* carved heart in the header (§3) + flanking meaning-blooms (lush, Community = sage) */}
          <div style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap" }}>
            <BrandHeart size={15} />
            <Script size={40} carve>{MASTHEAD.title}</Script>
            <FlowerGlyph variant="cornflower" size={24} color={cwOf("sage").petal} color2={cwOf("sage").tip} idx="ch-hdr" />
          </div>

          {/* the circular centerpiece — two women embracing (analogue of the energy ring) */}
          <div style={{ display: "flex", justifyContent: "center", margin: "14px 0 4px" }}>
            <CommunityEmbraceRing size={184} />
          </div>

          <Hand size={17} color={T.inkSoft} style={{ marginBottom: 12, textAlign: "center" }}>{MASTHEAD.subtitle}</Hand>

          {profile === false && <div role="alert">Your profile couldn’t load. <button onClick={retryProfile}>Try again</button></div>}
          {/* ambient presence + count-free season belonging line */}
          <div style={{ textAlign: "center", marginBottom: 16 }}>
            <div style={{ fontFamily: UI, fontSize: 12.5, color: T.muted, fontWeight: 600, lineHeight: 1.5 }}>{presence}</div>
            {season && <div style={{ fontFamily: UI, fontSize: 12, color: T.muted, lineHeight: 1.5, marginTop: 3 }}>{season}</div>}
          </div>

          {/* Jess welcome + Question of the Day — the one focal point (dusk surface) */}
          <div style={{ background: T.dusk, color: T.paper, borderRadius: 16, padding: "16px 16px 15px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
              <span style={{ width: 24, height: 24, borderRadius: 999, background: T.sage, display: "grid", placeItems: "center" }}>
                <HeartHandshake size={13} color={T.dusk} />
              </span>
              <span style={{ fontFamily: UI, fontSize: 12, letterSpacing: 1.4, color: T.wax, textTransform: "uppercase", fontWeight: 700 }}>Jess · here with you</span>
            </div>
            <Hand size={17} color={T.paper} style={{ marginBottom: 12 }}>
              Come in for the whole of you — the love, the laugh, the money question, the late-night vent. No names, no count.
            </Hand>
            <div style={{ borderTop: "1px solid rgba(244,239,227,0.18)", paddingTop: 12 }}>
              <div style={{ fontFamily: UI, fontSize: 12, letterSpacing: 1.2, color: T.wax, textTransform: "uppercase", fontWeight: 700, marginBottom: 5 }}>Question of the day</div>
              <div style={{ fontFamily: HANDFAM, fontStyle: "italic", fontSize: 19, lineHeight: 1.35, color: T.paper, marginBottom: 12 }}>{qotd.text}</div>
              <button onClick={event => openSurface(SURFACES[0], event.currentTarget)} style={{
                display: "inline-flex", alignItems: "center", gap: 8, background: T.gold, color: PLUM, border: "none",
                borderRadius: 12, padding: "11px 16px", fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.5,
                textTransform: "uppercase", cursor: "pointer",
              }}>
                <Send size={14} /> Answer today{"’"}s question
              </button>
            </div>
          </div>

          {/* anonymity-first / 18+ framing + the crisis/NHS safety line */}
          <div style={{ display: "flex", alignItems: "flex-start", gap: 9, marginTop: 14, background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderRadius: 12, padding: "12px 14px" }}>
            <Lock size={14} style={{ color: T.gold, marginTop: 2, flexShrink: 0 }} />
            <div>
              <div style={{ fontFamily: UI, fontSize: 12, color: T.inkSoft, lineHeight: 1.5, fontWeight: 600 }}>Anonymous, 18+ — private chats by request. No handles, likes or leaderboards.</div>
              <button onClick={event => { crisisOpener.current = event.currentTarget; setCrisis(true); }} style={{ background: "transparent", border: "none", padding: "4px 0 0", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6, fontFamily: UI, fontSize: 12, fontWeight: 700, color: T.crimson }}>
                <Phone size={12} /> In crisis? Tap for support, any time.
              </button>
            </div>
          </div>
        </header>

        {/* ── THE SPINE — Hero Card Slider of surfaces ───────────────────── */}
        <div style={{ marginTop: 16 }}>
          <div style={{ padding: "0 18px 10px" }}>
            <Hand size={15} color={T.muted}>Swipe through the rooms — each card opens the full thing.</Hand>
          </div>

          {/* segmented label rail */}
          <div style={{ display: "flex", gap: 7, overflowX: "auto", padding: "0 18px 12px", WebkitOverflowScrolling: "touch", scrollbarWidth: "none" }}>
            {SURFACES.map((s, i) => (
              <button key={s.id} aria-pressed={i === active} onClick={() => goTo(i)} style={{
                flex: "none", background: i === active ? T.ink : "transparent", color: i === active ? T.paper : T.muted,
                border: `1px solid ${i === active ? T.ink : T.paperDeep}`, borderRadius: 999, padding: "5px 12px",
                fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase", cursor: "pointer",
              }}>{s.label}</button>
            ))}
          </div>

          {/* the swipeable track — scroll-snap, next card peeks */}
          <div ref={trackRef} className="commhub-track" style={{
            display: "flex", gap: GAP, overflowX: "auto", scrollSnapType: "x mandatory",
            padding: "0 18px 4px", scrollbarWidth: "none", WebkitOverflowScrolling: "touch",
          }}>
            {SURFACES.map((s) => (
              <SurfaceCard
                key={s.id}
                cardW={Math.min(CARD_W, window.innerWidth - 36)}
                label={s.label}
                accent={T.gold}
                onOpen={() => openSurface(s, trackRef.current?.children[SURFACES.indexOf(s)]?.querySelector("button:last-child"))}
                primaryLabel={`Open ${s.label}`}
                primaryIcon={s.Icon}
              >
                <CardPreview userId={ownerId} surface={s} posts={posts} qotdPreview={qotd} presence={presence} season={season} profile={profile} answers={answers} answered={answered} refresh={refresh} retryPosts={retryPosts} />
              </SurfaceCard>
            ))}

            {/* trailing spacer so the last card can center-snap */}
            <div style={{ flex: `0 0 ${Math.max(0, COL - CARD_W - 36)}px` }} aria-hidden />
          </div>

          {/* prev / dots / next */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 14, padding: "14px 18px 0" }}>
            <button onClick={() => goTo(active - 1)} disabled={active === 0} aria-label="Previous surface" style={navBtn(active === 0)}>
              <ChevronLeft size={18} />
            </button>
            <div style={{ display: "flex", overflowX: "auto", minWidth: 0 }}>
              {SURFACES.map((s, i) => (
                <button key={s.id} onClick={() => goTo(i)} aria-label={"Go to " + s.label} style={{ border: "none", background: "transparent", display: "grid", placeItems: "center" }}>
                  <span aria-hidden style={{ width: i === active ? 18 : 7, height: 7, borderRadius: 999, background: i === active ? T.crimson : T.paperDeep }} />
                </button>
              ))}
            </div>
            <button onClick={() => goTo(active + 1)} disabled={active === last} aria-label="Next surface" style={navBtn(active === last)}>
              <ChevronRight size={18} />
            </button>
          </div>
        </div>

        {/* legacy Posts feed — kept reachable: the Lounge IS the live posts feed */}
        <div style={{ textAlign: "center", padding: "20px 24px 0" }}>
          <button data-hub-feed onClick={event => {
            remember(SURFACES[active].id, event.currentTarget, true);
            navigate(createPageUrl("CommunityClassic?room=lounge"));
          }} style={{
            display: "inline-flex", alignItems: "center", gap: 7, background: "transparent",
            border: `1px solid ${T.paperDeep}`, borderRadius: 999, padding: "9px 16px",
            fontFamily: UI, fontSize: 12, fontWeight: 700, color: T.inkSoft, cursor: "pointer",
          }}>
            <MessageCircle size={13} style={{ color: T.gold }} /> Open the full posts feed
          </button>
        </div>

        {/* footer voice — the anonymity/no-leaderboard charter line */}
        <footer style={{ textAlign: "center", padding: "26px 24px 0" }}>
          <Rule w={40} c={T.paperDeep} mb={12} />
          <div style={{ fontFamily: UI, fontSize: 12, color: T.muted, lineHeight: 1.5 }}>{FOOTER_LINE}</div>
          <EditorialFooter />
        </footer>

        {/* ── the universal "Jump to" switcher (the existing CommunityHubSheet) ── */}
        <CommunityHubSheet open={hubMenuOpen} onClose={() => setHubMenuOpen(false)} onSelect={onHubSelect} />

        {/* ── the bottom sheet — the FULL real surface (Echo Wall) or the QOTD flow ── */}
        {openMeta && openMeta.open === "echo" && (
          <HubDialog title={openMeta.sheetTitle} eyebrow={openMeta.eyebrow} restoreFocus={restoreFocus} busy={busy} onClose={() => setOpenSheet(null)}>
            <EchoWall key={echoTick} user={user} profile={profile} lifeStage={lifeStage} blockedAuthors={blocked} onShare={() => { echoOpener.current = document.activeElement; setShowEcho(true); }} />
          </HubDialog>
        )}
        {/* In-place echo composer — post an echo RIGHT HERE on Community (real guarded
            postEcho write); no redirect to the Journal. Remount the wall on success. */}
        {showEcho && user && (
          <ShareAsEchoSheet
            user={user}
            phase={(() => { try { return profile?.last_period_start_date ? computeCycleDay(profile).phase : null; } catch { return null; } })()}
            lifeStage={lifeStage}
            onClose={() => setShowEcho(false)}
            restoreFocus={() => echoOpener.current?.focus({ preventScroll: true })}
            onShared={() => setEchoTick((t) => t + 1)}
          />
        )}
        {openMeta && openMeta.open === "qotd" && (
          <HubDialog title={openMeta.sheetTitle} eyebrow={openMeta.eyebrow} restoreFocus={restoreFocus} busy={busy} onClose={() => setOpenSheet(null)}>
            <QotdSheet ownerId={ownerId} qotd={qotd} answers={answers} retry={retryAnswers} answered={answered}
              onAnswered={() => setAnswered(true)} refresh={refresh} busy={busy} setBusy={setBusy}
              onCrisis={() => { crisisOpener.current = document.activeElement; setCrisis(true); }} />
          </HubDialog>
        )}
        {/* ── ROOMS render IN the hub (the real room via CommunityInner) — no bounce to
              the classic feed. All posts/writes/crisis/anonymity run inside CommunityInner. ── */}
        {openRoom && (
          <HubDialog
            restoreFocus={restoreFocus}
            title={(SURFACES.find((s) => s.id === openRoom)?.sheetTitle) || "community"}
            eyebrow={(SURFACES.find((s) => s.id === openRoom)?.eyebrow) || "in your circle"}
            onClose={closeRoom}
          >
            <CommunityInner ownerId={ownerId} initialView={openRoom} embedded onEmbeddedClose={closeRoom}
              onSafetyRefresh={() => { settingsChanged.current = true; }} />
          </HubDialog>
        )}

        {crisis && <CrisisSheet onClose={() => setCrisis(false)} restoreFocus={() => crisisOpener.current?.focus({ preventScroll: true })} />}
      </div>
    </div>
  );
}

export default function CommunityHub() {
  const navigate = useNavigate();
  const { user } = useAuth();
  return (
    <PeerBoundary ownerId={user?.id} surfaceName="the Community" onDecline={() => navigate("/Today")}>
      {safety => <CommunityHubInner key={safety.ownerId} {...safety} user={user} />}
    </PeerBoundary>
  );
}
