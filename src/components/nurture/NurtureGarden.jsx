import GardenArt from "@/components/garden-elite/GardenArt";
import { Bloom } from "./Bloom";
// NurtureGarden v2 — the Nurture Companion. The app's HEARTBEAT: a living thing UNIQUE to
// each user, grown from engagement across the WHOLE app, that she can TEND, CHANGE
// (rename/reshape) and SHARE (a non-personal card). State, not score. Never dies; a gap is
// a resting season, met with a warm welcome — no streaks, no decay, no guilt.
//
// Real signals (guarded, capped reads): Journal + Nutrition (meals + water) + Check-ins +
// Cycle/symptoms + Programs, and device-local Community acts (echoes left, questions
// answered, circles joined). Identity (form/colour/personality) is seeded per user.
// Brand: cream/plum, Ephesis/Cormorant, Lucide/SVG, no emoji.

import { useEffect, useMemo, useState, useRef } from "react";
import { checkGardenOwner, ownedGardenRows } from "@/components/garden-elite/gardenRecords";
import { base44 } from "@/api/base44Client";
import GardenSheet from "@/components/garden-elite/GardenSheet";
import { format, differenceInCalendarDays } from "date-fns";
import { Share2, Sprout, PenLine, Download } from "lucide-react";
import {
  T as editorial, UI, SERIF, Script, Hand, Eyebrow, Heart, PHASE_COLORS, PHASE_LABEL, useEditorialFonts,
} from "@/components/journal/Editorial";
import { C } from "@/components/brand/cleanTokens";
import { withTimeout } from "@/utils/safeEntity";
import { computeCycleDay } from "@/hooks/useCycleDay";
import {
  getCompanion, FORM_LIST, saveGardenCompanion, tendedToday, loadCompanionState,
} from "@/components/nurture/companion";
import {
  currentChapterKey, chapterLabel, groupByMonth, seasonOf, seasonColor, AREA_NOUN, formKeyForChapter,
  localChapters, loadGardenChapters, archiveChapter, pendingChapters,
} from "@/components/nurture/garden";
import { CIRCLE_KEYS, circlePostedEver, isJoined } from "@/components/community/circlesConfig";
import { hasAnsweredAnyQuestion } from "@/components/community/communityAnon";
import { myEchoIds } from "@/components/journal/echo/echoAnon";
import { readingDaySet } from "@/components/community/readingActivity";
import { pickProfile } from "@/utils/userProfile";
import {
  MILESTONES, milestoneDef, localMilestones, loadMilestones, detectMilestones,
} from "@/components/nurture/milestones";
import {
  loadShareTier, optIntoSharedGarden, optOutOfSharedGarden, loadSharedGarden,
} from "@/components/nurture/companionShare";

const T = { ...editorial, paper: C.ground, paperHi: C.surface, paperDeep: C.hair, muted: C.slate, ink: C.ink };

const STAGES = [
  { key: "seed",     min: 0,   name: "Just planted",   line: "A seed is in the soil. Whatever you tend — a line, a meal, a check-in — it begins to grow." },
  { key: "sprout",   min: 4,   name: "Sprouting",      line: "First green. Finding its feet, the way you are." },
  { key: "budding",  min: 12,  name: "Budding",        line: "Buds forming. There's a shape to how you show up for yourself now." },
  { key: "blooming", min: 28,  name: "Blooming",       line: "Blooming — look what a season of small attentions makes." },
  { key: "full",     min: 60,  name: "In full bloom",  line: "Full and open. Genuinely, gently kept." },
];
function stageFor(c) { let s = STAGES[0]; for (const st of STAGES) if (c >= st.min) s = st; return s; }
const DAY = 86400000;
function daysBack(n) { const o = new Set(); for (let i = 0; i < n; i++) o.add(format(new Date(Date.now() - i * DAY), "yyyy-MM-dd")); return o; }
// Only count activity owned by this account. Older game markers belong to the device.
function communityActs(userId) {
  let n = CIRCLE_KEYS.filter(key => isJoined(key, userId) || circlePostedEver(key, userId)).length;
  if (hasAnsweredAnyQuestion(userId)) n++;
  if (myEchoIds(userId).length) n++;
  return n;
}

export default function NurtureGarden({ compact = false, garden = null }) {
  useEditorialFonts();
  const [uid, setUid] = useState(null);
  const [data, setData] = useState(null);
  const [profile, setProfile] = useState(null);
  const [version, setVersion] = useState(0);     // bump to re-read companion after a change
  const [editing, setEditing] = useState(false);
  const [localSharing, setLocalSharing] = useState(false);
  const sharing = garden ? garden.shareOpen : localSharing;
  const setSharing = garden ? garden.setShareOpen : setLocalSharing;
  const [leaving, setLeaving] = useState(false);     // "leave a line" ritual open
  const [lineDraft, setLineDraft] = useState("");
  const [draftName, setDraftName] = useState("");
  const [justTended, setJustTended] = useState(false);
  const [chapters, setChapters] = useState([]);          // past chapters — the accumulating garden
  const [openChapter, setOpenChapter] = useState(null);  // a tapped past chapter (detail sheet)
  const [milestoneKeys, setMilestoneKeys] = useState([]);// RARE blooms grown (collection, not score)
  const [newRare, setNewRare] = useState([]);            // rare blooms grown THIS load (gentle note)
  const [openRare, setOpenRare] = useState(null);        // a tapped rare bloom (detail sheet)
  const [localTier, setLocalTier] = useState(null);
  const tier = garden ? garden.tier : localTier;
  const setTier = garden ? garden.setTier : setLocalTier;
  const shared = tier === "named" || tier === "my-flower";
  const [shareError, setShareError] = useState("");
  const [busy, setBusy] = useState(false);
  const [activityError, setActivityError] = useState(false);
  const [archiveError, setArchiveError] = useState(false);
  const [activityAttempt, setActivityAttempt] = useState(0);
  const [writeError, setWriteError] = useState("");
  const [meadow, setMeadow] = useState(null);            // OTHER companions (null = not loaded yet)
  const [meadowOpen, setMeadowOpen] = useState(false);   // the Garden of Gardens section expanded
  const shareBloomRef = useRef(null);
  const [exportFailed, setExportFailed] = useState(false);
  const [meadowError, setMeadowError] = useState(false);
  const [ownerError, setOwnerError] = useState(false);
  const opener = useRef(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const me = garden?.user || await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account").catch(() => null);
      const id = me?.id || null;
      if (!alive) return;
      if (!id) { setOwnerError(true); return; }
      setOwnerError(false);
      if (garden) {
        try {
          await checkGardenOwner(id);
        } catch {
          if (alive) garden.invalidate();
          return;
        }
        if (!alive) return;
      }
      // hydrate her cross-device choices (name/form/tend) from the entity, then re-resolve.
      // Fire-and-forget + fail-open: the local cache already renders instantly.
      if (id && !garden) loadCompanionState(id).then((changed) => { if (changed && alive) setVersion((v) => v + 1); }).catch(() => {});
      const last7 = daysBack(7);
      // A standalone view hydrates the local milestone cache independently of the activity batch.
      if (id && !garden) { setMilestoneKeys(localMilestones(id)); loadMilestones(id).then((changed) => { if (changed && alive) setMilestoneKeys(localMilestones(id)); }).catch(() => {}); }
      if (id && !garden) {
        loadShareTier(id).then(choice => { if (alive) setLocalTier(choice); })
          .catch(() => { if (alive) setShareError("Sharing details couldn’t load."); });
      }
      // All sources must be verified before calculating the live bloom or archiving a month.
      let complete = !garden?.failed?.some(key => ["profile", "companion", "chapters"].includes(key));
      const read = async (entity, sort, limit) => {
        try {
          const rows = await withTimeout(base44.entities[entity].filter({ user_id: id }, sort, limit), 7000, entity);
          if (!ownedGardenRows(rows, id, limit)) throw new Error("Unavailable");
          return rows;
        } catch {
          complete = false;
          return [];
        }
      };
      const [E, M, W, Cn, Sy, Up, Q, Pl, Pt, Pi, Tc, prof, Sl, Ce] = await Promise.all([
        read("JournalEntries", "-created_date", 200),
        read("MealLog", "-day_key", 200),
        read("HydrationLog", "-day_key", 120),
        read("DailyCheckins", "-created_date", 120),
        read("SymptomLogs", "-created_date", 120),
        read("UserPrograms", "-created_date", 60),
        read("DailyPromptResponse", "-created_date", 90),
        read("DailyPlan", "-created_date", 60),
        read("PersonalTasks", "-created_date", 120),
        read("PlannerItems", "-created_date", 120),
        read("UserTaskCompletions", "-created_date", 150),
        garden ? [garden.profile].filter(Boolean) : read("UserProfile", "-created_date", 50),
        // Opened sealed letters and period starts feed rare-bloom detection.
        read("SealedLetters", "-created_date", 60),
        read("CycleEvents", "-created_date", 40),
      ]);
      if (!alive) return;
      // A profile/engagement batch can finish after a different account signs in.
      // Do not render or archive the previous owner's Garden in that session.
      const currentOwner = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account").catch(() => null);
      if (!alive) return;
      if (currentOwner?.id !== id || currentOwner.error || currentOwner.ok === false || currentOwner.success === false) {
        if (garden) {
          garden.invalidate();
          return;
        }
        setUid(null); setProfile(null); setData(null); setOwnerError(true);
        return;
      }
      if (!complete) {
        setUid(id);
        setProfile(garden?.profile || null);
        setData({});
        setActivityError(true);
        return;
      }
      const dayOf = (x) => x.day_key || x.date || (x.created_date ? String(x.created_date).slice(0, 10) : (x.created_at ? String(x.created_at).slice(0, 10) : null));
      const daySet = (...groups) => {
        const days = new Set();
        for (const rows of groups) {
          for (const row of rows) {
            const day = dayOf(row);
            if (day) days.add(day);
          }
        }
        return days;
      };
      const commLocal = communityActs(id);
      // The current reader's local reading days feed only her own garden.
      const readingSet = readingDaySet(id);
      // per-area DAY sets — the basis for "what fed it today / this week" (cause→effect made visible)
      const areaSets = {
        journal: daySet(E), nutrition: daySet(M, W), checkins: daySet(Cn), cycle: daySet(Sy),
        programs: daySet(Up, Tc), planner: daySet(Pl, Pt, Pi), community: daySet(Q),
        reading: readingSet,
      };
      const areas = {
        journal: E.length, nutrition: M.length + W.length, checkins: Cn.length,
        cycle: Sy.length, programs: Up.length + Tc.length,
        planner: Pl.length + Pt.length + Pi.length, community: Q.length + commLocal,
        reading: readingSet.size,
      };
      const today = format(new Date(), "yyyy-MM-dd");
      const todayAreas = Object.keys(areaSets).filter((k) => areaSets[k].has(today));
      const weekAreas = Object.keys(areaSets).filter((k) => [...areaSets[k]].some((d) => last7.has(d)));
      const allDays = new Set(); Object.values(areaSets).forEach((s) => s.forEach((d) => allDays.add(d)));
      const lifetime = Object.values(areas).reduce((a, b) => a + b, 0);
      let lastDay = null;
      let tended7 = 0;
      for (const day of allDays) {
        if (!lastDay || day > lastDay) lastDay = day;
        if (last7.has(day)) tended7++;
      }
      const gapDays = lastDay ? differenceInCalendarDays(new Date(), new Date(lastDay)) : null;

      // ── CHAPTERS — the accumulating garden (Direction B). A chapter = a calendar month:
      // the current month is the live plant; each PAST month is a kept chapter. Group the
      // engagement day-sets by month, archive any past month not yet kept (fire-and-forget),
      // and load the kept chapters cross-device. ──
      const grouped = groupByMonth(areaSets);
      const curKey = currentChapterKey();
      const cur = grouped[curKey] || { activeDays: 0, engagement: 0, topArea: null };
      const comp = garden?.companion || (id ? getCompanion(id) : null);
      const ownProfile = pickProfile(Array.isArray(prof) ? prof.filter(row => row?.user_id === id) : []);
      const lifeStage = ownProfile?.life_stage || "";
      const pastKeys = Object.keys(grouped).filter((k) => k < curKey);
      const writes = [];
      if (comp) {
        const pending = new Set(pendingChapters(id));
        const existing = localChapters(id);
        for (const chapter of existing) {
          if (pending.has(chapter.chapter_key)) writes.push(archiveChapter(id, chapter));
        }
        const kept = new Set(existing.map(c => c.chapter_key));
        for (const k of pastKeys) {
          if (kept.has(k)) continue;
          const g = grouped[k];
          const st = stageFor(g.engagement);
          const noun = AREA_NOUN[g.topArea] || "small daily care";
          writes.push(archiveChapter(id, {
            chapter_key: k, label: chapterLabel(k), life_stage: lifeStage,
            form_key: formKeyForChapter(g.topArea, g.activeDays), accent: comp.accent, stage_key: st.key, season: seasonOf(k),
            top_area: g.topArea || "", active_days: g.activeDays,
            summary: `You showed up ${g.activeDays} ${g.activeDays === 1 ? "day" : "days"}${g.topArea ? ` · mostly ${noun}` : ""}.`,
          }));
        }
        if (!garden) {
          setChapters(localChapters(id).filter(c => c.chapter_key < curKey));
          loadGardenChapters(id).then(all => { if (alive) setChapters(all.filter(c => c.chapter_key < curKey)); }).catch(() => {});
        }
      }

      // ── RARE / MILESTONE BLOOMS — earned THROUGH LIVING (collection, not score). Detect from
      // the real data we already loaded + the two cheap extra reads. Account age comes from the
      // signed-in user's created_date. detectMilestones only ADDS newly-earned keys (never
      // removes), persists them (local-first + guarded fire-and-forget), and reports what's new. ──
      const lettersOpened = Sl.filter(l => l.unseal_seen_at || l.unsealed_at).length;
      const cycleStarts = new Set(Ce.filter(row => row.type === "PeriodStart" || row.event_type === "period_start")
        .map(row => row.date).filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)))).size;
      const accountAgeDays = me?.created_date ? Math.max(0, differenceInCalendarDays(new Date(), new Date(me.created_date))) : 0;
      const { keys, newlyEarned, saved } = detectMilestones(id, {
        journalCount: areas.journal,
        communityActs: areas.community,
        readingDayCount: readingSet.size,
        activeDayCount: allDays.size,
        accountAgeDays,
        lettersOpened,
        cycleStarts,
      });
      if (garden && (newlyEarned.length || writes.length)) garden.refresh();
      writes.push(saved);
      if (!garden) setMilestoneKeys(keys);
      if (newlyEarned.length) setNewRare(newlyEarned);

      Promise.all(writes).then(results => {
        if (alive) setArchiveError(results.some(ok => !ok));
      });
      setActivityError(false);
      setUid(id);
      setProfile(ownProfile);
      setData({
        lifetime, tended7, gapDays, areas, todayAreas, weekAreas,
        chapterKey: curKey, chapterLabelText: chapterLabel(curKey),
        chapterEngagement: cur.engagement, chapterActiveDays: cur.activeDays, chapterTopArea: cur.topArea,
        isFreshChapter: cur.engagement === 0 && pastKeys.length > 0,
      });
    })();
    return () => { alive = false; };
  }, [garden?.user?.id, activityAttempt]);

  const phase = useMemo(() => {
    const cycle = computeCycleDay(profile);
    return Number.isFinite(cycle.cycleDay) && Date.parse(profile.last_period_start_date) <= Date.now() ? cycle.phase : null;
  }, [profile]);
  const managedCompanion = garden?.companion;
  const companion = useMemo(() => managedCompanion || (uid ? getCompanion(uid) : null), [managedCompanion, uid, version]);
  const month = currentChapterKey();
  const visibleChapters = useMemo(() => garden?.chapters
    ? garden.chapters.filter(ch => ch.chapter_key < month) : chapters, [garden?.chapters, chapters, month]);
  const visibleMilestones = garden ? garden.milestones : milestoneKeys;
  const tendedT = useMemo(() => (uid ? tendedToday(uid) : false), [uid, version, justTended, companion]);

  const chapterButtons = useMemo(() => visibleChapters.map((ch) => {
      const sIdx = Math.max(0, STAGES.findIndex((s) => s.key === ch.stage_key));
      // the chapter's form is branched from the life-area she tended most (deterministic,
      // so it equals the form it was "born" with); stored form_key is a fallback.
      const fk = formKeyForChapter(ch.top_area, ch.active_days) || ch.form_key;
      const form = FORM_LIST.find((f) => f.key === fk) || FORM_LIST[0];
      return (
        <button key={ch.chapter_key} onClick={event => { opener.current = event.currentTarget; setOpenChapter(ch); }}
          style={{ background: "transparent", border: "none", cursor: "pointer", padding: 0, display: "flex", flexDirection: "column", alignItems: "center", width: 96 }}>
          <GardenArt width={88}><Bloom form={form} stageIdx={sIdx} color={seasonColor(ch.season)} accent={ch.accent} resting={false} bright={false} size={88} /></GardenArt>
          <span style={{ fontFamily: UI, fontSize: 10.5, fontWeight: 700, color: T.ink, marginTop: 2 }}>{ch.label}</span>
          <span style={{ fontFamily: UI, fontSize: 9.5, color: T.muted }}>{ch.active_days} {ch.active_days === 1 ? "day" : "days"}</span>
        </button>
      );
    }), [visibleChapters]);
  const rareButtons = useMemo(() => companion && MILESTONES.filter((m) => visibleMilestones.includes(m.key)).map((m) => {
      const form = FORM_LIST.find((f) => f.key === m.form) || FORM_LIST[0];
      return (
        <button key={m.key} onClick={event => { opener.current = event.currentTarget; setOpenRare(m); }}
          style={{ background: "transparent", border: "none", cursor: "pointer", padding: 0, display: "flex", flexDirection: "column", alignItems: "center", width: 96 }}>
          <GardenArt width={88}><Bloom form={form} stageIdx={4} color={T.gold} accent={companion.accent} resting={false} bright={false} rare={m.rare} size={88} /></GardenArt>
          <span style={{ fontFamily: UI, fontSize: 10.5, fontWeight: 700, color: T.ink, marginTop: 2, textAlign: "center", lineHeight: 1.3 }}>{m.title}</span>
        </button>
      );
    }), [visibleMilestones, companion]);
  if (ownerError) return <p role="alert">We couldn’t open your garden. <button onClick={() => setActivityAttempt(n => n + 1)}>Try again</button></p>;
  if (data === null || !companion) {
    if (sharing) return <GardenSheet title="Share your companion" eyebrow="FemWell · my companion" onClose={() => setSharing(false)} opener={garden?.shareOpener || opener}>
      <p role="status">Checking your garden activity…</p>
    </GardenSheet>;
    return <div style={{ display: "flex", justifyContent: "center", padding: compact ? "24px 0" : "60px 0" }}>
      <div className="w-7 h-7 rounded-full border-2 border-t-transparent animate-spin" style={{ borderColor: T.paperDeep, borderTopColor: T.gold }} /></div>;
  }

  const phaseColor = PHASE_COLORS[phase] || T.sage;
  // The plant grows from THIS chapter's engagement (it's this chapter's plant); a new month
  // begins fresh. Past chapters are kept below in the garden.
  const stage = stageFor(data.chapterEngagement ?? data.lifetime ?? 0);
  const stageIdx = STAGES.findIndex((s) => s.key === stage.key);
  // Phase 2: the current chapter's plant form branches from the life-area she tended most this
  // chapter — unless she explicitly reshaped it, in which case her choice wins.
  const currentForm = activityError || companion.formChosen
    ? companion.form
    : (FORM_LIST.find((f) => f.key === formKeyForChapter(data.chapterTopArea, data.chapterActiveDays)) || companion.form);
  const resting = (data.gapDays == null) || (data.gapDays >= 5);
  const returning = data.gapDays != null && data.gapDays >= 5 && data.tended7 > 0;
  const stateName = activityError ? "Activity unavailable" : data.gapDays == null ? "Just planted" : (resting && !returning) ? "Resting" : stage.name;
  const stateLine = activityError ? "Some of the details are still missing. Try again below." : data.gapDays == null ? `${companion.name} is ready for its first act of care.`
    : returning ? `Welcome back. ${companion.name} kept your place — waking up with you.`
    : (resting) ? `Resting season. Nothing is lost; ${companion.name} is waiting, soft and alive.`
    : stage.line;
  // friendly nouns for "what fed your garden" (cause→effect made visible)
  const FED_NOUN = { journal: "your journal", nutrition: "what you ate & drank", checkins: "your check-in", cycle: "your cycle notes", programs: "a practice kept", planner: "the day you planned", community: "the community", reading: "time with a book", __ritual: "the line you left" };
  const fedToday = [...(tendedT ? ["__ritual"] : []), ...(data.todayAreas || [])];
  const fedWeek = [...new Set([...(tendedT ? ["__ritual"] : []), ...(data.weekAreas || [])])];
  const joinNouns = (keys) => { const w = keys.slice(0, 3).map((k) => FED_NOUN[k]).filter(Boolean); return w.length <= 1 ? (w[0] || "") : `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}`; };

  // ── COMMUNITY "Garden of Gardens" — opt-in, non-personal, presence not score ──
  // The snapshot is the ONLY thing that travels: form / stage / season / accent (+ name iff
  // she opts in to that). Never email / cycle / journal / mood / real name / user_id. The
  // Only confirmed disclosure choices update the companion and Bloomprint.
  const loadMeadow = async () => {
    setMeadowError(false);
    try {
      setMeadow(await loadSharedGarden(uid, 60, { strict: true }));
    } catch {
      setMeadowError(true);
    }
  };
  const buildSnapshot = (includeName) => ({
    form_key: currentForm.key, stage_key: stage.key, accent: companion.accent,
    season: seasonOf(data.chapterKey), display_name: includeName ? companion.name : "",
  });
  const toggleShare = async (on, withName) => {
    if (!uid || busy || (on && activityError)) return;
    setShareError("");
    setBusy(true);
    try {
      const confirmed = on ? await optIntoSharedGarden(uid, buildSnapshot(withName), withName)
        : await optOutOfSharedGarden(uid);
      setTier(confirmed);
      if (meadowOpen) loadMeadow();
    } catch {
      setTier(null);
      setShareError("We couldn’t confirm your sharing choice. Check it again before retrying.");
    } finally {
      setBusy(false);
    }
  };
  const checkSharing = async () => {
    if (!uid || busy) return;
    setBusy(true);
    try {
      setTier(await loadShareTier(uid));
      setShareError("");
      if (meadowOpen) loadMeadow();
    } catch {
      setTier(null);
      setShareError("Sharing details couldn’t load.");
    } finally {
      setBusy(false);
    }
  };
  const openMeadow = () => { setMeadowOpen(true); if (meadow === null) loadMeadow(); };

  const changeCompanion = async (action, value) => {
    if (!uid || busy) return;
    setBusy(true);
    setWriteError("");
    try {
      if (garden) {
        if (!await garden.saveCompanion(action, value)) throw new Error("Save failed");
      } else {
        await saveGardenCompanion(uid, action, value);
        setVersion(v => v + 1);
      }
      if (action === "tend") {
        setJustTended(true);
        setLeaving(false);
        setLineDraft("");
      } else if (action === "rename") setEditing(false);
    } catch {
      setWriteError("We couldn’t confirm that change. Your draft is still here.");
    } finally {
      setBusy(false);
    }
  };
  const doLeaveLine = () => changeCompanion("tend", lineDraft.trim());
  const saveName = () => changeCompanion("rename", draftName);
  const pickForm = key => changeCompanion("reshape", key);
  const openShare = event => {
    opener.current = event.currentTarget;
    if (garden?.shareOpener) garden.shareOpener.current = event.currentTarget;
    setExportFailed(false);
    setEditing(false);
    setLeaving(false);
    setSharing(true);
  };

  // SHARE as a real downloadable/shareable IMAGE — render a clean, self-contained SVG card
  // (cream bg + the live bloom markup + non-personal text) → raster to PNG → Web Share or
  // download. NOTHING personal travels with it: name + bloom + a gentle line only.
  const exportImage = async () => {
    setExportFailed(false);
    try {
      // serialize the live bloom via a clone (valid XML, proper xmlns, no duplicate attrs —
      // an <img> loads the SVG with a STRICT XML parser, so outerHTML+regex would fail)
      const bloomSvg = shareBloomRef.current && shareBloomRef.current.querySelector("svg");
      let bloomMarkup = "";
      if (bloomSvg) {
        const clone = bloomSvg.cloneNode(true);
        clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
        clone.setAttribute("width", "360");
        clone.setAttribute("height", "360");
        bloomMarkup = new XMLSerializer().serializeToString(clone);
      }
      const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const W = 720, H = 940, cxx = W / 2;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`
        + `<rect width="${W}" height="${H}" fill="${T.paper}"/>`
        + `<rect x="22" y="22" width="${W - 44}" height="${H - 44}" rx="40" fill="${T.paperHi}" stroke="${T.paperDeep}" stroke-width="2"/>`
        + `<text x="${cxx}" y="104" text-anchor="middle" font-family="Inter, Helvetica, Arial, sans-serif" font-size="22" font-weight="700" letter-spacing="5" fill="${T.muted}">FEMWELL — MY COMPANION</text>`
        + `<g transform="translate(${cxx - 180}, 150)">${bloomMarkup}</g>`
        + `<text x="${cxx}" y="612" text-anchor="middle" font-family="Georgia, 'Cormorant Garamond', serif" font-size="66" fill="${T.ink}">${esc(companion.name)}</text>`
        + `<text x="${cxx}" y="662" text-anchor="middle" font-family="Inter, Helvetica, Arial, sans-serif" font-size="24" letter-spacing="1" fill="${T.muted}">${esc(stateName)} · ${esc(currentForm.name)}</text>`
        + `<text x="${cxx}" y="742" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="30" fill="${T.inkSoft}">Grown gently, at my own pace.</text>`
        + `<text x="${cxx}" y="784" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="30" fill="${T.inkSoft}">No streaks, no scores.</text>`
        + `<text x="${cxx}" y="${H - 56}" text-anchor="middle" font-family="Inter, Helvetica, Arial, sans-serif" font-size="17" letter-spacing="1" fill="${T.muted}">A keepsake — nothing personal travels with it</text>`
        + `</svg>`;
      const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
      const img = new Image();
      const png = await new Promise((resolve, reject) => {
        img.onload = () => {
          const s = 2, c = document.createElement("canvas"); c.width = W * s; c.height = H * s;
          const ctx = c.getContext("2d"); ctx.scale(s, s); ctx.drawImage(img, 0, 0, W, H);
          URL.revokeObjectURL(url);
          c.toBlob((b) => resolve(b), "image/png");
        };
        img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
        img.src = url;
      });
      if (!png) return;
      window.__fwSharePNGBytes = png.size;       // diagnostic for verification
      const file = new File([png], `${companion.name.replace(/\s+/g, "-")}-femwell.png`, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: "My FemWell companion" }); return; } catch { /* fall through to download */ }
      }
      const dl = URL.createObjectURL(png);
      const a = document.createElement("a"); a.href = dl; a.download = file.name; document.body.appendChild(a); a.click();
      a.remove(); setTimeout(() => URL.revokeObjectURL(dl), 1500);
    } catch { setExportFailed(true); }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", position: "relative" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: compact ? 6 : 12 }}>
        <Heart size={14} />
        <Eyebrow color={T.muted}>{phase ? `${companion.name} · ${PHASE_LABEL[phase]} phase` : companion.name}</Eyebrow>
      </div>

      {!activityError && <GardenArt width={compact ? 118 : 190}><Bloom form={currentForm} stageIdx={stageIdx} color={phaseColor} accent={companion.accent} resting={resting && !returning} bright={justTended} size={compact ? 118 : 190} /></GardenArt>}

      <Script size={compact ? 24 : 32} color={T.ink} style={{ marginTop: compact ? 8 : 14 }}>{stateName}</Script>
      <Hand size={compact ? 15 : 17} color={T.muted} style={{ marginTop: 6, maxWidth: 360, lineHeight: 1.5 }}>{stateLine}</Hand>

      {/* what fed it — the connection made visible (brief on the compact home cards) */}
      {compact && !resting && fedToday.length > 0 && (
        <div style={{ fontFamily: UI, fontSize: 11, color: T.muted, marginTop: 8, maxWidth: 320, lineHeight: 1.45 }}>
          Today, {joinNouns(fedToday)} fed it
        </div>
      )}

      {/* TODAY'S BLOOM, AT A GLANCE — the first thing on /Garden (the in-app equivalent of a
          home-screen glance; a true OS widget needs native work — see summary). One calm line. */}
      {!compact && (
        <div style={{ fontFamily: UI, fontSize: 11, fontWeight: 700, letterSpacing: 0.3, color: T.muted, marginTop: 10, border: `1px solid ${T.paperDeep}`, borderRadius: 999, padding: "5px 13px", maxWidth: 360, lineHeight: 1.45 }}>
          {fedToday.length > 0 ? <>Today · {joinNouns(fedToday)} fed it</> : activityError ? <>Today · activity unavailable</> : <>Today · resting is part of it</>}
        </div>
      )}

      {!compact && (
        <>
          <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14.5, color: T.muted, marginTop: 12, maxWidth: 360, lineHeight: 1.5 }}>
            “{companion.personality.voice}”
          </div>

          {/* WHAT'S FEEDING YOUR GARDEN — real engagement shown as cause→effect */}
          <div style={{ marginTop: 18, width: "100%", maxWidth: 400, background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderLeft: `4px solid ${T.gold}`, borderRadius: 14, padding: "14px 16px", textAlign: "left" }}>
            <Eyebrow mb={8}>What's feeding your garden</Eyebrow>
            <div style={{ fontFamily: SERIF, fontSize: 15, color: T.ink, lineHeight: 1.5 }}>
              {fedToday.length > 0
                ? <>Today, <strong style={{ fontWeight: 600 }}>{joinNouns(fedToday)}</strong> fed it.</>
                : activityError ? <>Today’s activity is unavailable.</> : <>Nothing today — and that&apos;s allowed. Rest is part of how it grows.</>}
            </div>
            {!activityError && fedWeek.length > 0 && (
              <div style={{ fontFamily: UI, fontSize: 11.5, color: T.muted, marginTop: 8, lineHeight: 1.5 }}>
                This week: {joinNouns(fedWeek)} · {data.tended7} {data.tended7 === 1 ? "day" : "days"} you showed up
              </div>
            )}
            <div style={{ fontFamily: UI, fontSize: 10.5, color: T.muted, marginTop: 10, lineHeight: 1.5, opacity: 0.9 }}>
              It grows from your real self-care across the app — journalling, meals &amp; water, check-ins, your cycle, the community, your plans and practices. The acts are the tending.
            </div>
          </div>

          {/* LEAVE A LINE (a real ritual) · MAKE IT YOURS · SHARE */}
          <div style={{ display: "flex", gap: 9, flexWrap: "wrap", justifyContent: "center", marginTop: 18 }}>
            <button disabled={busy} onClick={() => { setLeaving((v) => !v); setEditing(false); }} style={{
              display: "inline-flex", alignItems: "center", gap: 7, background: T.crimson, color: T.paper,
              border: "none", borderRadius: 12, padding: "11px 18px", cursor: "pointer",
              fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase",
            }}>
              <PenLine size={14} /> Leave a line
            </button>
            <button disabled={busy} onClick={() => { setDraftName(companion.name); setEditing((e) => !e); setLeaving(false); }} style={ghost}>
              <Sprout size={13} /> Make it yours
            </button>
            <button onClick={openShare} style={ghost}>
              <Share2 size={13} /> Share
            </button>
          </div>

          {/* the ritual — one honest line, saved cross-device; counts as showing up today */}
          {writeError && <p role="alert" style={{ color: C.ink }}>{writeError}</p>}
          {archiveError && <div role="alert">Some blooms are on this device only. <button onClick={() => setActivityAttempt(n => n + 1)}>Retry sync</button></div>}
          {activityError && <div role="alert" style={{ color: C.ink }}>
            Some garden activity is unavailable. <button onClick={garden?.failed?.some(key => key !== "sharing")
              ? garden.retry : () => setActivityAttempt(n => n + 1)}>Try again</button>
          </div>}
          {leaving && (
            <div style={{ marginTop: 14, width: "100%", maxWidth: 400, background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderLeft: `4px solid ${T.gold}`, borderRadius: 14, padding: "14px 15px", textAlign: "left" }}>
              <Eyebrow mb={8}>How are you, really?</Eyebrow>
              <div style={{ display: "flex", gap: 8 }}>
                <input disabled={busy} aria-label="Leave a line" value={lineDraft} onChange={(e) => setLineDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && lineDraft.trim()) doLeaveLine(); }}
                  placeholder="One honest line…" maxLength={120} autoFocus
                  style={{ flex: 1, minWidth: 0, background: T.paper, border: `1px solid ${T.paperDeep}`, borderRadius: 8, padding: "9px 11px", fontFamily: SERIF, fontSize: 15, color: T.ink, outline: "none" }} />
                <button onClick={doLeaveLine} disabled={busy || !lineDraft.trim()} style={{ flexShrink: 0, background: lineDraft.trim() ? T.ink : T.paperDeep, color: T.paper, border: "none", borderRadius: 8, padding: "0 14px", cursor: lineDraft.trim() ? "pointer" : "default", fontFamily: UI, fontSize: 12, fontWeight: 700, textTransform: "uppercase" }}>Leave</button>
              </div>
              <div style={{ fontFamily: UI, fontSize: 10.5, color: T.muted, marginTop: 8, lineHeight: 1.5 }}>A line you leave here counts as showing up today.</div>
            </div>
          )}

          {/* reflect today's line back */}
          {tendedT && companion.tendNote && !leaving && (
            <div style={{ marginTop: 12, fontFamily: SERIF, fontStyle: "italic", fontSize: 14, color: T.inkSoft, maxWidth: 360, lineHeight: 1.5 }}>
              Today you wrote: “{companion.tendNote}”
            </div>
          )}

          {/* CHANGE editor — rename + reshape (real, persisted device-local) */}
          {editing && (
            <div style={{ marginTop: 16, width: "100%", maxWidth: 380, background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderLeft: `4px solid ${T.gold}`, borderRadius: 14, padding: "14px 15px" }}>
              <Eyebrow mb={8}>Name</Eyebrow>
              <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
                <input disabled={busy} aria-label="Companion name" value={draftName} onChange={(e) => setDraftName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") saveName(); }}
                  placeholder="Name your companion" maxLength={40} autoFocus style={{ flex: 1, minWidth: 0, background: T.paper, border: `1px solid ${T.paperDeep}`, borderRadius: 8, padding: "9px 11px", fontFamily: SERIF, fontSize: 15, color: T.ink, outline: "none" }} />
                <button onClick={saveName} disabled={busy} style={{ flexShrink: 0, background: T.ink, color: T.paper, border: "none", borderRadius: 8, padding: "0 14px", cursor: "pointer", fontFamily: UI, fontSize: 12, fontWeight: 700, textTransform: "uppercase" }}>Save</button>
              </div>
              <Eyebrow mb={8}>Form</Eyebrow>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
                {FORM_LIST.map((f) => (
                  <button key={f.key} aria-pressed={companion.form.key === f.key} onClick={() => pickForm(f.key)} disabled={busy} style={{
                    fontFamily: UI, fontSize: 11.5, fontWeight: 700, cursor: "pointer", padding: "6px 11px", borderRadius: 999,
                    border: `1px solid ${companion.form.key === f.key ? T.gold : T.paperDeep}`,
                    background: companion.form.key === f.key ? T.gold : "transparent", color: companion.form.key === f.key ? T.paper : T.ink,
                  }}>{f.name}</button>
                ))}
              </div>
            </div>
          )}

          <div style={{ marginTop: 22, display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
            <span style={{ fontFamily: UI, fontSize: 11, fontWeight: 700, letterSpacing: 0.3, color: T.muted, border: `1px solid ${T.paperDeep}`, borderRadius: 999, padding: "5px 12px" }}>
              No streaks · no scores · it never dies
            </span>
          </div>
          <div style={{ marginTop: 16, fontFamily: SERIF, fontSize: 13, color: T.muted, fontStyle: "italic", maxWidth: 380, lineHeight: 1.5 }}>
            {companion.name} grows from everything you already do — a journal line, a logged meal, a check-in, a day you planned, a practice kept, a moment in the community. Rest is part of it.
          </div>

          {/* THE ACCUMULATING GARDEN — each past month is a kept plant; tap one to revisit it */}
          {visibleChapters.length > 0 && (
            <div style={{ marginTop: 28, width: "100%", maxWidth: 440, textAlign: "left", borderTop: `1px solid ${T.paperDeep}`, paddingTop: 18 }}>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                <Eyebrow>Your garden</Eyebrow>
                <span style={{ fontFamily: UI, fontSize: 10.5, color: T.muted }}>{visibleChapters.length + 1} chapters</span>
              </div>
              {data.isFreshChapter && (
                <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13.5, color: T.inkSoft, margin: "8px 0 2px", lineHeight: 1.5 }}>
                  A new chapter — {data.chapterLabelText}. Last month&apos;s bloom is kept here; this one begins fresh.
                </div>
              )}
              <div style={{ fontFamily: UI, fontSize: 11, color: T.muted, margin: "6px 0 14px", lineHeight: 1.5 }}>
                Each month grows its own plant, and it stays — a record of the seasons you&apos;ve moved through. Tap one to revisit it.
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 14, justifyContent: "flex-start" }}>
                {chapterButtons}
              </div>
            </div>
          )}

          {/* RARE BLOOMS YOU'VE GROWN — collection, NOT score. Only ever shows what HAS grown
              (no locked/greyed missing milestones), plus a gentle "more may bloom as you go".
              Each is earned through living; tap one for its warm "look what grew" note. */}
          {visibleMilestones.length > 0 && (
            <div style={{ marginTop: 28, width: "100%", maxWidth: 440, textAlign: "left", borderTop: `1px solid ${T.paperDeep}`, paddingTop: 18 }}>
              <Eyebrow>Rare blooms you&apos;ve grown</Eyebrow>
              {newRare.length > 0 && (
                <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13.5, color: T.crimson, margin: "8px 0 2px", lineHeight: 1.5 }}>
                  Something new grew{newRare.length > 1 ? "" : ` — ${milestoneDef(newRare[0])?.title || ""}`}. Look what living made.
                </div>
              )}
              <div style={{ fontFamily: UI, fontSize: 11, color: T.muted, margin: "6px 0 14px", lineHeight: 1.5 }}>
                A few rare blooms have grown through your living — not earned by hitting a target, just by being here. Tap one to read what grew.
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 14, justifyContent: "flex-start" }}>
                {rareButtons}
              </div>
              <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 12.5, color: T.muted, marginTop: 12, lineHeight: 1.5 }}>
                More may bloom as you go — no need to chase them.
              </div>
            </div>
          )}

          {/* GARDEN OF GARDENS — a calm, anonymous meadow of OTHERS growing alongside. OPT-IN,
              off by default, strictly non-personal (form / stage / season / accent, name only if
              she chooses). No counts-as-score, no likes, no ranking — presence, not leaderboard. */}
          <div style={{ marginTop: 28, width: "100%", maxWidth: 440, textAlign: "left", borderTop: `1px solid ${T.paperDeep}`, paddingTop: 18 }}>
            <Eyebrow>A garden of gardens</Eyebrow>
            <div style={{ fontFamily: UI, fontSize: 11, color: T.muted, margin: "6px 0 12px", lineHeight: 1.5 }}>
              Others are growing alongside you. You can wander a calm, anonymous meadow of their companions — no names ranked, no counts, just presence. Yours is never shared unless you choose to.
            </div>

            {/* the opt-in toggle — explicit, off by default */}
            <div style={{ background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderLeft: `4px solid ${T.gold}`, borderRadius: 14, padding: "13px 15px" }}>
              {tier && <label style={{ display: "flex", alignItems: "flex-start", gap: 10, cursor: "pointer" }}>
                <input type="checkbox" checked={shared} disabled={busy || !tier || (activityError && !shared)} onChange={(e) => toggleShare(e.target.checked, tier === "named")}
                  style={{ marginTop: 3, width: 16, height: 16, accentColor: T.crimson, cursor: "pointer", flexShrink: 0 }} />
                <span style={{ fontFamily: SERIF, fontSize: 14.5, color: T.ink, lineHeight: 1.45 }}>
                  Add my companion to the shared garden
                  <span style={{ display: "block", fontFamily: UI, fontSize: 10.5, color: T.muted, marginTop: 3, lineHeight: 1.5 }}>
                    Only the bloom — its shape, season and colour — travels. Never your name, journal, cycle or anything personal.
                  </span>
                </span>
              </label>}
              {shared && (
                <label style={{ display: "flex", alignItems: "center", gap: 9, cursor: "pointer", marginTop: 11, paddingTop: 11, borderTop: `1px solid ${T.paperDeep}` }}>
                  <input type="checkbox" checked={tier === "named"} disabled={busy || !tier || activityError} onChange={(e) => toggleShare(true, e.target.checked)}
                    style={{ width: 15, height: 15, accentColor: T.crimson, cursor: "pointer", flexShrink: 0 }} />
                  <span style={{ fontFamily: UI, fontSize: 11.5, color: T.muted, lineHeight: 1.4 }}>
                    Include the name “{companion.name}” (optional)
                  </span>
                </label>
              )}
            </div>

            {!tier && <div role="alert" style={{ color: C.ink }}>
              <p>{shareError || "Sharing status unavailable."}</p>
              <button style={ghost} disabled={busy} onClick={checkSharing}>{busy ? "Checking…" : "Check sharing"}</button>
            </div>}
            {!meadowOpen ? (
              <button onClick={openMeadow} style={{ ...ghost, marginTop: 14, width: "100%", justifyContent: "center" }}>
                <Sprout size={13} /> Wander the meadow
              </button>
            ) : (
              <div style={{ marginTop: 16 }}>
                {meadowError ? <p role="alert">The meadow couldn’t load. <button onClick={loadMeadow}>Try again</button></p> : meadow === null ? (
                  <div style={{ fontFamily: UI, fontSize: 11, color: T.muted, textAlign: "center", padding: "12px 0" }}>Gathering the meadow…</div>
                ) : meadow.length === 0 ? (
                  <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 13.5, color: T.inkSoft, lineHeight: 1.5 }}>
                    The meadow is quiet for now. As others choose to share, blooms will appear here — you&apos;ll be in good company.
                  </div>
                ) : (
                  <>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center" }}>
                      {meadow.map((m) => {
                        const form = FORM_LIST.find((f) => f.key === m.form_key) || FORM_LIST[0];
                        const sIdx = Math.max(0, STAGES.findIndex((s) => s.key === m.stage_key));
                        return (
                          <div key={m.author_hash} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 78 }}>
                            <GardenArt width={70}><Bloom form={form} stageIdx={sIdx >= 0 ? sIdx : 3} color={seasonColor(m.season)} accent={m.accent} resting={false} bright={false} size={70} /></GardenArt>
                            {m.display_name ? <span style={{ fontFamily: UI, fontSize: 9.5, color: T.muted, marginTop: 1, textAlign: "center", lineHeight: 1.2 }}>{m.display_name}</span> : null}
                          </div>
                        );
                      })}
                    </div>
                    <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 12.5, color: T.muted, marginTop: 12, textAlign: "center", lineHeight: 1.5 }}>
                      Others, growing alongside you.
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* SHARE — a clean, full-cover, scroll-locked modal (opaque scrim → no bleed-through).
          A NON-personal keepsake: name + bloom + a gentle line only — never a journal line,
          mood, cycle, email or any private data. "Save image" rasterises it to a real PNG
          (Web Share where supported, else download). */}
      {sharing && (
        <GardenSheet title="Share your companion" eyebrow="FemWell · my companion" onClose={() => setSharing(false)} opener={garden?.shareOpener || opener}>
          {activityError ? <div role="alert">We couldn’t confirm your bloom. <button onClick={garden?.failed?.some(key => key !== "sharing")
            ? garden.retry : () => { setData(null); setActivityAttempt(n => n + 1); }}>Try again</button></div> :
          <div style={{ textAlign: "center", overflowWrap: "anywhere" }}>
            <div ref={shareBloomRef} style={{ display: "flex", justifyContent: "center" }}>
              <Bloom form={currentForm} stageIdx={stageIdx} color={phaseColor} accent={companion.accent} resting={false} bright={false} size={160} />
            </div>
            <Script size={34} color={T.ink} style={{ marginTop: 10, lineHeight: 1.1 }}>{companion.name}</Script>
            <Hand size={15} color={T.muted} style={{ marginTop: 6 }}>{stateName} · {currentForm.name}</Hand>
            <div style={{ marginTop: 16, fontFamily: SERIF, fontSize: 14, color: T.inkSoft, fontStyle: "italic", lineHeight: 1.55, padding: "0 4px" }}>
              Grown gently, at my own pace.<br />No streaks, no scores.
            </div>
            {exportFailed && <p role="alert">The image couldn’t be saved. Try again.</p>}
            <button onClick={exportImage}
              style={{ marginTop: 20, width: "100%", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, background: T.ink, color: T.paper, border: "none", borderRadius: 12, padding: "13px 18px", cursor: "pointer", fontFamily: UI, fontSize: 12.5, fontWeight: 700, letterSpacing: 0.5, textTransform: "uppercase" }}>
              <Download size={15} /> Save image
            </button>
            <div style={{ marginTop: 12, fontFamily: UI, fontSize: 10.5, color: T.muted, letterSpacing: 0.3, lineHeight: 1.5 }}>
              The image includes your companion’s name, flower and stage. Your note stays private.
            </div>
          </div>}
        </GardenSheet>
      )}

      {/* A KEPT CHAPTER — tap a past plant to revisit that season (revisit, never relive) */}
      {openChapter && (
        <GardenSheet title={openChapter.label} eyebrow="A kept chapter" onClose={() => setOpenChapter(null)} opener={opener}>
          <div style={{ textAlign: "center", overflowWrap: "anywhere" }}>
            <div style={{ display: "flex", justifyContent: "center" }}>
              <Bloom form={FORM_LIST.find((f) => f.key === (formKeyForChapter(openChapter.top_area, openChapter.active_days) || openChapter.form_key)) || FORM_LIST[0]} stageIdx={Math.max(0, STAGES.findIndex((s) => s.key === openChapter.stage_key))} color={seasonColor(openChapter.season)} accent={openChapter.accent} resting={false} bright={false} size={150} />
            </div>
            {[openChapter.life_stage, openChapter.season].filter(Boolean).length > 0 && (
              <Hand size={15} color={T.muted} style={{ marginTop: 6 }}>{[openChapter.life_stage, openChapter.season].filter(Boolean).join(" · ")}</Hand>
            )}
            <div style={{ marginTop: 14, fontFamily: SERIF, fontSize: 15, color: T.ink, lineHeight: 1.55 }}>{openChapter.summary}</div>
            <div style={{ marginTop: 14, fontFamily: UI, fontSize: 10.5, color: T.muted, letterSpacing: 0.3 }}>Kept in your garden. Nothing is lost.</div>
          </div>
        </GardenSheet>
      )}

      {/* A RARE BLOOM — tap one to read its warm "look what grew" note (collection, never score) */}
      {openRare && (
        <GardenSheet title={openRare.title} eyebrow="A rare bloom" onClose={() => setOpenRare(null)} opener={opener}>
          <div style={{ textAlign: "center", overflowWrap: "anywhere" }}>
            <div style={{ display: "flex", justifyContent: "center" }}>
              <Bloom form={FORM_LIST.find((f) => f.key === openRare.form) || FORM_LIST[0]} stageIdx={4} color={T.gold} accent={companion.accent} resting={false} bright={false} rare={openRare.rare} size={150} />
            </div>
            <div style={{ marginTop: 14, fontFamily: SERIF, fontSize: 15, color: T.ink, lineHeight: 1.55 }}>{openRare.line}</div>
            <div style={{ marginTop: 14, fontFamily: UI, fontSize: 10.5, color: T.muted, letterSpacing: 0.3 }}>Grown through living — not a score. Kept in your garden.</div>
          </div>
        </GardenSheet>
      )}
    </div>
  );
}

const ghost = {
  display: "inline-flex", alignItems: "center", gap: 7, background: "transparent", color: T.ink,
  border: `1px solid ${T.paperDeep}`, borderRadius: 12, padding: "11px 16px", cursor: "pointer",
  fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase",
};

export { Bloom };
