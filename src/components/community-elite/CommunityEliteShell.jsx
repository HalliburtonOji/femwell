// The Elite route shares the same adult gate, connection settings and writers as Community.
import { useState, useEffect, useMemo, useRef, useLayoutEffect, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { MessageCircle, Mail, Lock, ShieldCheck, Users, Heart, Feather, Check, MapPinOff, HandHeart,
  Coffee, Sparkles, Star, Gamepad2, BookOpen, Library, Waves, SlidersHorizontal, X } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { base44 } from "@/api/base44Client";
import { pickProfile, readProfileRows } from "@/utils/userProfile";
import { T, SERIF, UI } from "@/components/journal/Editorial";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_PAGE_CSS } from "@/components/brand/cleanTokens";
import { FwFloraHero } from "@/components/brand/PageTop";
import { SummaryCard } from "@/components/brand/Card";
import { ClipboardSlider, Clipboard } from "@/components/brand/ClipboardSlider";
import { cwOf, floraKeyframes, Bouquet } from "@/components/brand/flora";
import { OXBLOOD, lbl, focusPill, inputBase, Panel, StackedCard, BoardBody } from "@/components/brand/SliderKit";
import { computeCycleDay } from "@/hooks/useCycleDay";
import { withTimeout } from "@/utils/safeEntity";
import PeerBoundary from "@/components/community/PeerBoundary";
import JournalDialog from "@/components/journal/JournalDialog";
import { checkCommunityOwner, saveConnectionPrefs } from "@/components/community/communityRooms";
import { submitDailyAnswer } from "@/components/community/dailyAnswer";
import EchoWall from "@/components/journal/echo/EchoWall";
import ShareAsEchoSheet from "@/components/journal/echo/ShareAsEchoSheet";
import CommunityHubSheet from "@/components/community/CommunityHubSheet";
import { ResonanceLive } from "@/components/growth/GrowthLive";
import { CommunityInner, CrisisSheet } from "@/pages/Community";
import { qotdForDay, presenceLine, crisisCheck, PRESENCE_WINDOW_HRS } from "@/components/community/communityConfig";
import { answeredQotd, markQotd, hasReported } from "@/components/community/communityAnon";

const ELITE_MOTION = `
.fw-elite-in{animation:fwEliteIn .5s cubic-bezier(.215,.61,.355,1) both}
@keyframes fwEliteIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
.fw-elite-press{transition:transform .12s ease}.fw-elite-press:active{transform:scale(.97)}
@keyframes spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.fw-elite-in,.fw-elite-press{animation:none!important;transition:none!important}}`;

const PHASE_BLOOM = { menstrual: { bloom: "poppy", cw: "crimson" }, follicular: { bloom: "cosmos", cw: "sage" }, ovulatory: { bloom: "sunflower", cw: "gold" }, luteal: { bloom: "dahlia", cw: "plum" } };
const boards = [
  { t: "Connection", sub: "Witness, letters and preferences" },
  { t: "The rooms", sub: "Today’s question, Echo and rooms" },
  { t: "Together", sub: "Circles, games and shared rituals" },
];

function Sheet({ title, onClose, children, busy = false, full = false, trigger, restoreFocus }) {
  const opener = useRef(trigger || document.activeElement);
  return (
    <JournalDialog title={title} onClose={onClose} busy={busy} full={full}
      restoreFocus={restoreFocus || (() => opener.current?.focus({ preventScroll: true }))}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-xl">{title}</h2>
        <button type="button" aria-label="Close" onClick={onClose} disabled={busy}>
          <X size={18} aria-hidden />
        </button>
      </div>
      {children}
    </JournalDialog>
  );
}

// A door that opens a real surface (nothing stripped).
function Door({ Icon, name, desc, accent, onOpen }) {
  return (
    <button data-elite-door={name} onClick={onOpen} className="fw-elite-press" style={{ textAlign: "left", cursor: "pointer", background: C.surface, border: `1px solid ${C.hair}`, borderLeft: `4px solid ${accent}`, borderRadius: 14, padding: "11px 12px", display: "flex", alignItems: "center", gap: 10, width: "100%" }}>
      <span style={{ width: 32, height: 32, borderRadius: 9, background: T.wax, border: `1px solid ${T.paperDeep}`, display: "grid", placeItems: "center", flexShrink: 0 }}><Icon size={16} color={accent} strokeWidth={1.8} /></span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ fontFamily: SERIF, fontSize: 16, fontWeight: 600, color: T.ink, display: "block", lineHeight: 1.2 }}>{name}</span>
        <span style={{ fontFamily: UI, fontSize: 12, color: T.muted, display: "block", lineHeight: 1.35, overflow: "hidden", textOverflow: "ellipsis" }}>{desc}</span>
      </span>
    </button>
  );
}
function Stack({ children }) { return <div style={{ display: "flex", flexDirection: "column", gap: 9, height: "100%", overflowY: "auto" }}>{children}</div>; }

// The Community unmounts while the private composer is open. Keep only the
// origin navigation key and account until the browser returns to that door.
let pendingLetterDoor = null;

function CommunityEliteInner({ user, blocked, preferences, refresh, resume }) {
  const navigate = useNavigate();
  const location = useLocation();
  const owner = user.id;
  const active = useRef(false);
  const sliderRef = useRef(null);
  const hubOpener = useRef(null);
  const jumpOpener = useRef(null);
  const jumpTarget = useRef(null);
  const safetyChanged = useRef(false);
  const onSafetyRefresh = useCallback(() => { safetyChanged.current = true; }, []);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [presence, setPresence] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [hubOpen, setHubOpen] = useState(false);
  const [room, setRoom] = useState(null);
  const [echoOpen, setEchoOpen] = useState(false);
  const [echoCompose, setEchoCompose] = useState(false);
  const [qotdOpen, setQotdOpen] = useState(false);
  const [crisis, setCrisis] = useState(false);
  const qotd = useMemo(() => qotdForDay(), []);
  const [answered, setAnswered] = useState(() => answeredQotd(qotd.day, owner));
  const [prefRow, setPrefRow] = useState(preferences);
  const prefs = { mode: prefRow?.mode || "open", reach: prefRow?.reach || "season" };
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefError, setPrefError] = useState(false);
  const [qDraft, setQDraft] = useState("");
  const [qBusy, setQBusy] = useState(false);
  const [qError, setQError] = useState("");

  useEffect(() => {
    document.body.classList.add("fw-clean-page");
    return () => document.body.classList.remove("fw-clean-page");
  }, []);

  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setLoadError(false);
    async function load() {
      try {
        await checkCommunityOwner(owner);
        const [profiles, posts] = await Promise.all([
          withTimeout(readProfileRows(owner), 6000, "Profile"),
          withTimeout(base44.entities.CommunityPost.filter({ hidden: false }, "-created_date", 60), 6000, "Community"),
        ]);
        if (!Array.isArray(profiles) || profiles.some(row => !row?.id || row.user_id !== owner) ||
            !Array.isArray(posts)) throw new Error("Community unavailable");
        await checkCommunityOwner(owner);
        if (!current) return;
        setProfile(pickProfile(profiles));
        const since = Date.now() - PRESENCE_WINDOW_HRS * 3600000;
        const authors = new Set(posts.filter(row => row?.id && row.hidden === false && !row.private && !row.is_private &&
          typeof row.author_hash === "string" && row.author_hash.trim() &&
          !blocked.has(row.author_hash) && !hasReported(row.id, owner, "post") &&
          Date.parse(row.created_date) >= since && Date.parse(row.created_date) <= Date.now())
          .map(row => row.author_hash));
        setPresence(presenceLine(authors.size));
      } catch {
        if (current) setLoadError(true);
      } finally {
        if (current) setLoading(false);
      }
    }
    load();
    return () => { current = false; };
  }, [owner, blocked, attempt]);

  useLayoutEffect(() => {
    const target = resume.current;
    if (loading || loadError || target?.owner !== owner) return;
    resume.current = null;
    const trigger = [...document.querySelectorAll("[data-elite-door]")].find(
      button => button.dataset.eliteDoor === target.door,
    );
    (trigger || hubOpener.current)?.focus();
  }, [loading, loadError, owner, resume]);

  useLayoutEffect(() => {
    if (loading || loadError || !pendingLetterDoor) return;
    const origin = pendingLetterDoor;
    pendingLetterDoor = null;
    if (origin.owner !== owner || origin.key !== location.key) return;
    const trigger = sliderRef.current?.querySelector('[data-elite-door="Write a sealed letter"]');
    if (!trigger) return;
    trigger.focus({ preventScroll: true });
    trigger.scrollIntoView?.({ block: "center", inline: "nearest" });
  }, [loading, loadError, location.key, owner]);

  const openRoom = view => {
    if (view === "witness" || view === "twin") navigate("/Journal?open=" + view);
    else setRoom({ view, trigger: hubOpen ? hubOpener.current : document.activeElement });
  };

  const closeRoom = () => {
    if (safetyChanged.current) {
      resume.current = { owner, door: room.trigger?.dataset.eliteDoor };
      refresh();
      return;
    }
    setRoom(null);
    setAnswered(answeredQotd(qotd.day, owner));
  };

  const phaseKey = useMemo(() => computeCycleDay(profile).phase, [profile]);
  const ph = PHASE_BLOOM[phaseKey] || { bloom: "cosmos", cw: "sage" };

  const intercept = () => {
    setQotdOpen(false);
    setCrisis(true);
  };

  const submitQotd = async () => {
    const body = qDraft.trim();
    if (!body || qBusy || answered) return;
    if (crisisCheck(body).intercept) return intercept();
    setQBusy(true);
    setQError("");
    try {
      const result = await submitDailyAnswer(owner, qotd, body);
      if (!active.current) return;
      if (result?.intercept) return intercept();
      if (result?.ok !== true || !result.response?.id) throw new Error("Answer unconfirmed");
      markQotd(qotd.day, owner);
      setAnswered(true);
      setQDraft("");
    } catch {
      if (active.current) setQError("We couldn’t confirm your answer. Your words are still here.");
    } finally {
      if (active.current) setQBusy(false);
    }
  };

  const savePrefs = async patch => {
    if (savingPrefs) return;
    setSavingPrefs(true);
    setPrefError(false);
    try {
      const row = await saveConnectionPrefs(owner, prefRow, patch);
      if (active.current) setPrefRow(row);
    } catch {
      if (active.current) setPrefError(true);
    } finally {
      if (active.current) setSavingPrefs(false);
    }
  };

  const gold = cwOf("gold").petal, sage = cwOf("sage").petal, crimson = cwOf("crimson").petal, plum = cwOf("plum").petal;
  const jumpTo = i => {
    const board = sliderRef.current?.querySelector(`button[aria-label="Board ${i + 1}"]`);
    board?.click();
    sliderRef.current?.scrollIntoView({ block: "start" });
    board?.focus({ preventScroll: true });
  };
  const restoreJump = () => {
    if (jumpTarget.current == null) jumpOpener.current?.focus({ preventScroll: true });
    else jumpTo(jumpTarget.current);
    jumpTarget.current = null;
  };

  if (loading) return <p role="status" className="p-6">Gathering the circle…</p>;
  if (loadError) return (
    <div className="p-6">
      <p role="alert">We couldn’t open the Community just now.</p>
      <button onClick={() => setAttempt(n => n + 1)} className="min-h-11 underline">Try again</button>
    </div>
  );

  const ROOMS = [
    { key: "lounge", name: "The Lounge", desc: "Vent, spill it, be heard.", Icon: Coffee, accent: gold },
    { key: "love", name: "Love & Relationships", desc: "Dating, friendship, marriage.", Icon: Heart, accent: crimson },
    { key: "money", name: "Money & Work", desc: "Careers, pay, pensions.", Icon: Star, accent: sage },
    { key: "style", name: "Style & Self", desc: "Fashion as confidence.", Icon: Sparkles, accent: plum },
    { key: "lighter", name: "The Lighter Side", desc: "Fun, telly, the stars.", Icon: Gamepad2, accent: gold },
    { key: "health", name: "Health", desc: "The clinical room — NHS-grounded.", Icon: ShieldCheck, accent: "#5F7E8E" },
  ];

  return (
    <div className="fw-clean fw-sheet-safe" style={{ ...CLEAN_BG, minHeight: "100vh", overflowX: "clip" }}>
      <style>{CLEAN_CSS}{CLEAN_PAGE_CSS}{floraKeyframes}{ELITE_MOTION}</style>
      <div className="mx-auto flex max-w-md flex-wrap items-center gap-2 px-4 pt-14">
        <button className="min-h-11 rounded-full bg-white px-4" onClick={() => location.key === "default" ? navigate("/Community", { replace: true }) : navigate(-1)}>Back</button>
        <button ref={jumpOpener} className="min-h-11 rounded-full bg-white px-4" onClick={() => setJumpOpen(true)}>Jump to</button>
        <button className="min-h-11 rounded-full bg-white px-4" ref={hubOpener} onClick={() => setHubOpen(true)}>All surfaces</button>
      </div>
      <div style={{ maxWidth: 430, margin: "0 auto", padding: "16px 16px 0" }} className="fw-elite-in">
        <FwFloraHero compactScene title="Community" colorway={ph.cw} bloom={ph.bloom} flankL="clover" flankR="sunflower" titleColor={OXBLOOD} creature="bee"
          line="You're among women like you — rooms for every part of life, and gentle, screened, anonymous connection." />
        <div style={{ display: "flex", justifyContent: "center", marginTop: -6, marginBottom: 2 }}>
          <Bouquet items={[{ form: ph.bloom, colorway: ph.cw }, { form: "cosmos", colorway: "sage" }, { form: "clover", colorway: "gold" }]} size={148} animate idx="cmty-bq" />
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, margin: "2px 0 8px" }}>
          <span style={{ width: 9, height: 9, borderRadius: 99, background: cwOf(ph.cw).petal }} />
          <span style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, color: T.inkSoft }}>{presence || "You're not alone here"}</span>
        </div>

        {/* safety charter — rails, always visible */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 7, justifyContent: "center", marginBottom: 12 }}>
          {[["18+ only", ShieldCheck], ["No location", MapPinOff], ["Checked before it's sent", Lock], ["Anonymous · block anytime", Users]].map(([t, Icon]) => (
            <span key={t} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: UI, fontSize: 12, fontWeight: 600, color: T.muted, background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderRadius: 999, padding: "5px 11px" }}><Icon size={13} color={sage} /> {t}</span>
          ))}
        </div>

        <SummaryCard eyebrow="In the circle today" accent={gold} rows={[
          { Icon: Feather, label: "Question of the day", text: qotd.text, onClick: () => setQotdOpen(true) },
          { Icon: HandHeart, label: "Talk it out · Witness", text: "Be held by one matched sister — anonymous, no location.", onClick: () => openRoom("witness") },
          { Icon: Coffee, label: "The rooms", text: "Every part of life has a room — vent, ask, laugh.", onClick: () => jumpTo(1) },
        ]} />

        <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
          <button onClick={() => setQotdOpen(true)} className="fw-elite-press" style={focusPill(crimson)}><Feather size={16} /> {answered ? "You answered" : "Answer the day"}</button>
          <button onClick={() => openRoom("home")} data-elite-door="Open the rooms" className="fw-elite-press" style={focusPill(plum)}><MessageCircle size={16} /> Open the rooms</button>
        </div>

        <div ref={sliderRef} style={{ position: "relative", marginTop: 16, scrollMarginTop: 60 }}>
          <ClipboardSlider wide light hint="Slide through the circle →" accent={gold}>

            {/* BOARD 1 — CONNECTION */}
            <Clipboard title="Connection" sub="GENTLE · SCREENED · YOUR CHOICE" accent={crimson} flower="rose" idx="cb-conn" titleColor={OXBLOOD}>
              <BoardBody>
                <StackedCard topAccent={crimson} bottomAccent={plum}
                  top={[
                    <Panel key="witness" label="Talk it out · 1:1" Icon={HandHeart} accent={crimson}><Stack>
                      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: 0 }}>The live, anonymous 1:1: hand one hard moment to a woman in your season. <b>Matched by season — never location.</b> Crisis-screened, encrypted, one gentle reply. She never learns who you are.</p>
                      <Door Icon={HandHeart} name="Open Witness" desc="Anonymous · moderated · no location" accent={crimson} onOpen={() => navigate("/Journal?open=witness")} />
                    </Stack></Panel>,
                    <Panel key="reso" label="Someone like you" Icon={Heart} accent={sage}><Stack><ResonanceLive wide /></Stack></Panel>,
                  ]}
                  bottom={[
                    <Panel key="penpal" label="Letters to yourself" Icon={Mail} accent={plum}><Stack>
                      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: 0 }}>Write a letter to your future self and choose the day it opens.</p>
                      <Door Icon={Feather} name="Write a sealed letter" desc="Slow · private · yours" accent={plum} onOpen={() => {
                        pendingLetterDoor = { owner, key: location.key };
                        navigate("/SealedLetters?compose=1", { state: { fromCommunityElite: true } });
                      }} />
                    </Stack></Panel>,
                    <Panel key="prefs" label="How you want to connect" Icon={SlidersHorizontal} accent={crimson}><Stack>
                      {prefError && <p role="alert">We couldn’t confirm that change. Try again.</p>}
                      {savingPrefs && <p role="status">Saving…</p>}
                      <div style={{ ...lbl, color: crimson }}>I'm open to</div>
                      {[["open", "Messages + letters"], ["letters", "Sealed letters only"], ["paused", "Paused for now"]].map(([v, l]) => (
                        <button key={v} disabled={savingPrefs} aria-pressed={prefs.mode === v} onClick={() => savePrefs({ mode: v })} style={{ textAlign: "left", background: prefs.mode === v ? `${crimson}14` : T.paper, border: `1px solid ${prefs.mode === v ? crimson : T.paperDeep}`, borderRadius: 11, padding: "9px 12px", cursor: "pointer", fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: T.ink, display: "flex", justifyContent: "space-between", alignItems: "center" }}>{l}{prefs.mode === v && <Check size={15} color={crimson} />}</button>
                      ))}
                      <div style={{ ...lbl, color: crimson, marginTop: 4 }}>Who can reach me</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                        {[["season", "my season"], ["stage", "my life-stage"], ["any", "any woman 18+"]].map(([v, l]) => (
                          <button key={v} disabled={savingPrefs} aria-pressed={prefs.reach === v} onClick={() => savePrefs({ reach: v })} style={{ fontFamily: UI, fontSize: 13, fontWeight: 600, padding: "6px 11px", borderRadius: 999, background: prefs.reach === v ? `${crimson}1F` : T.paper, border: `1px solid ${prefs.reach === v ? crimson : T.paperDeep}`, color: prefs.reach === v ? crimson : T.inkSoft, cursor: "pointer" }}>{l}</button>
                        ))}
                      </div>
                      <div style={{ display: "flex", gap: 7, alignItems: "flex-start", marginTop: 4 }}><MapPinOff size={14} color={sage} style={{ flexShrink: 0, marginTop: 1 }} /><span style={{ fontFamily: UI, fontSize: 12, color: T.muted, lineHeight: 1.5 }}>Never by location. Block or report anyone, anytime ({blocked.size} blocked).</span></div>
                    </Stack></Panel>,
                  ]} />
              </BoardBody>
            </Clipboard>

            {/* BOARD 2 — THE ROOMS */}
            <Clipboard title="The rooms" sub="EVERY PART OF LIFE · QOTD · ECHO" accent={gold} flower="sunflower" idx="cb-rooms" titleColor={OXBLOOD}>
              <BoardBody>
                <StackedCard topAccent={gold} bottomAccent="#5F7E8E"
                  top={[
                    <Panel key="qotd" label="Question of the day" Icon={Feather} accent={gold}><Stack>
                      <p style={{ fontFamily: SERIF, fontSize: 16, color: T.ink, lineHeight: 1.4, margin: 0 }}>{qotd.text}</p>
                      <p style={{ fontFamily: UI, fontSize: 12, color: T.muted, margin: 0 }}>Answer anonymously alongside everyone. A line is plenty. Crisis-checked + moderated.</p>
                      {answered ? <span style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, color: "#3f6b3f", display: "inline-flex", alignItems: "center", gap: 6 }}><Check size={15} /> You answered today</span>
                        : <Door Icon={Feather} name="Answer today's question" desc="Anonymous · a line is plenty" accent={gold} onOpen={() => setQotdOpen(true)} />}
                    </Stack></Panel>,
                    <Panel key="echo" label="Echo wall" Icon={Waves} accent="#5F7E8E"><Stack>
                      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: 0 }}>Leave a line that fades in 48 hours — say it, let it go. Kind reactions only.</p>
                      <Door Icon={Feather} name="Leave an echo" desc="Anonymous · ephemeral" accent="#5F7E8E" onOpen={() => setEchoCompose(true)} />
                      <Door Icon={Waves} name="Read the wall" desc="Today's echoes, cooling" accent="#5F7E8E" onOpen={() => setEchoOpen(true)} />
                    </Stack></Panel>,
                  ]}
                  bottom={[
                    <Panel key="rooms" label="Whole-life rooms" Icon={Coffee} accent={gold}><Stack>
                      {ROOMS.slice(0, 3).map((r) => <Door key={r.key} {...r} onOpen={() => openRoom(r.key)} />)}
                    </Stack></Panel>,
                    <Panel key="rooms2" label="More rooms" Icon={Sparkles} accent={plum}><Stack>
                      {ROOMS.slice(3).map((r) => <Door key={r.key} {...r} onOpen={() => openRoom(r.key)} />)}
                      <Door Icon={Users} name="All rooms & feeds" desc="Open the full community" accent={gold} onOpen={() => openRoom("home")} />
                    </Stack></Panel>,
                  ]} />
              </BoardBody>
            </Clipboard>

            {/* BOARD 3 — TOGETHER */}
            <Clipboard title="Together" sub="CIRCLES · CLUBS · GAMES · RITUALS" accent={sage} flower="lavender" idx="cb-together" titleColor={OXBLOOD}>
              <BoardBody>
                <StackedCard topAccent={sage} bottomAccent={plum}
                  top={[
                    <Panel key="t1" label="Gather" Icon={Users} accent={sage}><Stack>
                      <Door Icon={Users} name="Circles" desc="Rooms by what you love." accent={sage} onOpen={() => openRoom("circles")} />
                      <Door Icon={Library} name="The Library" desc="Read together — a book club." accent="#5F7E8E" onOpen={() => openRoom("library")} />
                      <Door Icon={Gamepad2} name="The Games Room" desc="Jess's nightly round." accent={gold} onOpen={() => openRoom("games")} />
                    </Stack></Panel>,
                  ]}
                  bottom={[
                    <Panel key="t2" label="Rituals" Icon={Heart} accent={plum}><Stack>
                      <Door Icon={BookOpen} name="What the room knows" desc="The living wisdom collection." accent={plum} onOpen={() => openRoom("wisdom")} />
                      <Door Icon={HandHeart} name="Together this week" desc="The collective pool — no scores." accent={crimson} onOpen={() => openRoom("rituals")} />
                      <Door Icon={Feather} name="Close the week" desc="A shared Sunday reflection." accent={sage} onOpen={() => openRoom("rituals")} />
                    </Stack></Panel>,
                  ]} />
              </BoardBody>
            </Clipboard>
          </ClipboardSlider>
        </div>
      </div>

      {jumpOpen && (
        <Sheet title="Jump to" onClose={() => setJumpOpen(false)} restoreFocus={restoreJump}>
          {boards.map((board, index) => (
            <button key={board.t} className="mb-2 w-full rounded-xl border p-3 text-left"
              onClick={() => { jumpTarget.current = index; setJumpOpen(false); }}>
              <span className="block font-semibold">{board.t}</span>
              <span className="text-sm" style={{ color: C.slate }}>{board.sub}</span>
            </button>
          ))}
        </Sheet>
      )}
      {hubOpen && <CommunityHubSheet open onClose={() => setHubOpen(false)} onSelect={openRoom} />}
      {room && (
        <Sheet full title="The community" trigger={room.trigger} onClose={closeRoom}>
          <CommunityInner embedded initialView={room.view} ownerId={owner} onEmbeddedClose={closeRoom}
            onSafetyRefresh={onSafetyRefresh} />
        </Sheet>
      )}
      {qotdOpen && (
        <Sheet title="Question of the day" busy={qBusy} onClose={() => setQotdOpen(false)}>
          <p className="mb-3">{qotd.text}</p>
          {answered ? <p role="status">You’ve answered today.</p> : (
            <>
              <textarea aria-label="Your answer" value={qDraft} disabled={qBusy} maxLength={280}
                onChange={event => setQDraft(event.target.value)} rows={3}
                placeholder="A line is plenty…" style={{ ...inputBase, resize: "vertical" }} />
              <p className="mt-2 text-sm">Your answer is anonymous. We check it before sharing.</p>
              {qError && <p role="alert">{qError}</p>}
              <button onClick={submitQotd} disabled={!qDraft.trim() || qBusy}
                className="mt-3 w-full rounded-xl px-4 py-3 disabled:opacity-50"
                style={{ background: C.ink, color: C.surface }}>
                {qBusy ? "Sending…" : "Add my answer"}
              </button>
            </>
          )}
        </Sheet>
      )}
      {crisis && <CrisisSheet onClose={() => { setCrisis(false); setQotdOpen(true); }} />}
      {echoOpen && (
        <Sheet title="Echo wall" onClose={() => setEchoOpen(false)}>
          <EchoWall user={user} profile={profile} blockedAuthors={blocked} />
        </Sheet>
      )}
      {echoCompose && <ShareAsEchoSheet user={user} phase={phaseKey} lifeStage={profile?.life_stage}
        onClose={() => setEchoCompose(false)} />}
    </div>
  );
}

export default function CommunityEliteShell() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const resume = useRef(null);
  return (
    <PeerBoundary ownerId={user?.id} surfaceName="the Community" clean onDecline={() => navigate("/Today")}>
      {({ blocked, preferences, ownerId, refresh }) => (
        <CommunityEliteInner key={ownerId} user={user} blocked={blocked} preferences={preferences}
          refresh={refresh} resume={resume} />
      )}
    </PeerBoundary>
  );
}
