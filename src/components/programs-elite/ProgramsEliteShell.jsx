// ProgramsEliteShell — the ELEVATED, FULLY-WIRED Programs page (guided journeys / courses). The Programs
// analogue of PlannerEliteShell / NutritionEliteShell / PulseEliteShell: self-loads real base44 entities on
// mount, keeps EVERY live feature, and routes every CTA to the real ProgramDay/ProgramDetail/Upgrade flow.
//
// Craft elevated ~3 levels: lush flora hero (phase bloom + bouquet + resting butterfly), C.ink script
// headings, the full card language (two stacked horizontal sub-sliders per board + gold hairline divider +
// board ‹ › arrows + colour pills + accent-rim sub-cards), TopChrome (jump-to + calendar), reduced-motion-safe.
//
// REAL DATA (reads, same entities as live ProgramsHub — NO new base44 function):
//   Programs · UserPrograms · ProgramDays · ProgramTasks · Entitlements · UserProfile.
// REAL WRITES (existing UserPrograms entity, confirmed before display): start a journey (enrol) · set a
//   reminder time on an active journey. Everything else navigates to the real ProgramDay / ProgramDetail.
//
// FEATURE PARITY (nothing stripped): Continue active (progress + reminder) · other-active · Featured "start
// here" · For-your-phase recommendations · curated collections (by need) · Browse-all + search + sort ·
// program cards (thumb · meta days/audio/read · tier badge Free/Plus + Lock · progress · enrol/continue) ·
// program-detail popup → day-by-day list (done/today/upcoming) → start/continue/unlock.

import { memo, useState, useEffect, useMemo, useRef, useId } from "react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { withTimeout } from "@/utils/safeEntity";
import {
  Play, Clock, BookOpen, Headphones, Lock, Search, Sparkles, Activity,
  ChevronRight, CalendarDays, Star, Check, X, Bell, Compass, Flame,
} from "lucide-react";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { failedProgramRecord, requireProgramOwner, readProgramRows, programMembership, saveProgramme } from "@/components/programs/programAccess";
import { safeMediaUrl } from "@/lib/workoutMedia";
import { createPageUrl } from "@/utils";
import { SERIF, UI, SCRIPT } from "@/components/journal/Editorial";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_PAGE_CSS, CLEAN_SHADOW, PHASE_CLEAN } from "@/components/brand/cleanTokens";
import { FwFloraHero } from "@/components/brand/PageTop";
import { SummaryCard } from "@/components/brand/Card";
import { ClipboardSlider, Clipboard, CardDeck } from "@/components/brand/ClipboardSlider";
import { RichBloomV2, cwOf, floraKeyframes, Bouquet, Pollinator } from "@/components/brand/flora";
import { getCurrentCyclePhase, phaseLabel } from "@/utils/cyclePhase";
import MonthlyCalendarCard from "@/components/planner/MonthlyCalendarCard";
import DayDetailSheet from "@/components/planner/DayDetailSheet";
import {
  lbl, focusPill, Panel, StackedCard, BoardBody, TopChrome,
  JumpSheet, SliderArrows, makeCalendarOverlay,
} from "@/components/brand/SliderKit";

const CalendarOverlay = makeCalendarOverlay(MonthlyCalendarCard, DayDetailSheet);

const ELITE_MOTION = `
.fw-programmes button, .fw-programmes input { min-height: 44px; }
.fw-programmes :focus-visible { outline: 3px solid ${C.crimson}; outline-offset: 2px; }
.fw-programmes button:disabled { opacity: .65; cursor: wait; }
.fw-programmes .fw-topchrome { min-width: 44px; }
@keyframes fwEliteIn { from { opacity:0; transform: translateY(10px); } to { opacity:1; transform:none; } }
.fw-elite-in { animation: fwEliteIn .5s cubic-bezier(.4,0,.2,1) both; }
.fw-elite-press { transition: transform .12s ease; }
.fw-elite-press:active { transform: scale(.97); }
@media (prefers-reduced-motion: reduce){ .fw-elite-in{ animation:none } .fw-elite-press{ transition:none } }
`;

const PHASE_BLOOM = {
  menstrual: { bloom: "poppy", cw: "crimson", hue: PHASE_CLEAN.menstrual },
  follicular: { bloom: "snowdrop", cw: "sage", hue: PHASE_CLEAN.follicular },
  ovulatory: { bloom: "sunflower", cw: "gold", hue: PHASE_CLEAN.ovulatory },
  luteal: { bloom: "dahlia", cw: "plum", hue: PHASE_CLEAN.luteal },
};
const phaseMeta = (key) => PHASE_BLOOM[key] || PHASE_BLOOM.follicular;
import { canAccessContent } from "@/utils/contentAccess";
const BOARDS = [
  { t: "Continue", sub: "Pick up where you left off" },
  { t: "For you", sub: "Phase picks & collections" },
  { t: "Browse all", sub: "Every journey" },
];
// a flower per program category/need so each thumbnail reads distinct (from the flora library)
const CAT_FLOWER = { sleep: ["violet", "plum"], stress: ["lavender", "plum"], calm: ["lavender", "plum"], pms: ["anemone", "crimson"], cramps: ["anemone", "crimson"], luteal: ["iris", "plum"], hormone: ["cosmos", "sage"], cycle: ["cosmos", "sage"], menopause: ["sunflower", "gold"], postpartum: ["clover", "sage"], recovery: ["clover", "sage"], mobility: ["sunflower", "gold"], energy: ["sunflower", "gold"], movement: ["clover", "sage"] };
function flowerFor(p) {
  const hay = `${p.category || ""} ${p.need_tags || ""} ${(p.goal_tags || []).join(" ")}`.toLowerCase();
  for (const k of Object.keys(CAT_FLOWER)) if (hay.includes(k)) return CAT_FLOWER[k];
  return ["cosmos", "plum"];
}
const COLLECTIONS = [
  { title: "Sleep & calm", tags: ["sleep", "stress", "calm"], cw: "plum", flower: "violet" },
  { title: "Hormone support", tags: ["hormone", "cycle", "menopause"], cw: "gold", flower: "cosmos" },
  { title: "PMS relief", tags: ["pms", "cramps", "luteal"], cw: "crimson", flower: "anemone" },
  { title: "Postpartum reset", tags: ["postpartum", "recovery"], cw: "sage", flower: "clover" },
  { title: "Mobility & energy", tags: ["mobility", "energy", "movement"], cw: "gold", flower: "sunflower" },
];

const inset = { background: C.sunk, border: `1px solid ${C.hair}`, borderRadius: 12, padding: "10px 12px" };
const upgradeUrl = (source) => createPageUrl(`Upgrade?return_to=${encodeURIComponent(source)}`);

async function currentPlan(userId) {
  const rows = await readProgramRows("Entitlements", { user_id: userId });
  if (rows.length > 1) throw new Error("Ambiguous programme access");
  return rows[0]?.plan || "free";
}

export default function ProgramsEliteShell() {
  const ownerId = useAuth().user?.id;
  return <ProgrammeHub key={ownerId} ownerId={ownerId} />;
}

function ProgrammeHub({ ownerId }) {
  const navigate = useNavigate();
  const location = useLocation();
  const source = location.pathname + location.search + location.hash;
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [programs, setPrograms] = useState([]);
  const [ups, setUps] = useState([]);            // UserPrograms (enrolments)
  const [params, setParams] = useSearchParams();
  const [revision, setRevision] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [content, setContent] = useState(null);
  const [summaries, setSummaries] = useState({});
  const [contentRetry, setContentRetry] = useState(0);
  const [action, setAction] = useState(null);
  const pending = useRef(false);
  const sheetOrigin = useRef(null);
  const mounted = useRef(false);
  const [userPlan, setUserPlan] = useState("free");
  // controls
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("recommended");
  const [need, setNeed] = useState(null);
  const linkedKeys = params.getAll("program_key");
  const matches = linkedKeys.length === 1 && linkedKeys[0] ? programs.filter(p => p.program_key === linkedKeys[0]) : [];
  const detail = matches.length === 1 ? matches[0] : null;
  const setDetail = (program) => {
    if (pending.current) return;
    if (program) sheetOrigin.current = document.activeElement;
    setAction(null);
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (program) next.set("program_key", program.program_key);
      else next.delete("program_key");
      return next;
    }, { replace: true, preventScrollReset: true });
  };
  // chrome
  const [jumpOpen, setJumpOpen] = useState(false);
  const [calOpen, setCalOpen] = useState(false);
  const sliderRef = useRef(null);

  useEffect(() => {
    document.body.classList.add("fw-clean-page");
    mounted.current = true;
    return () => {
      mounted.current = false;
      document.body.classList.remove("fw-clean-page");
    };
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError(false);
    setUser(null);
    setUps([]);
    setProfile(null);
    setContent(null);
    setSummaries({});
    setAction(null);
    (async () => {
      try {
        const u = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
        if (!alive) return;
        if (!ownerId || u?.id !== ownerId || failedProgramRecord(u)) throw new Error("Missing account");
        const owner = { user_id: u.id };
        const [progs, memberships, plan, profiles] = await Promise.all([
          readProgramRows("Programs", {}),
          readProgramRows("UserPrograms", owner),
          currentPlan(u.id),
          readProgramRows("UserProfile", owner),
        ]);
        await requireProgramOwner(u.id);
        if (!alive) return;
        const keys = new Set();
        const available = progs.filter(program => program.is_active !== false);
        for (const program of available) {
          if (!program.program_key?.trim() || !program.title?.trim()) throw new Error("Invalid programme");
          if (keys.has(program.program_key)) throw new Error("Duplicate programme");
          keys.add(program.program_key);
          programMembership(memberships, u.id, program);
        }
        setUser(u);
        setPrograms(available);
        setUps(memberships);
        setUserPlan(plan);
        setProfile(profiles[0] || null);
      } catch {
        if (alive) setLoadError(true);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [revision, ownerId]);

  // Fetch only the open journey's days and tasks. A failed read must never look like an empty journey.
  useEffect(() => {
    if (!detail || !user) return;
    let alive = true;
    const key = detail.program_key;
    setContent(null);
    (async () => {
      try {
        const [days, tasks] = await Promise.all([
          readProgramRows("ProgramDays", { program_key: key }, "day_number"),
          readProgramRows("ProgramTasks", { program_key: key }, "order_index"),
        ]);
        await requireProgramOwner(user.id);
        if (!alive) return;
        if (days.some(day => !Number.isSafeInteger(day.day_number) || day.day_number < 1) ||
            new Set(days.map(day => day.day_number)).size !== days.length) {
          throw new Error("Invalid programme days");
        }
        setContent({ key, days });
        setSummaries(previous => ({
          ...previous,
          [key]: {
            sessions: tasks.filter(task => task.content_key).length,
            readUps: tasks.filter(task => task.task_type === "READ").length,
            dayCount: days.length,
          },
        }));
      } catch {
        if (alive) setContent({ key, error: true });
      }
    })();
    return () => { alive = false; };
  }, [detail, user, contentRetry]);

  const phaseKey = useMemo(() => { try { return getCurrentCyclePhase(profile); } catch { return null; } }, [profile]);
  const ph = phaseMeta(phaseKey);
  const gold = C.gold, sage = cwOf("sage").petal, plum = cwOf("plum").petal, crim = C.crimson;

  // ── derived (ported from live ProgramsHub) ──
  const isLocked = (p) => !canAccessContent(p.access_tier, userPlan);
  const upFor = (programId) => ups.find((entry) => entry.program_id === programId);
  const metaOf = (key) => Object.hasOwn(summaries, key) ? summaries[key] : {};
  const totalDays = (p) => metaOf(p.program_key).dayCount || p.duration_days || 0;
  const progressOf = (p, up) => {
    if (up.status === "completed") return 100;
    const total = totalDays(p);
    if (!total) return 0;
    return Math.min(100, Math.round((Math.max((up.current_day || 1) - 1, 0) / total) * 100));
  };

  const activeItems = useMemo(() => ups
    .filter((e) => e.status === "active" || (e.status !== "completed" && e.current_day))
    .map((e) => ({ entry: e, program: programs.find((p) => p.id === e.program_id) }))
    .filter((x) => x.program), [ups, programs]);
  const continueItem = activeItems[0] || null;
  const featured = useMemo(() => programs.find((p) => p.is_featured) || programs[0] || null, [programs]);
  const phaseRecs = useMemo(() => {
    if (!phaseKey) return [];
    return programs.filter((p) => { const tp = p.trigger_phase; if (!tp || tp === "any") return false; return tp.split("/").map((s) => s.trim()).includes(phaseKey); }).slice(0, 6);
  }, [programs, phaseKey]);

  const matchText = (p) => [p.title || "", p.summary || p.description || "", p.need_tags || "", p.category || "", ...(p.goal_tags || []), ...(p.best_for_tags || [])].join(" ").toLowerCase();
  const browse = useMemo(() => {
    let list = programs.slice();
    if (need) list = list.filter((p) => matchText(p).includes(need));
    if (q) list = list.filter((p) => matchText(p).includes(q.toLowerCase()));
    if (sort === "shortest") list = list.sort((a, b) => (totalDays(a) || Infinity) - (totalDays(b) || Infinity));
    else if (sort === "az") list = list.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
    else list = list.sort((a, b) => (b.is_featured ? 1 : 0) - (a.is_featured ? 1 : 0));
    return list;
  }, [programs, q, need, sort, summaries]);

  const save = async (p, time) => {
    if (!user || !p || pending.current || isLocked(p)) return;
    const existing = upFor(p.id);
    if (time && !existing) return;
    pending.current = true;
    setAction({ id: p.id, time, busy: true });
    try {
      const [plan, matches, memberships] = await Promise.all([
        currentPlan(user.id),
        readProgramRows("Programs", { program_key: p.program_key }),
        readProgramRows("UserPrograms", { user_id: user.id, program_id: p.id }),
      ]);
      await requireProgramOwner(user.id);
      if (!mounted.current) return;
      if (matches.length !== 1 || matches[0].is_active === false || matches[0].id !== p.id ||
          matches[0].access_tier !== p.access_tier) {
        throw new Error("Programme changed");
      }
      setUserPlan(plan);
      if (!canAccessContent(p.access_tier, plan)) {
        setAction({ id: p.id, error: "Your plan has changed. Check your access before continuing." });
        return;
      }
      const current = programMembership(memberships, user.id, p);
      if (!time && content?.days?.filter(day => day.day_number === (current?.current_day || 1)).length !== 1) {
        throw new Error("Programme day unavailable");
      }
      if (existing && current?.id !== existing.id) throw new Error("Membership changed");
      const patch = time ? { reminder_time: time } : {
        current_day: 1, status: "active", started_at: new Date().toISOString(),
      };
      const row = current && !time ? current : await saveProgramme(user.id, p, existing, patch);
      if (!mounted.current) return;
      setUps(prev => existing ? prev.map(entry => entry.id === row.id ? row : entry) : [row, ...prev]);
      setAction(null);
      if (!time) {
        const query = new URLSearchParams({ key: p.program_key, day: String(row.current_day || 1), return_to: source });
        navigate(createPageUrl(`ProgramDay?${query}`));
      }
    } catch {
      if (!mounted.current) return;
      try {
        await requireProgramOwner(user.id);
      } catch {
        if (mounted.current) setRevision(n => n + 1);
        return;
      }
      if (mounted.current) setAction({
        id: p.id, time,
        error: time ? "We couldn’t confirm your reminder. Tap the time to try again." : "We couldn’t confirm your programme. Please try again.",
      });
    } finally {
      pending.current = false;
    }
  };

  function jumpTo(i) {
    const wrap = sliderRef.current;
    const track = wrap?.querySelector(".fw-clipboard-track"); if (!track) { setJumpOpen(false); return; }
    const boards = [...track.children].filter((c) => c.offsetWidth > 40);
    const card = boards[i];
    if (card) track.scrollLeft = card.offsetLeft - track.offsetLeft;
    wrap?.scrollIntoView({ behavior: "smooth", block: "start" });
    setJumpOpen(false);
  }

  if (loading || loadError) return (
    <div className="fw-clean fw-programmes" style={{ ...CLEAN_BG, minHeight: "100vh", display: "grid", placeItems: "center" }}>
      <style>{CLEAN_PAGE_CSS}{CLEAN_CSS}{ELITE_MOTION}</style>
      {loading ? <p role="status">Loading your programmes…</p> :
        <div role="alert" style={{ textAlign: "center", padding: 24 }}>
          <p>We couldn’t load your programmes. Please try again.</p>
          <button style={cta} onClick={() => setRevision(n => n + 1)}>Try again</button>
        </div>}
    </div>
  );

  const ctx = { source, isLocked, upFor, metaOf, totalDays, progressOf, navigate, setDetail, save, action, sheetOrigin };

  return (
    <div className="fw-clean fw-programmes" style={{ ...CLEAN_BG, minHeight: "100vh", overflowX: "clip", paddingBottom: "calc(96px + env(safe-area-inset-bottom))" }}>
      <style>{CLEAN_PAGE_CSS}{CLEAN_CSS}{floraKeyframes}{ELITE_MOTION}</style>
      {linkedKeys.length > 0 && !detail && <div role="alert" style={{ textAlign: "center", padding: 20 }}>
        <p>This programme is unavailable.</p>
        <button style={cta} onClick={() => setDetail(null)}>Browse programmes</button>
      </div>}
      <TopChrome onJump={() => setJumpOpen(true)} onCalendar={() => setCalOpen(true)} />

      <div style={{ maxWidth: 430, margin: "0 auto", padding: "16px 16px 0" }} className="fw-elite-in">
        {/* HERO — generic page title (NEVER the user's handle) */}
        <FwFloraHero title="Your programmes" colorway={ph.cw} bloom={ph.bloom} flankL="clover" flankR="chamomile" titleColor={C.ink} creature="butterfly"
          line="Guided programmes. Pick up one you started, or find a new one." />
        <div style={{ display: "flex", justifyContent: "center", marginTop: -6, marginBottom: 2 }}>
          <Bouquet items={[{ form: ph.bloom, colorway: ph.cw }, { form: "fern", colorway: "sage" }, { form: "cosmos", colorway: "plum" }]} size={150} animate idx="prog-bq" />
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, margin: "2px 0 16px" }}>
          <span style={{ width: 9, height: 9, borderRadius: 99, background: ph.hue }} />
          <span style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, color: C.ink }}>{phaseKey ? `${phaseLabel(phaseKey)} week · choose what fits` : "Choose what fits your week"}</span>
        </div>

        <SummaryCard eyebrow="Your programmes" accent={plum} rows={[
          continueItem
            ? { Icon: Play, label: "Active", text: `${continueItem.program.title} — day ${continueItem.entry.current_day || 1}${totalDays(continueItem.program) ? ` of ${totalDays(continueItem.program)}` : ""}`, onClick: () => setDetail(continueItem.program) }
            : { Icon: Play, label: "Active", text: "Nothing in progress. Browse below.", onClick: () => jumpTo(0) },
          { Icon: CalendarDays, label: "For now", text: phaseKey ? `${phaseLabel(phaseKey)} week · choose what fits` : "Pick by what you need this week", onClick: () => jumpTo(1) },
          featured ? { Icon: Star, label: "New", text: `${featured.title} — a good place to start`, onClick: () => setDetail(featured) } : null,
        ].filter(Boolean)} />

        <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
          <button onClick={() => (continueItem ? setDetail(continueItem.program) : jumpTo(0))} className="fw-elite-press" style={focusPill(C.crimson)}><Play size={16} /> {continueItem ? "Continue" : "Choose a programme"}</button>
          <button onClick={() => jumpTo(2)} className="fw-elite-press" style={focusPill(C.ink)}><Search size={16} /> Browse</button>
        </div>

        {/* search governs the Browse board */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12, background: C.surface, border: `1px solid ${C.hair}`, borderRadius: 999, padding: "0 14px" }}>
          <Search size={15} color={C.slate} />
          <input value={q} onChange={(e) => { if (!q) jumpTo(2); setQ(e.target.value); }} aria-label="Search programmes" placeholder="Search programmes — sleep, mood, energy…" style={{ flex: 1, minWidth: 0, border: "none", background: "transparent", fontFamily: UI, fontSize: 16, color: C.ink }} />
          {q && <button onClick={() => setQ("")} aria-label="Clear search" style={{ minWidth: 44, border: "none", background: "transparent", cursor: "pointer", color: C.slate }}><X size={15} /></button>}
        </div>

        <div ref={sliderRef} style={{ marginTop: 16, position: "relative" }}>
          <SliderArrows sliderRef={sliderRef} />
          <ClipboardSlider hint="More programmes →" accent={plum}>

            {/* ── BOARD 1 — CONTINUE ─────────────────────────────────────── */}
            <Clipboard title="Continue" sub="PICK UP WHERE YOU LEFT OFF" accent={plum} flower="violet" idx="cb-cont" titleColor={C.ink}>
              <BoardBody>
                <StackedCard topAccent={plum} bottomAccent={crim}
                  top={[
                    <Panel key="active" label="Your active programme" Icon={Play} accent={plum}><ActiveLens item={continueItem} ctx={ctx} /></Panel>,
                    <Panel key="others" label="Also in progress" Icon={Activity} accent={sage}><OthersLens items={activeItems.slice(1)} ctx={ctx} /></Panel>,
                  ]}
                  bottom={[
                    <Panel key="featured" label="Start here" Icon={Star} accent={crim}><FeaturedLens p={featured} ctx={ctx} /></Panel>,
                    <Panel key="begin" label="A good place to begin" Icon={Sparkles} accent={gold}><BeginLens programs={programs} ctx={ctx} /></Panel>,
                  ]} />
              </BoardBody>
            </Clipboard>

            {/* ── BOARD 2 — FOR YOU ──────────────────────────────────────── */}
            <Clipboard title="For you" sub="PHASE PICKS & COLLECTIONS" accent={gold} flower="iris" idx="cb-foryou" titleColor={C.ink}>
              <BoardBody>
                <StackedCard topAccent={gold} bottomAccent={sage}
                  top={[
                    <Panel key="phase" label={phaseKey ? `For your ${phaseLabel(phaseKey).toLowerCase()} phase` : "For your phase"} Icon={CalendarDays} accent={gold}><PhaseLens recs={phaseRecs} ctx={ctx} /></Panel>,
                  ]}
                  bottom={[
                    <Panel key="collections" label="By what you need" Icon={BookOpen} accent={sage}><CollectionsLens programs={programs} ctx={ctx} matchText={matchText} /></Panel>,
                  ]} />
              </BoardBody>
            </Clipboard>

            {/* ── BOARD 3 — BROWSE ALL ───────────────────────────────────── */}
            <Clipboard title="Browse all" sub="EVERY JOURNEY · TAP TO LOOK INSIDE" accent={sage} flower="cosmos" idx="cb-browse" titleColor={C.ink}>
              <BoardBody>
                <StackedCard topAccent={sage} bottomAccent={plum}
                  top={[
                    <Panel key="browse" label={`Every journey${browse.length ? ` · ${browse.length}` : ""}`} Icon={Search} accent={sage}>
                      <BrowseControls sort={sort} setSort={setSort} need={need} setNeed={setNeed} />
                      <BrowseLens list={browse} q={q} ctx={ctx} />
                    </Panel>,
                  ]}
                  bottom={[
                    <Panel key="your-plan" label="Your plan" Icon={Lock} accent={plum}><PlanLens userPlan={userPlan} navigate={navigate} source={source} /></Panel>,
                  ]} />
              </BoardBody>
            </Clipboard>

          </ClipboardSlider>
        </div>

        <div style={{ display: "grid", placeItems: "center", margin: "18px 0 0" }}><Pollinator kind="butterfly" size={32} color={C.gold} color2={cwOf(ph.cw).tip} pattern="bands" animate idx="prog-close" /></div>
        <p style={{ textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 15, color: C.slate, margin: "6px auto 0", maxWidth: 300, lineHeight: 1.55 }}>A few quiet minutes a day. No streaks to break — pick it up whenever you can.</p>
      </div>

      {detail && <ProgramSheet p={detail} ctx={ctx} onClose={() => setDetail(null)} content={content?.key === detail.program_key ? content : null} onRetry={() => setContentRetry(n => n + 1)} />}
      {jumpOpen && <JumpSheet clean boards={BOARDS} onClose={() => setJumpOpen(false)} onJump={jumpTo} />}
      {calOpen && <CalendarOverlay user={user} profile={profile} onClose={() => setCalOpen(false)} />}
    </div>
  );
}

// ── shared bits ───────────────────────────────────────────────────────────────
function TierBadge({ tier }) {
  if (!canAccessContent(tier, "free")) return <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontFamily: UI, fontSize: 9.5, fontWeight: 800, letterSpacing: ".06em", textTransform: "uppercase", color: C.ink, border: `1px solid ${cwOf("gold").petal}`, borderRadius: 999, padding: "2px 7px" }}><Lock size={9} /> {tier === "pro" ? "Pro" : tier === "plus" ? "Plus" : "Locked"}</span>;
  return <span style={{ fontFamily: UI, fontSize: 9.5, fontWeight: 800, letterSpacing: ".06em", textTransform: "uppercase", color: C.ink, border: `1px solid ${cwOf("sage").petal}`, borderRadius: 999, padding: "2px 7px" }}>Free</span>;
}
const Thumb = memo(function Thumb({ p, size = 88 }) {
  const ref = useRef(null);
  const id = useId();
  const [visible, setVisible] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      rootMargin: "180px",
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  const [fl, cw] = flowerFor(p); const c = cwOf(cw);
  const url = safeMediaUrl(p.cover_thumbnail_url) || safeMediaUrl(p.thumbnail_url);
  return <div ref={ref} aria-hidden style={{ width: size, height: size, borderRadius: 16, flexShrink: 0,
    display: "grid", placeItems: "center", overflow: "hidden", border: `1px solid ${C.hair}`,
    background: `linear-gradient(150deg, ${c.petal}22 0%, ${c.tip}33 100%)` }}>
    {visible && (url
      ? <img src={url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
        width={size} height={size} style={{ objectFit: "cover", height: "100%" }} />
      : <RichBloomV2 form={fl} color={c.petal} color2={c.tip} accent={c.accent}
        size={Math.round(size * 0.72)} idx={`thumb-${id}`} />)}
  </div>;
});
function MetaChips({ p, ctx }) {
  const m = ctx.metaOf(p.program_key);
  const chips = ctx.totalDays(p) ? [[`${ctx.totalDays(p)} days`, Clock]] : [];
  if (m.sessions) chips.push([`${m.sessions} audio`, Headphones]);
  if (m.readUps) chips.push([`${m.readUps} read`, BookOpen]);
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
      {chips.map(([label, Ic]) => <span key={label} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontFamily: UI, fontSize: 10.5, color: C.slate, background: C.surface, border: `1px solid ${C.hair}`, borderRadius: 999, padding: "3px 8px" }}><Ic size={10} /> {label}</span>)}
    </div>
  );
}
// the rich program card (Card.jsx language)
function ProgramCard({ p, ctx, big }) {
  const [, cw] = flowerFor(p); const c = cwOf(cw);
  const up = ctx.upFor(p.id); const locked = ctx.isLocked(p); const pct = up ? ctx.progressOf(p, up) : null;
  return (
    <button onClick={() => ctx.setDetail(p)} aria-label={p.title} className="fw-elite-press" style={{ textAlign: "left", cursor: "pointer", width: "100%", display: "flex", gap: 12, background: C.surface, border: `1px solid ${C.hair}`, borderRadius: 18, padding: 14, boxShadow: CLEAN_SHADOW }}>
      <Thumb p={p} size={big ? 100 : 80} />
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <div style={{ marginBottom: 3 }}><TierBadge tier={p.access_tier} /></div>
        <div style={{ fontFamily: SERIF, fontSize: big ? 19 : 16.5, fontWeight: 700, color: C.ink, lineHeight: 1.2 }}>{p.title}</div>
        <div style={{ fontFamily: SERIF, fontSize: 13.5, color: C.slate, lineHeight: 1.4, marginTop: 2, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{p.summary || p.description || "A gentle guided journey."}</div>
        <MetaChips p={p} ctx={ctx} />
        {pct != null && (
          <div style={{ marginTop: 9 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontFamily: UI, fontSize: 11, marginBottom: 3 }}><span style={{ color: C.ink, fontWeight: 700 }}>Day {up.current_day || 1}{ctx.totalDays(p) ? ` of ${ctx.totalDays(p)}` : ""}</span><span style={{ color: C.slate }}>{pct}%</span></div>
            <div style={{ height: 6, borderRadius: 99, background: C.hair, overflow: "hidden" }}><div style={{ width: `${pct}%`, height: "100%", background: c.petal }} /></div>
          </div>
        )}
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, marginTop: 10, fontFamily: UI, fontSize: 12.5, fontWeight: 700, color: C.ink }}>
          {locked ? <><Lock size={12} /> Unlock with Plus</> : pct != null ? <><Play size={12} /> Continue</> : <><Play size={12} /> Start journey</>}
        </span>
      </div>
    </button>
  );
}
const miniRow = { display: "flex", alignItems: "center", gap: 11, width: "100%", background: C.surface, border: `1px solid ${C.hair}`, borderRadius: 14, padding: "9px 11px", cursor: "pointer" };
function MiniRow({ p, ctx, note }) {
  const up = ctx.upFor(p.id);
  return (
    <button onClick={() => ctx.setDetail(p)} className="fw-elite-press" style={miniRow}>
      <Thumb p={p} size={42} />
      <span style={{ flex: 1, textAlign: "left", minWidth: 0 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ fontFamily: SERIF, fontSize: 14.5, fontWeight: 600, color: C.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.title}</span><TierBadge tier={p.access_tier} /></span>
        <span style={{ fontFamily: UI, fontSize: 11, color: C.slate }}>{note || (up ? `day ${up.current_day || 1}${ctx.totalDays(p) ? ` of ${ctx.totalDays(p)}` : ""}` : ctx.totalDays(p) ? `${ctx.totalDays(p)} days` : "View days")}</span>
      </span>
      <ChevronRight size={16} color={C.slate} />
    </button>
  );
}
function EmptyLens({ Icon = Compass, title, line, cta, onCta }) {
  return (
    <div style={{ ...inset, textAlign: "center", padding: "20px 16px" }}>
      <Icon size={20} color={C.slate} style={{ margin: "0 auto 8px", display: "block" }} />
      <p style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: C.ink, margin: "0 0 3px" }}>{title}</p>
      <p style={{ fontFamily: SERIF, fontSize: 13.5, color: C.slate, margin: 0, lineHeight: 1.5 }}>{line}</p>
      {cta && <button onClick={onCta} className="fw-elite-press" style={{ marginTop: 12, background: C.ink, color: C.surface, border: "none", borderRadius: 12, padding: "10px 16px", fontFamily: UI, fontSize: 13, fontWeight: 700, cursor: "pointer" }}>{cta}</button>}
    </div>
  );
}

// ── lenses ──────────────────────────────────────────────────────────────────
function ReminderChoices({ p, up, ctx }) {
  const action = ctx.action?.id === p.id && ctx.action.time ? ctx.action : null;
  if (ctx.isLocked(p)) return null;
  return (
    <div style={{ marginTop: 11, marginBottom: 14 }}>
      <div style={{ ...inset, display: "flex", alignItems: "center", gap: 9 }}>
        <Bell size={15} color={C.slate} />
        <span role="status" style={{ flex: 1, fontFamily: UI, fontSize: 13, color: C.slate }}>
          {action?.busy ? "Saving your reminder…" : up.reminder_time ? `Reminder set for ${up.reminder_time}` : "Set a daily reminder"}
        </span>
      </div>
      <div role="group" aria-label="Daily reminder time" style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
        {["08:00", "13:00", "20:00", "21:00"].map(time => (
          <button key={time} disabled={ctx.action?.busy} aria-pressed={up.reminder_time === time}
            onClick={() => ctx.save(p, time)} style={{ ...chip(up.reminder_time === time), minWidth: 54 }}>
            {time}
          </button>
        ))}
      </div>
      {action?.error && <p role="alert" style={{ color: C.crimson }}>{action.error}</p>}
    </div>
  );
}

function ActiveLens({ item, ctx }) {
  if (!item) return <EmptyLens Icon={Play} title="No active journey yet" line="Start a journey from “Start here” or Browse, and it lives here so you can pick up any time." />;
  const { program: p, entry: up } = item;
  return (
    <div>
      <ProgramCard p={p} ctx={ctx} big />
      {ctx.action?.id === p.id && !ctx.action.time && ctx.action.error && <p role="alert">{ctx.action.error}</p>}
      <ReminderChoices p={p} up={up} ctx={ctx} />
    </div>
  );
}
function OthersLens({ items, ctx }) {
  if (!items.length) return <EmptyLens Icon={Activity} title="Just the one, for now" line="When you start another journey, it'll appear here so you can switch between them." />;
  return <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>{items.map(({ program: p }) => <MiniRow key={p.id} p={p} ctx={ctx} />)}</div>;
}
function FeaturedLens({ p, ctx }) {
  if (!p) return <EmptyLens Icon={Star} title="No featured journeys yet" line="Featured journeys appear here." />;
  return (<div><ProgramCard p={p} ctx={ctx} big /><p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13.5, color: C.slate, textAlign: "center", margin: "12px 6px 0", lineHeight: 1.5 }}>Hand-picked for where you are — short, kind, and easy to keep.</p></div>);
}
function BeginLens({ programs, ctx }) {
  const picks = programs.filter((p) => canAccessContent(p.access_tier, "free")).slice(0, 4);
  if (!picks.length) return <EmptyLens Icon={Sparkles} title="A gentle start" line="Free journeys to begin with appear here." />;
  return <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>{picks.map((p) => <MiniRow key={p.id} p={p} ctx={ctx} note={ctx.totalDays(p) ? `${ctx.totalDays(p)} days · free` : "Free"} />)}</div>;
}
function PhaseLens({ recs, ctx }) {
  if (!recs.length) return <EmptyLens Icon={CalendarDays} title="Log your cycle for phase picks" line="Once your period is logged in Today → Track, we suggest journeys that suit the week you're in." cta="Open Today" onCta={() => ctx.navigate(createPageUrl("Today"))} />;
  return <CardDeck accent={cwOf("gold").petal}>{recs.map((p) => <ProgramCard key={p.id} p={p} ctx={ctx} />)}</CardDeck>;
}
function CollectionsLens({ programs, ctx, matchText }) {
  const cols = COLLECTIONS.map((col) => ({ ...col, items: programs.filter((p) => col.tags.some((t) => matchText(p).includes(t))).slice(0, 4) })).filter((c) => c.items.length);
  if (!cols.length) return <EmptyLens Icon={BookOpen} title="No collections yet" line="Curated shelves by what you need — sleep, hormones, PMS, postpartum — appear here." />;
  return (
    <CardDeck accent={cwOf("sage").petal}>
      {cols.map((col) => { return (
        <div key={col.title} style={{ ...inset }}>
          <div style={{ fontFamily: SCRIPT, fontSize: 22, color: C.ink, marginBottom: 8 }}>{col.title}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{col.items.map((p) => <MiniRow key={p.id} p={p} ctx={ctx} />)}</div>
        </div>
      ); })}
    </CardDeck>
  );
}
function BrowseControls({ sort, setSort, need, setNeed }) {
  const NEEDS = [["sleep", "Sleep"], ["stress", "Stress"], ["pms", "PMS"], ["mobility", "Mobility"], ["menopause", "Menopause"], ["postpartum", "Postpartum"]];
  const SORTS = [["recommended", "Recommended"], ["shortest", "Shortest"], ["az", "A–Z"]];
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 6 }}>
        <button aria-pressed={need === null} onClick={() => setNeed(null)} style={chip(need === null)}>All</button>
        {NEEDS.map(([id, l]) => <button key={id} aria-pressed={need === id} onClick={() => setNeed(need === id ? null : id)} style={chip(need === id)}>{l}</button>)}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <span style={{ ...lbl }}>Sort</span>
        {SORTS.map(([id, l]) => <button key={id} aria-pressed={sort === id} onClick={() => setSort(id)} style={{ cursor: "pointer", fontFamily: UI, fontSize: 11.5, fontWeight: 700, padding: "6px 11px", borderRadius: 999, border: `1px solid ${sort === id ? C.ink : C.hair}`, background: sort === id ? C.ink : "transparent", color: sort === id ? C.surface : C.slate }}>{l}</button>)}
      </div>
    </div>
  );
}
const chip = (on) => ({ flexShrink: 0, cursor: "pointer", fontFamily: UI, fontSize: 13, fontWeight: 700, padding: "6px 12px", borderRadius: 999, border: "none", background: on ? C.ink : C.hair, color: on ? C.surface : C.ink });
function BrowseLens({ list, q, ctx }) {
  if (!list.length) return <EmptyLens Icon={Search} title={q ? `Nothing matches “${q}”` : "No journeys yet"} line={q ? "Try “sleep”, “mood” or “energy”." : "Journeys appear here as they're published."} />;
  return <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>{list.map((p) => <MiniRow key={p.id} p={p} ctx={ctx} />)}</div>;
}
function PlanLens({ userPlan, navigate, source }) {
  const plus = canAccessContent("plus", userPlan);
  return (
    <div>
      <div style={{ ...inset, display: "flex", alignItems: "center", gap: 10 }}>
        {plus ? <Star size={18} color={cwOf("gold").petal} /> : <Lock size={18} color={C.slate} />}
        <div><div style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 700, color: C.ink, textTransform: "capitalize" }}>{userPlan} plan</div><div style={{ fontFamily: UI, fontSize: 11.5, color: C.slate }}>{plus ? "Your plan includes Plus journeys." : "Free journeys are open; Plus unlocks the rest."}</div></div>
      </div>
      {!plus && <button onClick={() => navigate(upgradeUrl(source))} className="fw-elite-press" style={{ marginTop: 10, width: "100%", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, background: C.ink, color: C.surface, border: "none", borderRadius: 12, padding: "12px 16px", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: "pointer" }}><Flame size={15} /> See Plus</button>}
    </div>
  );
}

// ── PROGRAM DETAIL SHEET → the day-by-day list (done/today/upcoming) → start/continue/unlock ──
function ProgramSheet({ p, ctx, onClose, content, onRetry }) {
  const [, cw] = flowerFor(p); const c = cwOf(cw);
  const up = ctx.upFor(p.id); const locked = ctx.isLocked(p);
  const curDay = up?.current_day || 0; const pct = up ? ctx.progressOf(p, up) : null;
  const total = ctx.totalDays(p);
  const dayRows = content?.days || [];
  const available = dayRows.filter(day => day.day_number === (curDay || 1)).length === 1;
  const action = ctx.action?.id === p.id ? ctx.action : null;
  const onCta = () => {
    if (locked) ctx.navigate(upgradeUrl(ctx.source));
    else ctx.save(p);
  };
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay style={scrim} />
        <Dialog.Content aria-describedby={undefined} className="fw-sheet-safe fw-clean fw-programmes"
          onCloseAutoFocus={event => {
            const origin = ctx.sheetOrigin.current;
            if (origin?.isConnected) {
              event.preventDefault();
              origin.focus({ preventScroll: true });
            }
            ctx.sheetOrigin.current = null;
          }}
          style={{ ...sheetStyle, borderTop: `3px solid ${c.petal}` }}>
        <div style={grab} />
        <div style={{ display: "flex", gap: 12, marginBottom: 6 }}>
          <Thumb p={p} size={72} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ marginBottom: 3 }}><TierBadge tier={p.access_tier} /></div>
            <Dialog.Title style={{ fontFamily: SCRIPT, fontSize: 25, color: C.ink, lineHeight: 1.2, margin: 0, overflowWrap: "anywhere" }}>{p.title}</Dialog.Title>
            <div style={{ fontFamily: SERIF, fontSize: 14, color: C.slate, marginTop: 3 }}>{total ? `${total} days` : ""}{ctx.metaOf(p.program_key).sessions ? " · audio" : ""}</div>
          </div>
          <Dialog.Close disabled={action?.busy} aria-label="Close programme" style={iconX}><X size={20} /></Dialog.Close>
        </div>
        <p style={{ fontFamily: SERIF, fontSize: 15.5, color: C.slate, lineHeight: 1.55, margin: "8px 0 12px" }}>{p.summary || p.description || "A few quiet minutes each day. No streaks to break. Pick it up whenever you can."}</p>
        {pct != null && (
          <div style={{ marginBottom: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontFamily: UI, fontSize: 11.5, marginBottom: 3 }}><span style={{ color: C.ink, fontWeight: 700 }}>Day {curDay || 1}{total ? ` of ${total}` : ""}</span><span style={{ color: C.slate }}>{pct}%</span></div>
            <div style={{ height: 7, borderRadius: 99, background: C.hair, overflow: "hidden" }}><div style={{ width: `${pct}%`, height: "100%", background: c.petal }} /></div>
          </div>
        )}
        {up && <ReminderChoices p={p} up={up} ctx={ctx} />}
        <div style={{ fontFamily: UI, fontSize: 11, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", color: C.slate, marginBottom: 7 }}>The days</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 14 }}>
          {!content && <p role="status">Loading days…</p>}
          {content?.error && <div role="alert">
            <p>We couldn’t load these days. Please try again.</p>
            <button onClick={onRetry} style={cta}>Try again</button>
          </div>}
          {content?.days && !available && <p role="status">This day is unavailable at the moment.</p>}
          {dayRows.slice(0, 10).map((d) => { const dn = d.day_number; const done = curDay && dn < curDay; const cur = curDay === dn; return (
            <div key={dn} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 11px", borderRadius: 10, background: cur ? `${c.petal}1a` : C.surface, border: `1px solid ${cur ? c.petal : C.hair}` }}>
              <span style={{ width: 22, height: 22, borderRadius: 99, background: done ? c.petal : "transparent", border: done ? "none" : `1px solid ${C.hair}`, display: "grid", placeItems: "center", fontFamily: UI, fontSize: 11, fontWeight: 700, color: done ? "#fff" : C.slate }}>{done ? <Check size={12} color="#fff" /> : dn}</span>
              <span style={{ flex: 1, fontFamily: SERIF, fontSize: 14, color: C.ink }}>Day {dn}{d.title ? ` · ${d.title}` : ""}</span>
              {cur && <span style={{ fontFamily: UI, fontSize: 10.5, fontWeight: 700, color: C.ink }}>TODAY</span>}
            </div>
          ); })}
          {dayRows.length > 10 && <p style={{ fontFamily: UI, fontSize: 11.5, color: C.slate, textAlign: "center", margin: "2px 0 0" }}>+ {dayRows.length - 10} more days</p>}
        </div>
        {action?.error && !action.time && <p role="alert" style={{ color: C.crimson }}>{action.error}</p>}
        {action?.busy && !action.time && <p role="status">Checking your programme…</p>}
        <button onClick={onCta} disabled={action?.busy || (!locked && !available)} className="fw-elite-press" style={cta}>
          {locked ? <><Lock size={16} /> Unlock with Plus</> : up ? <><Play size={16} /> Continue — day {curDay || 1}</> : <><Play size={16} /> Start this journey</>}
        </button>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const scrim = { position: "fixed", inset: 0, zIndex: 9999, background: "rgba(25,21,16,0.42)" };
const sheetStyle = { boxSizing: "border-box", position: "fixed", bottom: 0, left: "50%", transform: "translateX(-50%)", zIndex: 10000, width: "100%", maxWidth: 520, background: C.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, boxShadow: CLEAN_SHADOW, padding: "16px 18px 20px", maxHeight: "84dvh", overflowY: "auto" };
const grab = { width: 38, height: 4, borderRadius: 99, background: C.hair, margin: "0 auto 14px" };
const iconX = { minWidth: 44, background: "transparent", border: "none", cursor: "pointer", color: C.slate, alignSelf: "flex-start" };
const cta = { background: C.ink, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%", color: "#fff", border: "none", borderRadius: 12, padding: "14px 16px", fontFamily: UI, fontSize: 15, fontWeight: 700, cursor: "pointer" };
