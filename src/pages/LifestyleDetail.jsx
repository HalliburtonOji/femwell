import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { readLifestyleFindAuthority as readFindAuthority } from "@/lib/savedCollections";
import { completeSavedReceipt } from "@/lib/savedReceipt";
import { ArrowLeft, Bookmark, BookmarkCheck, Heart, HeartOff, Loader2, PlayCircle } from "lucide-react";
import { format } from "date-fns";
import { getCategoryGradient, attachFallbackOverlay } from "@/utils/imageFallback";
import ContentActionBar from "@/components/common/ContentActionBar";
import { AccountResumeOwner } from "@/components/common/AccountResume";
import ShareButton from "@/components/share/ShareButton";
import ReadingColumn, { readTimeLabel, countWords } from "@/components/brand/ReadingColumn";
import { FloraAudio } from "@/components/brand/expandCards";
import useReadingPlace from "@/components/lifestyle-elite/useReadingPlace";
import { isOwnLifestyleDetailUrl } from "@/lib/editorialRelease";
import { mediaDirectoryParams, returnToLifestyleSource } from "@/lib/lifestyleAppearance";
import { availableEpisodeSource, knownUnplayableAudio } from "@/data/lifestyleMediaAvailability";
import { withTimeout } from "@/utils/safeEntity";
import { readSettingsProfile } from "@/components/profile/profileData";
import { hasAiConsent } from "@/utils/consent";
import { freshAccount, isReaderFiction, storyScope, readStorySource } from "@/components/lifestyle/readStorySource";
import "./LifestyleDetailCalm.css";

// Map a content category to the best-fit whole-life Community room (default: the Lounge).
const CATEGORY_ROOM = {
  love: "love", relationships: "love", dating: "love", sex: "love",
  money: "money", career: "money", work: "money", finance: "money",
  style: "style", fashion: "style", beauty: "style",
  health: "health", wellness: "lounge", mind: "lounge", body: "lounge",
};
const roomForCategory = (cat) => CATEGORY_ROOM[String(cat || "").toLowerCase()] || "lounge";

function safeExternalUrl(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

function youtubeId(item) {
  if (/^[\w-]{11}$/.test(item.video_id || "")) return item.video_id;
  for (const value of [item.embed_url, item.content_url]) {
    const href = safeExternalUrl(value);
    if (!href) continue;
    const url = new URL(href);
    if (!["youtube.com", "www.youtube.com", "m.youtube.com", "www.youtube-nocookie.com", "youtu.be"].includes(url.hostname)) continue;
    const id = url.hostname === "youtu.be" ? url.pathname.slice(1)
      : url.searchParams.get("v") || url.pathname.match(/^\/(?:embed|shorts)\/([\w-]{11})$/)?.[1];
    if (/^[\w-]{11}$/.test(id || "")) return id;
  }
  return null;
}

const FEMWELL_GENERATED_PROVIDERS = new Set([
  "FEMWELL_AI",
  "FEMWELL_AI_USER_REQUEST",
  "FEMWELL_FICTION_WEEKLY",
  "FEMWELL_FICTION_PERSONAL",
]);

function stripHtml(str) {
  if (!str) return "";
  // Keep source structure. Render only text; executable markup is discarded.
  return String(str).replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<h([1-6])\b[^>]*>/gi, (_, level) => `\n\n${Number(level) === 3 ? "###" : "##"} `)
    .replace(/<\/h[1-6]\s*>/gi, "\n\n")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n\n• ")
    .replace(/<\/?(?:p|div|section|article|blockquote|ul|ol|li)\b[^>]*>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ")
    .replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function decodeHtmlEntities(str) {
  if (typeof str !== "string") return "";
  return str
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&hellip;/g, "…")
    .replace(/&mdash;/g, "—")
    .replace(/&ndash;/g, "–")
    .replace(/&rsquo;/g, "'")
    .replace(/&lsquo;/g, "'")
    .replace(/&rdquo;/g, '"')
    .replace(/&ldquo;/g, '"');
}

function formatRelativeDate(dateStr) {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return "";
  const now = Date.now();
  const diffMs = now - d.getTime();
  const hours = diffMs / (1000 * 60 * 60);
  if (hours < 24) return "today";
  if (hours < 48) return "yesterday";
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} days ago`;
  return format(d, "dd MMM yyyy");
}

// Strip residual markdown that ingest pipelines sometimes leak into bodies.
// Covers **bold**, *italic*, __bold__, _italic_, `code`, ~~strike~~.
// Does NOT touch heading prefixes (## / ###) — those are consumed by
// renderBodyBlocks before this runs.
function stripMarkdown(text) {
  if (!text) return "";
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/_(.+?)_/g, "$1")
    .replace(/`(.+?)`/g, "$1")
    .replace(/~~(.+?)~~/g, "$1");
}

// Splits a body string into typed blocks for editorial rendering.
// Supported block kinds:
//   h2       — `## Heading` (paragraph-start OR mid-paragraph on its own line)
//   eyebrow  — `### Heading` (same rules)
//   chapter  — `Chapter N` at the start of a paragraph (its own line)
//   p        — everything else (plain paragraph, with markdown stripped)
export function renderBodyBlocks(body) {
  if (!body) return [];
  const decoded = decodeHtmlEntities(body);
  const rawBlocks = decoded.split(/\n\n+/);
  const blocks = [];

  // Push a paragraph after splitting any embedded headings AND extracting
  // a leading "Chapter N" line into its own chapter block.
  const pushParagraph = (paragraph) => {
    if (!paragraph) return;
    // Split on embedded heading lines so `Foo\n## Bar` becomes two blocks.
    const segments = paragraph
      .split(/\n(?=#{2,3}\s)|(?<=\n)/g)
      .map((s) => s.trim())
      .filter(Boolean);

    let pending = "";
    const flush = () => { if (pending) blocks.push({kind:"p",text:stripMarkdown(pending)}); pending=""; };
    segments.forEach((seg) => {
      if (seg.startsWith("### ")) {
        flush();
        blocks.push({ kind: "eyebrow", text: stripMarkdown(seg.slice(4).trim()) });
        return;
      }
      if (seg.startsWith("## ")) {
        flush();
        blocks.push({ kind: "h2", text: stripMarkdown(seg.slice(3).trim()) });
        return;
      }
      // Detect leading "Chapter N" — extract it into its own block so it
      // never runs together with the body text that follows.
      const chapterMatch = seg.match(/^(Chapter\s+\d+\b[^\n.]*)([\s\S]*)$/i);
      if (chapterMatch) {
        flush();
        const chapterLine = chapterMatch[1].trim();
        const rest = (chapterMatch[2] || "").replace(/^[\s.:—-]+/, "").trim();
        blocks.push({ kind: "chapter", text: stripMarkdown(chapterLine) });
        if (rest) blocks.push({ kind: "p", text: stripMarkdown(rest) });
        return;
      }
      pending += `${pending ? "\n" : ""}${seg}`;
    });
    flush();
  };

  rawBlocks.forEach((raw) => pushParagraph(raw.trim()));
  return blocks;
}

function rejectedReceipt(row) {
  return row != null && !completeSavedReceipt(row);
}

export default function LifestyleDetail() {
  const location = useLocation();
  const ids = new URLSearchParams(location.search).getAll("id");
  const expectedOwner = useContext(AccountResumeOwner) ?? undefined;
  return <Detail key={JSON.stringify([location.key, location.search, expectedOwner])}
    id={ids.length === 1 ? ids[0]?.trim() : null} expectedOwner={expectedOwner} />;
}

function Detail({ id, expectedOwner }) {
  const location = useLocation();
  const navigate = useNavigate();
  const urlParams = new URLSearchParams(location.search);
  // Every current Lifestyle article now opens in the same clean reading room.
  const calmReader = true;
  const fromLifestyleMain = urlParams.get("from") === "lifestyle-main";
  const fromToday = urlParams.get("from") === "today";
  const ideasRoom = urlParams.get("room");
  const ideasBand = urlParams.get("band");
  const ideasReturn = urlParams.get("from") === "ideas-good" && (ideasRoom
    ? new URLSearchParams({room: ideasRoom, topic: urlParams.get("topic") || "all"})
    : ["few", "fifteen", "evening"].includes(ideasBand) && new URLSearchParams({band: ideasBand}));
  const [item, setItem] = useState(null);
  const mediaType = String(item?.media_type || item?.content_type || "").toUpperCase();
  const isVideo = mediaType === "VIDEO";
  const isAudio = !isVideo && Boolean(item?.audio_url || ["AUDIO", "PODCAST"].includes(mediaType));
  const requestedSection = urlParams.get("return_section");
  const originSection = ["read", "listen", "yours"].includes(requestedSection)
    ? requestedSection : isAudio || isVideo ? "listen" : "read";
  const savedTab = urlParams.get("via") === "saved" && ["ADVICE", "LIFESTYLE", "CONTENT", "PROGRAM", "JOURNAL", "EVENT"].includes(urlParams.get("saved_tab")) ? urlParams.get("saved_tab") : null;
  const savedOrigin = fromLifestyleMain ? "lifestyle-main" : urlParams.get("from") === "lifestyle-ideas" ? "lifestyle-ideas" : "saved";
  const watchContext = urlParams.get("from") === "watch-listen" && mediaDirectoryParams(urlParams);
  const mediaReturn = !savedTab && watchContext;
  const savedSource = watchContext ? ["watch-listen", String(watchContext)].filter(Boolean).join("&") : savedOrigin;
  const backTo = ideasReturn ? `/CalmLifestyleDemo?section=good&${ideasReturn}`
    : mediaReturn ? `/WatchListen?${mediaReturn}`
    : savedTab ? `/Saved?tab=${savedTab}&appearance=calm&from=${savedSource}`
    : fromToday ? "/Today" : `/Lifestyle?section=${originSection}`;

  const [sourceOwner, setSourceOwner] = useState(null);
  const [loading, setLoading] = useState(true);
  const [fullBody, setFullBody] = useState("");
  const [bodyLoading, setBodyLoading] = useState(false);
  const [liked, setLiked] = useState(false);
  const [saved, setSaved] = useState(false);
  const [viewer,setViewer]=useState(null);
  const [identityState,setIdentityState]=useState("checking");
  const [identityRetry,setIdentityRetry]=useState(0);
  const [actionPending,setActionPending]=useState(false);
  const [actionReady,setActionReady]=useState(false);
  const [actionError,setActionError]=useState("");
  const [actionRetry,setActionRetry]=useState(0);
  const actionLock=useRef(false);
  const backLock=useRef(false);
  const actionIntent=useRef(null);
  const acknowledgedRemovals=useRef(new Set());
  const actionScope=useRef({id,owner:null,mounted:true});
  if(actionScope.current.id!==id || actionScope.current.owner!==viewer?.id) actionScope.current={id,owner:viewer?.id,mounted:true};
  useEffect(()=>{actionScope.current.mounted=true;return()=>{actionScope.current.mounted=false;};},[]);
  const [related, setRelated] = useState([]);
  const [playingVideo, setPlayingVideo] = useState(false);
  const videoFrame = useRef(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const [heroImageFailed, setHeroImageFailed] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [bodyError, setBodyError] = useState("");
  const [retry, setRetry] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const blocks = useMemo(() => renderBodyBlocks(fullBody), [fullBody]);
  const ownerMatches = !sourceOwner || sourceOwner === viewer?.id;
  const saveReadingPlace = useReadingPlace({ itemId: id, content: item?.provider === 'FEMWELL_EDITORIAL' ? item?.lede : fullBody,
    active: !!(ownerMatches && viewer?.id && id && item?.id === id && fullBody && !loading && !bodyLoading && item.status === 'PUBLISHED'),
    ownable: item?.provider === 'FEMWELL_EDITORIAL' && !bodyError && fullBody === stripHtml(item.lede || ''), knownOwnerId: viewer?.id });
  const goBack = async () => {
    if (backLock.current) return;
    backLock.current = true;
    // Route exits can wait for a private, acknowledged place; native browser
    // exits still rely on the local fallback because unload cannot await fetch.
    await withTimeout(saveReadingPlace(), 3500, "Reading place").catch(() => false);
    if (!actionScope.current.mounted) return;
    returnToLifestyleSource(navigate, location.state, backTo);
  };

  // YouTube embed errors (153, 101, 150) don't fire iframe.onError — they're
  // surfaced via postMessage from the IFrame Player API. Listen for those and
  // flip videoFailed so the fallback gradient card renders instead.
  useEffect(() => {
    const onMsg = (e) => {
      if (!videoFrame.current || e.source !== videoFrame.current.contentWindow ||
          e.origin !== "https://www.youtube-nocookie.com") return;
      let data = e.data;
      if (typeof data === "string") {
        try { data = JSON.parse(data); } catch { return; }
      }
      if (data && data.event === "onError") {
        const code = Number(data.info);
        if ([101, 150, 153].includes(code)) setVideoFailed(true);
      }
    };
    if (!playingVideo) return;
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [playingVideo]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError("");
      setItem(null);
      setSourceOwner(null);
      setFullBody("");
      setRelated([]);
      setVideoFailed(false);
      setHeroImageFailed(false);
      try {
        const fetched = id ? await readStorySource(id, expectedOwner) : null;
        if (cancelled || !fetched) return;
        setSourceOwner(fetched.ownerId || null);
        setItem(fetched.item);
        setFullBody(stripHtml(fetched.item.lede || fetched.item.summary || ""));
      } catch {
        if (!cancelled) setLoadError(mediaReturn ? "This item didn’t load. Let’s try again." : "This read didn’t load. Let’s try again.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id, retry, Boolean(mediaReturn), expectedOwner]);

  // Opening a short archived piece reads only stored text. Generation is a separate action.
  const expandReading = async () => {
    if (bodyLoading || !viewer?.id || !item) return;
    const scope = actionScope.current;
    const active = () => scope.mounted && scope === actionScope.current;
    setBodyLoading(true);
    setBodyError("");
    try {
      const settings = await readSettingsProfile(viewer.id);
      if (!active()) return;
      if (!hasAiConsent(settings)) {
        setBodyError("Enable AI insights in Settings to generate the full reading.");
        return;
      }
      const res = await withTimeout(base44.functions.invoke("expandContent", {
        item_id: id, title: item.title, summary: item.summary || item.lede, content_type: item.content_type,
      }), 20000, "Full reading");
      const body = res?.data?.body;
      if (typeof body !== "string" || !body.trim() || res.data.error) throw new Error("Full reading unavailable");
      if (!hasAiConsent(await readSettingsProfile(viewer.id)) || !active()) throw new Error("Account changed");
      setFullBody(stripHtml(body));
      setExpanded(true);
    } catch {
      if (active()) setBodyError("The rest didn’t load. Your opening is still here.");
    } finally {
      if (active()) setBodyLoading(false);
    }
  };

  // Reader identity and neighbouring reads are secondary. Neither may hold the source hostage.
  useEffect(() => {
    let cancelled = false;
    setViewer(null);
    setIdentityState("checking");
    if (id) freshAccount().then(user => {
      if (cancelled) return;
      if (expectedOwner !== undefined && user?.id !== expectedOwner) {
        setIdentityState("changed");
        return;
      }
      setViewer(user?.id ? user : null);
      setIdentityState(user?.id ? "ready" : "guest");
    }).catch(() => { if (!cancelled) { setViewer(null); setIdentityState("error"); } });
    return () => { cancelled = true; };
  }, [id,identityRetry,expectedOwner]);

  useEffect(() => {
    let cancelled = false;
    setRelated([]);
    if (!item?.id || !item.category) return () => { cancelled = true; };
    withTimeout(base44.entities.LifestyleItems.filter({ category: item.category, status: "PUBLISHED" }, "-created_date", 7)).then(rows => {
      if (!cancelled && Array.isArray(rows)) setRelated(rows.filter(row => row?.id && row.id !== item.id && row.status === "PUBLISHED" && row.category === item.category && row.title &&
        storyScope(row) === "public").slice(0, 6));
    }).catch(() => { if (!cancelled) setRelated([]); });
    return () => { cancelled = true; };
  }, [item?.id, item?.category]);

  // Independent of content expansion: failed authority reads cannot become empty saves.
  useEffect(()=>{
    let cancelled=false;
    const scope=actionScope.current;
    const current=()=>!cancelled && actionScope.current===scope && scope.mounted;
    actionIntent.current=null;actionLock.current=false;acknowledgedRemovals.current=new Set();
    setActionReady(false);setActionPending(false);setActionError("");setLiked(false);setSaved(false);
    if(!viewer?.id || !item?.id || !ownerMatches)return()=>{cancelled=true;};
    const assertOwner=async()=>{
      if(!current() || (await freshAccount())?.id!==viewer.id || !current())throw new Error("Owner changed");
    };
    withTimeout(readFindAuthority(viewer.id,id,assertOwner), 12000, "Keeps and likes").then(({profile,physical})=>{
      if(!current())return;
      setLiked((profile?.liked_item_ids || []).includes(id));
      setSaved((profile?.saved_item_ids || []).includes(id) || physical.length>0);
      setActionReady(true);
    }).catch(()=>{if(current())setActionError("Your keeps and likes couldn’t load. The reading is still here.");});
    return()=>{cancelled=true;};
  },[id,item?.id,viewer?.id,actionRetry,ownerMatches]);

  const changeFind = async (field, target) => {
    if(actionLock.current || !actionReady || !viewer?.id)return;
    const scope=actionScope.current, ownerId=viewer.id, itemId=id;
    const current=()=>actionScope.current===scope && scope.mounted;
    const assertOwner=async()=>{
      if(!current() || (await freshAccount())?.id!==ownerId || !current())throw new Error("Owner changed");
    };
    actionLock.current=true;actionIntent.current={field,target};setActionPending(true);setActionError("");
    try {
      let {profile,physical}=await withTimeout(readFindAuthority(ownerId,itemId,assertOwner), 12000, "Keeps and likes");
      const removedSavedRecordIds=acknowledgedRemovals.current;
      let confirmedWriteId=null;
      if(field==="saved_item_ids" && !target){
        for (const row of physical) {
          await assertOwner();
          const receipt = await withTimeout(base44.entities.SavedItems.delete(row.id));
          if (rejectedReceipt(receipt) || (receipt?.id != null && receipt.id !== row.id) ||
              (receipt?.user_id != null && receipt.user_id !== ownerId) ||
              (receipt?.item_id != null && receipt.item_id !== itemId) ||
              (receipt?.item_type != null && receipt.item_type !== "LIFESTYLE")) {
            throw new Error("Keep removal not confirmed");
          }
          removedSavedRecordIds.add(row.id);
        }
        // Read back deletion and the latest canonical profile before updating its array.
        ({profile,physical}=await withTimeout(readFindAuthority(ownerId,itemId,assertOwner), 12000, "Keeps and likes"));
        if(physical.length)throw new Error("Keep removal not confirmed");
      }
      const before=profile?.[field] || [];
      const value=target ? (before.includes(itemId) ? before : [...before,itemId]) : before.filter(value=>value!==itemId);
      await assertOwner();
      if((!profile && target) || (profile && JSON.stringify(before)!==JSON.stringify(value))){
        const row=profile
          ? await withTimeout(base44.entities.UserProfile.update(profile.id,{[field]:value}))
          : await withTimeout(base44.entities.UserProfile.create({user_id:ownerId,user_email:viewer.email,[field]:value}));
        const matches = entry => !rejectedReceipt(entry) && entry?.id === row.id && entry.user_id === ownerId &&
          Array.isArray(entry[field]) && completeSavedReceipt(entry[field]) && JSON.stringify(entry[field]) === JSON.stringify(value);
        if (rejectedReceipt(row) || typeof row?.id !== "string" || !row.id.trim() ||
            (profile && row.id !== profile.id) || (row.user_id != null && row.user_id !== ownerId) ||
            (row[field] !== undefined && (!Array.isArray(row[field]) || !completeSavedReceipt(row[field]) || JSON.stringify(row[field]) !== JSON.stringify(value)))) {
          throw new Error("Change not confirmed");
        }
        if(!matches(row)){
          await assertOwner();
          const rows=await withTimeout(base44.entities.UserProfile.filter({user_id:ownerId,id:row.id}));
          if (!Array.isArray(rows) || rejectedReceipt(rows) || rows.length !== 1 || !matches(rows[0])) {
            throw new Error("Change not confirmed");
          }
        }
        confirmedWriteId=row.id;
      }
      await assertOwner();
      setLiked((field==="liked_item_ids" ? value : profile?.liked_item_ids || []).includes(itemId));
      setSaved((field==="saved_item_ids" ? value : profile?.saved_item_ids || []).includes(itemId) || physical.length>0);
      if(field==="saved_item_ids")window.dispatchEvent(new CustomEvent("fw_sky_lesson_saved",{detail:{
        ownerId,itemId,profile:{id:profile?.id || confirmedWriteId || null,user_id:ownerId,saved_item_ids:value},removedSavedRecordIds:[...removedSavedRecordIds],
      }}));
      if(field==="saved_item_ids")removedSavedRecordIds.clear();
      actionIntent.current=null;
    }catch{
      if(current()) {
        if ((await freshAccount().catch(() => null))?.id !== ownerId && current()) {
          setViewer(null);
          setIdentityState("changed");
        } else if (current()) {
          setActionError("Couldn’t confirm this change. Retry the same action.");
        }
      }
    }
    finally{if(current()){actionLock.current=false;setActionPending(false);}}
  };
  const toggleLiked=()=>changeFind("liked_item_ids",!liked);
  const toggleSaved=()=>changeFind("saved_item_ids",!saved);

  // Loading state — never flash "Article not found" while fetching.
  if (loading || (sourceOwner && identityState === "checking")) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4" style={{ backgroundColor: "#f5f4f1" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Loader2 style={{ width: 20, height: 20, color: "#E8B4B8", animation: "spin 0.7s linear infinite" }} />
          <span role="status" style={{ fontSize: 14, color: "#2E261B" }}>Loading…</span>
        </div>
        <button type="button" onClick={goBack} style={{ minHeight: 44 }}>Go back</button>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  if (loadError && !item) return <div className="min-h-screen flex flex-col items-center justify-center" style={{backgroundColor:"#F5F4F1",padding:24,gap:16}}>
    <p role="alert" style={{fontSize:18,color:"#191510"}}>{loadError}</p>
    <button type="button" onClick={()=>setRetry(n=>n+1)} style={{minHeight:44,padding:"10px 22px",borderRadius:24,background:"#4B3849",color:"#fff"}}>{mediaReturn ? "Try again" : "Retry article"}</button>
    <button type="button" onClick={goBack} style={{minHeight:44}}>Go back</button>
  </div>;
  // Genuine not-found, only after a successful array response.
  if (!item || !ownerMatches) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center" style={{ backgroundColor: calmReader ? "#f5f4f1" : "#ECE7DA", padding: 24 }}>
        <p style={{ fontSize: 18, color: "#0B0805", fontWeight: 500, marginBottom: 8 }}>
          {mediaReturn ? "This item isn’t here." : "That article isn't here."}
        </p>
        <p style={{ fontSize: 14, color: "#2E261B", marginBottom: 20, }}>
          It may have been removed or the link is out of date.
        </p>
        <button
          onClick={goBack}
          style={{
            backgroundColor: calmReader ? "#51444e" : "#E8B4B8",
            color: "white",
            border: "none",
            borderRadius: 12,
            padding: "10px 20px",
            minHeight: 44,
            fontSize: 14,
            fontWeight: 600,
            cursor: "pointer",
            }}
        >
          Go back
        </button>
      </div>
    );
  }

  if (isReaderFiction(item)) {
    const query = new URLSearchParams(location.search);
    if (!query.has("return_section")) query.set("return_section", "read");
    return <Navigate replace state={location.state} to={"/FictionReader?" + query.toString()} />;
  }

  const isFemwell = FEMWELL_GENERATED_PROVIDERS.has(item.provider);
  const videoId = isVideo ? youtubeId(item) : null;
  const youtubeEmbedUrl = videoId
    ? `https://www.youtube-nocookie.com/embed/${videoId}?enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}&playsinline=1`
    : null;
  const externalArticleUrl = safeExternalUrl(item.content_url);
  const videoWatchUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}` : externalArticleUrl;
  const showReadFullButton = !isFemwell && !isVideo && !isAudio && !!externalArticleUrl &&
    !isOwnLifestyleDetailUrl(externalArticleUrl, item.id);
  const takeaways = Array.isArray(item.takeaways) ? item.takeaways : [];

  // Decoded text for render.
  const decodedTitle = decodeHtmlEntities(item.title || "");
  const decodedWhy = decodeHtmlEntities(item.why_it_matters || "");
  const decodedAuthor = decodeHtmlEntities(item.author_name || "");
  const decodedSource = decodeHtmlEntities(item.source_name || "");
  const episodeSource = [item.episode_url, item.source_url, item.content_url].map(safeExternalUrl).find(Boolean);
  // Provider identity is stronger evidence than a source_name set to "FemWell Editorial".
  // These published generated rows have not been through the new human issue gate.
  const generatedArchive = isFemwell && !isAudio && !isVideo;
  const canExpand = generatedArchive && !expanded && !sourceOwner &&
    !item.tags?.includes?.("complete") &&
    !item.chapters_json?.length && (item.lede || "").length < 300;
  const byline = generatedArchive ? "Generated archive · editorial check pending" : decodedAuthor || decodedSource;
  const eyebrowSource = (generatedArchive ? "Archive" : decodedSource || decodedAuthor || "").toUpperCase();
  const eyebrowDate = formatRelativeDate(item.published_at).toUpperCase();
  const eyebrowCategory = (item.category || "").toString().toUpperCase();
  const eyebrowBits = [eyebrowSource, eyebrowDate, eyebrowCategory].filter(Boolean);

  // Build editorial body blocks.
  // Pull quote injects after block index 2 (or midpoint if <6 blocks).
  const pullQuoteIndex = blocks.length >= 6 ? 2 : Math.max(0, Math.floor(blocks.length / 2) - 1);
  // Track whether the first paragraph block has rendered yet so the drop cap only attaches once.
  let firstParagraphSeen = false;

  // Decide hero treatment: YouTube embed replaces the hero entirely.
  const youTubeEmbeddable = youtubeEmbedUrl && item.is_embeddable !== false && !videoFailed;

  // Hero shape — image vs gradient — when not using YouTube.
  const hasImage = !!item.image_url;
  const heroAspect = hasImage ? "56.25%" : "75%";
  // Sit the image on a category-tied gradient so even a transparent or
  // partial-loaded image reads as a branded panel rather than flat black.
  const heroBg = hasImage
    ? getCategoryGradient(item.category)
    : (item.image_gradient || getCategoryGradient(item.category));

  // Related-rail filter — only render the section if we have at least 2 items.
  const relatedDecorated = (related || []).map((r) => ({
    id: r.id,
    title: decodeHtmlEntities(r.title || ""),
    image_url: r.image_url,
    image_gradient: r.image_gradient,
    source: decodeHtmlEntities(r.source_name || r.author_name || ""),
    rel: formatRelativeDate(r.published_at),
  }));

  return (
    <div className={calmReader ? "min-h-screen pb-10 fw-calm-article" : "min-h-screen pb-10"} style={{ backgroundColor: calmReader ? "#f5f4f1" : "#ECE7DA" }}>
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        .fw-reader-card .fw-dropcap {
          font-family: 'Fraunces', serif;
          font-weight: 500;
          color: #BC2E27;
          float: left;
          line-height: 0.85;
          padding: 4px 10px 0 0;
          font-size: 52px;
        }
        @media (min-width: 768px) {
          .fw-reader-card .fw-dropcap { font-size: 64px; }
        }
        .fw-reader-card .fw-ornament {
          text-align: center;
          color: #BC2E27;
          letter-spacing: 12px;
          font-size: 18px;
          line-height: 28px;
          margin: 28px 0;
          font-family: 'Fraunces', serif;
        }
        /* §6.7.8 READING CRAFT — this body used 'Inter' 16px, but src/index.css remaps BOTH
           'Inter' and 'Fraunces' to Cormorant at size-adjust:150%, so it actually rendered at
           ~24px → ~29 characters per line (the ~45-75 target's floor is 45; the honest mobile
           accept is 38-42). The fix is the UN-ADJUSTED Cormorant stack, where a size means what
           it says. Article variant = spaced paragraphs, NO indent (indent XOR space, Butterick). */
        .fw-reader-card .fw-body-p {
          font-family: "Cormorant Garamond", Georgia, serif;
          font-size: inherit;
          line-height: inherit;
          color: #0B0805;
          font-weight: 400;
          margin: 0 0 16px;
          text-indent: 0;
        }
        @media (min-width: 768px) {
          .fw-reader-card .fw-body-p { font-size: inherit; }
        }
        .fw-reader-card .fw-body-p:last-child { margin-bottom: 0; }
        .fw-reader-card .fw-h2 {
          font-family: 'Fraunces', serif;
          font-weight: 500;
          font-size: 22px;
          color: #7A1A12;
          line-height: 1.25;
          margin: 28px 0 12px;
        }
        @media (min-width: 768px) {
          .fw-reader-card .fw-h2 { font-size: 24px; }
        }
        .fw-reader-card .fw-eyebrow-h {
          font-family: 'Inter', sans-serif;
          font-size: 11px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.14em;
          color: #BC2E27;
          margin: 22px 0 8px;
        }
        .fw-reader-card .fw-chapter {
          font-family: 'Fraunces', serif;
          font-weight: 600;
          font-size: 22px;
          color: #7A1A12;
          letter-spacing: -0.005em;
          line-height: 1.25;
          margin: 32px 0 18px;
          display: block;
        }
        @media (min-width: 768px) {
          .fw-reader-card .fw-chapter { font-size: 24px; margin: 36px 0 20px; }
        }
        .fw-related-rail {
          display: flex;
          gap: 14px;
          overflow-x: auto;
          scroll-snap-type: x mandatory;
          padding-bottom: 8px;
          -webkit-overflow-scrolling: touch;
        }
        .fw-related-rail::-webkit-scrollbar { height: 6px; }
        .fw-related-rail::-webkit-scrollbar-thumb { background: #E8B4B8; border-radius: 999px; }
        .fw-related-card {
          width: 240px;
          flex-shrink: 0;
          scroll-snap-align: start;
          cursor: pointer;
          text-decoration: none;
        }
        .fw-related-title-clamp {
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
      `}</style>

      <div className="max-w-2xl mx-auto px-4 pt-12">
        <div className="flex items-center justify-between mb-6">
          <button aria-label="Back" onClick={goBack} className="w-11 h-11 rounded-xl flex items-center justify-center shadow-sm" style={{ backgroundColor: "rgba(244,239,227,0.9)", border: "1px solid #D8CFBC" }}>
            <ArrowLeft className="w-4 h-4" style={{ color: "#0B0805" }} />
          </button>
        </div>
        <div className="fw-calm-article__heading-row">
          <h1 className="fw-display fw-calm-article__room" style={{ margin: "0 0 16px" }}>{isAudio ? "Listen" : isVideo ? "Watch" : "Read"}</h1>
          <div className="flex items-center gap-2">
            <button onClick={toggleLiked} disabled={actionPending || !actionReady} aria-pressed={liked} aria-label={liked ? "Unlike this find" : "Like this find"} className="w-11 h-11 rounded-xl flex items-center justify-center shadow-sm" style={{ backgroundColor: "rgba(244,239,227,0.9)", border: "1px solid #D8CFBC" }}>
              {liked ? <Heart className="w-4 h-4" style={{ color: "#E8B4B8", fill: "#E8B4B8" }} /> : <HeartOff className="w-4 h-4" style={{ color: "#2E261B" }} />}
            </button>
            <button onClick={toggleSaved} disabled={actionPending || !actionReady} aria-busy={actionPending} aria-pressed={saved} aria-label={saved ? "Remove from keeps" : "Keep this find"} className="w-11 h-11 rounded-xl flex items-center justify-center shadow-sm" style={{ backgroundColor: "rgba(244,239,227,0.9)", border: "1px solid #D8CFBC" }}>
              {saved ? <BookmarkCheck className="w-4 h-4" style={{ color: "#A8893F" }} /> : <Bookmark className="w-4 h-4" style={{ color: "#2E261B" }} />}
            </button>
          </div>
        </div>

        {actionError && <div role="alert" style={{color:"#7a1a12",fontSize:15,lineHeight:1.5}}><p>{actionError}</p><button type="button" disabled={actionPending} style={{minHeight:44}} onClick={()=>actionIntent.current ? changeFind(actionIntent.current.field,actionIntent.current.target) : setActionRetry(n=>n+1)}>Retry keeps and likes</button></div>}
        {!actionReady && !actionError && identityState === "checking" && <p role="status">Loading your keeps and likes…</p>}
        {!actionReady && !actionError && identityState !== "checking" && identityState !== "ready" && (
          <div role={identityState === "changed" ? "alert" : "status"} className="fw-calm-article__account-status">
            <span>{identityState === "guest" ? "Sign in to keep or like this read." :
              identityState === "changed" ? "We couldn’t verify this account. Check it before trying again." :
              "Your keeps aren’t available just now."}</span>
            <button type="button" onClick={()=>setIdentityRetry(n=>n+1)}>Try account again</button>
          </div>
        )}
        {/* §6.7.8 — ONE padding owner. At 390px the max-width never binds: PADDING *IS* MEASURE.
            The page gutter (px-4) + a 24px card pad double-framed the text to ~310px. The card
            keeps a slim mobile gutter so the column can breathe (~334px ≈ 39 CPL at 17px —
            inside the honest 38-42 mobile accept; we do NOT shrink type to buy characters). */}
        <div
          className="fw-reader-card px-3 py-6 md:p-10"
          style={{
            backgroundColor: calmReader ? "#fff" : "#F4EFE3",
            border: calmReader ? "1px solid #e6e3dc" : "1px solid #D8CFBC",
            boxShadow: calmReader ? "0 12px 38px rgba(58,46,57,.06)" : "var(--shadow-card)",
            borderRadius: 24,
            overflow: "hidden",
          }}
        >
          {isVideo ? (
            <div style={{ marginBottom: 24 }}>
              <p style={{
                fontSize: calmReader ? 12 : 11,
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.14em",
                color: "#BC2E27",
                marginBottom: 10,
                marginTop: 0,
              }}>
                Watch
              </p>

              {youTubeEmbeddable && !playingVideo ? (
                <button type="button" className="fw-calm-article__watch" onClick={() => setPlayingVideo(true)}>
                  <PlayCircle size={34} aria-hidden="true" /> Load video
                </button>
              ) : youTubeEmbeddable ? (
                <div style={{
                  position: "relative",
                  width: "100%",
                  paddingBottom: "56.25%", /* 16:9 */
                  borderRadius: 14,
                  overflow: "hidden",
                  border: "1px solid #D8CFBC",
                  boxShadow: "var(--shadow-card)",
                }}>
                  <iframe
                    ref={videoFrame}
                    src={youtubeEmbedUrl}
                    title={decodedTitle || "Video"}
                    frameBorder="0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                    onError={() => setVideoFailed(true)}
                    style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", border: 0 }}
                  />
                </div>
              ) : (
                <div
                  className="fw-calm-article__video-fallback"
                  style={{
                    aspectRatio: "16/9",
                    borderRadius: 14,
                    overflow: "hidden",
                    background: "linear-gradient(135deg, #7A1A12 0%, #E8B4B8 100%)",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 14,
                    padding: 24,
                    border: "1px solid #D8CFBC",
                    boxShadow: "var(--shadow-card)",
                  }}
                >
                  <PlayCircle size={56} color="#ECE7DA" strokeWidth={1.5} />
                  {videoWatchUrl ? <a href={videoWatchUrl} target="_blank" rel="noopener noreferrer" className="fw-calm-article__video-exit">Watch at source</a>
                    : <p role="status" style={{ font: "600 13px/1.4 system-ui,sans-serif", color: "#fff", margin: 0, textAlign: "center" }}>Video unavailable here. The reading is still below.</p>}
                </div>
              )}

              {/* §6.7.8 — read-time is PERMISSION when the number is small, a DETERRENT when
                  it's large (stating a 10-min cost made fewer people finish). readTimeLabel
                  returns null past the threshold — better silence than an off-putting number.
                  No top progress bar: zero evidence they help, and they backfire on long reads. */}
              {(() => {
                const label = readTimeLabel(countWords(fullBody || item.summary || ""));
                return label ? (
                  <p style={{ marginTop: 12, marginBottom: 0, fontSize: 12, fontWeight: 600, color: "#A8893F" }}>{label}</p>
                ) : null;
              })()}
              {byline && (
                <p style={{
                  marginTop: 12,
                  marginBottom: 0,
                  fontSize: 12,
                  color: "#2E261B",
                }}>
                  {byline}
                  {safeExternalUrl(item.author_url) ? (
                    <>
                      {" · "}
                      <a
                        href={safeExternalUrl(item.author_url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: "#BC2E27", textDecoration: "none", fontWeight: 600 }}
                      >
                        Channel
                      </a>
                    </>
                  ) : null}
                </p>
              )}

              <h1 className="fw-heading" style={{
                marginTop: 20,
                marginBottom: 0,
              }}>
                {decodedTitle}
              </h1>
            </div>
          ) : (
            <div
              style={{
                position: "relative",
                width: "100%",
                paddingBottom: heroAspect,
                margin: "-24px -24px 20px",
                background: heroBg,
                overflow: "hidden",
              }}
              className={calmReader && (!hasImage || heroImageFailed) ? "fw-reader-hero fw-reader-hero--floral" : "fw-reader-hero"}
            >
              {hasImage && (
                <img
                  src={item.image_url}
                  alt=""
                  style={{
                    position: "absolute",
                    inset: 0,
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                  }}
                  onError={(e) => { if (calmReader) { e.currentTarget.style.display = "none"; setHeroImageFailed(true); } else attachFallbackOverlay(e, item.category); }}
                />
              )}
              <div style={{
                position: "absolute",
                inset: 0,
                background: "linear-gradient(to top, rgba(43,28,46,0.78) 0%, rgba(43,28,46,0.15) 55%, rgba(0,0,0,0) 100%)",
              }} />
              <div style={{
                position: "absolute",
                left: 24,
                right: 24,
                bottom: 24,
                color: "#ECE7DA",
              }}>
                {eyebrowBits.length > 0 && (
                  <p style={{
                    fontSize: calmReader ? 12 : 11,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: "0.14em",
                    color: "rgba(247,240,230,0.85)",
                    marginBottom: 10,
                    marginTop: 0,
                  }}>
                    {eyebrowBits.join(" · ")}
                  </p>
                )}
                <h1 style={{
                  color: "#ECE7DA",
                  lineHeight: 1.08,
                  margin: 0,
                  // Clamp long titles to 3 lines so they never push out of the
                  // visible hero area. Combined with a hero min-height below,
                  // 3-line titles stay legible without breaking the layout.
                  display: "-webkit-box",
                  WebkitBoxOrient: "vertical",
                  WebkitLineClamp: 3,
                  overflow: "hidden",
                }} className="fw-heading fw-reader-title">
                  {decodedTitle}
                </h1>
              </div>
              <style>{`
                /* Make sure the hero is tall enough to fit a 3-line title at
                   any breakpoint. Default heroAspect math gives ~56% / 75% of
                   width; that's tight for long titles, so we set a floor. */
                .fw-reader-hero { min-height: 280px; }
                @media (min-width: 768px) {
                  .fw-reader-hero { margin: -40px -40px 24px !important; min-height: 360px; }
                  .fw-reader-title { font-size: 56px !important; line-height: 1.05 !important; letter-spacing: -0.02em !important; }
                }
              `}</style>
            </div>
          )}

          {generatedArchive && <p className="fw-calm-article__provenance">{byline}</p>}

          {/* Phase tags — below hero, above body */}
          {Array.isArray(item.phase_tags) && item.phase_tags.length > 0 && (
            <div style={{ display: "flex", gap: 6, marginBottom: 14, flexWrap: "wrap" }}>
              {item.phase_tags.map((pt) => (
                <span key={pt} style={{ fontSize: calmReader ? 12 : 10, fontWeight: 600, color: calmReader ? "#51444e" : "#2E261B", backgroundColor: calmReader ? "#f1edf2" : "#D8CFBC", borderRadius: 9999, padding: calmReader ? "6px 12px" : "3px 10px", textTransform: "capitalize", }}>
                  {pt} phase
                </span>
              ))}
            </div>
          )}

          {isAudio && (
            <section className="fw-calm-article__listen" aria-label={`Listen to ${decodedTitle}`}>
              <p className="fw-calm-article__listen-label">Listen</p>
              {safeExternalUrl(item.audio_url) && !knownUnplayableAudio(item) ? (
                <FloraAudio src={safeExternalUrl(item.audio_url)} label={decodedTitle} accent="#58765f"
                  initialDuration={Number(item.duration_seconds) || 0}
                  item={{id:item.id,title:decodedTitle,sourceName:decodedSource || item.channel_name || "FemWell",_raw:item}}
                  presentation={calmReader ? "focused" : undefined}/>
              ) : <p className="fw-calm-article__listen-unavailable">This episode's audio isn't available right now.{availableEpisodeSource(item) && knownUnplayableAudio(item) ? " Try the publisher below." : ""}</p>}
              {(knownUnplayableAudio(item) ? availableEpisodeSource(item) : episodeSource) && <a className="fw-calm-article__source" href={knownUnplayableAudio(item) ? availableEpisodeSource(item) : episodeSource} target="_blank" rel="noopener noreferrer">Open original episode</a>}
            </section>
          )}

          {/* Body — editorial blocks */}
          {canExpand && (
            <div className="fw-calm-article__account-status">
              <span>{bodyError ? <span role="alert">{bodyError}</span> : "This archive holds a short opening."}</span>
              <button type="button" disabled={!viewer?.id || bodyLoading} onClick={expandReading}>
                {bodyLoading ? "Generating…" : bodyError ? "Retry full reading" : "Generate full reading"}
              </button>
            </div>
          )}
          {bodyLoading && (
            <div role="status" style={{ display: "flex", alignItems: "center", gap: 10, padding: "20px 0" }}>
              <Loader2 style={{ width: 18, height: 18, color: "#E8B4B8", animation: "spin 0.7s linear infinite" }} />
              <span style={{ fontSize: 13, color: "#2E261B", }}>Loading the rest…</span>
            </div>
          )}
          <ReadingColumn variant="article" bleed>
              {!blocks.length && item.summary && (
                <p className="fw-body-p" style={{ fontSize: 16, lineHeight: 1.78, color: "#0B0805" }}>
                  {stripMarkdown(decodeHtmlEntities(item.summary || ""))}
                </p>
              )}
              {blocks.map((b, idx) => {
                const rendered = [];

                if (b.kind === "h2") {
                  rendered.push(
                    <h2 key={`h2-${idx}`} className="fw-h2">
                      {b.text}
                    </h2>
                  );
                } else if (b.kind === "eyebrow") {
                  rendered.push(
                    <p key={`eb-${idx}`} className="fw-eyebrow-h">
                      {b.text}
                    </p>
                  );
                } else if (b.kind === "chapter") {
                  rendered.push(
                    <p key={`ch-${idx}`} className="fw-chapter">
                      {b.text}
                    </p>
                  );
                } else {
                  const isFirstP = !firstParagraphSeen;
                  if (isFirstP) firstParagraphSeen = true;
                  const text = b.text;
                  if (isFirstP && text && text.length > 1) {
                    const firstChar = text.charAt(0);
                    const rest = text.slice(1);
                    rendered.push(
                      <p key={`p-${idx}`} className="fw-body-p" data-fw-reading-paragraph={idx}>
                        <span className="fw-dropcap">{firstChar}</span>
                        {rest}
                      </p>
                    );
                  } else {
                    rendered.push(
                      <p key={`p-${idx}`} className="fw-body-p" data-fw-reading-paragraph={idx}>
                        {text}
                      </p>
                    );
                  }
                }

                // Pull quote injection after the chosen block index.
                if (decodedWhy && idx === pullQuoteIndex) {
                  rendered.push(
                    <div
                      key={`pq-${idx}`}
                      style={{
                        margin: "32px auto",
                        padding: "24px 0",
                        textAlign: "center",
                        maxWidth: 560,
                        borderTop: "1px solid #BC2E27",
                        borderBottom: "1px solid #BC2E27",
                      }}
                    >
                      <p style={{
                        fontStyle: "italic",
                        fontWeight: 400,
                        fontSize: 22,
                        lineHeight: 1.4,
                        color: "#7A1A12",
                        margin: 0,
                      }} className="fw-pullquote">
                        {decodedWhy}
                      </p>
                      <style>{`
                        @media (min-width: 768px) {
                          .fw-pullquote { font-size: 26px !important; }
                        }
                      `}</style>
                    </div>
                  );
                }

                // Ornament every 4 blocks (not as the very last element).
                const isOrnamentSlot = (idx + 1) % 4 === 0 && idx !== blocks.length - 1;
                if (isOrnamentSlot) {
                  rendered.push(
                    <div key={`orn-${idx}`} className="fw-ornament" aria-hidden="true">
                      · · ·
                    </div>
                  );
                }

                return rendered;
              })}
          </ReadingColumn>

          {item.provider === 'FEMWELL_EDITORIAL' && Array.isArray(item.source_links) && item.source_links.some(link => safeExternalUrl(link?.url)) &&
            <section className="fw-calm-article__sources" aria-label="Sources for this article">
              <h2>Where this came from</h2>
              <ul>{item.source_links.filter(link => safeExternalUrl(link?.url)).map(link =>
                <li key={link.url}><a href={safeExternalUrl(link.url)} target="_blank" rel="noopener noreferrer">{link.label || 'Original source'}</a></li>)}</ul>
            </section>}

          {/* Takeaways */}
          {takeaways.length > 0 && (
            <div style={{
              backgroundColor: calmReader ? "#f8f7f5" : "#D8CFBC",
              border: calmReader ? "1px solid #e6e3dc" : "1px solid #E8B4B8",
              borderRadius: calmReader ? 22 : 18,
              padding: calmReader ? "20px 18px" : "24px 22px",
              marginTop: 32,
            }}>
              <p style={{
                fontStyle: "italic",
                fontWeight: 400,
                fontSize: calmReader ? 18 : 14,
                fontFamily: calmReader ? '"FemWell Editorial","Cormorant Garamond",Georgia,serif' : undefined,
                color: calmReader ? "#51444e" : "#7A1A12",
                marginTop: 0,
                marginBottom: 14,
              }}>
                Key takeaways
              </p>
              {takeaways.map((t, i) => {
                const isLast = i === takeaways.length - 1;
                return (
                  <div
                    key={i}
                    style={{
                      display: "flex",
                      gap: 14,
                      alignItems: "flex-start",
                      padding: "12px 0",
                      borderBottom: isLast ? "none" : calmReader ? "1px solid #e6e3dc" : "1px solid #E8B4B8",
                    }}
                  >
                    <span style={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      backgroundColor: calmReader ? "#e9e4e9" : "#BC2E27",
                      color: calmReader ? "#51444e" : "#ECE7DA",
                      fontSize: 16,
                      fontWeight: 500,
                      lineHeight: 1,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}>
                      {i + 1}
                    </span>
                    <p style={{
                      fontSize: 15,
                      lineHeight: 1.55,
                      color: "#0B0805",
                      margin: 0,
                      flex: 1,
                    }}>
                      {decodeHtmlEntities(t)}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          {/* Read full article — ONLY for external articles with a real URL */}
          {showReadFullButton && (
            <a
              href={externalArticleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="fw-calm-article__source-exit"
              style={{
                marginTop: 28,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 12,
                padding: "12px 22px",
                fontSize: 14,
                fontWeight: 600,
                backgroundColor: "#BC2E27",
                color: "#ECE7DA",
                border: "none",
                cursor: "pointer",
                boxShadow: "var(--shadow-sm)",
              }}
            >
              Read at source
            </a>
          )}
        </div>

        {/* Connectivity keystone — thread this read into the doing-surfaces */}
        <div className="fw-calm-article__actions">
        <ContentActionBar
          reflect={{ seed: `On reading "${decodedTitle}" — `, type: "reflection" }}
          discuss={{ room: roomForCategory(item.category), seed: `Been reading about ${decodedTitle.toLowerCase()} — has anyone else?` }}
          jess={decodedTitle}
        />

        {/* "This resonated" — an external share-card of the (non-personal) read title */}
        {decodedTitle && (
          <div style={{ marginTop: 4 }}>
            <ShareButton label="This resonated — share it" artifact={{
              kind: "resonated", source: "resonated", line: decodedTitle, footer: "This resonated",
              url: "https://femwells.com", shareText: "This resonated with me — on FemWell.",
            }} />
          </div>
        )}
        </div>

        {/* More like this rail */}
        {relatedDecorated.length >= 2 && (
          <div style={{ marginTop: 40 }}>
            <p className="fw-calm-article__related-title" style={{
              fontStyle: "italic",
              fontWeight: 400,
              fontSize: 22,
              color: "#7A1A12",
              margin: "0 0 16px",
            }}>
              More like this
            </p>
            <div className="fw-related-rail">
              {relatedDecorated.map((r) => {
                const cardBg = r.image_gradient || getCategoryGradient(item.category);
                const metaBits = [r.source ? r.source.toUpperCase() : "", r.rel ? r.rel.toUpperCase() : ""].filter(Boolean);
                return (
                  <Link
                    key={r.id}
                    to={`/LifestyleDetail?id=${encodeURIComponent(r.id)}${calmReader ? "&appearance=calm" : ""}${ideasReturn ? `&from=ideas-good&${ideasReturn}` : mediaReturn ? `&from=watch-listen&${mediaReturn}` : savedTab ? `&from=${savedSource}&via=saved&saved_tab=${savedTab}` : fromToday ? "&from=today" : fromLifestyleMain || originSection === "listen" ? `&from=lifestyle-main${originSection !== "read" ? "&return_section=" + originSection : ""}` : ""}`}
                    state={location.state?.lifestyleSource ? {
                      lifestyleSource: location.state.lifestyleSource,
                      lifestyleSteps: (location.state.lifestyleSteps ?? 1) + 1,
                    } : undefined}
                    className="fw-related-card"
                  >
                    <div style={{
                      width: 240,
                      height: 140,
                      borderRadius: 14,
                      overflow: "hidden",
                      background: cardBg,
                      position: "relative",
                    }}>
                      {r.image_url ? (
                        <img
                          src={r.image_url}
                          loading="lazy" decoding="async"
                          alt=""
                          style={{
                            width: "100%",
                            height: "100%",
                            objectFit: "cover",
                            display: "block",
                          }}
                          onError={(e) => attachFallbackOverlay(e, item.category)}
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          style={{
                            position: "absolute", inset: 0,
                            display: "flex", alignItems: "center", justifyContent: "center",
                            padding: 12, textAlign: "center",
                            fontStyle: "italic", fontWeight: 400, fontSize: 18,
                            color: "#ECE7DA", opacity: 0.7,
                            pointerEvents: "none",
                          }}
                        >
                          {item.category || "More like this"}
                        </span>
                      )}
                    </div>
                    <p
                      className="fw-related-title-clamp"
                      style={{
                        fontWeight: 500,
                        fontSize: 16,
                        lineHeight: 1.25,
                        color: "#0B0805",
                        margin: "10px 0 0",
                      }}
                    >
                      {r.title}
                    </p>
                    {metaBits.length > 0 && (
                      <p style={{
                        fontSize: calmReader ? 12 : 11,
                        fontWeight: 600,
                        textTransform: "uppercase",
                        letterSpacing: "0.1em",
                        color: "#2E261B",
                        margin: "6px 0 0",
                      }}>
                        {metaBits.join(" · ")}
                      </p>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
