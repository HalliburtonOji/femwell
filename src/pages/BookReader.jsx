import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { ArrowLeft, ExternalLink, Users, Bookmark, CalendarDays, RefreshCw } from "lucide-react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { returnToLifestyleSource } from "@/lib/lifestyleAppearance";
import { createPageUrl } from "@/utils";
import { dailyReadClubKey } from "@/components/community/clubsConfig";
import { loadBookClubPick } from "@/components/community/bookClubConfig";
import { checkCommunityOwner } from "@/components/community/communityRooms";
import { checkPlannerOwner } from "@/components/planner-elite/plannerDay";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { freshAccount } from "@/components/lifestyle/readStorySource";
import { C, CLEAN_BG, CLEAN_CSS } from "@/components/brand/cleanTokens";
import { readerKey } from "@/components/lifestyle/readerStorage";
import DailyStoryReader from "@/components/lifestyle/DailyStoryReader";
import ChapterEndCard from "@/components/community/ChapterEndCard";
import ChapterHeadsUp from "@/components/community/ChapterHeadsUp";
import CrisisSheetLite from "@/components/community/CrisisSheetLite";
import { recordProgress } from "@/components/community/readingActivity";
import { promptFor } from "@/components/community/chapterPrompts";
import { warningFor, hasSeenWarning } from "@/components/community/chapterWarnings";
import "./ReaderMarginDemo.css";

// ─────────────────────────────────────────────────────────────────────────────
// BookReader — renders a Project Gutenberg book in the FemWell Kindle UI.
// Route: /BookReader?gutenberg_id=N
// Flow: call fetchGutenbergBook → strip boilerplate → split into REAL chapters →
// feed into DailyStoryReader via ReaderSource(kind='book').
//
// Chapter model (fix): a chapter-end reflection only fires at a TRUE chapter
// boundary. splitChapters reports whether it found real chapter headings; when
// it can't (and falls back to ~500-word pages), `real` is false and we NEVER
// fire the projective reflection — a page is not a chapter.
// ─────────────────────────────────────────────────────────────────────────────

// Gutenberg editions use different numbered headings. Compare complete coherent
// runs, rather than accepting the first expression with two arbitrary matches.
const UNITS = ["ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE"];
const TEENS = ["TEN", "ELEVEN", "TWELVE", "THIRTEEN", "FOURTEEN", "FIFTEEN", "SIXTEEN", "SEVENTEEN", "EIGHTEEN", "NINETEEN"];
const TENS = ["TWENTY", "THIRTY", "FORTY", "FIFTY", "SIXTY", "SEVENTY", "EIGHTY", "NINETY"];
const NUMBER_WORD = `(?:${TENS.join("|")})(?:[- ](?:${UNITS.join("|")}))?|${TEENS.join("|")}|${UNITS.join("|")}`;
const CHAPTER_LINE = new RegExp(`^CHAPTER[ \\t]+(${NUMBER_WORD}|[IVXLCDM]+|[0-9]+)\\b(.*)$`, "i");
const WORD_LINE = new RegExp(`^(${NUMBER_WORD})\\.?$`, "i");

function chapterNumber(label) {
  const token = label.toUpperCase();
  if (/^[0-9]+$/.test(token)) return Number(token);
  const words = token.split(/[- ]/);
  if (UNITS.includes(token)) return UNITS.indexOf(token) + 1;
  if (TEENS.includes(token)) return TEENS.indexOf(token) + 10;
  if (TENS.includes(words[0])) return (TENS.indexOf(words[0]) + 2) * 10 + (words[1] ? UNITS.indexOf(words[1]) + 1 : 0);
  if (!/^(?=[MDCLXVI]+$)M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/.test(token)) return null;
  const roman = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  return [...token].reduce((sum, letter, i) => sum + (roman[letter] < (roman[token[i + 1]] || 0) ? -roman[letter] : roman[letter]), 0);
}

export function splitChapters(text, { separateFrontMatter = false } = {}) {
  if (!text?.trim()) return { chapters: [], real: false };
  const families = { prefixed: [], roman: [], words: [] };
  for (const line of text.matchAll(/^.*$/gm)) {
    const label = line[0].trim();
    let family, token;
    const prefixed = label.match(CHAPTER_LINE);
    if (prefixed) {
      const tail = prefixed[2].trim();
      // A heading can have punctuation, a subtitle, or an illustration's closing
      // bracket. A prose line such as "Chapter Ten of that novel" is not a heading.
      if (tail && !/^[.:;\]—–-]/.test(tail) && tail !== tail.toUpperCase()) continue;
      family = "prefixed"; token = prefixed[1];
    } else if (/^[IVXLCDM]+\.$/i.test(label)) {
      family = "roman"; token = label.slice(0, -1);
    } else {
      const word = label.match(WORD_LINE);
      if (!word) continue;
      family = "words"; token = word[1];
    }
    const number = chapterNumber(token);
    if (!Number.isSafeInteger(number) || number < 1) continue;
    families[family].push({ index: line.index, end: line.index + line[0].length, label, number });
  }

  const runs = [];
  for (const matches of Object.values(families)) {
    let run = [];
    for (const match of matches) {
      if (match.number === 1) {
        if (run.length >= 2) runs.push(run);
        run = [match];
      } else if (run.length && match.number === run[run.length - 1].number + 1) {
        run.push(match);
      }
    }
    if (run.length >= 2) runs.push(run);
  }
  // Real body headings span prose; a repeated contents list is much more compact.
  // Count coherent chapters first, then compare span. Never delete short chapters.
  const span = run => run[run.length - 1].index - run[0].index;
  runs.sort((a, b) => b.length - a.length || span(b) - span(a));
  if (runs.length) {
    const headings = runs[0];
    return {
      real: true,
      chapters: headings.map((heading, i) => ({
        id: `ch-${i + 1}`,
        day_number: i + 1,
        heading: /^chapter\b/i.test(heading.label) ? heading.label.replace(/[.:;]+$/, "") : `Chapter ${i + 1}`,
        // The Ideas reader exposes this preface separately so the first page
        // begins at the real chapter. The canonical reader keeps its old model;
        // neither route inserts an index that would shift marks or club prompts.
        ...(i === 0 && separateFrontMatter && text.slice(0, heading.index).trim()
          ? { frontMatter: text.slice(0, heading.index).trim() } : {}),
        body: ((i === 0 && !separateFrontMatter ? text.slice(0, heading.index) : "") + text.slice(heading.end, headings[i + 1]?.index ?? text.length)).trim(),
      })),
    };
  }

  // Unrecognised structure remains complete and readable, but these are pages,
  // not verified chapter boundaries: never trigger chapter-end reflections here.
  const words = text.trim().split(/\s+/);
  const chapters = [];
  for (let i = 0; i < words.length; i += 500) {
    const page = Math.floor(i / 500) + 1;
    chapters.push({ id: `page-${page}`, day_number: page, heading: `Page ${page}`, body: words.slice(i, i + 500).join(" ") });
  }
  return { chapters, real: false };
}
function todayISO() {
  try {
    // Daily marks already advance at local midnight. A UTC date here can put a
    // brand-new reader a day ahead during the first hour of British summer time.
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  } catch { return ""; }
}
function daysSince(iso) {
  try {
    const s = new Date(iso + "T00:00:00");
    const n = new Date(); n.setHours(0, 0, 0, 0);
    return Math.max(0, Math.round((n - s) / 86400000));
  } catch { return 0; }
}

const CATCHUP_RAPID_MS = 25000;   // two chapter-reaches closer than this = a catch-up binge

// fetchGutenbergBook cold-starts slowly and can 502/timeout on the first hit. Retry transient
// failures a couple of times with a short backoff so a cold start self-heals.
const FETCH_BACKOFF_MS = [700, 1400, 2200];   // → 4 attempts total
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function errStatus(err) {
  const m = String(err?.message || "");
  return Number(err?.response?.status ?? err?.status ?? (m.match(/status code (\d{3})/) || [])[1] ?? 0);
}
// Worth a retry: 5xx, 429, network/timeout, or an opaque error (cold start). A genuine 4xx
// (other than 429) is a real client error — don't hammer it.
function isTransient(err) {
  const s = errStatus(err);
  if (s >= 400 && s < 500 && s !== 429) return false;
  return true;
}

// A context-aware reflection prompt for the reader's anytime Reflect icon. Prefers the authored
// chapter prompt (already contextual); otherwise builds a line from where she actually is.
function smartReflectPrompt(bookId, chapterIndex, heading, title, cleanPreview = false) {
  const authored = promptFor(bookId, chapterIndex);
  if (authored) return authored.prompt;
  if (cleanPreview) return "A line, a character, a feeling — what’s stayed with you?";
  const ch = (chapterIndex || 0) + 1;
  const isGeneric = !heading || /^chapter\b/i.test(heading) || /^page\b/i.test(heading);
  const where = isGeneric ? `Chapter ${ch}` : `“${heading}”`;
  return `You're in ${where}${title ? ` of ${title}` : ""}. What's staying with you from these pages — a line, a feeling, a face you recognise?`;
}

export default function BookReader({ cleanPreview: ideasPreview = false } = {}) {
  const location = useLocation();
  const { user, isAuthenticated } = useAuth();
  const ownerId = isAuthenticated && user?.id ? user.id : null;
  // App retains the page component when only its query changes. A new edition
  // must retire pending source/club reads, chapter sheets and old marks together.
  return <BookReaderEdition key={JSON.stringify([location.search, ownerId])}
    ownerId={ownerId} routeSearch={location.search} ideasPreview={ideasPreview} />;
}

function BookReaderEdition({ routeSearch, ideasPreview, ownerId }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const route = new URLSearchParams(routeSearch);
  const clubOrigin = route.get("from") === "community-bookclub";
  const libraryOrigin = route.get("from") === "community-library";
  const requestedClubPick = clubOrigin ? (route.get("club_pick") || "") : null;
  // The folio is the one current visual ground, including older direct links.
  // Keep the older chapter-reached progress contract on those unflagged links:
  // presentation must not silently change when a chapter counts as read.
  const ideasLifestyleOrigin = route.get("from") === "lifestyle-ideas";
  const cleanPreview = ideasPreview || (route.get("appearance") === "calm" && (route.get("from") === "lifestyle-main" || ideasLifestyleOrigin || clubOrigin || libraryOrigin));
  const cleanAppearance = true;
  const returning = useRef(false);
  useEffect(() => () => { returning.current = false; }, []);
  const returnToCommunity = async () => {
    if (returning.current) return;
    returning.current = true;
    const origin = state?.communityReturn;
    if (origin) {
      try {
        if (!ownerId || ownerId !== origin.ownerId) throw new Error("Account changed");
        await checkCommunityOwner(ownerId);
      } catch {
        if (returning.current) navigate("/Community", { replace: true });
        return;
      }
    }
    if (!returning.current) return;
    const hub = origin?.source === "CommunityHub";
    const path = hub ? "/CommunityHub?surface=library" : "/Community?view=library";
    const club = clubOrigin ? `view=bookclub${requestedClubPick ? `&pick=${encodeURIComponent(requestedClubPick)}` : ""}` : "";
    const target = clubOrigin ? (hub ? `${path}&${club}` : `/Community?${club}`) : path;
    const booksReturn = clubOrigin && origin?.source === "Community" && state?.lifestyleSource === "/Lifestyle" &&
      Number.isSafeInteger(state.lifestyleSteps) && state.lifestyleSteps > 0;
    navigate(`${target}&appearance=calm`, {
      replace: true,
      state: booksReturn ? { lifestyleSource: "/Lifestyle", lifestyleSteps: state.lifestyleSteps } : null,
    });
  };
  const returnToLifestyle = async () => {
    const origin = state?.plannerReturn;
    if (!clubOrigin && !libraryOrigin && !route.has("via") && origin?.source === "books" &&
        origin.ref === 'gutenberg:' + route.get("gutenberg_id") && origin.ownerId === ownerId &&
        ownerId && typeof origin.item === "string" && origin.item.trim() &&
        /^\d{4}-\d{2}-\d{2}$/.test(origin.date)) {
      if (returning.current) return;
      returning.current = true;
      try {
        await checkPlannerOwner(ownerId);
        if (returning.current) navigate(-1);
      } catch {
        if (returning.current) navigate("/Lifestyle?section=books", { replace: true });
      }
      return;
    }
    if (clubOrigin || libraryOrigin) returnToCommunity();
    else if (route.get("via") === "saved") {
      const tab = ["ADVICE", "LIFESTYLE", "CONTENT", "PROGRAM", "JOURNAL", "EVENT"].includes(route.get("saved_tab")) ? route.get("saved_tab") : "LIFESTYLE";
      const origin = ideasLifestyleOrigin ? "lifestyle-ideas" : route.get("from") === "lifestyle-main" ? "lifestyle-main" : "saved";
      returnToLifestyleSource(navigate, state, `/Saved?tab=${tab}&appearance=calm&from=${origin}`);
    } else if (ideasLifestyleOrigin || route.get("from") === "lifestyle-main") {
      const page = ideasLifestyleOrigin ? "/CalmLifestyleDemo" : "/Lifestyle";
      returnToLifestyleSource(navigate, state, `${page}?section=${route.get("return_section") === "yours" ? "yours" : "books"}`);
    }
    else if (Number.isInteger(window.history.state?.idx) && window.history.state.idx <= 0) navigate("/Lifestyle?section=books", { replace: true });
    else navigate(-1);
  };
  const [book, setBook] = useState(null);
  const [chapters, setChapters] = useState([]);
  const [chaptersReal, setChaptersReal] = useState(false);   // true only when real chapter headings were found
  const [frontMatterOpen, setFrontMatterOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMsg, setLoadingMsg] = useState("Loading the book…");
  const [error, setError] = useState("");
  const [retryTick, setRetryTick] = useState(0);   // bump → re-run the fetch (manual retry)
  const [club, setClub] = useState({ status: "loading", pick: null });
  const [clubRetryTick, setClubRetryTick] = useState(0);
  const [me, setMe] = useState(ownerId ? undefined : null);
  // Phase-1 Books — the chapter-end card (projective prompt + guess + cohort) and a crisis sheet.
  const [cardChapter, setCardChapter] = useState(null);   // 0-based index, or null = closed
  const [crisisOpen, setCrisisOpen] = useState(false);
  // Phase-2 Books — a calm, non-blocking content heads-up shown BEFORE a heavy chapter.
  const [headsUpChapter, setHeadsUpChapter] = useState(null);   // 0-based index, or null = none
  // catch-up — when the reader is bingeing past chapters, we hold reflections.
  const [catchingUp, setCatchingUp] = useState(false);
  // two marks — live current chapter + bookmarks, reported up from the reader.
  const [liveCurrent, setLiveCurrent] = useState(0);
  const [marksReady, setMarksReady] = useState(false);
  const [liveBookmarks, setLiveBookmarks] = useState([]);
  const [jump, setJump] = useState(null);   // { index, nonce } → reader jumps
  const jumpNonceRef = useRef(0);
  const [reflectNow, setReflectNow] = useState(null);   // anytime reflect: { chapterIndex, prompt } | null

  const gutenbergId = useMemo(() => {
    const ids = new URLSearchParams(routeSearch).getAll("gutenberg_id");
    const p = ids.length === 1 ? ids[0] : null;
    const n = Number(p);
    return /^[1-9]\d*$/.test(p) && Number.isSafeInteger(n) ? n : null;
  }, [routeSearch]);

  // bookId for reading-activity + prompts is the Gutenberg id as a string. A read is "in the
  // club" when it's the active Book Club pick — its discussion lives in the Book Club, not a
  // generic readers' corner.
  const bookId = gutenbergId != null ? String(gutenbergId) : null;
  const inClub = club.status === "ready" && bookId != null && String(club.pick?.gutenberg_id) === bookId;

  useEffect(() => {
    if (!gutenbergId) return;
    let cancelled = false;
    setClub({ status: "loading", pick: null });
    // Reuse the same pick/checkpoints contract as the club. Only a successful empty
    // query permits its authored seed; a failed read never identifies another book.
    loadBookClubPick(requestedClubPick).then((pick) => {
      if (!cancelled) setClub({ status: "ready", pick });
    }).catch(() => {
      if (!cancelled) setClub({ status: "error", pick: null });
    });
    return () => { cancelled = true; };
  }, [gutenbergId, clubRetryTick, requestedClubPick]);

  // The book's OWN community thread: the Book Club for the club pick, else this book's
  // readers' corner (a per-book club keyed by the Gutenberg id). Never the generic page.
  const communityHref = useMemo(() => {
    if (club.status !== "ready") return null;
    if (inClub) return createPageUrl(`Community?view=bookclub&pick=${encodeURIComponent(club.pick.pick_key)}${cleanPreview ? "&appearance=calm" : ""}`);
    if (gutenbergId == null) return null;
    return createPageUrl(`Community?club=${dailyReadClubKey(gutenbergId)}&title=${encodeURIComponent(book?.title || "")}`);
  }, [club.status, club.pick?.pick_key, inClub, gutenbergId, book?.title, cleanPreview]);

  // smart (schedule) mark — the daily read advances ~1 chapter/day from the day she first
  // opened this book (device-local; no backend). "Where the daily read expects you today."
  const startKey = readerKey(me?.id, bookId, "schedule");
  const [expectedChapter, setExpectedChapter] = useState(0);
  useEffect(() => {
    if (!startKey || !chapters.length) return;
    try {
      const start = localStorage.getItem(startKey);
      const valid = start && /^\d{4}-\d{2}-\d{2}$/.test(start) && start <= todayISO() &&
        Number.isFinite(Date.parse(start)) && new Date(start).toISOString().slice(0, 10) === start;
      if (!valid) {
        localStorage.setItem(startKey, todayISO());
        return;
      }
      setExpectedChapter(Math.min(chapters.length - 1, daysSince(start)));
    } catch { /* Device storage may be unavailable. The book remains readable. */ }
  }, [startKey, chapters.length]);

  // physical bookmark — the place she set by hand (most recent bookmark).
  const physicalMark = useMemo(() => {
    if (!liveBookmarks.length) return null;
    return liveBookmarks.reduce((a, b) => ((b.ts || 0) > (a.ts || 0) ? b : a));
  }, [liveBookmarks]);

  useEffect(() => {
    if (!ownerId) return;
    let cancelled = false;
    freshAccount()
      .then(u => { if (!cancelled) setMe(u?.id === ownerId ? u : null); })
      .catch(() => { if (!cancelled) setMe(null); });
    return () => { cancelled = true; };
  }, [ownerId]);

  // refs read inside the (stable) chapter-reached callback
  const firstReachRef = useRef(true);
  const shownCardRef = useRef(new Set());
  const shownHeadsUpRef = useRef(new Set());
  const lastReachTsRef = useRef(0);
  const chaptersRealRef = useRef(false);
  const expectedRef = useRef(0);
  useEffect(() => { chaptersRealRef.current = chaptersReal; }, [chaptersReal]);
  useEffect(() => { expectedRef.current = expectedChapter; }, [expectedChapter]);

  // Chapter-boundary hook from the reader. The clean Ideas reader records a chapter only
  // after a deliberate final-page advance; merely opening or entering it is not reading it.
  // The canonical reader keeps its established progress contract until its own promotion.
  // Opens the
  // chapter-end reflection ONLY when: chapters are real, a prompt exists, it's not the open-the-
  // book mount, once per chapter per session — AND she is NOT catching up (a rapid binge or a
  // chapter behind today's daily-read schedule defers the prompt; it returns when she's current).
  const onChapterReached = useCallback((chapterIndex) => {
    if (bookId == null || typeof chapterIndex !== "number") return;
    if (!cleanPreview && me?.id) recordProgress(bookId, chapterIndex, me.id);

    // Phase-2 content heads-up — shown the moment a WARNED chapter is REACHED (before its heavy
    // content). Once per reader unless she defers.
    if (warningFor(bookId, chapterIndex)
        && !shownHeadsUpRef.current.has(chapterIndex)
        && !hasSeenWarning(bookId, chapterIndex, me?.id)) {
      shownHeadsUpRef.current.add(chapterIndex);
      setHeadsUpChapter(chapterIndex);
    }

    const now = Date.now();
    const sincePrev = now - (lastReachTsRef.current || 0);
    lastReachTsRef.current = now;

    if (firstReachRef.current) { firstReachRef.current = false; return; }   // skip open-the-book mount
    if (!chaptersRealRef.current) return;                                   // page-fallback: a page is not a chapter
    if (!promptFor(bookId, chapterIndex)) return;                           // only where a prompt exists
    if (shownCardRef.current.has(chapterIndex)) return;                     // once per chapter per session

    // Catch-up: a rapid succession of reaches OR landing on a chapter behind today's schedule
    // means she's catching up — hold the reflection (never a wall of prompts mid-binge).
    const rapid = sincePrev < CATCHUP_RAPID_MS;
    const behindSchedule = chapterIndex < expectedRef.current;
    if (rapid || behindSchedule) { setCatchingUp(true); return; }

    setCatchingUp(false);
    shownCardRef.current.add(chapterIndex);
    setCardChapter(chapterIndex);
  }, [bookId, me?.id, cleanPreview]);

  const onChapterFinished = useCallback((chapterIndex) => {
    if (!cleanPreview || !me?.id || bookId == null || !Number.isSafeInteger(chapterIndex) || chapterIndex < 0) return;
    recordProgress(bookId, chapterIndex, me.id);
  }, [cleanPreview, bookId, me?.id]);

  useEffect(() => {
    if (!gutenbergId) {
      setError("Missing gutenberg_id");
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    setLoadingMsg("Loading the book…");
    (async () => {
      const attempts = FETCH_BACKOFF_MS.length + 1;   // 4
      for (let attempt = 0; attempt < attempts; attempt++) {
        try {
          const res = await base44.functions.invoke("fetchGutenbergBook", { gutenberg_id: gutenbergId });
          if (cancelled) return;
          const data = res?.data || res || {};
          if ([res, data].some(value => value?.error || value?.partial || value?.failed ||
              value?.ok === false || value?.success === false) ||
              (data.gutenberg_id != null && String(data.gutenberg_id) !== bookId)) {
            setError(data.error || "This edition could not be verified.");
            setLoading(false);
            return;
          }
          const { chapters: ch, real } = splitChapters(data.text || "", { separateFrontMatter: cleanPreview });
          const sourceUrl = `https://www.gutenberg.org/ebooks/${gutenbergId}`;
          const attribution = `From Project Gutenberg · ${sourceUrl}`;
          const withAttr = ch.map((c) => ({ ...c, attribution, series_title: data.title || "Public-domain book", cliffhanger: "" }));
          setBook({ title: data.title || "", author: data.author || "", source_url: sourceUrl });
          setChapters(withAttr);
          setChaptersReal(real);
          setFrontMatterOpen(false);
          setLoading(false);
          return;   // success
        } catch (err) {
          if (cancelled) return;
          const lastTry = attempt === attempts - 1;
          if (lastTry || !isTransient(err)) {
            setError(err?.message || "Failed to load the book.");
            setLoading(false);
            return;
          }
          // transient (cold-start 502 / timeout / network) — calm escalating note, then back off + retry
          setLoadingMsg(attempt === 0
            ? "The library's waking up — fetching the book…"
            : "Still fetching — almost there…");
          await sleep(FETCH_BACKOFF_MS[attempt]);
          if (cancelled) return;
        }
      }
    })();
    return () => { cancelled = true; };
  }, [gutenbergId, bookId, retryTick, cleanPreview]);

  const onMarks = useCallback(({ currentIndex, bookmarks }) => {
    if (typeof currentIndex === "number") { setLiveCurrent(currentIndex); setMarksReady(true); }
    if (Array.isArray(bookmarks)) {
      setLiveBookmarks(bookmarks.flatMap(mark => {
        const index = mark?.chapterId
          ? chapters.findIndex(chapter => chapter.id === mark.chapterId)
          : mark?.chapterIndex;
        return Number.isSafeInteger(index) && index >= 0 && index < chapters.length
          ? [{ ...mark, chapterIndex: index }] : [];
      }));
    }
  }, [chapters]);
  // Reflect icon → open a context-aware reflection for wherever she currently is.
  const onReflectNow = useCallback(() => {
    const idx = liveCurrent || 0;
    setReflectNow({ chapterIndex: idx, prompt: smartReflectPrompt(bookId, idx, chapters[idx]?.heading, book?.title, cleanPreview) });
  }, [liveCurrent, chapters, book?.title, bookId, cleanPreview]);
  const jumpTo = useCallback((index, mark) => {
    jumpNonceRef.current += 1;
    setJump({ ...mark, index, nonce: jumpNonceRef.current });
  }, []);

  if (loading || me === undefined) {
    return (
      <Frame onBack={returnToLifestyle} cleanPreview={cleanAppearance} ideasPreview={ideasPreview}>
        <div className="fw-book-empty" style={emptyStyle}>
          <p role="status" style={{ marginBottom: 10 }}>{loading ? loadingMsg : "Checking your reading account…"}</p>
        </div>
      </Frame>
    );
  }
  if (error) {
    return (
      <Frame onBack={returnToLifestyle} cleanPreview={cleanAppearance} ideasPreview={ideasPreview}>
        <div className="fw-book-empty" style={emptyStyle}>
          <p style={{ fontWeight: 600, marginBottom: 10 }}>{cleanPreview ? "We couldn’t open this book." : "We couldn't open this book just now."}</p>
          <p style={{ marginBottom: 16 }}>{cleanPreview ? "Give it another go." : "Sometimes the library's slow to wake. Give it another moment."}</p>
          <button
            type="button"
            onClick={() => { setError(""); setLoading(true); setLoadingMsg("Loading the book…"); setRetryTick((t) => t + 1); }}
            style={{ display: "inline-flex", alignItems: "center", gap: 7, background: C.ink, color: C.surface, minHeight: 44, border: "none", borderRadius: 12, padding: "11px 18px", fontFamily: 'ui-sans-serif,system-ui,sans-serif', fontSize: 14, fontWeight: 700, cursor: "pointer" }}
          >
            <RefreshCw className="w-4 h-4" /> Tap to try again
          </button>
        </div>
      </Frame>
    );
  }
  if (!chapters.length) {
    return (
      <Frame onBack={returnToLifestyle} cleanPreview={cleanAppearance} ideasPreview={ideasPreview}>
        <div className="fw-book-empty" style={emptyStyle}>
          <p>This book has no readable text.</p>
        </div>
      </Frame>
    );
  }

  return (
    <Frame
      cleanPreview={cleanAppearance}
      ideasPreview={ideasPreview}
      onBack={returnToLifestyle}
      title={book?.title}
      author={book?.author}
      sourceUrl={book?.source_url}
      cornerHref={communityHref}
      cornerLabel={cleanPreview ? (inClub ? "Book club · spoiler-safe" : "Reader’s corner · spoiler-safe") : inClub
        ? "Discuss this book in the Book Club"
        : "Others reading this — join the readers' corner (spoiler-safe)"}
      clubStatus={club.status}
      onClubRetry={() => {
        setClub({ status: "loading", pick: null });
        setClubRetryTick((tick) => tick + 1);
      }}
    >
      {cleanPreview && chapters[0]?.frontMatter && (
        <section className="fw-book-front" aria-label="Title pages and preface">
          <button type="button" className="fw-book-front-toggle" aria-expanded={frontMatterOpen}
            aria-controls="fw-book-front-text" onClick={() => setFrontMatterOpen((open) => !open)}>
            Title pages &amp; preface <span aria-hidden="true">{frontMatterOpen ? "−" : "+"}</span>
          </button>
          {frontMatterOpen && <div id="fw-book-front-text" className="fw-book-front-text">{chapters[0].frontMatter}</div>}
        </section>
      )}
      {/* Two marks — your physical bookmark + the smart (daily-read schedule) mark. */}
      {!me && <p role="status" className="fw-book-catchup">Sign in to save your place and bookmarks.</p>}
      {chaptersReal && me && (
        <MarksBar
          cleanPreview={cleanPreview}
          cleanAppearance={cleanAppearance}
          marksReady={marksReady}
          current={liveCurrent}
          expected={expectedChapter}
          physical={physicalMark}
          onJump={jumpTo}
        />
      )}

      <DailyStoryReader
        cleanPreview={cleanAppearance}
        source={{
          kind: "book",
          items: chapters,
          currentIndex: 0,
        }}
        seriesKey="gutenberg_book"
        totalCount={chapters.length}
        bookId={bookId}
        ownerId={me?.id}
        onChapterReached={onChapterReached}
        onChapterFinished={cleanPreview ? onChapterFinished : undefined}
        goToChapter={jump}
        onMarks={onMarks}
        onReflect={onReflectNow}
      />

      {/* Catch-up note — reflections are held until she's current (no wall of prompts). */}
      {catchingUp && chaptersReal && (
        <div className="fw-book-catchup" role="status">
          {cleanPreview ? "Chapter reflections are paused while you catch up. Reflect is still here whenever you want it." : "You're catching up — I'll hold the chapter reflections until you're current. No rush."}
        </div>
      )}

      {headsUpChapter !== null && bookId != null && (
        <ChapterHeadsUp
          cleanPreview={cleanAppearance}
          bookId={bookId}
          chapterIndex={headsUpChapter}
          ownerId={me?.id}
          onContinue={() => setHeadsUpChapter(null)}
          onDefer={() => {
            shownHeadsUpRef.current.delete(headsUpChapter);
            shownCardRef.current.delete(headsUpChapter);
            setHeadsUpChapter(null);
            setCardChapter(null);
            jumpTo(Math.max(0, headsUpChapter - 1));
          }}
        />
      )}
      {headsUpChapter === null && cardChapter !== null && bookId != null && (
        <ChapterEndCard
          cleanPreview={cleanAppearance}
          sourceContext={`${book?.title || "Your book"} · ${chapters[cardChapter]?.heading || `Chapter ${cardChapter + 1}`}`}
          bookId={bookId}
          chapterIndex={cardChapter}
          userId={me?.id}
          inClub={inClub}
          communityHref={communityHref}
          onClose={() => setCardChapter(null)}
          onCrisis={() => { setCardChapter(null); setCrisisOpen(true); }}
        />
      )}
      {reflectNow !== null && bookId != null && (
        <ChapterEndCard
          cleanPreview={cleanAppearance}
          sourceContext={`${book?.title || "Your book"} · ${chapters[reflectNow.chapterIndex]?.heading || `Chapter ${reflectNow.chapterIndex + 1}`}`}
          bookId={bookId}
          chapterIndex={reflectNow.chapterIndex}
          userId={me?.id}
          inClub={inClub}
          communityHref={communityHref}
          overridePrompt={reflectNow.prompt}
          anytime
          onClose={() => setReflectNow(null)}
          onCrisis={() => { setReflectNow(null); setCrisisOpen(true); }}
        />
      )}
      {crisisOpen && <CrisisSheetLite cleanPreview={cleanAppearance} onClose={() => setCrisisOpen(false)} />}
    </Frame>
  );
}

const emptyStyle = {
  padding: "60px 24px",
  textAlign: "center",
  fontSize: 14,
  color: C.slate,
};
// ── Two marks bar — physical bookmark + smart (daily-read schedule) mark ───────
function MarksBar({ current, expected, physical, onJump, cleanPreview = false, cleanAppearance = false, marksReady = true }) {
  const UI = 'ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif';
  const GOLD = C.slate, PLUM = C.ink, MUTED = C.slate, SAGE = "#527364";
  const bmIndex = physical ? physical.chapterIndex : null;
  const behind = current < expected;
  const status = cleanPreview && !marksReady ? "Finding your place…" : cleanPreview
    ? current === expected
      ? "You’re at today’s chapter."
      : `Your place: chapter ${current + 1} · ${Math.abs(current - expected)} ${Math.abs(current - expected) === 1 ? "chapter" : "chapters"} ${behind ? "before" : "beyond"} the daily mark.`
    : behind
    ? `${expected - current} ${expected - current === 1 ? "chapter" : "chapters"} behind today's daily read — no rush.`
    : current > expected
      ? "You're ahead of the daily read — lovely."
      : "You're right on today's daily read.";
  const row = { display: "flex", alignItems: "center", gap: 9, padding: "8px 0" };
  const label = { flex: 1, fontFamily: UI, fontSize: 13, fontWeight: 600, color: MUTED, lineHeight: 1.4 };
  const jumpBtn = {
    fontFamily: UI, fontSize: 12, fontWeight: 700, color: "#fff", background: GOLD,
    border: "none", borderRadius: 999, padding: "5px 12px", cursor: "pointer", flexShrink: 0,
    ...(cleanAppearance ? { minHeight: 44 } : {}),
  };
  return (
    <div className={cleanAppearance ? "fw-book-marks" : undefined} style={{
      maxWidth: 880, margin: "0 auto 18px", padding: "12px 16px", borderRadius: 14,
      border: "1px solid #D8CFBC", background: "#F4EFE3",
      ...(cleanAppearance ? { background: "transparent", border: "none", borderRadius: 0, padding: 0, marginBottom: 20 } : {}),
    }}>
      <p style={{ fontFamily: UI, fontSize: cleanAppearance ? 12 : 11, fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", color: GOLD, margin: "0 0 4px" }}>Your two marks</p>
      <div style={{ ...row, borderBottom: "1px solid rgba(43,30,22,0.12)" }}>
        <CalendarDays size={16} style={{ color: SAGE, flexShrink: 0 }} />
        <span style={label}>
          <span style={{ color: PLUM, fontWeight: 700 }}>{cleanPreview ? "Daily read" : "Today's daily read"} · Chapter {expected + 1}</span>
          <span style={{ display: "block", fontWeight: 500 }}>{status}</span>
        </span>
        {current !== expected && (!cleanPreview || marksReady) && (
          <button type="button" style={jumpBtn} onClick={() => onJump(expected)}>{cleanPreview ? "Open chapter" : "Go to chapter"} {expected + 1}</button>
        )}
      </div>
      <div style={row}>
        <Bookmark size={16} style={{ color: "#BC2E27", flexShrink: 0 }} fill={bmIndex != null ? "#BC2E27" : "none"} />
        <span style={label}>
          {cleanPreview && !marksReady ? <span>Finding your bookmark…</span> : bmIndex != null
            ? <span style={{ color: PLUM, fontWeight: 700 }}>Your bookmark · Chapter {bmIndex + 1}</span>
            : <span>{cleanPreview ? "No bookmark yet — use the ribbon below." : "No bookmark yet — tap the ribbon in the reader to mark your place."}</span>}
        </span>
        {bmIndex != null && (
          <button type="button" style={jumpBtn} onClick={() => onJump(bmIndex, physical)}>{cleanPreview ? "Open marked chapter" : "Go to your mark"}</button>
        )}
      </div>
    </div>
  );
}

function Frame({ children, onBack, title, author, sourceUrl, cornerHref, cornerLabel, clubStatus, onClubRetry, cleanPreview = false, ideasPreview = false }) {
  return (
    <div className={cleanPreview ? "fw-book-preview fw-clean" : undefined} style={{ minHeight: "100vh", ...CLEAN_BG }}>
      <style>{CLEAN_CSS}</style>
      <div className={cleanPreview ? "fw-book-folio" : "max-w-2xl mx-auto px-4 pt-8 pb-8"}>
        <button
          type="button"
          aria-label="Back"
          onClick={onBack}
          className={cleanPreview ? "fw-book-back" : "w-10 h-10 rounded-xl flex items-center justify-center shadow-sm mb-6"}
          style={{ backgroundColor: "rgba(255,255,255,0.85)" }}
        >
          <ArrowLeft className="w-4 h-4" style={{ color: C.ink }} />
        </button>
        {ideasPreview && <div className="fw-book-preview-label">Ideas · reader preview</div>}
        <h1 className={cleanPreview ? "fw-book-eyebrow" : "fw-display"} style={{ margin: "0 0 10px 0" }}>Library</h1>
        {title && (
          <h2 className={cleanPreview ? "fw-book-title" : "fw-heading"} style={{ color: C.ink, margin: "0 0 8px 0" }}>
            {title}
          </h2>
        )}
        {author && (
          <p style={{ fontFamily: "system-ui,sans-serif", fontSize: 14, color: C.slate, marginBottom: 12, overflowWrap: "anywhere" }}>
            {author} · Public domain
          </p>
        )}
        {sourceUrl && (
          <a
            className={cleanPreview ? "fw-book-source" : undefined}
            href={sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: "system-ui,sans-serif", fontSize: 14, color: C.slate, textDecoration: "none", marginBottom: 20 }}
          >
            <ExternalLink className="w-3 h-3" />
            {cleanPreview ? "Project Gutenberg" : "Read at gutenberg.org"}
          </a>
        )}
        {cornerHref && (
          <Link
            className={cleanPreview ? "fw-book-discussion" : undefined}
            to={cornerHref}
            style={{ display: "flex", alignItems: "center", gap: 7, fontFamily: "system-ui,sans-serif", fontSize: 14, color: C.ink, textDecoration: "none", overflowWrap: "anywhere" }}
          >
            <Users className="w-3.5 h-3.5" style={{ color: "#E8B4B8" }} />
            {cornerLabel || "Others reading this — join the readers' corner (spoiler-safe)"}
          </Link>
        )}
        {(clubStatus === "loading" || clubStatus === "error") && (
          <div style={{ marginBottom: 20, color: "#191510", fontSize: 14, lineHeight: 1.5 }}>
            <p role="status" aria-label="Book club lookup" style={{ margin: "0 0 8px" }}>
              {clubStatus === "loading"
                ? "Checking the current club book… You can keep reading."
                : "We couldn't check the current club book. Your book is still open."}
            </p>
            {clubStatus === "error" && (
              <button
                type="button"
                onClick={onClubRetry}
                style={{ display: "inline-flex", alignItems: "center", gap: 7, minHeight: 44, padding: "9px 13px", background: "#FFFFFF", color: "#191510", border: "1px solid #D8CFBC", borderRadius: 12, fontFamily: 'ui-sans-serif,system-ui,sans-serif', fontSize: 14, cursor: "pointer" }}
              >
                <RefreshCw className="w-4 h-4" /> Retry club lookup
              </button>
            )}
          </div>
        )}
      </div>
      <div className={cleanPreview ? "fw-book-preview-body" : "max-w-2xl mx-auto px-4"}>
        {children}
      </div>
    </div>
  );
}
