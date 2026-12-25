import { lazy, memo, Suspense, useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { useNavigate, Link, useLocation, useNavigationType } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { daysSincePeriodStart } from "@/hooks/useCycleDay";
import { base44 } from "@/api/base44Client";
import { createPageUrl } from "@/utils";
import { pickProfile, displayFirstName, readProfileRows } from "@/utils/userProfile";
import { format, subDays } from "date-fns";
import { withTimeout } from "@/utils/safeEntity";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import ProfileSheet from "@/components/profile/ProfileSheet";
import { confirmProfileEdit, ownedRows, recentCheckins, settingsAccount } from "@/components/profile/profileData";
import {
  ChevronRight, Bell, Moon, Heart, Shield,
  Calendar, MapPin, Sparkles, Camera, Users,
  Check, AlertCircle,
  Activity, Bookmark, Ticket, CalendarDays, Stethoscope, Mail, Feather, Settings, LogOut, RefreshCw,
} from "lucide-react";
import ConditionHealthProfile from "../components/conditions/ConditionHealthProfile";
import ProfileDataModals from "../components/profile/ProfileDataModals";
import FirstLaunchStagePicker from "../components/planner/FirstLaunchStagePicker";
// Brand v4 lush layer — §3 carved heart · §4 botanicals · §5.3 Profile char = blush/gold camellia ·
// §6.8 signature top · §6.10 Clipboard Stack Slider · §6.7.6 quick-action popup.
import { T as editorial, UI, SERIF, Script, Hand, Eyebrow, Heart as BrandHeart } from "@/components/journal/Editorial";
import { FlowerGlyph, CardFrame, floraKeyframes, cwOf, Butterfly, SwayBloom, SprigDivider, lighten, RichBloomV2 } from "@/components/brand/flora";
import { bloomprintSignature } from "@/components/nurture/bloomprint";
import { ClipboardSlider, Clipboard } from "@/components/brand/ClipboardSlider";
import { SpeciesBloom } from "@/components/brand/floraLibrary";

const ProfileBloomprint = lazy(() => import("@/components/profile/ProfileBloomprint"));
const T = { ...editorial, paper: C.sunk, paperHi: C.surface, paperDeep: C.hair, ink: C.ink, muted: C.slate };
const PROFILE_CSS = `
.fw-profile button, .fw-profile a { min-height: 44px; }
.fw-profile :is(button,a,input):focus-visible { outline: 2px solid ${C.ink}; outline-offset: 2px; }
.fw-profile .fw-clipboard-track section, .fw-profile-bloom > div, .fw-profile-conditions {
  background: ${C.surface} !important; border-color: ${C.hair} !important; box-shadow: ${CLEAN_SHADOW} !important;
}
.fw-profile .fw-clipboard-track section button { overflow-wrap: anywhere; }
.fw-profile .fw-clipboard-track + div { gap: 4px !important; }
.fw-profile button[aria-label*="board"], .fw-profile button[aria-label^="Board "] { min-width: 44px; }
.fw-profile button[aria-label^="Board "] { background-clip: content-box !important; padding: 18px !important; }
.fw-profile-sheet input { background: ${C.sunk} !important; font-size: 16px !important; }
.fw-profile-sheet button[aria-pressed="true"] { color: #fff !important; background: ${C.ink} !important; }
.fw-profile-sheet button[aria-pressed="true"] > div { color: #fff !important; }
.fw-profile-sheet button[aria-pressed="false"] { color: ${C.ink} !important; border-color: ${C.hair} !important; }
.fw-profile-bloom button { color: ${C.ink} !important; }
.fw-profile[inert] * { animation-play-state: paused !important; }
@media (prefers-reduced-motion: reduce) {
  .fw-profile *, .fw-profile *::before, .fw-profile *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
}
`;

// Friendly labels for the 12 supported life_stage enum values — used by the
// prominent "Your Femwell stage" tile to read the current stage.
const STAGE_LABEL = {
  none:             { label: "Not set",                hint: "Tap to choose how Femwell should shape itself for you." },
  teen:             { label: "Teen",                   hint: "Soft copy. Parent Bridge optional. No fertility content by default." },
  reproductive:     { label: "Reproductive years",     hint: "Standard menstrual cycle is the lens — phases, predictions, the full Planner." },
  "pre-ttc":        { label: "Pre-TTC",                hint: "Three months of better data before the TTC switch — folic acid, AMH conversations." },
  ttc:              { label: "Trying to conceive",     hint: "Cycle becomes a clinical tool. BBT, OPK, fertile-window confidence-honest." },
  "pregnant-t1":    { label: "Pregnant · Trimester I", hint: "Cycle tracking is paused. Trimester week ribbon takes over." },
  "pregnant-t2":    { label: "Pregnant · Trimester II",hint: "Cycle tracking is paused. 20-week anomaly scan is the landmark." },
  "pregnant-t3":    { label: "Pregnant · Trimester III",hint: "Cycle tracking is paused. Kick counter + birth plan from here on." },
  pregnancy:        { label: "Pregnant",               hint: "Cycle tracking is paused. Trimester ribbon is the frame." },
  postpartum:       { label: "Postpartum",             hint: "Period may not have returned — that's expected. Recovery is the frame." },
  perimenopause:    { label: "Perimenopause",          hint: "Symptom-pattern ribbon replaces phase prediction. HRT log appears on Patterns." },
  menopause:        { label: "Menopause",              hint: "Symptom-pattern frame. GSM screen + HRT log. No cycle prediction." },
  "post-menopause": { label: "Post-menopause",         hint: "Annual health rhythm — DEXA, smear, mammogram. No cycle frame." },
};

function getCyclePhase(lastPeriodDate, cycleLen = 28, periodLen = 5) {
  if (!lastPeriodDate || !Number.isFinite(Number(cycleLen)) || Number(cycleLen) <= 0) return null;
  const diff = daysSincePeriodStart(lastPeriodDate);
  if (diff === null) return null;
  const cycleDay = (diff % cycleLen) + 1;
  let phase;
  if (cycleDay <= periodLen) phase = 'menstrual';
  else if (cycleDay <= 13) phase = 'follicular';
  else if (cycleDay <= 16) phase = 'ovulatory';
  else phase = 'luteal';
  return { phase, day: cycleDay };
}
const PHASE_LABELS_P = { menstrual: 'Menstrual', follicular: 'Follicular', ovulatory: 'Ovulatory', luteal: 'Luteal' };
const PROFILE_BG = CLEAN_BG;

// ── §6.8 SIGNATURE TOP — the flora hero (Profile char = blush/gold camellia, §5.3) ──────────────────
// Holds the page-creature crown + identity (photo upload / name / email) + the live phase chips, so
// the whole "who you are" fold sits in one screen instead of a scroll of separate cards.
const HeroArtwork = memo(function HeroArtwork() {
  const cw = cwOf("blush");
  return (
    <>
      <CardFrame variant="sprig" color={cw.petal} size={58} opacity={0.62} />
      {/* soft coloured glow behind the page-creature + a resting butterfly (§5.3 blush/gold camellia) */}
      <div aria-hidden className="fw-pf-glow" style={{ position: "absolute", top: -26, left: "50%", width: 300, height: 300, transform: "translateX(-50%)", borderRadius: "50%", background: `radial-gradient(circle, ${cw.petal}44 0%, ${T.gold}20 44%, transparent 70%)`, animation: "fwPfGlow 7s ease-in-out infinite", pointerEvents: "none", zIndex: 0 }} />
      <div aria-hidden style={{ position: "absolute", top: 10, right: 18, zIndex: 2, pointerEvents: "none" }}>
        <Butterfly size={40} color={cw.petal} color2={T.gold} pattern="eyes" animate idx="pf-bf" />
      </div>
    </>
  );
});

const HeroBloom = memo(function HeroBloom() {
  return <SwayBloom animate idx={3}><SpeciesBloom name="camellia" size={106} /></SwayBloom>;
});

const AvatarBloom = memo(function AvatarBloom({ ownerId }) {
  const signature = bloomprintSignature(ownerId);
  const form = ({ foxglove: "cosmos", fern: "camellia" })[signature.form] || signature.form;
  return <RichBloomV2 form={form} color={signature.cw.petal} color2={signature.cw.tip}
    accent={signature.cw.accent} size={48} soft={false} headOnly animate={false} openness={0.95} idx="pfd-av" />;
});

function ProfileHero({ active, user, profile, onPhoto, uploadingPhoto, cycleInfo, daysToNextPeriod }) {
  const cw = cwOf("blush");
  const hour = (() => { try { return new Date().getHours(); } catch { return 10; } })();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const firstName = displayFirstName(user, profile);
  const photo = useRef(null);
  return (
    <section style={{
      position: "relative", overflow: "hidden", borderRadius: 26, padding: "26px 20px 20px", marginBottom: 16,
      background: `linear-gradient(160deg, #FFFFFF 0%, #FCF7F8 68%, #F6FAF6 100%)`,
      border: `1px solid rgba(168,137,63,.2)`, boxShadow: "0 12px 34px rgba(72,57,68,.07)",
    }}>
      <style>{`@keyframes fwPfGlow{0%,100%{opacity:.82;transform:translateX(-50%) scale(1)}50%{opacity:1;transform:translateX(-50%) scale(1.05)}}@media (prefers-reduced-motion:reduce){.fw-pf-glow{animation:none!important}}`}</style>
      {active && <HeroArtwork />}
      <div style={{ position: "relative", zIndex: 1, display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center" }}>
        {/* the page-creature bloom — gently swaying inside a soft dashed halo (the Today bloom-in-ring language) */}
        <div style={{ position: "relative", width: 132, height: 132, display: "grid", placeItems: "center", marginBottom: 2 }}>
          <div aria-hidden style={{ position: "absolute", inset: -1, borderRadius: "50%", border: `1px solid ${T.paperDeep}` }} />
          <div aria-hidden style={{ position: "absolute", inset: 7, borderRadius: "50%", border: `1.5px dashed ${lighten(cw.petal, 0.1)}` }} />
          {active && <HeroBloom />}
        </div>
        <Eyebrow color={cw.accent} mb={2}>Your Femwell</Eyebrow>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {active ? <FlowerGlyph variant="lavender" size={20} color={cw.petal} color2={cw.tip} accent={cw.accent} idx="pf-l" /> : <span style={{ width: 20 }} />}
          {active ? <BrandHeart size={14} /> : <span style={{ width: 14 }} />}
          <Script size={36} color={T.ink}>{firstName ? `${greeting}, ${firstName}` : greeting}</Script>
          {active ? <FlowerGlyph variant="camellia" size={20} color={T.gold} idx="pf-r" /> : <span style={{ width: 20 }} />}
        </div>
        <Hand size={17} color={T.muted} style={{ marginTop: 8, maxWidth: 300, lineHeight: 1.4 }}>Your space. Make it feel like yours.</Hand>
        {/* identity — photo upload preserved, set in a soft framed sub-card */}
        <div style={{ display: "flex", alignItems: "center", gap: 13, marginTop: 16, background: "rgba(255,255,255,.9)", border: "1px solid rgba(168,137,63,.16)", borderRadius: 16, padding: "10px 14px 10px 10px" }}>
          <button type="button" aria-label="Change profile photo" disabled={uploadingPhoto || !profile} onClick={() => photo.current?.click()} style={{ border: "none", background: "none", padding: 0, cursor: uploadingPhoto ? "wait" : "pointer", position: "relative", display: "inline-block" }}>
            <div style={{ width: 56, height: 56, borderRadius: "50%", overflow: "hidden", border: `2px solid ${cw.petal}`, background: T.paperHi, display: "grid", placeItems: "center" }}>
              {profile?.avatar_url
                ? <img src={profile.avatar_url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                : active && user?.id
                  ? <AvatarBloom ownerId={user.id} />
                  : <span style={{ fontFamily: SERIF, fontSize: 23, fontWeight: 700, color: T.ink }}>{user?.full_name?.[0]?.toUpperCase() || "?"}</span>}
            </div>
            <span style={{ position: "absolute", bottom: -1, right: -1, width: 21, height: 21, borderRadius: "50%", background: T.crimson, border: `2px solid ${T.paper}`, display: "grid", placeItems: "center" }}>
              <Camera style={{ width: 10, height: 10, color: "#fff" }} />
            </span>
          </button>
          <input ref={photo} type="file" accept="image/*" style={{ display: "none" }} onChange={onPhoto} disabled={uploadingPhoto || !profile} />
          <div style={{ textAlign: "left", minWidth: 0 }}>
            <p style={{ fontFamily: SERIF, fontSize: 19, fontWeight: 700, color: T.ink, margin: 0, lineHeight: 1.2 }}>{profile?.display_name && !/\d/.test(profile.display_name) ? profile.display_name : firstName || "You"}</p>
            <p style={{ fontFamily: UI, fontSize: 11.5, color: T.muted, margin: "2px 0 0", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 180 }}>{user?.email}</p>
            <p style={{ fontFamily: UI, fontSize: 11, fontWeight: 700, color: cw.accent, margin: "3px 0 0", display: "inline-flex", alignItems: "center", gap: 4 }}><Camera size={10} /> tap to change</p>
          </div>
        </div>
        {/* live phase chips — refined: gold hairline, serif values */}
        {cycleInfo && (
          <div style={{ display: "flex", gap: 8, marginTop: 14, width: "100%" }}>
            {[
              { label: "Phase", value: PHASE_LABELS_P[cycleInfo.phase] || cycleInfo.phase },
              { label: "Cycle day", value: `Day ${cycleInfo.day}` },
              ...(daysToNextPeriod != null ? [{ label: "Next period", value: `${daysToNextPeriod}d` }] : []),
            ].map(c => (
              <div key={c.label} style={{ flex: 1, background: "rgba(255,255,255,.9)", border: "1px solid rgba(168,137,63,.18)", borderTop: `2px solid ${cw.petal}`, borderRadius: 14, padding: "9px 6px", textAlign: "center" }}>
                <p style={{ fontFamily: UI, fontSize: 8.5, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.09em", color: cw.accent, margin: 0 }}>{c.label}</p>
                <p style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 700, color: T.ink, margin: "3px 0 0" }}>{c.value}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

// ── ONE summary card (§6.8) — at-a-glance stats + this-week dots in a single board ──────────────────
function ProfileSummary({ ownerId, active, onInvalid }) {
  const [checkins, setCheckins] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!active || checkins || failed) return;
    let current = true;
    async function load() {
      const rows = await withTimeout(recentCheckins(ownerId), 8500, "Check-ins").catch(() => null);
      if (!current) return;
      try {
        await settingsAccount(ownerId);
        if (!current) return;
        if (!rows) setFailed(true);
        else setCheckins(rows.map(row => ({ date: row.date, mood: row.mood })));
      } catch {
        if (current) onInvalid();
      }
    }
    load();
    return () => { current = false; };
  }, [active, ownerId, checkins, failed, onInvalid]);
  if (failed) return <div role="alert" style={{ background: C.surface, padding: 16, borderRadius: 16 }}>
    <p>Couldn’t load your check-ins.</p>
    <button onClick={() => setFailed(false)}>Try again</button>
  </div>;
  if (!checkins) return <p role="status" style={{ minHeight: 185 }}>Opening your check-ins…</p>;
  const moodLogs = checkins.filter(c => Number.isFinite(c.mood) && c.mood > 0);
  const avgMood = moodLogs.length ? Math.round(moodLogs.reduce((sum, row) => sum + row.mood, 0) / moodLogs.length * 10) / 10 : null;
  const last7 = Array.from({ length: 7 }, (_, i) => format(subDays(new Date(), 6 - i), "yyyy-MM-dd"));
  const set = new Set(checkins.map(c => c.date));
  const loggedThisWeek = last7.filter(d => set.has(d)).length;
  const latestDate = checkins.map(c => c.date).filter(Boolean).sort().at(-1);
  const latestLabel = latestDate
    ? new Date(`${latestDate}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })
    : "—";
  const stats = [
    { label: "Check-ins", value: checkins.length },
    { label: "Avg mood", value: avgMood ? `${avgMood}/5` : "—" },
    { label: "Last check-in", value: latestLabel },
  ];
  const read = loggedThisWeek > 0
    ? "A few notes from this week. Come back when there's something to say."
    : "A clear page. Check in when you want to.";
  return (
    <section style={{
      position: "relative", overflow: "hidden", borderRadius: 20, padding: "16px 18px 15px", marginBottom: 18,
      background: "linear-gradient(165deg, #FFFFFF 0%, #F6FAF6 100%)",
      border: "1px solid rgba(143,175,143,.3)", boxShadow: "0 6px 20px rgba(72,57,68,.05)",
    }}>
      {active && <CardFrame variant="sprig" color={T.sage} size={42} opacity={0.5} />}
      <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <Eyebrow color={T.sage} mb={0}>How you&apos;ve been</Eyebrow>
        {active ? <FlowerGlyph variant="clover" size={22} color={T.sage} idx="pf-sum" /> : <span style={{ height: 22 }} />}
      </div>
      <div style={{ position: "relative", display: "flex", gap: 8, marginBottom: 12 }}>
        {stats.map((s, i) => (
          <div key={s.label} style={{ flex: 1, textAlign: "center", borderLeft: i ? `1px solid ${T.paperDeep}88` : "none" }}>
            <p style={{ fontFamily: SERIF, fontSize: 24, fontWeight: 700, color: T.ink, margin: 0, lineHeight: 1 }}>{s.value}</p>
            <p style={{ fontFamily: UI, fontSize: 9, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.09em", color: T.muted, margin: "4px 0 0" }}>{s.label}</p>
          </div>
        ))}
      </div>
      <p style={{ position: "relative", fontFamily: SERIF, fontStyle: "italic", fontSize: 14.5, color: T.muted, margin: "0 0 13px", lineHeight: 1.45 }}>{read}</p>
      <div style={{ position: "relative", display: "flex", justifyContent: "space-between" }}>
        {last7.map(ds => {
          const has = set.has(ds);
          const lbl = new Date(ds + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short' }).slice(0, 1);
          return (
            <div key={ds} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 5 }}>
              <div style={{ width: 26, height: 26, borderRadius: 999, background: has ? T.sage : T.paper, border: has ? "none" : `1px solid ${T.paperDeep}`, boxShadow: has ? "0 2px 6px rgba(143,175,143,0.4)" : "none", display: "grid", placeItems: "center" }}>
                {has && <Check size={13} color="#fff" strokeWidth={3} />}
              </div>
              <span style={{ fontFamily: UI, fontSize: 9.5, fontWeight: 600, color: T.muted }}>{lbl}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ── a compact action tile (lives inside a clipboard board) ──────────────────────────────────────────
function ProfileTile({ Icon, label, sub, value, accent = T.gold, onClick, danger, full, disabled }) {
  const c = danger ? T.crimson : accent;
  return (
    <button onClick={onClick} disabled={disabled} style={{
      gridColumn: full ? "1 / -1" : "auto",
      position: "relative", display: "flex", flexDirection: "column", gap: 5,
      textAlign: "left", width: "100%", minHeight: 78, padding: "12px 13px",
      background: `linear-gradient(165deg, #FFFFFF 0%, ${c}08 100%)`,
      border: "1px solid rgba(80,66,82,.14)", borderLeft: `3px solid ${c}`,
      borderRadius: 14, cursor: onClick ? "pointer" : "default",
      boxShadow: "0 1px 4px rgba(58,44,26,0.07)",
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ width: 30, height: 30, borderRadius: 9, display: "grid", placeItems: "center", background: `${c}1c`, flexShrink: 0 }}>
          <Icon size={15} style={{ color: c }} />
        </span>
        <span style={{ fontFamily: UI, fontSize: 11, fontWeight: 800, letterSpacing: "0.04em", textTransform: "uppercase", color: c }}>{label}</span>
      </div>
      {value != null && <span style={{ fontFamily: SERIF, fontSize: 15, color: T.ink, lineHeight: 1.25, overflowWrap: "anywhere" }}>{value}</span>}
      {sub && <span style={{ fontFamily: UI, fontSize: 13, color: T.muted, lineHeight: 1.35 }}>{sub}</span>}
    </button>
  );
}

// ── a STRIP card — a full-width settings/navigation row (the OTHER §6.7 card shape: not a box tile but
//    a clear, scannable list row). Mixed WITH the box tiles so the page reads open + laid-out, and so
//    important things (Settings, Cycle, Privacy…) are SURFACED as a visible list — never hidden behind a
//    "more" overlay. href → a real page; onClick → an in-page action/overlay. ────────────────────────
function ProfileStrip({ Icon, label, sub, accent = T.gold, href, onClick, value, danger }) {
  const c = danger ? T.crimson : accent;
  const inner = (
    <>
      <span style={{ width: 36, height: 36, borderRadius: 10, background: `${c}1c`, display: "grid", placeItems: "center", flexShrink: 0 }}>
        <Icon size={17} style={{ color: c }} />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontFamily: SERIF, fontSize: 16, fontWeight: 600, color: danger ? T.crimson : T.ink, lineHeight: 1.25 }}>{label}</span>
        {sub && <span style={{ display: "block", fontFamily: UI, fontSize: 12, color: T.muted, marginTop: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{sub}</span>}
      </span>
      {value
        ? <span style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 700, color: c, flexShrink: 0 }}>{value}</span>
        : <ChevronRight size={17} style={{ color: T.muted, flexShrink: 0 }} />}
    </>
  );
  const style = {
    display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left",
    padding: "13px 14px", marginBottom: 9, borderRadius: 14, cursor: "pointer", textDecoration: "none",
    background: `linear-gradient(165deg, #FFFFFF 0%, ${c}08 100%)`,
    border: "1px solid rgba(80,66,82,.14)", borderLeft: `3px solid ${c}`, boxShadow: "0 2px 8px rgba(72,57,68,.04)",
  };
  if (href) return <Link to={href} state={href.startsWith("/Settings") ? { fromProfile: true } : undefined} style={style}>{inner}</Link>;
  return <button onClick={onClick} style={style}>{inner}</button>;
}

// The controls stay mounted and measurable. Only the decorative SVGs wait
// until their section approaches the viewport, then stay mounted on return.
function useProfileArtwork(active = true, rootMargin = "200px 0px") {
  const ref = useRef(null);
  const [ready, setReady] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (!active || ready || !ref.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect();
        setReady(true);
      }
    }, { rootMargin });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [active, ready, rootMargin]);
  return [ref, ready];
}

// ── a clearly-labelled SEGMENT header (script title + small caption) so the page reads as distinct
//    sections, not one undifferentiated list. ─────────────────────────────────────────────────────────
function SegmentHeader({ title, sub, active, accent = T.gold }) {
  const [ref, ready] = useProfileArtwork(active);
  return (
    <>
      {active && ready ? <SprigDivider color={accent} my={18} /> : <div aria-hidden style={{ height: 26, margin: "18px 0" }} />}
      <div ref={ref} style={{ display: "flex", alignItems: "baseline", gap: 9, margin: "0 2px 11px" }}>
        <span style={{ width: 7, height: 7, borderRadius: 999, background: accent, flexShrink: 0, transform: "translateY(-3px)" }} aria-hidden />
        <Script size={27} color={T.ink}>{title}</Script>
        {sub && <span style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13, color: T.muted }}>{sub}</span>}
      </div>
    </>
  );
}

// ── §6.7.6 QUICK-ACTION POPUP — edit a single field in place without a full page ─────────────────────
function ProfileEditPopup({ cfg, onClose, opener, visible }) {
  const [val, setVal] = useState(cfg?.value ?? "");
  const [savingEdit, setSavingEdit] = useState(false);
  const lock = useRef(false);
  const [saveError, setSaveError] = useState("");
  if (!cfg || !visible) return null;
  const arr = Array.isArray(val) ? val : [];
  const saveEdit = async (nextValue) => {
    if (lock.current) return;
    lock.current = true;
    setSavingEdit(true);
    setSaveError("");
    try {
      const saved = await cfg.onSave(nextValue);
      if (saved === false) throw new Error("Save was not confirmed");
      onClose();
    } catch {
      setSaveError("Couldn’t save. Your change is still here — try again.");
    } finally {
      lock.current = false;
      setSavingEdit(false);
    }
  };
  return (
    <ProfileSheet title={cfg.title} opener={opener} onClose={onClose} busy={savingEdit}>
        {cfg.hint && <p style={{ fontFamily: UI, fontSize: 12, color: T.muted, margin: "0 0 12px" }}>{cfg.hint}</p>}

        {(cfg.kind === "text" || cfg.kind === "date") && (
          <div style={{ display: "flex", gap: 8 }}>
            <input autoFocus disabled={savingEdit} onKeyDown={event => { if (event.key === "Enter") saveEdit(val); }} type={cfg.kind === "date" ? "date" : "text"} value={val} onChange={e => setVal(e.target.value)} placeholder={cfg.placeholder} aria-label={cfg.title}
              style={{ flex: 1, minWidth: 0, border: "1px solid rgba(80,66,82,.22)", borderRadius: 14, padding: "11px 13px", fontFamily: UI, fontSize: 16, color: "#504252", background: "#FFFFFF", outline: "none" }} />
            <button onClick={() => saveEdit(val)} disabled={savingEdit}
              style={{ background: "#504252", color: "#FFFFFF", borderRadius: 999, padding: "0 18px", fontFamily: UI, fontSize: 14, fontWeight: 700, border: "none", cursor: "pointer" }}>{savingEdit ? "Saving…" : "Save"}</button>
          </div>
        )}

        {cfg.kind === "chips" && (
          <>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {cfg.options.map(o => {
                const active = arr.includes(o.id);
                return (
                  <button key={o.id} aria-pressed={active} disabled={savingEdit} onClick={() => setVal(active ? arr.filter(x => x !== o.id) : [...arr, o.id])}
                    style={{ borderRadius: 999, padding: "7px 14px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", border: "1.5px solid", textTransform: "capitalize",
                      background: active ? T.ink : "transparent", borderColor: active ? T.ink : T.paperDeep, color: active ? T.paperHi : T.muted }}>
                    {o.label}
                  </button>
                );
              })}
            </div>
            <button onClick={() => saveEdit(arr)} disabled={savingEdit}
              style={{ marginTop: 16, width: "100%", background: T.ink, color: T.paperHi, borderRadius: 999, padding: "11px", fontSize: 13, fontWeight: 700, border: "none", cursor: "pointer" }}>{savingEdit ? "Saving…" : "Done"}</button>
          </>
        )}

        {cfg.kind === "grid" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 9 }}>
            {cfg.options.map(o => {
              const active = val === o.id;
              return (
                <button key={o.id} aria-pressed={active} disabled={savingEdit} onClick={() => { setVal(o.id); saveEdit(o.id); }}
                  style={{ textAlign: "left", borderRadius: 13, padding: "11px 12px", border: "1.5px solid", cursor: "pointer",
                    background: active ? T.ink : T.paper, borderColor: active ? T.ink : T.paperDeep, color: active ? T.paperHi : T.ink }}>
                  <span style={{ fontFamily: UI, fontSize: 13.5, fontWeight: 700, display: "block" }}>{o.label}</span>
                  <span style={{ fontFamily: UI, fontSize: 10.5, opacity: 0.7, display: "block", marginTop: 2 }}>{o.desc}</span>
                </button>
              );
            })}
          </div>
        )}
        {saveError && <p role="alert" style={{ fontFamily: UI, fontSize: 13, color: "#8D303B", margin: "12px 0 0" }}>{saveError}</p>}
    </ProfileSheet>
  );
}

export default function ProfileClipboardDemo({ routeActive = true, startupProfiles }) {
  const { user } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [visitedOwner, setVisitedOwner] = useState(routeActive ? user?.id : null);
  useLayoutEffect(() => {
    if (routeActive) setVisitedOwner(user?.id);
  }, [routeActive, user?.id]);
  if (!routeActive && (!user?.id || visitedOwner !== user.id)) return null;
  if (!user?.id) return <p role="status">Sign in to open your profile.</p>;
  return <ProfileBoard key={JSON.stringify([user.id, attempt])} ownerId={user.id} routeActive={routeActive}
    startupProfiles={attempt === 0 ? startupProfiles : undefined} reset={() => setAttempt(value => value + 1)} />;
}

function ProfileBoard({ ownerId, routeActive, reset, startupProfiles }) {
  const initialProfile = useRef(startupProfiles);
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [preferences, setPreferences] = useState(undefined);
  const hasProfile = !!profile;
  const [loading, setLoading] = useState(true);
  const [boardsRef, showBoardsArt] = useProfileArtwork(routeActive && !loading && !!user);
  const [closingRef, showClosingArt] = useProfileArtwork(routeActive && !loading && !!user);
  const [bloomRef, showBloom] = useProfileArtwork(routeActive && !loading && !!user, "0px");
  const [saving, setSaving] = useState(false);
  const rejectOwner = useCallback(() => setUser(null), []);
  const [saveToast, setSaveToast] = useState(null); // { ok, msg } — visible save confirmation / error
  const timer = useRef(null);
  const flash = (ok, msg) => {
    clearTimeout(timer.current);
    setSaveToast({ ok, msg });
    timer.current = setTimeout(() => setSaveToast(null), 2500);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [showDataExportModal, setShowDataExportModal] = useState(false);
  const [showDataDeleteModal, setShowDataDeleteModal] = useState(false);
  const [showStageModal, setShowStageModal] = useState(false);
  // Quick-edit popup config + the Health & conditions full-screen overlay.
  const [editing, setEditing] = useState(null);
  const [showCond, setShowCond] = useState(false);
  const [failed, setFailed] = useState([]);
  const [retrying, setRetrying] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(false);
  const verifiedActive = routeActive && !needsVerification;
  const writeLock = useRef(false);
  const location = useLocation();
  const navigation = useNavigationType();
  const lastLink = useRef(null);
  const sheetOpener = useRef(null);
  const handleLogout = async () => {
    try {
      // The SDK navigates through the server endpoint that clears session cookies.
      // A second redirect here cancels that request and can leave the session active.
      await base44.auth.logout(window.location.origin);
    } catch {
      flash(false, "Couldn't sign out — please try again.");
    }
  };

  const request = useRef(0);
  const read = useCallback(async account => {
    const current = ++request.current;
    let rows;
    try {
      const startup = initialProfile.current;
      initialProfile.current = undefined;
      const result = await withTimeout(startup?.() || readProfileRows(account.id), 8500, "Profile");
      rows = ownedRows(result, account.id);
      if (result.error || result.failed || result.partial || result.ok === false || result.success === false ||
          new Set(rows.map(row => row.id)).size !== rows.length || rows.some(row =>
            typeof row.id !== "string" || !row.id.trim() || row.error || row.failed || row.partial ||
            row.ok === false || row.success === false)) rows = null;
    } catch {
      rows = null;
    }
    if (current !== request.current) return;
    try {
      await settingsAccount(account.id);
    } catch {
      if (current === request.current) setUser(null);
      return;
    }
    if (current !== request.current) return;
    setProfile(pickProfile(rows));
    setFailed(rows ? [] : ["profile"]);
    setRetrying(false);
    setLoading(false);
  }, []);

  // The tone tile is below the fold. Its preferences must not delay identity,
  // check-ins or the rest of the account. Verify again before applying them.
  useEffect(() => {
    if (!verifiedActive || !showBoardsArt || !hasProfile || preferences !== undefined) return;
    let active = true;
    async function load() {
      let rows;
      try {
        const result = await withTimeout(base44.entities.UserPreferences.filter({ user_id: ownerId }), 8500, "Preferences");
        rows = ownedRows(result, ownerId);
      } catch {
        rows = null;
      }
      if (!active) return;
      try {
        await settingsAccount(ownerId);
        if (!active) return;
        setPreferences(rows?.[0] ?? null);
        if (!rows) setFailed(["preferences"]);
      } catch {
        if (active) rejectOwner();
      }
    }
    load();
    return () => { active = false; };
  }, [verifiedActive, showBoardsArt, hasProfile, preferences, ownerId, rejectOwner]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    (async () => {
      try {
        const account = await settingsAccount(ownerId);
        if (!active || !account?.id) return;
        setUser(account);
        await read(account);
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; request.current++; };
  }, [ownerId, read]);

  const retry = () => {
    if (retrying) return;
    if (failed.includes("preferences")) {
      setFailed([]);
      setPreferences(undefined);
      return;
    }
    setRetrying(true);
    read(user);
  };

  const refreshOnReturn = useRef(false);
  const restoreFocus = useRef(false);
  const restoredAccount = useRef(false);
  useEffect(() => {
    const invalidate = () => { if (!routeActive) refreshOnReturn.current = true; };
    const restored = event => {
      if (event.detail?.owner !== ownerId) return;
      refreshOnReturn.current = true;
      if (routeActive) {
        restoredAccount.current = true;
        setNeedsVerification(true);
      }
    };
    window.addEventListener("femwell:profile-updated", invalidate);
    window.addEventListener("fw_account_resumed", restored);
    return () => {
      window.removeEventListener("femwell:profile-updated", invalidate);
      window.removeEventListener("fw_account_resumed", restored);
    };
  }, [ownerId, routeActive]);
  useLayoutEffect(() => {
    if (routeActive) return;
    restoredAccount.current = false;
    setNeedsVerification(true);
    setShowDataExportModal(false);
    setShowDataDeleteModal(false);
    setShowStageModal(false);
    setEditing(null);
    setShowCond(false);
    if (/^(\/Settings|\/CycleSettings|\/Onboarding)/i.test(location.pathname)) {
      refreshOnReturn.current = true;
    }
  }, [routeActive, location.pathname]);

  useEffect(() => {
    if (!routeActive || !needsVerification || !user || loading) return;
    let active = true;
    const checked = restoredAccount.current ? Promise.resolve() : settingsAccount(ownerId);
    restoredAccount.current = false;
    checked.then(async () => {
      if (!active) return;
      if (refreshOnReturn.current) {
        setPreferences(undefined);
        await read(user);
        if (!active) return;
        refreshOnReturn.current = false;
      }
      restoreFocus.current = true;
      setNeedsVerification(false);
    }).catch(() => {
      if (active) {
        request.current++;
        setUser(null);
      }
    });
    return () => { active = false; };
  }, [routeActive, needsVerification, ownerId, user, loading, read]);

  useEffect(() => {
    if (!verifiedActive || !user || !restoreFocus.current) return;
    restoreFocus.current = false;
    const opener = lastLink.current;
    lastLink.current = null;
    if (navigation !== "POP" || opener?.key !== location.key) return;
    const frame = requestAnimationFrame(() => {
      if (!opener.element?.isConnected || opener.element.closest("[inert]") || document.activeElement !== document.body) return;
      if (opener.center) opener.element.scrollIntoView?.({ block: "center", behavior: "instant" });
      opener.element.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [verifiedActive, location.key, navigation, user]);

  const saveProfilePatch = async (patch, mirror = false) => {
    if (!profile || !user || writeLock.current || profile.user_id !== user.id) return false;
    writeLock.current = true;
    setSaving(true);
    try {
      const saved = await confirmProfileEdit("UserProfile", profile, patch);
      setProfile(saved);
      if (patch.life_stage) window.dispatchEvent(new Event("femwell:profile-updated"));
      if (mirror && preferences && ["gentle", "straight", "minimal"].includes(patch.tone_preference)) {
        const confirmed = await confirmProfileEdit("UserPreferences", preferences, { coach_tone: patch.tone_preference });
        setPreferences(confirmed);
      }
      flash(true, "Saved");
      return true;
    } catch {
      flash(false, "Couldn’t confirm your change. Please try again.");
      return false;
    } finally {
      writeLock.current = false;
      setSaving(false);
    }
  };

  const saveProfileField = (field, value) => saveProfilePatch({ [field]: value });
  const updateTone = tone => saveProfilePatch({ tone_preference: tone }, true);
  const handlePhotoUpload = async event => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !profile || uploadingPhoto) return;
    setUploadingPhoto(true);
    try {
      await settingsAccount(ownerId);
      const { file_url } = await withTimeout(base44.integrations.Core.UploadFile({ file }), 20000, "Photo");
      if (!file_url || !await saveProfileField("avatar_url", file_url)) throw new Error("Photo not saved");
      flash(true, "Photo updated");
    } catch {
      flash(false, "Couldn’t update photo — try again.");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const tones = [
    { id: "warm",         label: "Warm",         desc: "Nurturing and encouraging" },
    { id: "clinical",     label: "Clinical",      desc: "Factual and precise" },
    { id: "motivational", label: "Motivational",  desc: "Energising and positive" },
    { id: "gentle",       label: "Gentle",        desc: "Soft and reassuring" },
    { id: "straight",     label: "Straight talk", desc: "Direct and no-nonsense" },
    { id: "minimal",      label: "Minimal",       desc: "Short, calm, to the point" },
  ];

  const ALL_GOALS = ["calm", "sleep", "energy", "fitness", "nutrition", "hormone_support", "relationships", "confidence", "mindfulness", "cycle_awareness", "stress_reduction", "better_sleep"];

  const currentTone = tones.find((t) => t.id === (profile?.tone_preference || preferences?.coach_tone)) || tones[0];

  const cycleInfo = profile?.last_period_start_date
    ? getCyclePhase(profile.last_period_start_date, profile.cycle_avg_length || 28, profile.period_length || 5)
    : null;

  const daysToNextPeriod = cycleInfo && profile?.cycle_avg_length ? profile.cycle_avg_length - cycleInfo.day + 1 : null;
  if (!loading && !user) return (
    <div className="fw-clean fw-profile" style={{ ...CLEAN_BG, padding: 24 }}>
      <p role="alert">Your profile couldn’t open.</p>
      <button onClick={reset}>Try again</button>
    </div>
  );

  if (loading) return (
    <div className="fw-profile min-h-screen flex items-center justify-center" style={PROFILE_BG}>
      <div className="w-8 h-8 rounded-full border-2 border-t-transparent animate-spin"
           style={{ borderColor: `${T.blush}66`, borderTopColor: T.blush }} />
    </div>
  );

  const stageKey = profile?.life_stage || "none";
  const stage = STAGE_LABEL[stageKey] || STAGE_LABEL.none;
  const fmtBirthday = profile?.birthday
    ? new Date(profile.birthday + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : "Not set";

  // ── quick-edit popup configs (§6.7.6) ──
  const openAssistant = () => setEditing({ title: "Assistant name", kind: "text", value: profile?.ai_assistant_name || "", placeholder: "e.g. Luna, Sage, Guide…", hint: "How you'd like to call your AI guide.", onSave: (v) => saveProfileField("ai_assistant_name", v) });
  const openBirthday  = () => setEditing({ title: "Birthday", kind: "date", value: profile?.birthday || "", hint: "Used for cycle insights and personalisation.", onSave: (v) => saveProfileField("birthday", v) });
  const openCity      = () => setEditing({ title: "Your city", kind: "text", value: profile?.location_city || "", placeholder: "e.g. London, Manchester…", hint: "For local events and recommendations.", onSave: (v) => saveProfileField("location_city", v) });
  const openGoals     = () => setEditing({ title: "Your goals", kind: "chips", value: profile?.goals || [], options: ALL_GOALS.map(g => ({ id: g, label: g.replace(/_/g, " ") })), hint: "What you'd love Femwell to help you move toward.", onSave: (arr) => saveProfileField("goals", arr) });
  const openTone      = () => setEditing({ title: "Guidance tone", kind: "grid", value: profile?.tone_preference || preferences?.coach_tone || "warm", options: tones, hint: "How Jess and your cards should speak to you.", onSave: (id) => updateTone(id) });

  const toggleAnon = () => saveProfileField("anonymous_mode", !profile?.anonymous_mode);

  return (
    <>
    {routeActive && needsVerification && <p role="status" style={{ position: "fixed", inset: "40% 0 auto", textAlign: "center", color: C.ink }}>
      Opening your profile…
    </p>}
    <div className="min-h-screen pb-28 fw-clean fw-profile" inert={verifiedActive ? undefined : ""}
      aria-hidden={!verifiedActive || undefined} onClickCapture={event => {
      const link = event.target.closest("a");
      const button = event.target.closest("button");
      if (button && !event.target.closest("[role=dialog]")) sheetOpener.current = button;
      if (link && /\/(Settings|CycleSettings|Onboarding|SkinHair|Deals|Events)$/i.test(link.pathname)
        && !event.defaultPrevented && event.button === 0
        && !event.metaKey && !event.altKey && !event.shiftKey && !event.ctrlKey) {
        lastLink.current = { key: location.key, element: event.target.closest("[role=dialog]") ? sheetOpener.current : link,
          center: link.hash === "#account-deletion" };
      }
    }} style={{ ...PROFILE_BG, position: "relative", overflowX: "clip", visibility: verifiedActive ? undefined : "hidden" }}>
      <style>{floraKeyframes}{CLEAN_CSS}{PROFILE_CSS}</style>

      {/* save toast */}
      {saveToast && (
        <div role="status" style={{
          position: "fixed", left: "50%", bottom: 90, transform: "translateX(-50%)", zIndex: 140,
          display: "inline-flex", alignItems: "center", gap: 7, padding: "9px 16px", borderRadius: 9999,
          fontSize: 13, fontWeight: 700, color: T.paperHi,
          background: saveToast.ok ? T.ink : "#A84E56", boxShadow: "0 6px 20px rgba(58,44,26,0.28)",
        }}>
          {saveToast.ok ? <Check size={14} /> : <AlertCircle size={14} />} {saveToast.msg}
        </div>
      )}

      <div className="max-w-md mx-auto px-4" style={{ position: "relative", zIndex: 1, paddingTop: 28 }}>
        {/* §6.8 signature top */}
        <ProfileHero
          active={verifiedActive}
          user={user} profile={profile} onPhoto={handlePhotoUpload} uploadingPhoto={uploadingPhoto}
          cycleInfo={cycleInfo} daysToNextPeriod={daysToNextPeriod}
        />
        {failed.length > 0 && <div role="alert" style={{ background: C.surface, padding: 16, borderRadius: 16 }}>
          <p>Couldn’t load your {failed.join(", ")}.</p>
          <button onClick={retry} disabled={retrying}>{retrying ? "Checking…" : "Try again"}</button>
        </div>}
        {profile === null && !failed.includes("profile") && <p>Your profile isn’t set up yet.</p>}
        <ProfileSummary ownerId={ownerId} active={verifiedActive} onInvalid={rejectOwner} />

        {/* Bloomprint — her personal flora identity (signature + earned shelf + disclosure tier) */}
        <div ref={bloomRef} className="fw-profile-bloom" style={{ margin: "0 0 14px", minHeight: 310 }}>
          {showBloom && <Suspense fallback={<p role="status">Opening your Bloomprint…</p>}>
            <ProfileBloomprint ownerId={ownerId} active={verifiedActive} />
          </Suspense>}
        </div>

        {/* PERSONALISE — BOX tiles in a §6.10 clipboard slider (You · Account); each opens a §6.7.6 quick-edit popup */}
        <Hand size={15} color={T.muted} style={{ display: "block", margin: "0 2px 8px" }}>Two cards to tune you — slide between them; tap anything to change it.</Hand>
        <div ref={boardsRef} aria-hidden style={{ height: 0 }} />
        <ClipboardSlider hint="You · Account" accent={T.gold}>
          {/* Board 1 — You */}
          <Clipboard showArt={verifiedActive && showBoardsArt} title="You" sub="who you are · how Femwell speaks to you" accent={T.gold} flower="camellia" idx="cb-you">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <ProfileTile disabled={!profile || saving} full Icon={Moon} label="Your Femwell stage" value={stage.label} sub={stage.hint} accent={T.gold} onClick={() => setShowStageModal(true)} />
              <ProfileTile disabled={!profile || saving} Icon={Sparkles} label="Assistant" value={profile?.ai_assistant_name || "Guide"} accent={T.gold} onClick={openAssistant} />
              <ProfileTile disabled={!profile || saving || preferences === undefined} Icon={Heart} label="Tone" value={failed.includes("preferences") ? "Unavailable" : preferences === undefined ? "Opening…" : currentTone.label} accent={T.crimson} onClick={failed.includes("preferences") ? retry : openTone} />
              <ProfileTile disabled={!profile || saving} Icon={Calendar} label="Birthday" value={fmtBirthday} accent={T.sage} onClick={openBirthday} />
              <ProfileTile disabled={!profile || saving} Icon={MapPin} label="City" value={profile?.location_city || "Not set"} accent={T.blush} onClick={openCity} />
              <ProfileTile disabled={!profile || saving} full Icon={Check} label="Goals" value={(profile?.goals || []).length ? `${(profile?.goals || []).length} set` : "None yet"} sub={(profile?.goals || []).slice(0, 3).map(g => g.replace(/_/g, " ")).join(" · ") || "Tap to choose what matters"} accent={T.gold} onClick={openGoals} />
            </div>
          </Clipboard>

          {/* Board 2 — Account & data */}
          <Clipboard showArt={verifiedActive && showBoardsArt} title="Account" sub="your plan, your privacy, your data" accent={T.sage} flower="rose" idx="cb-acct">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <ProfileTile full Icon={Sparkles} label="Plan" value={profile?.plan ? `${profile.plan} Plan` : "Free Plan"} sub="Tap to see what's in the upgrade" accent={T.gold} onClick={() => navigate(createPageUrl("Upgrade"))} />
              <ProfileTile Icon={Shield} label="Anonymous preference" value={profile?.anonymous_mode ? "Saved" : "Off"} sub="Stored here; not applied to Community or analytics" accent={T.sage} onClick={toggleAnon} disabled={!profile || saving} />
              <ProfileTile Icon={ChevronRight} label="Data export" value="See options" sub="Choose what to download" accent={T.blush} onClick={() => setShowDataExportModal(true)} />
              <ProfileTile full danger Icon={Shield} label="Delete my data" value="Review options" accent={T.crimson} onClick={() => setShowDataDeleteModal(true)} />
            </div>
          </Clipboard>
        </ClipboardSlider>

        {/* SURFACED — clearly-segmented STRIP rows. Halli's note: important things (Settings…) must NOT be
            hidden behind a "more" overlay. They now live as a visible, scannable list; Settings is the first
            row of its own segment. STRIP cards (full-width rows) mixed with the BOX tiles above. */}
        <SegmentHeader active={verifiedActive} title="Settings" sub="everything in plain sight" accent={T.gold} />
        <ProfileStrip Icon={Settings} label="Settings" sub="All app settings & preferences" accent={T.gold} href={createPageUrl("Settings")} />
        <ProfileStrip Icon={Moon} label="Cycle settings" sub={profile?.cycle_avg_length ? `${profile.cycle_avg_length}-day cycle` : "Set up your cycle"} accent={T.crimson} href={createPageUrl("CycleSettings")} />
        <ProfileStrip Icon={Bell} label="Reminders & notifications" sub="Check-in & session alerts" accent={T.gold} href={`${createPageUrl("Settings")}?section=notifications`} />
        <ProfileStrip Icon={Shield} label="Health & conditions" sub="Stage, conditions & flags" accent={T.sage} onClick={() => profile ? setShowCond(true) : retry()} />
        <ProfileStrip Icon={RefreshCw} label="Redo onboarding" sub="Run the setup again" accent={T.muted} href="/Onboarding?mode=redo" />

        <SegmentHeader active={verifiedActive} title="Health &amp; cycle" sub="your body, in your words" accent={T.crimson} />
        <ProfileStrip Icon={Activity} label="Pulse" sub="Weekly summaries & pattern charts" accent="#8E6E8E" href={createPageUrl("Pulse")} />
        <ProfileStrip Icon={Feather} label="Skin & Hair" sub="Phase patterns, breakouts & shedding" accent={T.blush} href={createPageUrl("SkinHair")} />
        <ProfileStrip Icon={Stethoscope} label="Doctor export" sub="A clinician-ready summary of your data" accent={T.sage} href={createPageUrl("DoctorExport")} />
        <ProfileStrip Icon={Heart} label="Pregnancy & Menopause support" sub="Daily tracking, setup & guidance" accent={T.crimson} href={createPageUrl("LifeStageCare")} />
        <ProfileStrip Icon={Users} label="Partner settings" sub="Share what you choose, with whom" accent={T.gold} href={createPageUrl("PartnerSettings")} />

        <SegmentHeader active={verifiedActive} title="Your spaces" sub="rooms, saved things, the good stuff" accent={T.blush} />
        <ProfileStrip Icon={Users} label="Community" sub="Anonymous, 18+ — a room everyone's in" accent={T.blush} href={createPageUrl("Community")} />
        <ProfileStrip Icon={Bookmark} label="Saved" sub="Advice, content & programs you kept" accent={T.gold} href={createPageUrl("Saved")} />
        <ProfileStrip Icon={Mail} label="Sealed letters" sub="Notes to your future self" accent={T.crimson} href={createPageUrl("SealedLetters")} />
        <ProfileStrip Icon={Ticket} label="Deals" sub="Coupon codes & offers" accent={T.gold} href={createPageUrl("Deals")} />
        <ProfileStrip Icon={CalendarDays} label="Events" sub="Free & paid listings near you" accent={T.sage} href={createPageUrl("Events")} />

        <SegmentHeader active={verifiedActive} title="Account" sub="yours, always" accent={T.sage} />
        <ProfileStrip Icon={LogOut} label="Sign out" sub="See you soon" danger onClick={handleLogout} />
        <div style={{ display: "flex", gap: 14, justifyContent: "center", margin: "12px 0 4px", fontFamily: UI, fontSize: 12, fontWeight: 600 }}>
          <Link to="/terms" style={{ color: T.muted, textDecoration: "none" }}>Terms</Link>
          <span style={{ color: T.paperDeep }}>·</span>
          <Link to="/privacy" style={{ color: T.muted, textDecoration: "none" }}>Privacy</Link>
        </div>

        {/* soulful closing — editorial sign-off (one heart lives in the hero; here, just a sprig + a line) */}
        <div style={{ position: "relative", overflow: "hidden", marginTop: 22, padding: "20px 18px 18px", borderRadius: 20, textAlign: "center", background: `linear-gradient(165deg, ${T.paperHi} 0%, ${cwOf("blush").petal}14 100%)`, border: `1px solid ${T.paperDeep}`, boxShadow: "0 4px 18px rgba(58,44,26,0.08)" }}>
          {verifiedActive && showClosingArt && <CardFrame variant="sprig" color={cwOf("blush").petal} size={44} opacity={0.5} />}
          <div ref={closingRef} style={{ position: "relative" }}>
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 6, height: 28 }}>
              {verifiedActive && showClosingArt && <FlowerGlyph variant="camellia" size={28} color={cwOf("blush").petal} color2={cwOf("blush").tip} idx="pf-close" />}
            </div>
            <Hand size={15} color={T.muted} style={{ display: "block", maxWidth: 300, margin: "0 auto", lineHeight: 1.5 }}>This is your corner of Femwell — kept private, shaped by you, here whenever you need it.</Hand>
          </div>
        </div>
      </div>

      {/* ── preserved flows ── */}

      {verifiedActive && showStageModal && profile && (
        <ProfileSheet opener={sheetOpener.current} title="Choose your Femwell stage" busy={saving} onClose={() => setShowStageModal(false)}>
          <FirstLaunchStagePicker profile={profile} editMode
            onApply={value => saveProfileField("life_stage", value)}
            onSaved={() => setShowStageModal(false)}
            onSkip={() => setShowStageModal(false)} />
        </ProfileSheet>
      )}
      {verifiedActive && showCond && profile && (
        <ProfileSheet opener={sheetOpener.current} title="Health & conditions" full busy={saving} onClose={() => setShowCond(false)}>
          <div id="profile-stage-picker">
            <ConditionHealthProfile profile={profile} onApply={saveProfilePatch} />
          </div>
        </ProfileSheet>
      )}

      {/* quick-edit popup */}
      {editing && <ProfileEditPopup cfg={editing} visible={verifiedActive} opener={sheetOpener.current} onClose={() => setEditing(null)} />}

      {/* preserved data export / delete modals */}
      {verifiedActive && <ProfileDataModals
        showExport={showDataExportModal}
        showDelete={showDataDeleteModal}
        onCloseExport={() => setShowDataExportModal(false)}
        onCloseDelete={() => setShowDataDeleteModal(false)}
      />}

    </div>
    </>
  );
}
