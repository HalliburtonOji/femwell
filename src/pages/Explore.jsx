import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { withTimeout } from "@/utils/safeEntity";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_PAGE_CSS } from "@/components/brand/cleanTokens";
import { UI } from "@/components/journal/Editorial";
import { loadExploreBookmarks, saveExploreBookmark } from "@/components/explore/exploreBookmarks";
import { base44 } from "@/api/base44Client";
import { pickProfile } from "@/utils/userProfile";
import { Search, SlidersHorizontal, X, Lock } from "lucide-react";
import { differenceInDays, parseISO } from "date-fns";
import { createPageUrl } from "@/utils";
import FilterDrawer from "../components/explore/FilterDrawer";
import ExploreContentCard from "../components/explore/ExploreContentCard";
import YouTubeVideoCard from "../components/explore/YouTubeVideoCard";

const YOUTUBE_VIDEOS = [
  {
    video_id: "v4uk1cD8ar8",
    url: "https://www.youtube.com/watch?v=v4uk1cD8ar8",
    title: "Sleep Reset (10 Days)",
    thumbnail_url: "https://i.ytimg.com/vi/v4uk1cD8ar8/hqdefault.jpg",
    content_type: "GUIDE",
    tags: ["sleep", "stress", "wind down"],
  },
  {
    video_id: "n6RbW2LtdFs",
    url: "https://www.youtube.com/watch?v=n6RbW2LtdFs",
    title: "Calm & Anxiety Toolkit (7 Days)",
    thumbnail_url: "https://i.ytimg.com/vi/n6RbW2LtdFs/hqdefault.jpg",
    content_type: "GUIDE",
    tags: ["anxiety", "calm", "stress", "breathing"],
  },
  {
    video_id: "4JaCcp39iVI",
    url: "https://www.youtube.com/watch?v=4JaCcp39iVI",
    title: "PMS Relief (7 Days)",
    thumbnail_url: "https://i.ytimg.com/vi/4JaCcp39iVI/hqdefault.jpg",
    content_type: "GUIDE",
    tags: ["pms", "cramps", "periods"],
  },
  {
    video_id: "vYZyXCKGFC8",
    url: "https://www.youtube.com/watch?v=vYZyXCKGFC8",
    title: "Beginner Fitness Kickstart (14 Days)",
    thumbnail_url: "https://i.ytimg.com/vi/vYZyXCKGFC8/hqdefault.jpg",
    content_type: "FITNESS",
    tags: ["fitness", "energy", "strength"],
  },
  {
    video_id: "2aEceax_be4",
    url: "https://www.youtube.com/watch?v=2aEceax_be4",
    title: "Postpartum Gentle Return (14 Days)",
    thumbnail_url: "https://i.ytimg.com/vi/2aEceax_be4/hqdefault.jpg",
    content_type: "MOBILITY",
    tags: ["postpartum", "pelvic floor", "recovery"],
  },
  {
    video_id: "dVYKJ6OwQF8",
    url: "https://www.youtube.com/watch?v=dVYKJ6OwQF8",
    title: "Menopause Strength & Calm (14 Days)",
    thumbnail_url: "https://i.ytimg.com/vi/dVYKJ6OwQF8/hqdefault.jpg",
    content_type: "FITNESS",
    tags: ["menopause", "sleep", "strength", "energy"],
  },
  {
    video_id: "8oWmGJc8NWI",
    url: "https://www.youtube.com/watch?v=8oWmGJc8NWI",
    title: "Stress Reset (7 Days)",
    thumbnail_url: "https://i.ytimg.com/vi/8oWmGJc8NWI/hqdefault.jpg",
    content_type: "GUIDE",
    tags: ["stress", "focus", "calm"],
  },
  {
    video_id: "dHNT2DgCD3s",
    url: "https://www.youtube.com/watch?v=dHNT2DgCD3s",
    title: "Guided Sleep Affirmations | Relaxation for Fresh Starts",
    thumbnail_url: "https://i.ytimg.com/vi/dHNT2DgCD3s/hqdefault.jpg",
    content_type: "GUIDE",
    tags: ["sleep", "relaxation", "calm"],
  },
  {
    video_id: "NOaeKRft-gc",
    url: "https://www.youtube.com/watch?v=NOaeKRft-gc",
    title: "3 things that can cause painful periods - Chen X. Chen",
    thumbnail_url: "https://i.ytimg.com/vi/NOaeKRft-gc/hqdefault.jpg",
    content_type: "GUIDE",
    tags: ["pms", "periods", "cramps", "women's health"],
  },
  {
    video_id: "tEmt1Znux58",
    url: "https://www.youtube.com/watch?v=tEmt1Znux58",
    title: "Box breathing relaxation technique: how to calm feelings of stress or anxiety",
    thumbnail_url: "https://i.ytimg.com/vi/tEmt1Znux58/hqdefault.jpg",
    content_type: "GUIDE",
    tags: ["stress", "anxiety", "calm", "breathing"],
  },
  {
    video_id: "QNZfEtZ53RY",
    url: "https://www.youtube.com/watch?v=QNZfEtZ53RY",
    title: "Managing Menopause | Women's Health",
    thumbnail_url: "https://i.ytimg.com/vi/QNZfEtZ53RY/hqdefault.jpg",
    content_type: "GUIDE",
    tags: ["menopause", "women's health"],
  },
  {
    video_id: "cYWGzXLZFAk",
    url: "https://www.youtube.com/watch?v=cYWGzXLZFAk",
    title: "Here Comes Baby - Postpartum Recovery",
    thumbnail_url: "https://i.ytimg.com/vi/cYWGzXLZFAk/hqdefault.jpg",
    content_type: "GUIDE",
    tags: ["postpartum", "recovery", "women's health"],
  },
  {
    video_id: "ByEh91tyj60",
    url: "https://www.youtube.com/watch?v=ByEh91tyj60",
    title: "10-Minute Pelvic Floor Release & Mobility Flow | Pregnancy-Safe | Pelvic Floor PT",
    thumbnail_url: "https://i.ytimg.com/vi/ByEh91tyj60/hqdefault.jpg",
    content_type: "MOBILITY",
    tags: ["mobility", "pelvic floor", "pregnancy", "postpartum"],
  },
  {
    video_id: "jhY8TIDz-6I",
    url: "https://www.youtube.com/watch?v=jhY8TIDz-6I",
    title: "Breathing Meditation & Full-Body Relaxation for Restoring Sleep",
    thumbnail_url: "https://i.ytimg.com/vi/jhY8TIDz-6I/hqdefault.jpg",
    content_type: "GUIDE",
    tags: ["sleep", "relaxation", "breathing"],
  },
  {
    video_id: "GbYuJPxcaB8",
    url: "https://www.youtube.com/watch?v=GbYuJPxcaB8",
    title: "Menopause Sleep Support: Guided Breathing for Restful Nights",
    thumbnail_url: "https://i.ytimg.com/vi/GbYuJPxcaB8/hqdefault.jpg",
    content_type: "GUIDE",
    tags: ["sleep", "menopause", "breathing"],
  },
  {
    video_id: "VGLIM6mx2DM",
    url: "https://www.youtube.com/watch?v=VGLIM6mx2DM",
    title: "Detach from Thoughts and Worries Deep Sleep Meditation",
    thumbnail_url: "https://i.ytimg.com/vi/VGLIM6mx2DM/hqdefault.jpg",
    content_type: "GUIDE",
    tags: ["sleep", "stress", "calm"],
  },
  {
    video_id: "mnRMQI8awMs",
    url: "https://www.youtube.com/watch?v=mnRMQI8awMs",
    title: "Postpartum Pelvic Floor Workout - Beginner",
    thumbnail_url: "https://i.ytimg.com/vi/mnRMQI8awMs/hqdefault.jpg",
    content_type: "MOBILITY",
    tags: ["postpartum", "pelvic floor", "recovery"],
  },
  {
    video_id: "lSGn-zKxJzw",
    url: "https://www.youtube.com/watch?v=lSGn-zKxJzw",
    title: "12-Minute Postpartum Pelvic Floor Exercises To Do Daily",
    thumbnail_url: "https://i.ytimg.com/vi/lSGn-zKxJzw/hqdefault.jpg",
    content_type: "MOBILITY",
    tags: ["postpartum", "pelvic floor", "healing"],
  },
  {
    video_id: "NGkggtFGURk",
    url: "https://www.youtube.com/watch?v=NGkggtFGURk",
    title: "OB/GYN's Top 5 Tips for Healing Your Pelvic Floor After Birth",
    thumbnail_url: "https://i.ytimg.com/vi/NGkggtFGURk/hqdefault.jpg",
    content_type: "GUIDE",
    tags: ["postpartum", "pelvic floor", "education"],
  },
  {
    video_id: "eOSS2n8HgV8",
    url: "https://www.youtube.com/watch?v=eOSS2n8HgV8",
    title: "Menopause Strength Workout | Build Muscle & Fitness",
    thumbnail_url: "https://i.ytimg.com/vi/eOSS2n8HgV8/hqdefault.jpg",
    content_type: "FITNESS",
    tags: ["menopause", "strength", "fitness"],
  },
  {
    video_id: "kut4Yh1IIM8",
    url: "https://www.youtube.com/watch?v=kut4Yh1IIM8",
    title: "Free Your Joints in Menopause With This Simple Sequence",
    thumbnail_url: "https://i.ytimg.com/vi/kut4Yh1IIM8/hqdefault.jpg",
    content_type: "MOBILITY",
    tags: ["menopause", "mobility", "joints"],
  },
  {
    video_id: "DU4V5OpLp3s",
    url: "https://www.youtube.com/watch?v=DU4V5OpLp3s",
    title: "The Best Fitness Routines for Each Stage of Menopause",
    thumbnail_url: "https://i.ytimg.com/vi/DU4V5OpLp3s/hqdefault.jpg",
    content_type: "GUIDE",
    tags: ["menopause", "fitness", "education"],
  },
  {
    video_id: "gaP64KJGq9M",
    url: "https://www.youtube.com/watch?v=gaP64KJGq9M",
    title: "Quiet Your Busy Mind | Mindful Moments for Menopause",
    thumbnail_url: "https://i.ytimg.com/vi/gaP64KJGq9M/hqdefault.jpg",
    content_type: "GUIDE",
    tags: ["menopause", "calm", "mindfulness"],
  },
];

const TYPE_TABS = [
  { id: "All",      label: "All"      },
  { id: "Saved",    label: "Saved"    },
  { id: "Videos",   label: "Videos"   },
  { id: "Audio",    label: "Audio"    },
  { id: "FITNESS",  label: "Fitness"  },
  { id: "MOBILITY", label: "Mobility" },
  { id: "GUIDE",    label: "Guides"   },
];

const COLLECTIONS = [
  { id: "sleep",      label: "Sleep"      },
  { id: "pms",        label: "PMS"        },
  { id: "anxiety",    label: "Calm"       },
  { id: "energy",     label: "Energy"     },
  { id: "mobility",   label: "Mobility"   },
  { id: "menopause",  label: "Menopause"  },
  { id: "postpartum", label: "Postpartum" },
  { id: "stress",     label: "Stress"     },
];

const COLLECTION_KEYWORDS = {
  sleep: ["sleep", "wind down", "rest"],
  pms: ["pms", "period", "cramps"],
  anxiety: ["anxiety", "calm", "breathing"],
  energy: ["energy", "fitness", "strength"],
  mobility: ["mobility", "posture", "pelvic floor"],
  menopause: ["menopause"],
  postpartum: ["postpartum", "pregnancy", "recovery", "pelvic floor"],
  stress: ["stress", "focus", "calm", "breathing"],
};

import { canAccessContent } from "@/utils/contentAccess";
const AUDIO_TYPES = ["BREATHWORK", "MEDITATION"];

function getTextHaystack(title, tags) {
  return `${title || ""} ${Array.isArray(tags) ? tags.join(" ") : tags || ""}`.toLowerCase();
}

function matchesCollection(haystack, activeCollection) {
  if (!activeCollection) return true;
  return (COLLECTION_KEYWORDS[activeCollection] || []).some((keyword) => haystack.includes(keyword));
}

function getYoutubeBookmarkId(video) {
  return `youtube:${video.video_id}`;
}

function getCurrentPhase(lastPeriodDate, cycleLength = 28, periodLength = 5) {
  if (!lastPeriodDate) return null;
  const today = new Date();
  const last = parseISO(lastPeriodDate);
  const days = differenceInDays(today, last);
  if (!Number.isFinite(days) || days < 0 || cycleLength <= 0) return null;
  const dayOfCycle = (days % cycleLength) + 1;
  if (dayOfCycle <= periodLength) return "menstrual";
  if (dayOfCycle <= Math.round(cycleLength * 0.4)) return "follicular";
  if (dayOfCycle <= Math.round(cycleLength * 0.55)) return "ovulatory";
  return "luteal";
}

const PHASE_META = { menstrual: "Menstrual", follicular: "Follicular", ovulatory: "Ovulatory", luteal: "Luteal" };

const DEFAULT_FILTERS = { showFreeOnly: false, level: "all", durationBucket: "all" };
const TYPE_ALIASES = { WORKOUT: "FITNESS" };

function sessionType(item) {
  return TYPE_ALIASES[item.content_type] || item.content_type;
}

function matchesFilters(item, filters) {
  if (filters.showFreeOnly && (item.access_tier || "free") !== "free") return false;
  if (filters.level !== "all" && item.level?.toLowerCase() !== filters.level.toLowerCase()) return false;
  if (filters.durationBucket === "all") return true;
  const duration = item.duration_minutes;
  if (!(duration > 0)) return false;
  if (filters.durationBucket === "short") return duration <= 10;
  if (filters.durationBucket === "medium") return duration >= 10 && duration <= 30;
  return duration >= 30;
}

function SessionRail({ title, items, isLocked }) {
  if (!items.length) return null;
  return (
    <section>
      <h2>{title}</h2>
      <div className="explore-row">
        {items.map(item => {
          const locked = isLocked(item);
          const content = (
            <>
              <span className="flex items-center gap-1 text-xs" style={{ color: C.slate }}>
                {locked && <Lock size={14} aria-label="Locked" />}
                {TYPE_TABS.find(tab => tab.id === sessionType(item))?.label || item.content_type}
                {item.duration_minutes > 0 && " · " + item.duration_minutes + " min"}
              </span>
              <strong className="block mt-2 text-sm leading-snug">{item.title}</strong>
            </>
          );
          const key = title + ":" + item.id;
          if (locked) return <div key={key} className="explore-preview">{content}</div>;
          const query = item.content_key ? { key: item.content_key } : { id: item.id };
          return (
            <Link key={key} className="explore-preview" data-explore-result={key}
              to={createPageUrl("ContentPlayer") + "?" + new URLSearchParams(query)}>
              {content}
            </Link>
          );
        })}
      </div>
    </section>
  );
}

export default function Explore() {
  const { user, isAuthenticated } = useAuth();
  const location = useLocation();
  const owner = isAuthenticated && user?.id;
  if (!owner) return <p role="status">Sign in to explore sessions.</p>;
  return <ExploreLibrary key={owner + location.search} owner={owner} />;
}

function ExploreLibrary({ owner }) {
  const location = useLocation();
  const navigate = useNavigate();
  const saved = location.state?.exploreReturn;
  const restored = useRef(saved?.owner === owner ? saved : null);
  const returning = restored.current;
  const params = new URLSearchParams(location.search);
  const requestedType = params.get("type");
  const requestedVideo = requestedType === "Saved" && params.get("video");
  const initialType = TYPE_ALIASES[requestedType] || requestedType;
  const validType = TYPE_TABS.some(tab => tab.id === initialType) || AUDIO_TYPES.includes(initialType);
  const [search, setSearch] = useState(returning?.search ?? "");
  const [activeCollection, setActiveCollection] = useState(returning?.collection ?? null);
  const [activeType, setActiveType] = useState(returning?.type ?? (validType ? initialType : "All"));
  const [filters, setFilters] = useState(returning?.filters ?? DEFAULT_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [content, setContent] = useState([]);
  const [userPlan, setUserPlan] = useState("free");
  const [userProfile, setUserProfile] = useState(null);
  const [bookmarkIds, setBookmarkIds] = useState(new Set());
  const [pending, setPending] = useState(new Set());
  const [saveError, setSaveError] = useState("");
  const [failures, setFailures] = useState([]);
  const [accountError, setAccountError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const filterButton = useRef(null);
  const returnToFilters = useRef(false);
  const searchInput = useRef(null);
  const root = useRef(null);
  const retryButton = useRef(null);
  const videoTarget = useRef(requestedVideo);
  const inFlight = useRef(new Set());

  useEffect(() => {
    document.body.classList.add("fw-clean-page");
    return () => document.body.classList.remove("fw-clean-page");
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const reads = [
        () => base44.entities.ContentItems.list("-created_date", 60),
        () => loadExploreBookmarks(owner),
        () => base44.entities.Entitlements.filter({ user_id: owner }),
        () => base44.entities.UserProfile.filter({ user_id: owner }),
      ];
      const [library, bookmarks, plans, profiles] = await Promise.allSettled(
        reads.map(async read => withTimeout(read())),
      );
      if (cancelled) return;
      // Bookmark verification can finish before a slower profile or entitlement read.
      // Check the account once more before publishing any part of this batch.
      const current = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account").catch(() => null);
      if (cancelled) return;
      if (current?.id !== owner) {
        setAccountError(true);
        return;
      }
      setAccountError(false);
      const failed = [];
      if (Array.isArray(library.value) && library.value.every(item => item?.id)) setContent(library.value);
      else failed.push("sessions");
      if (bookmarks.value instanceof Set) setBookmarkIds(bookmarks.value);
      else failed.push("saved items");
      if (Array.isArray(plans.value) && plans.value.every(row => row?.user_id === owner)) {
        setUserPlan(plans.value[0]?.plan || "free");
      } else {
        setUserPlan("free");
        failed.push("access");
      }
      if (Array.isArray(profiles.value) && profiles.value.every(row => row?.user_id === owner)) {
        setUserProfile(pickProfile(profiles.value));
      } else {
        setUserProfile(null);
        failed.push("phase suggestions");
      }
      setFailures(failed);
      setLoading(false);
    }
    load();
    return () => { cancelled = true; };
  }, [owner, attempt]);

  useLayoutEffect(() => {
    if (!loading && attempt > 0) (retryButton.current || searchInput.current)?.focus({ preventScroll: true });
  }, [attempt, loading]);

  function rememberResult(event) {
    const link = event.target.closest("a");
    const result = link?.closest("[data-explore-result]");
    if (!result || link.target || event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    navigate(location.pathname + location.search, {
      replace: true,
      state: {
        ...location.state,
        exploreReturn: {
          owner, search, collection: activeCollection, type: activeType, filters,
          result: result.dataset.exploreResult,
          scroll: window.scrollY, rail: result.closest(".explore-row")?.scrollLeft,
          topics: root.current.querySelector('[aria-label="Topics"]').scrollLeft,
          types: root.current.querySelector('[aria-label="Session types"]').scrollLeft,
        },
      },
    });
  }

  useLayoutEffect(() => {
    if (loading || !videoTarget.current || restored.current || failures.includes("saved items")) return;
    const target = Array.from(root.current.querySelectorAll("[data-explore-video]"))
      .find(node => node.dataset.exploreVideo === videoTarget.current);
    videoTarget.current = null;
    const button = target?.querySelector("button");
    if (button) {
      button.focus({ preventScroll: true });
      target.scrollIntoView?.({ block: "center" });
    } else {
      setSaveError("This video isn’t in your saved items.");
    }
  }, [loading, failures]);

  useLayoutEffect(() => {
    if (loading || !restored.current) return;
    videoTarget.current = null;
    const entry = restored.current;
    const result = Array.from(root.current.querySelectorAll("[data-explore-result]"))
      .find(node => node.dataset.exploreResult === entry.result);
    if (!result && failures.length) {
      retryButton.current?.focus({ preventScroll: true });
      return;
    }
    restored.current = null;
    root.current.querySelector('[aria-label="Topics"]').scrollLeft = entry.topics || 0;
    root.current.querySelector('[aria-label="Session types"]').scrollLeft = entry.types || 0;
    const rail = result?.closest(".explore-row");
    if (rail) rail.scrollLeft = entry.rail;
    const target = result?.matches("a") ? result : result?.querySelector("a");
    (target || searchInput.current)?.focus({ preventScroll: true });
    if (target && entry.scroll !== window.scrollY) window.scrollTo(0, entry.scroll);
  }, [loading, failures]);

  async function toggleBookmark(item) {
    const { id } = item;
    if (inFlight.current.has(id) || loading || failures.includes("saved items")) return;
    inFlight.current.add(id);
    setPending(new Set(inFlight.current));
    setSaveError("");
    const save = !bookmarkIds.has(id);
    try {
      const confirmed = await saveExploreBookmark(owner, item, save);
      if (confirmed !== save) throw new Error("Bookmark could not be confirmed");
      setBookmarkIds(previous => {
        const next = new Set(previous);
        if (save) next.add(id);
        else next.delete(id);
        return next;
      });
    } catch {
      setSaveError("Couldn’t confirm the change to " + item.title + ". Check saved items and try again.");
    } finally {
      inFlight.current.delete(id);
      setPending(new Set(inFlight.current));
    }
  }

  const isLocked = item => !canAccessContent(item.access_tier, userPlan);
  const term = search.trim().toLowerCase();
  const advanced = filters.showFreeOnly || filters.level !== "all" || filters.durationBucket !== "all";
  const browsing = !term && !activeCollection && activeType === "All" && !advanced;
  function matches(item) {
    const haystack = getTextHaystack(item.title, item.tags);
    if (activeType === "Saved" && !bookmarkIds.has(item.id)) return false;
    if (!haystack.includes(term) || !matchesCollection(haystack, activeCollection)) return false;
    const type = sessionType(item);
    if (activeType === "Audio" && !AUDIO_TYPES.includes(type)) return false;
    if (activeType === "Videos" && AUDIO_TYPES.includes(type)) return false;
    if (!["All", "Saved", "Videos", "Audio"].includes(activeType) && type !== activeType) return false;
    return matchesFilters(item, filters);
  }
  const filteredContent = content.filter(matches);
  const youtubeVideos = YOUTUBE_VIDEOS.map(video => ({ ...video, id: getYoutubeBookmarkId(video) })).filter(matches);
  const audioItems = filteredContent.filter(item => AUDIO_TYPES.includes(item.content_type));
  const libraryVideoItems = filteredContent.filter(item => !AUDIO_TYPES.includes(item.content_type));
  const hasAnyResults = filteredContent.length > 0 || youtubeVideos.length > 0;
  const phase = userProfile && getCurrentPhase(
    userProfile.last_period_start_date, userProfile.cycle_avg_length, userProfile.period_length,
  );
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const phaseContent = phase
    ? content.filter(item => Array.isArray(item.cycle_phases) && item.cycle_phases.includes(phase)).slice(0, 8)
    : [];
  const newThisWeek = content.filter(item => (item.created_date || item.created_at || "") >= weekAgo).slice(0, 6);
  const quickItems = content.filter(item => item.duration_minutes > 0 && item.duration_minutes <= 5).slice(0, 8);
  const bookmarkProps = item => ({
    bookmarked: bookmarkIds.has(item.id),
    bookmarkPending: loading || pending.has(item.id) || failures.includes("saved items"),
    onToggleBookmark: () => toggleBookmark(item),
  });

  function clearAll() {
    setSearch("");
    setActiveType("All");
    setActiveCollection(null);
    setFilters(DEFAULT_FILTERS);
    searchInput.current?.focus();
  }
  function closeFilters() {
    returnToFilters.current = true;
    setShowFilters(false);
  }
  useLayoutEffect(() => {
    if (!showFilters && returnToFilters.current) {
      returnToFilters.current = false;
      filterButton.current?.focus({ preventScroll: true });
    }
  }, [showFilters]);

  if (accountError) return (
    <div className="fw-clean min-h-screen p-5" style={{ ...CLEAN_BG, color: C.ink, fontFamily: UI }}>
      <style>{CLEAN_CSS + CLEAN_PAGE_CSS}</style>
      <p role="alert">We couldn’t verify your account. Please try again.</p>
      <button className="min-h-11 px-4 rounded-xl mt-4" style={{ background: C.ink, color: C.surface }}
        onClick={() => setAttempt(value => value + 1)}>Retry</button>
    </div>
  );

  return (
    <div ref={root} onClickCapture={rememberResult} className="fw-clean fw-explore min-h-screen"
      style={{ ...CLEAN_BG, color: C.ink, fontFamily: UI, paddingBottom: "var(--fw-sheet-safe, 112px)" }}>
      <style>{CLEAN_CSS + CLEAN_PAGE_CSS + `
        .fw-explore header { padding: calc(env(safe-area-inset-top, 0px) + 14px) 0 12px; }
        .fw-explore h2 { font-size: 18px; margin-bottom: 12px; }
        .fw-explore .explore-row { display: flex; gap: 10px; overflow-x: auto; scroll-snap-type: x proximity;
          scrollbar-width: none; padding: 4px 4px 8px; margin: 0 -4px; }
        .fw-explore .explore-row > * { flex-shrink: 0; scroll-snap-align: start; }
        .fw-explore .explore-row button, .fw-explore .explore-control {
          border: 1px solid ${C.hair}; background: ${C.surface}; padding: 0 14px; min-height: 44px;
          min-width: 44px; border-radius: 14px; color: ${C.ink}; font-size: 14px; font-weight: 600; }
        .fw-explore button[aria-pressed=true] { color: white; background: ${C.ink}; border-color: ${C.ink}; }
        .fw-explore .explore-preview { color: ${C.ink}; background: ${C.surface}; border: 1px solid ${C.hair};
          width: 166px; border-radius: 16px; padding: 14px; overflow-wrap: anywhere; }
        .fw-explore :is(button, a, input):focus-visible { outline: 3px solid ${C.crimson}; outline-offset: -3px; }
        .fw-explore :is(button, a, input) { scroll-margin: 16px 0 var(--fw-sheet-safe, 112px); }
        .fw-explore input[type=search]::-webkit-search-cancel-button { display: none; }
      `}</style>
      <div className="max-w-screen-lg mx-auto px-4">
        <header>
          <h1 className="text-2xl leading-tight mb-4 pr-14">Explore</h1>
          <div role="search" className="flex gap-2 mb-2">
            <div className="flex items-center gap-2 flex-1 min-w-0 rounded-2xl pl-3"
              style={{ background: C.surface, border: "1px solid " + C.hair }}>
              <Search size={18} aria-hidden color={C.slate} />
              <input ref={searchInput} type="search" aria-label="Search sessions and topics"
                className="flex-1 min-w-0 bg-transparent text-base min-h-11"
                placeholder="Search sessions, topics…" value={search} onChange={event => setSearch(event.target.value)} />
              {search && (
                <button className="w-11 h-11 grid place-items-center" aria-label="Clear search"
                  onClick={() => { setSearch(""); searchInput.current?.focus(); }}>
                  <X size={18} aria-hidden />
                </button>
              )}
            </div>
            <button ref={filterButton} aria-label="Filters" aria-expanded={showFilters} aria-pressed={advanced}
              className="explore-control" onClick={() => setShowFilters(true)}>
              <SlidersHorizontal size={18} aria-hidden />
            </button>
          </div>
          <div role="group" aria-label="Topics" className="explore-row">
            {COLLECTIONS.map(topic => (
              <button key={topic.id} aria-pressed={activeCollection === topic.id}
                onClick={() => setActiveCollection(activeCollection === topic.id ? null : topic.id)}>
                {topic.label}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Session types" className="explore-row">
            {TYPE_TABS.map(tab => (
              <button key={tab.id} aria-pressed={activeType === tab.id} onClick={() => setActiveType(tab.id)}>
                {tab.label}
              </button>
            ))}
            {AUDIO_TYPES.includes(activeType) && (
              <button aria-pressed onClick={() => setActiveType("Audio")}>
                {activeType === "MEDITATION" ? "Meditation" : "Breathwork"}
              </button>
            )}
          </div>
          {!browsing && <button className="min-h-11 text-sm font-semibold" onClick={clearAll}>Clear all</button>}
        </header>
        {saveError && (
          <div role="alert" className="fixed inset-x-4 z-20 mx-auto max-w-md rounded-2xl p-3 text-sm flex items-center gap-2"
            style={{ bottom: "var(--fw-sheet-safe, 112px)", background: C.surface, color: C.crimson, border: "1px solid " + C.hair }}>
            <p>{saveError}</p>
            <button className="w-11 h-11 shrink-0 grid place-items-center" aria-label="Dismiss"
              onClick={() => setSaveError("")}><X size={18} aria-hidden /></button>
          </div>
        )}
        {failures.length > 0 && (
          <div role="alert" className="mb-4 flex items-center gap-3 text-sm">
            <p>Couldn’t load {failures.join(", ")}.</p>
            <button ref={retryButton} className="explore-control" disabled={loading || pending.size > 0}
              onClick={() => { setLoading(true); setAttempt(value => value + 1); }}>Retry</button>
          </div>
        )}
        <div className="space-y-7">
          {loading ? <p role="status" style={{ color: C.slate }}>Loading sessions…</p> : (
            <>
              {browsing && (
                <>
                  {phase && <SessionRail title={"For your phase · " + PHASE_META[phase]} items={phaseContent} isLocked={isLocked} />}
                  <SessionRail title="New this week" items={newThisWeek} isLocked={isLocked} />
                  <SessionRail title="Quick sessions ≤ 5 min" items={quickItems} isLocked={isLocked} />
                </>
              )}
              {!hasAnyResults && !failures.length && (
                <p role="status" className="rounded-2xl p-6 text-center text-sm" style={{ background: C.surface }}>
                  {activeType === "Saved" && !bookmarkIds.size ? "Your saved sessions and videos will appear here." : "No matches. Try another search or clear your filters."}
                </p>
              )}
              {youtubeVideos.length > 0 && (
                <section>
                  <h2>YouTube videos</h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {youtubeVideos.map(video => (
                      <div key={video.id} data-explore-video={video.video_id}>
                        <YouTubeVideoCard video={video} {...bookmarkProps(video)} />
                      </div>
                    ))}
                  </div>
                </section>
              )}
              {[["Audio sessions", audioItems], ["App sessions", libraryVideoItems]].map(([title, items]) => (
                items.length > 0 && (
                  <section key={title}>
                    <h2>{title}</h2>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                      {items.map(item => (
                        <div key={item.id} data-explore-result={"card:" + item.id} className="min-w-0">
                          <ExploreContentCard item={item} locked={isLocked(item)}
                            isAudio={AUDIO_TYPES.includes(item.content_type)} {...bookmarkProps(item)} />
                        </div>
                      ))}
                    </div>
                  </section>
                )
              ))}
              {browsing && (
                <Link to="/ProgramsHub" className="explore-control inline-flex items-center" data-explore-result="programs">
                  Browse programs
                </Link>
              )}
            </>
          )}
        </div>
      </div>
      {showFilters && (
        <FilterDrawer filters={filters} onApply={next => { setFilters(next); closeFilters(); }} onClose={closeFilters} />
      )}
    </div>
  );
}
