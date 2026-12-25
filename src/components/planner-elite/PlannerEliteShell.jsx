// PlannerEliteShell — the ELEVATED, FULLY-WIRED Planner. Self-loading against real base44 entities;
// every control persists. Rendered by Planner.jsx when shellVariant === "elite" (live /Planner) or
// the /PlannerElite test route. Craft elevated ~3 levels over the demo: lush flora hero (bouquet +
// resting creature + life-stage bloom), dimensional Clipboard cards, oxblood script headings, the full
// card language (two stacked horizontal sub-sliders per board + gold hairline divider + board ‹ › arrows
// + colour pills + accent-rim sub-cards), and tasteful reduced-motion-safe motion (breath/sway + a soft
// mount fade + tactile press).
//
// REAL DATA (no new base44 function — entities + existing dispatchers only):
//   • Blocks (Agenda/Hours/Week) → PlannerItems (create/update/delete/toggle); type+duration encoded in notes.
//   • Daily anchors (Rituals) → HabitLogs (create/update, per day, per habit_type).
//   • Intentions → PlannerItems tagged notes "intent;dom:<domain>" (persists text + domain).
//   • Invisible labour → InvisibleTask (new entity).  • Life admin → LifeAdminItem (new entity).
//   • Season of life → UserProfile.life_season (new field).  • Recovery → WearableSync / DailyCheckins (graceful fallback).
//   • Capacity / energy → derived from the real blocks + the real cycle phase (UserProfile).
import { memo, useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback, useSyncExternalStore } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import SearchResultTarget from "@/components/SearchResultTarget";
import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import { useLocalDay } from "@/hooks/useLocalDay";
import { useInRouterContext, useLocation, useNavigate } from "react-router-dom";
import { openLogger, subscribeLoggerState, getLoggerState } from "@/components/loggerState";
import { CLEAN_BG, CLEAN_CSS, C, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { changePlannerRow, checkPlannerOwner, createPlannerRow, readPlannerDay, plannerCycle, plannerPageSize } from "./plannerDay";
import { readTools, saveTool } from "./plannerTools";
import { withTimeout } from "@/utils/safeEntity";
import {
  Plus, X, Check, Mic, ChevronLeft, ChevronRight, Sun, Moon, CalendarDays, Gauge, Sparkles,
  Briefcase, Users, Heart, Coins, Smile, Leaf, Palette, Feather, ArrowRight, Trash2, Clock,
  Footprints, ListChecks, Utensils, Wind, Moon as MoonI, HeartHandshake, Layers, Timer,
  BatteryCharging, ShieldCheck, Trash, UserPlus, Repeat, Baby, Flower2, Loader,
} from "lucide-react";
import { base44 } from "@/api/base44Client";
import { T, SERIF, UI, Eyebrow } from "@/components/journal/Editorial";
import { FwFloraHero } from "@/components/brand/PageTop";
import { SummaryCard } from "@/components/brand/Card";
import { ClipboardSlider, Clipboard } from "@/components/brand/ClipboardSlider";
import { cwOf, floraKeyframes, Bouquet, Pollinator } from "@/components/brand/flora";
import { readSettingsProfile } from "@/components/profile/profileData";
import MonthlyCalendarCard from "@/components/planner/MonthlyCalendarCard";
import DayDetailSheet from "@/components/planner/DayDetailSheet";
import { lifestyleReturnLink } from "@/lib/lifestyleReturns";
import {
  lbl, subCard, focusPill, Pill, Panel, Deck, StackedCard, BoardBody, TopChrome,
  SliderArrows, fieldLabel, inputBase,
} from "@/components/brand/SliderKit";



// ── tasteful, reduced-motion-safe motion ─────────────────────────────────────
const ELITE_MOTION = `
@keyframes fwEliteIn { from { opacity:0; transform: translateY(10px); } to { opacity:1; transform:none; } }
.fw-elite-in { animation: fwEliteIn .5s cubic-bezier(.4,0,.2,1) both; }
.fw-elite-press { transition: transform .12s ease; }
.fw-elite-press:active { transform: scale(.97); }
@media (prefers-reduced-motion: reduce){ .fw-elite-in{ animation:none } .fw-elite-press{ transition:none } }
`;

const PLANNER_CSS = `
.fw-planner .fw-clipboard-track section {background:${C.surface}!important;border-color:${C.hair}!important;box-shadow:${CLEAN_SHADOW}!important}
.fw-planner .fw-clipboard-track section span {text-shadow:none!important}
.fw-planner .fw-clipboard-track button,.fw-planner .fw-topchrome,.fw-planner[role="dialog"] button {min-height:44px}
.fw-planner[role="dialog"] button {color:${C.ink};background:${C.sunk};border:1px solid ${C.hair};border-radius:12px}
.fw-planner[role="dialog"] button[aria-pressed=true] {background:${C.ink}!important;color:${C.surface}!important}
.fw-planner[role="dialog"] button[aria-pressed=true] svg {color:${C.surface}!important}
.fw-planner [role="alert"] {color:${C.crimson};font-size:14px;line-height:1.45}
.fw-planner[role="dialog"] input,.fw-planner[role="dialog"] select {background:${C.sunk}!important;color:${C.ink}!important;border-color:${C.hair}!important}
.fw-planner[role="dialog"] button:focus-visible {outline:2px solid ${C.ink};outline-offset:2px}
.fw-planner .fw-clipboard-track button:focus-visible,.fw-planner input:focus-visible {outline:2px solid ${C.ink};outline-offset:2px}
.fw-planner .fw-clipboard-track button {overflow-wrap:anywhere}
.fw-planner button[aria-pressed=true] {border-color:${C.ink}!important}
.fw-planner button:disabled {opacity:.62}
.fw-planner .fw-clipboard-track button[aria-label^="Remove intention"] {min-width:44px}
.fw-planner .fw-clipboard-track [data-planner-hour] {min-width:88px;color:${C.ink}!important}
.fw-planner .fw-clipboard-track button[aria-label^="Mark"] {min-width:44px}
.fw-planner .fw-clipboard-track button[aria-label^="Lens"] {min-height:18px}
`;

const PHASE = {
  menstrual: { label: "Menstrual", hue: "#BC2E27", mult: 0.55, note: "Slow and soft — plan light, protect rest.", bloom: "poppy", cw: "crimson" },
  follicular: { label: "Follicular", hue: "#8FAF8F", mult: 1.10, note: "Building and curious — a good day to start and be bold.", bloom: "snowdrop", cw: "sage" },
  ovulatory: { label: "Ovulatory", hue: "#D4AF37", mult: 1.20, note: "Your peak — big asks, the hard conversation.", bloom: "sunflower", cw: "gold" },
  luteal: { label: "Luteal", hue: "#8E6E8E", mult: 0.85, note: "Reflective and finishing — close loops, narrow down.", bloom: "dahlia", cw: "plum" },
};
const SEASONS = {
  steady: { label: "Steady", Icon: Flower2, mult: 1.0, note: "Your usual rhythm." },
  newbaby: { label: "New baby", Icon: Baby, mult: 0.6, note: "The bar is lower on purpose. Sustaining is the win." },
  perimenopause: { label: "Perimenopause", Icon: Leaf, mult: 0.72, note: "Flex with the day — small, sustainable moves." },
  caregiving: { label: "Caregiving", Icon: HeartHandshake, mult: 0.65, note: "Coordination is the work. Protect your reserves." },
};
const NO_CYCLE = { label: "Cycle not logged", hue: C.slate, mult: 1, note: "", bloom: "cosmos", cw: "plum" };
const TYPE_META = {
  event: { label: "Event", Icon: CalendarDays, cw: "plum", load: 1, energy: "time", cat: "personal" },
  habit: { label: "Habit", Icon: Leaf, cw: "sage", load: 0.5, energy: "routine", cat: "wellbeing" },
  med: { label: "Medication", Icon: Clock, cw: "blush", load: 0.5, energy: "reminder", cat: "reminder" },
  focus: { label: "Focus", Icon: Briefcase, cw: "plum", load: 2, energy: "deep", cat: "work" },
  task: { label: "Task", Icon: ListChecks, cw: "gold", load: 1, energy: "admin", cat: "personal" },
  life: { label: "Life", Icon: Users, cw: "sage", load: 1, energy: "social", cat: "social" },
  move: { label: "Move", Icon: Footprints, cw: "sage", load: 0.5, energy: "restorative", cat: "wellbeing" },
  meal: { label: "Meal", Icon: Utensils, cw: "blush", load: 0.5, energy: "restorative", cat: "wellbeing" },
  rest: { label: "Rest", Icon: Moon, cw: "plum", load: 0.5, energy: "rest", cat: "wellbeing" },
};
const DOMAINS = [
  { id: "career", label: "Career", Icon: Briefcase, cw: "plum", prompt: "One real move on the thing that matters." },
  { id: "friend", label: "Friendship", Icon: Users, cw: "sage", prompt: "Reach for someone — a voice note counts." },
  { id: "love", label: "Love", Icon: Heart, cw: "crimson", prompt: "A small tenderness, given or received." },
  { id: "money", label: "Money", Icon: Coins, cw: "gold", prompt: "One quiet, kind thing for future-you." },
  { id: "joy", label: "Joy", Icon: Smile, cw: "gold", prompt: "Something purely for the fun of it." },
  { id: "rest", label: "Rest", Icon: Leaf, cw: "sage", prompt: "Permission to do less, on purpose." },
  { id: "create", label: "Create", Icon: Palette, cw: "blush", prompt: "Make a little something, badly, anyway." },
  { id: "self", label: "Self", Icon: Feather, cw: "plum", prompt: "A line in your own voice — who are you today?" },
];
const domainOf = (id) => DOMAINS.find((d) => d.id === id) || DOMAINS[7];
const ANCHORS = [
  { slot: "am", habit: "anchor_sunlight_water", title: "Sunlight + water" },
  { slot: "am", habit: "anchor_move_5", title: "Move 5 minutes" },
  { slot: "am", habit: "anchor_name_intention", title: "Name today's intention" },
  { slot: "pm", habit: "anchor_phone_down", title: "Phone down by 10" },
  { slot: "pm", habit: "anchor_read_10", title: "Read 10 pages" },
];
const ADMIN_DISP = [
  { id: "delete", label: "Delete", Icon: Trash, cw: "crimson" }, { id: "delegate", label: "Delegate", Icon: UserPlus, cw: "sage" },
  { id: "automate", label: "Automate", Icon: Repeat, cw: "plum" }, { id: "do", label: "Do it", Icon: Check, cw: "gold" },
];
const RESETS = [
  { id: "move", label: "Move", Icon: Footprints, cw: "sage" }, { id: "cry", label: "A good cry", Icon: Wind, cw: "plum" }, { id: "hug", label: "A long hug", Icon: HeartHandshake, cw: "crimson" },
  { id: "create", label: "Make something", Icon: Palette, cw: "blush" }, { id: "breath", label: "Breathe", Icon: Wind, cw: "sage" }, { id: "connect", label: "Reach out", Icon: Users, cw: "gold" },
];
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const ENERGY_HOURS = HOURS.slice(7, 23);
const partOfDay = (h) => (h == null ? "Any time" : h < 12 ? "Morning" : h < 17 ? "Afternoon" : "Evening");
const fmtHour = (h) => `${h > 12 ? h - 12 : h || 12}${h >= 12 ? "pm" : "am"}`;
const fmtBlockTime = block => {
  if (block.hour == null) return "Any time";
  const minute = /^\d{1,2}:(\d{2})/.exec(String(block.time || ""))?.[1];
  return minute && minute !== "00" ? `${block.hour > 12 ? block.hour - 12 : block.hour || 12}:${minute}${block.hour >= 12 ? "pm" : "am"}` : fmtHour(block.hour);
};
function energyCurve(phaseKey) {
  if (!phaseKey) return [];
  const mult = PHASE[phaseKey].mult;
  return ENERGY_HOURS.map((h) => { const base = h < 9 ? 0.4 + (h - 7) * 0.12 : h <= 12 ? 0.7 + (h - 9) * 0.1 : h <= 15 ? 0.95 - (h - 12) * 0.13 : h <= 18 ? 0.6 + (h - 15) * 0.04 : 0.7 - (h - 18) * 0.12; return Math.max(0.12, Math.min(1, base * (0.7 + mult * 0.3))); });
}
const pad = (n) => String(n).padStart(2, "0");
const shiftDay = (day, offset) => format(addDays(parseISO(day), offset), "yyyy-MM-dd");
const dayLabel = (day, today) => {
  const label = parseISO(day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  if (day === today) return `${label} · Today`;
  return day === shiftDay(today, 1) ? `${label} · Tomorrow` : label;
};
const nowISO = () => new Date().toISOString();

export function parsePlannerPhrase(value, defaultHour) {
  const text = value.trim();
  const match = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(text)
    || /\b(?:at\s+)?(\d{1,2}):(\d{2})\b/.exec(text);
  const title = (match ? text.replace(match[0], "").trim() : text).replace(/^./, char => char.toUpperCase());
  if (!title) return null;
  if (!match) return { title, time: defaultHour == null ? null : `${pad(defaultHour)}:00` };
  const hour = Number(match[1]);
  const minute = Number(match[2] || 0);
  if (minute > 59 || hour > 23 || (match[3] && (hour < 1 || hour > 12))) return null;
  const localHour = match[3] ? hour % 12 + (match[3].toLowerCase() === "pm" ? 12 : 0) : hour;
  return { title, time: `${pad(localHour)}:${pad(minute)}` };
}
// notes encoding (no schema change): blocks "t:<type>;d:<dur>", intentions "intent;dom:<domain>"
const blkNotes = (type, dur) => `t:${type};d:${dur}`;
export function preserveBlockNotes(notes, type, dur) {
  const existing = String(notes || "");
  const withoutControls = existing.replace(/(?:^|;)t:[^;]*(?=;|$)/g, "").replace(/(?:^|;)d:\d+(?=;|$)/g, "").replace(/^;/, "");
  return `${blkNotes(type, dur)}${withoutControls ? `;${withoutControls}` : ""}`;
}
export function plannerReturnLink(block) {
  return lifestyleReturnLink(block);
}
const parseBlk = row => {
  const notes = row.notes || "";
  const type = /(?:^|;)t:(\w+)/.exec(notes)?.[1];
  const duration = Number(/(?:^|;)d:(\d+)/.exec(notes)?.[1]);
  return { type: TYPE_META[type] ? type : "task", dur: Number(row.duration_minutes) || duration || 30 };
};
const isIntent = notes => /^intent(?:;|$)/.test(notes || "");
const intNotes = (domain, notes = "") => {
  const extra = notes.replace(/^intent;?/, "").replace(/(?:^|;)dom:[^;]*(?=;|$)/, "").replace(/^;/, "");
  return `intent;dom:${domain}${extra ? `;${extra}` : ""}`;
};
const toIntention = row => ({
  id: row.id, text: row.title, domain: /(?:^|;)dom:(\w+)/.exec(row.notes || "")?.[1] || "self", _raw: row,
});
const hourOf = (time) => { const m = /^(\d{1,2})/.exec(String(time || "")); const h = m ? Number(m[1]) : 9; return h >= 0 && h <= 23 ? h : 9; };

function toBlock(row) {
  const time = row.start_time || row.time;
  return { ...row, ...parseBlk(row), time, hour: time ? hourOf(time) : null, done: !!row.is_completed, _raw: row };
}
const sortBlocks = blocks => blocks.sort((a, b) => (a.hour ?? 24) - (b.hour ?? 24) || String(a.time || "").localeCompare(String(b.time || "")));

// ════════════════════════════════════════════════════════════════════════════
export default function PlannerEliteShell() {
  const routed = useInRouterContext();
  return <SearchResultTarget kind="tasks">{routed ? <RoutedPlanner /> : <PlannerDay />}</SearchResultTarget>;
}

function RoutedPlanner() {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const origin = location.state?.plannerReturn;
  const date = origin?.date || params.get("date");
  const item = origin?.item || params.get("item");
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(parseISO(date).getTime());
  const target = useMemo(() => valid && item ? { date, item, ownerId: origin?.ownerId } : null,
    [valid, date, item, origin?.ownerId]);
  const openSource = (event, block) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || !block.user_id) return;
    event.preventDefault();
    const plannerReturn = { ownerId: block.user_id, date: block.date, item: block.id };
    // Keep the day and the source control on the originating entry, even
    // after stepping to a different date from the original Planner URL.
    navigate(location.pathname + location.search + location.hash,
      { replace: true, state: { ...location.state, plannerReturn } });
    navigate(plannerReturnLink(block).href, {
      state: { plannerReturn: { ...plannerReturn, ref: block.ref, source: block.source } },
    });
  };
  const back = location.state?.lifestylePlan ? () => navigate(-1) : null;
  return <PlannerDay key={location.key} initialDate={valid ? date : null} target={target} back={back} openSource={openSource} />;
}

function PlannerDay({ initialDate, target, back, openSource }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [draftDate, setDraftDate] = useState(null);
  const today = useLocalDay();
  const todayRef = useRef(today);
  todayRef.current = today;
  const [pendingTarget, setPendingTarget] = useState(target);
  const [missingTarget, setMissingTarget] = useState(false);
  const [blocks, setBlocks] = useState([]);
  const [anchors, setAnchors] = useState([]);
  const [anchorStatus, setAnchorStatus] = useState("loading");
  const [intentionStatus, setIntentionStatus] = useState("loading");
  const [toolWrite, setToolWrite] = useState(null);
  const [toolError, setToolError] = useState(null);
  const toolLock = useRef(false);
  const toolOwner = useRef(null);
  const toolOpener = useRef(null);
  const anchorRequest = useRef(0);
  const intentRequest = useRef(0);
  const previousDay = useRef(null);
  toolOwner.current = user?.id;
  const [intentions, setIntentions] = useState([]);
  const [invisible, setInvisible] = useState([]);
  const [admin, setAdmin] = useState([]);
  const season = profile?.life_season || "steady";
  const [recovery, setRecovery] = useState(null);
  const [listStatus, setListStatus] = useState({ invisible: "loading", admin: "loading", recovery: "loading", season: "loading" });
  const [recoveryDate, setRecoveryDate] = useState(null);
  const listRequests = useRef({});
  const [hasMore, setHasMore] = useState({});
  const profileError = listStatus.season === "failed";
  const [editBlock, setEditBlock] = useState(null);
  const [intentDraft, setIntentDraft] = useState(null);
  const [voiceOpen, setVoiceOpen] = useState(null);
  const voiceOpener = useRef(null);
  const [calOpen, setCalOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const jumpOpener = useRef(null);
  const [addLoadOpen, setAddLoadOpen] = useState(null); // 'invisible' | 'admin' | null
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const [blockError, setBlockError] = useState(false);
  const [planMessage, setPlanMessage] = useState("");
  const [creating, setCreating] = useState(false);
  const pendingCreate = useRef(new Map());
  const pendingRemove = useRef(new Set());
  const createLock = useRef(false);
  const activeDay = useRef(null);
  const logger = useSyncExternalStore(subscribeLoggerState, getLoggerState);
  const loggerOpener = useRef(null);
  const [scheduleDate, setScheduleDate] = useState(null);
  const [easeOpen, setEaseOpen] = useState(false);
  const calendarOpener = useRef(null);
  const calendarTrigger = useRef(null);
  const openCalendar = event => {
    calendarTrigger.current = event?.currentTarget || document.activeElement;
    setCalOpen(true);
  };
  const [calendarDay, setCalendarDay] = useState(null);
  const closeCalendar = () => {
    setCalendarDay(null);
    setCalOpen(false);
  };
  const openSchedule = () => {
    const target = calendarDay.dayData.ds;
    setSelectedDate(target);
    setScheduleDate(target);
  };
  const [hourReturn, setHourReturn] = useState(null);
  const date = selectedDate || draftDate || voiceOpen || editBlock?.date || loggerOpener.current?.date || today;
  const offset = differenceInCalendarDays(parseISO(date), parseISO(today));
  const label = dayLabel(date, today);
  const weekOrigin = useRef(today);
  if (!selectedDate && date === today) weekOrigin.current = today;
  activeDay.current = user?.id && `${user.id}:${date}`;
  const [blockLoading, setBlockLoading] = useState(true);
  const [nextPage, setNextPage] = useState(0);
  const [extraPageError, setExtraPageError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const pageIds = useRef(new Set());
  const [blockSaveError, setBlockSaveError] = useState("");
  const [blockSaving, setBlockSaving] = useState(false);
  const blockSaveRef = useRef(false);
  const blockLoadRef = useRef(0);
  const sliderRef = useRef(null);

  const flash = message => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2300);
  };
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const cycle = useMemo(() => plannerCycle(profile, date), [profile, date]);
  const phaseKey = cycle?.phase;
  const ph = PHASE[phaseKey] || (profileError ? { ...NO_CYCLE, label: "Cycle unavailable" } : NO_CYCLE);
  const sn = SEASONS[season] || SEASONS.steady;
  const curve = useMemo(() => energyCurve(phaseKey), [phaseKey]);
  const peakIdx = curve.indexOf(Math.max(...curve));
  const peakHour = ENERGY_HOURS[peakIdx];
  const peakLabel = peakHour != null ? fmtHour(peakHour) : null;
  const capacity = cycle && listStatus.season === "ready" ? Math.round(10 * ph.mult * sn.mult * 10) / 10 : null;
  const load = useMemo(() => {
    let l = blocks.filter((b) => !b.done).reduce((s, b) => s + (TYPE_META[b.type]?.load ?? 1), 0);
    if (offset === 0) l += intentions.length * 0.5;
    return Math.round(l * 10) / 10;
  }, [blocks, intentions, offset]);
  const pct = capacity && !blockError && !blockLoading && !nextPage &&
    (offset !== 0 || intentionStatus === "ready") ? Math.round((load / capacity) * 100) : null;
  const over = pct != null && load > capacity;

  // ── loaders ────────────────────────────────────────────────────────────────
  const loadBlocks = useCallback(async (uid, day) => {
    const request = ++blockLoadRef.current;
    setBlockLoading(true);
    setNextPage(0);
    setExtraPageError(false);
    setLoadingMore(false);
    const intentLoad = day === todayRef.current && ++intentRequest.current;
    if (intentLoad) setIntentionStatus("loading");
    try {
      const rows = await readPlannerDay(uid, day);
      const pageLength = rows.length;
      if (request !== blockLoadRef.current && !intentLoad) return;
      // A full day can omit the selected block from its first page.
      if (request === blockLoadRef.current && target?.date === day && !rows.some(row => row.id === target.item)) {
        const [selected] = await readPlannerDay(uid, day, target.item);
        if (selected) rows.push(selected);
      }
      if (target && (await withTimeout(base44.auth.me({ fresh: true }), 4500, "Account"))?.id !== uid) {
        throw new Error("Account changed");
      }

      if (intentLoad && intentLoad === intentRequest.current) {
        setIntentions(rows.filter(row => isIntent(row.notes)).map(toIntention));
        setIntentionStatus("ready");
      }
      if (request !== blockLoadRef.current) return;
      pageIds.current = new Set(rows.slice(0, pageLength).map(row => row.id));
      setNextPage(pageLength === plannerPageSize ? plannerPageSize : 0);
      setBlocks(sortBlocks(rows.filter(row => !isIntent(row.notes)).map(toBlock)));
      setBlockError(false);
    } catch {
      if (intentLoad && intentLoad === intentRequest.current) setIntentionStatus("failed");
      if (request === blockLoadRef.current) {
        setBlocks([]);
        setBlockError(true);
      }
    }
    finally { if (request === blockLoadRef.current) setBlockLoading(false); }
  }, [target]);

  const loadMoreBlocks = async () => {
    if (!nextPage || loadingMore || !user) return;
    const request = blockLoadRef.current;
    setLoadingMore(true);
    setExtraPageError(false);
    try {
      const rows = await readPlannerDay(user.id, date, undefined, nextPage);
      if (request !== blockLoadRef.current) return;
      if (rows.some(row => pageIds.current.has(row.id))) throw new Error("Repeated page");
      for (const row of rows) pageIds.current.add(row.id);
      const more = rows.filter(row => !isIntent(row.notes)).map(toBlock);
      setBlocks(previous => sortBlocks([...previous, ...more.filter(row => !previous.some(item => item.id === row.id))]));
      if (!offset) {
        const extra = rows.filter(row => isIntent(row.notes)).map(toIntention);
        setIntentions(previous => [...previous, ...extra.filter(row => !previous.some(item => item.id === row.id))]);
      }
      setNextPage(rows.length === plannerPageSize ? nextPage + plannerPageSize : 0);
    } catch {
      if (request === blockLoadRef.current) setExtraPageError(true);
    } finally {
      if (request === blockLoadRef.current) setLoadingMore(false);
    }
  };
  const loadIntentions = useCallback(async (uid, day) => {
    const request = ++intentRequest.current;
    setIntentionStatus("loading");
    try {
      const rows = await readPlannerDay(uid, day);
      if (request !== intentRequest.current) return;
      setIntentions(rows.filter(row => isIntent(row.notes)).map(toIntention));
      setIntentionStatus("ready");
    } catch {
      if (request === intentRequest.current) setIntentionStatus("failed");
    }
  }, []);

  const loadAnchors = useCallback(async (uid, day) => {
    const request = ++anchorRequest.current;
    setAnchorStatus("loading");
    try {
      const logs = await readTools("HabitLogs", uid, { date: day });
      await checkPlannerOwner(uid);
      if (request !== anchorRequest.current || day !== todayRef.current) return;
      setAnchors(ANCHORS.map(anchor => {
        const log = logs.find(row => row.habit_type === anchor.habit);
        return { ...anchor, done: !!(log?.completed || log?.is_completed), _raw: log };
      }));
      setAnchorStatus("ready");
    } catch {
      if (request === anchorRequest.current) setAnchorStatus("failed");
    }
  }, []);

  const loadList = useCallback(async (uid, kind, skip = 0) => {
    const request = (listRequests.current[kind] || 0) + 1;
    listRequests.current[kind] = request;
    const current = () => request === listRequests.current[kind];
    const status = value => setListStatus(previous => ({ ...previous, [kind]: value }));
    status("loading");
    try {
      const rows = await readTools(kind === "invisible" ? "InvisibleTask" : "LifeAdminItem", uid, {}, 50, skip);
      if (!current()) return;
      const update = kind === "invisible" ? setInvisible : setAdmin;
      update(previous => skip ? [...previous, ...rows.filter(row => !previous.some(old => old.id === row.id))] : rows);
      setHasMore(previous => ({ ...previous, [kind]: rows.length === 50 }));
      status("ready");
    } catch {
      if (current()) status("failed");
    }
  }, []);

  const loadRecovery = useCallback(async (uid, day) => {
    const request = (listRequests.current.recovery || 0) + 1;
    listRequests.current.recovery = request;
    setListStatus(previous => ({ ...previous, recovery: "loading" }));
    setRecovery(null);
    const [wearable, checkin] = await Promise.allSettled([
      readTools("WearableSync", uid, { date: day }, 1),
      readTools("DailyCheckins", uid, { date: day }, 2),
    ]);
    try {
      await checkPlannerOwner(uid);
    } catch {
      if (request === listRequests.current.recovery) {
        setRecoveryDate(day);
        setListStatus(previous => ({ ...previous, recovery: "failed" }));
      }
      return;
    }
    if (request !== listRequests.current.recovery) return;
    const wearableRow = wearable.value?.[0];
    const checkinRow = checkin.value?.length === 1 ? checkin.value[0] : null;
    const sleepParts = [wearableRow?.sleep_deep_hours, wearableRow?.sleep_rem_hours, wearableRow?.sleep_light_hours];
    const total = sleepParts.filter(Number.isFinite).reduce((sum, value) => sum + value, 0);
    const sleep = total > 0 ? Math.round(total * 10) / 10 : checkinRow?.sleep_hours;
    setRecovery({
      sleep: Number.isFinite(sleep) ? `${sleep}h` : null,
      sleepSource: total > 0 ? "Wearable" : "Check-in",
      readiness: wearableRow?.readiness_score,
      hrv: wearableRow?.hrv_ms,
    });
    const failed = wearable.status === "rejected" || checkin.status === "rejected" || checkin.value?.length > 1;
    setListStatus(previous => ({ ...previous, recovery: failed ? "failed" : "ready" }));
    setRecoveryDate(day);
  }, []);

  const loadProfile = useCallback(async uid => {
    const request = (listRequests.current.season || 0) + 1;
    listRequests.current.season = request;
    setListStatus(previous => ({ ...previous, season: "loading" }));
    try {
      const selected = await readSettingsProfile(uid);
      if (request !== listRequests.current.season) return;
      setProfile(selected);
      setListStatus(previous => ({ ...previous, season: "ready" }));
    } catch {
      if (request !== listRequests.current.season) return;
      setListStatus(previous => ({ ...previous, season: "failed" }));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const u = await withTimeout(target ? base44.auth.me({ fresh: true }) : base44.auth.me(), 3500, "Account"); if (!alive) return;
        if (!u?.id || u.error || u.ok === false || u.success === false) throw new Error("Account unavailable");
        setUser(u);
        loadProfile(u.id);
        loadList(u.id, "invisible");
        loadList(u.id, "admin");
      } catch { /* unauth / offline — render gracefully */ }
      if (alive) setLoading(false);
    })();
    return () => {
      alive = false;
      toolOwner.current = null;
      anchorRequest.current++;
      intentRequest.current++;
      listRequests.current = {};
    };
  }, [loadProfile, loadList, target, attempt]);

  useLayoutEffect(() => {
    if (!user) return;
    setAnchors([]);
    setIntentions([]);
    loadAnchors(user.id, today);
    if (activeDay.current !== `${user.id}:${today}`) {
      if (previousDay.current) loadIntentions(user.id, today);
      else setIntentionStatus("idle");
    }
    previousDay.current = today;
    return () => {
      anchorRequest.current++;
      intentRequest.current++;
    };
  }, [user, today, loadAnchors, loadIntentions]);

  useEffect(() => {
    if (!user) return;
    loadRecovery(user.id, date);
    let timer;
    const refresh = event => {
      if (event.detail?.ownerId !== user.id ||
          (event.type === "femwell:offline-confirmed" && !event.detail.entities?.includes("DailyCheckins"))) return;
      clearTimeout(timer);
      timer = setTimeout(() => loadRecovery(user.id, date), 250);
    };
    window.addEventListener("femwell:offline-confirmed", refresh);
    window.addEventListener("femwell:checkin-saved", refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("femwell:offline-confirmed", refresh);
      window.removeEventListener("femwell:checkin-saved", refresh);
    };
  }, [user, date, loadRecovery]);

  useLayoutEffect(() => {
    if (user) {
      setBlocks([]);
      setBlockError(false);
      setPlanMessage("");
      loadBlocks(user.id, date);
    }
    return () => { blockLoadRef.current++; };
  }, [date, user, loadBlocks]);

  useEffect(() => {
    if (!pendingTarget || blockLoading || blockError || !user) return;
    if (date !== pendingTarget.date || (pendingTarget.ownerId && pendingTarget.ownerId !== user.id)) {
      setPendingTarget(null);
      return;
    }
    const matching = blocks.filter(row => row.id === pendingTarget.item && row.user_id === user.id && row.date === date);
    const selector = pendingTarget.ownerId ? "[data-planner-source]" : "[data-planner-block]";
    const control = matching.length === 1 && Array.from(sliderRef.current?.querySelectorAll(selector) || [])
      .find(button => (button.dataset.plannerSource || button.dataset.plannerBlock) === pendingTarget.item);
    if (control) {
      control.focus({ preventScroll: true });
      control.scrollIntoView?.({ block: "center", inline: "nearest" });
    } else {
      setMissingTarget(true);
    }
    setPendingTarget(null);
  }, [pendingTarget, blockLoading, blockError, user, date, blocks]);

  const openHour = (hour, targetDate = date) => {
    loggerOpener.current = { hour, date: targetDate, fromCalendar: !!scheduleDate };
    openLogger("event", { date: targetDate, scope: "planner-calendar", time: `${pad(hour)}:00` });
  };
  useEffect(() => {
    if (logger.open || !loggerOpener.current || !user) return;
    const target = loggerOpener.current;
    loggerOpener.current = null;
    const saved = logger.savedEvent;
    if (target.fromCalendar && saved?.user_id === user.id) setScheduleDate(saved.date);
    if (saved?.user_id === user.id) {
      setSelectedDate(saved.date);
      if (date === saved.date) loadBlocks(user.id, saved.date);
    }
    setHourReturn({ ...target, blockId: saved?.id });
  }, [logger, user, date, loadBlocks]);

  useEffect(() => {
    if (!hourReturn || blockLoading || logger.open || blockError) return;
    const root = hourReturn.fromCalendar ? document.querySelector('[aria-label="Day schedule"]') : sliderRef.current;
    const block = hourReturn.blockId && [...(root?.querySelectorAll("[data-planner-block]") || [])]
      .find(button => button.dataset.plannerBlock === String(hourReturn.blockId));
    const slot = root?.querySelector(`[data-planner-hour="${hourReturn.hour}"]`);
    if (!block && !slot) return;
    (block || slot).focus();
    setHourReturn(null);
  }, [hourReturn, blocks, blockLoading, blockError, logger.open]);

  // ── writers (all persist) ───────────────────────────────────────────────────
  const addToDay = async (raw, kind) => {
    const t = (raw || "").trim();
    if (!t || !user || createLock.current) return false;
    const owner = activeDay.current;
    const isCurrent = () => activeDay.current === owner;
    const phrase = parsePlannerPhrase(t, peakHour);
    if (!phrase) {
      setPlanMessage("Include a title and a valid time, such as 10:30am or 15:45.");
      return false;
    }
    const { title, time } = phrase;
    const type = kind || (/walk|run|gym|move|stretch|yoga/i.test(t) ? "move" : /lunch|dinner|coffee|drinks|see |call |meet/i.test(t) ? "life" : /deep|write|focus|pitch|work/i.test(t) ? "focus" : /eat|breakfast|snack|meal/i.test(t) ? "meal" : /rest|nap|breathe|reset|wind/i.test(t) ? "rest" : "task");
    createLock.current = true;
    setCreating(true);
    setPlanMessage("");
    try {
      const row = await createPlannerRow({
        user_id: user.id, title, date, ...(time ? { time } : {}),
        category: TYPE_META[type].cat, notes: blkNotes(type, 45), is_completed: false,
        created_at: nowISO(), updated_at: nowISO(),
      }, pendingCreate.current, isCurrent);
      if (isCurrent()) {
        setBlocks(previous => sortBlocks([...previous.filter(block => block.id !== row.id), toBlock(row)]));
        flash(`Added to ${label}`);
      }
      return true;
    } catch {
      if (isCurrent()) setPlanMessage("We couldn’t confirm this block. Your draft is still here. Try again.");
      return false;
    } finally {
      createLock.current = false;
      setCreating(false);
    }
  };
  const changeBlock = async (original, patch, editing) => {
    if (!user?.id || !original?._raw || blockSaveRef.current) return;
    const owner = activeDay.current;
    const current = () => activeDay.current === owner;
    blockSaveRef.current = true;
    setBlockSaving(true);
    setBlockSaveError("");
    setPlanMessage("");
    try {
      const row = await changePlannerRow(original._raw, patch, pendingRemove.current, current);
      if (!current()) return;
      setBlocks(previous => sortBlocks(previous.flatMap(block =>
        block.id !== original.id ? [block] : row ? [toBlock(row)] : [])));
      setEditBlock(null);
      flash(row ? "Updated" : "Removed");
      return true;
    } catch (error) {
      if (!current()) return;
      const message = error?.message?.startsWith("This block changed") ? error.message
        : !patch ? "That block couldn’t be removed. Try again."
        : editing ? "That change couldn’t save. Your draft is still here." : "We couldn’t confirm that change. Try again.";
      if (editing) setBlockSaveError(message);
      else setPlanMessage(message);
    } finally {
      blockSaveRef.current = false;
      setBlockSaving(false);
    }
  };
  const toggleBlock = id => {
    const block = blocks.find(item => item.id === id);
    if (block) changeBlock(block, { is_completed: !block.done }, false);
  };
  const saveBlock = draft => {
    const original = blocks.find(block => block.id === draft.id);
    if (!original) return;
    const fields = {
      title: draft.title.trim(),
      ...(draft.hour !== original.hour ? { time: draft.hour == null ? "" : `${pad(draft.hour)}:00` }
        : original._raw.time != null ? { time: original._raw.time } : {}),
      source: original.source, ref: original.ref, repeat: original.repeat, category: original.category,
      notes: preserveBlockNotes(original.notes, draft.type, draft.dur),
      is_completed: !!draft.done,
    };
    if (draft.hour !== original.hour && original._raw.start_time) fields.start_time = fields.time;
    if (draft.type !== original.type) fields.category = TYPE_META[draft.type].cat;
    if (draft.dur !== original.dur && original.duration_minutes != null) fields.duration_minutes = draft.dur;
    return changeBlock(original, fields, true);
  };
  const deleteBlock = id => changeBlock(blocks.find(item => item.id === id), null, true);
  const editOpener = useRef(null);
  const restoreEditorFocus = () => {
    if (editOpener.current?.isConnected) editOpener.current.focus();
    else if (scheduleDate) document.querySelector('[aria-label="Day schedule"] button')?.focus();
    else sliderRef.current?.querySelector('[aria-label="Next day"]')?.focus();
  };
  const openEditor = (block, button) => {
    editOpener.current = button;
    setBlockSaveError("");
    setEditBlock(block);
  };
  const writeTool = async (kind, action, commit) => {
    if (toolLock.current || !toolOwner.current) return;
    const owner = toolOwner.current;
    const current = () => toolOwner.current === owner;
    toolLock.current = true;
    setToolWrite(kind);
    setToolError(null);
    try {
      const saved = await action(current);
      if (current()) commit(saved);
    } catch (error) {
      if (current()) setToolError({ kind, message: error.message?.startsWith("This ")
        ? error.message : "We couldn’t confirm that change. Try again." });
    } finally {
      toolLock.current = false;
      if (current()) setToolWrite(null);
    }
  };
  const toggleAnchor = habit => {
    const anchor = anchors.find(item => item.habit === habit);
    if (!anchor || anchorStatus !== "ready") return;
    const next = !anchor.done;
    const patch = {
      habit_type: habit, date: today, completed: next, updated_at: nowISO(),
      ...(anchor._raw?.is_completed != null ? { is_completed: next } : {}),
      ...(!anchor._raw ? { user_id: user.id, habit_category: "mindfulness", created_at: nowISO() } : {}),
    };
    writeTool("anchors", active => saveTool("HabitLogs", anchor._raw, patch, pendingCreate.current, active), saved => {
      if (todayRef.current !== today) return;
      setAnchors(items => items.map(item => item.habit === habit ? { ...item, done: next, _raw: saved } : item));
    });
  };

  const editIntention = (draft, opener) => {
    toolOpener.current = opener;
    setToolError(null);
    setIntentDraft({ ...draft, day: today });
  };
  const saveIntention = draft => {
    if (intentionStatus !== "ready" || !draft.text.trim()) return;
    const patch = { title: draft.text.trim(), notes: intNotes(draft.domain, draft._raw?.notes), updated_at: nowISO() };
    writeTool("intentions", active => draft._raw
      ? changePlannerRow(draft._raw, patch, pendingRemove.current, active)
      : createPlannerRow({ ...patch, user_id: user.id, date: draft.day, category: "wellbeing", is_completed: false, created_at: nowISO() }, pendingCreate.current, active),
    saved => {
      if (todayRef.current === draft.day) setIntentions(items => draft.id
        ? items.map(item => item.id === saved.id ? toIntention(saved) : item)
        : [toIntention(saved), ...items.filter(item => item.id !== saved.id)]);
      setIntentDraft(null);
      flash("Intention saved");
    });
  };
  const removeIntention = id => {
    const intention = intentions.find(item => item.id === id);
    if (!intention || intentionStatus !== "ready") return;
    writeTool("intentions", active => changePlannerRow(intention._raw, null, pendingRemove.current, active), () => {
      setIntentions(items => items.filter(item => item.id !== id));
      flash("Intention removed");
    });
  };
  const toolMessage = kind => toolError?.kind === kind ? toolError.message : "";
  const anchorState = { status: anchorStatus, busy: !!toolWrite, error: toolMessage("anchors"), retry: () => loadAnchors(user.id, today) };
  const listState = kind => ({
    status: listStatus[kind], busy: !!toolWrite, error: toolMessage(kind),
    retry: () => loadList(user.id, kind),
    more: hasMore[kind] && (() => loadList(user.id, kind, (kind === "invisible" ? invisible : admin).length)),
  });

  const openListSheet = (kind, event) => {
    toolOpener.current = event.currentTarget;
    setToolError(null);
    setAddLoadOpen(kind);
  };
  const saveListItem = (kind, item, fields) => {
    if (listStatus[kind] !== "ready") return;
    const isInvisible = kind === "invisible";
    const entity = isInvisible ? "InvisibleTask" : "LifeAdminItem";
    const update = isInvisible ? setInvisible : setAdmin;
    const patch = { ...fields, updated_at: nowISO(), ...(!item ? { user_id: user.id, created_at: nowISO() } : {}) };
    writeTool(kind, active => saveTool(entity, item, patch, pendingCreate.current, active), saved => {
      update(rows => item ? rows.map(row => row.id === saved.id ? saved : row)
        : [saved, ...rows.filter(row => row.id !== saved.id)]);
      setAddLoadOpen(null);
      flash(item ? "Change saved" : "Added");
    });
  };
  const addListItem = title => {
    const fields = addLoadOpen === "invisible" ? { carry: "You notice · track", handed: false } : { status: "open" };
    saveListItem(addLoadOpen, null, { ...fields, title: title.trim() });
  };
  const handOver = item => saveListItem("invisible", item, { handed: true, handed_to: "shared" });
  const setDisp = (item, disposition) => {
    saveListItem("admin", item, { disposition, status: disposition === "delete" ? "done" : "open" });
  };
  const changeSeason = next => {
    if (!profile || next === season) return;
    writeTool("season", active => saveTool("UserProfile", profile, { life_season: next }, pendingCreate.current, active), saved => {
      setProfile(saved);
      flash(`Season: ${SEASONS[next].label}`);
    });
  };
  const planReset = label => addToDay(`${label} reset`, "rest");
  const lighterTasks = blocks.filter(block => block.type === "task" && !block.done);
  const jumpTo = index => {
    jumpOpener.current = null;
    setJumpOpen(false);
    const slider = sliderRef.current;
    const target = slider?.querySelectorAll(".fw-clipboard-track > div > section")[index];
    if (!target) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    slider.scrollIntoView({ behavior: reduced ? "instant" : "smooth", block: "start" });
    const track = target.closest(".fw-clipboard-track");
    track.scrollLeft = target.parentElement.offsetLeft - track.offsetLeft;
    target.tabIndex = -1;
    requestAnimationFrame(() => target.focus({ preventScroll: true }));
  };

  const gold = cwOf("gold").petal, sage = cwOf("sage").petal, crimson = cwOf("crimson").petal;
  const BOARDS = [{ t: "The day", sub: "Agenda · hour-by-hour · week" }, { t: "Reserves", sub: "Load · recovery · boundaries · energy · the load" }, { t: "Rituals", sub: "Intentions · anchors · reset · focus · rhythm" }];
  // First name for the hero — but fall back to "Your day" if it looks like a handle/username
  // (contains digits or is implausibly long), so we never greet someone as "ojihalliburton57's day".
  const rawFirst = (user?.full_name || "").split(" ")[0] || "";
  const firstName = (/\d/.test(rawFirst) || rawFirst.length > 16) ? "" : (rawFirst ? rawFirst.charAt(0).toUpperCase() + rawFirst.slice(1) : "");

  if (!loading && !user) return <div className="fw-clean" style={{ ...CLEAN_BG, padding: 20 }}>
    <p role="alert">Your plan couldn’t load.</p>
    {back && <button onClick={back}>Back to Lifestyle</button>}
    <button style={{ minHeight: 44 }} onClick={() => {
      setLoading(true);
      setAttempt(value => value + 1);
    }}>Try again</button>
  </div>;

  if (loading) {
    return (
      <div style={{ ...CLEAN_BG, minHeight: "100vh", display: "grid", placeItems: "center" }}>
        <div style={{ display: "grid", placeItems: "center", gap: 12, color: T.muted }}>
          <Loader size={26} color={cwOf("sage").petal} style={{ animation: "spin 1s linear infinite" }} />
          <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
          <span style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 16 }}>Tending your day…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="fw-clean fw-planner" style={{ ...CLEAN_BG, minHeight: "100vh", overflowX: "clip", paddingBottom: "calc(96px + env(safe-area-inset-bottom))" }}>
      <style>{floraKeyframes}{ELITE_MOTION}{CLEAN_CSS}{PLANNER_CSS}</style>
      <TopChrome onJump={event => {
        jumpOpener.current = event.currentTarget;
        setJumpOpen(true);
      }} onCalendar={openCalendar} />

      <div style={{ maxWidth: 430, margin: "0 auto", padding: "16px 16px 0" }} className="fw-elite-in">
        {/* lush flora hero — phase bloom + bouquet + resting creature */}
        <PlannerArtwork firstName={firstName} bloom={ph.bloom} colorway={ph.cw} />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, margin: "2px 0 16px" }}>
          <span style={{ width: 9, height: 9, borderRadius: 99, background: ph.hue }} />
          <span style={{ fontFamily: UI, fontSize: 13, fontWeight: 700, color: T.inkSoft }}>{ph.label}{cycle && ` · Day ${cycle.day}`}{season !== "steady" ? ` · ${sn.label}` : ""}</span>
        </div>

        {profileError && <ToolStatus status="failed" name="profile" retry={() => loadProfile(user.id)} />}
        <SummaryCard eyebrow={offset === 0 ? "Today, at a glance" : label} rows={[
          { Icon: CalendarDays, label: "Your day", text: blockError ? "Plans unavailable. Try again below." : blockLoading ? "Opening this day…" : `${blocks.length}${nextPage ? "+" : ""} on the plan${peakLabel ? ` · estimated peak ${peakLabel}` : ""}`, onClick: () => jumpTo(0) },
          { Icon: Gauge, label: "Reserves", text: pct == null ? "Check your plans and recovery" : `${pct}% of a ${ph.label.toLowerCase()} day — ${over ? "a little full" : "room for more"}`, onClick: () => jumpTo(1) },
          { Icon: Layers, label: "The load", text: listStatus.admin === "failed" || listStatus.invisible === "failed" ? "Load unavailable. Try again in Reserves."
            : listStatus.admin !== "ready" || listStatus.invisible !== "ready" ? "Opening your load…"
            : `${invisible.filter(v => !v.handed).length}${hasMore.invisible ? "+" : ""} invisible · ${admin.filter(a => !a.disposition).length}${hasMore.admin ? "+" : ""} admin to triage`, onClick: () => jumpTo(1) },
        ]} />

        <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
          <button onClick={event => { voiceOpener.current = event.currentTarget; setPlanMessage(""); setVoiceOpen(date); }} className="fw-elite-press" style={focusPill(cwOf("plum").petal)}><Mic size={16} /> Speak your plan</button>
          <button onClick={openCalendar} className="fw-elite-press" style={focusPill(gold)}><CalendarDays size={16} /> Plan a day</button>
        </div>

        <div ref={sliderRef} style={{ marginTop: 16, position: "relative" }}>
          <SliderArrows sliderRef={sliderRef} />
          <ClipboardSlider hint="Slide your planner →" accent={gold}>

            <Clipboard title="The day" sub="BUILD IT · TEND IT TO YOUR ENERGY" accent={gold} flower={ph.bloom === "sunflower" ? "sunflower" : "rose"} idx="cb-day" titleColor={C.ink}>
              <BoardBody>
                {back && <button type="button" onClick={back} style={{ ...inputBase, minHeight: 44, marginBottom: 8, display: "flex", alignItems: "center", gap: 6 }}>
                  <ChevronLeft size={16} aria-hidden="true" /> Back to Lifestyle
                </button>}
                <DateStepper label={label} onStep={step => setSelectedDate(shiftDay(date, step))} phase={ph} pct={pct} over={over} />
                {missingTarget && target.date === date && <p role="alert">We couldn’t find that plan on this day.</p>}
                <AddInline onAdd={addToDay} busy={creating} dayName={label.split(" · ").pop()}
                  onDraft={value => setDraftDate(value ? date : null)} />
                {planMessage && !voiceOpen && <p role="alert">{planMessage}</p>}
                <div style={{ flex: 1, minHeight: 0 }}>
                  <Deck accent={gold}>
                    <Panel label="Agenda" Icon={ListChecks} accent={gold}>
                      {blockError && <p role="alert">Your blocks couldn’t load. <button onClick={() => user?.id && loadBlocks(user.id, date)}>Try again</button></p>}
                      {blockLoading ? <p role="status">Opening this day…</p> : <Agenda blocks={blocks} anchors={anchors} peakIdx={peakIdx} phase={ph}
                        offset={offset} dataUnavailable={blockError} onToggle={toggleBlock} onEdit={openEditor} onAnchor={toggleAnchor}
                        anchorState={anchorState} linkedDay={target?.date === date} openSource={openSource} />}
                      {extraPageError && <p role="alert">The rest of this day couldn’t load.</p>}
                      {nextPage > 0 && <button style={actionButton} disabled={loadingMore} onClick={loadMoreBlocks}>
                        {loadingMore ? "Loading more…" : extraPageError ? "Try again" : "Load earlier blocks"}
                      </button>}
                    </Panel>
                    <Panel label="Hour by hour" Icon={Clock} accent={gold}>
                      {blockLoading ? <p role="status">Opening this day…</p> : blockError
                        ? <p>Plans unavailable. Retry in Agenda.</p>
                        : <Hours key={date} blocks={blocks} peakHour={peakHour} onEdit={openEditor} onAddHour={openHour} />}
                    </Panel>
                    <Panel label="The week" Icon={CalendarDays} accent={gold}>
                      <Week active={date} today={today} origin={weekOrigin.current} onPick={setSelectedDate} blockCount={blockLoading || blockError || nextPage ? null : blocks.length} profile={profile} />
                    </Panel>
                  </Deck>
                </div>
              </BoardBody>
            </Clipboard>

            <Clipboard title="Reserves" sub="TWO TOPICS · EACH SLIDES SIDEWAYS" accent={sage} flower="snowdrop" idx="cb-res" titleColor={C.ink}>
              <BoardBody>
                <StackedCard topAccent={sage} bottomAccent={cwOf("plum").petal}
                  top={[
                    <Panel key="load" label="Load" Icon={Gauge} accent={sage}><LoadLens load={load} capacity={capacity} pct={pct} over={over} onEase={over && lighterTasks.length ? () => setEaseOpen(true) : null} /></Panel>,
                    <Panel key="rec" label="Recovery" Icon={MoonI} accent={sage}><RecoveryLens recovery={recoveryDate === date ? recovery : null}
                      status={recoveryDate === date ? listStatus.recovery : "loading"} retry={() => loadRecovery(user.id, date)}
                      busy={creating} onPlanRest={() => addToDay("Rest — protected", "rest")} /></Panel>,
                    <Panel key="bound" label="Boundaries" Icon={ShieldCheck} accent={sage}><BoundariesLens season={season} setSeason={changeSeason} profile={profile}
                      status={listStatus.season} error={toolMessage("season")} retry={() => loadProfile(user.id)} busy={!!toolWrite} /></Panel>,
                  ]}
                  bottom={[
                    <Panel key="energy" label="Energy" Icon={BatteryCharging} accent={cwOf("plum").petal}><EnergyLens curve={curve} peakIdx={peakIdx} peakLabel={peakLabel} phase={ph} /></Panel>,
                    <Panel key="inv" label="Invisible labour" Icon={Layers} accent={cwOf("plum").petal}><InvisibleLens items={invisible} state={listState("invisible")} onHand={handOver} onAdd={event => openListSheet("invisible", event)} /></Panel>,
                    <Panel key="admin" label="Life admin" Icon={ListChecks} accent={cwOf("plum").petal}><AdminLens items={admin} state={listState("admin")} onDisp={setDisp} onAdd={event => openListSheet("admin", event)} /></Panel>,
                  ]} />
              </BoardBody>
            </Clipboard>

            <Clipboard title="Rituals" sub="TWO TOPICS · EACH SLIDES SIDEWAYS" accent={crimson} flower="poppy" idx="cb-rit" titleColor={C.ink}>
              <BoardBody>
                <StackedCard topAccent={crimson} bottomAccent={gold}
                  top={[
                    <Panel key="today" label="Today's intentions" Icon={Sparkles} accent={crimson}><Intentions intentions={intentions} phaseKey={plannerCycle(profile, today)?.phase} onEdit={editIntention} onRemove={removeIntention} busy={!!toolWrite} error={toolMessage("intentions")} status={intentionStatus} retry={() => date === today ? loadBlocks(user.id, today) : loadIntentions(user.id, today)} /></Panel>,
                    <Panel key="anchors" label="Anchors" Icon={Sun} accent={crimson}><AnchorsLens anchors={anchors} onToggle={toggleAnchor} state={anchorState} /></Panel>,
                  ]}
                  bottom={[
                    <Panel key="reset" label="Reset" Icon={Wind} accent={gold}><ResetLens onPlan={planReset} /></Panel>,
                    <Panel key="focus" label="Focus" Icon={Timer} accent={gold}><FocusLens blocks={blocks} /></Panel>,
                  ]} />
              </BoardBody>
            </Clipboard>

          </ClipboardSlider>
        </div>

        <PlannerFooter hue={ph.hue} colorway={ph.cw} />
        <p style={{ textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 15, color: T.muted, margin: "6px auto 0", maxWidth: 300, lineHeight: 1.55 }}>A planned day is a tended one. Only the few things that are truly yours.</p>
      </div>

      {intentDraft && <IntentionSheet draft={intentDraft} busy={!!toolWrite} error={toolMessage("intentions")}
        restoreFocus={() => toolOpener.current?.focus()} onClose={() => !toolWrite && setIntentDraft(null)} onSave={saveIntention} />}
      {voiceOpen && <VoiceSheet day={label} peakHour={peakHour} restoreFocus={() => voiceOpener.current?.focus()}
        onClose={() => !creating && setVoiceOpen(false)} onParse={async text => {
          if (await addToDay(text)) setVoiceOpen(false);
        }} busy={creating} error={planMessage} />}
      {jumpOpen && <SheetShell title="Jump to" eyebrowText="This page" onClose={() => setJumpOpen(false)}
        restoreFocus={() => jumpOpener.current?.focus()}>
        <div style={{ display: "grid", gap: 8 }}>
          {BOARDS.map((board, index) => <button key={board.t} style={{ ...actionButton, textAlign: "left", justifyContent: "start" }}
            onClick={() => jumpTo(index)}>
            <div><strong>{board.t}</strong><div style={{ color: C.slate }}>{board.sub}</div></div>
          </button>)}
        </div>
      </SheetShell>}
      {calOpen && !logger.open && !scheduleDate && <CalendarOverlay user={user} profile={profile} onClose={closeCalendar}
        restoreFocus={() => calendarTrigger.current?.focus({ preventScroll: true })}
        selectedDay={calendarDay} setSelectedDay={setCalendarDay} onSchedule={openSchedule} opener={calendarOpener} />}
      {scheduleDate && !logger.open && <SheetShell title="Day schedule" eyebrowText={scheduleDate}
        onClose={() => setScheduleDate(null)} restoreFocus={() => document.querySelector("[data-open-schedule]")?.focus()}>
        {blockLoading || date !== scheduleDate ? <p role="status">Opening this day…</p>
          : blockError ? <p role="alert">Your blocks couldn’t load. <button onClick={() => loadBlocks(user.id, date)}>Try again</button></p>
          : <Hours key={date} blocks={blocks} peakHour={peakHour} onEdit={openEditor} onAddHour={openHour} />}
      </SheetShell>}
      {easeOpen && <SheetShell title="Ease your load" eyebrowText={label} onClose={() => setEaseOpen(false)}>
        <p>Select one task to review. You can edit it or choose Remove.</p>
        <div style={{ display: "grid", gap: 8 }}>
          {lighterTasks.map(block => <button key={block.id} onClick={() => {
            setEaseOpen(false);
            openEditor(block);
          }} style={{ textAlign: "left", padding: "10px 12px", overflowWrap: "anywhere" }}>
            {fmtBlockTime(block)} · {block.title}
          </button>)}
        </div>
      </SheetShell>}
      {editBlock && <BlockSheet openSource={openSource} restoreFocus={restoreEditorFocus} draft={editBlock} peakHour={ENERGY_HOURS[peakIdx]} busy={blockSaving} error={blockSaveError} onClose={() => !blockSaving && setEditBlock(null)} onSave={saveBlock} onDelete={() => deleteBlock(editBlock.id)} />}
      {addLoadOpen && <AddLoadSheet kind={addLoadOpen} busy={!!toolWrite} error={toolMessage(addLoadOpen)}
        restoreFocus={() => toolOpener.current?.focus()} onClose={() => !toolWrite && setAddLoadOpen(null)} onAdd={addListItem} />}
      {toast && <div role="status" className="fw-elite-in" style={{ position: "fixed", left: "50%", bottom: "calc(110px + env(safe-area-inset-bottom))", transform: "translateX(-50%)", zIndex: 9999, background: T.ink, color: T.paperHi, fontFamily: UI, fontSize: 13, fontWeight: 600, padding: "10px 16px", borderRadius: 999, boxShadow: "0 4px 16px rgba(11,8,5,0.3)" }}>{toast}</div>}
    </div>
  );
}

// ── lens components (real-data-driven) ───────────────────────────────────────
const PlannerArtwork = memo(function PlannerArtwork({ firstName, bloom, colorway }) {
  return (
    <>
        <FwFloraHero title={firstName ? `${firstName}'s day` : "Your day"} colorway={colorway} bloom={bloom} flankL="iris" flankR="daffodil" titleColor={C.ink}
          line="One day, tended to your energy. Build it, hold what matters, and leave room to rest." />
        <div style={{ display: "flex", justifyContent: "center", marginTop: -6, marginBottom: 2 }}>
          <Bouquet items={[{ form: bloom, colorway: colorway }, { form: "fern", colorway: "sage" }, { form: "snowdrop", colorway: "cream" }]} size={150} animate idx="elite-bq" />
        </div>
    </>
  );
});

const PlannerFooter = memo(function PlannerFooter({ hue, colorway }) {
  return (
        <div style={{ display: "grid", placeItems: "center", margin: "18px 0 0" }}><Pollinator kind="butterfly" size={34} color={hue} color2={cwOf(colorway).tip} pattern="bands" animate idx="elite-close" /></div>
  );
});

function SheetShell({ title, eyebrowText, onClose, restoreFocus, children }) {
  return (
    <Dialog.Root open onOpenChange={open => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay style={{ position: "fixed", inset: 0, background: "rgba(25,21,16,.32)", zIndex: 9990 }} />
        <Dialog.Content className="fw-clean fw-planner" aria-label={title} aria-describedby={undefined}
          onOpenAutoFocus={event => {
            const dayButton = event.currentTarget?.querySelector("[data-open-schedule]");
            if (dayButton) {
              event.preventDefault();
              dayButton.focus();
            }
          }}
          onCloseAutoFocus={event => {
            if (restoreFocus) {
              event.preventDefault();
              restoreFocus();
            }
          }}
          style={{ position: "fixed", zIndex: 9991, bottom: 0, insetInline: 0, margin: "auto", maxWidth: 500,
            background: C.surface, boxShadow: CLEAN_SHADOW, borderRadius: "24px 24px 0 0",
            maxHeight: "88dvh", overflowY: "auto", padding: "18px 18px max(24px, env(safe-area-inset-bottom))" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
            <div><span style={{ color: C.slate }}>{eyebrowText}</span><Dialog.Title style={{ margin: 0, fontSize: 24 }}>{title}</Dialog.Title></div>
            <button aria-label={`Close ${title.toLowerCase()}`} onClick={onClose} style={{ minWidth: 44, background: C.sunk, borderRadius: 22 }}><X size={18} /></button>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function CalendarOverlay({ user, profile, onClose, selectedDay, setSelectedDay, onSchedule, opener, restoreFocus }) {
  const [refreshKey, setRefreshKey] = useState(0);
  const back = () => {
    setSelectedDay(null);
    requestAnimationFrame(() => document.querySelector(`[data-planner-date="${opener.current}"]`)?.focus());
  };
  return (
    <SheetShell title="Calendar" eyebrowText="Plan a day" onClose={selectedDay ? back : onClose}
      restoreFocus={selectedDay ? undefined : restoreFocus}>
      <div inert={selectedDay ? true : undefined}>
        <MonthlyCalendarCard initialDate={selectedDay?.day} userId={user.id} profile={profile} refreshKey={refreshKey}
          onDayPress={(day, dayData) => {
            opener.current = dayData.ds;
            setSelectedDay({ day, dayData });
          }} />
      </div>
      {selectedDay && <DayDetailSheet date={selectedDay.day} dayData={selectedDay.dayData} userId={user.id}
        onSchedule={onSchedule} onClose={back} onDataChanged={() => setRefreshKey(value => value + 1)} />}
    </SheetShell>
  );
}

function DateStepper({ label, onStep, phase, pct, over }) {
  const barColor = over ? T.crimson : pct >= 85 ? T.gold : cwOf("sage").petal;
  return (
    <div style={{ marginBottom: 10, flexShrink: 0 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <button onClick={() => onStep(-1)} aria-label="Previous day" className="fw-elite-press" style={{ width: 30, height: 30, borderRadius: 999, border: `1px solid ${T.paperDeep}`, background: T.paperHi, color: T.inkSoft, cursor: "pointer", display: "grid", placeItems: "center" }}><ChevronLeft size={16} /></button>
        <span style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 18, fontWeight: 600, color: T.ink }}>{label}</span>
        <button onClick={() => onStep(1)} aria-label="Next day" className="fw-elite-press" style={{ width: 30, height: 30, borderRadius: 999, border: `1px solid ${T.paperDeep}`, background: T.paperHi, color: T.inkSoft, cursor: "pointer", display: "grid", placeItems: "center" }}><ChevronRight size={16} /></button>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ width: 8, height: 8, borderRadius: 99, background: phase.hue, flexShrink: 0 }} />
        <span style={{ fontSize: 13, color: C.ink }}>{phase.label}</span>
        {pct != null && <>
        <span style={{ flex: 1, height: 6, borderRadius: 99, background: "rgba(58,44,26,0.10)", overflow: "hidden", position: "relative" }}>
          <span style={{ position: "absolute", inset: 0, width: `${Math.min(130, pct) / 130 * 100}%`, background: barColor, transition: "width .3s" }} />
          <span style={{ position: "absolute", top: 0, left: `${100 / 130 * 100}%`, height: "100%", width: 2, background: "rgba(58,44,26,0.28)" }} />
        </span>
        <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: barColor, flexShrink: 0 }}>{pct}% full</span></>}
      </div>
    </div>
  );
}
function AddInline({ onAdd, dayName, busy, onDraft }) {
  const [text, setText] = useState("");
  const update = value => { setText(value); onDraft(value.trim()); };
  const submit = async () => {
    if (!text.trim() || busy) return;
    if (await onAdd(text)) update("");
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 7, padding: "6px 6px 6px 12px", borderRadius: 999, background: T.paper, border: `1px solid ${T.paperDeep}`, marginBottom: 10, flexShrink: 0 }}>
      <input disabled={busy} aria-label={`Add to ${dayName}`} value={text} onChange={(e) => update(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} placeholder={`Add to ${dayName.toLowerCase()}…`} style={{ flex: 1, minWidth: 0, border: "none", background: "transparent", outline: "none", fontFamily: SERIF, fontSize: 15, color: T.ink }} />
      <button disabled={busy || !text.trim()} onClick={submit} aria-label="Add to your day" className="fw-elite-press" style={{ width: 34, height: 34, borderRadius: 999, flexShrink: 0, background: cwOf("gold").petal, border: "none", color: "#fff", display: "grid", placeItems: "center", cursor: "pointer" }}><Plus size={16} /></button>
    </div>
  );
}
function Agenda({ blocks, anchors, peakIdx, phase, offset, onToggle, onEdit, onAnchor, anchorState, dataUnavailable = false, linkedDay, openSource }) {
  const [visible, setVisible] = useState(24);
  const shown = linkedDay ? blocks : blocks.slice(0, visible);
  const groups = ["Morning", "Afternoon", "Evening", "Any time"];
  const byGroup = groups.map((g) => ({ g, items: shown.filter((b) => partOfDay(b.hour) === g) })).filter((x) => x.items.length);
  return (
    <div style={{ flex: 1 }}>
      {offset === 0 && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ ...lbl, marginBottom: 6 }}>Daily anchors</div>
          <ToolStatus {...anchorState} name="anchors" />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {anchors.map((a) => (
              <button key={a.habit} disabled={anchorState.busy} aria-pressed={a.done} onClick={() => onAnchor(a.habit)} className="fw-elite-press" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 10px", borderRadius: 999, cursor: "pointer", background: a.done ? `${cwOf("sage").petal}1F` : T.paperHi, border: `1px solid ${a.done ? cwOf("sage").petal : T.paperDeep}`, fontFamily: UI, fontSize: 13, fontWeight: 600, color: a.done ? T.muted : T.inkSoft }}>
                {a.slot === "am" ? <Sun size={12} color={cwOf("gold").petal} /> : <Moon size={12} color={cwOf("plum").petal} />}
                <span style={{ textDecoration: a.done ? "line-through" : "none" }}>{a.title}</span>{a.done && <Check size={12} color={cwOf("sage").petal} />}
              </button>
            ))}
          </div>
        </div>
      )}
      {byGroup.length === 0 && !dataUnavailable && <div style={{ textAlign: "center", padding: "24px 8px", fontFamily: SERIF, fontStyle: "italic", fontSize: 15, color: T.muted }}>Nothing planned yet — a soft, open day. Add the first thing above, or speak it.</div>}
      {byGroup.map(({ g, items }) => (
        <div key={g} style={{ marginBottom: 10 }}>
          <div style={{ ...lbl, color: phase.hue, marginBottom: 6 }}>{g}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {items.map((b) => {
              const tm = TYPE_META[b.type] || TYPE_META.task, tcw = cwOf(tm.cw).petal;
              const peak = peakIdx >= 0 && !b.done && b.hour >= ENERGY_HOURS[peakIdx] - 1 && b.hour <= ENERGY_HOURS[peakIdx] + 2;
              return (
                <div key={b.id} style={{ display: "flex", alignItems: "center", gap: 9, ...subCard(tcw), padding: "7px 10px", background: T.paperHi }}>
                  <button onClick={() => onToggle(b.id)} aria-label={b.done ? "Mark not done" : "Mark done"} className="fw-elite-press" style={{ width: 22, height: 22, borderRadius: 7, flexShrink: 0, cursor: "pointer", border: `1.5px solid ${b.done ? cwOf("sage").petal : T.paperDeep}`, background: b.done ? cwOf("sage").petal : "transparent", display: "grid", placeItems: "center" }}>{b.done && <Check size={12} color="#fff" />}</button>
                  <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: T.muted, width: 46, flexShrink: 0 }}>{fmtBlockTime(b)}</span>
                  <button data-planner-block={b.id} onClick={event => onEdit(b, event.currentTarget)} style={{ flex: 1, minWidth: 0, textAlign: "left", background: "transparent", border: "none", cursor: "pointer", padding: 0 }}>
                    <div style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: b.done ? T.muted : T.ink, textDecoration: b.done ? "line-through" : "none", lineHeight: 1.2 }}>{b.title}</div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 1, flexWrap: "wrap" }}>
                      <tm.Icon size={11} color={tcw} /><span style={{ fontFamily: UI, fontSize: 12, fontWeight: 600, color: T.muted }}>{tm.label}</span>
                      <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: tcw, background: `${tcw}1A`, borderRadius: 999, padding: "0 7px" }}>{tm.energy}</span>
                      {peak && <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: phase.hue }}>· peak</span>}
                    </div>
                  </button>
                  {plannerReturnLink(b) && <a href={plannerReturnLink(b).href} data-planner-source={b.id} onClick={event => openSource?.(event, b)} aria-label={`${plannerReturnLink(b).label}: ${b.title}`} style={{ display: "grid", placeItems: "center", minWidth: 44, minHeight: 44, color: tcw, flexShrink: 0 }}><ArrowRight size={16} aria-hidden="true" /></a>}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {shown.length < blocks.length && <button type="button" style={actionButton}
        onClick={() => setVisible(value => value + 24)}>Show more of this day</button>}
      <p style={{ marginTop: "auto", paddingTop: 8, fontFamily: SERIF, fontStyle: "italic", fontSize: 13, color: T.muted }}>Tap a block to edit · tick to complete · the dot is its energy.</p>
    </div>
  );
}
function Hours({ blocks, peakHour, onEdit, onAddHour }) {
  const [visible, setVisible] = useState({});
  const byHour = useMemo(() => {
    const map = new Map();
    for (const block of blocks) {
      if (!map.has(block.hour)) map.set(block.hour, []);
      map.get(block.hour).push(block);
    }
    return map;
  }, [blocks]);
  return (
    <div style={{ flex: 1 }}>
      {HOURS.map((h) => {
        const here = byHour.get(h) || [];
        const shown = visible[h] || 8;
        const isPeak = h === peakHour;
        return (
          <div key={h} style={{ display: "grid", gridTemplateColumns: "42px 1fr", gap: 8, alignItems: "start", minHeight: 30, padding: "2px 0", borderTop: `1px solid ${T.paperDeep}55` }}>
            <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: isPeak ? PHASE.follicular.hue : T.muted, paddingTop: 5, textAlign: "right" }}>{fmtHour(h)}</span>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, paddingBottom: 3 }}>
              {here.length === 0
                ? <button data-planner-hour={h} aria-label={`Add at ${fmtHour(h)}`} onClick={() => onAddHour(h)} style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 9px", borderRadius: 999, border: `1px dashed ${T.paperDeep}`, background: "transparent", color: T.muted, fontFamily: UI, fontSize: 12, fontWeight: 700, cursor: "pointer" }}><Plus size={11} /> Add</button>
                : here.slice(0, shown).map((b) => { const tm = TYPE_META[b.type] || TYPE_META.task, tcw = cwOf(tm.cw).petal; return (
                    <button key={b.id} data-planner-block={b.id} onClick={event => onEdit(b, event.currentTarget)} style={{ display: "flex", alignItems: "center", gap: 7, padding: "6px 9px", borderRadius: 10, background: `${tcw}1A`, borderLeft: `3px solid ${tcw}`, border: "none", cursor: "pointer", textAlign: "left" }}>
                      <tm.Icon size={12} color={tcw} style={{ flexShrink: 0 }} /><span style={{ fontFamily: SERIF, fontSize: 14, fontWeight: 600, color: T.ink, textDecoration: b.done ? "line-through" : "none" }}>{fmtBlockTime(b)} · {b.title}</span>
                      <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 600, color: T.muted, marginLeft: "auto" }}>{b.dur}m</span></button>); })}
              {here.length > shown && <button type="button" style={actionButton}
                onClick={() => setVisible(previous => ({ ...previous, [h]: shown + 8 }))}>
                Show more at {fmtHour(h)}
              </button>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
function Week({ active, today, origin, onPick, blockCount, profile }) {
  const offset = differenceInCalendarDays(parseISO(active), parseISO(origin));
  const start = shiftDay(origin, Math.floor(offset / 7) * 7);
  return (
    <div style={{ flex: 1 }}>
      <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14, color: T.muted, marginBottom: 10 }}>{profile?.last_period_start_date ? "Your week at a glance. Each colour shows an estimated phase." : "Pick a day to plan. Log a period to see estimated phases."}</div>
      <div style={{ display: "flex", gap: 5 }}>
        {Array.from({ length: 7 }, (_, index) => {
          const day = shiftDay(start, index);
          const phase = plannerCycle(profile, day);
          const hue = PHASE[phase?.phase]?.hue || C.hair;
          const dd = parseISO(day);
          const wd = dd.toLocaleDateString("en-GB", { weekday: "short" }).slice(0, 2); const isActive = day === active;
          return (
            <button key={day} aria-label={dayLabel(day, today)} aria-pressed={isActive} onClick={() => onPick(day)} className="fw-elite-press" style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 5, padding: "8px 1px", borderRadius: 11, cursor: "pointer", background: isActive ? `${hue}1F` : "transparent", border: isActive ? `1.5px solid ${hue}` : `1px solid ${T.paperDeep}` }}>
              <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: isActive ? T.ink : T.muted }}>{wd}</span>
              <span style={{ fontFamily: UI, fontSize: 15, fontWeight: 700, color: T.ink }}>{dd.getDate()}</span>
              <span style={{ width: 7, height: 7, borderRadius: 99, background: hue }} />
              <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: T.muted }}>{isActive ? (blockCount || "–") : "·"}</span>
            </button>
          );
        })}
      </div>
      <div style={{ display: "flex", gap: 10, margin: "12px 0", flexWrap: "wrap" }}>
        {Object.entries(PHASE).map(([k, v]) => <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontFamily: UI, fontSize: 12, fontWeight: 600, color: T.muted }}><span style={{ width: 7, height: 7, borderRadius: 99, background: v.hue }} /> {v.label}</span>)}
      </div>
      <div style={{ ...subCard(cwOf("gold").petal), marginTop: "auto" }}><p style={{ fontFamily: SERIF, fontSize: 15, color: T.ink, margin: 0, lineHeight: 1.45 }}>Tap a day to plan it. For the wider month, open the calendar.</p></div>
    </div>
  );
}
function EnergyLens({ curve, peakIdx, peakLabel, phase }) {
  if (!curve.length) return <p>Log a period to see your estimated energy pattern.</p>;
  const max = Math.max(...curve);
  return (
    <div style={{ flex: 1 }}>
      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 10px" }}>Your energy rises and dips through the day. {phase.note}</p>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 46, margin: "2px 0 5px" }}>{curve.map((v, i) => <div key={i} style={{ flex: 1, height: `${(v / max) * 100}%`, borderRadius: "3px 3px 0 0", background: i === peakIdx ? phase.hue : cwOf("sage").petal, opacity: i === peakIdx ? 1 : 0.42 }} />)}</div>
      <div style={{ display: "flex", justifyContent: "space-between", fontFamily: UI, fontSize: 12, fontWeight: 600, color: T.muted, marginBottom: 10 }}><span>7am</span><span>peak · {peakLabel}</span><span>10pm</span></div>
      <Eyebrow color={cwOf("sage").petal}>Match the task to the energy</Eyebrow>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "8px 0 10px" }}><Pill cw="plum">deep → your peak</Pill><Pill cw="gold">admin → the dip</Pill><Pill cw="sage">restorative → anytime</Pill></div>
      <div style={{ ...subCard(cwOf("sage").petal), background: `${cwOf("sage").petal}10` }}><p style={{ fontFamily: SERIF, fontSize: 14, color: T.ink, margin: 0, lineHeight: 1.4 }}>Bright window ~{peakLabel}. Plant the boldest thing there.</p></div>
    </div>
  );
}
function LoadLens({ load, capacity, pct, over, onEase }) {
  if (pct == null) return <p>Check your plans and log a period to see your estimated capacity.</p>;
  const barColor = over ? T.crimson : pct >= 85 ? T.gold : cwOf("sage").petal;
  return (
    <div style={{ flex: 1 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 8 }}><span style={{ fontFamily: SERIF, fontSize: 18, fontWeight: 600, color: T.ink }}>How full is this day?</span><span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: barColor }}>{pct}%</span></div>
      <div style={{ height: 9, borderRadius: 99, background: "rgba(58,44,26,0.08)", overflow: "hidden", position: "relative", marginBottom: 10 }}><div style={{ position: "absolute", inset: 0, width: `${Math.min(130, pct) / 130 * 100}%`, background: barColor, transition: "width .3s" }} /><div style={{ position: "absolute", top: 0, left: `${100 / 130 * 100}%`, height: "100%", width: 2, background: "rgba(58,44,26,0.28)" }} /></div>
      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>{over ? `A little over your estimated capacity. Review one task to make room.` : `Within capacity — you've planned ${load} of about ${capacity} units of energy.`}</p>
      <div style={{ ...subCard(cwOf("plum").petal), marginBottom: 10 }}><div style={{ ...lbl, color: cwOf("plum").petal, marginBottom: 3 }}>The finitude question</div><p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 16, color: T.ink, margin: 0, lineHeight: 1.4 }}>What are you deliberately <b>not</b> doing today?</p></div>
      {onEase ? <div style={{ marginTop: "auto" }}><Pill Icon={ArrowRight} cw="plum" filled onClick={onEase}>Ease this day's load</Pill></div> : over ? <p>Review your blocks in Agenda.</p> : <p style={{ marginTop: "auto", fontFamily: SERIF, fontStyle: "italic", fontSize: 13, color: T.muted }}>Leaving room is the plan working, not failing.</p>}
    </div>
  );
}
function RecoveryLens({ recovery, onPlanRest, status, retry, busy }) {
  const [failed, setFailed] = useState(false);
  const plan = async () => setFailed(!await onPlanRest());
  const stats = recovery ? [recovery.sleep && { k: `Sleep · ${recovery.sleepSource}`, v: recovery.sleep, cw: "plum" }, recovery.readiness != null && { k: "Readiness", v: String(recovery.readiness), cw: "gold" }, recovery.hrv != null && { k: "HRV", v: `${recovery.hrv}ms`, cw: "crimson" }].filter(Boolean) : [];
  return (
    <div style={{ flex: 1 }}>
      <ToolStatus name="recovery" status={status} retry={retry} />
      {stats.length > 0 && <div style={{ display: "flex", flexDirection: "column", gap: 7, marginBottom: 12 }}>{stats.map((s) => <div key={s.k} style={{ display: "flex", alignItems: "center", gap: 10, ...subCard(cwOf(s.cw).petal) }}><span style={{ fontFamily: SERIF, fontSize: 20, fontWeight: 600, color: T.ink, width: 70 }}>{s.v}</span><span style={{ ...lbl, color: cwOf(s.cw).petal }}>{s.k}</span></div>)}</div>}
      {status === "ready" && !stats.length && <p>No recovery data for this day. Log a check-in or connect a wearable.</p>}
      {failed && <p role="alert">We couldn’t confirm this rest block. Try again.</p>}
      <button disabled={busy} style={actionButton} onClick={plan}>Plan a rest block</button>
    </div>
  );
}
function BoundariesLens({ season, setSeason, profile, status, error, retry, busy }) {
  const sn = SEASONS[season] || SEASONS.steady;
  return (
    <div style={{ flex: 1 }}>
      <Eyebrow color={cwOf("sage").petal}>Ideas for protected time</Eyebrow>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, margin: "8px 0 12px" }}>{["Evenings after 8 — no work", "Sunday — open, unplanned"].map((w) => <div key={w} style={{ display: "flex", alignItems: "center", gap: 8, ...subCard(cwOf("sage").petal) }}><ShieldCheck size={14} color={cwOf("sage").petal} style={{ flexShrink: 0 }} /><span style={{ fontFamily: SERIF, fontSize: 15, color: T.ink }}>{w}</span></div>)}</div>
      <Eyebrow color={cwOf("plum").petal}>Your season of life</Eyebrow>
      <ToolStatus name="profile" status={status} error={error} retry={retry} />
      {status === "ready" && !profile && <p>Set up your profile to choose a season.</p>}
      {status === "ready" && profile && <>
        <p style={{ fontFamily: SERIF, fontSize: 15, color: C.slate }}>{sn.note}</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {Object.entries(SEASONS).map(([key, value]) => <button key={key} style={actionButton}
            aria-pressed={season === key} disabled={busy} onClick={() => setSeason(key)}>
            <value.Icon size={15} /> {value.label}
          </button>)}
        </div>
      </>}
    </div>
  );
}
const actionButton = {
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "8px 12px",
  minHeight: 44, borderRadius: 14, border: `1px solid ${C.hair}`, background: C.sunk,
  fontFamily: UI, fontSize: 14, color: C.ink, fontWeight: 600, cursor: "pointer",
};

function InvisibleLens({ items, state, onHand, onAdd }) {
  return (
    <div style={{ flex: 1 }}>
      <ToolStatus {...state} name="invisible work" />
      {state.status === "ready" && !items.length && <p>What are you quietly keeping track of?</p>}
      {items.map(item => (
        <div key={item.id} style={{ ...subCard(cwOf("plum").petal), marginBottom: 8, overflowWrap: "anywhere" }}>
          <div style={{ fontFamily: SERIF, fontSize: 16, color: C.ink }}>{item.title}</div>
          {item.handed ? <p style={{ color: C.slate }}>Marked as handed over</p> : <>
            {item.carry && <p style={{ color: C.slate }}>{item.carry}</p>}
            <button style={actionButton} disabled={state.busy || state.status !== "ready"} onClick={() => onHand(item)}>
              <UserPlus size={15} /> Mark handed over
            </button>
          </>}
        </div>
      ))}
      {state.status === "ready" && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button style={actionButton} disabled={state.busy} onClick={onAdd}><Plus size={15} /> Name something</button>
        {state.more && <button style={actionButton} onClick={state.more}>Show more</button>}
      </div>}
    </div>
  );
}

function AdminLens({ items, state, onDisp, onAdd }) {
  return (
    <div style={{ flex: 1 }}>
      <ToolStatus {...state} name="life admin" />
      {state.status === "ready" && !items.length && <p>Add a renewal, form or errand.</p>}
      {items.map(item => {
        const choice = ADMIN_DISP.find(option => option.id === item.disposition);
        return (
          <div key={item.id} style={{ ...subCard(cwOf(choice?.cw || "gold").petal), marginBottom: 8, overflowWrap: "anywhere" }}>
            <div style={{ fontFamily: SERIF, fontSize: 16, color: C.ink }}>{item.title}</div>
            {item.due && <p style={{ color: C.slate }}>{item.due}</p>}
            {choice ? <p style={{ color: C.slate }}>Marked for {choice.label.toLowerCase()}</p>
              : <div style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 6, marginTop: 8 }}>
                {ADMIN_DISP.map(option => <button key={option.id} style={actionButton}
                  disabled={state.busy || state.status !== "ready"} onClick={() => onDisp(item, option.id)}>
                  <option.Icon size={15} /> {option.label}
                </button>)}
              </div>}
          </div>
        );
      })}
      {state.status === "ready" && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button style={actionButton} disabled={state.busy} onClick={onAdd}><Plus size={15} /> Add admin</button>
        {state.more && <button style={actionButton} onClick={state.more}>Show more</button>}
      </div>}
    </div>
  );
}
function ToolStatus({ status, error, retry, name }) {
  if (status === "loading") return <p role="status">Opening {name}…</p>;
  if (status === "failed") return <p role="alert">Couldn’t load {name}. <button onClick={retry}>Try again</button></p>;
  return error ? <p role="alert">{error}</p> : null;
}

function Intentions({ intentions, phaseKey, onEdit, onRemove, busy, status, retry, error }) {
  if (status === "idle") return <button style={actionButton} onClick={retry}>Show today’s intentions</button>;
  if (status !== "ready") return <ToolStatus status={status} retry={retry} name="intentions" />;
  const lean = { menstrual: ["rest", "self"], follicular: ["career", "create"], ovulatory: ["career", "love"], luteal: ["rest", "friend"] }[phaseKey] || ["self"];
  return (
    <div style={{ flex: 1 }}>
      <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 15, color: T.muted, margin: "0 0 10px", lineHeight: 1.5 }}>Up to three. Not tasks — what would make today feel like yours.</p>
      {error && <p role="alert">{error}</p>}
      <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>{intentions.map((it) => {
        const d = domainOf(it.domain), dcw = cwOf(d.cw).petal;
        return (
          <div key={it.id} style={{ display: "flex", alignItems: "flex-start", gap: 9, ...subCard(dcw) }}>
            <span style={{ width: 26, height: 26, borderRadius: 8, background: `${dcw}1F`, display: "grid", placeItems: "center", flexShrink: 0 }}><d.Icon size={13} color={dcw} /></span>
            <button disabled={busy} onClick={event => onEdit(it, event.currentTarget)} style={{ flex: 1, minWidth: 0, textAlign: "left", background: "transparent", border: "none", cursor: "pointer", padding: 0 }}><div style={{ ...lbl, color: dcw, marginBottom: 2 }}>{d.label}</div><div style={{ fontFamily: SERIF, fontSize: 16, color: T.ink, lineHeight: 1.35 }}>{it.text}</div></button>
            <button disabled={busy} onClick={() => onRemove(it.id)} aria-label={`Remove intention: ${it.text}`} style={{ background: "transparent", border: "none", cursor: "pointer", color: T.muted, flexShrink: 0 }}><X size={15} /></button>
          </div>
        );
      })}</div>
      {intentions.length < 3 && (
        <div style={{ marginTop: 10 }}>
          <div style={{ ...lbl, marginBottom: 6 }}>Add one{phaseKey && ` — ${PHASE[phaseKey].label.toLowerCase()} leans toward`}</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{lean.map(domainOf).map((d) => <Pill key={d.id} Icon={d.Icon} cw={d.cw} onClick={event => !busy && onEdit({ domain: d.id, text: "" }, event.currentTarget)}>{d.label}</Pill>)}<Pill Icon={Plus} cw="gold" onClick={event => !busy && onEdit({ domain: "career", text: "" }, event.currentTarget)}>Other</Pill></div>
        </div>
      )}
    </div>
  );
}
function AnchorsLens({ anchors, onToggle, state }) {
  if (state.status !== "ready") return <ToolStatus {...state} name="anchors" />;
  const groups = [{ slot: "am", label: "Morning", Icon: Sun, cw: "gold" }, { slot: "pm", label: "Evening", Icon: Moon, cw: "plum" }];
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 12 }}>
      <ToolStatus {...state} name="anchors" />
      {groups.map((g) => {
        const items = anchors.filter((a) => a.slot === g.slot), done = items.filter((a) => a.done).length, accent = cwOf(g.cw).petal;
        return (
          <div key={g.slot}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 7 }}><g.Icon size={15} color={accent} /><span style={{ fontFamily: SERIF, fontSize: 17, fontWeight: 600, color: T.ink }}>{g.label}</span><span style={{ ...lbl, marginLeft: "auto" }}>{done}/{items.length}</span></div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>{items.map((a) => <button key={a.habit} aria-pressed={a.done} disabled={state.busy} onClick={() => onToggle(a.habit)} className="fw-elite-press" style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "7px 11px", borderRadius: 11, background: T.paperHi, border: `1px solid ${T.paperDeep}`, cursor: "pointer" }}><span style={{ width: 22, height: 22, borderRadius: 6, flexShrink: 0, border: `1.5px solid ${a.done ? accent : T.paperDeep}`, background: a.done ? accent : "transparent", display: "grid", placeItems: "center" }}>{a.done && <Check size={13} color="#fff" />}</span><span style={{ fontFamily: SERIF, fontSize: 15, color: a.done ? T.muted : T.ink, textDecoration: a.done ? "line-through" : "none" }}>{a.title}</span></button>)}</div>
          </div>
        );
      })}
    </div>
  );
}
function ResetLens({ onPlan }) {
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 6px" }}>Stress isn't finished when the stressor is. <b>Complete the cycle.</b></p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 10 }}>{RESETS.map((r) => <button key={r.id} onClick={() => onPlan(r.label)} className="fw-elite-press" style={{ display: "flex", alignItems: "center", gap: 8, padding: "11px 12px", borderRadius: 14, cursor: "pointer", background: `${cwOf(r.cw).petal}12`, border: `1px solid ${cwOf(r.cw).petal}55`, textAlign: "left" }}><span style={{ width: 30, height: 30, borderRadius: 9, background: `${cwOf(r.cw).petal}1F`, display: "grid", placeItems: "center", flexShrink: 0 }}><r.Icon size={15} color={cwOf(r.cw).petal} /></span><span style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: T.ink }}>{r.label}</span></button>)}</div>
      <p style={{ marginTop: "auto", paddingTop: 10, fontFamily: SERIF, fontStyle: "italic", fontSize: 13, color: T.muted }}>Tap one to plant it as a protected reset.</p>
    </div>
  );
}
function FocusTimer({ session, onStop }) {
  const [remaining, setRemaining] = useState(session.minutes * 60);
  const timer = useRef(null);
  useEffect(() => { timer.current?.focus({ preventScroll: true }); }, []);
  const [paused, setPaused] = useState(false);
  const finished = remaining === 0;
  const deadline = useRef(Date.now() + session.minutes * 60000);
  useEffect(() => {
    if (paused || finished) return;
    let timeout;
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000));
      setRemaining(seconds);
      if (seconds > 0 && !document.hidden) timeout = setTimeout(tick, 1000);
    };
    const sync = () => {
      clearTimeout(timeout);
      if (!document.hidden) tick();
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [paused, finished]);

  const toggle = () => {
    if (paused) deadline.current = Date.now() + remaining * 1000;
    setPaused(!paused);
  };
  return <div style={{ ...subCard(cwOf("plum").petal), marginBottom: 12 }}>
    <p style={{ margin: "0 0 8px", overflowWrap: "anywhere" }}>{session.title}</p>
    <div ref={timer} tabIndex={-1} role="timer" aria-label="Focus time remaining" style={{ fontSize: 28, fontVariantNumeric: "tabular-nums" }}>
      {pad(Math.floor(remaining / 60))}:{pad(remaining % 60)}
    </div>
    {remaining === 0 && <p role="status">Your focus time is complete.</p>}
    <div style={{ display: "flex", gap: 8 }}>
      {remaining > 0 && <Pill cw="plum" onClick={toggle}>{paused ? "Resume" : "Pause"}</Pill>}
      <Pill onClick={onStop}>{remaining ? "Stop" : "Done"}</Pill>
    </div>
  </div>;
}

function FocusLens({ blocks }) {
  const [session, setSession] = useState(null);
  const panel = useRef(null);
  const starter = useRef(25);
  const start = (minutes, title) => {
    starter.current = minutes;
    setSession({ minutes, title });
  };
  const stop = () => {
    setSession(null);
    requestAnimationFrame(() => panel.current?.querySelector(`[data-duration="${starter.current}"] button`)?.focus());
  };
  const stuck = blocks.filter((b) => !b.done && b.type === "focus")[0] || blocks.filter((b) => !b.done)[0];
  return (
    <div ref={panel} style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>For a low-capacity or foggy day. Borrow some focus — start small, with company.</p>
      {session ? <FocusTimer session={session} onStop={stop} /> : <>
      <div data-duration="25" style={{ ...subCard(cwOf("gold").petal), marginBottom: 10 }}><div style={{ ...lbl, color: cwOf("gold").petal, marginBottom: 4 }}>Body-double session</div><p style={{ fontFamily: SERIF, fontSize: 15, color: T.ink, margin: "0 0 9px", lineHeight: 1.45 }}>25 minutes, gently timed, "I'm working alongside you."</p><Pill Icon={Timer} cw="gold" filled onClick={() => start(25, "Focus session")}>Start a 25-min focus</Pill></div>
      {stuck && <div data-duration="2" style={{ ...subCard(cwOf("plum").petal) }}><div style={{ ...lbl, color: cwOf("plum").petal, marginBottom: 4 }}>The 2-minute first step</div><p style={{ fontFamily: SERIF, fontSize: 15, color: T.ink, margin: "0 0 9px", lineHeight: 1.45 }}>Don't do "{stuck.title}". Just open it for two minutes.</p><Pill Icon={ArrowRight} cw="plum" filled onClick={() => start(2, stuck.title)}>Start the first 2 minutes</Pill></div>}
      </>}
    </div>
  );
}

// ── sheets ──
function BlockSheet({ draft, peakHour, onClose, onSave, onDelete, restoreFocus, openSource, busy = false, error = "" }) {
  const [d, setD] = useState(draft);
  const set = (k, v) => setD((x) => ({ ...x, [k]: v }));
  return (
    <SheetShell title="Edit" eyebrowText="Your day" restoreFocus={restoreFocus} onClose={onClose}>
      {plannerReturnLink(d) && <a href={plannerReturnLink(d).href} aria-disabled={busy || undefined} onClick={event => busy ? event.preventDefault() : openSource?.(event, d)} style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, color: T.ink, fontFamily: UI, fontSize: 13, fontWeight: 600 }}>{plannerReturnLink(d).label}<ArrowRight size={14} aria-hidden="true" /></a>}
      <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <label style={fieldLabel}>What is it?</label>
      <input aria-label="What is it?" autoFocus value={d.title} onChange={(e) => set("title", e.target.value)} style={{ ...inputBase, marginBottom: 12 }} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 10, marginBottom: 12 }}>
        <div><label style={fieldLabel}>When</label><select aria-label="When" value={d.hour ?? ""} onChange={(e) => set("hour", e.target.value === "" ? null : Number(e.target.value))} style={inputBase}><option value="">Any time</option>{HOURS.map((h) => <option key={h} value={h}>{h === d.hour && d.time && h === hourOf(d.time) ? fmtBlockTime(d) : fmtHour(h)}{h === peakHour ? " · peak" : ""}</option>)}</select></div>
        <div><label style={fieldLabel}>How long</label><select aria-label="How long" value={d.dur} onChange={(e) => set("dur", Number(e.target.value))} style={inputBase}>{[...new Set([5, 15, 30, 45, 60, 90, 120, d.dur])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m} min</option>)}</select></div>
      </div>
      <label style={fieldLabel}>Kind · energy</label>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16 }}>{Object.entries(TYPE_META).map(([k, v]) => <button key={k} onClick={() => set("type", k)} style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "7px 12px", borderRadius: 999, background: d.type === k ? cwOf(v.cw).petal : T.paper, color: d.type === k ? "#fff" : T.inkSoft, border: `1px solid ${d.type === k ? cwOf(v.cw).petal : T.paperDeep}`, fontFamily: UI, fontSize: 12, fontWeight: 700, cursor: "pointer" }}><v.Icon size={12} color={d.type === k ? "#fff" : cwOf(v.cw).petal} /> {v.label} · {v.energy}</button>)}</div>
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={onDelete} style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "12px 14px", borderRadius: 12, background: "transparent", color: T.crimson, border: `1px solid ${T.crimson}55`, fontFamily: UI, fontSize: 13, fontWeight: 700, cursor: "pointer" }}><Trash2 size={13} /> Remove</button>
        <button onClick={() => d.title.trim() && onSave(d)} style={{ flex: 1, padding: "13px", borderRadius: 12, background: cwOf("gold").petal, color: "#fff", border: "none", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: "pointer" }}>{busy ? "Saving…" : "Save"}</button>
      </div>
      </fieldset>
      {error && <p role="alert" style={{ color: T.crimson, fontFamily: UI, fontSize: 13 }}>{error}</p>}
    </SheetShell>
  );
}
function IntentionSheet({ draft, onClose, onSave, busy, error, restoreFocus }) {
  const [d, setD] = useState(draft);
  const dom = domainOf(d.domain);
  return (
    <SheetShell title="An intention" eyebrowText={`What matters · ${draft.day}`} restoreFocus={restoreFocus} onClose={onClose}>
      <fieldset disabled={busy} style={{ margin: 0, padding: 0, border: 0, minWidth: 0 }}>
      <label style={fieldLabel}>Which part of life?</label>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 14 }}>{DOMAINS.map((x) => <button key={x.id} aria-pressed={d.domain === x.id} onClick={() => setD((s) => ({ ...s, domain: x.id }))} style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "7px 11px", borderRadius: 999, background: d.domain === x.id ? cwOf(x.cw).petal : T.paper, color: d.domain === x.id ? "#fff" : T.inkSoft, border: `1px solid ${d.domain === x.id ? cwOf(x.cw).petal : T.paperDeep}`, fontFamily: UI, fontSize: 12, fontWeight: 700, cursor: "pointer" }}><x.Icon size={12} color={d.domain === x.id ? "#fff" : cwOf(x.cw).petal} /> {x.label}</button>)}</div>
      <label style={fieldLabel}>The intention</label>
      <input aria-label="The intention" autoFocus value={d.text} onChange={(e) => setD((s) => ({ ...s, text: e.target.value }))} placeholder={dom.prompt} style={{ ...inputBase, marginBottom: 8 }} />
      <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14, color: T.muted, margin: "0 0 16px" }}>{dom.prompt}</p>
      {error && <p role="alert">{error}</p>}
      <button disabled={!d.text.trim() || busy} onClick={() => onSave(d)} style={{ width: "100%", padding: "13px", borderRadius: 12, background: cwOf("crimson").petal, color: "#fff", border: "none", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: "pointer" }}>{busy ? "Saving…" : "Set this intention"}</button>
      </fieldset>
    </SheetShell>
  );
}
function VoiceSheet({ onClose, onParse, busy, error, day, peakHour, restoreFocus }) {
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [speechError, setSpeechError] = useState("");
  const recognition = useRef(null);
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const preview = parsePlannerPhrase(text, peakHour);

  useEffect(() => () => {
    const current = recognition.current;
    recognition.current = null;
    current?.abort();
  }, []);

  const dictate = () => {
    if (recognition.current) {
      recognition.current.stop();
      return;
    }
    setSpeechError("");
    try {
      const current = new Speech();
      recognition.current = current;
      current.lang = "en-GB";
      current.interimResults = false;
      current.continuous = false;
      current.onresult = event => {
        if (recognition.current !== current) return;
        const transcript = event.results[0]?.[0]?.transcript?.trim();
        if (transcript) setText(previous => [previous.trim(), transcript].filter(Boolean).join(" "));
      };
      current.onerror = () => {
        if (recognition.current !== current) return;
        setSpeechError("Dictation couldn’t start. Try again or type your plan.");
        recognition.current = null;
        setListening(false);
      };
      current.onend = () => {
        if (recognition.current !== current) return;
        recognition.current = null;
        setListening(false);
      };
      current.start();
      setListening(true);
    } catch {
      recognition.current = null;
      setListening(false);
      setSpeechError("Dictation unavailable. You can type your plan.");
    }
  };

  return (
    <SheetShell title="Speak your plan" eyebrowText={day} onClose={onClose} restoreFocus={restoreFocus}>
      {Speech ? <button style={actionButton} onClick={dictate} disabled={busy} aria-pressed={listening}>
        <Mic size={18} /> {listening ? "Stop listening" : "Start dictation"}
      </button> : <p>Dictation is unavailable here. Type your plan below.</p>}
      {speechError && <p role="alert">{speechError}</p>}
      <label htmlFor="planner-voice-input" style={{ ...fieldLabel, marginTop: 14 }}>Your plan</label>
      <input id="planner-voice-input" autoFocus disabled={busy || listening} value={text}
        onChange={event => setText(event.target.value)} placeholder="Deep work at 10:30am" style={inputBase} />
      {preview && <p style={{ overflowWrap: "anywhere" }}>{preview.title} · {preview.time || "Any time"}</p>}
      {text.trim() && !preview && <p role="status">Add a title and a valid time, such as 10:30am.</p>}
      {error && <p role="alert">{error}</p>}
      <button style={{ ...actionButton, width: "100%", background: C.ink, color: C.surface }}
        disabled={busy || listening || !preview} onClick={() => onParse(text)}>
        {busy ? "Saving…" : "Lay it into my day"}
      </button>
    </SheetShell>
  );
}
function AddLoadSheet({ kind, onClose, onAdd, busy, error, restoreFocus }) {
  const [text, setText] = useState("");
  const inv = kind === "invisible";
  return (
    <SheetShell title={inv ? "Name the load" : "Add admin"} eyebrowText={inv ? "The invisible work" : "Life admin"} restoreFocus={restoreFocus} onClose={onClose}>
      <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 15, color: T.muted, margin: "0 0 12px", lineHeight: 1.5 }}>{inv ? "The thing you're quietly noticing, deciding and remembering." : "The renewal, form or errand that's been nagging."}</p>
      <input autoFocus aria-label={inv ? "Invisible work" : "Life admin"} disabled={busy} value={text} onChange={(e) => setText(e.target.value)} placeholder={inv ? "Kids' dentist — book + remember" : "Car insurance renewal"} style={{ ...inputBase, marginBottom: 14 }} />
      {error && <p role="alert">{error}</p>}
      <button disabled={busy || !text.trim()} onClick={() => onAdd(text)} style={{ width: "100%", padding: "13px", borderRadius: 12, background: cwOf(inv ? "plum" : "gold").petal, color: "#fff", border: "none", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: "pointer" }}>{busy ? "Saving…" : inv ? "Name it" : "Add it"}</button>
    </SheetShell>
  );
}
