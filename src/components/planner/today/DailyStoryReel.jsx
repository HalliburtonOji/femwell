import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { settingsAccount } from "@/components/profile/profileData";
import { withTimeout } from "@/utils/safeEntity";
import { fetchStoryChapters, chapterForDay, chapterForHer, isChapterRead } from "@/components/lifestyle/dailyStory";

// ─────────────────────────────────────────────────────────────────────────────
// DailyStoryReel — Today-A T-A3 (MP-Today-A).
//
// Horizontal swipe carousel below the Pillars Deck on /Today. Surfaces
// (i) today's Daily Story segment (DailyStory entity, today's day_number)
// when one is available, and (ii) up to 5 phase-tagged LifestyleItems the
// user hasn't read yet — 4 minimum, 6 maximum per spec default #6.
//
// Card shape: 300×420 (mobile) / wider on tablet+ via responsive max-width.
// Cover image area at top with the `image_url` from the row, falling back
// to a phase-tinted gradient when image is missing. Body section under the
// image carries the eyebrow + Fraunces title + meta line.
//
// Reads = phase tag uses cycleInfo.phase when known; falls back to "any"
// when the user hasn't logged a period yet. Opening the reel is a preview.
// The reader records completion separately for the verified account.
//
// Spec ref: claude-state/base44_mps/2026-05-15_today_redesign_A/spec.md §T-A3.
// ─────────────────────────────────────────────────────────────────────────────

// Le Menu × Phase Sun — saturated phase gradients (applied 2026-05-16).
const PHASE_GRADIENTS = {
  menstrual:  "linear-gradient(135deg, #9A2845AA 0%, #4A2868AA 100%)",
  follicular: "linear-gradient(135deg, #D4745AAA 0%, #9A2845AA 100%)",
  ovulatory:  "linear-gradient(135deg, #C8A040AA 0%, #D4745AAA 100%)",
  luteal:     "linear-gradient(135deg, #7B5E9AAA 0%, #4A2868AA 100%)",
  none:       "linear-gradient(135deg, #C8A040AA 0%, #7B5E9AAA 100%)",
};

// Roman course numerals — match the Le Menu chapter eyebrow style.
const PHASE_ROMAN = {
  menstrual:  "I",
  follicular: "II",
  ovulatory:  "III",
  luteal:     "IV",
};

const itemKey = (owner, id) => "fw_read_lifestyle_v2_" + JSON.stringify([owner, id]);

function isRead(key) {
  try { return localStorage.getItem(key) === "1"; } catch { return false; }
}

function markRead(key) {
  try { localStorage.setItem(key, "1"); } catch { /* noop */ }
}

function fmtRelativeDate(dateStr) {
  if (!dateStr) return "";
  const diff = Date.now() - new Date(dateStr).getTime();
  const days = Math.floor(diff / 86400000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

export default function DailyStoryReel({ cycleInfo }) {
  const { user } = useAuth();
  if (!user?.id) return null;
  return <Reel key={user.id} owner={user.id} cycleInfo={cycleInfo} />;
}

function Reel({ owner, cycleInfo }) {
  const navigate = useNavigate();
  const location = useLocation();
  const phase = cycleInfo?.phase || null;
  const rail = useRef(null);
  const active = useRef(false);
  const busy = useRef(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const [dailyStory, setDailyStory] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  // Fetch today's DailyStory segment + a window of phase-tagged Lifestyle
  // items in parallel. Both are cheap reads; we filter unread client-side.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    (async () => {
      try {
        await settingsAccount(owner);
        if (cancelled) return;
        const [storyResult, lifestyleResult] = await Promise.allSettled([
          fetchStoryChapters(),
          withTimeout(base44.entities.LifestyleItems.filter({ status: "PUBLISHED" }, "-published_at", 40), 6000, "Lifestyle"),
        ]);
        await settingsAccount(owner);
        if (cancelled) return;
        const chapters = storyResult.value || [];
        const allItems = lifestyleResult.value || [];
        const date = new Date();
        setDailyStory(chapterForHer(chapters, chapterForDay(chapters, date), date, owner));
        setError(storyResult.status === "rejected" || lifestyleResult.status === "rejected" || !Array.isArray(allItems));

        // Phase-match (when known) + exclude already-read locally.
        const phaseFilter = phase
          ? (it) => Array.isArray(it.phase_tags) && it.phase_tags.includes(phase)
          : () => true;
        const candidates = (Array.isArray(allItems) ? allItems : [])
          .filter(it => it?.id && it.title && it.status === "PUBLISHED" &&
            (!it.user_id || it.user_id === owner) && (!it.owner_id || it.owner_id === owner) &&
            !["FEMWELL_FICTION_PERSONAL", "FEMWELL_AI_USER_REQUEST"].includes(it.provider) &&
            (!Array.isArray(it.tags) || it.tags.every(tag => typeof tag !== "string" || !tag.startsWith("user:") || tag === "user:" + owner)))
          .filter(phaseFilter)
          .filter(it => !isRead(itemKey(owner, it.id)))
          .slice(0, 6);
        setItems(candidates);
      } catch {
        if (!cancelled) { setDailyStory(null); setItems([]); setError(true); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [owner, phase, attempt]);

  // Build the final card list: Daily Story first (when present), then up
  // to 5 lifestyle items. 4 minimum / 6 maximum per spec default #6.
  const cards = useMemo(() => {
    const out = [];
    if (dailyStory) {
      out.push({
        kind: "daily-story",
        id: dailyStory.id,
        title: dailyStory.series_title || "Today's chapter",
        eyebrow: `DAILY STORY · DAY ${dailyStory.day_number}`,
        meta: isChapterRead(dailyStory.id, owner) ? "Read again" : "Read your next chapter",
        gradient: dailyStory.image_gradient || PHASE_GRADIENTS[phase || "none"],
        image: null,
        body: dailyStory.segment_text || "",
      });
    }
    const room = Math.max(0, 6 - out.length);
    for (const it of items.slice(0, room)) {
      out.push({
        kind: "lifestyle",
        id: it.id,
        title: it.title,
        eyebrow: (it.media_type || "ARTICLE").toString().toUpperCase(),
        meta: [it.source_name, fmtRelativeDate(it.published_at)].filter(Boolean).join(" · "),
        gradient: PHASE_GRADIENTS[phase || "none"],
        image: it.image_url || null,
        body: "",
        mediaType: it.media_type,
      });
    }
    return out;
  }, [dailyStory, items, phase, owner]);

  useLayoutEffect(() => {
    const source = location.state?.storyReelReturn;
    if (loading || source?.owner !== owner || !rail.current) return;
    const button = [...rail.current.querySelectorAll("button")].find(node => node.dataset.story === source.id);
    rail.current.scrollLeft = source.left;
    (button || rail.current.querySelector("button"))?.focus({ preventScroll: true });
  }, [loading, location.state, owner]);

  const handleTap = async card => {
    if (busy.current) return;
    busy.current = true;
    try {
      await settingsAccount(owner);
      if (!active.current) return;
      const id = encodeURIComponent(card.id);
      const story = card.kind === "daily-story";
      const href = story ? "/Lifestyle?tab=daily_story&open=" + id
        : String(card.mediaType || "").toUpperCase() === "FICTION_CHAPTER" ? "/FictionReader?id=" + id
        : "/Lifestyle?tab=for_you&open=" + id;
      if (!story) markRead(itemKey(owner, card.id));
      navigate(location, { replace: true, state: { ...location.state, storyReelReturn: {
        owner, id: String(card.id), left: rail.current?.scrollLeft || 0,
      } } });
      navigate(href, { state: { fromTodayStory: story } });
    } catch {
      if (active.current) {
        setDailyStory(null);
        setItems([]);
        setError(true);
      }
    } finally {
      busy.current = false;
    }
  };

  if (loading) {
    // Reserve vertical room so the page doesn't reflow when cards arrive.
    return <div style={{ minHeight: 140 }} aria-hidden="true" />;
  }

  // Empty state — when no daily story and no unread lifestyle items, render
  // a single "All caught up" card that links to Lifestyle.
  if (cards.length === 0 && !error) {
    return (
      <section aria-label="Daily reading reel" style={reelStyle}>
        <button type="button" onClick={() => navigate("/Lifestyle?tab=for_you")} style={cardStyle("emptyCaughtUp", PHASE_GRADIENTS.none, null)}>
          <div style={coverStyle(PHASE_GRADIENTS.none, null)}>
            <span style={badgeStyle}>ALL CAUGHT UP</span>
          </div>
          <div style={cardBodyStyle}>
            <p style={eyebrowStyle}>WELL DONE</p>
            <h3 style={titleStyle}>You're up to date</h3>
            <p style={metaStyle}>Head to Lifestyle for more →</p>
          </div>
        </button>
      </section>
    );
  }

  // Le Menu × Phase Sun — course prefix on the section header
  const roman = phase ? PHASE_ROMAN[phase] : null;
  const reelHead = roman ? `${roman} · For you today` : "For you today";

  return (
    <section aria-label="Daily reading reel" style={reelStyle}>
      <p style={reelHeadStyle}>{reelHead}</p>
      {error && <p role="alert">Some reading choices couldn’t load. <button style={{ minHeight: 44 }}
        onClick={() => setAttempt(value => value + 1)}>Try again</button></p>}
      <div ref={rail} style={scrollRowStyle} className="fw-no-scrollbar">
        {cards.map((card, idx) => (
          <button
            key={`${card.kind}-${card.id}`}
            type="button"
            data-story={card.id}
            onClick={() => handleTap(card)}
            aria-label={`${card.kind === "daily-story" ? "Daily Story" : "Article"}: ${card.title}`}
            style={cardStyle(card.id, card.gradient, card.image, idx)}
          >
            <div style={coverStyle(card.gradient, card.image)}>
              {card.kind === "daily-story" && <span style={badgeStyle}>DAILY STORY</span>}
            </div>
            <div style={cardBodyTintStyle(idx)}>
              <p style={eyebrowStyle}>
                {roman ? <span style={{ color: "#7B5E9A", fontWeight: 700 }}>{roman} · </span> : null}
                {card.eyebrow}
              </p>
              <h3 style={titleStyle}>{card.title}</h3>
              <p style={metaStyle}>{card.meta}</p>
            </div>
          </button>
        ))}
      </div>
      <style>{`.fw-no-scrollbar::-webkit-scrollbar{display:none}.fw-no-scrollbar{scrollbar-width:none}`}</style>
    </section>
  );
}

// ─── Styles ─────────────────────────────────────────────────────────────────
const reelStyle = {
  marginBottom: 14,
};
// Le Menu × Phase Sun — italic gold-deep section header, course-prefixed.
const reelHeadStyle = {
  fontSize: 11,
  fontStyle: "italic",
  fontWeight: 600,
  letterSpacing: "0.22em",
  textTransform: "uppercase",
  color: "#A6862B",
  margin: "0 0 8px",
};
const scrollRowStyle = {
  display: "flex",
  gap: 12,
  overflowX: "auto",
  scrollSnapType: "x mandatory",
  WebkitOverflowScrolling: "touch",
  paddingBottom: 4,
};
// Le Menu × Phase Sun — cream paper cards with espresso ink (applied 2026-05-16).
// Polish pass: alternating cream tints so adjacent cards are distinguishable when scrolling.
const CARD_TINTS = ["#F4EDDB", "#F8F2E4", "#F0E8D0"];
function cardStyle(_id, gradient, image, idx = 0) {
  return {
    flex: "0 0 240px",
    height: 320,
    borderRadius: 16,
    border: "1px solid rgba(58,44,26,0.10)",
    overflow: "hidden",
    background: image ? CARD_TINTS[idx % CARD_TINTS.length] : gradient,
    boxShadow: "0 2px 6px rgba(58,44,26,0.06)",
    cursor: "pointer",
    scrollSnapAlign: "start",
    display: "flex",
    flexDirection: "column",
    padding: 0,
    textAlign: "left",
  };
}
function cardBodyTintStyle(idx = 0) {
  return { ...cardBodyStyle, background: CARD_TINTS[idx % CARD_TINTS.length] };
}
function coverStyle(gradient, image) {
  return {
    position: "relative",
    width: "100%",
    height: 168,
    background: image ? `center / cover no-repeat url(${image})` : gradient,
    flexShrink: 0,
  };
}
const badgeStyle = {
  position: "absolute",
  top: 10,
  left: 10,
  padding: "4px 10px",
  borderRadius: 9999,
  background: "rgba(20,16,32,0.55)",
  color: "var(--cream, #FFFAF5)",
  fontSize: 10,
  fontWeight: 700,
  letterSpacing: "0.12em",
};
// Le Menu × Phase Sun — cream card body, espresso ink, gold-deep eyebrow.
const cardBodyStyle = {
  padding: "12px 14px 14px",
  flex: 1,
  display: "flex",
  flexDirection: "column",
  gap: 4,
  background: "#FBF6E6",
};
const eyebrowStyle = {
  fontSize: 9.5,
  fontWeight: 700,
  textTransform: "uppercase",
  letterSpacing: "0.18em",
  color: "#A6862B",
  margin: 0,
};
const titleStyle = {
  fontSize: 17,
  fontWeight: 500,
  fontStyle: "italic",
  lineHeight: 1.25,
  color: "#3A2C1A",
  letterSpacing: "-0.012em",
  margin: 0,
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
};
const metaStyle = {
  fontSize: 11,
  color: "#8A7458",
  margin: "auto 0 0",
};
