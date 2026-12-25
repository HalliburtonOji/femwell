import GardenArt, { useGardenReveal } from "@/components/garden-elite/GardenArt";
import { useAuth } from "@/lib/AuthContext";
// GardenEliteShell — the ELEVATED, FULLY-WIRED /Garden (the flora showcase + the
// Nurture Companion's home). Elite analogue of Pulse/Programs/Nutrition/Lifestyle:
// self-loads real entities, oxblood script headings, lush flora (lifecycle · 64-species
// · omen creature), the full card language (ClipboardSlider → StackedCard top/bottom
// sub-sliders + gold hairline + board ‹ › arrows), TopChrome (jump-to + calendar),
// reduced-motion-safe motion. HERO TITLE generic ("Your garden") — never the handle.
//
// NOTHING STRIPPED: the real <NurtureGarden/> (companion + its CompanionState · what's
// feeding it · leave-a-line · rename · reshape · share · accumulating chapters · rare
// blooms / milestones · garden-of-gardens) and <GardenGrowth/> (goals · bucket-list ·
// tiny missions watering the garden) render verbatim below the signature spine.
//
// REAL writes (existing entities — NO new base44 function):
//   • Tend the companion → tendCompanion() → CompanionState (optimistic localStorage +
//     entity persist; cross-device source of truth).
//   • Almanac "press to your journal" → JournalEntries.create (the live journal path).
// One-line revert: pages.config "Garden" → Garden.
import { useState, useRef, useCallback, useMemo, memo, lazy, Suspense } from "react";
import { saveGardenRecord } from "./gardenRecords";
import { C, CLEAN_BG, CLEAN_CSS } from "@/components/brand/cleanTokens";
import { useCycleDay } from "@/hooks/useCycleDay";
import GardenSheet from "./GardenSheet";
import useGardenIdentity from "./useGardenIdentity";
import { Sparkles, Sprout, Leaf, Feather, BookOpen, Share2, Flower2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import {
  T, SERIF, UI, Eyebrow, Heart as InkHeart, Hand, EditorialFooter, useEditorialFonts,
} from "@/components/journal/Editorial";
import { FwFloraHero } from "@/components/brand/PageTop";
import { SummaryCard } from "@/components/brand/Card";
import { ClipboardSlider, Clipboard } from "@/components/brand/ClipboardSlider";
import { cwOf, floraKeyframes, Bouquet, Pollinator, FlowerGlyph } from "@/components/brand/flora";
import { LifecycleStage, SpeciesBloom } from "@/components/brand/floraLibrary";
import { OXBLOOD, subCard, focusPill, Panel, StackedCard, BoardBody, TopChrome, JumpSheet, SliderArrows } from "@/components/brand/SliderKit";
import { tendedToday } from "@/components/nurture/companion";
import NurtureGarden from "@/components/nurture/NurtureGarden";
import BloomprintCard from "@/components/nurture/BloomprintCard";
const GardenGrowth = lazy(() => import("@/components/growth/GrowthLive").then(module => ({ default: module.GardenGrowth })));
// THE OMEN ENGINE (§10.2–10.5, AGREED canon) — makes the almanac board signal-driven + real.
import { useOmen } from "@/components/brand/OmenAlmanac";
import { buildOmenSignals } from "@/components/brand/floraOmen";


const ELITE_MOTION = `
.fw-elite-in{animation:fwEliteIn .5s ease-out both}
@keyframes fwEliteIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
.fw-elite-press{transition:transform .12s ease}.fw-elite-press:active{transform:scale(0.97)}
@media (prefers-reduced-motion:reduce){.fw-elite-in{animation:none}.fw-elite-press{transition:none}}
`;

// JumpSheet (SliderKit) reads b.t / b.sub — board OBJECTS, not bare strings.
const BOARDS = [
  { t: "This season", sub: "Explore the stages" },
  { t: "Your species", sub: "Your 64-flower garden" },
  { t: "The almanac", sub: "Today's omen, hope-only" },
];
const LIFECYCLE = [
  { stage: "bud", label: "Bud", meaning: "Becoming. A new chapter, a goal just set, the follicular rise — furled, full of what's coming." },
  { stage: "bloom", label: "Bloom", meaning: "Open. Peak and expression — ovulation, a win, a day you felt like yourself." },
  { stage: "seed (hip)", label: "Seed", meaning: "Harvest. The rose hip — integrating, finishing, letting a lesson set. The luteal turn inward." },
  { stage: "rest (cane)", label: "Rest", meaning: "Restoration — a bud on old wood. Winter, not death: menstruation, postpartum, a chosen pause. Nothing is lost." },
];
const stageByPhase = { menstrual: "rest (cane)", follicular: "bud", ovulatory: "bloom", luteal: "seed (hip)" };
const BOUQUET = ["rose", "sunflower", "hibiscus", "iris", "lily", "peony", "dahlia", "foxglove", "daisy", "lavender"];

export default function GardenEliteShell() {
  const { user, isAuthenticated } = useAuth();
  if (!isAuthenticated || !user?.id) return <p role="status">Sign in to open your garden.</p>;
  return <GardenSession key={user.id} ownerId={user.id} />;
}

function GardenSession({ ownerId }) {
  useEditorialFonts();
  const garden = useGardenIdentity(ownerId);
  const { user, profile, companion, milestones, failed, loading, retry } = garden;
  const uid = user?.id;
  const cycle = useCycleDay(profile);
  const currentStage = Number.isFinite(cycle.cycleDay) && Date.parse(profile.last_period_start_date) <= Date.now()
    ? stageByPhase[cycle.phase] : null;
  const [jumpOpen, setJumpOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [tendOpen, setTendOpen] = useState(false);
  const sliderRef = useRef(null);
  const tender = useRef(null);
  const shareOpener = useRef(null);
  const openTending = useCallback(event => {
    tender.current = event.currentTarget;
    setTendOpen(true);
  }, []);
  const tendedT = uid && tendedToday(uid);
  const sage = cwOf("sage").petal, crim = T.crimson;
  const compName = companion?.name?.trim() || "your companion";
  const milestoneCount = milestones.length;

  function jumpTo(i) {
    const wrap = sliderRef.current;
    const track = wrap?.querySelector(".fw-clipboard-track"); if (!track) { setJumpOpen(false); return; }
    const boards = [...track.children].filter((c) => c.offsetWidth > 40);
    const card = boards[i]; if (card) track.scrollLeft = card.offsetLeft - track.offsetLeft;
    wrap?.scrollIntoView({ behavior: "auto", block: "start" });
    setJumpOpen(false);
  }
  const scrollToGarden = () => document.getElementById("fw-garden-real")?.scrollIntoView({ behavior: "auto", block: "start" });

  const stage = LIFECYCLE.find(item => item.stage === currentStage);
  return (
    <div className="fw-clean fw-garden" style={{ ...CLEAN_BG, minHeight: "100vh", fontFamily: SERIF, color: T.ink, overflowX: "clip", paddingBottom: "calc(110px + env(safe-area-inset-bottom))", position: "relative" }}>
      <style>{floraKeyframes}{ELITE_MOTION}{CLEAN_CSS}{`
        .fw-garden :is(button,input,textarea){min-height:44px}
        .fw-garden :is(button,input,textarea):focus-visible{outline:3px solid #51444e;outline-offset:2px}
        .fw-garden .fw-clipboard-track section{background:#fff;border-color:${C.hair}}
        .fw-garden .fw-clipboard-track button[aria-label]{min-width:44px}
        .fw-garden .fw-clipboard-track [aria-label^="Lens "]{min-width:18px}
        .fw-garden .fw-hero *,.fw-garden .fw-hero{overflow-wrap:anywhere}
        .fw-garden .fw-garden-real {overflow-wrap:anywhere}
        .fw-garden [data-garden-static] *{animation:none!important}
        @media (prefers-reduced-motion:reduce){.fw-garden,.fw-garden *{animation:none!important;transition:none!important}}
      `}</style>
      <TopChrome onJump={() => setJumpOpen(true)} />

      <div style={{ maxWidth: 460, margin: "0 auto", padding: "16px 18px 0", position: "relative" }} className="fw-elite-in">
        {/* SIGNATURE TOP — generic oxblood title, companion at the centre below */}
        <GardenHero />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, margin: "2px 0 16px" }}>
          <Flower2 size={14} color={sage} />
          <span style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, color: T.inkSoft }}>{compName === "your companion" ? "Your living companion" : `${compName} · your companion`}</span>
        </div>

        {failed.length > 0 && <div role="alert" style={{ marginBottom: 12, color: C.ink, font: "500 15px/1.5 system-ui" }}>
          Couldn’t load your {failed.join(", ")}. <button onClick={retry} disabled={loading}>Try again</button>
        </div>}
        <SummaryCard eyebrow="Your garden today" accent={sage} rows={[
          { Icon: Sparkles, label: "This season", text: stage ? `${stage.label} · explore the rhythm of your cycle.` : "Explore the four stages of a flower.", onClick: () => jumpTo(0) },
          { Icon: Sprout, label: "What fed it", text: tendedT ? "Tended today — your care is feeding the garden." : "Your journal, meals, check-ins and plans feed it. Tend it below.", onClick: scrollToGarden },
          { Icon: Leaf, label: "Rare blooms", text: loading ? "Opening your collection…" : failed.includes("companion") ? "Your collection is unavailable." : milestoneCount > 0 ? `${milestoneCount} earned — your kept chapters.` : "Keep tending and rare blooms appear.", onClick: scrollToGarden },
        ]} />

        <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
          <button onClick={openTending} disabled={!uid || loading || failed.includes("companion")} className="fw-elite-press" style={focusPill(crim)}><Feather size={16} /> Tend</button>
          <button onClick={event => { shareOpener.current = event.currentTarget; setShareOpen(true); }} disabled={!uid || loading} className="fw-elite-press" style={focusPill("#51444e")}><Share2 size={16} /> Share</button>
        </div>

        <GardenBoards sliderRef={sliderRef} uid={uid} profile={profile} currentStage={currentStage}
          compName={compName} canTend={!!uid && !loading && !failed.includes("companion")} openTending={openTending} />

        {/* ── PRESERVED: the real live Garden, verbatim — nothing removed ── */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "34px 0 6px" }}>
          <span style={{ flex: 1, height: 1, background: T.paperDeep }} />
          <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: T.muted, textAlign: "center" }}>Your companion and its chapters</span>
          <span style={{ flex: 1, height: 1, background: T.paperDeep }} />
        </div>
        <div id="fw-garden-real" className="fw-garden-real">
          {/* Your Bloomprint — the identity header for your patch (this Garden IS your bloom, up close) */}
          {loading && <p role="status">Opening your garden…</p>}
          {uid && <>
            <GardenFeed key={uid} garden={garden} shareOpen={shareOpen} setShareOpen={setShareOpen} shareOpener={shareOpener} />
          </>}
        </div>

        <div style={{ marginTop: 40 }}><EditorialFooter /></div>
      </div>

      {uid && tendOpen && <TendPopup key={uid} save={garden.saveCompanion} opener={tender} onClose={() => setTendOpen(false)} />}
      {jumpOpen && <JumpSheet clean boards={BOARDS} onClose={() => setJumpOpen(false)} onJump={jumpTo} />}
    </div>
  );
}

// Opening a sheet should leave the off-screen boards and the activity feed alone.
const GardenBoards = memo(function GardenBoards({ sliderRef, uid, profile, currentStage, compName, canTend, openTending }) {
  const navigate = useNavigate();
  const gold = T.gold, sage = cwOf("sage").petal, crim = T.crimson;
  return (
    <div ref={sliderRef} style={{ marginTop: 16, position: "relative" }}>
      <SliderArrows sliderRef={sliderRef} />
      <ClipboardSlider hint="Slide through your garden →" accent={sage}>

        {/* BOARD 1 — THIS SEASON (lifecycle) */}
        <Clipboard title="This season" sub="THE FOUR STAGES OF A FLOWER" accent={crim} flower="poppy" idx="cb-season" titleColor={OXBLOOD}>
          <BoardBody>
            <StackedCard topAccent={crim} bottomAccent={sage}
              top={<SeasonLens currentStage={currentStage} key={currentStage || "none"} />}
              bottom={[
                <Panel key="comp" label="Your companion" accent={sage}>
                  <p style={{ fontFamily: SERIF, fontSize: 15, color: T.ink, lineHeight: 1.55, margin: 0 }}>{compName === "your companion" ? "Your companion grows from your real self-care — the acts are the tending." : `${compName} grows from your real self-care — journalling, meals & water, check-ins, your cycle, your plans. The acts are the tending.`}</p>
                  <button onClick={openTending} disabled={!canTend} className="fw-elite-press" style={{ ...focusPill(crim), marginTop: 12 }}><Feather size={15} /> Leave a line</button>
                </Panel>,
                <Panel key="rest" label="Rest is a stage" accent={sage}>
                  <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 15, color: T.muted, lineHeight: 1.6, margin: 0 }}>Rest is a stage, not a failure — the garden never draws nothing. A bud on old wood is still the rose.</p>
                </Panel>,
              ]} />
          </BoardBody>
        </Clipboard>

        {/* BOARD 2 — YOUR SPECIES (64-library) */}
        <Clipboard title="Your species" sub="64 RECOGNISABLE FLOWERS — A REAL GARDEN" accent={sage} flower="sunflower" idx="cb-species" titleColor={OXBLOOD}>
          <BoardBody>
            <StackedCard topAccent={sage} bottomAccent={gold}
              top={[
                <Panel key="b1" label="A bouquet from your garden" accent={sage}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center" }}>
                    {BOUQUET.slice(0, 6).map((n) => (
                      <div key={n} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 58 }}>
                        <GardenArt width={54} height={58}><SpeciesBloom name={n} size={54} /></GardenArt>
                        <span style={{ fontFamily: UI, fontSize: 11, color: T.muted, marginTop: 1, textTransform: "capitalize" }}>{n}</span>
                      </div>
                    ))}
                  </div>
                </Panel>,
                <Panel key="b2" label="…and more" accent={sage}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center" }}>
                    {BOUQUET.slice(6).map((n) => (
                      <div key={n} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 58 }}>
                        <GardenArt width={54} height={58}><SpeciesBloom name={n} size={54} /></GardenArt>
                        <span style={{ fontFamily: UI, fontSize: 11, color: T.muted, marginTop: 1, textTransform: "capitalize" }}>{n}</span>
                      </div>
                    ))}
                  </div>
                </Panel>,
              ]}
              bottom={<Panel label="Why it matters" accent={gold}>
                <p style={{ fontFamily: SERIF, fontSize: 15, color: T.ink, lineHeight: 1.55, margin: "0 0 12px" }}>A rose reads as a rose; an iris as an iris. Your garden draws its blooms, companions and chapters from the whole library — colour carries meaning, so no two gardens repeat.</p>
                <button onClick={() => navigate(createPageUrl("FloraLabDemo"))} className="fw-elite-press" style={{ display: "inline-flex", alignItems: "center", gap: 6, background: C.sunk, border: `1px solid ${C.hair}`, borderRadius: 999, padding: "8px 14px", cursor: "pointer", fontFamily: UI, fontSize: 13, fontWeight: 700, color: T.ink }}>See the full Flora Lab <BookOpen size={14} /></button>
              </Panel>} />
          </BoardBody>
        </Clipboard>

        {/* BOARD 3 — THE ALMANAC (omen + press-to-journal) */}
        <Clipboard title="The almanac" sub="A GARDEN THAT SPEAKS — HOPE-ONLY, NEVER A PROMISE" accent={gold} flower="lavender" idx="cb-almanac" titleColor={OXBLOOD}>
          <BoardBody>
            <AlmanacBoard key={uid} uid={uid} profile={profile} crim={crim} gold={gold} />
          </BoardBody>
        </Clipboard>
      </ClipboardSlider>
    </div>
  );
});

const GardenFeed = memo(function GardenFeed({ garden, shareOpen, setShareOpen, shareOpener }) {
  const uid = garden.user.id;
  const [companionRef, showCompanion] = useGardenReveal(shareOpen);
  const [growthRef, showGrowth] = useGardenReveal();
  return <>
    <div style={{ marginBottom: 14 }}><BloomprintCard garden={garden} userId={uid} /></div>
    <div ref={companionRef} style={{ minHeight: 600 }}>
      {showCompanion && <NurtureGarden garden={{ ...garden, shareOpen, setShareOpen, shareOpener }} />}
    </div>
    <div ref={growthRef} style={{ marginTop: 8, minHeight: 180 }}>
      {showGrowth && <Suspense fallback={<p role="status">Opening your goals and quests…</p>}>
        <GardenGrowth ownerId={uid} />
      </Suspense>}
    </div>
  </>;
});

// ── BOARD 1 top lens — the lifecycle, tap a stage to reveal its meaning ──
const GardenHero = memo(function GardenHero() {
  return <>
        <FwFloraHero compactScene title="Your garden" titleColor={OXBLOOD} bloom="peony" colorway="gold" flankL="iris" flankR="sunflower" creature="butterfly"
          line="A living thing, unique to you — grown from everything you already do, and it never dies." idx="garden-hero" />
        <div data-garden-static style={{ display: "flex", justifyContent: "center", marginTop: -4, marginBottom: 2 }}>
          <Bouquet items={[{ form: "rose", colorway: "crimson" }, { form: "fern", colorway: "sage" }, { form: "cosmos", colorway: "gold" }]} size={150} idx="garden-bq" />
        </div>
  </>;
});

function SeasonLens({ currentStage }) {
  const [open, setOpen] = useState(currentStage || "bud");
  const active = LIFECYCLE.find((l) => l.stage === open) || LIFECYCLE[1];
  return (
    <Panel label={currentStage ? "Where you are" : "Explore the stages"} accent={OXBLOOD}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 4 }}>
        {LIFECYCLE.map((l) => {
          const on = l.stage === open;
          return (
            <button key={l.stage} aria-pressed={on} onClick={() => setOpen(l.stage)} className="fw-elite-press" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3, padding: "8px 2px", background: on ? `${T.crimson}12` : "transparent", border: `1px solid ${on ? T.crimson : "transparent"}`, borderRadius: 12, cursor: "pointer" }}>
              <GardenArt width={50} height={54}><LifecycleStage name={l.stage} size={50} /></GardenArt>
              <span style={{ fontFamily: UI, fontSize: 11.5, fontWeight: 700, color: on ? T.crimson : T.muted }}>{l.label}</span>
              {l.stage === currentStage && <span style={{ fontFamily: UI, fontSize: 10.5, fontWeight: 700, color: T.crimson }}>· you ·</span>}
            </button>
          );
        })}
      </div>
      <div style={{ ...subCard(T.crimson), background: C.sunk, marginTop: 12 }}>
        <Eyebrow color={T.crimson} mb={6}>{active.label}{active.stage === currentStage ? " · this week" : ""}</Eyebrow>
        <p style={{ fontFamily: SERIF, fontSize: 14.5, color: T.ink, lineHeight: 1.5, margin: 0 }}>{active.meaning}</p>
      </div>
    </Panel>
  );
}

// ── BOARD 3 — the almanac, NOW SIGNAL-DRIVEN via the real omen engine (§10.2–10.5).
// The omen is chosen from her real signals (cycle phase · life-stage · date), rotating on a
// daily seed; tap → the 3-layer reveal (meaning · "they say…" · why now + nudge) → press to
// the REAL journal (JournalEntries.create). Hope-only; one omen a day. NO new function. ──
function AlmanacBoard({ uid, profile, crim, gold }) {
  const cycle = useCycleDay(profile);
  const signals = useMemo(() => buildOmenSignals({
    phaseKey: Number.isFinite(cycle.cycleDay) ? cycle.phase : null, lifeStage: profile?.life_stage,
  }), [cycle, profile]);
  const omen = useOmen(signals, uid);
  const [open, setOpen] = useState(false);
  const [pressState, setPressState] = useState("ready");
  const press = async () => {
    if (!uid || pressState === "saving") return;
    setPressState("saving");
    const identity = { session_date: new Date().toLocaleDateString("sv-SE"), text: omen.line, prompt: "From the garden almanac" };
    try {
      await saveGardenRecord("JournalEntries", { user_id: uid, ...identity, tags: ["garden", "almanac", "omen"],
        card_type: "free", card_color: "cream" }, identity);
      setPressState("saved");
    } catch {
      setPressState("failed");
    }
  };
  const c = cwOf(omen?.accent || "gold");
  const glyph = !omen ? null : omen.kind === "creature"
    ? <Pollinator kind={omen.glyph} size={omen.glyph === "ladybird" ? 32 : 38} color={omen.glyph === "bee" ? T.gold : (omen.glyph === "ladybird" || omen.glyph === "robin") ? T.crimson : c.petal} color2={c.tip} idx={`g-omen-${omen.key}`} />
    : <FlowerGlyph variant={omen.glyph} size={38} color={c.petal} color2={c.tip} idx={`g-omen-${omen.key}`} />;
  return (
    <>
    <StackedCard topAccent={gold} bottomAccent={crim}
      top={<Panel label="Today's omen" accent={gold}>
        <div style={{ display: "flex", justifyContent: "center", margin: "2px 0 8px" }}><GardenArt width={38} height={41}>{glyph}</GardenArt></div>
        <Hand size={17} color={T.ink} style={{ display: "block", textAlign: "center", lineHeight: 1.5, padding: "0 6px" }}>“{omen?.line}”</Hand>
        {omen?.nudge && <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14, color: T.muted, textAlign: "center", margin: "8px 0 0", lineHeight: 1.5 }}>{omen.nudge}</p>}
      </Panel>}
      bottom={<Panel label="Keep it" accent={crim}>
        <button onClick={() => setOpen(true)} disabled={!uid || !omen} className="fw-elite-press" style={{ width: "100%", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, background: "#51444e", color: C.surface, border: "none", borderRadius: 12, padding: "12px 16px", cursor: "pointer", fontFamily: UI, fontSize: 13, fontWeight: 700, letterSpacing: 0.3, textTransform: "uppercase" }}><Feather size={14} /> Read &amp; press to journal</button>
        <p style={{ fontFamily: UI, fontSize: 12, color: T.muted, margin: "12px 0 0", lineHeight: 1.5 }}>One omen a day. See why it was chosen, then keep it in your journal.</p>
      </Panel>} />
      {open && omen && <GardenSheet title={omen.meaning} eyebrow="Today’s almanac" busy={pressState === "saving"} onClose={() => setOpen(false)}>
        <div style={{ display: "grid", placeItems: "center", margin: "8px 0 12px" }}>{glyph}</div>
        <p style={{ font: "italic 500 19px/1.5 Georgia, serif", textAlign: "center" }}>{omen.line}</p>
        <div style={{ background: C.sunk, borderRadius: 16, padding: 14, margin: "14px 0", fontSize: 17 }}>
          <h3 style={{ marginTop: 0 }}>Why now</h3>
          <p>{omen.why}</p>
          {omen.nudge && <p>{omen.nudge}</p>}
        </div>
        {pressState === "failed" && <p role="alert">We couldn’t confirm the journal entry. Try again.</p>}
        {pressState === "saved" ? <p role="status">Pressed into your journal</p>
          : <button style={{ ...focusPill("#51444e"), width: "100%" }} disabled={pressState === "saving"} onClick={press}>
            <Feather size={15} /> {pressState === "saving" ? "Saving…" : pressState === "failed" ? "Try again" : "Press to your journal"}
          </button>}
        <p style={{ color: C.slate, font: "500 14px/1.5 system-ui", marginTop: 12 }}>One omen a day, hope-only. The garden just notices.</p>
      </GardenSheet>}
    </>
  );
}

// ── Tend the companion — a REAL persisting write (tendCompanion → CompanionState) ──
function TendPopup({ save, onClose, opener }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    const saved = await save("tend", note);
    setBusy(false);
    if (saved) onClose();
    else setFailed(true);
  };
  return <GardenSheet title="Leave a line for your companion" eyebrow="Tend your garden" onClose={onClose} busy={busy} opener={opener}>
    <p style={{ font: "500 16px/1.5 system-ui", color: C.slate }}>A word is enough. Tending is the act, not the length.</p>
    <textarea value={note} onChange={event => setNote(event.target.value)} autoFocus rows={3} maxLength={120}
      aria-label="How are you, really?" placeholder="How are you, really?" disabled={busy}
      style={{ width: "100%", boxSizing: "border-box", marginTop: 10, background: C.sunk, border: "1px solid " + C.hair, borderRadius: 12, padding: "11px 13px", fontSize: 16, resize: "vertical" }} />
    {failed && <p role="alert">We couldn’t confirm your line. Your draft is still here.</p>}
    <button onClick={submit} disabled={busy} style={{ ...focusPill("#51444e"), width: "100%", marginTop: 12 }}>
      <InkHeart size={14} /> {busy ? "Saving…" : failed ? "Try again" : "Tend the garden"}
    </button>
  </GardenSheet>;
}
