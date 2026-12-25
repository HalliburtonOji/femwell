// LifestyleEliteShell — the ELEVATED, FULLY-WIRED Lifestyle page. The exact Lifestyle analogue of
// PlannerEliteShell / NutritionEliteShell: self-loading against the SAME real base44 entities the live
// (build nonce 2026-06-28a — force base44 rebuild)
// Lifestyle page uses (LifestyleItems · DailyStory · HoroscopeReading · UserProfile.saved_item_ids +
// public-domain gutendex books); the Save/bookmark control PERSISTS (optimistic write + try/catch
// rollback + a flash() toast). Rendered by /LifestyleElite (parallel test route) while the live
// "Lifestyle" mapping stays untouched.
//
// Craft elevated ~3 levels over the demo: lush flora hero (phase bloom + bouquet + resting creature),
// dimensional Clipboard cards, oxblood script headings, the full card language (two stacked horizontal
// sub-sliders per board + gold hairline divider + board ‹ › arrows + colour pills + accent-rim
// sub-cards + INLINE media players), tasteful reduced-motion-safe motion. ALL surfaces, STRIP NOTHING.
//
// SURFACES carried forward from live Lifestyle (Lifestyle.jsx) + the approved LifestyleNewDemo:
//   For you (editorial pick + more) · Saved · Try this · For-your-phase · Articles · Stories · Books
//   (FemWell fiction + gutendex public-domain) · Guides · Podcasts (inline player) · Videos (inline
//   player) · Trending on TikTok · Listen externally · Daily Story (today's chapter) · A day for you
//   · Horoscope (sun/moon/rising triad + weather + cycle↔moon) · Sky diary.
//
// REAL DATA (no new base44 function — same entities + the same save mechanism the live page uses):
//   • LifestyleItems.filter({ status: "PUBLISHED" }, "-engagement_score", 60) → grouped per type.
//   • DailyStory.filter({}, "-created_date", 1) → today's chapter.
//   • Today's owned HoroscopeReading, separate from exact historical links.
//   • UserProfile → cycle phase (getCurrentCyclePhase) AND saved_item_ids (the SAVE persistence field).
//   • gutendex (women/en) → free public-domain books for the Books lane (guarded, timeboxed).
//   • SAVE/BOOKMARK toggle → persists to UserProfile.saved_item_ids (exact live mechanism; see
//     Lifestyle.jsx ArticleSheet.handleSave) — optimistic + rollback + flash, like Nutrition's toggleShop.
import { useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback, Children, isValidElement } from "react";
import { useInRouterContext, useNavigate, useLocation } from "react-router-dom";
import {
  BookOpen, Feather, Book, Film, Headphones, Moon, Heart, Sparkles, Sun, Bookmark,
  Wind, ChevronRight, ChevronLeft, Music2, Compass, Loader, ExternalLink, Clock, Coffee, Sunset, Check, Star, Sprout, Leaf, Coins, X,
} from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useLifestyleKeeps } from "./useLifestyleKeeps";
import { readLifestyleFindAuthority, readSavedFindAuthority } from "@/lib/savedCollections";
import { completeSavedReceipt as validLifestyleReceipt } from "@/lib/savedReceipt";
import { calmLifestyleDestination } from "@/lib/lifestyleAppearance";
import { useLifestyleFeed } from "./useLifestyleFeed";
import { authoredJoyId, timeFit, rankedReads, gutenbergReaderHref, newestOwnedReading, eveningListen, smallJoysFirst, visibleLifestyleItems } from "./finishLifestyle";
import { freshAccount as readAccount, readFictionSource } from '@/components/lifestyle/readStorySource';
import useLifestyleContinuation from "./useLifestyleContinuation";
import { eligiblePublishedRead } from "@/lib/editorialRelease";
import LifestylePlanSheet from "./LifestylePlanSheet";
import { FloraAudio } from "@/components/brand/expandCards";
import LifestyleMedia from "@/components/lifestyle-elite/LifestyleMedia";
import { FocusLayout } from "@/components/lifestyle-elite/FocusLayouts";
import LazyTool from "@/components/common/LazyTool";
import useCurrentSkyDay from "@/components/lifestyle-elite/sky/useCurrentSkyDay";
import { CelestialHeader } from "@/components/lifestyle-elite/sky/CelestialSky";
import FocusedSectionActions from "@/components/lifestyle-elite/FocusedSectionActions";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_PAGE_CSS } from "@/components/brand/cleanTokens";
import SectionHeader from "@/components/lifestyle-elite/SectionHeader";
import BotanicalSceneHeader from "@/components/lifestyle-elite/BotanicalSceneHeader";
import AlmanacHeader from "@/components/lifestyle-elite/AlmanacHeader";
import GardenHeader from "@/components/lifestyle-elite/GardenHeader";
import LivingSkyHeader from "@/components/lifestyle-elite/LivingSkyHeader";
import SkyWorldHeader from "@/components/lifestyle-elite/SkyWorldHeader";
import { getSkyWorld } from "@/components/lifestyle-elite/skyWorlds";
import ReadingRoomHeader from "@/components/lifestyle-elite/ReadingRoomHeader";
import LivingDirectionHeader, { isLivingDirection } from "@/components/lifestyle-elite/LivingDirections";
import AtelierHeader from "@/components/lifestyle-elite/AtelierHeader";
import { SavedSkyLessons, useLessonSaves } from "@/components/lifestyle-elite/sky/DailySkyLesson";
import { keepSkyNote } from "@/components/lifestyle-elite/sky/skyNoteReceipt";
import { FirstFoldNavigation, FirstFoldSummary } from "@/components/lifestyle-elite/FirstFold";
import ListenFocus from "@/components/lifestyle-elite/ListenFocus";
import ReadFocus from "@/components/lifestyle-elite/ReadFocus";
import GoodLifeFocus from "@/components/lifestyle-elite/GoodLifeFocus";
import FocusedLifestyleRooms, { validGoodLifeRoom } from "./FocusedLifestyleRooms";
import FocusedLifestyleSheet from "./FocusedLifestyleSheet";
import FocusedReadingSheet from "./FocusedReadingSheet";
import YoursFocus from "@/components/lifestyle-elite/YoursFocus";
import { useLifestyleKeepAcknowledgements } from "./useLifestyleKeepAcknowledgements";
// the clipboard's card language (§6.7.7) — consumed, never duplicated
import { CoverCard, ExpandDetailCard } from "@/components/brand/expandCards";
import FaceOverlay from "@/components/brand/FaceOverlay";
// the Daily Story — ONE gating contract + the real immersive reader (component #5)
import { DAILY_STORY_SERIES, isoDay, loadStoryChapters, chapterForDay, nextChapterOf, chapterLabel, framingLine, markChapterRead, isChapterRead, readCount, readingPosition } from "@/components/lifestyle/dailyStory";
import { monthlySet, getDoorway, DOORWAYS } from "@/components/lifestyle/booksMonthly";
import { buildBookChapters } from "@/components/lifestyle/bookChapters";
// the sky (component #6) — the REAL horoscope reader (15 sections + birth-chart onboarding),
// dark since ~2026-06-20. Moon phase is computed client-side (synodic, no backend).
import { getMoonPhase } from "@/utils/astrology";
import ReadingColumn from "@/components/brand/ReadingColumn";
import { LIFESTYLE_VIDEOS } from "@/data/lifestyleVideos";
import { LIFESTYLE_EDITORIAL_DRAFTS } from "@/data/lifestyleEditorialDrafts";
import { orderListenEdition, playableListenChoices } from "@/data/listenEditorial";
import { availableEpisodeSource, knownUnplayableAudio } from "@/data/lifestyleMediaAvailability";
// the REAL curated shows (12, with Apple/Spotify deep-links) — the rail already owned them;
// this page had been carrying a 2-item stub instead. Correcting that.
import { EXTERNAL_PODCASTS } from "@/components/lifestyle/listen/ExternalPodcastsRail";
import { T, SERIF, UI, PAPER_BG, Eyebrow } from "@/components/journal/Editorial";
import { FwFloraHero } from "@/components/brand/PageTop";
import { FwCard } from "@/components/brand/Card";
import { GlanceJessSwipe, JessSheet, JessOpenCTA, GLANCE_SWIPE_H } from "@/components/brand/GlanceJessRow";
import { ClipboardSlider, Clipboard } from "@/components/brand/ClipboardSlider";
import { cwOf, floraKeyframes, Pollinator, MeaningRosette } from "@/components/brand/flora";
import { getCurrentCyclePhase, phaseLabel } from "@/utils/cyclePhase";
import { pickProfile, displayFirstName } from "@/utils/userProfile";
import { useCycleDay } from "@/hooks/useCycleDay";
import { QuickRow } from "@/components/brand/QuickRow";
import { withTimeout } from "@/utils/safeEntity";
import { createPageUrl } from "@/utils";
import { fmtDuration } from "@/utils/duration";
import { isNewsSource, isStaleNews } from "@/data/editorialNews";
import { isClickbait } from "@/utils/clickbait";
import { cleanTitle } from "@/utils/cleanTitle";
import { ChapterProse } from "@/utils/chapterProse";
// "Mark as read" must actually MARK IT READ — this is the same recorder the Garden reads
// (readingDaySet), so a chapter she finishes really does feed her garden.
import { recordProgress } from "@/components/community/readingActivity";
import { dailyReadClubKey } from "@/components/community/clubsConfig";
import {
  OXBLOOD, lbl, subCard, focusPill, inputBase, Pill, Panel, BoardBody, TopChrome, SheetShell,
  JumpSheet, SliderArrows, makeCalendarOverlay,
} from "@/components/brand/SliderKit";

async function loadCalendarOverlay() {
  const [monthly, daily] = await Promise.all([
    import("@/components/planner/MonthlyCalendarCard"),
    import("@/components/planner/DayDetailSheet"),
  ]);
  return { default: makeCalendarOverlay(monthly.default, daily.default) };
}

// ── tasteful, reduced-motion-safe motion ─────────────────────────────────────
const ELITE_MOTION = `
@keyframes fwEliteIn { from { opacity:0; transform: translateY(10px); } to { opacity:1; transform:none; } }
.fw-elite-in { animation: fwEliteIn .5s cubic-bezier(.4,0,.2,1) both; }
.fw-elite-press { transition: transform .12s ease; }
.fw-elite-press:active { transform: scale(.97); }
@media (prefers-reduced-motion: reduce){ .fw-elite-in{ animation:none } .fw-elite-press{ transition:none } }
`;

// phase → bloom/colourway + a gentle "kind of day" line for the hero (same semantic phase set as Nutrition)
const PHASE_BLOOM = {
  menstrual: { bloom: "poppy", cw: "crimson", hue: "#BC2E27", day: "a slow, inward kind of day" },
  follicular: { bloom: "snowdrop", cw: "sage", hue: "#8FAF8F", day: "a fresh-start, bright kind of day" },
  ovulatory: { bloom: "sunflower", cw: "gold", hue: "#D4AF37", day: "an open, sociable kind of day" },
  luteal: { bloom: "dahlia", cw: "plum", hue: "#8E6E8E", day: "an evening-in kind of day" },
};
const phaseMeta = (key) => PHASE_BLOOM[key] || PHASE_BLOOM.follicular;

let _lifeHeroCard = 0; // which controller chip drives the hero (module-scoped: survives remounts)

// ── seeded fallbacks (only used when an entity surface returns nothing — keeps every lens warm) ──
// Track A "de-hardcode + rotate" — WHOLE-LIFE pools (Mx Storyteller, content_good_life_pools.md),
// rotated daily via rotateDaily() so the good-life room is fresh, not the same three forever.
const TRY_THIS = [
  { title: "Write one line you're proud of", cw: "crimson" },
  { title: "Ten minutes outside, no phone", cw: "sage" },
  { title: "Text the friend you've been meaning to", cw: "gold" },
  { title: "Wear the good earrings on a nothing day", cw: "blush" },
  { title: "Play the song you loved at fifteen", cw: "plum" },
  { title: "Buy the flowers, not for an occasion", cw: "crimson" },
  { title: "Learn the name of a tree on your street", cw: "sage" },
  { title: "Send a voice note instead of a text", cw: "gold" },
  { title: "Take the long way home for no reason", cw: "sky" },
  { title: "Start the book you keep circling", cw: "plum" },
  { title: "Tuck a little something away for future-you", cw: "sage" },
  { title: "Dance to one song in the kitchen", cw: "crimson" },
  { title: "Move one thing back to where it makes you happy", cw: "blush" },
  { title: "Say the idea out loud in the meeting", cw: "gold" },
  { title: "Read one poem, out loud, to no one", cw: "plum" },
  { title: "Watch the sky change for five whole minutes", cw: "sky" },
];
const PERMISSION_SLIPS = [
  "You're allowed a slow Sunday.",
  "Rest isn't the reward for the work — it's part of it.",
  "You're allowed to want more — and to say so out loud.",
  "You're allowed to change your mind. Yesterday's plan isn't a promise.",
  "You're allowed to take up room — the whole of it.",
  "You're allowed a joy that hasn't earned its keep.",
  "You're allowed to say no without a paragraph after it.",
  "You're allowed to be a beginner. That's the price of the fun.",
  "You're allowed to want the quiet life and the big one, both.",
  "You're allowed to leave the party early.",
  "You're allowed to outgrow the version of you people got used to.",
  "You're allowed a day where good enough is the whole goal.",
];
const GUIDES_FALLBACK = [
  { title: "How to start cycle-syncing", source: "Guide · 4 min", why: "the gentle version" },
  { title: "A 5-minute evening reset", source: "Guide · 3 min", why: "wind down without a whole routine" },
  { title: "Reading your luteal week", source: "Guide · 6 min", why: "what to expect, kindly" },
  { title: "Starting a hobby you'll actually keep", source: "Guide · 5 min", why: "low stakes, high joy" },
  { title: "A calmer hour with your money", source: "Guide · 7 min", why: "no dread, no spreadsheet spiral" },
  { title: "Making a friend as a grown-up", source: "Guide · 6 min", why: "it's meant to feel a bit awkward" },
  { title: "Finding your own style, not a trend's", source: "Guide · 5 min", why: "dress a little more like yourself" },
  { title: "Making a room feel like you", source: "Guide · 4 min", why: "small changes, real warmth" },
  { title: "Learning something just for the joy of it", source: "Guide · 5 min", why: "no exam at the end" },
];
const TIKTOKS_FALLBACK = [
  { title: "The 5-minute tidy reset", channel: "@tidyhome", cw: "crimson" },
  { title: "Luteal-week snack ideas", channel: "@cyclefood", cw: "gold" },
  { title: "One-line journaling", channel: "@quietpages", cw: "plum" },
];
const A_DAY = {
  title: "A slow Sunday, just for you", line: "A bath, a book, and nowhere to be.",
  alts: ["A long walk somewhere new", "Cook something that takes all afternoon", "Visit a gallery alone", "A film and an early night",
    "A pottering day — small jobs you actually like, in no order", "A making day — paint, write, bake, nobody watching",
    "A whole day with a friend and no plan", "A wander through town with nowhere to be",
    "A duvet, a stack of books, and the door shut", "A morning market, a long lunch, an afternoon nap"],
};
// seeded sky-diary lines — shown only until the user writes real SkyNotes (which then replace them)
const SKY_DIARY_SEED = ["Last new moon — 'started the side project'", "Full moon felt heavy; rested instead", "A note for tonight's waning moon…"];

// Track A "de-hardcode + rotate": pick `n` items from a pool, offset BY THE DAY, so the
// good-life room's small joys / permission slips / guides are fresh each day rather than the
// same three forever. Deterministic per calendar day (no persistence, cycles through the pool).
const dayOffset = () => Math.floor(Date.now() / 86400000);
const rotateDaily = (pool, n = 3) => {
  const arr = Array.isArray(pool) ? pool.filter(Boolean) : [];
  if (arr.length <= n) return arr;
  const start = dayOffset() % arr.length;
  return Array.from({ length: n }, (_, i) => arr[(start + i) % arr.length]);
};

// Track A "personalise For-you" — real phase-tuning. Measured (measure_phase_tags_coverage.md):
// `phase_tags` is only ~5.6% populated (mostly STORY) AND polluted with non-phase junk
// ("Empowerment", "Communication"…), so we ALLOW-LIST the four canonical phases and only ever
// treat those as a phase. Anything else is not a phase → the shelf stays honestly empty.
const CANON_PHASES = ["menstrual", "follicular", "ovulatory", "luteal"];
const phaseTagsOf = (i) => (Array.isArray(i?.phase_tags) ? i.phase_tags : [])
  .map((t) => String(t).toLowerCase()).filter((t) => CANON_PHASES.includes(t));

// Track A "Read board → big cards" — CONTINUE READING. The readers already persist her place
// device-locally as `fw_reader_pos_{bookId}` = {chapterIndex, pageInChapter, paragraphIndex, ts}
// (DailyStoryReader). We read those back, newest first, so the Read board can offer "pick up
// where you left off" — no new entity, no server state, just her own device.

// ── §6.8.2 band 3+4 — Jess's WRITTEN read for Lifestyle. Signal-driven from what's actually
// loaded (her reading, her saves, today's chapter, her sky, the phase) and rotates every load.
// CLIENT-SIDE only — no new backend function (Nutrition's equivalent is client-side too, and
// Base44 is over the ~50-function cap). Never states a signal she doesn't have.
const LIFE_GREETINGS = ["Hi", "Hello there", "Right then", "Okay", "Hey", "Evening"];
const LIFE_ASIDES = [
  "No streaks here, by the way — this isn't that kind of app.",
  "None of it's homework. Pick one thing, or none.",
  "Leisure is the point; it doesn't have to earn its keep.",
  "If today's a nothing day, that counts too.",
  "You're allowed to just browse and close it again.",
];
const pickSeeded = (arr, seed) => arr[Math.abs(seed) % arr.length];
function lifestyleJessSummary(seed, ctx) {
  const { firstName, onTheGo, savedCount, freshReads, hasStory, cliffhanger, moon, phaseKey, listens, watches } = ctx;
  const signal = [];
  if (onTheGo) signal.push(`You're ${onTheGo} book${onTheGo > 1 ? "s" : ""} in — your place is saved, so you can slip back mid-sentence.`);
  if (hasStory && cliffhanger) signal.push(`Today's chapter is waiting, and it left you on "${cliffhanger}".`);
  else if (hasStory) signal.push("Today's chapter is waiting whenever you've got ten quiet minutes.");
  if (savedCount >= 3) signal.push(`${savedCount} things saved for later — that's an evening already planned.`);
  else if (freshReads) signal.push(`${freshReads} fresh reads landed; tap the heart on any of them and it waits for you.`);
  if (listens) signal.push("There's a real episode queued that plays right here — no app-hopping.");
  if (watches) signal.push("A short watch or two, for when reading feels like too much.");
  if (moon) signal.push(`The moon's ${String(moon).toLowerCase()} tonight, if you fancy reading your sky.`);
  if (phaseKey === "luteal") signal.push("Luteal week — a slower read and an early night is a perfectly good plan.");
  if (phaseKey === "menstrual") signal.push("Bleed week. Be gentle with what you ask of yourself today.");
  const g = pickSeeded(LIFE_GREETINGS, seed);
  const s = signal.length ? pickSeeded(signal, seed) : "Nothing urgent here — just a few good things, whenever you want them.";
  return { eyebrow: "Jess · your life today", body: `${firstName ? `${g} ${firstName} — ` : `${g} — `}${s} ${pickSeeded(LIFE_ASIDES, seed + 2)}` };
}
// the per-LOAD seed lives in a module var so the digest rotates on each visit but stays
// stable across the shell's frequent re-renders (same trick as the V2 Nutrition row).
let _lifeLoadSeed = 0;

// ── helpers for the new persistence (PlannerItems · SkyNote) ──
const nowISO = () => new Date().toISOString();
// The engagement feed alone misses new editorial work, podcasts, stories and videos.
const catalogueQueries = {
  editorial: [{ provider: "FEMWELL_EDITORIAL" }, "-published_at", 12],
  reads: [{}, "-engagement_score", 60],
  podcasts: [{ media_type: "PODCAST" }, "-created_date", 60],
  fiction: [{ content_type: "FICTION" }, "-created_date", 24],
  videos: [{ media_type: "VIDEO" }, "-engagement_score", 80],
};
async function freshAccount() {
  const account = await readAccount();
  if (account && (!validLifestyleReceipt(account) || typeof account.id !== "string" || !account.id.trim())) {
    throw new Error("Account unavailable");
  }
  return account;
}

function verifiedLifestyleRows(rows, owner) {
  if (!Array.isArray(rows) || !validLifestyleReceipt(rows) ||
    rows.some(row => !validLifestyleReceipt(row) || typeof row.id !== "string" || !row.id.trim() ||
      (owner && row.user_id !== owner)) || new Set(rows.map(row => row.id)).size !== rows.length) {
    throw new Error("Unverified Lifestyle data");
  }
  return rows;
}

async function readProfiles(owner) {
  const rows = await withTimeout(base44.entities.UserProfile.filter({ user_id: owner }), 6000, "Profile");
  const verified = verifiedLifestyleRows(rows, owner);
  if (verified.some(row => ["saved_item_ids", "liked_item_ids"].some(key =>
    row[key] !== undefined && (!Array.isArray(row[key]) || row[key].some(id => typeof id !== "string" || !id.trim()))))) {
    throw new Error("Unverified keeps");
  }
  return verified;
}

async function readSkyNotes(owner) {
  const rows = await withTimeout(base44.entities.SkyNote.filter({ user_id: owner }, "-created_date", 8), 6000, "Sky diary");
  return verifiedLifestyleRows(rows, owner).filter(row => typeof row.text === "string" && row.text.trim());
}

async function readCurrentSky(owner) {
  const date = nowISO().slice(0, 10);
  const rows = await withTimeout(base44.entities.HoroscopeReading.filter({ user_id: owner, reading_date: date }, "-created_date", 1), 6000, "Sky");
  const verified = verifiedLifestyleRows(rows, owner);
  if (verified.length > 1 || verified.some(row => row.reading_date !== date)) throw new Error("Unverified reading");
  return verified[0] || null;
}
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// the dopamine-menu picker — "what do you have time for?" → a bounded set by time band.
// Each band offers a read · a listen · a make/awe prompt (the read/listen come from loaded content;
// the make/awe is a gentle seeded prompt). NOT an infinite feed.
const TIME_BANDS = [
  { key: "few", label: "A few minutes", sub: "a quick read · one track · a small wonder", Icon: Clock, cw: "sage",
    make: { title: "Notice one beautiful thing right now", line: "A daily awe drop — look up, or out the window." } },
  { key: "fifteen", label: "Fifteen minutes", sub: "an essay · a podcast chapter · a tiny make", Icon: Coffee, cw: "gold",
    make: { title: "Make a proper cup of tea, fully", line: "Romance the mundane — no multitasking." } },
  { key: "evening", label: "A whole evening", sub: "a story · a long listen · a quiet hour", Icon: Sunset, cw: "plum",
    make: { title: "A quiet hour, permission granted", line: "You're allowed an evening that's just yours." } },
];

// ── "Why this is good for you" (piece E) ─────────────────────────────────────
// The honest split, from mnt/femwell/research_piece_e_permission_evidence.md
// (every citation web-checked 2026-07-17): where there's REAL evidence we cite it
// (author + finding), mirroring the sky reader's Helfrich-Förster/Cajochen pattern;
// where there ISN'T we say so plainly as a KINDNESS — never a slogan dressed as
// science. The cycle-phase line is deliberately kindness: no study says pace to your
// cycle, but real documented symptoms make gentleness reasonable (that's the exact
// trap a prior pass nearly shipped as fake science).
const WHY = {
  rest: { cite: { finding: "Properly switching off from work — real mental detachment — predicts better mood, more next-day energy and higher life satisfaction. The rest isn't wasted; it's what lets the rest of you work.", source: "Sonnentag & Fritz, J. Organizational Behavior (2015)" } },
  nature: { cite: { finding: "Time outdoors is tied to better wellbeing — the effect tends to show around two hours across a week, so a short go outside genuinely counts toward it.", source: "White et al., Scientific Reports (2019)" } },
  walk: { cite: { finding: "A single walk reliably lifts mood and eases low feelings, and regular walking is linked to less depression and anxiety.", source: "Meta-analysis, JMIR Public Health (2024)" } },
  savouring: { cite: { finding: "Giving your full attention to one small pleasure — savouring it rather than rushing past — is linked to more positive emotion and wellbeing.", source: "Bryant & Veroff, Savoring (2007)" } },
  connection: { cite: { finding: "Reaching out is valued far more than we expect it to be — and close ties are among the strongest predictors of a long, well life.", source: "Liu et al. (2022); Holt-Lunstad et al. (2010)" } },
  cycle: { kindness: "There's no study that says slow down for your cycle — but real, documented symptoms can make a gentler pace the sensible, kind choice. This is permission, not a prescription." },
  plain: { kindness: "No study here — just a kindness. Leisure is the point; it doesn't have to earn its keep to be allowed." },
};
// title → evidence key (substring match; anything unmapped falls to KINDNESS, never
// to fake science). Awe has its own strong citation but lives on the top-shelf grid.
function whyFor(title = "") {
  const t = title.toLowerCase();
  if (/\bten minutes outside\b|no phone|outside/.test(t)) return WHY.nature;
  if (/long walk|\bwalk\b/.test(t)) return WHY.walk;
  if (/text the friend|friend/.test(t)) return WHY.connection;
  if (/cook something|make a proper cup|tea/.test(t)) return WHY.savouring;
  if (/gentler pace|your .* week|luteal|menstrual|follicular|ovulatory/.test(t)) return WHY.cycle;
  if (/slow sunday|rest|quiet hour|early night|reward for the work/.test(t)) return WHY.rest;
  return WHY.plain;
}

// ── small helpers (mirror Lifestyle.jsx) ─────────────────────────────────────
function stripHtml(str) { return str ? str.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : ""; }
const lfTypeOf = (i) => {
  const m = String(i?.media_type || "").toUpperCase();
  const c = String(i?.content_type || "").toUpperCase();
  if (/PODCAST|AUDIO/.test(m)) return "audio";
  if (/VIDEO|CLIP|TIKTOK|INSTAGRAM|REEL/.test(m)) return "video";
  if (c === "FICTION") return "book";
  if (c === "STORY") return "story";
  if (c === "GUIDE") return "guide";
  return "article";
};
const isTikTok = (i) => /TIKTOK|INSTAGRAM|REEL/.test(String(i?.media_type || "").toUpperCase());
// our per-type lane → the card language's `type` (§6.7.7 variation set)
const CARD_TYPE_OF = (i) => {
  const t = lfTypeOf(i);
  return t === "video" ? "video" : t === "audio" ? "audio" : t === "book" ? "book" : t === "story" ? "daily_story" : "article";
};
const metaOf = (i) => [i?.source_name || i?.author_name, i?.category].filter(Boolean).join(" · ") || "FemWell Editorial";
// A HUMAN duration — the ONE shared formatter (src/utils/duration.js), so a raw-seconds label
// like "2700" can never leak again from any surface. `durLabel` stays as the local alias the
// call sites already use.
const durLabel = fmtDuration;

// piece G — the OPEN state's fuller body, from the item's OWN real fields. Measured
// (mnt/femwell/measure_piece_g_body_fields.md): `lede` is the ONLY long field (~4,300ch
// articles) and is never equal to `summary`; ~85% of articles have no lede but 91% carry
// real `takeaways`. So: full body = the chapter bodies OR a substantial lede; anything
// shorter is NOT a body (it would just echo the teaser) → returns [] and the expand leans
// on the teaser + takeaways + an honest reader note. Never invents.
const G_BODY_MIN = 800;   // below this, it's a teaser not a body → no prose, lean on takeaways
const G_BODY_MAX = 4800;  // a generous magazine taster; the whole piece lives in the reader
// Clean an HTML/markdown body into PLAIN PARAGRAPHS — crucially preserving paragraph breaks
// (stripHtml collapses ALL whitespace, which would flatten a 4,300-char lede into one wall of
// text) and stripping markdown chrome (## headings, **bold**, list bullets) so the expand reads
// as magazine prose, not raw source.
const toParas = (s) => String(s || "")
  .replace(/\r/g, "")
  .replace(/<\s*br\s*\/?>/gi, "\n")
  .replace(/<\/\s*(p|div|h[1-6]|li|blockquote)\s*>/gi, "\n\n")
  .replace(/<[^>]+>/g, "")
  .replace(/^\s{0,3}#{1,6}\s+/gm, "")       // markdown ATX headings
  .replace(/\*\*(.+?)\*\*/g, "$1")          // bold
  .replace(/`([^`]+)`/g, "$1")              // inline code
  .replace(/^\s*[-*+]\s+/gm, "• ")          // list bullets → a real bullet
  .replace(/[ \t]+/g, " ")
  .split(/\n\s*\n+/).map((p) => p.replace(/\n/g, " ").trim()).filter(Boolean);
const contentBodyOf = (r) => {
  const paras = (Array.isArray(r?.chapters_json) && r.chapters_json.length)
    ? r.chapters_json.flatMap((c) => toParas(c?.body || ""))
    : toParas(r?.lede || "");
  if (paras.join(" ").length < G_BODY_MIN) return [];   // content gap → the expand says so honestly
  const out = []; let n = 0;                             // cap to a taster, whole paragraphs only
  for (const p of paras) { if (n && n + p.length > G_BODY_MAX) break; out.push(p); n += p.length; }
  return out;
};
const takeawaysOf = (r) => {
  const arr = Array.isArray(r?.takeaways) ? r.takeaways : [];
  return arr.map((t) => stripHtml(typeof t === "string" ? t : (t?.text || t?.point || t?.title || ""))).filter(Boolean).slice(0, 6);
};
// Playable videos, BEST FIRST. Measured (measure_usable_videos.md): all 919 rows render, but
// only 138 carry a real (>=120-char) summary — those are the considered ones. The rest are
// thin (often Shorts / personal clips), so we prefer the bodied ones for a flagship slot and
// only fall back to the thin tail when there's nothing better. Never shows an unplayable row.
const playableVideos = (list) => {
  const playable = (list || []).filter((r) => r && r.video_id && r.is_embeddable !== false);
  const bodied = playable.filter((r) => stripHtml(r.summary || "").length >= 120);
  return bodied.length ? bodied : playable;
};
// a SHORT summary (piece #3, audio cards) — the PLAYER is the content, not a wall of
// podcast description. First ~2 sentences, cut cleanly at a sentence/word boundary.
const shortSummary = (text, max = 260) => {
  const s = stripHtml(text || "");
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return stop > max * 0.5 ? cut.slice(0, stop + 1) : cut.replace(/\s+\S*$/, "") + "…";
};
// daily-story card taster (piece G) — clean markdown + real paragraphs (not a stripHtml wall),
// lift a short opening line as the excerpt pull-quote, keep the rest (capped) as the body so the
// two never duplicate. The full chapter still lives in the reader.
const storyTaster = (segmentText) => {
  const p = toParas(segmentText || "");
  if (!p.length) return { excerpt: undefined, body: [] };
  const useLead = p[0].length <= 300;
  const excerpt = (useLead ? p[0] : p[0].slice(0, 240)) || undefined;
  const rest = useLead ? p.slice(1) : p;
  const body = []; let n = 0;
  for (const x of rest) { if (n && n + x.length > G_BODY_MAX) break; body.push(x); n += x.length; }
  return { excerpt, body };
};

// ════════════════════════════════════════════════════════════════════════════
// ── PEEK SHELF — one half of a StackedCard: a horizontal peek sub-slider of tap-to-expand
// cover-cards (edge-peek + dots + subtle ‹ ›). Mirrors the approved /StackedExpandDemo geometry.
// Children may be CoverCards or (where a lens is genuinely interactive) a Panel.
function PeekShelf({ label, accent, children }) {
  const trackRef = useRef(null);
  const [active, setActive] = useState(0);
  const arr = (Array.isArray(children) ? children : [children]).flat().filter(Boolean);
  const last = Math.max(0, arr.length - 1);
  const kids = () => (trackRef.current ? [...trackRef.current.children].filter((c) => c.offsetWidth > 40) : []);
  const onScroll = () => {
    const el = trackRef.current; if (!el) return;
    let best = 0, bd = Infinity;
    kids().forEach((c, i) => { const d = Math.abs(c.offsetLeft - el.offsetLeft - el.scrollLeft); if (d < bd) { bd = d; best = i; } });
    if (best !== active) setActive(best);
  };
  const goTo = (i) => { const idx = Math.max(0, Math.min(last, i)); setActive(idx); const el = trackRef.current; const c = kids()[idx]; if (el && c) el.scrollLeft = c.offsetLeft - el.offsetLeft; };
  // EMPTY GUARD: an empty shelf must NOT render a blank track (that was the huge blank "Free
  // classics" card in Halli's screenshot — gutendex was slow/empty so classicCards was []).
  // Render a quiet, honest line at a natural height instead of a void.
  if (arr.length === 0) {
    return (
      <div style={{ height: "100%", minHeight: 0, display: "flex", flexDirection: "column" }}>
        {label && <div style={{ ...lbl, marginBottom: 7, flexShrink: 0 }}>{label}</div>}
        <div style={{ flex: 1, minHeight: 120, display: "grid", placeItems: "center", border: `1px dashed ${T.paperDeep}`, borderRadius: 16, background: `${T.paperHi}`, padding: "18px 16px" }}>
          <span style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14.5, color: T.muted, textAlign: "center", lineHeight: 1.45 }}>Filling out soon — check back as the shelf grows.</span>
        </div>
      </div>
    );
  }
  return (
    <div style={{ height: "100%", minHeight: 0, display: "flex", flexDirection: "column" }}>
      {label && <div style={{ ...lbl, marginBottom: 7, flexShrink: 0 }}>{label}</div>}
      <div ref={trackRef} onScroll={onScroll} className="fw-peek-track"
        style={{ flex: 1, minHeight: 0, display: "flex", gap: 12, overflowX: "auto", scrollSnapType: "x mandatory", WebkitOverflowScrolling: "touch", overscrollBehaviorX: "contain", scrollbarWidth: "none", padding: "2px 0",
          // the next card PEEKS at the right edge — fade it so it reads as "more, swipe over"
          // instead of hard-clipped cut-off letters (Halli's screenshot). ~24px soft edge.
          WebkitMaskImage: "linear-gradient(90deg, #000 0, #000 calc(100% - 26px), transparent 100%)",
          maskImage: "linear-gradient(90deg, #000 0, #000 calc(100% - 26px), transparent 100%)" }}>
        <style>{`.fw-peek-track::-webkit-scrollbar{display:none}`}</style>
        {arr.map((c, i) => (
          <div key={i} style={{ flex: "0 0 94%", maxWidth: 420, scrollSnapAlign: "start", display: "flex", flexDirection: "column", minWidth: 0 }}>{c}</div>
        ))}
        <div aria-hidden style={{ flex: "0 0 4px" }} />
      </div>
      {arr.length > 1 && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, padding: "6px 0 0", flexShrink: 0 }}>
          <button onClick={() => goTo(active - 1)} disabled={active === 0} aria-label="Previous" style={navBtnSm(active === 0)}><ChevronLeft size={14} /></button>
          <div style={{ display: "flex", gap: 5 }}>
            {arr.map((_, i) => <button key={i} onClick={() => goTo(i)} aria-label={`Card ${i + 1}`} style={{ width: i === active ? 15 : 6, height: 6, borderRadius: 999, border: "none", padding: 0, background: i === active ? accent : T.paperDeep, cursor: "pointer", transition: "width .2s" }} />)}
          </div>
          <button onClick={() => goTo(active + 1)} disabled={active === last} aria-label="Next" style={navBtnSm(active === last)}><ChevronRight size={14} /></button>
        </div>
      )}
    </div>
  );
}
const navBtnSm = (disabled) => ({ width: 28, height: 28, borderRadius: 999, border: `1px solid ${T.paperDeep}`, background: disabled ? "transparent" : "rgba(244,239,227,0.9)", color: disabled ? T.paperDeep : T.muted, display: "grid", placeItems: "center", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1, flexShrink: 0 });

// piece H — the doorway from the Listen & watch board to the full "Everything to watch &
// listen" contents page (flora covers, our language, filters). A peek-shelf tail card.
function MoreTile({ label, sub, accent }) {
  return (
    <button onClick={() => window.location.assign("/WatchListen")} className="fw-elite-press" aria-label={label}
      style={{ width: "100%", height: "100%", minHeight: 150, textAlign: "left", border: `1px dashed ${accent}`, borderRadius: 18, cursor: "pointer",
        background: `linear-gradient(165deg, ${T.paperHi} 0%, ${accent}12 100%)`, display: "flex", flexDirection: "column", justifyContent: "center", padding: "16px" }}>
      <span style={{ width: 42, height: 42, borderRadius: 13, background: `${accent}1F`, display: "grid", placeItems: "center", marginBottom: 12 }}><Compass size={22} color={accent} /></span>
      <div style={{ fontFamily: SERIF, fontWeight: 600, fontSize: 19, lineHeight: 1.15, color: OXBLOOD }}>{label}</div>
      <div style={{ fontFamily: SERIF, fontSize: 14.5, color: T.inkSoft, lineHeight: 1.45, marginTop: 4 }}>{sub}</div>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontFamily: UI, fontSize: 13, fontWeight: 800, color: accent, marginTop: 10 }}>See everything <ChevronRight size={16} /></span>
    </button>
  );
}
// ── the StackedCard structure: TOP shelf + the quiet gold hairline + BOTTOM shelf ──
function StackedShelves({ top, bottom }) {
  return (
    <div style={{ height: "100%", minHeight: 0, display: "flex", flexDirection: "column" }}>
      <div style={{ flex: 1, minHeight: 0 }}>{top}</div>
      <div aria-hidden style={{ flexShrink: 0, height: 1, background: `linear-gradient(90deg, transparent, ${T.gold}, transparent)`, opacity: 0.5, margin: "9px 0" }} />
      <div style={{ flex: 1, minHeight: 0 }}>{bottom}</div>
    </div>
  );
}

// The six boards: the horizontal swipe-slider by default (live), OR — in chip-focus mode — just the
// ONE focused board shown full-width (no swipe). `focusBoard == null` keeps the exact live slider.
function FocusableBoards({ focusBoard, sliderRef, gold, children }) {
  if (focusBoard == null) {
    return (
      <div ref={sliderRef} style={{ marginTop: 20, position: "relative" }}>
        <SliderArrows sliderRef={sliderRef} />
        <ClipboardSlider hint="Slide your shelf →" accent={gold} wide light>{children}</ClipboardSlider>
      </div>
    );
  }
  const boards = Children.toArray(children).filter(isValidElement);
  return <div style={{ marginTop: 20 }}>{boards[focusBoard] || null}</div>;
}

function exactSkySource(search) {
  const params = new URLSearchParams(search);
  return JSON.stringify(["reading", "lesson", "lessonVersion", "listen", "listenVersion"].map(name => params.get(name) || ""));
}

const loadSkyFocus = () => import("./SkyFocus");
const loadBooksStoryFocus = () => import("./BooksStoryFocus");
const loadReader = () => import("@/components/lifestyle/DailyStoryReader");

function RoutedLifestyleShell(props) {
  const navigate = useNavigate();
  const location = useLocation();
  return <LifestyleShell key={props.accountId} {...props} navigate={navigate} routePathname={location.pathname} routeSearch={location.search} routeState={location.state} routeKey={location.key}/>;
}
export default function LifestyleEliteShell(props = {}) {
  const routed = useInRouterContext();
  // Standalone founder studies can render without App's router; main keeps one document/player.
  return routed ? <RoutedLifestyleShell {...props}/> : <LifestyleShell {...props} navigate={href=>window.location.assign(href)}/>;
}
function LifestyleShell({ navigate, routePathname, routeSearch, routeState, routeKey, accountId, routeActive: routeVisible = true, enableFocus = false, layout = null, clean = false, previewActions = false, initialSection = null, continuousSky = false, celestialSky = false, botanicalHeader = false, firstFoldVariant = null, dailySkyLessons = false, artDirection = null, skyWorld = null, contentRoute, focusedPreview = false, calmLayout = false } = {}) {
  const [user, setUser] = useState(null);
  const [accountFailed, setAccountFailed] = useState(false);
  const [returnCheck, setReturnCheck] = useState("ready");
  const routeActive = routeVisible && returnCheck === "ready";
  const refreshProfile = useRef(false);
  const profileMutationRevision = useRef(0);       // confirmed saves outrank older profile reads
  useLayoutEffect(() => {
    if (!user?.id) return;
    const invalidate = event => {
      if (event.detail?.ownerId && event.detail.ownerId !== user.id) return;
      refreshProfile.current = true;
      setReturnCheck(current => current === "changed" ? current : "checking");
    };
    window.addEventListener("femwell:profile-updated", invalidate);
    return () => window.removeEventListener("femwell:profile-updated", invalidate);
  }, [user?.id]);
  // Preserve the room and its draft while the active owner is checked.
  useLayoutEffect(() => {
    if (!routeVisible && user?.id) setReturnCheck(current => current === "changed" ? current : "checking");
  }, [routeVisible, user?.id]);
  useEffect(() => {
    if (!routeVisible || returnCheck !== "checking" || !user?.id) return;
    let cancelled = false;
    freshAccount().then(async account => {
      if (cancelled) return;
      if (account?.id !== user.id) {
        setReturnCheck("changed");
        return;
      }
      if (refreshProfile.current) {
        const revision = profileMutationRevision.current;
        const profiles = await readProfiles(user.id);
        if (cancelled) return;
        const verified = await freshAccount();
        if (cancelled) return;
        if (verified?.id !== user.id) {
          setReturnCheck("changed");
          return;
        }
        if (revision !== profileMutationRevision.current) throw new Error("Profile changed");
        const chosen = pickProfile(profiles);
        setProfile(chosen);
        setSavedIds(chosen?.saved_item_ids || []);
        setProfileKeepsError(false);
        refreshProfile.current = false;
      }
      setReturnCheck("ready");
    }).catch(() => {
      if (!cancelled) setReturnCheck("failed");
    });
    return () => { cancelled = true; };
  }, [routeVisible, returnCheck, user?.id]);
  const [skyArrival, setSkyArrival] = useState(() => ({pathname:window.location.pathname,search:window.location.search}));
  useEffect(() => {
    // The cached page stays mounted under /Saved and other routes. Their URL
    // must not remount an open Sky draft while Lifestyle is hidden.
    if (!routeActive) return;
    const pathname = routePathname ?? window.location.pathname;
    const search = routeSearch ?? window.location.search;
    // A primary-tab return has no section query. It is not an instruction to
    // replace a retained exact Sky edition or its in-progress note with today.
    setSkyArrival(current => current.pathname === pathname && (!search || current.search === search) ? current : {pathname,search});
  }, [routeActive, routePathname, routeSearch]);
  const returnToMain = contentRoute === "/Lifestyle";
  const launcherReturn = useRef(null);
  useEffect(() => {
    const pending = launcherReturn.current;
    if (!pending || !routeActive || routePathname === pending.destination) return;
    launcherReturn.current = null;
    if (routePathname !== pending.source || pending.ownerId !== user?.id) return;
    // The kept-alive room owns this button. Leave scroll restoration to App
    // and avoid overriding an intentional focus change on the new page.
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active !== document.body && active !== pending.button) return;
      if (pending.button?.isConnected) pending.button.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [routeActive, routePathname, user?.id]);
  const savedHref = `/Saved?tab=LIFESTYLE${calmLayout ? "&appearance=calm" : ""}${returnToMain ? "&from=lifestyle-main" : "&from=lifestyle-ideas"}`;
  const watchHref = `/WatchListen?appearance=calm${returnToMain ? "&from=lifestyle-main" : "&from=lifestyle-ideas"}`;
  const openMediaDirectory = (mode, button) => {
    if (user?.id && routeActive) {
      launcherReturn.current = { source: routePathname, destination: "/WatchListen", ownerId: user.id, button };
    }
    const href = `/WatchListen?mode=${mode}${calmLayout ? "&appearance=calm" : ""}${returnToMain ? "&from=lifestyle-main" : "&from=lifestyle-ideas"}`;
    navigate(href, { state: { lifestyleSource: routePathname } });
  };
  const foldVariant = clean && (["living", "garden", "almanac", "canopy"].includes(firstFoldVariant) || isLivingDirection(firstFoldVariant)) ? firstFoldVariant : null;
  const livingDemo = isLivingDirection(foldVariant) || ["reading-room","sky-worlds"].includes(artDirection);
  const worldDirection = artDirection === "sky-worlds" ? getSkyWorld(skyWorld).id : foldVariant;
  const selectedPresentation = artDirection === "sky-worlds" && worldDirection === "petal-press" ? "folio" : undefined;
  // CLEAN (§2.7 whole-page): the page-level ground + footer outside this tree follow via a body class.
  useEffect(() => {
    if (!clean) return undefined;
    document.body.classList.add("fw-clean-page");
    return () => document.body.classList.remove("fw-clean-page");
  }, [clean]);
  const {rows:keptSkyLessons,loading:skySavesLoading,error:skySavesError,retry:retrySkySaves} = useLessonSaves(livingDemo ? user?.id : null);
  const skySavedCount = !skySavesLoading && !skySavesError ? keptSkyLessons.filter(row=>row.user_id===user?.id).length : 0;
  const [profile, setProfile] = useState(null);
  const [keepsRevision, setKeepsRevision] = useState(0);
  const [profileKeepsError, setProfileKeepsError] = useState(false);
  const [profileKeepsLoading, setProfileKeepsLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  // CHIP-FOCUS (demo-flag, default OFF → live /Lifestyle is byte-identical). When on, tapping a
  // controller chip focuses the whole page onto that section: For-you filters to it, the boards
  // collapse to that ONE board shown full, the glance stays global. `null` = the full page.
  const [focusSection, setFocusSection] = useState(null);
  const [roomRevision, setRoomRevision] = useState(0);
  const [skyActionRequest, setSkyActionRequest] = useState(null);
  const selectRoomRef = useRef(null);
  const [skyActionState, setSkyActionState] = useState({ loading: true, hasChart: false, failed: false, signedIn: null });

  // real content (grouped per type, mirrors LifestyleForYou)
  const [items, setItems] = useState([]);          // all PUBLISHED LifestyleItems
  const [gutenberg, setGutenberg] = useState([]);  // public-domain books
  const [chapters, setChapters] = useState([]);    // the whole active series (one gating contract)
  const [horoscope, setHoroscope] = useState(null);// today's HoroscopeReading
  const [savedIds, setSavedIds] = useState([]);    // UserProfile.saved_item_ids (the SAVE field)
  const acceptAcknowledgedSavedIds = useCallback(ids => {
    profileMutationRevision.current += 1;
    setSavedIds(ids);
  }, []);
  const [skyNotes, setSkyNotes] = useState([]);    // recent SkyNote rows (real, persisted)
  const [skyErrors, setSkyErrors] = useState({});
  const [skyBusy, setSkyBusy] = useState(false);
  const noteRevision = useRef(0);
  const continuationRoute = useRef(contentRoute || routePathname || window.location.pathname);
  const continuationActive = routeActive && (!routePathname || routePathname === continuationRoute.current || (continuationRoute.current === "/Lifestyle" && routePathname === "/LifestyleElite"));
  const {items: continueItems, refresh: loadContinue, legacyRecovery, recoverLegacy} = useLifestyleContinuation({ownerId: user?.id, enabled: !loading && !!user?.id, active: continuationActive, routePathname, catalogue: gutenberg});

  // overlays
  const [calOpen, setCalOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const jumpReturnRef = useRef(null);
  const [chapterOpen, setChapterOpen] = useState(false);
  const [readingOpen, setReadingOpen] = useState(false);
  const [expanded, setExpanded] = useState(null);   // the tap-to-expand card item (§6.7.7)
  const roomArrival = new URLSearchParams(routeSearch ?? window.location.search);
  const [roomsOpen, setRoomsOpen] = useState(false);
  const roomOrigin = useRef(null);
  const openFullRoom = (room, topic, scrollTop) => {
    if (!routeActive || !validGoodLifeRoom(room)) return;
    roomOrigin.current = { key: routeKey, source: routePathname, owner: user?.id };
    // Preview routes unmount on navigation. Keep their selection on the original
    // entry so browser Back and the in-page link land on the same room.
    if (["/LifestyleElite", "/CalmLifestyleDemo"].includes(routePathname)) {
      const url = new URL(window.location.href);
      url.searchParams.delete("tab");
      url.searchParams.set("section", "good");
      url.searchParams.set("room", room);
      url.searchParams.set("topic", topic);
      const state = window.history.state;
      window.history.replaceState({ ...state, usr: { ...state?.usr, goodLifeRestore: { room, topic, scrollTop } } }, "", url);
    }
    navigate(`/${room}`, { state: { goodLifeReturn: { source: routePathname, room, topic } } });
  };
  const [bookChoicesRevision, setBookChoicesRevision] = useState(0);
  const [focusedRaw, setFocusedRaw] = useState(null);
  // good-life bottom shelf (piece E) — a tapped permission/joy slip opens IN-BOARD via the
  // FaceOverlay. gLFace holds the tapped slip ({slip}); gLDone tracks which slips' "one doable
  // thing" has been ticked in place this session.
  const [gLFace, setGLFace] = useState(null);
  const [gLDone, setGLDone] = useState({});
  const [readerOpen, setReaderOpen] = useState(false); // the REAL immersive Daily Story reader
  const [readerStart, setReaderStart] = useState(null); // chapter index to open the reader at (StoryFocus)
  const storyArrival = useRef(null);
  const [storyUnavailable, setStoryUnavailable] = useState(false);
  const readingOrigin = useRef(null);
  const [bookReader, setBookReader] = useState(null);  // #4 — a FemWell fiction book, read IN PLACE (no route)
  const [jessOpen, setJessOpen] = useState(false);     // Track B — Jess's full-read inner sheet
  const [loadSeed] = useState(() => (_lifeLoadSeed = (_lifeLoadSeed + 7) % 9973)); // rotates per visit
  const [skyOpen, setSkyOpen] = useState(false);       // the REAL horoscope reader + birth-chart onboarding
  const [heroCard, setHeroCard] = useState(() => _lifeHeroCard); // the controller-hero’s active chip
  const [toast, setToast] = useState(null);
  const sliderRef = useRef(null);
  const savePending = useRef(false);
  const saveIntent = useRef(null);
  const saveMounted = useRef(true);
  useEffect(() => { saveMounted.current = true; return () => { saveMounted.current = false; }; }, []);
  const [planRequest, setPlanRequest] = useState(null);
  const planResolve = useRef(null);
  const planReturn = useRef(null);
  const ownerRef = useRef(null);
  ownerRef.current = user?.id;
  const startPlan = useCallback(arg => {
    if (!ownerRef.current) { setToast("Sign in to plan a time"); return Promise.resolve(false); }
    if (planResolve.current) return Promise.resolve(false);
    return new Promise(resolve => { planResolve.current = resolve; setPlanRequest({ owner: ownerRef.current, request: arg }); });
  }, []);
  const finishPlan = (result, destination) => {
    if (destination === "planner" && planRequest?.request.slip) {
      planReturn.current = { owner: planRequest.owner, slip: planRequest.request.slip, key: window.history.state?.key };
    }
    setPlanRequest(null);
    const resolve = planResolve.current;
    planResolve.current = null;
    resolve?.(result);
  };
  const visiblePlan = planRequest?.owner === user?.id ? planRequest?.request : null;
  useEffect(() => {
    if (planRequest && planRequest.owner !== user?.id) finishPlan(false);
  }, [planRequest, user?.id]);
  useEffect(() => () => { planResolve.current?.(false); }, []);

  const flash = (m) => { setToast(m); window.clearTimeout(flash._t); flash._t = window.setTimeout(() => setToast(null), 2300); };

  // ── cycle phase (graceful if absent) ──────────────────────────────────────
  const phaseKey = useMemo(() => getCurrentCyclePhase(profile), [profile]);
  const ph = phaseMeta(phaseKey || "follicular");
  // Use the SHARED hook, not a local formula. This used to do its own wall-clock
  // `Date.now() - start` maths, which is not normalised to local midnight — so between
  // local midnight and the UTC day boundary it reported a day one BEHIND every other
  // surface (measured live at 00:14 BST: this shell said Day 7, the morning brief said
  // Day 8). One derivation, one answer.
  const cycleDay = useCycleDay(profile).cycleDay;
  const { feed, phaseFeed } = useLifestyleFeed(loading ? null : user?.id, phaseKey);
  const { archiveKeeps, resolvedKeeps, keepsLoading, keepsError, removeConfirmed: removeConfirmedKeeps, invalidateSources: invalidateKeptSources } = useLifestyleKeeps({
    ownerId: user?.id, enabled: !!selectedPresentation, profile, savedIds, items, revision: keepsRevision,
  });
  useLifestyleKeepAcknowledgements({ ownerId: user?.id, setProfile, setSavedIds: acceptAcknowledgedSavedIds });

  // ── grouped content (per-type rows, like LifestyleForYou) ─────────────────
  const grouped = useMemo(() => {
    const by = { article: [], story: [], book: [], video: [], audio: [], guide: [], tiktok: [] };
    (items || []).forEach((i) => {
      const t = lfTypeOf(i);
      if (t === "video" && isTikTok(i)) by.tiktok.push(i); else (by[t] = by[t] || []).push(i);
    });
    return by;
  }, [items]);

  // THE gate — the same chapter every surface shows today (evergreen unless a fresh one exists)
  const storyPick = useMemo(() => chapterForDay(chapters), [chapters]);
  const story = storyPick?.chapter || null;
  useEffect(() => {
    if (!routeActive || loading || routePathname !== "/Lifestyle") return;
    const query = new URLSearchParams(routeSearch);
    if (query.get("tab") !== "daily_story" || !query.has("open")) {
      if (storyArrival.current) {
        storyArrival.current = null;
        setReaderOpen(false);
        setStoryUnavailable(false);
      }
      return;
    }
    if (storyArrival.current?.key === routeKey) return;
    const id = query.get("open");
    const available = readingPosition(chapters, storyPick, new Date(), user?.id);
    const index = available?.pool.findIndex(row => row.id === id) ?? -1;
    storyArrival.current = { key: routeKey, back: !!routeState?.fromTodayStory && routeKey !== "default" };
    if (index < 0 || index >= available.unlockedCount) {
      setStoryUnavailable(true);
      setReaderOpen(false);
      return;
    }
    setStoryUnavailable(false);
    setReaderStart({ index, chapterId: id, nonce: routeKey });
    setReaderOpen(true);
  }, [routeActive, loading, routePathname, routeSearch, routeKey, routeState, chapters, storyPick, user?.id]);
  const leaveStory = () => {
    setReaderOpen(false);
    setStoryUnavailable(false);
    if (storyArrival.current) {
      const back = storyArrival.current.back;
      storyArrival.current = null;
      if (back) navigate(-1);
      else navigate("/Lifestyle?section=books", { replace: true });
    } else loadContinue();
  };
  const restoreReadingOrigin = () => {
    const origin = readingOrigin.current;
    readingOrigin.current = null;
    if (!origin) return;
    const id = origin.dataset?.fwReadingId;
    requestAnimationFrame(() => {
      if (!routeActive || (document.activeElement !== document.body && document.activeElement?.isConnected)) return;
      const target = origin.isConnected ? origin : Array.from(document.querySelectorAll("[data-fw-reading-id]"))
        .find(button => id && button.dataset.fwReadingId === id);
      target?.focus({ preventScroll: true });
    });
  };
  const acceptSkyReading = useCallback((reading, ownerId) => {
    if (!user?.id || ownerId !== user.id || !validLifestyleReceipt(reading) || reading.user_id !== user.id || !reading.id || reading.reading_date !== nowISO().slice(0, 10)) return;
    setSkyErrors(previous => ({ ...previous, reading: false }));
    setHoroscope(previous => newestOwnedReading(previous, reading, user.id));
  }, [user?.id]);
  const openTodaysChapter = useCallback(() => {
    if (selectedPresentation && story) { setReaderStart(storyPick?.index ?? 0); setReaderOpen(true); }
    else setChapterOpen(true);
  }, [selectedPresentation, story, storyPick?.index]);
  const storyNext = useMemo(() => nextChapterOf(chapters), [chapters]);
  const storyRead = story ? isChapterRead(story.id, user?.id) : false;
  const storyReadCount = useMemo(() => readCount(chapters, storyPick, user?.id), [chapters, storyPick, expanded, readerOpen, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const recordStoryCompletion = useCallback((index, chapter) => {
    if (!chapter?.id) return;
    if (!markChapterRead(chapter.id, user?.id)) return;
    recordProgress(chapter.id, chapter.day_number ?? index, user?.id);
  }, [user?.id]);

  // Track A — the editor pick is now the feed's TOP personalised read (not just the first story).
  const morePicks = useMemo(() => [grouped.article[0], grouped.video[0], grouped.audio[0]].filter(Boolean).slice(0, 2), [grouped]);
  const savedItems = useMemo(() => {
    const pool = selectedPresentation ? [...resolvedKeeps, ...(items || [])] : (items || []);
    const ownedIds = selectedPresentation
      ? new Set([...savedIds, ...archiveKeeps.filter(keep => keep.item_type === "LIFESTYLE").map(keep => keep.item_id).filter(Boolean)])
      : new Set(savedIds);
    const seen = new Set();
    return pool.filter(i => ownedIds.has(i.id) && !seen.has(i.id) && seen.add(i.id));
  }, [items, savedIds, selectedPresentation, resolvedKeeps, archiveKeeps]);
  const isSaved = useCallback((id) => savedIds.includes(id) || archiveKeeps.some(keep=>keep.item_id===id), [savedIds,archiveKeeps]);

  // ── loaders (real, guarded — same calls as Lifestyle.jsx) ─────────────────
  // Essential content (real entities) — this gates the initial render. Kept off the external
  // gutendex fetch so a slow public-domain API can never hold the whole page on the loader.
  // Keep successful pools available when an independent request fails. An explicit
  // retry asks for the missing pools only, without dropping selected sources.
  const pools = useRef(new Map());
  const [catalogueErrors, setCatalogueErrors] = useState([]);
  const [catalogueBusy, setCatalogueBusy] = useState(false);
  const loadCatalogue = useCallback(async (keys = Object.keys(catalogueQueries)) => {
    const requests = keys.map(async key => {
      const [fields, sort, limit] = catalogueQueries[key];
      const rows = await withTimeout(base44.entities.LifestyleItems.filter({ status: "PUBLISHED", ...fields }, sort, limit), 6000, key);
      const verified = verifiedLifestyleRows(rows);
      if (verified.length > limit || verified.some(row => row.status !== "PUBLISHED" ||
          typeof row.title !== "string" || !row.title.trim() ||
          Object.entries(fields).some(([field, value]) => row[field] !== value))) {
        throw new Error("Unverified catalogue");
      }
      return verified;
    });
    return { keys, results: await Promise.allSettled(requests) };
  }, []);

  const acceptCatalogue = useCallback(({ keys, results }, owner) => {
    const failed = [];
    results.forEach((result, index) => {
      const key = keys[index];
      if (result.status === "fulfilled") pools.current.set(key, result.value);
      else failed.push(key);
    });
    setCatalogueErrors(previous => [...previous.filter(key => !keys.includes(key)), ...failed]);
    const seen = new Set();
    const rows = Object.keys(catalogueQueries).flatMap(key => pools.current.get(key) || []);
    const eligible = rows.filter(item => eligiblePublishedRead(item) && !isClickbait(item.title) &&
      !seen.has(item.id) && seen.add(item.id));
    setItems(visibleLifestyleItems(eligible, owner).map(item => ({ ...item, title: cleanTitle(item.title) })));
  }, []);

  // record a real action (open / save) so the feed LEARNS — fire-and-forget, never blocks UX,
  // never records the seeded fallback (no raw id). Reuses recordLifestyleAction (existing fn).
  const recordAction = useCallback((rawOrItem, action) => {
    const raw = rawOrItem?.raw || rawOrItem;
    if (!raw?.id || raw.editorial_local || String(raw.id).startsWith("seed-") || String(raw.id).startsWith("gut-")) return;
    try { base44.functions.invoke("recordLifestyleAction", { item_id: raw.id, action, category: raw.category || "", source_id: raw.source_id || raw.source_name || "" }).catch(() => {}); } catch { /* ignore */ }
  }, []);

  // Public-domain books — fetched in the BACKGROUND (never blocks the loader); the Books lane fills
  // in when it arrives, and quietly stays empty (FemWell fiction still shows) if gutendex is slow/down.
  const loadGutenberg = useCallback(async () => {
    try {
      const r = await fetch("https://gutendex.com/books?topic=women&languages=en&page_size=12", { signal: AbortSignal.timeout(8000) });
      if (!r.ok) return;
      const d = await r.json();
      setGutenberg((Array.isArray(d?.results) ? d.results : []).map((b) => ({
        id: `gut-${b.id}`, _gutenbergId: b.id, _book: "gutenberg",
        title: b.title || "", author: (b.authors?.[0]?.name) || "Public domain", tag: "Public domain", stars: 4,
        // gutendex ships a real précis per book — we were fetching it and throwing it away, which
        // is why the book cards had a placeholder line and a void. This is the book's own summary.
        summary: (Array.isArray(b.summaries) && b.summaries[0]) ? String(b.summaries[0]).replace(/\s+/g, " ").trim() : "",
        subjects: Array.isArray(b.subjects) ? b.subjects.slice(0, 3) : [],
      })));
    } catch { /* leave books to FemWell fiction */ }
  }, []);

  // Profile-only keeps are a separate source from physical SavedItems rows.
  // An empty result after a failed profile read is unknown, not an empty shelf.
  const retryProfileKeeps = useCallback(async () => {
    const owner = user?.id;
    if (!owner || profileKeepsLoading) return;
    const readRevision = profileMutationRevision.current;
    setProfileKeepsLoading(true);
    try {
      if ((await freshAccount())?.id !== owner) { setReturnCheck("changed"); return; }
      const profiles = await readProfiles(owner);
      if ((await freshAccount())?.id !== owner) { setReturnCheck("changed"); return; }
      // A confirmed save may land while this request is in flight. Its acknowledgement
      // is newer evidence than this response, so leave it visible and keep retry open.
      if (profileMutationRevision.current !== readRevision) {
        setProfileKeepsError(true);
        return;
      }
      const chosen = pickProfile(profiles);
      setProfile(chosen);
      setSavedIds(Array.isArray(chosen?.saved_item_ids) ? chosen.saved_item_ids : []);
      setProfileKeepsError(false);
    } catch { if (user?.id === owner) setProfileKeepsError(true); }
    finally { setProfileKeepsLoading(false); }
  }, [user?.id, profileKeepsLoading]);

  const retrySky = async () => {
    const owner = user?.id;
    if (!owner || skyBusy || !routeActive) return;
    const revision = noteRevision.current;
    setSkyBusy(true);
    try {
      if ((await freshAccount())?.id !== owner) { setReturnCheck("changed"); return; }
      const [notes, reading] = await Promise.all([
        skyErrors.notes ? readSkyNotes(owner).catch(() => null) : null,
        skyErrors.reading ? readCurrentSky(owner).catch(() => undefined) : null,
      ]);
      if ((await freshAccount())?.id !== owner) { setReturnCheck("changed"); return; }
      if (!saveMounted.current || ownerRef.current !== owner) return;
      if (notes && noteRevision.current === revision) setSkyNotes(notes);
      if (reading) setHoroscope(previous => newestOwnedReading(previous, reading, owner));
      setSkyErrors({ notes: skyErrors.notes && !notes, reading: reading === undefined });
    } catch {
      if (saveMounted.current) setReturnCheck("failed");
    } finally {
      if (saveMounted.current) setSkyBusy(false);
    }
  };

  // Keep the catalogue subscription while the tab is cached. Collapse all hidden
  // notifications into a single refresh after the warm account check succeeds.
  const catalogueVisible = useRef(false);
  const refreshCatalogue = useRef(null);
  useLayoutEffect(() => {
    catalogueVisible.current = routeActive;
    if (routeActive) refreshCatalogue.current?.();
  }, [routeActive]);

  // ── init ───────────────────────────────────────────────────────────────────
  useEffect(() => {
    let alive = true;
    (async () => {
      let account = null;
      let failed = false;
      try {
        account = await freshAccount();
        if (accountId && !account?.id) throw new Error("Account unavailable");
      } catch {
        failed = true;
      }
      if (!alive) return;
      if (accountId && account?.id && account.id !== accountId) {
        setReturnCheck("changed");
        return;
      }
      const owner = account?.id;
      const readRevision = profileMutationRevision.current;
      const [catalogue, story, profiles, readings, notes] = await Promise.all([
        loadCatalogue(),
        loadStoryChapters(),
        owner ? readProfiles(owner).catch(() => null) : null,
        owner ? readCurrentSky(owner).catch(() => undefined) : null,
        owner ? readSkyNotes(owner).catch(() => null) : [],
      ]);
      if (!alive) return;
      if (owner) {
        try {
          const verified = await freshAccount();
          if (!alive) return;
          if (verified?.id !== owner) {
            setReturnCheck("changed");
            return;
          }
        } catch {
          failed = true;
        }
      }
      if (!alive) return;
      setAccountFailed(failed);
      acceptCatalogue(catalogue, failed ? null : owner);
      setChapters(story);
      if (owner && !failed) {
        setUser(account);
        if (!profiles || profileMutationRevision.current !== readRevision) {
          setProfileKeepsError(true);
        } else {
          const chosen = pickProfile(profiles);
          setProfile(chosen);
          setProfileKeepsError(false);
          setSavedIds(Array.isArray(chosen?.saved_item_ids) ? chosen.saved_item_ids : []);
        }
        setSkyErrors({ notes: !notes, reading: readings === undefined });
        if (readings) setHoroscope(previous => newestOwnedReading(previous, readings, owner));
        if (notes) setSkyNotes(notes);
      }
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [accountId, loadCatalogue, acceptCatalogue]);

  // An incoming Listen link needs the media catalogue, not a separate
  // download of classic books. Start that once the visitor leaves Listen.
  const requestedClassics = useRef(false);
  useEffect(() => {
    if (loading || !routeActive || focusSection === "listen" || requestedClassics.current) return;
    requestedClassics.current = true;
    loadGutenberg();
  }, [loading, routeActive, focusSection, loadGutenberg]);

  useEffect(() => {
    if (loading || accountFailed) return;
    let active = true;
    const dirty = new Set();
    let busy = false;
    const refresh = async (requested = []) => {
      requested.forEach(key => dirty.add(key));
      if (!active || !dirty.size || busy || !catalogueVisible.current) return;
      busy = true;
      setCatalogueBusy(true);
      const keys = [...dirty];
      dirty.clear();
      try {
        if (user?.id && (await freshAccount())?.id !== user.id) { setReturnCheck("changed"); return; }
        if (!active) return;
        const catalogue = await loadCatalogue(keys);
        if (!active) return;
        if (!catalogueVisible.current) { keys.forEach(key => dirty.add(key)); return; }
        const verified = user?.id ? await freshAccount() : null;
        if (!active) return;
        if (verified?.id !== user?.id) { setReturnCheck("changed"); return; }
        if (!catalogueVisible.current) { keys.forEach(key => dirty.add(key)); return; }
        acceptCatalogue(catalogue, user?.id);
        invalidateKeptSources();
      } catch {
        if (active) setReturnCheck("failed");
      } finally {
        busy = false;
        if (active) setCatalogueBusy(false);
        if (dirty.size) refresh();
      }
    };
    refreshCatalogue.current = refresh;
    let unsubscribe;
    try {
      unsubscribe = base44.entities.LifestyleItems.subscribe(() => refresh(Object.keys(catalogueQueries)));
    } catch { /* catalogue remains available without a live subscription */ }
    return () => {
      active = false;
      refreshCatalogue.current = null;
      unsubscribe?.();
    };
  }, [loading, accountFailed, user?.id, loadCatalogue, acceptCatalogue, invalidateKeptSources]);

  // Exact authority at action time; acknowledge the requested keep before changing UI.
  const toggleSave = useCallback(async (item) => {
    if (!item?.id || savePending.current) return false;
    if (!user?.id) { flash("Sign in to keep this find"); return false; }
    const owner = user.id, itemId = item.id;
    const priorIntent = saveIntent.current;
    const sameIntent = priorIntent?.owner === owner && priorIntent.itemId === itemId && priorIntent.itemType === "LIFESTYLE";
    const target = sameIntent ? priorIntent.target : !isSaved(itemId);
    const intent = sameIntent ? priorIntent : { owner, itemId, itemType: "LIFESTYLE", target, removed: new Set() };
    saveIntent.current = intent;
    const current = () => saveMounted.current && ownerRef.current === owner;
    const assertOwner = async () => {
      if (!current() || (await freshAccount())?.id !== owner || !current()) throw new Error("Account changed");
    };
    savePending.current = true;
    try {
      let { profile: latest, physical } = await readLifestyleFindAuthority(owner, itemId, assertOwner);
      const removedSavedRecordIds = intent.removed;
      if (!target) {
        for (const row of physical) {
          await assertOwner();
          const result = await base44.entities.SavedItems.delete(row.id);
          if (result != null && !validLifestyleReceipt(result)) throw new Error("Removal not confirmed");
          removedSavedRecordIds.add(row.id);
        }
        ({ profile: latest, physical } = await readLifestyleFindAuthority(owner, itemId, assertOwner));
        if (physical.length) throw new Error("Removal not confirmed");
      }
      const before = latest?.saved_item_ids || [];
      const next = target ? (before.includes(itemId) ? before : [...before, itemId]) : before.filter(id => id !== itemId);
      await assertOwner();
      if ((!latest && target) || (latest && JSON.stringify(before) !== JSON.stringify(next))) {
        const result = latest
          ? await base44.entities.UserProfile.update(latest.id, { saved_item_ids: next })
          : await base44.entities.UserProfile.create({ user_id: owner, user_email: user.email, saved_item_ids: next });
        if (!validLifestyleReceipt(result) || typeof result.id !== "string" || !result.id.trim()) throw new Error("Wrong acknowledgement");
        const matches = row => validLifestyleReceipt(row) && row.id === result.id && row.user_id === owner && (!latest || row.id === latest.id) && Array.isArray(row.saved_item_ids) && validLifestyleReceipt(row.saved_item_ids) && JSON.stringify(row.saved_item_ids) === JSON.stringify(next);
        if (!matches(result)) {
          if (!result?.id || (latest && result.id !== latest.id) || (result.user_id && result.user_id !== owner)) throw new Error("Wrong acknowledgement");
          await assertOwner();
          const rows = await base44.entities.UserProfile.filter({ user_id: owner, id: result.id });
          const accepted = Array.isArray(rows) && validLifestyleReceipt(rows) && rows.length === 1 && matches(rows[0]) ? rows[0] : null;
          if (!accepted) throw new Error("Keep not confirmed");
          latest = accepted;
        } else latest = { ...latest, ...result };
      }
      await assertOwner();
      setProfile(latest ? { ...latest, saved_item_ids: next } : null); acceptAcknowledgedSavedIds(next);
      if (!target) {
        removeConfirmedKeeps(owner, keep => keep.item_type === "LIFESTYLE" && keep.item_id === itemId);
        setExpanded(card => card?._keep?.item_type === "LIFESTYLE" && card._keep.item_id === itemId ? null : card);
      }
      window.dispatchEvent(new CustomEvent("fw_sky_lesson_saved", { detail: { ownerId: owner, itemId, profile: { id: latest?.id || null, user_id: owner, saved_item_ids: next }, removedSavedRecordIds: [...removedSavedRecordIds] } }));
      saveIntent.current = null;
      flash(target ? "Kept for later" : "Removed from saved");
      if (target) recordAction(item, "save");
      return true;
    } catch { if (current()) { flash("Couldn't update your keeps — try again"); setKeepsRevision(n=>n+1); } return false; }
    finally { savePending.current = false; }
  }, [user, recordAction,isSaved,removeConfirmedKeeps,acceptAcknowledgedSavedIds]);

  const noteIntent = useRef(null);
  const noteSaving = useRef(false);
  const addSkyNote = async text => {
    const owner = user?.id;
    if (!owner || !text.trim() || noteSaving.current || !routeActive) return false;
    const active = () => saveMounted.current && ownerRef.current === owner && catalogueVisible.current;
    noteSaving.current = true;
    try {
      const row = await keepSkyNote(owner, text.trim(), horoscope?.moon_phase, noteIntent, active);
      if (!active()) return false;
      noteRevision.current += 1;
      setSkyNotes(previous => [row, ...previous.filter(note => note.id !== row.id)]);
      flash("Added to your sky diary");
      return true;
    } catch {
      return false;
    } finally {
      noteSaving.current = false;
    }
  };

  // ── Reading → PlannerItems.create (a real block she can tap back into) ────────────────────────
  // One evening block for a book, or the club's whole six weeks as one row per checkpoint. Rides the
  // existing entity (no planner dispatcher exists); source+ref let the planner deep-link back.
  const scheduleReading = useCallback(async (arg) => {
    if (!user?.id || !arg) return false;
    if (selectedPresentation) return startPlan({...arg,source:"books",mainCalm:calmLayout && contentRoute === "/Lifestyle",preview:calmLayout && contentRoute !== "/Lifestyle"});
    const mk = (title, date, ref, notes, time) => base44.entities.PlannerItems.create({
      user_id: user.id, title, date, time: time || "21:00", category: "personal", repeat: "once",
      notes, source: "books", ref, is_completed: false, created_at: nowISO(), updated_at: nowISO(),
    });
    try {
      if (arg.club) {
        const cps = arg.club.checkpoints || [];
        const start = new Date();
        await Promise.all(cps.map((cp, i) => {
          const d = new Date(start); d.setDate(d.getDate() + (i + 1) * 10);   // ~six weeks across the checkpoints
          return mk(`Book club · ${cp.label}`, isoDay(d), `club:${arg.club.pick_key}`, "The book club checkpoint — no rush, no streak.", "20:00");
        }));
        flash(`${arg.club.title} — the six weeks are in your planner`);
      } else {
        await mk(arg.title, todayKey(), arg.ref, "A reading hour, from your reading corner.");
        flash("Tonight at 9 — it's in your planner");
      }
    } catch { flash("Couldn't reach your planner just now"); }
  }, [user, flash, selectedPresentation, startPlan, calmLayout, contentRoute]);

  // ── A day for you → PlannerItems.create (a gentle planned day-off block) ──
  const savePlannerDay = useCallback(async (title) => {
    if (!user?.id) { flash("Sign in to save it to your planner"); return false; }
    if (selectedPresentation) return startPlan({title:title || A_DAY.title,source:"lifestyle",ref:`joy:${authoredJoyId("aday",title || A_DAY.title)}`});
    if (!selectedPresentation) flash("Saved to your planner");
    try {
      await withTimeout(base44.entities.PlannerItems.create({ user_id: user.id, title: title || A_DAY.title, date: todayKey(), category: "wellbeing", notes: "A day for you — guilt-free, from Lifestyle.", is_completed: false, created_at: nowISO(), updated_at: nowISO() }), 6000, "planner-day");
      if (selectedPresentation) flash("Planned — it's in your planner");
      return true;
    } catch { flash("Couldn't save — try again"); return false; }
  }, [user, selectedPresentation, startPlan]);

  // ── Try this → PlannerItems.create (a soft intention) ──
  const saveTryThis = useCallback(async (title) => {
    if (!user?.id) { flash(selectedPresentation ? "Sign in to keep this in your planner" : `Nice — "${title}"`); return false; }
    if (selectedPresentation) return startPlan({title,source:"lifestyle",ref:`joy:${authoredJoyId("try",title)}`});
    if (!selectedPresentation) flash(`Saved — "${title}"`);
    try {
      await withTimeout(base44.entities.PlannerItems.create({ user_id: user.id, title: title, date: todayKey(), category: "wellbeing", notes: "A soft intention from Lifestyle — try it when you fancy it.", is_completed: false, created_at: nowISO(), updated_at: nowISO() }), 6000, "planner-try");
      if (selectedPresentation) flash(`Planned — "${title}"`);
      return true;
    } catch { flash("Couldn't save — try again"); return false; }
  }, [user, selectedPresentation, startPlan]);

  // good-life do-it small cards (piece D): tick in place (optimistic) + the REAL write.
  // awe/tea are soft intentions (saveTryThis); quiet hour is a wellbeing day (savePlannerDay).
  const pendingIntentions = useRef(new Set());
  const glTick = useCallback(async (key, title, kind = "try", slip) => {
    if (pendingIntentions.current.has(key)) return;
    if (!selectedPresentation) setGLDone(d => d[key] ? d : {...d,[key]:true});
    pendingIntentions.current.add(key);
    try { const saved = await (selectedPresentation ? startPlan({title,source:"lifestyle",ref:`joy:${key}`,slip}) : kind === "day" ? savePlannerDay(title) : saveTryThis(title)); if (selectedPresentation && saved) setGLDone(d=>({...d,[key]:true})); }
    finally { pendingIntentions.current.delete(key); }
  }, [savePlannerDay, saveTryThis, selectedPresentation,startPlan]);

  const openJoy = useCallback((slip) => {
    if(!slip)return;
    if(!focusedPreview){setGLFace({slip});return;}
    setExpanded({...slip,__goodIdeas:calmLayout && !!selectedPresentation,saveable:false,body:[slip.why,...(slip.body || [])].filter(Boolean),actions:[{label:"Plan a time",primary:true,onClick:()=>glTick(slip.id,slip.doable?.title || slip.title,slip.doable?.kind,slip)}]});
  },[focusedPreview,glTick,calmLayout,selectedPresentation]);

  useEffect(() => {
    const pending = planReturn.current;
    if (!pending) return;
    if (pending.owner !== user?.id) planReturn.current = null;
    if (!routeActive || routePathname !== "/Lifestyle" || !planReturn.current) return;
    planReturn.current = null;
    if (window.history.state?.key === pending.key) openJoy(pending.slip);
  }, [routeActive, routePathname, user?.id, openJoy]);

  // #4 — open a book at OUR reader standard, IN PLACE (no navigation to a slow route).
  // Verify the exact edition before presenting an inline reader. Gutenberg
  // editions use the existing /BookReader route.
  const bookRequest = useRef(0);
  useLayoutEffect(() => () => { bookRequest.current++; }, [routeActive, user?.id, routePathname, routeSearch]);
  const openBook = useCallback(async (it) => {
    if (!it) return;
    const request = ++bookRequest.current;
    const raw = it._raw || it;
    if (it._book === "gutenberg" || it.gutenbergId) {
      recordAction(it, "open");
      const href = gutenbergReaderHref(it);
      if (!href) { flash("This book’s reader couldn’t open. Try another edition."); return; }
      const destination = focusedPreview ? `${href}&appearance=calm&from=${returnToMain ? "lifestyle-main" : "lifestyle-ideas"}` : href;
      if (returnToMain && routePathname === contentRoute) {
        launcherReturn.current = { source: routePathname, destination: "/BookReader", ownerId: user?.id, button: document.activeElement };
        navigate(destination, { state: { lifestyleSource: routePathname } });
      } else navigate(destination);
      return;
    }
    if (!user?.id || !routeActive || !raw.id) return;
    readingOrigin.current = document.activeElement;
    try {
      const book = await readFictionSource(raw.id, user.id);
      if (bookRequest.current !== request) return;
      if (!book) { flash("This story is unavailable."); return; }
      recordAction(book, "open");
      setBookReader(book);
    } catch {
      if (bookRequest.current === request) flash("We couldn’t open that story. Try again.");
    }
  }, [recordAction, navigate, focusedPreview, returnToMain, routePathname, contentRoute, user?.id, routeActive]);

  // open the exact item full-screen (deep-link parity with live Lifestyle: LifestyleDetail / readers)
  const openItem = useCallback((it) => {
    if (!it) return;
    if (focusedPreview) {
      if (lfTypeOf(it) === "book" || it._book === "gutenberg") { openBook(it); return; }
      readingOrigin.current = document.activeElement;
      recordAction(it,"open");setFocusedRaw(it);return;
    }
    recordAction(it, "open");   // teach the feed she opened this (fire-and-forget)
    if (it._book === "gutenberg") { const href=gutenbergReaderHref(it); if(href)navigate(href);else flash("This book’s reader couldn’t open. Try another edition.");return; }
    if (lfTypeOf(it) === "book") { navigate(`/FictionReader?id=${encodeURIComponent(it.id)}`); return; }
    navigate(`/LifestyleDetail?id=${encodeURIComponent(it.id)}`);
  }, [recordAction,navigate,focusedPreview,openBook]);

  const jumpTo = (idx) => {
    setJumpOpen(false);
    // In a slider-free layout demo, "jump to a board" becomes "focus that section" (no carousel).
    if (layout) { const sec = BOARD_TO_SECTION[idx]; if (sec && enableFocus) { selectRoom(sec); window.scrollTo?.({ top: 0, behavior: "smooth" }); } return; }
    sliderRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    const track = sliderRef.current?.querySelector(".fw-clipboard-track"); if (!track) return;
    const boards = [...track.children].filter((c) => c.offsetWidth > 40);
    const child = boards[idx]; if (child) track.scrollLeft = child.offsetLeft - track.offsetLeft;
  };

  const gold = cwOf("gold").petal, sky = cwOf("sky").petal, crimson = cwOf("crimson").petal, plum = cwOf("plum").petal, sage = cwOf("sage").petal;
  // the SIX reorganised boards (one board = one room = one job) — also drives the Jump sheet
  const BOARDS = [
    { t: "The good life", sub: "What do you have time for · permission & small joys" },
    { t: "Read", sub: "Articles & guides · stories & fiction" },
    { t: "Listen & watch", sub: "Podcasts & shows · watch & trending" },
    { t: "Books", sub: "Your shelf · free classics" },
    { t: "Story & sky", sub: "Today's chapter · your sky" },
    { t: "Yours", sub: "Saved · for your phase" },
  ];

  // First name for the hero. Prefers her OWN UserProfile.display_name over the auth
  // account's full_name: the handle/username guard below is right (nobody wants
  // "Ojihalliburton57's reading") but on its own it meant an account named like a handle
  // could NEVER show a name, however well she'd filled her profile in.
  const firstName = displayFirstName(user, profile);

  // books lane: today's daily story chip → FemWell fiction → gutendex
  const booksRow = useMemo(() => [
    ...(story ? [{ __kind: "daily" }] : []),
    ...grouped.book,
    ...gutenberg,
  ].slice(0, 12), [story, grouped.book, gutenberg]);

  // dopamine-menu source — a BOUNDED set per time band from already-loaded content (no fetch, no feed).
  // "few" → shortest read + a clip/short listen; "fifteen" → an article + a podcast; "evening" → a story + a long listen.
  const pickFor = useCallback((bandKey) => {
    const byDur = (arr) => [...(arr || [])].sort((a, b) => (a.duration_seconds || 9e9) - (b.duration_seconds || 9e9));
    const longest = (arr) => [...(arr || [])].sort((a, b) => (b.duration_seconds || 0) - (a.duration_seconds || 0));
    // PUBLISHED is a catalogue state, not an editorial sign-off. Keep the
    // generated/news archives in Browse, never as the first personal time pick.
    const firstRead = row => row && !/^FEMWELL_AI/i.test(String(row.provider || "")) && !isStaleNews(row) && contentBodyOf(row).length > 0;
    // The new demo's time promise uses measured durations. Longer/unknown items stay in their sections.
    const within = (rows, seconds) => byDur(rows).find(row => !knownUnplayableAudio(row) && Number(row.duration_seconds) > 0 && Number(row.duration_seconds) <= seconds) || null;
    // Local copies are for the Ideas preview. On main, estimate
    // reading time from a complete source body when the row has no measured
    // duration; a thin teaser cannot claim to fit a time band.
    const withinRead = (seconds) => [...(grouped.article || []), ...(grouped.guide || [])]
      .filter(firstRead)
      .map(row => {
        // The card body is capped to a taster. Time the whole opened source,
        // otherwise a long article can masquerade as a five-minute read.
        const body = Array.isArray(row.chapters_json) && row.chapters_json.length
          ? row.chapters_json.flatMap(chapter => toParas(chapter?.body || "")) : toParas(row.lede || "");
        const measured = Number(row.duration_seconds);
        const estimate = body.length ? Math.ceil(body.join(" ").split(/\s+/).filter(Boolean).length / 200) * 60 : Infinity;
        return { row, seconds: measured > 0 ? Math.max(measured, estimate) : estimate };
      })
      .filter(choice => choice.seconds <= seconds)
      .sort((a, b) => seconds <= 300 ? a.seconds - b.seconds : b.seconds - a.seconds)[0]?.row || null;
    if (calmLayout && bandKey === "few") return { read: returnToMain ? withinRead(300) : LIFESTYLE_EDITORIAL_DRAFTS[0], listen: within([...(grouped.audio || []), ...(grouped.video || [])], 300) };
    if (calmLayout && bandKey === "fifteen") return { read: returnToMain ? withinRead(900) : LIFESTYLE_EDITORIAL_DRAFTS[1], listen: within(grouped.audio, 900) };
    if (calmLayout && bandKey === "evening") return { read: [...(grouped.story || []), ...longest(grouped.article)].find(firstRead) || null, listen: eveningListen(grouped.audio) };
    if (bandKey === "few") return { read: livingDemo ? timeFit([...(grouped.article || []), ...(grouped.guide || [])],300) : byDur(grouped.article)[0] || grouped.guide?.[0] || null, listen: livingDemo ? within([...(grouped.audio || []), ...(grouped.video || [])], 300) : grouped.audio?.[0] || grouped.video?.[0] || null };
    if (bandKey === "fifteen") return { read: livingDemo ? timeFit([...(grouped.article || []), ...(grouped.guide || [])],900) : grouped.article?.[1] || grouped.article?.[0] || null, listen: livingDemo ? within(grouped.audio, 900) : grouped.audio?.[0] || null };
    return { read: grouped.story?.[0] || longest(grouped.article)[0] || null, listen: longest(grouped.audio)[0] || grouped.video?.[0] || null };
  }, [grouped, livingDemo, calmLayout, returnToMain]);

  // ── CARD ADAPTERS (§6.7.7) — turn each live source into the shared card item.
  // We pass CONTENT only; `type` supplies the chrome (kind/Icon/colourway/scene/primary).
  // Every action is REAL: reads/books/video → the real reader; rituals → Planner, no navigation.
  const openExternal = useCallback((url) => { if (/^https?:\/\/\S+$/i.test(String(url || ""))) window.open(url, "_blank", "noopener,noreferrer"); }, []);

  // §1/§2 — only a REAL media file plays in-card. Platform pages (YouTube/TikTok/a show's
  // site) are never fake-embedded: they keep their honest link-out action.
  const playableMedia = (url) => /^https?:\/\/\S+\.(mp4|webm|mov|m4v|mp3|m4a|aac|ogg|wav)(\?|#|$)/i.test(String(url || ""));

  const rowCard = useCallback((r, type) => {
    // piece G — collapsed teaser vs open body are now DISTINCT sources so the open says more:
    //   subtitle / summary = the SHORT teasers (why_it_matters · summary), never the lede;
    //   body = the item's OWN full text (chapters / substantial lede), or [] on a content gap.
    const g_body = contentBodyOf(r);
    const g_takes = takeawaysOf(r);
    const archiveLabel = calmLayout && /^FEMWELL_AI/.test(String(r.provider || ""))
      ? /FICTION|STORY/.test(String(r.content_type || "")) ? "Generated fiction · archive" : "Archive · source review pending"
      : calmLayout && isStaleNews(r) ? "News archive · date check pending" : null;
    return {
    id: r.id, type,
    ...(archiveLabel ? { archived: true } : {}),
    ...(archiveLabel && type === "daily_story" ? { kind: "Fiction · Archive" }
      : archiveLabel && type === "article" ? { kind: "Archive · source check pending" }
      : /GUIDE/i.test(String(r.content_type || "")) ? { kind: "Read · Guide" }
      : isNewsSource(r) ? { kind: "Read · News" } : {}),
    title: r.title,
    subtitle: stripHtml(r.why_it_matters || r.summary || "") || metaOf(r),
    // §5 a real hook so a card is never empty — the substance, distinct from the short subtitle.
    // Audio (piece #3): a SHORT summary — the flora player IS the content, not a wall of text.
    summary: (type === "audio" ? shortSummary(r.summary || r.lede) : stripHtml(r.summary || r.why_it_matters || "")) || undefined,
    category: r.category || undefined,
    meta: [...(focusedPreview ? (durLabel(r) ? [["Clock",durLabel(r)]] : []) : [["Clock",durLabel(r) || "Duration unavailable"]]), ["BookOpen", archiveLabel || r.source_name || r.channel_name || r.author_name || "FemWell Editorial"]],
    chips: [r.category, r.emotional_tag].filter(Boolean).slice(0, 3),
    // audio: no prose body (the player carries it); everything else gets its real body (piece G)
    body: type === "audio" ? [] : g_body,
    ...(g_takes.length ? { takeaways: g_takes } : {}),
    // §1/§2 play INLINE when the source is a real media file; off-platform stays an honest link-out
    // A real media FILE plays as <video>; a YOUTUBE row (all 284 live ones) plays via the
    // inline facade — it is embeddable, so it must NOT link out. `is_embeddable` is undefined
    // on every live row (the embed-gate never ran), so we treat unknown as playable and honour
    // only an explicit false. TikTok/Instagram genuinely cannot be embedded → real link-out.
    ...(type === "video" ? (
      playableMedia(r.content_url) ? { videoSrc: r.content_url }
      : (r.video_id && r.is_embeddable !== false && !isTikTok(r)) ? { youtubeId: r.video_id }
      : { external: true }
    ) : {}),
    // audio (piece #3): a podcast audio_url IS a real media file (mp3 from RSS) — play it in the
    // flora player (FloraAudio errors gracefully if a URL won't play), don't gate it out to a wall.
    ...(type === "audio" && r.audio_url && !knownUnplayableAudio(r) ? { audioSrc: r.audio_url } : {}),
    ...(type === "audio" && knownUnplayableAudio(r) ? { external: true, audioUnavailable: true, kind: "Episode · audio unavailable" } : {}),
    // captions (video · WCAG SC 1.2.2 Level A) + transcript (audio-only · SC 1.2.1) when we have them
    ...(r.captions_url ? { captionsSrc: r.captions_url } : {}),
    ...(r.transcript ? { transcript: stripHtml(r.transcript) } : {}),
    // identity for the global player's lock-screen metadata
    sourceName: archiveLabel || r.source_name || r.channel_name || r.author_name || "FemWell",
    imageUrl: r.image_url || undefined,
    duration: Number(r.duration_seconds) || undefined,
    ...(r.editorial_local ? { saveable: false } : {}),
    _raw: r,
    actions: r.editorial_local || (type === "audio" && knownUnplayableAudio(r) && !availableEpisodeSource(r)) || (focusedPreview && type !== "book" && !r.lede && !r.chapters_json?.length && !r.content_url && !r.source_url && !r.audio_url && !r.episode_url && !r.video_id) ? [] : [{
      label: type === "video" ? ((r.video_id && r.is_embeddable !== false && !isTikTok(r)) ? "Open full-screen" : "Watch")
        : type === "audio" ? knownUnplayableAudio(r) ? "At publisher" : "Open episode" : type === "book" ? "Open reader" : "Read this",
      Icon: type === "video" ? "Film" : type === "audio" ? "Headphones" : type === "book" ? "Book" : "BookOpen",
      primary: true,
      onClick: () => type === "book" ? openBook(r) : (type === "audio" && (knownUnplayableAudio(r) ? availableEpisodeSource(r) : r.episode_url)) ? openExternal(knownUnplayableAudio(r) ? availableEpisodeSource(r) : r.episode_url) : focusedPreview && type === "video" && !(r.video_id && r.is_embeddable !== false && !isTikTok(r)) && !playableMedia(r.content_url) ? openExternal(r.content_url || r.source_url) : openItem(r),
    }, ...(focusedPreview && type === "audio" && !knownUnplayableAudio(r) && /^https?:\/\/\S+$/i.test(String(r.episode_url || "")) ? [{
      label: "At publisher", Icon: "Headphones", primary: false,
      onClick: () => openExternal(r.episode_url),
    }] : [])],
    };
  }, [openItem, openExternal, openBook,focusedPreview,calmLayout]);

  const articleCards = useMemo(() => {
    const candidates = rankedReads(selectedPresentation ? (feed || []).filter(r=>["article","guide"].includes(lfTypeOf(r))) : [], [...(grouped.article || []), ...(grouped.guide || [])]);
    // The Ideas preview gives its lead to an actual readable source, not simply
    // the highest-engagement teaser. Existing candidate cards keep their actions.
    const ordered = calmLayout ? (() => {
      const completeWholeLife = [], completeOther = [], archive = [], thin = [];
      for (const row of candidates) {
        const body = contentBodyOf(row).length > 0;
        const generated = /^FEMWELL_AI/i.test(String(row.provider || ""));
        const healthFirst = /cycle|fertil|ovulat|hormon|period|pregnan|skin|health/i.test(String(row.category || "") + " " + String(row.title || ""));
        const staleNews = isStaleNews(row);
        if (!body) thin.push(row);
        else if (generated || staleNews) archive.push(row);
        else if (healthFirst) completeOther.push(row);
        else completeWholeLife.push(row);
      }
      return [...completeWholeLife, ...completeOther, ...archive, ...thin];
    })() : candidates;
    // Keep the complete already-fetched Read pool (up to the bounded 60-row
    // shell request) behind Browse instead of silently dropping row seven.
    const published = ordered.map((r) => rowCard(r, "article"));
    // Original drafts stay in the Ideas route until editorial review and an owned
    // persistent identity. Historical published rows remain in Browse on main.
    return calmLayout && !returnToMain ? [...LIFESTYLE_EDITORIAL_DRAFTS.map((r) => rowCard(r, "article")), ...published] : published;
  }, [grouped, rowCard, selectedPresentation, feed, calmLayout, returnToMain]);
  const storyCards = useMemo(() => (grouped.story || []).slice(0, 6).map((r) => rowCard(r, "daily_story")), [grouped, rowCard]);
  // CONTINUE READING cards — lead the Read board with what she's part-way through. The eyebrow
  // says "Continue reading", the meta says where she is, and tapping resumes IN PLACE (the same
  // immersive reader as #4, which restores her saved position from fw_reader_pos_{bookId}).
  const continueCards = useMemo(() => continueItems.map(({ item, pos }) => {
    const ch = Number(pos?.chapterIndex) || 0;
    const where = pos?.owned ? "Your place · across devices" : pos?.kind === "article" || item._book === "gutenberg" ? "Your saved place · this device" : ch > 0 ? `Chapter ${ch + 1} · this device` : "Your saved place · this device";
    return {
      ...rowCard(item, CARD_TYPE_OF(item)),
      // A local classic position is not a LifestyleItems row or a keep. Do not
      // make its synthetic gut-id look saveable through UserProfile's row IDs.
      ...(item._book === "gutenberg" ? {_raw: undefined} : {}),
      kind: "Continue reading", overline: "Continue reading", cw: "gold",
      meta: [["Book", where], ["Clock", "Pick up where you left off"]],
      chips: ["reading now"],
      _continue: item,
      actions: [{ label: "Continue reading", Icon: "Book", primary: true, onClick: () => pos?.kind === "article" ? openItem(item) : openBook(item) }],
    };
  }), [continueItems, rowCard, openBook, openItem]);
  // ── LISTEN — the REAL podcast feature, wired at last ─────────────────────────────────────
  // Correction (2026-07-17): my earlier "0 audio" measured LifestyleItems media_type only. The
  // podcast subsystem was always real — 12 curated, ACTIVE sources with live RSS feeds
  // (How To Fail · Slow Burn · Esther Perel · On Being …), a global player with background +
  // lock-screen, PodcastListens, PodcastCard/Rail/ExpandedPlayer. What was missing was the
  // EPISODES: seedPodcasts (pure RSS, no LLM, no cost, idempotent) had simply never been run.
  // Ran it → 29 real episodes, every one PUBLISHED, with an audio_url AND a 600-char summary.
  //
  // So: IN-APP episodes first (they play through the real global player), then the curated
  // SHOWS as honest Spotify/Apple link-outs — the 12-show list the rail already owned, not the
  // 2-item stub this page had been carrying.
  const audioCards = useMemo(() => {
    // Approved edition: an explicitly followed category may choose among a few
    // checked, playable episodes. The existing first six and all show entries
    // remain; current playback still takes priority in ListenFocus.
    const edition = calmLayout ? orderListenEdition(grouped.audio, profile?.followed_categories) : [];
    const seen = new Set();
    const candidates = [...edition.map(choice => choice.row), ...(grouped.audio || []).filter(row => row.audio_url && Number(row.duration_seconds) > 0 && !knownUnplayableAudio(row)).slice(0, 6), ...(grouped.audio || []).slice(0, 6)]
      .filter(row => row && !seen.has(row.id) && seen.add(row.id));
    const notes = new Map(edition.map(choice => [choice.id, choice]));
    const real = candidates.map(r => ({ ...rowCard(r, "audio"), ...(notes.has(r.id) ? { editorialReason: notes.get(r.id).reason, editorialFollowedCategory: notes.get(r.id).matchesFollowed ? notes.get(r.id).category : null } : {}) }));
    const ext = EXTERNAL_PODCASTS.slice(0, 6).map((pd) => ({
      id: pd.id, type: "audio", title: calmLayout ? pd.show : pd.title,
      subtitle: calmLayout ? "Choose an episode at the source" : pd.show, category: "listen podcast rest",
      // the show's own blurb — real words, so the card is never thin (6a)
      summary: calmLayout ? "A show directory, not a particular episode. Open its source to see the current episodes and their lengths." : pd.summary || "",
      meta: [["Headphones", calmLayout ? "Show directory" : pd.show], ["Clock", calmLayout ? "Episode lengths vary" : pd.duration || "A long listen"]],
      chips: ["podcast", "show"],
      body: calmLayout ? [] : pd.summary ? [pd.summary] : [],
      // honest: this one lives on Spotify/Apple, so we say so and send her there properly
      external: true,
      ...(calmLayout ? { saveable: false, showDirectory: true } : {}),
      actions: [
        pd.platforms?.spotify && { label: "Spotify", Icon: "Headphones", primary: true, onClick: () => openExternal(pd.platforms.spotify) },
        pd.platforms?.apple && { label: "Apple", Icon: "Play", primary: false, onClick: () => openExternal(pd.platforms.apple) },
      ].filter(Boolean),
    }));
    return [...real, ...ext];
  }, [grouped, rowCard, openExternal, calmLayout, returnToMain, profile?.followed_categories]);
  const playableAudioChoices = useMemo(() => playableListenChoices(audioCards), [audioCards]);
  const videoCards = useMemo(() => {
    // A long blurb is not proof of a substantial watch. In the Ideas preview,
    // unknown-length/short clips stay in the full watch directory, not the lead.
    const candidateVideos = calmLayout
      ? playableVideos(grouped.video).filter(r=>Number(r.duration_seconds) >= 300 && stripHtml(r.summary || "").length >= 120)
      : playableVideos(grouped.video);
    const real = rotateDaily(candidateVideos, 4).map((r) => rowCard(r, "video"));
    // off-platform watches (YouTube/TikTok) are `external` — never fake-embedded, always an honest link-out
    const fallbackVideos = calmLayout ? LIFESTYLE_VIDEOS.filter(v=>Number(v.duration_seconds) >= 300 || /^\d+\s*min\b/i.test(v.duration_label || "")) : LIFESTYLE_VIDEOS;
    const curated = real.length ? [] : fallbackVideos.slice(0, 4).map((v) => ({
      // hand-picked and verified embeddable → it plays HERE, like everything else
      id: v.id, type: "video", title: v.title, subtitle: v.channel_name, youtubeId: v.video_id,
      // Static fallback has no LifestyleItems identity. Saving it as one would create an
      // unresolved keep in Saved; retain Play/Details/YouTube until it has a real owner.
      saveable: false,
      summary: v.summary || `${v.channel_name} · watch the full video on YouTube.`,
      meta: [["Film", calmLayout && !v.runtime_verified_at ? `Creator lists ${durLabel(v) || "an unverified length"}` : durLabel(v) || "A short watch"], ["Play", v.channel_name]], chips: ["watch"],
      body: [],
      actions: [{ label: "Open on YouTube", Icon: "Film", primary: false, onClick: () => openExternal(v.content_url) }],
    }));
    const tik = (grouped.tiktok || []).slice(0, 3).map((t) => ({
      id: t.id, type: "video", title: t.title, subtitle: t.source_name || "Trending", external: true,
      summary: "Short and trending — it opens in the app it lives in.",
      meta: [["Film", "Short · trending"]], chips: ["trending"],
      body: [],
      actions: [{ label: "Open", Icon: "ChevronRight", primary: true, onClick: () => openExternal(t.content_url) }],
    }));
    return [...curated, ...real, ...(calmLayout ? [] : tik)];
  }, [grouped, rowCard, openExternal, calmLayout]);
  const shelfBookCards = useMemo(() => {
    const daily = story ? [{
      id: "daily-chapter", type: "daily_story", saveable: false, title: story.series_title || story.title || "Today's chapter",
      subtitle: story.cliffhanger ? `"${story.cliffhanger}"` : "Today's chapter is ready.",
      meta: [["Feather", story.day_number ? `Day ${story.day_number}` : "Today"], ["Clock", "A few minutes"]],
      chips: ["daily story"], excerpt: stripHtml(story.segment_text || "").slice(0, 220) || undefined,
      body: [stripHtml(story.segment_text || "") || "Today's chapter is being written."],
      actions: [{ label: "Read today's chapter", Icon: "Feather", primary: true, onClick: () => { setExpanded(null); openTodaysChapter(); } }],
    }] : [];
    return [...daily, ...(grouped.book || []).slice(0, 5).map((r) => rowCard(r, "book"))];
  }, [story, grouped, rowCard, openTodaysChapter]);
  // §3 BOOKS — 2 taps, not 3: tap the card and you're READING (the pane paginates the
  // opening pages via the existing fetchGutenbergBook fn); the FULL reader is one clear option.
  const classicCards = useMemo(() => {
    // The authored, exact-edition reading desk is available even when Gutendex
    // times out. Keep every fetched public-domain result after these choices.
    const set = monthlySet(new Date(), profile?.life_stage, getDoorway(), calmLayout);
    const authored = [set.featured, ...set.alternates, ...(!set.hasMonthlyEdition ? [set.reveal] : [])]
      .filter(Boolean).map((book) => ({
        id: `gut-${book.gutenberg_id}`, type: "book", _book: "gutenberg", _gutenbergId: book.gutenberg_id,
        gutenbergId: book.gutenberg_id, saveable: false, title: book.title, subtitle: book.author,
        pickerLabel: `${book.title} · ${book.author}`, summary: book.why,
        meta: [["Book", "Public domain"], ["Star", DOORWAYS[book.doorway]?.label || "From the reading desk"]],
        chips: ["free", "classic"], body: [],
        actions: [{ label: "Open reader", Icon: "Book", primary: true, onClick: () => openBook({ _book: "gutenberg", _gutenbergId: book.gutenberg_id, title: book.title }) }],
      }));
    const fetched = (gutenberg || []).slice(0, 6).map((book) => ({
      id: book.id, type: "book", _book: "gutenberg", _gutenbergId: book._gutenbergId,
      saveable: false, title: book.title, subtitle: book.author || "Public domain",
      pickerLabel: `${book.title} · ${book.author || "Public domain"}`,
      summary: book.summary || "A free, public-domain classic — open the reader for the full text.",
      meta: [["Book", book.tag || "Public domain"], ["Star", book.stars ? "★".repeat(book.stars) : "A classic"]],
      chips: ["free", "classic", ...(book.subjects || []).map((subject) => String(subject).split("--")[0].trim().toLowerCase()).filter(Boolean)].slice(0, 4),
      body: [], gutenbergId: book._gutenbergId,
      onOpenFullReader: () => openItem(book),
      actions: [{ label: "Open reader", Icon: "Book", primary: true, onClick: () => openItem(book) }],
    }));
    const seen = new Set();
    const ordered = focusedPreview && !returnToMain ? [...authored, ...fetched] : [...fetched, ...authored];
    return ordered.filter(card => !seen.has(card.id) && seen.add(card.id));
  }, [gutenberg, openItem, openBook, profile?.life_stage, calmLayout, bookChoicesRevision, focusedPreview, returnToMain]);
  const dailyStoryCards = useMemo(() => (story ? (() => { const t = storyTaster(story.segment_text); return [{
    id: "story-today", type: "daily_story", saveable: false, title: story.series_title || story.title || "Today's chapter",
    subtitle: story.cliffhanger ? `"${story.cliffhanger}"` : "Today's chapter is ready to read.",
    meta: [["Feather", story.day_number ? `Day ${story.day_number}` : "Today"], ["Clock", "A few minutes"]],
    chips: ["daily story", "fiction"], excerpt: t.excerpt,
    body: t.body.length ? t.body : ["Today's chapter is being written — check back soon."],
    actions: [{ label: "Read today's chapter", Icon: "Feather", primary: true, onClick: () => { setExpanded(null); openTodaysChapter(); } }],
  }]; })() : [{
    id: "story-soon", type: "daily_story", saveable: false, title: "Today's chapter is on its way",
    subtitle: "A new chapter lands each morning.", meta: [["Clock", "Back tomorrow"]], chips: ["daily story"],
    body: ["Your serialised story is being written — it'll be here shortly."], actions: [],
  }]), [story, openTodaysChapter]);
  // ── YOUR SKY (component #6) ──────────────────────────────────────────────
  // The moon is REAL and free: getMoonPhase() is a synodic formula (±1% illumination,
  // client-side, no backend). So the card is honest and never blank even when today's
  // generated reading hasn't been written yet — the sky doesn't depend on an LLM.
  const currentSkyDay = useCurrentSkyDay();
  const moonToday = useMemo(() => { try { return getMoonPhase(new Date()); } catch { return null; } }, [currentSkyDay]);
  const horoscopeCards = useMemo(() => {
    const moonLine = moonToday ? `${moonToday.name} · ${moonToday.illumination}% lit` : (horoscope?.moon_phase || "The sky");
    const hasReading = !!(horoscope && (horoscope.narrative || horoscope.headline));
    const hasChart = skyActionState.hasChart;
    const invitation = hasChart ? "Open your sky to request today’s reading." : "Open your sky to see your chart and reading options.";
    return [{
      id: "sky-today", type: "horoscope", saveable: false,
      title: cleanTitle(horoscope?.headline) || (moonToday ? `The moon is ${moonToday.name.toLowerCase()}` : "Your sky today"),
      subtitle: hasReading
        ? moonLine
        : invitation,
      meta: [["Moon", moonLine], ["Sparkles", phaseKey ? phaseLabel(phaseKey) : "Your phase"]],
      chips: ["sky", "moon"].concat(phaseKey ? [phaseLabel(phaseKey).toLowerCase()] : []),
      reading: hasReading
        ? { headline: horoscope.headline || "Your sky today", lines: [stripHtml(horoscope.narrative || ""), stripHtml(horoscope.cycle_moon_body || "")].filter(Boolean) }
        : undefined,
      body: [
        stripHtml(horoscope?.narrative || "")
          || `Tonight the moon is ${moonToday ? `${moonToday.name.toLowerCase()}, ${moonToday.illumination}% lit` : "turning as it always does"}. ${invitation}`,
      ],
      // opens the REAL reader (triad · cycle-moon dial · sky diary · ask the sky …),
      // which also carries the birth-chart onboarding. Was a shallow headline sheet.
      actions: [{ label: hasReading || hasChart ? "Open your sky" : "Set up your sky", Icon: "Moon", primary: true, onClick: () => { setExpanded(null); if (focusedPreview) { selectRoomRef.current?.("sky"); setSkyActionRequest({ type: hasReading || hasChart ? "reading" : "chart" }); } else setSkyOpen(true); } }],
    }];
  }, [horoscope, phaseKey, moonToday, focusedPreview, skyActionState.hasChart]);
  const ritualCards = useMemo(() => {
    // rotate a fresh handful of "a day for you" ideas + "try this" joys each day (Track A)
    const dayPool = [{ title: A_DAY.title, line: A_DAY.line }, ...A_DAY.alts.map((a) => ({ title: a, line: "A day that's just yours — guilt-free." }))];
    const aday = rotateDaily(dayPool, 3)
      .map((d) => ({
        id: authoredJoyId("aday", d.title), type: "ritual", saveable: false, title: d.title, subtitle: d.line,
        meta: [["Sun", "A day for you"], ["Heart", "No streaks, no pressure"]], chips: ["a day for you"],
        body: ["Fancy a day for yourself? Choose a time in Planner. You can change your mind."],
        why: whyFor(d.title), doable: { label: "Save it for the day", title: d.title, kind: "day" },
        actions: [{ label: "Save it for the day", Icon: "Star", primary: true, onClick: () => { savePlannerDay(d.title); setExpanded(null); } }],
      }));
    const trys = rotateDaily(TRY_THIS, 3).map((t) => ({
      id: authoredJoyId("try", t.title), type: "ritual", saveable: false, title: t.title, subtitle: "Small, doable, just for today.", cw: t.cw,
      meta: [["Wind", "A small thing"], ["Heart", "No streaks"]], chips: ["try this"],
      body: ["A small idea for today. Choose a time in Planner if you want one."],
      why: whyFor(t.title), doable: { label: "Keep it for today", title: t.title, kind: "try" },
      actions: [{ label: "Keep it for today", Icon: "Star", primary: true, onClick: () => { saveTryThis(t.title); setExpanded(null); } }],
    }));
    return [...aday, ...trys];
  }, [savePlannerDay, saveTryThis]);
  const permissionCards = useMemo(() => {
    // two rotating whole-life slips + the gentle phase-tinted line (kept dynamic, a gentle few)
    const slips = [
      ...rotateDaily(PERMISSION_SLIPS, 2),
      selectedPresentation ? "You don’t have to make a project of your day off." : phaseKey ? `Your ${phaseLabel(phaseKey).toLowerCase()} week asks for a gentler pace. That's not falling behind.` : "A gentler pace today isn't falling behind.",
    ];
    return slips.map((sl) => ({
      id: authoredJoyId("slip", sl), type: "quote", saveable: false, title: sl, subtitle: "A permission slip, not a to-do.",
      meta: [["Heart", "Permission"]], chips: ["permission"], quote: { text: sl, attrib: "FemWell" },
      body: ["No streaks here — leisure is the point, and guilt isn't invited."],
      why: whyFor(sl), doable: { label: "Book a quiet hour", title: "A quiet hour, just for you", kind: "day" },
      actions: [{ label: "Book a quiet hour", Icon: "Moon", primary: true, onClick: () => { selectedPresentation ? startPlan({title:"A quiet hour, just for you",source:"lifestyle",ref:`joy:${authoredJoyId("slip",sl)}`}) : savePlannerDay("A quiet hour, just for you"); setExpanded(null); } }],
    }));
  }, [phaseKey, savePlannerDay,selectedPresentation,startPlan]);
  const goodLifeJoys = useMemo(() => calmLayout ? [...smallJoysFirst(ritualCards), ...permissionCards] : [...ritualCards, ...permissionCards], [calmLayout, ritualCards, permissionCards]);
  const handledJoy = useRef(null);
  useEffect(()=>{
    if (!livingDemo || !routeActive || focusSection !== "good" || loading) return;
    const params = new URLSearchParams(routeSearch ?? window.location.search);
    const wanted = params.get("joy");
    if (!wanted || params.getAll("joy").length !== 1 ||
        (handledJoy.current?.key === routeKey && handledJoy.current?.id === wanted)) return;
    const current=[...ritualCards,...permissionCards].find(card=>card.id===wanted);
    const sources=[{kind:"aday",title:A_DAY.title},{kind:"aday",title:"A quiet hour, just for you"},{kind:"slip",title:"You don’t have to make a project of your day off."},...A_DAY.alts.map(title=>({kind:"aday",title})),...TRY_THIS.map(row=>({kind:"try",title:row.title})),...PERMISSION_SLIPS.map(title=>({kind:"slip",title})),...TIME_BANDS.map(band=>({kind:"try",title:band.make.title}))];
    const source=sources.find(row=>authoredJoyId(row.kind,row.title)===wanted);
    handledJoy.current = { key: routeKey, id: wanted };
    if(current)openJoy(current);
    else if(source)openJoy({id:wanted,type:source.kind==="slip" ? "quote" : "ritual",title:source.title,why:whyFor(source.title),doable:{label:"Plan a time",title:source.kind==="slip" ? "A quiet hour, just for you" : source.title,kind:["aday","slip"].includes(source.kind) ? "day" : "try"}});
    else {
      setExpanded(null);
      flash("That activity has changed. Your plan is still in Planner.");
    }
  }, [livingDemo, routeActive, routeKey, routeSearch, loading, focusSection, ritualCards, permissionCards, openJoy]);

  // ── THE "FOR YOU" DECK (pass d) — a taste of EVERYTHING, not a reads list ────────────────
  // One personalised pick from a DIFFERENT section each: Story · Read · Listen & watch · Sky ·
  // Books · The good life. Ranked by getLifestyleFeed (her interests + what she's opened/saved
  // + freshness + a gentle phase fit) — the same engine piece 4 wired; opening or saving any of
  // these records back through openItem/toggleSave, so tomorrow's deck is chosen better.
  //
  // HONEST ABOUT THE GAPS (measured, not assumed): there are ZERO published podcasts, guides or
  // FemWell fiction. So a section with nothing real is SKIPPED, never faked and never an empty
  // card — Listen & watch resolves to a real video, Books to a real classic. Story, Sky and the
  // good life always have something, so a brand-new woman with an empty library still gets a
  // warm cross-section deck rather than a hollow one.
  const forYouItems = useMemo(() => {
    // her ranked library if the feed answered; otherwise whatever the page already loaded
    const ranked = (feed && feed.length) ? feed : [...(grouped.article || []), ...(grouped.story || []), ...(grouped.video || []), ...(grouped.audio || [])];
    const firstOf = (t) => ranked.find((r) => CARD_TYPE_OF(r) === t);
    const out = [];
    const seen = new Set();
    const push = (card, section) => {
      if (!card || seen.has(card.id)) return;
      seen.add(card.id);
      out.push({ ...card, forYouSection: section });
    };
    // 1 · Story — today's chapter, the daily ritual
    push(dailyStoryCards[0], "Today's chapter");
    // 2 · Read — her top personalised article
    push(articleCards.find(card => !card.archived && (!returnToMain || !card._raw?.editorial_local)), "A read for you");
    // 3 · Listen — a real episode, ROTATING BY THE DAY so it's fresh, not the same top pick.
    const auList = grouped.audio || [];
    const au = auList.length ? rotateDaily(auList, 1)[0] : firstOf("audio");
    if (au) push(rowCard(au, "audio"), "A listen");
    // 3b · Watch — its OWN slot, also rotating daily. These USED to share one slot with the
    // listen, so once real episodes existed a video NEVER appeared here — despite ~800 usable
    // ones. Only genuinely playable rows (video_id, not explicitly un-embeddable).
    const viList = playableVideos(grouped.video);
    const vi = viList.length ? rotateDaily(viList, 1)[0] : firstOf("video");
    if (vi) push(rowCard(vi, "video"), "Something to watch");
    else if (!au) push(videoCards[0], "Something to watch");
    // 4 · Sky — the glimpse (always real: the moon is computed)
    push(horoscopeCards[0], "Your sky");
    // 5 · Books — the shelf, then the free classics
    push(shelfBookCards.find((c) => c.type === "book") || classicCards[0], "From the shelf");
    // 6 · The good life — one small joy
    push(calmLayout ? goodLifeJoys[0] : ritualCards[0], "A small joy");
    return out.filter(Boolean).slice(0, 7);   // 7 sections now that watch has its own slot
  }, [feed, grouped, rowCard, dailyStoryCards, articleCards, videoCards, horoscopeCards, shelfBookCards, classicCards, ritualCards, calmLayout, goodLifeJoys, returnToMain]);

  // ── THE CONTROLLER-HERO's destinations (§6.8.2 band 1) ──────────────────────────────────
  // ORDER MATTERS: this useMemo's deps are evaluated AT THIS LINE, so every value it reads
  // (firstName, story, moonToday) must already be declared ABOVE. Getting that wrong shipped a
  // temporal-dead-zone crash that took every route down on 2026-07-17. Do not move this up.
  const HERO_CARDS = useMemo(() => [
    { id: "read", Icon: BookOpen, label: "Read", title: firstName ? `${firstName}'s reading` : "Something to read",
      line: "Essays, guides and stories for a spare ten minutes.", openness: 0.72, cw: "plum", creature: "bee",
      action: { label: "Open your reads", on: () => jumpTo(1) } },
    { id: "listen", Icon: Headphones, label: "Listen", title: "Something to hear",
      line: "Real episodes that play right here — and keep playing while you browse.", openness: 0.86, cw: "sage", creature: "dragonfly",
      action: { label: "Open Listen & watch", on: () => jumpTo(2) } },
    { id: "books", Icon: Book, label: "Books", title: "Your shelf",
      line: "Something longer — and a shelf of free classics to fall into.", openness: 0.6, cw: "sky", creature: "ladybird",
      action: { label: "Open your shelf", on: () => jumpTo(3) } },
    { id: "story", Icon: Feather, label: "Story", title: "Today's chapter",
      line: story?.cliffhanger ? `"${story.cliffhanger}"` : "A chapter a day — a finished story you can also read straight through.",
      openness: 1, cw: "crimson", creature: "butterfly",
      action: { label: "Read today's chapter", on: openTodaysChapter } },
    { id: "sky", Icon: Moon, label: "Sky", title: moonToday ? (moonToday.name.charAt(0).toUpperCase() + moonToday.name.slice(1)) : "Your sky today",
      line: moonToday ? `The moon is ${moonToday.name.toLowerCase()} — ${moonToday.illumination}% lit tonight, and how it meets your week.` : "Your sky, and how it meets your week.",
      openness: 0.5, cw: "lavender", creature: "moth",
      action: { label: "Open your sky", on: () => setSkyOpen(true) } },
    { id: "good", Icon: Clock, label: "Good life", title: "The good life",
      line: "What do you have time for? A small joy, and permission to enjoy it.", openness: 0.92, cw: "gold", creature: "butterfly",
      action: { label: "Open the good life", on: () => jumpTo(0) } },
  ], [firstName, story, moonToday, openTodaysChapter]);
  // On the focus/layout demos Books + Story are ONE chip (the merged surface); live keeps its six.
  const heroCards = useMemo(() => {
    if (!layout) return HERO_CARDS;
    const cards = HERO_CARDS.filter((c) => c.id !== "story").map((c) => c.id !== "books" ? c : {
      ...c, label: "Books", title: story ? "Your chapter & your shelf" : "Your shelf",
      line: story?.cliffhanger ? `"${story.cliffhanger}"` : "A chapter a day through the month — and a shelf of free classics to fall into.",
      openness: 0.8, cw: "crimson", creature: "butterfly",
      action: { label: story ? "Read today's chapter" : "Open your shelf", on: () => (story ? openTodaysChapter() : jumpTo(3)) },
    });
    return livingDemo ? [...cards, {id:"yours",Icon:Bookmark,label:"Yours",title:"What you keep",cw:"plum",action:{label:"Your saved things",on:()=>jumpTo(5)}}] : cards;
  }, [HERO_CARDS, layout, story, livingDemo, openTodaysChapter]);

  // Track A — Saved is now COLLECTIONS-READY: grouped by kind (Reads · Listens · Watches · Books)
  // so it clusters into auto-shelves instead of a flat dump. `savedCollections` also drives the
  // count in the summary; `savedCards` keeps the same card list, just ordered by collection.
  const SAVED_ORDER = ["article", "story", "book", "audio", "video"];
  const savedCollections = useMemo(() => {
    const g = {};
    (savedItems || []).forEach((i) => { const t = CARD_TYPE_OF(i); (g[t] = g[t] || []).push(i); });
    return g;
  }, [savedItems]);
  const openYoursSource = useCallback((href) => {
    const target = calmLayout ? calmLifestyleDestination(href,{returnToMain,originSection:"yours"}) : href;
    if (!target) return;
    if (target.startsWith("/") && !target.startsWith("//")) navigate(target, { state: { lifestyleSource: location.pathname } });
    else window.location.assign(target);
  },[calmLayout,navigate,returnToMain,location.pathname]);
  const savedCards = useMemo(() => selectedPresentation ? archiveKeeps.map(keep => {
    const raw=keep._lifestyleItem;
    const card=raw ? rowCard(raw,CARD_TYPE_OF(raw)) : {id:keep.item_id || keep.id,type:"keep",title:keep.title || "A kept find",body:[keep.preview_text].filter(Boolean),meta:[["Bookmark",keep.item_type]],actions:[]};
    const date=keep.created_at || keep.created_date;
    return {...card,_keep:keep,subtitle:keep._unavailable || card.subtitle,
      meta:[...(card.meta || []),...(date ? [["Calendar",new Date(date).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"})]] : [])],
      actions:keep._unavailable ? [{label:"Retry source",primary:true,onClick:()=>setKeepsRevision(n=>n+1)}] : keep._href && !raw ? [{label:"Open source",primary:true,onClick:()=>openYoursSource(keep._href)}] : card.actions};
  }) : SAVED_ORDER.flatMap((t) => savedCollections[t] || []).concat(
      (savedItems || []).filter((i) => !SAVED_ORDER.includes(CARD_TYPE_OF(i)))
    ).slice(0, selectedPresentation ? undefined : 10).map((r) => rowCard(r, CARD_TYPE_OF(r))),
  [savedCollections, savedItems, rowCard, selectedPresentation, archiveKeeps, openYoursSource]);
  const savedSummary = useMemo(() => {
    const c = { read: 0, listen: 0, watch: 0, book: 0 };
    (savedItems || []).forEach((i) => { const t = CARD_TYPE_OF(i); if (t === "audio") c.listen++; else if (t === "video") c.watch++; else if (t === "book") c.book++; else c.read++; });
    const p = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
    return [c.read && p(c.read, "read"), c.listen && p(c.listen, "listen"), c.watch && p(c.watch, "watch"), c.book && p(c.book, "book")].filter(Boolean).join(" · ");
  }, [savedItems]);
  // Track A — REAL phase-tuned picks: genuinely phase-tagged content for HER cycle phase only
  // (allow-listed). If nothing's tagged for her phase, the shelf shows its honest empty state —
  // no faking a phase tint out of unrelated content.
  const phaseCards = useMemo(() => {
    const ph = phaseKey && CANON_PHASES.includes(phaseKey) ? phaseKey : null;
    if (!ph) return [];
    // 1 · the server-ranked phase feed (getLifestyleFeed reaches the FULL per-phase pool —
    //     127–222 items each after the backfill, vs the 1–4 that a client-side filter of a
    //     60-item engagement slice used to catch).
    if (phaseFeed.length) return phaseFeed.slice(0, 6).map((r) => rowCard(r, CARD_TYPE_OF(r)));
    // 2 · fallback — genuinely phase-tagged content among what's already loaded. Still honest:
    //     if neither has anything for her phase the shelf keeps its empty state, never a fake.
    const pool = [...(story ? [story] : []), ...(items || [])];
    const real = pool.filter((i) => i && i.title && phaseTagsOf(i).includes(ph));
    const seen = new Set();
    return real.filter((i) => !seen.has(i.id) && seen.add(i.id)).slice(0, 6).map((r) => rowCard(r, CARD_TYPE_OF(r)));
  }, [phaseFeed, items, story, phaseKey, rowCard]);

  // save from inside an expanded card → the REAL persistence + the feed's learning loop
  const isCardSaved = useCallback((it) => !!it?._keep || !!(it?._raw?.id && isSaved(it._raw.id)), [isSaved]);
  const onCardSave = useCallback(async (_next, it) => {
    if(it?._raw || (it?._keep?.item_type==="LIFESTYLE" && it._keep.item_id))return toggleSave(it._raw || {id:it._keep.item_id});
    if(!it?._keep){flash("This source has no saveable item yet");return false;}
    if(savePending.current || !user?.id)return false;
    const owner = user.id, keep = it._keep, itemId = keep.item_id || keep.id, itemType = keep.item_type;
    if (!itemId || !itemType || keep.user_id !== owner) return false;
    const previous = saveIntent.current;
    const intent = previous?.owner === owner && previous.itemId === itemId && previous.itemType === itemType
      ? previous : { owner, itemId, itemType, target: false, removed: new Set() };
    saveIntent.current = intent;
    const current = () => saveMounted.current && ownerRef.current === owner;
    const assertOwner = async () => {
      if (!current() || (await freshAccount())?.id !== owner || !current()) throw new Error("Account changed");
    };
    savePending.current=true;
    try{
      const rows = await readSavedFindAuthority(owner, itemType, keep.item_id, keep.id, assertOwner);
      for (const row of rows) {
        await assertOwner();
        const result = await base44.entities.SavedItems.delete(row.id);
        if (result != null && !validLifestyleReceipt(result)) throw new Error("Removal not confirmed");
        intent.removed.add(row.id);
      }
      const remaining = await readSavedFindAuthority(owner, itemType, keep.item_id, keep.id, assertOwner);
      if (remaining.length) throw new Error("Removal not confirmed");
      await assertOwner();
      removeConfirmedKeeps(owner, row => row.item_type === itemType && (row.item_id || row.id) === itemId);
      setExpanded(card => card?._keep?.item_type === itemType && (card._keep.item_id || card._keep.id) === itemId ? null : card);
      window.dispatchEvent(new CustomEvent("fw_sky_lesson_saved", { detail: { ownerId: owner, itemId, removedSavedRecordIds: [...intent.removed] } }));
      saveIntent.current = null;
      flash("Removed from your keeps");return true;
    }catch{if(current()){flash("Couldn’t update your keeps — try again");setKeepsRevision(n=>n+1);}return false;}
    finally{savePending.current=false;}
  }, [toggleSave,user,removeConfirmedKeeps]);

  // ── CHIP-FOCUS wiring (only live when enableFocus) ────────────────────────────────────────────
  // chip id → { the board index it collapses to, its display label, the For-you sections it keeps }.
  const FOCUS_MAP = {
    read:   { board: 1, label: "Read",           forYou: ["A read for you"] },
    listen: { board: 2, label: "Listen & watch", forYou: ["A listen", "Something to watch"] },
    // Books + Story are ONE section (Halli 2026-09-21): the serial is a chapter a day inside a
    // monthly run — it belongs on the shelf. "story" stays as an alias so every jumpTo/board resolves.
    books:  { board: 3, label: "Books & story", forYou: ["From the shelf", "Today's chapter"] },
    story:  { board: 3, label: "Books & story", forYou: ["From the shelf", "Today's chapter"] },
    sky:    { board: 4, label: "Sky",            forYou: ["Your sky"] },
    good:   { board: 0, label: "Good life",      forYou: ["A small joy"] },
    yours:  { board: 5, label: "Yours",          forYou: [] },
  };
  const BOARD_TO_SECTION = { 0: "good", 1: "read", 2: "listen", 3: "books", 4: "books", 5: "yours" };
  // ── DEEP LINKS (2026-09-27) — ?tab= / ?section= finally resolve here ──────────────────────────
  // The whole app already emits these (Today's chapter/listen/horoscope cards, DailyStoryReel's
  // three links, and Jess via routeRegistry's LifestyleBooks/LifestyleFiction) but this shell never
  // read the param, so every one of them dumped her on the landing. One map, additive, reversible.
  const TAB_TO_SECTION = {
    books: "books", browse: "books", femwell: "books", daily_story: "books", story: "books",
    read: "read", for_you: "read", listen: "listen", watch: "listen",
    horoscope: "sky", sky: "sky", good: "good", good_life: "good", yours: "yours", saved: "yours",
  };
  useEffect(() => {
    if (!enableFocus || !routeActive) return; // cached Lifestyle also receives fresh route arrivals
    try {
      const q = new URLSearchParams(routeSearch ?? window.location.search);
      const origin = roomOrigin.current;
      const returning = origin && origin.key === routeKey && origin.source === routePathname && origin.owner === user?.id;
      roomOrigin.current = null;
      const requested = returning ? "good" : String(q.get("tab") || q.get("section") || "").toLowerCase();
      if (!returning) {
        const direct = focusedPreview && ["good", "good_life"].includes(requested) &&
          q.getAll("room").length === 1 && validGoodLifeRoom(q.get("room"));
        setRoomsOpen(direct);
      }
      // Returning through the persistent Lifestyle tab's bare URL keeps the
      // selected room. An explicit section/all deep link still takes priority.
      if (!requested && focusSection) {
        const url = new URL(window.location.href);
        if (url.pathname === routePathname) {
          url.searchParams.set("section", focusSection);
          window.history.replaceState(window.history.state, "", url);
        }
        return;
      }
      if (requested === "all") { setFocusSection(null); return; }
      const want = TAB_TO_SECTION[requested] || TAB_TO_SECTION[initialSection];
      if (!want) return;
      setFocusSection(want);
      const i = (previewActions ? heroCards : HERO_CARDS).findIndex((c) => c.id === want);
      if (i >= 0) { _lifeHeroCard = i; setHeroCard(i); }
    } catch { /* a malformed URL just lands on the landing, as before */ }
    // React Router arrivals may change the query without remounting this kept-alive page.
    // In-room taps use replaceState and leave routeSearch unchanged, so they keep their draft.
  }, [enableFocus, routeSearch, routeActive, routeKey]);

  const focus = (enableFocus && focusSection) ? (FOCUS_MAP[focusSection] || null) : null;
  const selectRoom = (section, index = heroCards.findIndex(card => card.id === section), forceCurrent = false) => {
    // An active-room tap keeps the exact source and any in-progress tools intact.
    if (section === focusSection && !forceCurrent) return;
    setFocusSection(section);
    if (forceCurrent) setRoomRevision(value => value + 1);
    if (index >= 0) { _lifeHeroCard = index; setHeroCard(index); }
    if (livingDemo) {
      const url = new URL(window.location.href);
      url.searchParams.set("section", section || "all");
      ["tab", "reading", "lesson", "lessonVersion", "listen", "listenVersion", "joy", "room", "topic", "band"].forEach(key => url.searchParams.delete(key));
      url.hash = "";
      window.history.replaceState(window.history.state, "", url);
      // replaceState leaves React Router's location unchanged. Keep Sky's accepted
      // source in step with an intentional room change, including a return to Sky.
      if (routeActive && url.pathname === (routePathname ?? url.pathname)) {
        setSkyArrival(current => current.pathname === url.pathname && current.search === url.search
          ? current : { pathname: url.pathname, search: url.search });
      }
    }
  };
  selectRoomRef.current = selectRoom;
  const focusBoard = focus ? focus.board : null;
  const forYouShown = focus ? forYouItems.filter((it) => focus.forYou.includes(it.forYouSection)) : forYouItems;

  // a continue-card resumes IN PLACE; everything else opens its expand.
  const openReadCard = (it) => {
    if (it._continue) return lfTypeOf(it._continue) === "book" ? openBook(it._continue) : openItem(it._continue);
    return selectedPresentation && it._raw ? openItem(it._raw) : setExpanded(it);
  };
  const choose = (label, items, open = setExpanded, empty) => ({ label, items, open, empty });
  const bookPickerRows = [...classicCards, ...shelfBookCards.map(item => {
    if (item.id === "daily-chapter") return { ...item, pickerLabel: `The serial · ${item.title}` };
    const date = item._raw?.published_at || item._raw?.created_date;
    const day = date && !Number.isNaN(Date.parse(date)) ? new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "FemWell fiction";
    return { ...item, pickerLabel: `${item.title} · ${day}` };
  })];
  const openBookChoice = item => item?.id === "daily-chapter" ? openTodaysChapter()
    : item?.type === "book" || item?._book === "gutenberg" ? openBook(item) : setExpanded(item);
  const actionSavedCards = savedItems.map((item) => rowCard(item, CARD_TYPE_OF(item)));
  const focusGoodTime = () => {
    const picker = [...document.querySelectorAll(".fw-calm-lifestyle .fw-selected-room--good .fw-selected-time")]
      .find(element => element.getClientRects().length > 0);
    if (!picker) { flash("The time picker is still opening"); return; }
    picker.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    picker.querySelector("button")?.focus({ preventScroll: true });
  };
  const calmBookPosition = calmLayout && focusSection === "books" ? readingPosition(chapters, storyPick, new Date(), user?.id) : null;
  const openPersonalChapter = () => {
    const position = readingPosition(chapters, storyPick, new Date(), user?.id);
    if (!selectedPresentation || !position?.chapter) { openTodaysChapter(); return; }
    setReaderStart(position.index);
    setReaderOpen(true);
  };
  const readPickerCard = item => ({ ...item, pickerLabel: item.archived ? `${item.title} · Archive · source check pending` : item.title });
  const sectionActions = {
    read: [continueCards[0] ? {label:"Continue reading",run:()=>openReadCard(continueCards[0])} : choose("Choose a read", [...articleCards, ...storyCards].map(readPickerCard), openReadCard), choose("Saved reads", actionSavedCards.filter((i) => ["article", "story", "daily_story"].includes(i.type)).map(readPickerCard), openReadCard, keepsError ? "Some saves couldn’t load. Open Yours to retry." : keepsLoading ? "Finding your saved reads…" : "No saved reads yet. Save a piece you enjoy and it will appear here.")],
    listen: [calmLayout && playableAudioChoices.length === 1
      ? { label: "Open today's listen", run: () => setExpanded(playableAudioChoices[0]) }
      : choose("Choose a listen", calmLayout ? playableAudioChoices : audioCards, setExpanded, "No complete episode is ready here yet. Browse all listens & shows for the current sources."), choose("Choose a watch", videoCards)],
    books: [{ label: calmBookPosition && !calmBookPosition.caughtUp ? "Continue story" : "Your chapter", run: calmBookPosition && !calmBookPosition.caughtUp ? openPersonalChapter : openTodaysChapter }, focusedPreview && calmLayout ? choose("Choose a book", bookPickerRows, openBookChoice) : choose("Choose a book", calmLayout ? [...classicCards, ...shelfBookCards] : [...shelfBookCards, ...classicCards])],
    good: [calmLayout ? { label: "Time for yourself", run: focusGoodTime } : { label: "Time for yourself", description: "A read, a listen, or a little doing.", content: (afterClose) => <TimePickerLens presentation={selectedPresentation} calmLayout={calmLayout} ideasEdition={calmLayout && !returnToMain} pickFor={pickFor} isSaved={isSaved} onSave={(it) => afterClose(toggleSave, it)} onOpen={(it) => afterClose(openItem, it)} onTry={(title) => afterClose(saveTryThis, title)} /> }, choose("A small joy", goodLifeJoys, openJoy)],
    yours: [livingDemo ? {label:"Open your saves",run:()=>navigate(savedHref, { state: { lifestyleSource: location.pathname } })} : choose("Open your saves", actionSavedCards), choose("Continue reading", continueCards, openReadCard, "No reading in progress yet. Start a book and your place will appear here.")],
    sky: [skyActionState.hasChart ? { label: "Ask the sky", disabled: skyActionState.loading, run: () => setSkyActionRequest({ type: "ask" }) } : skyActionState.failed ? { label: skyActionState.signedIn ? "Try your sky again" : "Sign in for your sky", disabled: skyActionState.loading, run: () => skyActionState.signedIn ? setSkyActionRequest({ type: "retry" }) : base44.auth.redirectToLogin(window.location.href) } : { label: "Add birth date", disabled: skyActionState.loading, run: () => setSkyActionRequest({ type: "chart" }) }, skyActionState.hasChart ? { label: "Edit your chart", disabled: skyActionState.loading, run: () => setSkyActionRequest({ type: "chart" }) } : { label: "What you'll need", description: "Your birth date starts your sky. Add time and place only if you know them; do not guess. Unknown birth time limits what can be calculated.", content: <p style={{ lineHeight: 1.6 }}>Add your birth date to begin. Time and place are optional; leave the time blank if you don't know it. You can review your details before saving.</p> }],
  };
  sectionActions.story = sectionActions.books;
  const landingGroups = [{ key: "foryou", label: "For you today", accent: "gold", items: forYouItems, open: setExpanded, sectioned: true }];
  // One action pair, in the review's earlier position OR the original position.
  const focusedActions = previewActions && clean && focus ? <FocusedSectionActions routeActive={routeActive} key={focusSection} section={focusSection} calmLayout={calmLayout} plum={plum} actions={sectionActions[focusSection]} /> : (
    <div aria-label={foldVariant ? "Section actions" : undefined} style={{ display: "flex", gap: 10, marginTop: 14 }}>
      <button onClick={openTodaysChapter} className="fw-elite-press" style={clean ? { ...focusPill(plum), background: plum, boxShadow: "none", border: "none" } : focusPill(crimson)}><Feather size={16} /> Today's chapter</button>
      <button onClick={() => jumpTo(0)} className="fw-elite-press" style={clean ? { ...focusPill(gold), background: C.gold, boxShadow: "none", border: "none" } : focusPill(plum)}><Clock size={16} /> What do you have time for?</button>
    </div>
  );
  // Halli approved the visible Good life composition for main. Keep `contentRoute`
  // untouched: it owns exact Saved, reader, player and Planner return paths.
  const goodLifeFirst = selectedPresentation && calmLayout && focusSection === "good";
  const renderGoodLife = () => {
    const h = new Date().getHours();
    const timeOfDay = h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
    return <div className={selectedPresentation ? "fw-living-content fw-selected-room--good" : livingDemo ? "fw-living-content" : undefined} style={{ marginTop: goodLifeFirst ? 10 : 18 }}>
      <GoodLifeFocus calmLayout={calmLayout} ideasEdition={goodLifeFirst} onOpenRooms={focusedPreview ? event => {
        event.currentTarget.focus({ preventScroll: true });
        setRoomsOpen(true);
      } : undefined} onNavigate={navigate} presentation={selectedPresentation} timeOfDay={timeOfDay}
        timeLens={<TimePickerLens initialBand={roomArrival.get("band")} presentation={selectedPresentation} calmLayout={calmLayout} ideasEdition={goodLifeFirst} pickFor={pickFor} isSaved={isSaved} onSave={toggleSave} onOpen={openItem} onTry={saveTryThis} />}
        joys={goodLifeJoys} onPlan={(it)=>glTick(it.id,it.doable?.title || it.title,it.doable?.kind)} onSlip={openJoy} />
    </div>;
  };

  if (routeVisible && returnCheck === "changed") {
    return <div role="alert" style={{ padding: "32px 20px", textAlign: "center" }}>
      <p>Your account has changed.</p>
      <button style={{ minHeight: 44 }} onClick={() => window.location.reload()}>Reload Lifestyle</button>
    </div>;
  }
  if (loading) {
    return (
      <div style={{ ...(focusedPreview ? CLEAN_BG : PAPER_BG), minHeight: "100vh", display: "grid", placeItems: "center" }}>
        <div style={{ display: "grid", placeItems: "center", gap: 12, color: T.muted }}>
          <Loader size={26} color={cwOf("gold").petal} style={{ animation: "spin 1s linear infinite" }} />
          <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
          <span style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 16 }}>Tending your day…</span>
        </div>
      </div>
    );
  }

  return (
    // Clean & classy ground (§2.7) on the focus/layout demos only — live /Lifestyle passes no
    // `layout`, so it keeps PAPER_BG byte-for-byte until its surfaces migrate.
    <>
    {routeVisible && !routeActive && <div role="status" style={{ position: "fixed", inset: "40% 0 auto", textAlign: "center", color: C.ink }}>
      {returnCheck === "failed" || !user?.id ? <>
        <p>We couldn’t verify your account.</p>
        <button style={{ minHeight: 44 }} onClick={() => user?.id ? setReturnCheck("checking") : window.location.reload()}>Try again</button>
      </> : "Opening Lifestyle…"}
    </div>}
    <div inert={routeActive ? undefined : ""} aria-hidden={!routeActive || undefined} className={clean ? `fw-clean${foldVariant ? " fw-lifestyle-fold" : ""}` : undefined} data-fold={foldVariant || undefined} data-art-direction={artDirection || undefined} data-section={selectedPresentation && !focus ? "all" : heroCards[heroCard]?.id} style={{ ...((layout || clean) ? CLEAN_BG : PAPER_BG), minHeight: "100vh", overflowX: "clip", paddingBottom: "calc(124px + env(safe-area-inset-bottom))", visibility: routeActive ? undefined : "hidden" }}>
      <style>{floraKeyframes}{ELITE_MOTION}{clean ? CLEAN_CSS + CLEAN_PAGE_CSS : ""}</style>
      <TopChrome onJump={event => { jumpReturnRef.current = event.currentTarget; setJumpOpen(true); }} onCalendar={() => setCalOpen(true)} />
      {accountFailed && <div role="alert" style={{ padding: "16px 20px", color: C.ink }}>
        We couldn’t verify your account. <button style={{ minHeight: 44 }} onClick={() => window.location.reload()}>Try again</button>
      </div>}
      {!accountFailed && catalogueErrors.length > 0 && <div role="alert" style={{ padding: "12px 20px", color: C.ink }}>
        We couldn’t load {catalogueErrors.length === 5 ? "the Lifestyle catalogue" : catalogueErrors.join(", ")}.{" "}
        <button style={{ minHeight: 44 }} disabled={catalogueBusy} onClick={() => refreshCatalogue.current?.(catalogueErrors)}>
          {catalogueBusy ? "Checking…" : "Retry Lifestyle content"}
        </button>
      </div>}
      {profileKeepsError && focusSection !== "yours" && <div role="alert" style={{ padding: "12px 20px", color: C.ink }}>
        We couldn’t check your profile and saved finds.{" "}
        <button style={{ minHeight: 44 }} disabled={profileKeepsLoading} onClick={retryProfileKeeps}>
          {profileKeepsLoading ? "Checking…" : "Retry profile"}
        </button>
      </div>}
      {(skyErrors.notes || skyErrors.reading) && <div role="alert" style={{ padding: "12px 20px", color: C.ink }}>
        We couldn’t load {skyErrors.notes && skyErrors.reading ? "your sky diary and reading" : skyErrors.notes ? "your sky diary" : "today’s reading"}.{" "}
        <button style={{ minHeight: 44 }} disabled={skyBusy} onClick={retrySky}>
          {skyBusy ? "Checking…" : "Retry sky information"}
        </button>
      </div>}

      <div style={{ maxWidth: 430, margin: "0 auto", padding: "16px 16px 0" }} className="fw-elite-in">
        {/* ══ THE CONTROLLER-HERO (§6.8.2 band 1 · the Nutrition "Your plate" pattern) ══════
            The chips ARE the controller: tap one and the SAME flower re-blooms (openness = how
            MANY blooms open along the bough, one→many — never size), the hero re-titles, the
            colourway re-tints. Each chip's CTA is that section's real action, which doubles as
            the jump-to-section. The crowding Bouquet is gone (the controller sits where it was,
            per §6.8.2) and the two focus pills are folded in — their actions are now the Story
            and Good-life chips. */}
        {(() => {
          const active = selectedPresentation && !focus ? {...heroCards.find(card => card.id === "read"), title: "Your life, in bloom", overview: true} : heroCards[heroCard] || heroCards[0];
          const aCol = cwOf(active.cw).petal;
          return (
            <>
              {/* Per-section artful floral STILL + flower profile when its image is delivered; else
                  the flora/video hero (default/fallback). Architected for a clean drop-in — see
                  SectionHeader.jsx SECTION_HEADER. Swaps automatically because it reads `active`. */}
              {artDirection === "sky-worlds" ? <SkyWorldHeader key={active.id} active={active} moon={moonToday} direction={worldDirection}/> : artDirection === "reading-room" ? <ReadingRoomHeader key={active.id} active={active} moon={moonToday}/> : artDirection === "marginalia" ? <AtelierHeader key={active.id} active={active} moon={moonToday}/> : livingDemo ? <LivingDirectionHeader key={active.id} active={active} moon={moonToday} direction={foldVariant}/> : foldVariant === "living" && active.id === "sky" ? <LivingSkyHeader active={active} moon={moonToday} /> : ["living", "garden"].includes(foldVariant) ? <GardenHeader active={active} moon={moonToday} /> : foldVariant ? <AlmanacHeader active={active} moon={moonToday} variant={foldVariant} /> : botanicalHeader ? <BotanicalSceneHeader active={active} moon={moonToday} /> : celestialSky && active.id === "sky" ? <CelestialHeader moon={moonToday} /> : <SectionHeader active={active} title={active.title} clean={clean} fallback={
                <FwFloraHero title={active.title} colorway={active.cw} bloom={ph.bloom} openness={active.openness}
                  creature={active.creature} flankL="iris" flankR="sunflower" titleColor={OXBLOOD} line={active.line}
                  garden="lifestyle" photo="lifestyle" />
              } />}
              {foldVariant ? <FirstFoldNavigation cards={heroCards} activeIndex={selectedPresentation && !focus ? -1 : heroCard}
                onSelect={(card, index) => selectRoom(card.id, index)}
                phaseLine={phaseKey ? `${phaseLabel(phaseKey)}${cycleDay ? ` · Day ${cycleDay}` : ""} · ${ph.day}` : ""}
                compactPhaseLine={phaseKey ? `${phaseLabel(phaseKey)}${cycleDay ? ` · day ${cycleDay}` : ""}` : ""}
                phaseDetail={phaseKey ? ph.day : undefined} calmLayout={calmLayout}
                focusLabel={focus?.label} onClear={() => selectRoom(null)} /> : <>
              <div className="fw-hero-ctl" style={clean ? { display: "flex", gap: 7, padding: "14px 0 0" } : { display: "flex", gap: 8, overflowX: "auto", padding: "12px 2px 2px", WebkitMaskImage: "linear-gradient(90deg, #000 0, #000 calc(100% - 22px), transparent 100%)", maskImage: "linear-gradient(90deg, #000 0, #000 calc(100% - 22px), transparent 100%)" }}>
                <style>{`.fw-hero-ctl{scrollbar-width:none}.fw-hero-ctl::-webkit-scrollbar{display:none}`}</style>
                {heroCards.map((c, i) => {
                  const on = i === heroCard; const col = cwOf(c.cw).petal;
                  return (
                    <button key={c.id} onClick={() => { _lifeHeroCard = i; setHeroCard(i); if (enableFocus) setFocusSection(c.id); }} aria-pressed={on} className="fw-elite-press"
                      style={clean
                        ? { flex: continuousSky ? "1 1 0" : "1 0 64px", minWidth: continuousSky ? 0 : undefined, height: 62, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 13, cursor: "pointer", background: C.surface, border: `1px solid ${on ? C.ink : C.hair}`, boxShadow: on ? "none" : "none", transition: "border-color .15s" }
                        : { flex: "0 0 72px", height: 64, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 14, cursor: "pointer", background: on ? `linear-gradient(160deg, ${T.paperHi} 0%, ${col}20 100%)` : T.paperHi, border: `1px solid ${on ? col : T.paperDeep}`, boxShadow: on ? `0 0 0 1px ${col}, 0 2px 8px ${col}30` : "0 1px 3px rgba(58,44,26,0.08)", transform: on ? "translateY(-1px)" : "none", transition: "border-color .15s, box-shadow .15s, transform .15s" }}>
                      {clean
                        ? <span style={{ display: "grid", placeItems: "center", height: 20 }}>{on ? <MeaningRosette color={col} centre={C.gold} size={12} /> : <c.Icon size={16} color={C.slate} strokeWidth={1.7} />}</span>
                        : <span style={{ width: 27, height: 27, borderRadius: 8, background: `${col}1F`, display: "grid", placeItems: "center" }}><c.Icon size={15} color={col} /></span>}
                      <span style={{ fontFamily: UI, fontSize: clean ? 12 : 10.5, fontWeight: 700, color: clean ? (on ? C.ink : C.slate) : (on ? col : T.muted) }}>{c.label}</span>
                    </button>
                  );
                })}
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, margin: clean ? "12px 0 14px" : "11px 0 10px" }}>
                <span style={{ width: clean ? 6 : 9, height: clean ? 6 : 9, borderRadius: 99, background: clean ? C.goldHair : ph.hue }} />
                <span style={{ fontFamily: UI, fontSize: clean ? 12 : 13, fontWeight: clean ? 600 : 700, color: clean ? C.slate : T.inkSoft, letterSpacing: clean ? ".04em" : 0 }}>
                  {phaseKey ? `${phaseLabel(phaseKey)}${cycleDay ? ` · Day ${cycleDay}` : ""} · ${ph.day}` : "A few good things today"}
                </span>
              </div>
              </>}
              {/* Controller CTA — hidden once a section is focused (the bespoke surface shows inline
                  with its own actions, so this would be a duplicate path). */}
              {!(enableFocus && focusSection) && (
                <button onClick={active.action.on} className="fw-elite-press"
                  style={clean
                    ? { display: "flex", alignItems: "center", justifyContent: "center", gap: 9, width: "100%", boxSizing: "border-box", minHeight: 46, background: "transparent", color: C.ink, border: `1px solid ${C.ink}`, borderRadius: 13, padding: "12px 14px", fontFamily: UI, fontSize: 13, fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", cursor: "pointer", marginBottom: 18 }
                    : { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%", boxSizing: "border-box", background: aCol, color: "#fff", border: "none", borderRadius: 14, padding: "13px 16px", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: "pointer", transition: "background .35s ease", marginBottom: 16 }}>
                  <active.Icon size={clean ? 14 : 16} strokeWidth={clean ? 1.7 : 2} /> {active.action.label}
                </button>
              )}
            </>
          );
        })()}

        {/* CHIP-FOCUS return control — clear, reversible ("Showing: Read · ✕ Everything"). */}
        {!foldVariant && focus && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 0 4px" }}>
            <span style={clean
              ? { display: "inline-flex", alignItems: "center", gap: 7, padding: "7px 12px", borderRadius: 999, background: C.ink, border: `1px solid ${C.ink}`, fontFamily: UI, fontSize: 12, fontWeight: 700, color: "#fff", letterSpacing: ".03em" }
              : { display: "inline-flex", alignItems: "center", gap: 7, padding: "7px 12px", borderRadius: 999, background: `${cwOf(heroCards[heroCard]?.cw || "gold").petal}14`, border: `1px solid ${cwOf(heroCards[heroCard]?.cw || "gold").petal}`, fontFamily: UI, fontSize: 12.5, fontWeight: 700, color: T.ink }}>
              Showing: {focus.label}
            </span>
            <button onClick={() => setFocusSection(null)} className="fw-elite-press" style={clean
              ? { display: "inline-flex", alignItems: "center", gap: 5, minHeight: 34, padding: "7px 12px", borderRadius: 999, background: C.surface, border: `1px solid ${C.hair}`, color: C.slate, fontFamily: UI, fontSize: 12, fontWeight: 700, cursor: "pointer" }
              : { display: "inline-flex", alignItems: "center", gap: 5, minHeight: 34, padding: "7px 12px", borderRadius: 999, background: T.paperHi, border: `1px solid ${T.paperDeep}`, color: T.inkSoft, fontFamily: UI, fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
              <X size={14} /> Everything
            </button>
          </div>
        )}

        {foldVariant && <div className="fw-ff-actions">{focusedActions}</div>}

        {selectedPresentation && calmLayout && focusSection === "read" && <div className="fw-living-content fw-selected-room--read fw-selected-read-lead" style={{ marginTop: 12 }}>
          <ReadFocus calmLayout presentation editorialPreview={!returnToMain} visualEdition continueCards={continueCards} articleCards={articleCards} storyCards={storyCards} followedCategories={profile?.followed_categories} phaseWord={phaseKey ? phaseLabel(phaseKey).toLowerCase() : null} onOpen={openReadCard} onDetails={setExpanded} onBooks={()=>selectRoom("books")} legacyRecovery={legacyRecovery} onRecoverLegacy={recoverLegacy} segment="lead" />
        </div>}

        {selectedPresentation && calmLayout && focusSection === "listen" && <div className="fw-living-content fw-selected-room--listen fw-selected-listen-lead" style={{ marginTop: 12 }}>
          <ListenFocus calmLayout presentation editorialPreview directPlayer audioCards={audioCards} videoCards={videoCards} onOpen={setExpanded} />
        </div>}

        {goodLifeFirst && renderGoodLife()}

        {/* ══ §6.8.2 BAND 3+4 — the TOP SLIDING ROW (uniform panels, no dead space).
             Slide 1 = today at a glance (the same three rows the SummaryCard carried —
             nothing dropped). Slide 2 = Jess's written read + an upward inner sheet. ══
             NO-STRIP (Halli 2026-09-27): this row is NEVER hidden. Hiding it when a section was
             focused read as a stripped feature — it is the page's summary card + Jess digest. When a
             section IS focused the glance goes SECTION-AWARE (its rows lead with that section), so it
             complements the section's own summary instead of contradicting it. */}
        {(() => {
          const jess = lifestyleJessSummary(loadSeed, {
            firstName, onTheGo: continueCards.length, savedCount: savedItems.length + (livingDemo ? skySavedCount : 0),
            freshReads: (grouped.article || []).length, hasStory: !!story, cliffhanger: story?.cliffhanger,
            moon: moonToday?.name, phaseKey, listens: (grouped.audio || []).length, watches: playableVideos(grouped.video).length,
          });
          if (selectedPresentation && focusSection && focusSection !== "sky") {
            const lines = {read:continueCards[0] ? `Your place in ${continueCards[0].title} is waiting. One good read beats twelve open tabs.` : "One good read beats twelve open tabs.",listen:"Let someone else do the talking. Your headphones have earned an outing.",books:calmLayout ? (story ? `${cleanTitle(story.series_title || story.title || "The story")} has a chapter for you. Your shelf can wait.` : "The shelf is here when you want it. Pick the company you fancy.") : "One chapter. Then we’ll see.",good:"A little room in your day. No productivity hat required.",yours:savedItems.length || skySavedCount ? "Your excellent taste, filed loosely." : keepsError || skySavesError ? "Some keeps need another look." : keepsLoading || skySavesLoading ? "Finding the things you've kept." : "Your shelf's yours to make."};
            jess.eyebrow = "Jess · " + (FOCUS_MAP[focusSection]?.label || "Lifestyle"); jess.body = lines[focusSection] || jess.body;
          }
          const currentRead = articleCards.find(card => !card.archived && (!returnToMain || !card._raw?.editorial_local));
          const glanceRows = [
            { Icon: Feather, label: calmBookPosition && !calmBookPosition.caughtUp ? "Your place" : focusSection === "books" ? "Your chapter" : "Today's chapter", text: calmBookPosition && !calmBookPosition.caughtUp ? `${calmBookPosition.chapter.series_title || calmBookPosition.chapter.title || "Your story"} · chapter ${calmBookPosition.chapter.day_number || calmBookPosition.index + 1}` : story ? (calmLayout && focusSection === "books" ? `${story.series_title || story.title || "Your chapter"}${story.day_number ? ` · chapter ${story.day_number}` : ""}` : `${story.series_title || story.title || "Today's chapter"}${story.cliffhanger ? ` — "${story.cliffhanger}"` : ""}`) : "A serial will appear here when one is published.", onClick: calmBookPosition && !calmBookPosition.caughtUp ? openPersonalChapter : openTodaysChapter },
            { Icon: BookOpen, label: "Your reading",
              text: continueCards.length ? `${continueCards.length} on the go · choose a page below`
                : savedItems.length ? `${savedItems.length} saved to come back to · choose a page below`
                : currentRead ? currentRead.title
                : articleCards.length ? returnToMain ? "Older reading is in Browse below." : `${articleCards.length} complete Ideas ${articleCards.length === 1 ? "read" : "reads"} to try.`
                : storyCards.length ? "A story is here when you fancy one." : "No reads here just now.",
              onClick: () => jumpTo(1) },
            { Icon: Moon, label: "Your sky", text: horoscope ? cleanTitle(horoscope.headline || horoscope.narrative || "Today's reading is ready.") : skyActionState.hasChart ? "Your chart is here. Request today’s reading when you’re ready." : skyActionState.failed ? skyActionState.signedIn ? "We couldn't check your chart. Try again." : "Sign in for your own sky." : skyActionState.loading ? "Open your sky to see your chart." : "Add your birth date. Time and place can wait.", onClick: () => continuousSky && focusSection === "sky" ? skyActionState.failed && !skyActionState.signedIn ? base44.auth.redirectToLogin(window.location.href) : setSkyActionRequest({ type: skyActionState.hasChart ? "reading" : skyActionState.failed ? "retry" : "chart" }) : setReadingOpen(true) },
          ];
          // SECTION-AWARE (no-strip fix, 2026-09-27): when a section is focused the glance keeps ALL
          // its rows but leads with that section's — so it reads as "today, at a glance, starting with
          // what you're looking at" rather than a summary about other sections sitting on top of one
          // that already summarises itself.
          if(livingDemo && focusSection === "listen")glanceRows.unshift({Icon:Headphones,label:"Listen & watch",text:`${playableAudioChoices.length} episodes · ${videoCards.length} watches here; more shows in Browse`,onClick:()=>playableAudioChoices[0] || videoCards[0] ? setExpanded(playableAudioChoices[0] || videoCards[0]) : navigate(calmLayout ? watchHref : "/WatchListen", { state: { lifestyleSource: location.pathname } })});
          if(livingDemo && focusSection === "good")glanceRows.unshift({Icon:Coffee,label:"A small joy",text:goodLifeJoys[0]?.title || "A little time to yourself",onClick:()=>openJoy(goodLifeJoys[0])});
          if(livingDemo && focusSection === "yours")glanceRows.unshift({Icon:Bookmark,label:"Your kept things",text:skySavedCount ? `${skySavedCount} Sky ${skySavedCount===1 ? "keepsake" : "keepsakes"}${savedItems.length ? ` · ${savedItems.length} Lifestyle ${savedItems.length===1 ? "find" : "finds"}` : " kept for another day"}` : savedItems.length ? `${savedItems.length} Lifestyle ${savedItems.length===1 ? "find" : "finds"} · your Sky keepsakes below` : keepsError || skySavesError ? "Some keeps couldn't load · open Yours to retry" : keepsLoading || skySavesLoading ? "Finding what you've kept" : "Your saved things, with room for more",onClick:()=>navigate(savedHref, { state: { lifestyleSource: location.pathname } })});
          const focusRowLabel = { read: "Your reading", books: calmBookPosition && !calmBookPosition.caughtUp ? "Your place" : "Your chapter", story: "Today's chapter", sky: "Your sky", ...(livingDemo ? {listen:"Listen & watch",good:"A small joy",yours:"Your kept things"} : {}) }[focusSection] || null;
          const orderedGlance = focusRowLabel
            ? [...glanceRows].sort((a, b) => (b.label === focusRowLabel) - (a.label === focusRowLabel))
            : glanceRows;
          // the deep read — only sections we genuinely have signal for, never padded
          const readWhatOn = continueCards.length ? "Your reading place is saved. Come back mid-sentence."
            : currentRead ? "A read is here. Follow the one that catches your eye."
            : articleCards.length ? returnToMain ? "Older reading is in Browse when you want it." : `${articleCards.length} complete Ideas ${articleCards.length === 1 ? "read is" : "reads are"} here. Try one.`
            : storyCards.length ? "A story is here. Open it when you fancy a page." : "Read is taking a breath today. Books is next door if you fancy a chapter.";
          const jessWhatOn = {
            read: readWhatOn,
            listen: audioCards.length || videoCards.length ? "A listen or watch is here. Pick the one that fits your day." : "Listen is quiet today. Silence can have a turn too.",
            books: story ? "A chapter is here. The shelf can wait until you fancy it." : "Books is open. Take your time choosing company.",
            sky: horoscope ? "Your sky reading is here. Take what helps; leave the rest." : "Your sky starts with a birth date. Time and place can wait.",
            good: goodLifeJoys.length ? "One small good thing is enough. Pick the room you fancy." : "Good life is here when you want a different room.",
            yours: savedItems.length || skySavedCount ? "Your keeps are here. No deadline attached." : keepsError || skySavesError ? "Some keeps couldn't load. Open Yours to retry." : keepsLoading || skySavesLoading ? "Finding what you've kept. Give your shelf a moment." : "Nothing kept yet. Save only what you want to find again.",
          }[focusSection] || readWhatOn;
          const sheetSections = [
            { label: "What's on", text: jessWhatOn },
            story ? { label: "If you've ten minutes", text: `Your chapter${story.cliffhanger ? ` picks up on "${story.cliffhanger}"` : " is ready"} — the full story is here whenever you fancy it.` } : null,
            moonToday ? { label: "Your sky", text: `Tonight's moon: ${moonToday.name.toLowerCase()}, ${moonToday.illumination}% lit${phaseKey ? `. Your cycle: ${phaseLabel(phaseKey).toLowerCase()}` : ""}. Two rhythms, no instructions.` } : null,
          ].filter(Boolean);
          if (foldVariant) return <FirstFoldSummary calmLayout={calmLayout} active={routeActive} orderedGlance={orderedGlance} jess={jess} sheetSections={sheetSections}
            focusLabel={focus?.label} onClear={() => selectRoom(null)} jessOpen={jessOpen} onJessOpen={() => setJessOpen(true)} onJessClose={() => setJessOpen(false)} />;
          return (
            <div style={{ marginTop: 14 }}>
              <GlanceJessSwipe accent={gold}
                glancePanel={
                  <FwCard snap={false} minHeight={GLANCE_SWIPE_H} accent={gold} Icon={Sparkles} eyebrow="Today, at a glance" flower="marigold" idx="life-glance">
                    <div style={{ display: "flex", flexDirection: "column", gap: 2, marginTop: 2 }}>
                      {orderedGlance.map((r) => (
                        <button key={r.label} onClick={r.onClick} className="fw-elite-press"
                          style={{ display: "flex", alignItems: "flex-start", gap: 11, width: "100%", textAlign: "left", background: "transparent", border: "none", borderTop: `1px solid ${T.paperDeep}`, padding: "11px 2px", cursor: "pointer" }}>
                          <span style={{ width: 30, height: 30, borderRadius: 9, background: `${gold}1C`, display: "grid", placeItems: "center", flexShrink: 0 }}><r.Icon size={15} color={gold} /></span>
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <span style={{ ...lbl, display: "block", marginBottom: 2 }}>{r.label}</span>
                            <span style={{ fontFamily: SERIF, fontSize: 15, color: T.ink, lineHeight: 1.4, display: "block" }}>{r.text}</span>
                          </span>
                          <ChevronRight size={15} color={T.paperDeep} style={{ flexShrink: 0, marginTop: 8 }} />
                        </button>
                      ))}
                    </div>
                  </FwCard>
                }
                jessPanel={
                  <div style={{ position: "relative" }}>
                    <FwCard snap={false} minHeight={GLANCE_SWIPE_H} accent={plum} Icon={Heart} eyebrow={jess.eyebrow} flower="camellia" idx="life-jess">
                      <p style={{ fontFamily: SERIF, fontSize: 15.5, color: T.inkSoft, lineHeight: 1.55, margin: "2px 0 12px" }}>{jess.body}</p>
                      <div style={{ marginTop: "auto" }}><JessOpenCTA accent={plum} onClick={() => setJessOpen(true)} /></div>
                    </FwCard>
                    <JessSheet open={jessOpen} onClose={() => setJessOpen(false)} accent={plum} sections={sheetSections} />
                  </div>
                } />
            </div>
          );
        })()}

        {/* two focus pills (out of cards) — Lifestyle's two daily rituals. Always present (no-strip). */}
        {!foldVariant && focusedActions}

        {/* ── "FOR YOU" (pass d) — a taste of EVERYTHING, one pick per SECTION ──────────────
            Was "Reads for you" (articles only). Now a cross-section digest: today's chapter ·
            a read · something to watch/listen · your sky · a book · a small joy — each chosen
            for her by getLifestyleFeed, each on the same tap-to-expand card language as the
            boards below. Sections with no real content are skipped, never faked (there are 0
            published podcasts/guides/fiction). The boards below stay intact. */}
        {!layout && (!focus || forYouShown.length > 0) && (
        <div style={{ marginTop: 22 }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", padding: "0 2px 8px" }}>
            <span style={{ fontFamily: SERIF, fontStyle: "italic", fontWeight: 600, fontSize: 19, color: OXBLOOD }}>{focus ? `For you · ${focus.label}` : "For you"}</span>
            <span style={{ fontFamily: UI, fontSize: 11.5, fontWeight: 700, color: T.muted }}>{focus ? "This section" : "A little of everything"} &rarr;</span>
          </div>
          <div style={{ height: 384 }}>
            <PeekShelf accent={gold}>
              {forYouShown.map((it) => (
                <div key={it.id} style={{ height: "100%", display: "flex", flexDirection: "column" }}>
                  <div style={{ ...lbl, marginBottom: 6, color: cwOf(it.cw || "gold").petal, flexShrink: 0 }}>{it.forYouSection}</div>
                  <div style={{ flex: 1, minHeight: 0 }}>
                    <CoverCard item={it} compact onOpen={() => setExpanded(it)} />
                  </div>
                </div>
              ))}
            </PeekShelf>
          </div>
        </div>
        )}

        {!layout && (
        <FocusableBoards focusBoard={focusBoard} sliderRef={sliderRef} gold={gold}>

            {/* ══ THE SIX BOARDS — each a StackedCard of two peek shelves of tap-to-expand
                 cover-cards (§6.7.7). One board = one room = one job. Nothing stripped.
                 In chip-focus mode the page collapses to just the ONE matching board, shown full. ══ */}

            {/* ── BOARD 0 — THE GOOD LIFE (the doing room) ──────────────────── */}
            <Clipboard key="cb0" title="The good life" sub="WHAT DO YOU HAVE TIME FOR · PERMISSION & SMALL JOYS" accent={gold} flower="marigold" idx="cb-goodlife" titleColor={OXBLOOD}>
              <BoardBody h={900}>
                {/* position:relative → the FaceOverlay (piece C) covers exactly this card face */}
                <div style={{ position: "relative", height: "100%", minHeight: 0 }}>
                  <StackedShelves
                    top={
                      // TRUE REVERT (Halli, 2026-07-18) to the genuine pre-restructure state
                      // (commit 4f409b5, before the piece-D grid AND the piece-C prompt-card):
                      // the picker renders INLINE — three time-of-day chips + a real filtered
                      // list of content — filling the shelf, no empty placeholder card.
                      <PeekShelf label="What do you have time for?" accent={gold}>
                        {/* an interactive picker — kept as a real lens (a cover-card can't pick) */}
                        <Panel key="picker" label="Pick by the time you have" Icon={Clock} accent={gold}><TimePickerLens pickFor={pickFor} isSaved={isSaved} onSave={toggleSave} onOpen={openItem} onTry={saveTryThis} /></Panel>
                      </PeekShelf>
                    }
                    bottom={
                      // piece E — a permission/joy card opens IN-BOARD (FaceOverlay) into the
                      // fuller slip (slip big · why-it's-good · one doable thing), not the
                      // full-screen consume view. The CHOOSE surface, per §6.7.7.
                      <PeekShelf label="Permission & small joys" accent={plum}>
                        {[...ritualCards, ...permissionCards].map((it) => <CoverCard key={it.id} item={it} compact onOpen={() => setGLFace({ slip: it })} />)}
                      </PeekShelf>
                    } />
                  {/* piece E — a tapped permission/joy slip opens IN-BOARD in this FaceOverlay. */}
                  {(() => {
                    const slip = gLFace && typeof gLFace === "object" ? gLFace.slip : null;
                    return (
                      <FaceOverlay open={!!slip} onClose={() => setGLFace(null)}
                        accent={slip && slip.type === "quote" ? plum : gold}
                        title={slip && slip.type === "quote" ? "Permission" : "A small joy"}
                        sub="The slip · why it's good · one doable thing">
                        {slip && <PermissionSlipLens item={slip} done={!!gLDone[slip.id]} onDo={glTick} presentation={selectedPresentation} />}
                      </FaceOverlay>
                    );
                  })()}
                </div>
              </BoardBody>
            </Clipboard>

            {/* ── BOARD 1 — READ ────────────────────────────────────────────── */}
            <Clipboard key="cb1" title="Read" sub="ARTICLES & GUIDES · STORIES & FICTION" accent={plum} flower="iris" idx="cb-read" titleColor={OXBLOOD}>
              {/* Track A — BIG cards on the Read board (full-size FloraCovers + titles, no
                  `compact`), led by what she's part-way through. A continue card resumes
                  IN PLACE in one tap; everything else opens its expand. */}
              <BoardBody h={900}>
                <StackedShelves
                  top={
                    <PeekShelf label={continueCards.length ? "Reading now & fresh reads" : "Articles & guides"} accent={plum}>
                      {[...continueCards, ...articleCards].map((it) => (
                        <CoverCard key={it.id} item={it} onOpen={() => (it._continue ? openBook(it._continue) : setExpanded(it))} />
                      ))}
                    </PeekShelf>
                  }
                  bottom={<PeekShelf label="Stories & fiction" accent={crimson}>{storyCards.map((it) => <CoverCard key={it.id} item={it} onOpen={() => setExpanded(it)} />)}</PeekShelf>} />
              </BoardBody>
            </Clipboard>

            {/* ── BOARD 2 — LISTEN & WATCH ──────────────────────────────────── */}
            <Clipboard key="cb2" title="Listen & watch" sub="PODCASTS & SHOWS · WATCH & TRENDING" accent={sage} flower="bluebell" idx="cb-listen" titleColor={OXBLOOD}>
              <BoardBody h={900}>
                <StackedShelves
                  top={<PeekShelf label="Podcasts & shows" accent={sage}>{audioCards.map((it) => <CoverCard key={it.id} item={it} compact onOpen={() => setExpanded(it)} />)}<MoreTile key="more-listen" label="Everything to listen" sub="Every episode + shows to follow, by length." accent={sage} /></PeekShelf>}
                  bottom={<PeekShelf label="Watch & trending" accent={gold}>{videoCards.map((it) => <CoverCard key={it.id} item={it} compact onOpen={() => setExpanded(it)} />)}<MoreTile key="more-watch" label="Everything to watch" sub="Our own contents page — flora covers, filters, no clutter." accent={gold} /></PeekShelf>}
                />
              </BoardBody>
            </Clipboard>

            {/* ── BOARD 3 — BOOKS ───────────────────────────────────────────── */}
            <Clipboard key="cb3" title="Books" sub="YOUR SHELF · FREE CLASSICS" accent={sky} flower="camellia" idx="cb-books" titleColor={OXBLOOD}>
              <BoardBody h={900}>
                <StackedShelves
                  top={<PeekShelf label="Your shelf" accent={sky}>{shelfBookCards.map((it) => <CoverCard key={it.id} item={it} compact onOpen={() => setExpanded(it)} />)}</PeekShelf>}
                  bottom={<PeekShelf label="Free classics" accent={sky}>{classicCards.map((it) => <CoverCard key={it.id} item={it} compact onOpen={() => setExpanded(it)} />)}</PeekShelf>} />
              </BoardBody>
            </Clipboard>

            {/* ── BOARD 4 — STORY & SKY (the two daily rituals) ─────────────── */}
            <Clipboard key="cb4" title="Story & sky" sub="TODAY'S CHAPTER · YOUR SKY" accent={crimson} flower="poppy" idx="cb-story" titleColor={OXBLOOD}>
              <BoardBody h={900}>
                <StackedShelves
                  top={<PeekShelf label="Today's chapter" accent={crimson}>{dailyStoryCards.map((it) => <CoverCard key={it.id} item={it} compact onOpen={() => setExpanded(it)} />)}</PeekShelf>}
                  bottom={
                    <PeekShelf label="Your sky" accent={sky}>
                      {horoscopeCards.map((it) => <CoverCard key={it.id} item={it} compact onOpen={() => setExpanded(it)} />)}
                      {/* the sky diary stays a real WRITE surface — a cover-card can't hold a composer */}
                      <Panel key="diary" label="Sky diary" Icon={Feather} accent={sky}><SkyDiaryLens notes={skyNotes} onNote={addSkyNote} /></Panel>
                    </PeekShelf>
                  } />
              </BoardBody>
            </Clipboard>

            {/* ── BOARD 5 — YOURS ───────────────────────────────────────────── */}
            <Clipboard key="cb5" title="Yours" sub="SAVED · FOR YOUR PHASE" accent={gold} flower="daisy" idx="cb-yours" titleColor={OXBLOOD}>
              <BoardBody h={900}>
                <StackedShelves
                  top={
                    // collections-ready: the label breaks the saves into their auto-shelves
                    <PeekShelf label={savedCards.length ? `Saved · ${savedSummary}` : "Saved"} accent={gold}>
                      {savedCards.length ? savedCards.map((it) => <CoverCard key={it.id} item={it} compact onOpen={() => setExpanded(it)} />)
                        : <Panel key="nosaved" label="Saved" Icon={Bookmark} accent={gold}><EmptyLine>Nothing saved yet — tap the heart on any read and it waits for you here.</EmptyLine></Panel>}
                    </PeekShelf>
                  }
                  bottom={
                    // real phase name when we have genuinely phase-tagged picks for her
                    <PeekShelf label={phaseCards.length && phaseKey ? `For your ${phaseLabel(phaseKey).toLowerCase()} week` : "For your phase"} accent={sage}>
                      {phaseCards.length ? phaseCards.map((it) => <CoverCard key={it.id} item={it} compact onOpen={() => setExpanded(it)} />)
                        : <Panel key="nophase" label="For your phase" Icon={Heart} accent={sage}><EmptyLine>Phase-tuned reads land here as they're tagged — for now, your For-you deck already leans into your week.</EmptyLine></Panel>}
                    </PeekShelf>
                  } />
              </BoardBody>
            </Clipboard>

        </FocusableBoards>
        )}

        {/* ══ FOCUS SURFACE (slider-free) ══
             When `layout` is set: the landing = a slider-free "For you today" deck; tapping a chip
             focuses the page onto that section. Each section is growing its OWN complete bespoke
             surface (pulls everything, no button-gating). SKY is the reference implementation — it
             renders the full rich horoscope (all 15 Track-R sections) INLINE, not the old button-gated
             reader. Sections without a bespoke surface yet fall back to the generic slider-free layout. */}
        {layout && (() => {
          const sec = focus ? focusSection : null;
          // BESPOKE section surfaces (§19). Each pulls everything for its section, in the new design.
          if (sec === "sky") {
            return <div className={livingDemo ? "fw-living-content" : undefined} style={{ marginTop: 18 }}><LazyTool name="sky" loader={loadSkyFocus} close={() => selectRoom("read")} focusedPreview={focusedPreview} calmLayout={calmLayout} onNavigate={navigate} routeActive={routeActive} arrivalPathname={skyArrival.pathname} arrivalSearch={skyArrival.search} key={`${roomRevision}:${exactSkySource(skyArrival.search)}`} presentMoon={moonToday} onReadingState={acceptSkyReading} contentRoute={contentRoute} cycleContext={["marginalia","reading-room","sky-worlds"].includes(artDirection) ? {phase:phaseKey,day:cycleDay,len:profile?.cycle_avg_length || 28} : undefined} artDirection={artDirection} dailyLessons={dailySkyLessons} direction={worldDirection} userProfile={profile} celestial={celestialSky} continuous={continuousSky} portalChart={previewActions} actionRequest={previewActions ? skyActionRequest : undefined} onActionState={previewActions ? setSkyActionState : undefined} onActionHandled={previewActions ? setSkyActionRequest : undefined} /></div>;
          }
          if (sec === "story" || sec === "books") return <div className={artDirection === "sky-worlds" ? "fw-living-content fw-reading-room" : livingDemo ? "fw-living-content" : undefined} style={{ marginTop: 18 }}><LazyTool name="books" loader={loadBooksStoryFocus} close={() => selectRoom("read")} calmLayout={calmLayout} artDirection={artDirection === "sky-worlds" ? "reading-room" : artDirection} chapters={chapters} story={story} pick={storyPick} onRead={(i) => { setReaderStart(i); setReaderOpen(true); }}
            userId={user?.id} onSchedule={scheduleReading} onCorner={(b) => navigate(createPageUrl(`Community?club=${dailyReadClubKey(b.gutenberg_id)}&title=${encodeURIComponent(b.title || "")}${calmLayout ? "&appearance=calm" : ""}`))}
            onClub={href => {
              if (returnToMain && routePathname === contentRoute) {
                launcherReturn.current = { source: routePathname, destination: "/BookReader", ownerId: user?.id, button: document.activeElement };
                navigate(href, { state: { lifestyleSource: routePathname } });
              } else navigate(href);
            }}
            continueCards={continueCards} shelfBookCards={shelfBookCards} classicCards={classicCards} onSelectionChange={() => setBookChoicesRevision(value => value + 1)} onChapterDetails={() => setChapterOpen(true)} onBookDetails={setExpanded} onOpenBook={(it) => {
              if (it?._library) {
                const library = document.getElementById("book-library");
                const disclosure = library?.closest("details");
                if (disclosure) disclosure.open = true;
                requestAnimationFrame(() => library?.scrollIntoView({behavior:"smooth"}));
              } else if (it?.id === "daily-chapter") openTodaysChapter();
              else openBook(it._continue || it._raw || it);
            }} lifeStage={profile?.life_stage} /></div>;
          if (sec === "listen") return <div className={selectedPresentation ? "fw-living-content fw-selected-room--listen" : livingDemo ? "fw-living-content" : undefined} style={{ marginTop: 18 }}>{livingDemo && <nav aria-label="Full media directories" style={{display:"flex",justifyContent:"space-between",gap:12,marginBottom:12,fontFamily:UI,fontSize:12}}>{[["listen","All listens & shows"],["watch","All watches"]].map(([mode,label])=><button key={mode} type="button" onClick={event => openMediaDirectory(mode, event.currentTarget)} style={{color:C.ink,minHeight:44,border:0,background:"transparent",textDecoration:"underline",cursor:"pointer",font:"inherit"}}>{label}</button>)}</nav>}{!(selectedPresentation && calmLayout) && <ListenFocus calmLayout={calmLayout} presentation={selectedPresentation} audioCards={audioCards} videoCards={videoCards} onOpen={setExpanded} />}</div>;
          if (sec === "read") return <div className={selectedPresentation ? "fw-living-content fw-selected-room--read" : livingDemo ? "fw-living-content" : undefined} style={{ marginTop: 18 }}><ReadFocus calmLayout={calmLayout} presentation={selectedPresentation} editorialPreview={!returnToMain} visualEdition={selectedPresentation && calmLayout} continueCards={continueCards} articleCards={articleCards} storyCards={storyCards} followedCategories={profile?.followed_categories} phaseWord={phaseKey ? phaseLabel(phaseKey).toLowerCase() : null} onOpen={openReadCard} onDetails={selectedPresentation ? setExpanded : undefined} onBooks={()=>selectRoom("books")} legacyRecovery={legacyRecovery} onRecoverLegacy={recoverLegacy} segment={selectedPresentation && calmLayout ? "rest" : "all"} /></div>;
          if (sec === "good") return goodLifeFirst ? null : renderGoodLife();
          if (sec === "yours") return <div className={selectedPresentation ? "fw-living-content fw-selected-room--yours" : livingDemo ? "fw-living-content" : undefined} style={{ marginTop: 18 }}><YoursFocus calmLayout={calmLayout} editorialPreview={calmLayout} presentation={selectedPresentation} savedCards={savedCards} savedSummary={savedSummary} phaseCards={phaseCards} phaseWord={phaseKey ? phaseLabel(phaseKey).toLowerCase() : null} ownedLoading={keepsLoading || skySavesLoading || profileKeepsLoading} ownedError={!!(keepsError || skySavesError || profileKeepsError)} onRetryOwned={()=>{if(keepsError)setKeepsRevision(value=>value+1);if(skySavesError)retrySkySaves();if(profileKeepsError)retryProfileKeeps();}} onOpen={(it)=>{if(it._keep?._unavailable){setKeepsRevision(n=>n+1);return;}if(it._keep?._href){openYoursSource(it._keep._href);return;}openReadCard(it);}} onDetails={setExpanded} skySavedCount={livingDemo ? skySavedCount : 0} skyKeepsakes={livingDemo ? <SavedSkyLessons userId={user?.id} human={artDirection === "sky-worlds"} direction={worldDirection} previewRoute={contentRoute || (artDirection === "sky-worlds" ? "/SkyWorldsDemo" : artDirection === "reading-room" ? "/LivingReadingRoomDemo" : artDirection === "marginalia" ? "/LivingAtelierDemo" : undefined)} ownedState={{rows:keptSkyLessons,error:skySavesError,loading:skySavesLoading,retry:retrySkySaves}} compactEmpty={calmLayout}/> : null} /></div>;
          // every section is bespoke — the generic slider-free layout is only ever the LANDING deck
          return <div style={{ marginTop: 22 }}><FocusLayout layout={layout} groups={landingGroups} clean={clean} presentation={selectedPresentation} onConsume={(it) => it.id === "story-today" || it.id === "daily-chapter" ? openTodaysChapter() : it.forYouSection === "Your sky" ? selectRoom("sky") : it._continue || it._raw ? openReadCard(it) : setExpanded(it)} /></div>;
        })()}

        {/* the good-life permission slip opens IN-PLACE (the FocusLayout path has no board FaceOverlay) */}
        {layout && (() => {
          const slip = gLFace && typeof gLFace === "object" ? gLFace.slip : null;
          return (
            <FaceOverlay open={!!slip} onClose={() => setGLFace(null)} topInset={selectedPresentation ? 64 : 0}
              accent={slip && slip.type === "quote" ? plum : gold}
              title={slip && slip.type === "quote" ? "Permission" : "A small joy"}
              sub="The slip · why it's good · one doable thing">
              {slip && <PermissionSlipLens item={slip} done={!!gLDone[slip.id]} onDo={glTick} presentation={selectedPresentation} />}
            </FaceOverlay>
          );
        })()}

        {/* HANDY RIGHT NOW — a compact row of one-line jumps into the boards + the two overlays.
            Every chip is a REAL jump (no dead labels); spans the whole-life spread, not just
            reading — story, a small joy, listen/watch, your sky, your saved. Mirrors Nutrition's
            "Handy right now" via the shared QuickRow. */}
        {!focusedPreview && <div style={{ marginTop: 22 }}>
          <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 18, fontWeight: 600, color: clean ? C.ink : OXBLOOD, margin: "0 2px 9px" }}>Handy right now</div>
          <QuickRow items={[
            { Icon: Feather, cw: "crimson", label: "Today's chapter", onClick: openTodaysChapter },
            { Icon: Clock, cw: "gold", label: "What've you got time for?", onClick: () => jumpTo(0) },
            { Icon: BookOpen, cw: "plum", label: "Something to read", onClick: () => jumpTo(1) },
            { Icon: Headphones, cw: "sage", label: "Listen & watch", onClick: () => jumpTo(2) },
            { Icon: Moon, cw: "sky", label: "Your sky tonight", onClick: () => livingDemo ? (selectRoom("sky",undefined,true),setSkyActionRequest({type:"reading"})) : setSkyOpen(true) },
            { Icon: Sparkles, cw: "blush", label: "The Mirror", onClick: () => navigate(createPageUrl("Mirror")) },
            { Icon: Sun, cw: "sage", label: "Move", onClick: () => navigate(createPageUrl("Move")) },
            { Icon: Heart, cw: "crimson", label: "Kindred", onClick: () => navigate(createPageUrl("Kindred")) },
            { Icon: Compass, cw: "sky", label: "Curious", onClick: () => navigate(createPageUrl("Curious")) },
            { Icon: Sparkles, cw: "gold", label: "Delight", onClick: () => navigate(createPageUrl("Delight")) },
            { Icon: Coffee, cw: "gold", label: "Nest", onClick: () => navigate(createPageUrl("Nest")) },
            { Icon: Moon, cw: "lavender", label: "Tonight", onClick: () => navigate(createPageUrl("Tonight")) },
            { Icon: Sprout, cw: "plum", label: "Becoming", onClick: () => navigate(createPageUrl("Becoming")) },
            { Icon: Leaf, cw: "sage", label: "Outside", onClick: () => navigate(createPageUrl("Outside")) },
            { Icon: Feather, cw: "blush", label: "Make", onClick: () => navigate(createPageUrl("Make")) },
            { Icon: Coins, cw: "sage", label: "Money", onClick: () => navigate(createPageUrl("Money")) },
            { Icon: Bookmark, cw: "plum", label: "Your saved", onClick: () => jumpTo(5) },
          ]} />
        </div>}

        <div style={{ display: "grid", placeItems: "center", margin: "18px 0 0" }}><Pollinator kind="butterfly" size={36} color={cwOf(ph.cw).petal} color2={cwOf(ph.cw).tip} pattern="bands" animate idx="elite-close" /></div>
        <p style={{ textAlign: "center", fontFamily: SERIF, fontStyle: "italic", fontSize: 15, color: clean ? C.faint : T.muted, margin: "6px auto 0", maxWidth: 300, lineHeight: 1.55 }}>A little to read, a little to feel — whenever the moment's yours.</p>
      </div>

      {jumpOpen && (focusedPreview
        ? <LifestyleRoomPicker active={routeActive} boards={heroCards} onClose={() => { setJumpOpen(false); queueMicrotask(() => jumpReturnRef.current?.focus({preventScroll:true})); }} onJump={index => {setJumpOpen(false);selectRoom(heroCards[index].id,index);window.scrollTo?.({top:0,behavior:"smooth"});}} />
        : <JumpSheet boards={selectedPresentation ? heroCards.map(card => ({t:card.label,sub:card.line})) : BOARDS} onClose={() => setJumpOpen(false)} onJump={selectedPresentation ? index => {setJumpOpen(false);selectRoom(heroCards[index].id,index);window.scrollTo?.({top:0,behavior:"smooth"});} : jumpTo} />)}
      {calOpen && <LazyTool name="calendar" loader={loadCalendarOverlay} user={user} profile={profile}
        close={() => setCalOpen(false)} onClose={() => setCalOpen(false)} />}
      {/* tap-to-expand — the shared card language's full-screen detail (§6.7.7).
          Save is CONTROLLED → real persistence + the feed's learning loop. */}
      {expanded && <ExpandDetailCard item={expanded} active={routeActive} presentation={focusedPreview ? "focused" : selectedPresentation} room={expanded.__goodIdeas ? "good-ideas" : focusedPreview && focusSection !== "sky" ? focusSection === "read" ? "read-ideas" : focusSection : undefined} onClose={() => setExpanded(null)} saved={isCardSaved(expanded)} onSave={onCardSave} ownerId={user?.id} />}
      {focusedRaw && <ExpandDetailCard item={{...rowCard(focusedRaw,CARD_TYPE_OF(focusedRaw)),...(focusedRaw.release_href && !returnToMain ? {kind:"Published original"} : focusedRaw.editorial_local && !returnToMain ? {kind:`${focusSection === "read" ? "Read" : "Ideas draft"} · ${/STORY|FICTION/i.test(String(focusedRaw.content_type || "")) ? "Fiction" : /NEWS/i.test(String(focusedRaw.content_type || "")) ? "News" : /GUIDE/i.test(String(focusedRaw.content_type || "")) ? "Guide" : "Essay"}${focusSection === "read" ? "" : " · unreviewed"}`} : goodLifeFirst && /^FEMWELL_AI/i.test(String(focusedRaw.provider || "")) ? {kind:/FICTION|STORY/.test(String(focusedRaw.content_type || "")) ? "Generated fiction · archive" : "Archive · source review pending"} : {})}} active={routeActive} presentation="focused" room={goodLifeFirst && focusedRaw.release_href ? "read-ideas" : goodLifeFirst ? "good-ideas" : focusedPreview && focusSection !== "sky" ? focusSection === "read" ? "read-ideas" : focusSection : undefined} onClose={()=>{ const readPlace = focusedRaw.provider === "FEMWELL_EDITORIAL" && focusSection === "read"; setFocusedRaw(null); if (readPlace) loadContinue(); restoreReadingOrigin(); }} saved={isSaved(focusedRaw.id)} onSave={onCardSave} ownerId={user?.id}/>}
      {roomsOpen && <FocusedLifestyleRooms initialRoom={roomArrival.get("room")} initialTopic={roomArrival.get("topic")} initialReturn={routeState?.goodLifeRestore} active={routeActive} onClose={()=>{
        setRoomsOpen(false);
        const url = new URL(window.location.href);
        if (url.pathname === routePathname && url.searchParams.has("room")) {
          url.searchParams.delete("room");
          url.searchParams.delete("topic");
          const state = window.history.state;
          window.history.replaceState({ ...state, usr: { ...state?.usr, goodLifeRestore: null } }, "", url);
        }
      }} onNavigate={navigate} onFullRoom={openFullRoom} user={user} profile={profile} phaseKey={phaseKey} editorialPreview={calmLayout && !returnToMain} visualEdition={calmLayout && !!selectedPresentation} shellItems={items} horoscope={horoscope} toCard={(raw)=>rowCard(raw,CARD_TYPE_OF(raw))} isSaved={isCardSaved} onSave={onCardSave} onStory={openTodaysChapter} onSky={()=>setReadingOpen(true)}/>}
      {/* These sheets' buttons used to be no-ops that just closed — a button that lies is worse
          than no button. Each now does the real thing. */}
      {chapterOpen && (
        <ChapterSheet
          story={story}
          pick={storyPick}
          nextPick={storyNext}
          readSoFar={storyReadCount}
          focusedPreview={focusedPreview}
          active={routeActive}
          onImmersive={() => { setChapterOpen(false); setReaderStart(storyPick?.index ?? 0); setReaderOpen(true); }}
          onClose={() => setChapterOpen(false)}
          onMarkRead={() => {
            if (!story?.id) return;
            markChapterRead(story?.id, user?.id);
            const chapterKept = isChapterRead(story.id, user?.id);
            const gardenKept = chapterKept && recordProgress(story.id, story.day_number ?? 0, user?.id);
            if (!chapterKept || !gardenKept) { flash("Couldn't keep that reading on this device. Try again."); return; }
            flash("Marked as read — it counts in your garden");
            setChapterOpen(false);
          }}
          onReflect={() => { setChapterOpen(false); navigate(createPageUrl("Journal")); }}
        />
      )}
      {/* THE SKY (component #6) — the REAL horoscope reader, mounted at last. It carries the
          triad, today's weather, the cycle-moon dial, the sky diary, ask-the-sky, quiet mode,
          the science footer AND the birth-chart onboarding (BirthDataSheet) — which was
          unreachable while this was dark, so no new user could set up a chart at all.
          Opening Sky loads saved readings. A new reading requires an explicit request. */}
      {visiblePlan && <LifestylePlanSheet key={user?.id} active={routeActive} ownerId={user?.id} request={visiblePlan} onFinish={finishPlan}/>}
      {skyOpen && (
        <div style={{ position: "fixed", inset: 0, zIndex: 1200, ...CLEAN_BG, overflowY: "auto" }}>
          <div style={{ position: "sticky", top: 0, zIndex: 3, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 14px", background: `linear-gradient(180deg, ${C.ground}, ${C.ground}00)` }}>
            <button onClick={() => setSkyOpen(false)} aria-label="Back" className="fw-elite-press"
              style={{ width: 40, height: 40, borderRadius: 999, background: C.surface, border: `1px solid ${C.hair}`, color: C.ink, display: "grid", placeItems: "center", cursor: "pointer" }}>
              <ChevronLeft size={19} />
            </button>
            <button onClick={() => { flash(recordProgress("your-sky", 0, user?.id) ? "Marked as read — it counts in your garden" : "Couldn't keep that reading on this device. Try again."); }}
              className="fw-elite-press" style={{ ...focusPill(cwOf("sky").petal), flex: "0 0 auto", padding: "10px 14px" }}>
              <Check size={15} /> Mark as read
            </button>
          </div>
          {/* §19: the cream SkyFocus (NOT the old dark HoroscopeTab) — zero paths to the old design. */}
          <div style={{ maxWidth: 430, margin: "0 auto", padding: "2px 16px 44px" }}>
            <LazyTool name="sky" loader={loadSkyFocus} close={() => setSkyOpen(false)} userProfile={profile} />
          </div>
        </div>
      )}
      {/* the REAL immersive reader (component #5) — the finished series, straight through.
          Opens AT today's gated chapter; position/bookmarks persist; reaching a chapter marks
          it read AND records progress (the same Garden signal as "Mark as read"). */}
      {readerOpen && (
        <div style={{ position: "fixed", inset: 0, zIndex: 1200, ...(focusedPreview ? CLEAN_BG : PAPER_BG) }}>
          <LazyTool name="reader" loader={loadReader} close={leaveStory}
            ownerId={user?.id}
            active={routeActive}
            seriesKey={storyPick?.seriesKey || DAILY_STORY_SERIES}
            bookId={`daily_${storyPick?.seriesKey || DAILY_STORY_SERIES}`}
            goToChapter={readerStart ?? (storyPick?.index ?? 0)}
            cleanPreview={focusedPreview} defaultImmersive
            onExit={leaveStory}
            onChapterReached={calmLayout ? undefined : recordStoryCompletion}
            onChapterFinished={calmLayout ? recordStoryCompletion : undefined}
          />
        </div>
      )}
      {/* #4 — a FemWell fiction book opens IN PLACE at our reader standard (ReadingColumn:
          cream paper, oxblood, flora, proper measure) — no navigation to a slow route. Same
          immersive DailyStoryReader as the daily story, fed the book's own chapters. */}
      {storyUnavailable && <FocusedLifestyleSheet title="Chapter unavailable" eyebrow="Daily Story" room="books" active={routeActive} onClose={leaveStory}>
        <p>This chapter couldn’t open. Check the available chapters in Books.</p>
      </FocusedLifestyleSheet>}
      {bookReader && (() => {
        const chs = buildBookChapters(bookReader);
        return (
          <div style={{ position: "fixed", inset: 0, zIndex: 1200, ...(focusedPreview ? CLEAN_BG : PAPER_BG) }}>
            <LazyTool name="reader" loader={loadReader} close={() => { setBookReader(null); restoreReadingOrigin(); }} ownerId={user?.id} active={routeActive} source={{ kind: "book", items: chs, currentIndex: 0 }} totalCount={chs.length}
              cleanPreview={focusedPreview} defaultImmersive onExit={() => { setBookReader(null); loadContinue(); restoreReadingOrigin(); }} bookId={bookReader.id} />
          </div>
        );
      })()}
      {readingOpen && (
        <ReadingSheet
          reading={horoscope} phaseKey={phaseKey} focusedPreview={focusedPreview} active={routeActive && !visiblePlan}
          onClose={() => setReadingOpen(false)}
          onSaveReading={async () => { if(focusedPreview){if(!horoscope?.id)return;const saved=await startPlan({title:horoscope.headline || "Your sky reading",source:"sky",ref:`sky-reading:${horoscope.id}`});if(saved)setReadingOpen(false);return;}if(selectedPresentation){if(!horoscope?.id){flash("That reading isn’t available to plan yet.");return;}startPlan({title:horoscope.headline || "Your sky reading",source:"sky",ref:`sky-reading:${horoscope.id}`});}else savePlannerDay(horoscope?.headline || "Tonight's reading");setReadingOpen(false); }}
          onSkyDiary={() => { setReadingOpen(false); if(selectedPresentation){selectRoom("sky");setSkyActionRequest({type:"diary"});}else {setSkyOpen(true);} }}
        />
      )}
      {toast && <div className="fw-elite-in" style={{ position: "fixed", left: "50%", bottom: "calc(110px + env(safe-area-inset-bottom))", transform: "translateX(-50%)", zIndex: 9999, background: T.ink, color: T.paperHi, fontFamily: UI, fontSize: 13, fontWeight: 600, padding: "10px 16px", borderRadius: 999, boxShadow: "0 4px 16px rgba(11,8,5,0.3)" }}>{toast}</div>}
    </div>
    </>
  );
}

// ── shared lens primitives ───────────────────────────────────────────────────
const ICON_OF = { article: BookOpen, story: Feather, book: Book, video: Film, audio: Headphones, guide: Compass };

// a per-type content row — accent-rim sub-card, deep-links the exact item; optional save heart
function ContentRow({ Icon, accent, title, meta, cta = "Open", saved, onSave, onOpen }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, ...subCard(accent), padding: "9px 11px" }}>
      <Icon size={16} color={accent} style={{ flexShrink: 0 }} />
      <button onClick={onOpen} className="fw-elite-press" style={{ flex: 1, minWidth: 0, textAlign: "left", background: "transparent", border: "none", cursor: "pointer", padding: 0 }}>
        <span style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: T.ink, display: "block", lineHeight: 1.25, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</span>
        {meta && <span style={{ fontFamily: UI, fontSize: 12, color: T.muted, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{meta}</span>}
      </button>
      {onSave ? (
        <button onClick={onSave} aria-label={saved ? "Remove from saved" : "Save"} className="fw-elite-press" style={{ background: "transparent", border: "none", cursor: "pointer", color: saved ? cwOf("crimson").petal : T.muted, flexShrink: 0 }}><Heart size={16} fill={saved ? cwOf("crimson").petal : "none"} /></button>
      ) : (
        <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: accent, flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 2 }}>{cta} <ChevronRight size={13} /></span>
      )}
    </div>
  );
}
function EmptyLine({ children }) {
  return <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14.5, color: T.muted, margin: "2px 0 10px", lineHeight: 1.45 }}>{children}</p>;
}

// ── For you ──────────────────────────────────────────────────────────────────
function ForYouLens({ pick, more, isSaved, onSave, onOpen }) {
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <Eyebrow color={cwOf("crimson").petal}>Editor's pick</Eyebrow>
      {pick ? (
        <button onClick={() => onOpen(pick)} className="fw-elite-press" style={{ width: "100%", textAlign: "left", margin: "8px 0 14px", padding: 0, background: "transparent", border: "none", cursor: "pointer" }}>
          <div style={{ ...subCard(cwOf("crimson").petal), background: `${cwOf("crimson").petal}0D` }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}><Feather size={13} color={cwOf("crimson").petal} /><span style={{ ...lbl, fontSize: 12, color: cwOf("crimson").petal }}>{lfTypeOf(pick)}</span></div>
            <div style={{ fontFamily: SERIF, fontSize: 18, fontWeight: 600, color: T.ink, lineHeight: 1.25 }}>{pick.title}</div>
            <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14, color: T.muted, marginTop: 3 }}>{stripHtml(pick.why_it_matters || pick.summary || "") || metaOf(pick)}</div>
          </div>
        </button>
      ) : <EmptyLine>Fresh picks land here as they're published — open Read to browse the library.</EmptyLine>}
      <div style={{ ...lbl, marginBottom: 7 }}>More for you today</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {(more || []).map((p) => { const t = lfTypeOf(p); return (
          <ContentRow key={p.id} Icon={ICON_OF[t] || BookOpen} accent={cwOf(t === "video" ? "gold" : t === "audio" ? "sage" : "plum").petal} title={p.title} meta={metaOf(p)} saved={isSaved(p.id)} onSave={() => onSave(p)} onOpen={() => onOpen(p)} />
        ); })}
        {(more || []).length === 0 && <EmptyLine>More reads will appear here through the day.</EmptyLine>}
      </div>
    </div>
  );
}
function SavedLens({ items, onOpen, onUnsave }) {
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>The things you tucked away to come back to.</p>
      {items.length === 0 && <EmptyLine>Nothing saved yet — tap the heart on any read to keep it here.</EmptyLine>}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{items.map((s) => { const t = lfTypeOf(s); return (
        <ContentRow key={s.id} Icon={ICON_OF[t] || BookOpen} accent={cwOf(t === "video" ? "gold" : t === "audio" ? "sage" : t === "book" ? "sky" : "plum").petal} title={s.title} meta={metaOf(s)} saved onSave={() => onUnsave(s)} onOpen={() => onOpen(s)} />
      ); })}</div>
    </div>
  );
}
function TryThisLens({ onDo }) {
  const [done, setDone] = useState({});   // local "saved" ticks (the write persists to PlannerItems)
  const trys = rotateDaily(TRY_THIS, 5);  // a fresh handful each day (Track A)
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>Small, doable, just-for-today. Tap one to keep it — it lands softly in your planner. No streaks, no pressure.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>{trys.map((t, i) => { const c = cwOf(t.cw).petal; const saved = done[i]; return (
        <button key={i} onClick={() => { setDone((d) => ({ ...d, [i]: true })); onDo(t.title); }} className="fw-elite-press" style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", ...subCard(c), padding: "10px 12px", cursor: "pointer" }}>
          <span style={{ width: 28, height: 28, borderRadius: 9, background: saved ? c : `${c}1F`, display: "grid", placeItems: "center", flexShrink: 0 }}>{saved ? <Check size={14} color="#fff" /> : <Wind size={14} color={c} />}</span>
          <span style={{ fontFamily: SERIF, fontSize: 15, color: T.ink, flex: 1 }}>{t.title}</span>
          {saved && <span style={{ fontFamily: UI, fontSize: 11, fontWeight: 700, color: c, flexShrink: 0 }}>Saved</span>}
        </button>
      ); })}</div>
    </div>
  );
}
function PhasePicksLens({ items, phaseKey, isSaved, onSave, onOpen }) {
  // pull a gentle mix tuned to the phase — one of each type when available
  const picks = [items.article?.[1] || items.article?.[0], items.audio?.[0], items.video?.[0]].filter(Boolean).slice(0, 3);
  const label = phaseKey ? `Tuned to your ${phaseLabel(phaseKey).toLowerCase()} week — warmth, rest, and a softer pace.` : "A gentle mix for wherever you are today.";
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>{label}</p>
      {picks.length === 0 && <EmptyLine>Phase-tuned picks appear here as the library fills out.</EmptyLine>}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{picks.map((p) => { const t = lfTypeOf(p); return (
        <ContentRow key={p.id} Icon={ICON_OF[t] || BookOpen} accent={cwOf(t === "video" ? "gold" : t === "audio" ? "sage" : "crimson").petal} title={p.title} meta={metaOf(p)} saved={isSaved(p.id)} onSave={() => onSave(p)} onOpen={() => onOpen(p)} />
      ); })}</div>
    </div>
  );
}

// ── The good life — dopamine-menu picker (bounded, by time; not a feed) ──
// The good-life TOP shelf renders TimePickerLens INLINE (three time-of-day chips + a real
// filtered list). The piece-D grid + the "Choose ›" prompt card were reverted 2026-07-18.

// Permission & small-joy slip — the fuller in-board view (piece E). Opens via the
// FaceOverlay into: the slip BIG (Cormorant, roomy) · "why this is good for you"
// (a real citation where evidence exists, an honest kindness where it doesn't —
// the two are visibly different so no slogan is laundered as science) · ONE doable
// thing that writes to the Planner and ticks + blooms in place, no navigation.
function PermissionSlipLens({ item, done, onDo, presentation }) {
  const isQuote = item.type === "quote";
  const accent = cwOf(isQuote ? "plum" : (item.cw || "gold")).petal;
  const why = item.why || WHY.plain;
  const cited = !!why.cite;
  const evAccent = cwOf(cited ? "sage" : (isQuote ? "plum" : "gold")).petal;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      {/* the slip, big — the whole point */}
      <p style={{ fontFamily: SERIF, fontSize: 25, lineHeight: 1.3, color: OXBLOOD, fontWeight: 600, margin: "2px 0 6px" }}>{item.title}</p>
      {item.body?.[0] && <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 15.5, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 16px" }}>{presentation ? "Try it when you fancy it. Pick a time if you'd like it in your day." : item.body[0]}</p>}

      {/* why this is good for you — cited (real evidence) OR an honest kindness */}
      <div style={{ ...subCard(evAccent), background: `${evAccent}0D`, padding: "12px 13px", marginBottom: 16 }}>
        <div style={{ ...lbl, marginBottom: 6, color: evAccent }}>{cited ? "Why this is good for you" : "A kindness, not a claim"}</div>
        <p style={{ fontFamily: SERIF, fontSize: 15.5, color: T.ink, lineHeight: 1.5, margin: 0 }}>{cited ? why.cite.finding : why.kindness}</p>
        {cited && <p style={{ fontFamily: UI, fontSize: 11.5, color: T.muted, margin: "7px 0 0", fontStyle: "italic" }}>{why.cite.source}</p>}
      </div>

      {/* one doable thing — writes for real, ticks + blooms, no navigation */}
      {item.doable && (
        <button onClick={() => { if (!done) onDo(item.id, item.doable.title, item.doable.kind); }} disabled={done} className="fw-elite-press"
          style={{ width: "100%", padding: "12px", borderRadius: 13, border: "none", cursor: done ? "default" : "pointer",
            background: done ? `${accent}1A` : accent, color: done ? accent : "#fff", fontFamily: UI, fontSize: 14, fontWeight: 700,
            display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
          {done ? <><Check size={16} /> In your planner</> : <><Star size={15} /> {presentation ? "Plan a time" : item.doable.label}</>}
        </button>
      )}
      {done && <div style={{ display: "grid", placeItems: "center", marginTop: 10 }}><Pollinator kind="butterfly" size={28} color={accent} color2={cwOf("gold").petal} pattern="bands" animate idx={`slipbloom-${item.id}`} /></div>}
    </div>
  );
}
function TimePickerLens({ pickFor, isSaved, onSave, onOpen, onTry, presentation, initialBand, calmLayout = false, ideasEdition = false }) {
  const [band, setBand] = useState(() => TIME_BANDS.find(option => option.key === initialBand) || TIME_BANDS[0]);
  const [teaStarted, setTeaStarted] = useState(false);
  const teaGuidanceRef = useRef(null);
  useEffect(() => { if (teaStarted) teaGuidanceRef.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" }); }, [teaStarted]);
  const picks = pickFor(band.key);
  const read = picks.read, listen = picks.listen;
  const makeTitle = ideasEdition && band.key === "fifteen" ? "Tea, properly" : band.make.title;
  const makeGuidance = {
    few: "Look up, or out of a window. Let your eyes settle on one colour or movement for a breath. That's enough.",
    fifteen: "Put the kettle on. Choose a mug you like. Sit down for the first few mouthfuls and let the phone wait until the cup is empty.",
    evening: "Choose the hour you can keep. Set out a book, music or nothing at all. You don't need to finish anything.",
  }[band.key];
  const readArchive = read && /^FEMWELL_AI/i.test(String(read.provider || ""))
    ? /FICTION|STORY/.test(String(read.content_type || "")) ? "GENERATED FICTION · ARCHIVE" : "ARCHIVE · SOURCE REVIEW PENDING"
    : read && isStaleNews(read) ? "NEWS ARCHIVE · DATE CHECK PENDING" : null;
  const readTime = read && durLabel(read);
  const openTimeRead = () => onOpen(read.release_href
    ? { ...read, release_href: `${read.release_href}&from=ideas-good&band=${band.key}` }
    : read);
  return (
    <div className={ideasEdition ? "fw-calm-time-lens fw-good-time-lens" : calmLayout ? "fw-calm-time-lens" : undefined} style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      {!calmLayout && <p style={{ fontFamily: SERIF, fontSize: 16, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 10px" }}>{presentation ? "A read, a listen, or a little doing." : "Pick by the time you have — a small, chosen handful, never an endless scroll."}</p>}
      <div className={ideasEdition ? "fw-good-time-bands" : undefined} style={ideasEdition ? undefined : { display: "flex", gap: 6, marginBottom: 12 }}>{TIME_BANDS.map((b) => { const c = cwOf(b.cw).petal; const on = b.key === band.key; return (
        <button key={b.key} onClick={() => { setBand(b); setTeaStarted(false); }} aria-pressed={on} className={ideasEdition ? "fw-elite-press fw-good-time-band" : "fw-elite-press"} style={ideasEdition ? {"--band-color":c} : { flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3, padding: "9px 4px", borderRadius: 12, cursor: "pointer", background: on ? c : `${c}12`, border: `1px solid ${on ? c : c + "55"}` }}>
          <b.Icon size={16} color={ideasEdition ? undefined : on ? (presentation === "folio" ? T.ink : "#fff") : c} />
          <span style={ideasEdition ? undefined : { fontFamily: UI, fontSize: calmLayout ? 14 : 11.5, fontWeight: 700, color: on ? (presentation === "folio" ? T.ink : "#fff") : T.inkSoft, textAlign: "center", lineHeight: 1.3 }}>{b.label}</span>
        </button>
      ); })}</div>
      {!ideasEdition && <div style={{ ...lbl, marginBottom: 6 }}>{`For ${band.label.toLowerCase()}`}</div>}
      <div className={ideasEdition ? "fw-good-time-results" : undefined} style={ideasEdition ? undefined : { display: "flex", flexDirection: "column", gap: 8 }}>
        {read ? ideasEdition ? <div className="fw-good-read-choice">
          <p className="fw-good-choice-kicker">READ{readTime ? ` · ${readTime}` : ""}{read.release_href ? " · PUBLISHED" : read.editorial_local ? " · IDEAS DRAFT" : readArchive ? ` · ${readArchive}` : ""}</p>
          <button type="button" className="fw-good-read-open" onClick={openTimeRead}><span>{read.title}</span><ChevronRight size={22} aria-hidden="true"/></button>
          {(read.summary || read.why_it_matters) && <p className="fw-good-read-hook">{stripHtml(read.summary || read.why_it_matters)}</p>}
          {!read.editorial_local && <button type="button" className="fw-good-save" aria-pressed={isSaved(read.id)} onClick={()=>onSave(read)}><Bookmark size={15} aria-hidden="true"/>{isSaved(read.id) ? "Saved" : "Save for later"}</button>}
        </div> : <ContentRow Icon={lfTypeOf(read) === "story" ? Feather : BookOpen} accent={cwOf("plum").petal} title={read.title} meta={read.release_href ? "Published original" : read.editorial_local ? "Ideas draft · about 3 min" : `Read · ${metaOf(read)}`} saved={isSaved(read.id)} onSave={read.editorial_local ? undefined : () => onSave(read)} onOpen={() => onOpen(read)} cta="Read" /> : !calmLayout && <EmptyLine>{presentation ? "No read fits this time. Try another moment." : "A read lands here as the library fills out."}</EmptyLine>}
        {listen ? (
          // A listen PLAYS IN PLACE here — the last reachable surface that used to route to
          // /LifestyleDetail. Title line for context + the real inline player (LifestyleMedia:
          // VIDEO → autoplay iframe, PODCAST/CLIP → real <audio>), one tap on the face.
          <div className={ideasEdition ? "fw-good-listen-choice" : undefined}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontFamily: UI, fontSize: 11.5, fontWeight: 700, color: cwOf("sage").petal, margin: "0 0 5px" }}>
              {lfTypeOf(listen) === "video" ? <Film size={13} /> : <Headphones size={13} />}
              <span style={{ color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{listen.title}</span>
              <span style={{ color: T.muted, fontWeight: 600, flexShrink: 0 }}>· {durLabel(listen) || metaOf(listen)}</span>
            </div>
            <>{presentation && listen.audio_url ? <FloraAudio item={listen} src={listen.audio_url} label={listen.title} accent={cwOf("sage").petal} initialDuration={Number(listen.duration_seconds)||0}/> : <LifestyleMedia item={listen} accent={cwOf("sage").petal} />}</>
          </div>
        ) : !calmLayout && <EmptyLine>{presentation ? "No listen fits this time. Try another moment." : "A listen lands here as podcasts are added."}</EmptyLine>}
        {calmLayout && !read && !listen && <p className="fw-calm-time-empty">No short read or listen to recommend here yet. The little doing is ready.</p>}
        {/* the make / awe prompt — saves as a soft intention */}
        {ideasEdition ? <div className="fw-good-do-choice">
          <p className="fw-good-choice-kicker">A LITTLE DOING{band.key === "fifteen" ? " · ABOUT TEN MINUTES" : ""}</p>
          <button type="button" className="fw-good-do-open" onClick={()=>setTeaStarted(value=>!value)} aria-expanded={teaStarted}><span>{makeTitle}</span><small>{teaStarted ? "Close" : "Try now"}<ChevronRight size={16} aria-hidden="true"/></small></button>
          <p>{band.key === "fifteen" ? "Kettle on. Phone down." : band.make.line}</p>
          {teaStarted && <div ref={teaGuidanceRef} role="region" aria-label={makeTitle} className="fw-good-do-guidance"><p>{makeGuidance}</p></div>}
          <button type="button" className="fw-good-do-plan" onClick={()=>onTry(band.make.title)}>Plan this for later <ChevronRight size={14} aria-hidden="true"/></button>
        </div> : <button onClick={() => onTry(band.make.title)} className={calmLayout ? "fw-elite-press fw-calm-make" : "fw-elite-press"} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", ...subCard(cwOf("gold").petal), ...(calmLayout ? {background:"#fff",border:"1px solid #dfcfab",borderRadius:16,boxShadow:"none"} : {}), padding: "10px 12px", cursor: "pointer" }}>
          <span style={{ width: 28, height: 28, borderRadius: 9, background: `${cwOf("gold").petal}1F`, display: "grid", placeItems: "center", flexShrink: 0 }}><Sparkles size={14} color={cwOf("gold").petal} /></span>
          <span style={{ flex: 1, minWidth: 0 }}><span style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: T.ink, display: "block", lineHeight: 1.2 }}>{band.make.title}</span><span style={{ fontFamily: UI, fontSize: 12, color: T.muted }}>{band.make.line}</span></span>
        </button>}
      </div>
    </div>
  );
}
function PermissionLens({ phaseKey, onQuietHour }) {
  const slips = [
    ...rotateDaily(PERMISSION_SLIPS, 2),
    phaseKey ? `Your ${phaseLabel(phaseKey).toLowerCase()} week asks for a gentler pace. That's not falling behind.` : "A gentler pace today isn't falling behind.",
  ];
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>Permission slips, not to-do lists. No streaks here — leisure is the point, guilt isn't invited.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{slips.map((s, i) => (
        <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 8, ...subCard(cwOf("plum").petal), background: `${cwOf("plum").petal}0D`, padding: "10px 12px" }}>
          <Heart size={14} color={cwOf("plum").petal} style={{ flexShrink: 0, marginTop: 3 }} fill={cwOf("plum").petal} />
          <span style={{ fontFamily: SERIF, fontSize: 15, color: T.ink, lineHeight: 1.45 }}>{s}</span>
        </div>
      ))}</div>
      <div style={{ marginTop: "auto", paddingTop: 12 }}>
        <button onClick={onQuietHour} className="fw-elite-press" style={{ width: "100%", padding: "11px", borderRadius: 12, background: cwOf("plum").petal, color: "#fff", border: "none", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}><Moon size={15} /> Book a quiet hour</button>
      </div>
    </div>
  );
}

// ── Read ──────────────────────────────────────────────────────────────────────
function ContentListLens({ items, type, cw, intro, isSaved, onSave, onOpen }) {
  const Icon = ICON_OF[type], accent = cwOf(cw).petal;
  const list = (items || []).slice(0, 5);
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>{intro}</p>
      {list.length === 0 && <EmptyLine>New {type === "article" ? "essays" : "stories"} land here as they're published.</EmptyLine>}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{list.map((it) => (
        <ContentRow key={it.id} Icon={Icon} accent={accent} title={it.title} meta={metaOf(it)} saved={isSaved(it.id)} onSave={() => onSave(it)} onOpen={() => onOpen(it)} />
      ))}</div>
    </div>
  );
}
function BooksLens({ books, onOpen, onDaily }) {
  const accent = cwOf("sky").petal;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>Today's chapter, FemWell fiction + free classics — open one into the reader.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{(books || []).map((b, i) => b.__kind === "daily" ? (
        <button key="daily" onClick={onDaily} className="fw-elite-press" style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", ...subCard(cwOf("crimson").petal), background: `${cwOf("crimson").petal}0D`, padding: "9px 11px", cursor: "pointer" }}>
          <Feather size={16} color={cwOf("crimson").petal} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1, minWidth: 0 }}><span style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: T.ink, display: "block", lineHeight: 1.2 }}>Today's chapter</span><span style={{ fontFamily: UI, fontSize: 12, color: T.muted }}>Daily Story · read now</span></span>
          <ChevronRight size={14} color={cwOf("crimson").petal} style={{ flexShrink: 0 }} />
        </button>
      ) : (
        <div key={b.id || i} style={{ display: "flex", alignItems: "center", gap: 10, ...subCard(accent), padding: "9px 11px" }}>
          <Book size={16} color={accent} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1, minWidth: 0 }}><span style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: T.ink, display: "block", lineHeight: 1.2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.title}</span><span style={{ fontFamily: UI, fontSize: 12, color: T.muted }}>{[b.author || b.author_name, b.tag, b.stars ? "★".repeat(b.stars) : null].filter(Boolean).join(" · ")}</span></span>
          <button onClick={() => onOpen(b)} className="fw-elite-press" style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: "#fff", background: accent, border: "none", borderRadius: 999, padding: "5px 12px", cursor: "pointer", flexShrink: 0 }}>Open</button>
        </div>
      ))}</div>
      {(books || []).length === 0 && <EmptyLine>A shelf of good books appears here — today's chapter and free, public-domain reads.</EmptyLine>}
    </div>
  );
}
function GuidesLens({ items, onOpen }) {
  const accent = cwOf("gold").petal;
  const real = (items || []).slice(0, 4);
  const list = real.length ? real : null;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>Short how-tos — practical, never preachy.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {list
          ? list.map((g) => <ContentRow key={g.id} Icon={Compass} accent={accent} title={g.title} meta={metaOf(g)} cta="Read" onOpen={() => onOpen(g)} />)
          : rotateDaily(GUIDES_FALLBACK, 4).map((g, i) => <ContentRow key={i} Icon={Compass} accent={accent} title={g.title} meta={`${g.source} · ${g.why}`} cta="Read" onOpen={() => {}} />)}
      </div>
    </div>
  );
}

// ── Listen ──────────────────────────────────────────────────────────────────
function MediaLens({ items, kind, onOpen }) {
  const Icon = kind === "audio" ? Headphones : Film, accent = cwOf(kind === "audio" ? "sage" : "gold").petal;
  const real = (items || []).slice(0, 4);
  // Videos: the hand-picked set is a LAST RESORT, only when nothing real can play in-card.
  // FIX (2026-07-18): this used a TRUTHY `is_embeddable` gate — but that field is undefined on
  // every live row (the embed-gate never ran), so it wrongly classed EVERY real video as
  // unplayable and always substituted the hand-picked clips. Consistent with rowCard +
  // FloraYouTube: undefined = playable; only an explicit `false` links out.
  const realPlayableVideos = real.filter((r) => String(r.media_type || "").toUpperCase() === "VIDEO" && r.is_embeddable !== false && (r.video_id || r.embed_url));
  const usingCurated = kind === "video" && realPlayableVideos.length === 0;
  const isCurated = (it) => String(it?.id || "").startsWith("lv-");
  const list = kind !== "video" ? real : (usingCurated ? [...LIFESTYLE_VIDEOS.slice(0, 4), ...real] : real);
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>{kind === "audio" ? "Podcasts that play right here — no app-hopping." : "Short watches that play in the card."}</p>
      {usingCurated && <div style={{ ...lbl, marginBottom: 9 }}>Hand-picked to watch</div>}
      {list.length === 0 && <EmptyLine>{kind === "audio" ? "Podcasts" : "Videos"} play in the card as they're added.</EmptyLine>}
      <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>{list.map((it) => (
        <div key={it.id} style={{ ...subCard(accent), padding: "10px 12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <Icon size={15} color={accent} style={{ flexShrink: 0 }} />
            <button onClick={() => isCurated(it) ? window.open(it.content_url, "_blank", "noopener,noreferrer") : onOpen(it)} className="fw-elite-press" style={{ flex: 1, minWidth: 0, textAlign: "left", background: "transparent", border: "none", cursor: "pointer", padding: 0 }}>
              <span style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: T.ink, display: "block", lineHeight: 1.2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.title}</span>
              <span style={{ fontFamily: UI, fontSize: 12, color: T.muted }}>{isCurated(it) ? it.channel_name : metaOf(it)}{durLabel(it) ? ` · ${durLabel(it)}` : ""}</span>
            </button>
          </div>
          {/* REAL inline player (audio <audio> / youtube-nocookie / link-out) by media_type */}
          <LifestyleMedia item={it} accent={accent} />
        </div>
      ))}</div>
    </div>
  );
}
function TikTokLens({ items }) {
  const real = (items || []).slice(0, 4);
  const accent = cwOf("crimson").petal;
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>Short and trending — these open in the app they live in.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
        {real.length
          ? real.map((t) => (
              <div key={t.id}>
                <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 6 }}>
                  <Music2 size={14} color={accent} style={{ flexShrink: 0 }} />
                  <span style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.title}</span>
                </div>
                {/* link-out card (TIKTOK/INSTAGRAM never fake inline — per the plan) */}
                <LifestyleMedia item={t} accent={accent} />
              </div>
            ))
          : TIKTOKS_FALLBACK.map((t, i) => <ContentRow key={i} Icon={Music2} accent={cwOf(t.cw).petal} title={t.title} meta={t.channel} cta="Watch" onOpen={() => {}} />)}
      </div>
    </div>
  );
}
function ExternalLens() {
  // the REAL curated shows (12), rotated daily — retires the 2 hardcoded pods.
  const shows = rotateDaily(EXTERNAL_PODCASTS, 4);
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>Shows worth following — open in your podcast app of choice.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{shows.map((p) => {
        const plat = p.platforms || {};
        const href = plat.spotify || plat.apple || plat.youtube || plat.pocketcasts;
        const note = [plat.apple && "Apple", plat.spotify && "Spotify"].filter(Boolean).join(" · ") || "Listen";
        return (
          <a key={p.id} href={href} target="_blank" rel="noopener noreferrer" style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none", ...subCard(cwOf("sage").petal), padding: "9px 11px" }}>
            <Compass size={16} color={cwOf("sage").petal} style={{ flexShrink: 0 }} />
            <span style={{ flex: 1, minWidth: 0 }}><span style={{ fontFamily: SERIF, fontSize: 15, fontWeight: 600, color: T.ink, display: "block", lineHeight: 1.2 }}>{p.show}</span><span style={{ fontFamily: UI, fontSize: 12, color: T.muted }}>{note}</span></span>
            <ExternalLink size={13} color={T.muted} style={{ flexShrink: 0 }} />
          </a>
        );
      })}</div>
    </div>
  );
}

// ── Story & sky ──────────────────────────────────────────────────────────────
function DailyStoryLens({ story, onRead }) {
  const accent = cwOf("crimson").petal;
  const title = story?.series_title || story?.title || "Today's chapter";
  const hook = story?.cliffhanger || "";
  const excerpt = stripHtml(story?.segment_text || "") || "Today's chapter is being written — tap below to open the Daily Story when it's ready.";
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <Eyebrow color={accent}>Daily Story · today's chapter</Eyebrow>
      <div style={{ fontFamily: SERIF, fontSize: 18, fontWeight: 600, color: T.ink, margin: "8px 0 4px" }}>{title}</div>
      {hook && <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 16, color: accent, marginBottom: 12 }}>"{hook}"</div>}
      <div style={{ ...subCard(accent), background: `${accent}0D`, flex: 1, minHeight: 0, overflow: "hidden" }}><p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, margin: 0, lineHeight: 1.6, display: "-webkit-box", WebkitLineClamp: 6, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{excerpt}</p></div>
      <button onClick={onRead} className="fw-elite-press" style={{ marginTop: 12, width: "100%", padding: "12px", borderRadius: 12, background: accent, color: "#fff", border: "none", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: "pointer" }}>Read today's chapter</button>
    </div>
  );
}
function ADayLens({ onSave }) {
  const [chosen, setChosen] = useState(A_DAY.title);
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <Eyebrow color={cwOf("gold").petal}>A day for you</Eyebrow>
      <div style={{ fontFamily: SERIF, fontSize: 18, fontWeight: 600, color: T.ink, margin: "8px 0 3px" }}>{chosen}</div>
      <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 15, color: T.muted, marginBottom: 12 }}>{A_DAY.line}</div>
      <button onClick={() => onSave(chosen)} className="fw-elite-press" style={{ width: "100%", padding: "11px", borderRadius: 12, background: cwOf("gold").petal, color: "#fff", border: "none", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: "pointer", marginBottom: 14 }}>Save it for the day</button>
      <div style={{ ...lbl, marginBottom: 7 }}>Or one of these</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{A_DAY.alts.map((a) => <Pill key={a} cw="sage" active={chosen === a} onClick={() => setChosen(a)}>{a}</Pill>)}</div>
    </div>
  );
}
function HoroscopeLens({ reading, phaseKey, onRead }) {
  const headline = reading?.headline || "Your sky today";
  const weather = reading?.narrative || "Add your birth details to read today's sky.";
  const moonPhase = reading?.moon_phase || "";
  const moonPct = Number.isFinite(reading?.moon_pct) ? `${Math.round(reading.moon_pct)}%` : "";
  // prefer the entity's own cycle↔moon pair; fall back to a gentle phase line
  const cmTitle = reading?.cycle_moon_headline || "Cycle ↔ moon";
  const cycleMoon = reading?.cycle_moon_body || (phaseKey ? `Your ${phaseLabel(phaseKey).toLowerCase()} week is meeting the moon — a gentle invitation to match your pace to the sky.` : "");
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      {(moonPhase || phaseKey) && (
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          {moonPhase && <div style={{ flex: 1, textAlign: "center", ...subCard(cwOf("plum").petal), padding: "10px 6px" }}><div style={{ ...lbl, fontSize: 12, color: cwOf("plum").petal }}>Moon</div><div style={{ fontFamily: SERIF, fontSize: 14, fontWeight: 600, color: T.ink, marginTop: 2 }}>{moonPhase}{moonPct ? ` · ${moonPct}` : ""}</div></div>}
          {phaseKey && <div style={{ flex: 1, textAlign: "center", ...subCard(cwOf("crimson").petal), padding: "10px 6px" }}><div style={{ ...lbl, fontSize: 12, color: cwOf("crimson").petal }}>Your phase</div><div style={{ fontFamily: SERIF, fontSize: 14, fontWeight: 600, color: T.ink, marginTop: 2 }}>{phaseLabel(phaseKey)}</div></div>}
        </div>
      )}
      <div style={{ ...subCard(cwOf("sky").petal), marginBottom: 10 }}><div style={{ ...lbl, fontSize: 12, color: cwOf("sky").petal, marginBottom: 3 }}>{headline}</div><p style={{ fontFamily: SERIF, fontSize: 15, color: T.ink, margin: 0, lineHeight: 1.5, display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{cleanTitle(stripHtml(weather))}</p></div>
      {cycleMoon && <div style={{ ...subCard(cwOf("crimson").petal), background: `${cwOf("crimson").petal}0D` }}><div style={{ ...lbl, fontSize: 12, color: cwOf("crimson").petal, marginBottom: 3 }}>{cmTitle}</div><p style={{ fontFamily: SERIF, fontSize: 14, color: T.inkSoft, margin: 0, lineHeight: 1.45, display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{stripHtml(cycleMoon)}</p></div>}
      <button onClick={onRead} className="fw-elite-press" style={{ marginTop: "auto", width: "100%", padding: "12px", borderRadius: 12, background: cwOf("sky").petal, color: "#fff", border: "none", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: "pointer" }}>Read your full reading</button>
    </div>
  );
}
function SkyDiaryLens({ notes, onNote }) {
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const accent = cwOf("plum").petal;
  const real = (notes || []).filter((n) => n && n.text);
  // real rows replace the seeded lines once the user has written any
  const rows = real.length
    ? real.map((n) => ({ key: n.id, text: n.text, moon: n.moon_phase }))
    : SKY_DIARY_SEED.map((l, i) => ({ key: `seed-${i}`, text: l, moon: "" }));
  const submit = async () => {
    if (busy || !draft.trim()) return;
    setBusy(true);
    setFailed(false);
    const saved = await onNote(draft.trim());
    setBusy(false);
    if (!saved) { setFailed(true); return; }
    setDraft("");
    setOpen(false);
  };
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, lineHeight: 1.5, margin: "0 0 12px" }}>A quiet log against the sky — what each moon stirred.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{rows.map((r) => (
        <div key={r.key} style={{ display: "flex", alignItems: "flex-start", gap: 8, ...subCard(accent), padding: "9px 11px" }}>
          <Moon size={14} color={accent} style={{ flexShrink: 0, marginTop: 2 }} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ fontFamily: SERIF, fontSize: 15, color: T.ink, lineHeight: 1.4, display: "block" }}>{r.text}</span>
            {r.moon && <span style={{ fontFamily: UI, fontSize: 11, color: T.muted }}>{r.moon}</span>}
          </span>
        </div>
      ))}</div>
      <div style={{ marginTop: "auto", paddingTop: 12 }}>
        {open ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <textarea readOnly={busy || failed} maxLength={4000} value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} placeholder="What did tonight's sky stir?" autoFocus
              style={{ ...inputBase, resize: "none", lineHeight: 1.45 }} />
            {failed && <p role="alert">We couldn’t confirm your note. Your words are still here. Try again.</p>}
            <div style={{ display: "flex", gap: 8 }}>
              <Pill Icon={Feather} cw="plum" filled onClick={submit}>{busy ? "Saving…" : "Save note"}</Pill>
              <Pill cw="sage" onClick={() => { if (!busy) { setOpen(false); if (!failed) setDraft(""); } }}>Cancel</Pill>
            </div>
          </div>
        ) : (
          <Pill Icon={Feather} cw="plum" filled onClick={() => setOpen(true)}>New sky note</Pill>
        )}
      </div>
    </div>
  );
}

// ── sheets ──
function LifestyleRoomPicker({ boards, onClose, onJump, active }) {
  return <FocusedLifestyleSheet title="Choose a room" eyebrow="Lifestyle" room="read" onClose={onClose} active={active}>
    <div className="fw-lifestyle-room-picker">
      {boards.map((board, index) => <button key={board.id} type="button" onClick={() => onJump(index)}>
        <span className="fw-lifestyle-room-picker-number">{String(index + 1).padStart(2, "0")}</span>
        <span><strong>{board.label}</strong><small>{board.line}</small></span>
        <ChevronRight size={18} aria-hidden="true" />
      </button>)}
    </div>
  </FocusedLifestyleSheet>;
}

function ChapterSheet({ story, pick, nextPick, readSoFar = 0, onImmersive, onClose, onMarkRead, onReflect, focusedPreview = false, active = true }) {
  const title = story?.series_title || story?.title || "Today's chapter";
  const cliff = story?.cliffhanger || "";
  // strip HTML tags but KEEP newlines — stripHtml() collapses \n\n (it's \s+→" "), which is
  // exactly why the whole chapter ran together as one block. ChapterProse needs the blank-line
  // breaks to split paragraphs and lift the `## Chapter N` heading.
  const body = (String(story?.segment_text || "").replace(/<[^>]+>/g, "").replace(/[ \t]+/g, " ").trim())
    || "Today's chapter is being written — check back soon. In the meantime, the Daily Story library is one tap away on the Lifestyle page.";
  const crimsonC = cwOf("crimson").petal;
  // HONEST framing — "Chapter 7 of 30", and we say plainly it's a finished story served a
  // chapter a day. Never "fresh today" unless it genuinely is.
  const label = pick ? chapterLabel(pick) : "today";
  const tomorrowIsNew = nextPick?.chapter?.id && nextPick.chapter.id !== story?.id;
  const chapterContent = <>
      <p style={{ fontFamily: UI, fontSize: 12.5, color: T.muted, margin: "0 0 12px", lineHeight: 1.45 }}>{framingLine(pick)}</p>
      {/* §6.7.8 — today's chapter is FICTION: it reads through the shared column with the
          indent variant (indent, no paragraph gaps). The sheet already owns the gutter. */}
      <ReadingColumn variant="dailyStory" size={17} style={{ paddingInline: 0, marginBottom: 16 }}>
        {/* authored chapters carry markdown (## Chapter N — Title, **bold**) — render it, don't
            dump it raw (was printing a literal "## Chapter 14 — The Envelope"). */}
        <ChapterProse text={body} accent={crimsonC} />
      </ReadingColumn>
      {cliff && <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 17, color: crimsonC, margin: "0 0 16px" }}>"{cliff}"</p>}
      {/* the kind return model: where she's up to + a gentle tease. No streak, no scold. */}
      {(readSoFar > 0 || tomorrowIsNew) && (
        <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 14.5, color: T.muted, margin: "0 0 14px", lineHeight: 1.5 }}>
          {readSoFar > 0 ? `You've read ${readSoFar} of ${pick?.total ?? 30} so far. ` : ""}
          {tomorrowIsNew ? `Tomorrow: ${chapterLabel(nextPick).toLowerCase()}.` : ""}
        </p>
      )}
    </>;
  if (focusedPreview) return <FocusedLifestyleSheet title={title} eyebrow={`Daily Story · ${label}`} room="books" active={active} onClose={onClose}
    footer={<>
      {story?.id && <button type="button" className="fw-focused-button fw-focused-button--primary" onClick={onMarkRead}>Mark as read</button>}
      {story?.id && onImmersive && <button type="button" className="fw-focused-button" onClick={onImmersive}><BookOpen size={17}/>Read straight through</button>}
      <button type="button" className="fw-focused-button" onClick={onReflect || onClose}>Reflect on it</button>
    </>}>
      <div className="fw-chapter-focused">{chapterContent}</div>
    </FocusedLifestyleSheet>;
  return <SheetShell title={title} eyebrowText={`Daily Story · ${label}`} accent={crimsonC} onClose={onClose}>
    {chapterContent}
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
      <Pill cw="crimson" filled onClick={onMarkRead || onClose}>Mark as read</Pill>
      {onImmersive && <Pill Icon={BookOpen} cw="plum" onClick={onImmersive}>Read straight through</Pill>}
      <Pill cw="sage" onClick={onReflect || onClose}>Reflect on it</Pill>
    </div>
  </SheetShell>;
}
function ReadingSheet({ reading, phaseKey, onClose, onSaveReading, onSkyDiary, focusedPreview, active }) {
  if (focusedPreview) return <FocusedReadingSheet reading={reading} onClose={onClose} onSaveReading={onSaveReading} onSkyDiary={onSkyDiary} active={active}/>;
  const headline = reading?.headline || "Your sky today";
  const narrative = reading?.narrative || "Add your birth details on the Horoscope tab to read today's full sky.";
  const moonPhase = reading?.moon_phase || "";
  // the verified section pairs — render each only when present
  const sections = [
    { title: reading?.power_title, body: reading?.power_body, cw: "gold" },
    { title: reading?.pressure_title, body: reading?.pressure_body, cw: "plum" },
    { title: reading?.trouble_title, body: reading?.trouble_body, cw: "crimson" },
    { title: reading?.cycle_moon_headline, body: reading?.cycle_moon_body, cw: "sky" },
  ].filter((s) => s.title || s.body);
  const fallbackCycle = !reading?.cycle_moon_body && phaseKey
    ? `Your ${phaseLabel(phaseKey).toLowerCase()} week is meeting the moon — a night to match your pace to the sky.` : "";
  return (
    <SheetShell title={headline} eyebrowText={phaseKey ? `${phaseLabel(phaseKey)} · the sky${moonPhase ? ` · ${moonPhase}` : ""}` : (moonPhase || "The sky")} accent={cwOf("sky").petal} onClose={onClose}>
      {/* §6.7.8 — the reading is prose: spaced paragraphs, no indent (horoscope variant). */}
      <ReadingColumn variant="horoscope" size={16.5} style={{ paddingInline: 0, marginBottom: 14 }}>
        {String(stripHtml(narrative) || "").split(/\n\s*\n+/).filter(Boolean).map((para, i) => <p key={i}>{para}</p>)}
      </ReadingColumn>
      {sections.map((s, i) => (
        <div key={i} style={{ ...subCard(cwOf(s.cw).petal), marginBottom: 12 }}>
          {s.title && <div style={{ ...lbl, fontSize: 12, color: cwOf(s.cw).petal, marginBottom: 4 }}>{s.title}</div>}
          {s.body && <p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, margin: 0, lineHeight: 1.55 }}>{stripHtml(s.body)}</p>}
        </div>
      ))}
      {!sections.length && fallbackCycle && <div style={{ ...subCard(cwOf("crimson").petal), background: `${cwOf("crimson").petal}0D`, marginBottom: 12 }}><p style={{ fontFamily: SERIF, fontSize: 15, color: T.inkSoft, margin: 0, lineHeight: 1.5 }}>{fallbackCycle}</p></div>}
      <div style={{ display: "flex", gap: 8 }}><Pill cw="sky" filled onClick={onSaveReading || onClose}>Save tonight's reading</Pill><Pill cw="sage" onClick={onSkyDiary || onClose}>Sky diary</Pill></div>
    </SheetShell>
  );
}
