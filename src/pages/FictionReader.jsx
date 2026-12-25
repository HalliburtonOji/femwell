import { useEffect, useState, useMemo, useCallback, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { returnToLifestyleSource } from "@/lib/lifestyleAppearance";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { readFictionSource } from "@/components/lifestyle/readStorySource";
import DailyStoryReader, { TEXT_SIZES } from "@/components/lifestyle/DailyStoryReader";
import { buildBookChapters } from "@/components/lifestyle/bookChapters";
import { getBookCover } from "@/utils/bookCover";

// One exact edition per route. DailyStoryReader measures the real text
// against the viewport and restores a paragraph within its chapter.
export default function FictionReader() {
  const location = useLocation();
  const { user } = useAuth();
  // This route stays mounted when only ?id= changes. Give each edition its own
  // fetch, cover and reader state so a late reply cannot replace another story.
  return <FictionReaderEdition key={JSON.stringify([location.key, location.search, user?.id])} routeSearch={location.search} ownerId={user?.id} />;
}

function FictionReaderEdition({ routeSearch, ownerId }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const params = new URLSearchParams(routeSearch);
  const calm = true;
  const fromMain = params.get("from") === "lifestyle-main";
  const requestedSection = params.get("return_section");
  const originSection = ["read", "yours", "books"].includes(requestedSection) ? requestedSection : "books";
  const fromToday = params.get("from") === "today";
  const savedTab = params.get("saved_tab");
  const fromSaved = params.get("via") === "saved" && ["ADVICE", "LIFESTYLE", "CONTENT", "PROGRAM", "JOURNAL", "EVENT"].includes(savedTab);
  const savedOrigin = fromMain ? "lifestyle-main" : params.get("from") === "lifestyle-ideas" ? "lifestyle-ideas" : "saved";
  const backTo = fromSaved ? `/Saved?tab=${savedTab}&appearance=calm&from=${savedOrigin}` : fromToday ? "/Today" : `/Lifestyle?section=${originSection}`;
  const goBack = () => returnToLifestyleSource(navigate, state, backTo);
  const [item, setItem] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showReader, setShowReader] = useState(false);
  const coverAction = useRef(null);
  const returningToCover = useRef(false);
  useLayoutEffect(() => {
    if (!showReader && returningToCover.current && coverAction.current) {
      returningToCover.current = false;
      coverAction.current.focus();
    }
  }, [showReader]);
  const [retryKey, setRetryKey] = useState(0);

  // textSize is owned HERE so we can re-paginate chapters whenever the user
  // changes size. The DailyStoryReader receives it as a controlled prop.
  const [textSize, setTextSize] = useState(() => {
    try {
      const stored = localStorage.getItem("fw_reader_text_size") || "m";
      return TEXT_SIZES.includes(stored) ? stored : "m";
    } catch { return "m"; }
  });
  const handleTextSizeChange = useCallback((next) => {
    if (TEXT_SIZES.includes(next)) setTextSize(next);
  }, []);

  const itemId = useMemo(() => {
    const values = new URLSearchParams(routeSearch).getAll("id");
    return values.length === 1 ? values[0]?.trim() : null;
  }, [routeSearch]);

  const retry = () => {
    setError("");
    setLoading(true);
    setRetryKey((key) => key + 1);
  };

  useEffect(() => {
    if (!ownerId) {
      setError("Sign in to open this story.");
      setLoading(false);
      return;
    }
    if (!itemId) {
      setError("Missing story id.");
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const rec = await readFictionSource(itemId, ownerId);
        if (cancelled) return;
        if (!rec) {
          setError("Story not found.");
          setLoading(false);
          return;
        }
        setItem(rec);
        setLoading(false);
      } catch {
        if (cancelled) return;
        setError("The story didn't load. Give it another go.");
        setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [itemId, ownerId, retryKey]);

  // Reader v3: ONE entry per chapter; the reader measures + paginates each body to the
  // viewport. Shared with the in-place Lifestyle reader via buildBookChapters (one source).
  const chapters = useMemo(() => buildBookChapters(item), [item]);
  const target = params.getAll("chapter").length > 1 ? "" : params.get("chapter");
  const requested = target && /^[1-9]\d*$/.test(target) ? Number(target) - 1 : null;

  if (loading) {
    return (
      <Frame calm={calm} onBack={goBack}>
        <p style={emptyStyle}>Loading the story…</p>
      </Frame>
    );
  }
  if (error) {
    return (
      <Frame calm={calm} onBack={goBack}>
        <div role="alert" className="fw-fiction-state">
          <h2 style={errorTitleStyle}>We couldn't open this story.</h2>
          <p style={emptyStyle}>{error}</p>
          {ownerId && itemId && <button type="button" style={retryButtonStyle} onClick={retry}><RefreshCw size={16} /> Try again</button>}
        </div>
      </Frame>
    );
  }
  if (target !== null && (requested === null || !chapters[requested])) {
    return <Frame calm={calm} onBack={goBack}>
      <p role="alert" style={emptyStyle}>This chapter isn’t available in this edition.</p>
      <button type="button" style={retryButtonStyle} onClick={retry}>Try again</button>
    </Frame>;
  }
  if (!chapters.some((chapter) => String(chapter.body || "").trim())) {
    return (
      <Frame calm={calm} onBack={goBack}>
        <h2 style={errorTitleStyle}>This story has no readable text yet.</h2>
        <p style={emptyStyle}>It may still be being written. Check back soon.</p>
      </Frame>
    );
  }

  // Cover page first, then the paginated pages.
  if (!showReader) {
    const chapterCount = chapters.length;
    return (
      <Frame calm={calm} onBack={goBack}>
        <CoverPage
          item={item}
          calm={calm}
          chapterCount={chapterCount}
          actionRef={coverAction}
          onOpen={() => setShowReader(true)}
        />
      </Frame>
    );
  }

  // Reader v4: when the book is open, the reader IS the page. No Frame
  // wrapper — Frame's chrome (header, padding) would push the page taller
  // than the viewport and re-introduce scroll. The reader's own ← button
  // calls onExit to return to the cover.
  return (
    <DailyStoryReader
      source={{ kind: "book", items: chapters, currentIndex: 0 }}
      totalCount={chapters.length}
      textSize={textSize}
      onTextSizeChange={handleTextSizeChange}
      defaultImmersive
      cleanPreview={calm}
      onExit={() => {
        returningToCover.current = true;
        setShowReader(false);
      }}
      ownerId={ownerId}
      bookId={item?.id}
      goToChapter={requested}
    />
  );
}

// ─── Cover page ──────────────────────────────────────────────────────────────
function CoverPage({ item, chapterCount, onOpen, actionRef, calm = false }) {
  const { gradient, accent, initial } = getBookCover(item.title);
  const subtitle = item.summary || item.why_it_matters || "";
  const tags = Array.isArray(item.tags) ? item.tags.slice(0, 3) : [];
  // DailyStoryReader measures pages after opening against the actual viewport
  // and text settings. Chapter count is known here; page count is not.
  const cta = chapterCount > 1 ? `Open book · ${chapterCount} chapters` : "Open story";
  return (
    <div style={coverShellStyle} className={calm ? "fw-clean-fiction-cover" : undefined}>
      <div style={{ ...coverArtStyle, background: gradient }}>
        <span style={{ ...coverInitialStyle, color: accent }}>{initial}</span>
        <div style={coverTextStyle}>
          <p style={calm ? { ...coverEyebrowStyle, fontSize: 12 } : coverEyebrowStyle}>FemWell Fiction</p>
          <h2 className="fw-heading" style={coverTitleStyle}>{item.title}</h2>
          {subtitle && (
            <p style={coverSubtitleStyle}>{subtitle}</p>
          )}
          <p style={coverByStyle}>By FemWell Fiction</p>
        </div>
      </div>
      {tags.length > 0 && (
        <div style={tagsRowStyle}>
          {tags.map((t) => (
            <span key={t} style={calm ? { ...tagPillStyle, fontSize: 12 } : tagPillStyle}>{t}</span>
          ))}
        </div>
      )}
      <button ref={actionRef} type="button" onClick={onOpen} style={openButtonStyle}>
        {cta}
      </button>
    </div>
  );
}

// ─── Frame ───────────────────────────────────────────────────────────────────
function Frame({ children, onBack, calm = false }) {
  return (
    <div className={calm ? "fw-clean-fiction-frame" : undefined} style={{ minHeight: "100vh", paddingBottom: 80, background: calm ? "#F5F4F1" : "#ECE7DA" }}>
      <div style={calm ? {...frameHeaderStyle,background:"#fff",borderBottom:"1px solid #EAE7E0"} : frameHeaderStyle}>
        <div style={calm ? { ...frameHeaderInnerStyle, paddingTop: 72 } : frameHeaderInnerStyle}>
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            style={calm ? {...backButtonStyle,background:"#fff",border:"1px solid #EAE7E0",width:44,height:44,color:"#51444e"} : backButtonStyle}
          >
            <ArrowLeft size={16} />
          </button>
          <h1 className="fw-display" style={calm ? {fontFamily:"Ephesis, cursive",fontWeight:400,fontSize:42,color:"#7a1a12",margin:0,textShadow:"none",filter:"none"} : { fontSize: 32, margin: 0 }}>{calm ? "Books" : "Library"}</h1>
        </div>
      </div>
      <div style={frameBodyStyle}>{children}</div>
    </div>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────
const emptyStyle = {
  padding: "40px 24px",
  textAlign: "center",
  fontSize: 14,
  color: "#2E261B",
};
const retryButtonStyle = {
  display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
  minHeight: 44, margin: "0 auto 28px", padding: "10px 18px",
  borderRadius: 999, border: "1px solid #D8CFBC", background: "#fff",
  color: "#191510", fontSize: 14, fontWeight: 600, cursor: "pointer",
};
const errorTitleStyle = {
  fontWeight: 400,
  fontSize: 22,
  color: "#7A1A12",
  margin: "40px 0 6px",
  textAlign: "center",
};

const frameHeaderStyle = {
  position: "sticky", top: 0, zIndex: 30,
  background: "rgba(250,248,245,0.97)",
  backdropFilter: "blur(20px)",
  borderBottom: "1px solid #D8CFBC",
};
const frameHeaderInnerStyle = {
  maxWidth: 760, margin: "0 auto",
  padding: "16px 20px",
  display: "flex", alignItems: "center", gap: 12,
};
const backButtonStyle = {
  width: 36, height: 36, borderRadius: 9999,
  border: "1px solid #D8CFBC",
  background: "#ECE7DA",
  color: "#7A1A12",
  cursor: "pointer",
  display: "flex", alignItems: "center", justifyContent: "center",
};
const frameBodyStyle = { maxWidth: 760, margin: "0 auto", padding: "20px" };

const coverShellStyle = {
  display: "flex", flexDirection: "column", alignItems: "stretch", gap: 18,
  maxWidth: 460, margin: "0 auto",
};
const coverArtStyle = {
  position: "relative",
  aspectRatio: "3/4",
  borderRadius: 22,
  overflow: "hidden",
  boxShadow:
    "0 2px 4px rgba(43,30,22,0.08), 0 12px 28px rgba(43,30,22,0.16), 0 28px 64px rgba(43,30,22,0.10)",
};
const coverInitialStyle = {
  position: "absolute",
  top: "20%", left: "50%",
  transform: "translate(-50%, -50%)",
  fontWeight: 300,
  fontSize: "clamp(160px, 38vw, 240px)",
  lineHeight: 1,
  letterSpacing: "-0.05em",
  userSelect: "none",
};
const coverTextStyle = {
  position: "absolute", left: 24, right: 24, bottom: 28,
  textAlign: "center",
  color: "rgba(255,250,242,0.96)",
};
const coverEyebrowStyle = {
  fontWeight: 700,
  fontSize: 11,
  letterSpacing: "0.16em",
  textTransform: "uppercase",
  color: "rgba(255,250,242,0.78)",
  margin: "0 0 10px",
};
const coverTitleStyle = {
  lineHeight: 1.1,
  margin: "0 0 10px",
  color: "#FFF9F0",
  textShadow: "0 1px 3px rgba(0,0,0,0.20)",
};
const coverSubtitleStyle = {
  fontStyle: "italic",
  fontWeight: 400,
  fontSize: 14,
  lineHeight: 1.4,
  margin: "0 0 12px",
  color: "rgba(255,250,242,0.86)",
  textShadow: "0 1px 2px rgba(0,0,0,0.20)",
};
const coverByStyle = {
  fontSize: 12,
  fontWeight: 500,
  letterSpacing: "0.06em",
  color: "rgba(255,250,242,0.74)",
  margin: 0,
};
const tagsRowStyle = {
  display: "flex",
  flexWrap: "wrap",
  gap: 8,
  justifyContent: "center",
};
const tagPillStyle = {
  fontSize: 11,
  fontWeight: 600,
  letterSpacing: "0.04em",
  color: "#2E261B",
  background: "rgba(58,44,26,0.05)",
  padding: "5px 11px",
  borderRadius: 9999,
  border: "1px solid var(--ink-line, rgba(43,30,22,0.08))",
};
const openButtonStyle = {
  fontWeight: 600,
  fontSize: 14,
  letterSpacing: "0.02em",
  color: "#ECE7DA",
  background: "#BC2E27",
  border: "none",
  borderRadius: 9999,
  padding: "14px 22px",
  cursor: "pointer",
  alignSelf: "center",
  minHeight: 44,
  boxShadow: "0 2px 8px rgba(212,94,82,0.30)",
};
