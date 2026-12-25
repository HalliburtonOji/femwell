// SkyFocus — THE HOROSCOPE AS ONE COMPOSED PAGE (not a stack) in the clean language.
//
// Halli 2026-09-22: the old surface was "a bunch of read this and that — no direction, no proper
// function, no arrangement." So it is composed as EIGHT MOVEMENTS with a jump strip, each with a
// job and a real action, at FULL parity with the original 18-element HoroscopeTab:
//   I    Tonight  — masthead: headline · state · ONE CTA · share                        [1, 18]
//   II   Today    — the reading + energy/mood + a sound for today + notice, then CARRY IT
//                   WITH YOU (reflect · discuss · ask Jess) and mark-as-read → the Garden [3, 17]
//   III  You      — the chart triad (tap to unfold) · goddess bench · red & white moon  [2, 5, 7]
//   IV   Tides    — the cycle × moon dial in the ONE framed feature card                [4]
//   V    Year     — profections · the Saturn-return letter · the 12-cycle diary + right now [6, 10]
//   VI   Ask      — ask the sky (persisted) · compatibility (drum, bars, copy-link, glossary) [8, 9]
//   VII  Atelier  — the letter (locked/unlocked) + the paid shelf                       [14, 15]
//   VIII Your way — quiet mode · soft sky · the science footer · the privacy line   [11, 12, 13]
//   (16 JessAstraBanner rides the ?from=jess arrival, rendered at the top when present.)
// No flower hero inside the surface — the page's ONE header is the section still above it.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { firstSentences, FocusedText } from "./FocusedLifestyleSheet";
import { createPortal } from "react-dom";
import { Moon, Sun, Sunrise, Sparkles, Music2, Pencil, ChevronDown, Check, PenLine, MessageCircle } from "lucide-react";
import { getSunSign, getSunDegree, getRulingPlanet, getElement, getModality, getMoonPhase } from "@/utils/astrology";
import { getSignIcon } from "@/lib/astrology/glyphs";
import { useBirthChart } from "@/components/horoscope/hooks/useBirthChart";
import useProfections from "@/components/horoscope/hooks/useProfections";
import useAsteroids from "@/components/horoscope/hooks/useAsteroids";
import { ASTEROID_NAMES, ASTEROID_ARCHETYPES } from "@/lib/astrology/asteroids";
import BirthDataSheet from "@/components/horoscope/BirthDataSheet";
import { base44 } from "@/api/base44Client";
import JessAstraBanner from "@/components/horoscope/JessAstraBanner";
import ShareButton from "@/components/share/ShareButton";
import { recordProgress, hasReadLocally } from "@/components/community/readingActivity";
import { createPageUrl } from "@/utils";
import { SERIF, UI, SCRIPT } from "@/components/journal/Editorial";
import { C, PHASE_CLEAN } from "@/components/brand/cleanTokens";
import { Eyebrow, Title, Body, Card, Summary, Cta, Quiet, Foot, Leaf, Fleuron, Tag, Sep } from "@/components/brand/cleanKit";
import { YearMovement, RedWhiteMoon, AskTheSky, Compatibility, Atelier, YourWay } from "@/components/lifestyle-elite/sky/SkyMovements";
import { CELESTIAL_CSS, MoonDisc, MoonLesson } from "@/components/lifestyle-elite/sky/CelestialSky";
import SkyMeaning from "@/components/lifestyle-elite/sky/SkyMeaning";
import ObservedSkyDiary from "@/components/lifestyle-elite/sky/ObservedSkyDiary";
import DailySkyLesson, { PrivateSkyNotes } from "@/components/lifestyle-elite/sky/DailySkyLesson";
import { AtelierIncident } from "./AtelierHeader";
import useSkyCompletion from "./sky/useSkyCompletion";
import { skyReadingKey } from "./sky/skyCompletion";
import useSelectedSkyChart from "./sky/useSelectedSkyChart";
import { skyParagraphs } from "./sky/skySourceContracts";
import useCurrentSkyDay from "./sky/useCurrentSkyDay";
import { CalmTaskDialog } from "./CalmLifestyle";

const cap = (s) => (s ? String(s).charAt(0).toUpperCase() + String(s).slice(1) : s);
const clean = (s) => String(s || "").replace(/<[^>]+>/g, "").replace(/\*(.+?)\*/g, "$1").replace(/\s+/g, " ").trim();
const paras = (s) => String(s || "").replace(/<[^>]+>/g, "").split(/\n\n+/).map((p) => p.trim()).filter(Boolean);

const SIGN_TRAITS = { Aries: "first in, fully lit", Taurus: "slow, sensual, durable", Gemini: "curious, two-minded", Cancer: "soft shell, sharp memory", Leo: "warm, sovereign", Virgo: "patterns, ratios, repair", Libra: "measured, warm", Scorpio: "deep water, no shallows", Sagittarius: "long view, far reach", Capricorn: "slow ladder, real climb", Aquarius: "considered, independent", Pisces: "tender, intuitive" };
const MOON_SIGN_PLAYLIST = { aries: "37i9dQZF1DX2DC3Q7JOmYe", taurus: "37i9dQZF1DXbCgDGG5xQtb", gemini: "37i9dQZF1DWWVULl5wUsL9", cancer: "37i9dQZF1DWTwnEm1IYyoj", leo: "37i9dQZF1DX7cvHpkIJFt2", virgo: "37i9dQZF1DX6PdsVYbP4rI", libra: "37i9dQZF1DXco4NYQOMLiT", scorpio: "37i9dQZF1DX0YZgrwmizcR", sagittarius: "37i9dQZF1DX4VvfRBFClxm", capricorn: "37i9dQZF1DWZeKCadgRdKQ", aquarius: "37i9dQZF1DX4dyzvuaRJ0n", pisces: "37i9dQZF1DX6uhsAfngvaD" };
const ORB = { ceres: "#B06B5E", pallas: "#B0964F", juno: "#BE7767", vesta: "#6E7A58", chiron: "#A3803A", lilith: "#557D78" };

function deriveChart(astro, up) {
  const birthday = astro?.birth_date || up?.birthday || up?.date_of_birth || null;
  const sun = astro?.sun_sign || getSunSign(birthday);
  return { birthday, sun, sunDegree: birthday ? getSunDegree(birthday) : null, sunRuler: sun ? getRulingPlanet(sun) : null, element: sun ? getElement(sun) : null, modality: sun ? getModality(sun) : null, moonSign: astro?.moon_sign || null, risingSign: astro?.rising_sign || null, hasBirthTime: !!astro?.birth_time, place: astro?.birth_place || null, name: up?.preferred_name || up?.first_name || "" };
}
function derivePhaseInfo(up) {
  if (!up?.last_period_start_date) return { phase: null, day: null };
  const last = new Date(up.last_period_start_date); const len = up.cycle_avg_length || 28;
  const diff = Math.floor((Date.now() - last.getTime()) / 86400000);
  const day = ((diff % len) + len) % len + 1; const pl = up.period_length || 5;
  const phase = day <= pl ? "menstrual" : day <= 13 ? "follicular" : day <= 16 ? "ovulatory" : "luteal";
  return { phase, day, len };
}
const phaseCw = (p) => (p === "menstrual" ? "crimson" : p === "ovulatory" ? "gold" : p === "luteal" ? "plum" : "sage");

// ── the jump strip — she always knows where she is (the CLAUDE.md multi-layer switcher) ────────
const MOVEMENTS = [
  { id: "today", label: "Today" }, { id: "you", label: "You" }, { id: "tides", label: "Tides" },
  { id: "year", label: "Year" }, { id: "ask", label: "Ask" }, { id: "atelier", label: "Atelier" }, { id: "yours", label: "Yours" },
];
function JumpStrip({ refs }) {
  return (
    <div className="fw-sky-jump" style={{ display: "flex", gap: 6, overflowX: "auto", padding: "2px 0 4px" }}>
      <style>{`.fw-sky-jump{scrollbar-width:none}.fw-sky-jump::-webkit-scrollbar{display:none}`}</style>
      {MOVEMENTS.map((m) => (
        <button key={m.id} onClick={() => refs.current[m.id]?.scrollIntoView({ behavior: "smooth", block: "start" })} className="fw-elite-press"
          style={{ flex: "0 0 auto", fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: ".04em", color: C.slate, background: C.surface, border: `1px solid ${C.hair}`, borderRadius: 999, padding: "7px 13px", cursor: "pointer", whiteSpace: "nowrap" }}>{m.label}</button>
      ))}
    </div>
  );
}
const Movement = ({ id, refs, children, focusable = false, className }) => (
  <section className={className} ref={(el) => { refs.current[id] = el; }} tabIndex={focusable ? -1 : undefined} style={{ scrollMarginTop: focusable ? 70 : 14 }}>{children}</section>
);

// ── the chart triad — three hairline columns; tap one to unfold its reading ─────────────────────
function TriadColumn({ world = false, Icon, label, sign, trait, desc, locked, onUnlock, first, celestial = false, expanded = false, onToggle, inline = false }) {
  const [localOpen, setOpen] = useState(false);
  const panelId = React.useId();
  const open = celestial ? expanded : localOpen;
  const SignIcon = !locked && sign ? getSignIcon(sign) : Icon;
  return (
    <div className={world ? "fw-world-triad-column" : undefined} style={{ flex: 1, minWidth: 0, padding: "4px 6px", borderLeft: first ? "none" : `1px solid ${C.hair}` }}>
      <button disabled={world && !locked && !desc} onClick={() => { if (locked) return onUnlock && onUnlock(); if (desc) { if (celestial) onToggle?.(); else setOpen((v) => !v); } }} className="fw-elite-press" aria-expanded={open} aria-controls={inline && desc ? panelId : undefined}
        style={{ width: "100%", textAlign: "center", cursor: (desc || locked) ? "pointer" : "default", background: "transparent", border: "none", padding: 0 }}>
        <div className={celestial ? "sky-triad-icon" : undefined} style={{ display: "flex", justifyContent: "center", lineHeight: 1 }}><SignIcon size={26} color={locked ? C.faint : C.ink} strokeWidth={1.4} /></div>
        <div style={{ fontFamily: UI, fontSize: 12, fontWeight: inline ? 700 : 800, letterSpacing: ".12em", textTransform: "uppercase", color: C.faint, marginTop: 9 }}>{label}</div>
        <div style={{ fontFamily: SERIF, fontSize: 18, fontWeight: 600, color: C.ink, marginTop: 2 }}>{locked ? "—" : (sign || "—")}</div>
        {!locked && trait ? <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13, color: C.slate, marginTop: 3, lineHeight: 1.3 }}>{trait}</div> : null}
        {locked ? <div style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: C.gold, marginTop: 6 }}>+ add birth time</div>
          : desc ? <ChevronDown size={13} color={C.faint} style={{ marginTop: 6, transform: open ? "rotate(180deg)" : "none", transition: "transform .2s" }} /> : null}
        {inline && !locked && <span className="fw-calm-chart-cue">{desc ? open ? "Close reading" : `Read my ${label.toLowerCase()}` : "Reading still arriving"}</span>}
      </button>
      {celestial && <p style={{font:`500 13px/1.4 ${UI}`,color:C.ink,textAlign:"center",margin:"10px 0 0"}}>{{Sun:"Your sense of self",Moon:"Your inner weather",Rising:"How you meet the world"}[label]}</p>}
      {inline && desc && <div id={panelId} className="fw-calm-chart-reading" hidden={!open}>{skyParagraphs(desc).map((text,index)=><p key={index}>{text}</p>)}</div>}
      {!celestial && open && desc ? <p style={{ fontFamily: SERIF, fontSize: 14.5, fontWeight: 500, color: C.ink, lineHeight: 1.55, margin: "10px 2px 0", textAlign: "left" }}>{clean(desc)}</p> : null}
    </div>
  );
}

// ── the composite cycle × moon dial ────────────────────────────────────────────────────────────
function CycleMoonDial({ moon, cyclePhase, cycleDay, cycleLen = 28, body,complete=false, calmLayout=false }) {
  const lunarPos = moon?.position != null ? Math.min(0.999, Math.max(0, moon.position)) : (moon?.illumination != null ? (moon.waxing ? moon.illumination / 200 : 0.5 + (100 - moon.illumination) / 200) : 0);
  const cyclePos = cycleDay ? Math.min(0.999, Math.max(0, (cycleDay - 1) / cycleLen)) : 0;
  const oR = 56, iR = 41, oC = 2 * Math.PI * oR, iC = 2 * Math.PI * iR;
  const stroke = PHASE_CLEAN[cyclePhase] || "#7E6A8E";
  return (
    <div className="fw-sky-tide-instrument" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 20, flexWrap: "wrap" }}>
      <svg className="fw-sky-tide-dial" viewBox="0 0 130 130" style={{ width: 126, height: 126, flexShrink: 0 }} aria-hidden="true">
        <circle cx="65" cy="65" r={oR} fill="none" stroke="#E6EBE3" strokeWidth="3.5" />
        <circle cx="65" cy="65" r={oR} fill="none" stroke={C.ink} strokeWidth="3.5" strokeDasharray={`${oC * lunarPos} ${oC}`} strokeLinecap="round" transform="rotate(-90 65 65)" opacity="0.9" />
        <g transform={`rotate(${lunarPos * 360} 65 65)`}><circle cx="65" cy={65 - oR} r="4" fill={C.ink} /></g>
        <circle cx="65" cy="65" r={iR} fill="none" stroke="#E6EBE3" strokeWidth="3.5" />
        <circle cx="65" cy="65" r={iR} fill="none" stroke={stroke} strokeWidth="3.5" strokeDasharray={`${iC * cyclePos} ${iC}`} strokeLinecap="round" transform="rotate(-90 65 65)" />
        <g transform={`rotate(${cyclePos * 360} 65 65)`}><circle cx="65" cy={65 - iR} r="4" fill={stroke} /></g>
        {calmLayout ? <g transform="translate(43 43)"><MoonDisc position={moon?.position || 0} size={44}/></g> : <><text x="65" y="60" textAnchor="middle" style={{ fontFamily: UI, fontSize: 7.5, fontWeight: 800, letterSpacing: "1.5px", fill: C.gold }}>TODAY</text><text x="65" y="75" textAnchor="middle" style={{ fontFamily: SERIF, fontSize: 14, fontWeight: 600, fill: C.ink }}>{new Date().toLocaleDateString("en-GB", { weekday: "short", day: "numeric" })}</text></>}
      </svg>
      <div className="fw-sky-tide-legend" style={{ minWidth: 0, fontFamily: UI, fontSize: 12, color: C.slate }}>
        {calmLayout && <time className="fw-sky-tide-date">Today · {new Date().toLocaleDateString("en-GB", { weekday: "short", day: "numeric" })}</time>}
        <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 11 }}><span style={{ width: 8, height: 8, borderRadius: 99, background: C.ink }} /><span><strong style={{ color: C.ink, fontWeight: 700 }}>Lunar</strong> · {moon?.short || moon?.name || "moon"}{moon?.illumination != null ? ` · ${moon.illumination}% lit` : ""}</span></div>
        <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: body ? 8 : 0 }}><span style={{ width: 8, height: 8, borderRadius: 99, background: stroke }} /><span><strong style={{ color: C.ink, fontWeight: 700 }}>Cycle</strong> · {cyclePhase ? `${cap(cyclePhase)}${cycleDay ? ` · Day ${cycleDay}` : ""}` : "add your dates"}</span></div>
        {body ? <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 15, fontWeight: 500, color: C.slate, lineHeight: 1.45, margin: 0, maxWidth: "15em",whiteSpace:complete ? "pre-line" : undefined }}>{complete ? skyParagraphs(body).join("\n\n") : clean(body)}</p> : null}
      </div>
    </div>
  );
}

// ── the goddess bench ──────────────────────────────────────────────────────────────────────────
function GoddessBench({ signs, goddessRead, complete=false }) {
  const [open, setOpen] = useState(null);
  const present = ASTEROID_NAMES.map((n) => ({ n, s: signs?.[n] })).filter((x) => x.s);
  if (!present.length && !goddessRead) return null;
  const active = open ? ASTEROID_ARCHETYPES[open] : null;
  return (
    <Card style={{ marginTop: 14 }}>
      {complete ? <SkyMeaning label="your goddess bench" explanation="Asteroids borrow names from mythology: care, wisdom, commitment and the things you protect. Tap one for its story."><Eyebrow cw="blush">Beside you today</Eyebrow></SkyMeaning> : <Eyebrow cw="blush" align="left">Beside you today</Eyebrow>}
      <Title align="left" size={21}>Your goddess bench</Title>
      {complete && <p className="daily-sky-status">Date-based position estimates · mythological lenses</p>}
      {present.length ? (
        <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: 16, margin: "2px 0 14px" }}>
          {present.map(({ n }) => {
            const c = ORB[n] || "#B06B5E"; const on = open === n;
            return (
              <button key={n} onClick={() => setOpen(on ? null : n)} className="fw-elite-press" aria-expanded={on}
                style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 7, background: "transparent", border: "none", padding: "4px 2px", cursor: "pointer", minWidth: 58 }}>
                <span style={{ width: 34, height: 34, borderRadius: 99, background: `radial-gradient(circle at 32% 28%, ${c}cc, ${c} 62%, ${c}dd)`, boxShadow: on ? `0 0 0 2px ${C.surface}, 0 0 0 3.5px ${c}` : "none", transition: "box-shadow .15s" }} />
                <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: on ? C.ink : C.slate, textAlign: "center", lineHeight: 1.1 }}>{ASTEROID_ARCHETYPES[n]?.role || cap(n)}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      {active ? (
        <div style={{ background: C.sunk, borderRadius: 14, padding: "13px 15px", marginBottom: 12, textAlign: "center" }}>
          <div style={{ fontFamily: SERIF, fontSize: 17, fontWeight: 600, color: C.ink }}>{cap(open)} in {cap(signs?.[open])} · {active.role}</div>
          <p style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 500, color: C.slate, lineHeight: 1.5, margin: "4px 0 0" }}>{clean(active.description)}</p>
        </div>
      ) : null}
      {goddessRead ? <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 16, fontWeight: 500, lineHeight: 1.5, color: C.ink, textAlign: "center", maxWidth: "26em", margin: "0 auto", paddingTop: present.length ? 12 : 0, borderTop: present.length ? `1px solid ${C.hair}` : "none" }}>{clean(goddessRead)}</p> : null}
    </Card>
  );
}

// ── "carry it with you" — reflect · discuss · ask Jess · mark read (the connectivity keystone) ──
function CarryItWithYou({ seed, onMarkRead, read, connectedDemo = false, readDisabled = false, readError = "", calmLayout = false, onNavigate }) {
  const go = (href) => onNavigate ? onNavigate(href) : window.location.assign(href);
  const act = { display: "flex", flexDirection: "column", alignItems: "center", gap: 6, flex: 1, background: "transparent", border: "none", cursor: "pointer", padding: "10px 4px", fontFamily: UI, fontSize: calmLayout ? 14 : 12, fontWeight: 700, color: C.slate };
  const s = encodeURIComponent(String(seed || "").slice(0, 180));
  return (
    <div style={{ marginTop: 16, paddingTop: 12, borderTop: `1px solid ${C.hair}` }}>
      <div style={{ fontFamily: UI, fontSize: calmLayout ? 12 : 11, fontWeight: calmLayout ? 700 : 800, letterSpacing: ".14em", textTransform: "uppercase", color: C.gold, textAlign: "center", marginBottom: 2 }}>Carry it with you</div>
      <div style={{ display: "flex", alignItems: "stretch" }}>
        <button className="fw-elite-press" style={act} onClick={() => go(`${createPageUrl("Journal")}?compose=1&type=horoscope&seed=${s}`)}><PenLine size={16} color={C.ink} strokeWidth={1.7} /> Reflect</button>
        <button className="fw-elite-press" style={act} onClick={() => go(`${createPageUrl("Community")}?room=${connectedDemo ? "lounge" : "the-sky"}&seed=${s}`)}><MessageCircle size={16} color={C.ink} strokeWidth={1.7} /> {connectedDemo ? "Lounge" : "Discuss"}</button>
        <button className="fw-elite-press" style={act} onClick={() => { try { window.dispatchEvent(new CustomEvent("fw_open_assistant", { detail: connectedDemo ? { prompt: `Help me think about this sky reading: ${seed}` } : { seed } })); } catch { go(createPageUrl("Jess")); } }}><Sparkles size={16} color={C.ink} strokeWidth={1.7} /> Ask Jess</button>
        <button className="fw-elite-press" disabled={readDisabled} style={{ ...act, color: read ? "#5F8A6B" : C.slate, opacity: readDisabled ? .5 : 1 }} onClick={onMarkRead}><Check size={16} color={read ? "#5F8A6B" : C.ink} strokeWidth={1.7} /> {read ? "Read" : "Mark read"}</button>
      </div>
      {readError && <p role="alert" style={{fontFamily:UI,fontSize:12,color:C.crimson}}>{readError}</p>}
    </div>
  );
}

export default function SkyFocus(props) {
  return props.artDirection === "sky-worlds" && props.direction === "petal-press" ? <SelectedSkyFocus {...props}/> : <LegacySkyFocus {...props}/>;
}
function SelectedSkyFocus(props) {
  // Main Lifestyle is kept mounted under other routes. Only its accepted
  // arrival may choose a reading or generation policy; /Saved's URL is foreign.
  const params = new URLSearchParams(props.arrivalSearch ?? window.location.search);
  const arrivalPathname = props.arrivalPathname ?? window.location.pathname;
  const chartState = useSelectedSkyChart(props.userProfile, params.has("reading") ? params.get("reading") : null, props.contentRoute === "/Lifestyle" && ["/Lifestyle","/LifestyleElite"].includes(arrivalPathname));
  return <SkyFocusBody {...props} chartState={chartState}/>;
}
function LegacySkyFocus(props) {
  const chartState = useBirthChart(props.userProfile);
  return <SkyFocusBody {...props} chartState={chartState}/>;
}
function SkyFocusBody({ userProfile, chartState, presentMoon, actionRequest, onActionState, onActionHandled, onReadingState, onNavigate, portalChart = false, continuous = false, celestial = false, dailyLessons = false, direction, artDirection, cycleContext, contentRoute, focusedPreview = false, calmLayout = false, routeActive = true }) {
  const world = artDirection === "sky-worlds";
  const complete = world && direction === "petal-press";
  const artful = world || ["marginalia","reading-room"].includes(artDirection);
  const lessonFirst = world && ["workbench","light"].includes(direction);
  const movementClass = name => world ? `fw-world-${name}` : artful ? `fw-atelier-${name}` : undefined;
  const lessonRoute = ["/Lifestyle","/CalmLifestyleDemo","/FocusedLifestyleDemo","/SkyWorldsDemo","/LivingLifestyleDemo","/LivingReadingRoomDemo","/LivingAtelierDemo"].includes(contentRoute) ? contentRoute : world ? "/SkyWorldsDemo" : artDirection === "reading-room" ? "/LivingReadingRoomDemo" : artful ? "/LivingAtelierDemo" : undefined;
  const { user, astro, reading, userProfile: up, loading, generatingReading, setAstro, error:chartError, refresh } = chartState;
  const completion = useSkyCompletion(user, complete);
  const readingKey = skyReadingKey(user?.id, reading?.user_id === user?.id ? reading : null);
  const prof = complete ? up : userProfile || up;
  const chart = useMemo(() => deriveChart(astro, prof), [astro, prof]);
  const derivedCycle = useMemo(() => derivePhaseInfo(prof), [prof]);
  const cyc = artful && cycleContext ? cycleContext : derivedCycle;
  const currentSkyDay=useCurrentSkyDay(!presentMoon);
  const currentMoon=useMemo(()=>getMoonPhase(new Date()),[currentSkyDay]);
  const moon=presentMoon || currentMoon;
  const profections = useProfections(astro, prof);
  const asteroids = useAsteroids(astro, prof);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [markedRead, setMarkedRead] = useState(false);
  const [readError, setReadError] = useState("");
  useEffect(()=>{
    if(!complete || loading || chartState.refreshing || generatingReading || !user?.id || reading?.user_id!==user.id || typeof reading.id!=="string" || !reading.id.trim())return;
    const date=reading.reading_date;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(date || "")))return;
    const parsed=new Date(`${date}T12:00:00Z`);
    if(Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0,10)!==date)return;
    onReadingState?.(reading,user.id);
  },[complete,loading,chartState.refreshing,generatingReading,user?.id,reading,onReadingState]);
  useEffect(() => {
    if (!complete) return;
    setMarkedRead(!!readingKey && hasReadLocally(readingKey, 0)); setReadError("");
  }, [complete, readingKey]);
  const markReading = () => {
    if (!complete) { setMarkedRead(true); recordProgress("your-sky", 0, user?.id); return; }
    if (!readingKey || markedRead) return;
    recordProgress(readingKey, 0, user?.id);
    const saved = hasReadLocally(readingKey, 0);
    setMarkedRead(saved); setReadError(saved ? "" : "Couldn't keep your reading progress on this device.");
  };
  const [triadOpen, setTriadOpen] = useState({});
  const toggleTriad = key => setTriadOpen(previous => ({...previous, [key]: !previous[key]}));
  const refs = useRef({});
  const questionRef = useRef(null);
  const [tool,setTool] = useState(null), [visitedTools,setVisitedTools] = useState({});
  const openTool = name => {setVisitedTools(previous=>({...previous,[name]:true}));setTool(name);};
  useEffect(() => {
    if (calmLayout && !loading && new URLSearchParams(window.location.search).has("compat")) {
      setVisitedTools(previous => ({ ...previous, pairing: true }));
      setTool("pairing");
    }
  }, [calmLayout, loading]);
  const consumedAction = useRef(null);
  useEffect(() => { onActionState?.({ loading: loading || !!chartState.refreshing, hasChart: !!astro, failed: !astro && (!!chartState.chartLoadFailed || !user?.id), signedIn: !!user?.id }); }, [loading, !!chartState.refreshing, !!astro, !!chartState.chartLoadFailed, !!user?.id, onActionState]);
  useEffect(() => {
    if (loading || !actionRequest || consumedAction.current === actionRequest) return;
    consumedAction.current = actionRequest;
    onActionHandled?.(null);
    if(actionRequest.type === "retry") refresh();
    else if(calmLayout && actionRequest.type === "diary") openTool("diary");
    else if(actionRequest.type === "diary") {
      const target=refs.current.diary || refs.current.year;
      target?.focus({preventScroll:true});
      target?.scrollIntoView({block:"start",behavior:"auto"});
    } else if (actionRequest.type === "chart" || (!astro && !(actionRequest.type === "reading" && reading))) setSheetOpen(true);
    else if (actionRequest.type === "reading") {
      refs.current.today?.focus({ preventScroll: true });
      refs.current.today?.scrollIntoView({ block: "start", behavior: "auto" });
    } else if (calmLayout) {
      openTool("ask");
    } else {
      questionRef.current?.focus({ preventScroll: true });
      questionRef.current?.scrollIntoView({ block: "center", behavior: "auto" });
    }
  }, [actionRequest, loading, astro, reading, onActionHandled, calmLayout]);
  // The shell's animated ancestor creates a containing block for fixed children.
  // In the review build the chart sheet must belong to the viewport, not the long page.
  const birthSheet = (initial) => {
    const sheet = <BirthDataSheet open={sheetOpen && routeActive} onClose={() => setSheetOpen(false)} userId={user?.id} initial={initial} userProfile={prof} onSaved={(saved) => { setAstro(saved); setSheetOpen(false); refresh?.(); }} />;
    return portalChart ? createPortal(<div className="fw-clean" style={{ position: "relative", zIndex: 10020, "--cream": C.surface, "--cream-2": C.sunk }}>{sheet}</div>, document.body) : sheet;
  };

  // the 12-cycle sky diary + its "right now" observation (the SkyDiary section's job, rebuilt)
  const diary = useMemo(() => {
    if (!cyc.phase) return null;
    const order = ["menstrual", "follicular", "ovulatory", "luteal"];
    const columns = Array.from({ length: 12 }, (_, i) => ({
      phase: order[(i + order.indexOf(cyc.phase) + 1) % 4],
      length: 0.3 + ((i * 7) % 10) / 14,
      current: i === 11,
      dots: i % 5 === 0 ? [{ label: "a slower stretch" }] : [],
    }));
    const rightNow = reading?.cycle_moon_body
      ? clean(reading.cycle_moon_body)
      : `Your last cycles have run steady, and tonight's moon is ${moon?.name ? moon.name.toLowerCase() : "quiet"} — nothing in the pattern is asking anything of you.`;
    return { columns, rightNow, voidOfCourse: null };
  }, [cyc.phase, reading, moon]);

  if (loading) return <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 17, color: C.slate, textAlign: "center", padding: "28px 0" }}>Reading the sky…</div>;
  const chartFailure = complete && chartError ? <div role="alert" className="fw-sky-load-error"><p>{chartError}</p><Quiet onClick={user?.id ? refresh : () => base44.auth.redirectToLogin(window.location.href)}>{user?.id ? "Try again" : "Sign in"}</Quiet></div> : null;
  const exactUnavailable = complete && chartState.exactReading && !reading;
  const readingDate=reading?.reading_date ? new Date(`${reading.reading_date}T12:00:00`).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:chartState.exactReading ? "numeric" : undefined}) : null;
  const currentSkyUrl = new URL(window.location.href);
  if(contentRoute && lessonRoute===contentRoute)currentSkyUrl.pathname=contentRoute;
  currentSkyUrl.searchParams.delete("reading");currentSkyUrl.searchParams.delete("tab");currentSkyUrl.searchParams.set("section","sky");currentSkyUrl.hash="";
  const exactReadingNote = complete && chartState.exactReading ? <p className="sky-note">{readingDate ? `Saved reading · ${readingDate}. Moon facts, lessons and your chart are current.` : "This link opens a particular saved reading. Your other Sky tools are still here."} <a className="daily-sky-link" href={`${currentSkyUrl.pathname}${currentSkyUrl.search}`} onClick={event=>{if(onNavigate && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button===0){event.preventDefault();onNavigate(`${currentSkyUrl.pathname}${currentSkyUrl.search}`);}}}>Open today’s sky</a></p> : null;

  const diaryTask = calmLayout && visitedTools.diary && <CalmTaskDialog motif="sky" title="Sky diary" open={tool==="diary"} active={routeActive} onClose={()=>setTool(null)}><PrivateSkyNotes userId={user?.id} moon={moon}/><ObservedSkyDiary human={world} userId={user?.id}/></CalmTaskDialog>;
  const pairingTask = calmLayout && visitedTools.pairing && <CalmTaskDialog motif="sky" title="You & someone" open={tool==="pairing"} active={routeActive} onClose={()=>setTool(null)}><Compatibility calmLayout={calmLayout} key={`pairing:${user?.id || "signed-out"}`} complete={complete} human={world} celestial={celestial} userId={user?.id}/></CalmTaskDialog>;
  // ── no chart → the onboarding, in the same language ──
  if (!astro && !(complete && chartState.exactReading && reading)) {
    return (
      <div className={world ? "sky-celestial sky-world-body" : celestial ? "sky-celestial" : undefined} style={{ display: "flex", flexDirection: "column" }}>
        {celestial && <style>{CELESTIAL_CSS}</style>}
        <JessAstraBanner />
        {chartFailure}
        {exactReadingNote}
        {!chartState.chartLoadFailed && user?.id && <Summary Icon={Moon} cw="lavender">{moon?.name ? `The moon is ${moon.name.toLowerCase()}${moon.illumination != null ? `, ${moon.illumination}% lit` : ""} tonight.` : "Tonight’s moon is here for everyone."}</Summary>}
        {!portalChart && !chartState.chartLoadFailed && <section>
          <Eyebrow cw="lavender">Read me the sky</Eyebrow>
          <Title>{celestial ? "Your sky starts with a birthday." : "A daily reading from your own chart"}</Title>
          <Body>{celestial ? "Add your birth date and the personal part can begin." : "Add your birth date to begin your own reading."}</Body>
          <Body size={16} style={{ color: C.slate }}>{celestial ? "Time and place add detail. Don't know the time? Leave it blank; rising and houses need it, and your Moon sign may be uncertain." : "Your birth date is all we need to begin. Birth time and place are optional; they unlock your moon and rising. We never track your location."}</Body>
          <div style={{ marginTop: 6 }}><Cta filled Icon={Sparkles} onClick={() => setSheetOpen(true)}>Set up your sky</Cta></div>
        </section>}
        {dailyLessons ? <><DailySkyLesson calmLayout={calmLayout} human={world} userId={user?.id} moon={moon} direction={direction} previewRoute={lessonRoute}/>{!calmLayout && <PrivateSkyNotes userId={user?.id} moon={moon}/>}</> : celestial && <MoonLesson moon={moon} />}
        {complete && (calmLayout ? <button className="fw-focused-button" onClick={()=>openTool("diary")}>Sky diary</button> : <div id="sky-observed-diary" tabIndex={-1} ref={el=>{refs.current.diary=el;}} style={{scrollMarginTop:70}}><ObservedSkyDiary human userId={user?.id}/></div>)}
        {diaryTask}{pairingTask}
        {birthSheet(null)}
      </div>
    );
  }

  const headline = clean(reading?.headline) || (exactUnavailable ? "This reading isn’t here." : celestial ? "A moment under the same moon." : `A steady day. The moon is ${moon?.waxing ? "climbing" : "releasing"}.`);
  const weather = focusedPreview ? [firstSentences(reading?.narrative)].filter(Boolean) : complete ? skyParagraphs(reading?.narrative) : celestial ? paras(reading?.narrative) : paras(reading?.narrative).slice(0, 3);
  const energy = reading?.weather_energy || null;
  const mood = reading?.weather_mood ? clean(reading.weather_mood) : null;
  const playlist = chart.moonSign ? MOON_SIGN_PLAYLIST[String(chart.moonSign).toLowerCase()] : null;
  const notice = reading?.pressure_title || reading?.trouble_title ? { t: clean(reading.pressure_title || reading.trouble_title), b: clean(reading.pressure_body || reading.trouble_body) } : null;
  const shareArtifact = { kind: "horoscope", source: "horoscope", line: headline, footer: complete && readingDate ? `Sky · ${readingDate}` : "Today's sky", url: "https://femwells.com", shareText: complete && readingDate ? `My sky reading · ${readingDate}, from FemWell.` : "Today's sky, from FemWell." };
  const stateBits = [cyc.phase ? `${cap(cyc.phase)}${cyc.day ? ` · Day ${cyc.day}` : ""}` : null, moon?.name ? cap(moon.name) : null, chart.sun ? `${cap(chart.sun)} sun` : null].filter(Boolean);
  const lead = weather.length ? weather[0].match(/^(.+?[.!?])(\s+|$)([\s\S]*)$/) : null;
  const cw = phaseCw(cyc.phase);

  return (
    <div className={world ? "sky-celestial sky-world-body" : celestial ? "sky-celestial" : undefined} style={{ display: "flex", flexDirection: "column" }}>
      {celestial && <style>{CELESTIAL_CSS}</style>}
      <JessAstraBanner />
      {chartFailure}
      {exactReadingNote}
      {complete && chartState.newDay && <p className="daily-sky-status">A new day is here. Your open reading stays put. <button className="daily-sky-link" type="button" disabled={chartState.refreshing} onClick={refresh}>{chartState.refreshing ? "Checking…" : "Check today’s sky"}</button></p>}
      {complete && chartState.refreshing && !chartState.newDay && <p role="status" className="daily-sky-status">Checking your sky…</p>}
      {chartState.canRequestReading && !reading && !chartState.newDay && (
        <div style={{ marginBottom: 16 }}>
          <p className="sky-note">Astra uses your chart to write this reading with AI.</p>
          <button type="button" className="fw-focused-button" disabled={chartState.refreshing || generatingReading}
            onClick={chartState.requestReading}>
            {generatingReading ? "Preparing your reading…" : "Request today’s reading"}
          </button>
        </div>
      )}

      {/* I · TONIGHT — the masthead (the page's ONE header sits above this) */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Eyebrow cw="lavender" align="left">{artful && reading?.reading_date ? `Your sky · ${new Date(`${reading.reading_date}T12:00:00`).toLocaleDateString("en-GB",{day:"numeric",month:"short"})}` : "Your sky today"}</Eyebrow>
          <h2 style={{ fontFamily: SERIF, fontWeight: 600, fontSize: 30, lineHeight: 1.1, letterSpacing: -0.4, color: C.ink, margin: "0 0 10px", textShadow: "none" }}>{headline}</h2>
        </div>
        <fieldset disabled={exactUnavailable} style={{border:0,padding:0,margin:0,minWidth:0}}><ShareButton iconOnly label={complete && readingDate ? `Share your sky reading from ${readingDate}` : "Share today's sky"} artifact={shareArtifact} /></fieldset>
      </div>
      <div hidden={calmLayout} style={{ display: calmLayout ? "none" : "flex", alignItems: "center", flexWrap: "wrap", gap: "6px 12px", fontFamily: UI, fontSize: 12, fontWeight: 600, color: C.slate, letterSpacing: ".04em", margin: "0 0 14px" }}>
        {stateBits.map((b, i) => (<React.Fragment key={b}>{i ? <span style={{ width: 3, height: 3, borderRadius: 99, background: C.goldHair }} /> : null}<span>{b}</span></React.Fragment>))}
        {generatingReading ? <span style={{ fontStyle: "italic", color: C.faint }}>reading the sky…</span> : null}
      </div>
      {!continuous && <><Cta Icon={Pencil} onClick={() => setSheetOpen(true)}>Edit your chart</Cta>
      <div style={{ marginTop: 14 }}><JumpStrip refs={refs} /></div></>}

      {artful ? <div className={world ? "fw-world-rule" : "fw-atelier-rule"} aria-hidden="true"/> : <Leaf my={14} />}

      {lessonFirst && <DailySkyLesson calmLayout={calmLayout} human userId={user?.id} moon={moon} direction={direction} previewRoute={lessonRoute}/>}
      {/* II · TODAY — the reading, and what to do with it */}
      <Movement id="today" refs={refs} focusable={continuous} className={world ? "sky-reading fw-world-reading" : artful ? "sky-reading fw-atelier-reading" : celestial ? "sky-reading" : undefined}>
        <Eyebrow cw="crimson">{world ? "Astra, for you" : "Today's weather"}</Eyebrow>
        {weather.length ? (
          <>
            <Body size={18}>{focusedPreview ? <FocusedText text={weather[0]}/> : lead ? <><span style={{ fontStyle: artful ? "normal" : "italic", color: artful ? C.ink : C.crimson }}>{lead[1]}</span> {lead[3]}</> : weather[0]}</Body>
            {weather.slice(1).map((p, i) => <Body key={i} size={18}>{p}</Body>)}
          </>
        ) : <Body size={18}>{celestial ? "Your reading isn't available yet. Your chart and the moon notes are still here to explore." : `A steady ${chart.sun || "quiet"} day — begin the thing you've been thinking about.`}</Body>}
        <div style={{ fontFamily: SCRIPT, fontSize: 30, color: C.gold, textAlign: "right", lineHeight: 1, margin: "-2px 4px 0" }}>Astra</div>
        {(energy || mood || playlist) ? (
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 9, margin: "12px 0 0" }}>
            {energy ? <Tag>Energy · {energy}</Tag> : null}
            {energy && (mood || playlist) ? <Sep /> : null}
            {mood ? <Tag>{mood}</Tag> : null}
            {mood && playlist ? <Sep /> : null}
            {playlist ? <a href={`https://open.spotify.com/playlist/${playlist}`} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 5, textDecoration: "none", fontFamily: UI, fontSize: 12, fontWeight: 700, color: "#5F8A6B" }}><Music2 size={12} /> A sound for today</a> : null}
          </div>
        ) : null}
        {notice && !dailyLessons ? (
          <div style={{ margin: "16px auto 0", maxWidth: "30em", textAlign: "center", paddingTop: 14, borderTop: `1px solid ${C.hair}` }}>
            <div style={{ fontFamily: UI, fontSize: 11, fontWeight: 800, letterSpacing: ".16em", textTransform: "uppercase", color: C.gold, marginBottom: 5 }}>Notice · watch for</div>
            {notice.t ? <div style={{ fontFamily: SERIF, fontSize: 17, fontWeight: 600, color: C.ink, lineHeight: 1.35 }}>{notice.t}</div> : null}
            {notice.b ? <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 16, fontWeight: 500, color: C.ink, lineHeight: 1.5, margin: "3px 0 0" }}>{notice.b}</p> : null}
          </div>
        ) : null}
        {dailyLessons && !focusedPreview && <div className={world ? "fw-world-weather-notes" : artful ? "fw-atelier-weather-notes" : undefined}>{[["Power",reading?.power_title,reading?.power_body],["Pressure",reading?.pressure_title,reading?.pressure_body],["Trouble",reading?.trouble_title,reading?.trouble_body]].map(([label,title,body])=>title || body ? <div key={label} className={world ? `fw-world-weather-entry fw-world-weather-entry--${label.toLowerCase()}` : artful ? `fw-atelier-weather-entry fw-atelier-weather-entry--${label.toLowerCase()}` : undefined} style={artful ? undefined : {borderTop:`1px solid ${C.hair}`,padding:"14px 0 0",marginTop:14}}>{artful ? <span className={world ? "fw-world-note-label" : "fw-atelier-note-label"}>{label}</span> : <Eyebrow cw="gold" align="left">{label}</Eyebrow>}{title && <Title align="left" size={26}>{clean(title)}</Title>}{body && (complete ? skyParagraphs(body).map((text,i)=><Body key={i}>{text}</Body>) : <Body>{clean(body)}</Body>)}</div> : null)}</div>}
        {focusedPreview && reading && <details className="fw-focused-depth"><summary>Read the whole reading</summary><div className="fw-focused-prose">{skyParagraphs(reading.narrative).map((line,i)=><p key={i}><FocusedText text={line}/></p>)}{[[reading.power_title,reading.power_body],[reading.pressure_title,reading.pressure_body],[reading.trouble_title,reading.trouble_body]].filter(([title,body])=>title || body).map(([title,body],i)=><section key={i}><h3><FocusedText text={title}/></h3><p><FocusedText text={body}/></p></section>)}</div></details>}
        <fieldset disabled={exactUnavailable} style={{border:0,padding:0,margin:0,minWidth:0}}><CarryItWithYou calmLayout={calmLayout} connectedDemo={dailyLessons} seed={headline} read={markedRead} onMarkRead={markReading} readDisabled={complete && (!readingKey || markedRead)} readError={readError} onNavigate={onNavigate} /></fieldset>
      </Movement>

      {artful && !world && <AtelierIncident/>}
      {dailyLessons && !lessonFirst && <DailySkyLesson calmLayout={calmLayout} human={world} userId={user?.id} moon={moon} direction={direction} previewRoute={lessonRoute}/>}

      {!artful && <Fleuron my={24} />}

      {/* III · YOU — chart · goddess bench · red & white moon */}
      <Movement id="you" refs={refs} className={movementClass("identity")}>
        {celestial && !calmLayout ? <SkyMeaning label="your chart" explanation={world ? "In astrology, Sun is your sense of self, Moon your inner weather, and rising how you meet the world. Tap a sign to read yours." : "In astrology, Sun speaks to identity, Moon to your inner world, and rising to how you meet life. Tap a symbol for its reading; these are reflective lenses, not a verdict."}><Eyebrow cw="gold" style={{margin:0}}>Your chart</Eyebrow></SkyMeaning> : <Eyebrow cw="gold">Your chart</Eyebrow>}
        {calmLayout ? <h3 className="fw-calm-signature">Sun, moon &amp; rising</h3> : <Title>Sun, moon &amp; rising</Title>}
        {calmLayout && <p className="fw-calm-chart-intro">In astrology, Sun is your sense of self, Moon your inner weather, and rising how you meet the world. <strong>Tap a sign to read yours.</strong></p>}
        {celestial && !calmLayout && <p className="sky-note" style={{textAlign:"center"}}>{world ? "Your centre. Your inner weather. Your hello." : "Three lenses, one very unrepeatable you. In astrology, each has a different part to play."}</p>}
        <div className={world ? "fw-world-triad" : undefined} style={{ display: "flex", alignItems: "stretch" }}>
          <TriadColumn inline={calmLayout} world={world} celestial={celestial} expanded={!!triadOpen.sun} onToggle={()=>toggleTriad("sun")} first Icon={Sun} label="Sun" sign={chart.sun ? cap(chart.sun) : null} trait={SIGN_TRAITS[cap(chart.sun)]} desc={reading?.triad_sun_desc} />
          <TriadColumn inline={calmLayout} world={world} celestial={celestial} expanded={!!triadOpen.moon} onToggle={()=>toggleTriad("moon")} Icon={Moon} label="Moon" sign={chart.moonSign ? cap(chart.moonSign) : null} trait={SIGN_TRAITS[cap(chart.moonSign)]} desc={reading?.triad_moon_desc} locked={!chart.moonSign} onUnlock={() => setSheetOpen(true)} />
          <TriadColumn inline={calmLayout} world={world} celestial={celestial} expanded={!!triadOpen.rising} onToggle={()=>toggleTriad("rising")} Icon={Sunrise} label="Rising" sign={chart.risingSign ? cap(chart.risingSign) : null} trait={SIGN_TRAITS[cap(chart.risingSign)]} desc={reading?.triad_rising_desc} locked={!chart.risingSign} onUnlock={() => setSheetOpen(true)} />
        </div>
        {celestial && !calmLayout && [["sun","Sun",reading?.triad_sun_desc],["moon","Moon",reading?.triad_moon_desc],["rising","Rising",reading?.triad_rising_desc]].map(([key,label,description]) => triadOpen[key] && description ? <div key={key} style={{padding:"16px 0",borderBottom:`1px solid ${C.hair}`}}><p className="sky-kicker">{label} · your reading</p>{(complete ? skyParagraphs(description) : [clean(description)]).map((text,i)=><p key={i} className="sky-note" style={{margin:i ? "10px 0 0" : 0}}>{text}</p>)}</div> : null)}
        <div style={{ fontFamily: UI, fontSize: 11, letterSpacing: ".06em", color: C.faint, textAlign: "center", marginTop: 14 }}>{[chart.element, chart.modality, chart.sunRuler ? `ruled by ${chart.sunRuler}` : null].filter(Boolean).join(" · ")}</div>
        {calmLayout ? <details className="fw-calm-depth"><summary>Mythology & your lunar pattern</summary><GoddessBench complete={complete} signs={asteroids} goddessRead={reading?.goddess_read}/><RedWhiteMoon celestial={celestial} complete={complete} rw={complete ? completion.rw : null} loading={completion.loading} error={completion.cycleError} onRetry={completion.retry}/></details> : <><GoddessBench complete={complete} signs={asteroids} goddessRead={reading?.goddess_read}/><RedWhiteMoon celestial={celestial} complete={complete} rw={complete ? completion.rw : null} loading={completion.loading} error={completion.cycleError} onRetry={completion.retry}/></>}
      </Movement>

      {!artful && <Fleuron my={24} />}

      {/* IV · YOUR TIDES — the dial in the ONE framed feature card */}
      <Movement id="tides" refs={refs} className={movementClass("tides")}>
        <Card framed={!calmLayout} wash={calmLayout ? null : cw} className={calmLayout ? "fw-calm-tides-card" : undefined}>
          {celestial ? <SkyMeaning label="your two tides" explanation={world ? "One ring follows the Moon; the other follows your logged cycle. Side by side, each keeping its own time." : "The outer ring follows the lunar phase; the inner ring uses your logged cycle dates. Side by side does not mean one causes the other—bodies keep their own time."}><Eyebrow cw={cw} style={{margin:0}}>Cycle × moon</Eyebrow></SkyMeaning> : <Eyebrow cw={cw}>Cycle × moon</Eyebrow>}
          {calmLayout ? <><h3 className="fw-calm-signature">Your two tides</h3><p className="fw-calm-tides-intro">Moon and cycle, each keeping its own time.</p></> : <Title>Your two tides</Title>}
          <CycleMoonDial calmLayout={calmLayout} complete={complete} moon={moon} cyclePhase={cyc.phase} cycleDay={cyc.day} cycleLen={cyc.len || 28} body={calmLayout ? null : reading?.cycle_moon_body} />
          {calmLayout && reading?.cycle_moon_body && <details className="fw-calm-depth fw-calm-tides-reading"><summary><span className="fw-calm-depth-closed">Read my tides</span><span className="fw-calm-depth-open">Close my tides</span><ChevronDown size={18} aria-hidden="true"/></summary><div className="fw-calm-tides-prose">{skyParagraphs(reading.cycle_moon_body).map((text,i)=><Body key={i}>{text}</Body>)}</div></details>}
          {celestial && !dailyLessons && <MoonLesson moon={moon} />}
          {!cyc.phase ? <Quiet onClick={() => onNavigate ? onNavigate(createPageUrl("Health")) : window.location.assign(createPageUrl("Health"))}>Add your dates to see both tides ›</Quiet> : null}
        </Card>
      </Movement>

      {!artful && <Fleuron my={24} />}

      {/* V · YOUR YEAR — profections · Saturn letter · the sky diary */}
      {artful && !world && <AtelierIncident kind="growth"/>}
      <Movement id="year" refs={refs} className={calmLayout ? undefined : movementClass("year")}>{calmLayout ? <details className="fw-calm-depth"><summary>Your year{profections?.profection?.house ? ` · House ${profections.profection.house}` : ""}</summary><YearMovement complete={complete} celestial={celestial} profections={profections} diary={celestial ? null : diary}/></details> : <><YearMovement complete={complete} celestial={celestial} profections={profections} diary={celestial ? null : diary}/>{celestial && <div id="sky-observed-diary" tabIndex={-1} ref={el=>{refs.current.diary=el;}} style={{scrollMarginTop:70}}><ObservedSkyDiary human={world} userId={user?.id}/></div>}{dailyLessons && <PrivateSkyNotes userId={user?.id} moon={moon}/>}</>}</Movement>

      {!artful && <Fleuron my={24} />}

      {/* VI · ASK & CONNECT — ask the sky · compatibility */}
      {!calmLayout && <Movement id="ask" refs={refs} className={movementClass("ask")}>
        <Eyebrow cw="lavender">Ask &amp; connect</Eyebrow>
        <Title>{world ? "What’s on your mind?" : "Put a question to it"}</Title>
        <AskTheSky calmLayout={calmLayout} key={`ask:${complete ? user?.id || "signed-out" : "legacy"}`} complete={complete} human={world} celestial={celestial} userId={user?.id} inputRef={questionRef} />
        <Compatibility calmLayout={calmLayout} key={`pairing:${complete ? user?.id || "signed-out" : "legacy"}`} complete={complete} human={world} celestial={celestial} userId={user?.id} />
      </Movement>}

      {!artful && <Fleuron my={24} />}

      {/* VII · THE ATELIER — the letter + the shelf */}
      {!calmLayout && <Movement id="atelier" refs={refs} className={movementClass("atelier")}><Atelier complete={complete} celestial={celestial} userId={user?.id} hasAtelier={complete ? completion.unlocked : !!user?.has_atelier} letter={complete ? completion.letter : null} loading={completion.loading} error={completion.letterError} onRetry={completion.retry} /></Movement>}

      {!artful && <Fleuron my={24} />}

      {/* VIII · YOUR SKY, YOUR WAY — quiet mode · science · privacy */}
      {!calmLayout && <Movement id="yours" refs={refs} className={movementClass("way")}><YourWay key={complete ? user?.id || "signed-out" : "legacy"} complete={complete} celestial={celestial} userId={user?.id} /></Movement>}

      {calmLayout && <><div className="fw-calm-sky-tools" aria-label="Sky tools">
        <button onClick={()=>openTool("diary")}><span>Sky diary<small>Earlier skies &amp; your own words</small></span><PenLine size={16}/></button>
        <button onClick={()=>openTool("pairing")}><span>You &amp; someone<small>A birthday, a new angle</small></span><Sparkles size={16}/></button>
        <button onClick={()=>openTool("ask")}><span>Ask the sky<small>Your questions &amp; answers</small></span><MessageCircle size={16}/></button>
        <button onClick={()=>openTool("letter")}><span>Letters &amp; atelier<small>{completion.letter ? "Your monthly letter" : "Monthly letters & longer readings"}</small></span><Pencil size={16}/></button>
        <button onClick={()=>openTool("settings")}><span>Sky settings<small>Your preferences &amp; the science</small></span><Moon size={16}/></button>
      </div>
      {diaryTask}
      {visitedTools.ask && <CalmTaskDialog motif="sky" title="Ask the sky" open={tool==="ask"} active={routeActive} onClose={()=>setTool(null)}><AskTheSky calmLayout={calmLayout} key={`ask:${user?.id || "signed-out"}`} complete={complete} human={world} celestial={celestial} userId={user?.id} inputRef={questionRef}/></CalmTaskDialog>}
      {pairingTask}
      {visitedTools.letter && <CalmTaskDialog motif="sky" title="Letters & atelier" open={tool==="letter"} active={routeActive} onClose={()=>setTool(null)}><Atelier complete={complete} celestial={celestial} userId={user?.id} hasAtelier={complete ? completion.unlocked : !!user?.has_atelier} letter={complete ? completion.letter : null} loading={completion.loading} error={completion.letterError} onRetry={completion.retry}/></CalmTaskDialog>}
      {visitedTools.settings && <CalmTaskDialog motif="sky" title="Sky settings" open={tool==="settings"} active={routeActive} onClose={()=>setTool(null)}><YourWay key={user?.id || "signed-out"} complete={complete} celestial={celestial} userId={user?.id}/></CalmTaskDialog>}
      </>}

      <Foot>{complete ? "Folklore, your chart and your own judgement." : "Held lightly — folklore and your own chart, never fate or a score."}</Foot>
      {birthSheet(astro)}
    </div>
  );
}
