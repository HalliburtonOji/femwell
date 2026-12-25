// WatchListen — piece H — the ONE "Everything to watch & listen" contents page, in OUR
// language: flora covers (generative, zero fetch), our fonts, NO YouTube/Unsplash chrome.
// Two tabs: (1) Watch & listen — the real in-app episodes + videos, inline-playable, filtered
// by length and kind; (2) Shows to follow — the 12 curated external shows as honest Spotify/
// Apple link-outs. Reached from the Lifestyle "Listen & watch" board. No new entity/function.
import { useState, useEffect, useRef } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { ArrowLeft, Headphones, Film, Clock, ExternalLink } from "lucide-react";
import { C, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { mediaDirectoryParams, returnToLifestyleSource } from "@/lib/lifestyleAppearance";
import { withTimeout } from "@/utils/safeEntity";
import FloraCover from "@/components/brand/FloraCover";
import { FloraYouTube, FloraAudio, decodeEntities } from "@/components/brand/expandCards";
import { EXTERNAL_PODCASTS } from "@/components/lifestyle/listen/ExternalPodcastsRail";
import { LIFESTYLE_VIDEOS } from "@/data/lifestyleVideos";
import { availableEpisodeSource, knownUnplayableAudio } from "@/data/lifestyleMediaAvailability";
import { episodeOwner, failedMediaReceipt, mediaUrl } from "@/components/lifestyle/listen/episode";
import { useAuth } from "@/lib/AuthContext";
import { usePodcastPlayer } from "@/hooks/usePodcastPlayer";

// real third-party titles carry emoji + hashtag tails; strip them so the grid reads as OURS
// (brand: no emoji), keeping the actual words.
const cleanTitle = (t) => decodeEntities(String(t || ""))
  .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/gu, "")
  .replace(/(^|\s)#[\w-]+/g, "")
  .replace(/\s+/g, " ").trim();
// minutes from duration_seconds, else parse a label ("20 min" / "2h 14min" / "1:02:30")
const minutesOf = (it) => {
  const s = Number(it?.duration_seconds);
  if (Number.isFinite(s) && s > 0) return Math.max(1, Math.round(s / 60));
  const L = String(it?.duration_label || "").toLowerCase();
  const clock = L.match(/(?:(\d+):)?(\d{1,2}):(\d{2})/);
  if (clock) return Math.max(1, (+(clock[1] || 0)) * 60 + (+clock[2]) + (clock[3] >= 30 ? 1 : 0));
  let m = 0; const h = L.match(/(\d+)\s*h/); const mm = L.match(/(\d+)\s*m/);
  if (h) m += +h[1] * 60; if (mm) m += +mm[1];
  if (!m) { const n = L.match(/(\d+)/); if (n) m = +n[1]; }
  return m;
};
const durLabel = (mins) => !mins ? "" : mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60 ? `${mins % 60}m` : ""}`.trim() : `${mins} min`;

const LENGTHS = [
  { key: "all", label: "Any length", test: () => true },
  { key: "short", label: "Under 5 min", test: (m) => m > 0 && m < 5 },
  { key: "mid", label: "5–15 min", test: (m) => m >= 5 && m <= 15 },
  { key: "long", label: "Over 15 min", test: (m) => m > 15 },
];
const KINDS = [
  { key: "all", label: "All" },
  { key: "watch", label: "Watch" },
  { key: "listen", label: "Listen" },
];

const chip = {
  font: "700 14px/1.3 system-ui", minHeight: 44, padding: "10px 14px",
  borderRadius: 999, border: "1px solid #dedbd5", color: "#51444e", background: C.surface,
  cursor: "pointer", textDecoration: "none", display: "inline-flex", gap: 6, alignItems: "center",
};
const tile = {
  display: "flex", flexDirection: "column", border: `1px solid ${C.hair}`, borderRadius: 20,
  overflow: "hidden", background: C.surface, boxShadow: CLEAN_SHADOW, minWidth: 0,
};
const title = {
  font: '600 21px/1.2 "FemWell Editorial","Cormorant Garamond",Georgia,serif',
  color: "#51444e", overflowWrap: "anywhere",
};
const meta = { font: "600 13px/1.4 system-ui", color: "#51444e", display: "flex", flexWrap: "wrap", gap: 6 };
const filters = { display: "flex", gap: 7, flexWrap: "wrap", marginBottom: 12 };

function Chip({ on, onClick, children }) {
  return <button type="button" aria-pressed={on} onClick={onClick}
    style={{ ...chip, ...(on && { color: C.surface, background: "#42634c" }) }}>{children}</button>;
}

function MediaTile({ item, details, selected, targetRef, remember, rememberVideo }) {
  const audio = item.kind === "audio";
  const accent = audio ? "#42634c" : "#51444e";
  return <article style={tile} ref={selected ? targetRef : undefined}
    onClickCapture={audio ? undefined : event => {
      if (event.target.closest("button")?.getAttribute("aria-label") === `Play ${item.title}`) rememberVideo(item.id);
    }}>
    {audio ? item.audioSrc ? <div style={{ padding: 11 }}>
      <FloraAudio presentation="focused" src={item.audioSrc} label={item.title} accent={accent}
        initialDuration={item.seconds} item={{ id: item.id, title: item.title, sourceName: item.source, _raw: item.raw }} />
    </div> : <div style={{ padding: 16 }}>
      <p style={{ margin: "0 0 8px", font: "500 14px/1.4 system-ui" }}>This episode's audio isn't available right now.</p>
      {item.sourceHref && <a href={item.sourceHref} target="_blank" rel="noopener noreferrer" style={chip}>Open at publisher <ExternalLink size={14}/></a>}
    </div> : <FloraYouTube videoId={item.youtubeId} item={{ id: item.id, title: item.title, category: item.category, cw: "gold", _raw: item.raw }} accent={accent} />}
    <div style={{ padding: "10px 14px 16px", display: "flex", flexDirection: "column", gap: 7 }}>
      <div style={{ ...meta, color: accent, alignItems: "center" }}>
        {audio ? <Headphones size={15}/> : <Film size={15}/>}{audio ? "Listen" : "Watch"}
      </div>
      <h2 style={{ ...title, margin: 0 }}>{item.title}</h2>
      <div style={meta}>
        {item.source && <span style={{overflowWrap:"anywhere"}}>{item.source}</span>}
        {item.mins > 0 && <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}><Clock size={13}/> {durLabel(item.mins)}</span>}
      </div>
      {item.raw && <Link to={details} state={{ lifestyleSource: "/WatchListen" }} onClick={remember} aria-label={`Details & tools for ${item.title}`} style={{...chip, alignSelf:"flex-start"}}>Details &amp; tools</Link>}
    </div>
  </article>;
}

function ShowTile({ show }) {
  const plat = show.platforms || {};
  return <article style={tile}>
    <FloraCover title={show.show} category="listen podcast rest" colorway="plum" seed={show.id} height={128} roundTop showTitle={false} idx={`show-${show.id}`} />
    <div style={{ padding: "14px", display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={meta}>{show.show}</div>
      <h2 style={{ ...title, margin: 0 }}>{show.title}</h2>
      {show.summary && <p style={{ font: "500 15px/1.5 system-ui", margin: 0 }}>{show.summary}</p>}
      {show.duration && <div style={meta}><Clock size={14}/> {show.duration}</div>}
      <div style={filters}>
        {plat.spotify && <a href={plat.spotify} target="_blank" rel="noopener noreferrer" style={chip}>Spotify <ExternalLink size={14}/></a>}
        {plat.apple && <a href={plat.apple} target="_blank" rel="noopener noreferrer" style={chip}>Apple <ExternalLink size={14}/></a>}
      </div>
    </div>
  </article>;
}

function validWindow(rows, limit) {
  return Array.isArray(rows) && rows.length <= limit && !failedMediaReceipt(rows) &&
    new Set(rows.map(row => row?.id)).size === rows.length &&
    rows.every(row => typeof row?.id === "string" && row.id.trim() && row.id.trim() === row.id &&
      typeof row.title === "string" && row.title.trim() && row.status === "PUBLISHED" && !failedMediaReceipt(row));
}

async function verifyOwner(ownerId) {
  const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (failedMediaReceipt(account) || typeof ownerId !== "string" || !ownerId.trim() || account?.id !== ownerId) {
    throw new Error("Account unavailable");
  }
  return ownerId;
}

function mediaRows(rows, curated = false, owner = null) {
  const out = [];
  const seen = new Set();
  for (const row of rows) {
    if (!row?.id || !row.title || (!curated && row.status !== "PUBLISHED")) continue;
    const requiredOwner = episodeOwner(row);
    if (requiredOwner === false || (requiredOwner && requiredOwner !== owner)) continue;
    const title = cleanTitle(row.title);
    if (!title) continue;
    const media = String(row.media_type || "").toUpperCase();
    if (row.audio_url && media !== "VIDEO") {
      const blocked = knownUnplayableAudio(row) || !mediaUrl(row.audio_url);
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      out.push({
        id: row.id, kind: "audio", title, source: row.source_name || row.channel_name || "FemWell",
        audioSrc: blocked ? null : row.audio_url, sourceHref: blocked ? availableEpisodeSource(row) : null,
        seconds: Number(row.duration_seconds) || 0, mins: minutesOf(row), raw: row,
      });
    } else if ((curated || media === "VIDEO") && /^[A-Za-z0-9_-]{11}$/.test(row.video_id) && row.is_embeddable !== false) {
      if (seen.has(row.video_id)) continue;
      seen.add(row.video_id);
      out.push({
        id: row.id, kind: "video", title, source: row.channel_name || row.source_name || "",
        youtubeId: row.video_id, mins: minutesOf(row), category: "creative watch make",
        raw: curated ? null : row,
      });
    }
  }
  return out;
}

const sources = [
  [{ media_type: "PODCAST", status: "PUBLISHED" }, "-created_date", 120],
  [{ media_type: "VIDEO", status: "PUBLISHED" }, "-engagement_score", 200],
  [{ media_type: "VIDEO", status: "PUBLISHED" }, "-created_date", 200],
  [{ status: "PUBLISHED" }, "-engagement_score", 160],
];

export default function WatchListen() {
  const { user } = useAuth();
  return <Directory key={user?.id} ownerId={user?.id} />;
}

function Directory({ ownerId }) {
  const navigate = useNavigate();
  const { state } = useLocation();
  const transport = usePodcastPlayer({ live: false });
  const [params, setParams] = useSearchParams();
  const fromPreview = params.get("origin") === "ideas" || params.get("from") === "lifestyle-ideas"
    || (!params.has("from") && params.get("appearance") === "calm");
  const directory = mediaDirectoryParams(params);
  if (fromPreview) directory.set("origin", "ideas");
  const mode = directory.get("mode") || "all";
  const length = directory.get("length") || "all";
  const visibleCount = Number(directory.get("limit")) || 6;
  const shows = params.get("tab") === "shows";
  const savedItem = directory.get("item");
  const target = useRef(null);
  const savedLink = useRef(null);
  const confirmedWindows = useRef([]);
  const [catalogue, setCatalogue] = useState([]);
  const [catalogueLoading, setCatalogueLoading] = useState(true);
  const [catalogueError, setCatalogueError] = useState(false);
  const [edition, setEdition] = useState(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [lastVideo, setLastVideo] = useState(null);

  useEffect(() => {
    let alive = true;
    // Keep the distinct podcast, video and mixed practice windows. A failed
    // refresh cannot erase a previously confirmed window or its sources.
    const load = async () => {
      const results = await Promise.allSettled(sources.map(async args =>
        withTimeout(base44.entities.LifestyleItems.filter(...args), 8000, "Directory")));
      if (!alive) return;
      let failed = false;
      // A cached mixed window may also contain an episode from a dedicated
      // window. A fresh answer for that episode wins over its older copy.
      const refreshed = results.map((result, index) =>
        result.status === "fulfilled" && validWindow(result.value, sources[index][2]));
      const resolvedIds = new Set();
      refreshed.forEach((ok, index) => {
        if (!ok) return;
        for (const row of confirmedWindows.current[index] || []) resolvedIds.add(row.id);
        for (const row of results[index].value) resolvedIds.add(row.id);
      });
      const windows = results.map((result, index) => {
        if (refreshed[index]) return result.value;
        failed = true;
        return (confirmedWindows.current[index] || []).filter(row => !resolvedIds.has(row.id));
      });
      const rows = windows.flat();
      let owner = null;
      if (rows.some(row => episodeOwner(row))) {
        try {
          owner = await verifyOwner(ownerId);
        } catch { failed = true; }
        if (!alive) return;
      }
      confirmedWindows.current = windows.map(rows => rows.filter(row => {
        const requiredOwner = episodeOwner(row);
        return requiredOwner === null || requiredOwner === owner;
      }));
      const available = mediaRows(rows, false, owner);
      const curated = mediaRows(LIFESTYLE_VIDEOS, true);
      const seen = new Set();
      setCatalogue([...available, ...curated].filter(item => {
        const key = item.youtubeId || item.id;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }));
      setCatalogueError(failed);
      setCatalogueLoading(false);
    };
    load();
    return () => { alive = false; };
  }, [loadAttempt, ownerId]);

  // A deep link can change while the directory stays mounted. Only look up
  // the requested edition outside the confirmed windows, never reload them.
  const outside = savedItem && !catalogue.some(item => item.id === savedItem);
  useEffect(() => {
    setEdition(null);
    if (catalogueLoading || !outside) return;
    let active = true;
    const load = async () => {
      const rows = await withTimeout(base44.entities.LifestyleItems.filter(
        { id: savedItem, status: "PUBLISHED" }, "-created_date", 2,
      ), 8000, "Episode");
      if (!active) return;
      if (!validWindow(rows, 1) || rows.some(row => row.id !== savedItem)) {
        throw new Error("Invalid source");
      }
      const requiredOwner = episodeOwner(rows[0]);
      if (requiredOwner) {
        const verified = await verifyOwner(ownerId);
        if (!active) return;
        if (verified !== requiredOwner) {
          throw new Error("Account unavailable");
        }
      }
      const [item] = mediaRows(rows, false, ownerId);
      setEdition({ id: savedItem, item });
    };
    load().catch(() => {
      if (active) setEdition({ id: savedItem, failed: true });
    });
    return () => { active = false; };
  }, [catalogueLoading, outside, savedItem, ownerId, loadAttempt]);

  const exact = outside && edition?.id === savedItem ? edition : null;
  const items = exact?.item ? [exact.item, ...catalogue] : catalogue;
  const loading = catalogueLoading || Boolean(outside && !exact);
  const loadError = catalogueError || exact?.failed;

  useEffect(() => {
    if (loading) return;
    const fromSaved = state?.watchReturn?.ownerId === ownerId && state?.watchReturn?.focus === "saved";
    if (!fromSaved && (!savedItem || !target.current)) return;
    const frame = requestAnimationFrame(() => {
      const link = fromSaved ? savedLink.current : target.current?.querySelector("a[href^='/LifestyleDetail']");
      if (!link || document.activeElement !== document.body) return;
      link.focus({ preventScroll:true });
      link.scrollIntoView?.({ block:"center", behavior:"auto" });
    });
    return () => cancelAnimationFrame(frame);
  }, [loading, savedItem, ownerId, state?.watchReturn]);

  const changeFilter = (key, value) => {
    setLastVideo(null);
    const next = new URLSearchParams(params);
    next.delete("item");
    next.delete("limit");
    if (key === "mode") next.delete("length");
    if (value === "all" || value === "media") next.delete(key);
    else next.set(key, value);
    setParams(next, { replace:true, state: { ...state, watchReturn: null } });
  };
  const showMore = () => {
    const next = new URLSearchParams(params);
    next.set("limit", String(displayCount + 6));
    next.delete("item");
    setParams(next, { replace:true, state: { ...state, watchReturn: null } });
  };
  const rememberItem = (event, item) => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const next = new URLSearchParams(params);
    next.set("item", item.id);
    setParams(next, { replace:true, state: { ...state, watchReturn: null } });
  };
  const detailHref = item => {
    const query = new URLSearchParams(directory);
    query.set("item", item.id);
    return `/LifestyleDetail?id=${encodeURIComponent(item.id)}&from=watch-listen&${query}`;
  };
  const byKind = items.filter(item => mode === "all" || item.kind === (mode === "listen" ? "audio" : "video"));
  const timed = mode === "listen" && byKind.some(item => item.mins > 0);
  const selectedLength = LENGTHS.find(entry => entry.key === length) || LENGTHS[0];
  const shown = timed ? byKind.filter(item => selectedLength.test(item.seconds > 0 ? item.seconds / 60 : item.mins)) : byKind;
  const count = shows ? EXTERNAL_PODCASTS.length : shown.length;
  const unavailable = shown.filter(item => item.kind === "audio" && !item.audioSrc).length;
  const targetIndex = shown.findIndex(item => item.id === savedItem);
  const displayCount = Math.max(visibleCount, Math.ceil((targetIndex + 1) / 6) * 6);
  const visible = shown.slice(0, displayCount);
  const remaining = Math.max(0, count - displayCount);
  const currentAudio = visible.find(item => item.audioSrc && item.id === transport?.currentEpisode?.id &&
    item.audioSrc === transport.currentEpisode.audio_url);
  const currentVideo = visible.find(item => item.raw && item.youtubeId && item.id === lastVideo);
  const current = transport?.isPlaying ? currentAudio : currentVideo || currentAudio;
  const canOpenSaved = ownerId && !shows && visible.some(item => item.raw && (item.audioSrc || item.youtubeId));
  const savedParams = new URLSearchParams(directory);
  if (current) savedParams.set("item", current.id);
  const rememberSaved = event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const next = new URLSearchParams(params);
    if (current) next.set("item", current.id);
    setParams(next, { replace: true, state: { ...state, watchReturn: { ownerId, focus: "saved" } } });
  };
  const directoryLabel = mode === "watch" ? "watches" : mode === "listen" ? "listens" : "to hear & watch";

  return (
    <div className="fw-calm-media-directory" style={{ backgroundColor:C.ground, minHeight: "100vh", overflowX: "clip", paddingBottom: "calc(96px + env(safe-area-inset-bottom))" }}>
      <style>{`.fw-calm-media-directory .fw-calm-media-hero{position:relative;overflow:hidden;min-height:220px;padding:105px 8px 24px;border-bottom:1px solid #b9cabe}.fw-calm-media-directory .fw-calm-media-hero:before{content:"";position:absolute;top:-12px;right:-10px;width:195px;height:175px;background:url('/images/flora-dream/specimen-bluebell-v2.webp') right top/contain no-repeat;opacity:.5;mask-image:linear-gradient(180deg,#000 10%,transparent 100%);pointer-events:none}.fw-calm-media-directory .fw-calm-media-hero>*{position:relative}.fw-calm-media-directory .fw-calm-media-hero h1{font:400 clamp(44px,11vw,58px)/.98 Ephesis,cursive;color:#7a1a12;margin:0 0 12px}.fw-calm-media-directory .fw-calm-media-hero p{font:500 15px/1.4 system-ui;color:#51444e;margin:0;max-width:290px}.fw-calm-media-directory .fw-calm-media-hero small{display:block;font:700 12px/1.3 system-ui;letter-spacing:.13em;text-transform:uppercase;color:#42634c;margin-bottom:10px}.fw-calm-media-directory .fw-wl-filters{flex-wrap:wrap;overflow:visible!important}.fw-calm-media-directory :is(button,a):focus-visible{outline:3px solid #6f8f77;outline-offset:3px}`}</style>
      <div style={{ maxWidth: 480, margin: "0 auto", padding: "calc(64px + env(safe-area-inset-top)) 16px 0" }}>
        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <button type="button" onClick={() => returnToLifestyleSource(navigate, state, `${fromPreview ? "/CalmLifestyleDemo" : "/Lifestyle"}?section=listen`)} aria-label="Back" style={chip}>
            <ArrowLeft size={18}/> Back to Listen
          </button>
          {canOpenSaved && <Link ref={savedLink} style={chip} onClick={rememberSaved}
            to={`/Saved?tab=LIFESTYLE&from=watch-listen&${savedParams}`}
            state={{ lifestyleSource: "/WatchListen", watchOwner: ownerId }}>Saved</Link>}
        </div>
        <header className="fw-calm-media-hero"><small>Lifestyle / Listen</small><h1>Listen &amp; watch</h1><p>Good company for your ears. Something for your eyes.</p></header>
        <div role="group" aria-label="Library" style={{ ...filters, marginTop:14 }}>
          <Chip on={!shows} onClick={() => changeFilter("tab", "media")}>Watch &amp; listen</Chip>
          <Chip on={shows} onClick={() => changeFilter("tab", "shows")}>Shows to follow</Chip>
        </div>
        {shows ? <>
          <p style={{ font:"500 15px/1.5 system-ui", color:C.ink }}>Shows worth following, opened in the app you already use.</p>
          <div style={{ display:"grid", gap:14 }}>
            {EXTERNAL_PODCASTS.slice(0, visibleCount).map(show => <ShowTile key={show.id} show={show}/>)}
          </div>
        </> : <>
          <div role="group" aria-label="Media type" style={filters}>
            {KINDS.map(({ key, label }) => {
              return <Chip key={key} on={key === mode} onClick={() => changeFilter("mode", key)}>{label}</Chip>;
            })}
          </div>
          {timed && <div role="group" aria-label="Episode length" style={filters}>
            {LENGTHS.map(({ key, label }) => <Chip key={key} on={length === key} onClick={() => changeFilter("length", key)}>{label}</Chip>)}
          </div>}
          {loadError && <div role="alert" style={{ ...tile, padding: 14, marginBottom: 14 }}>
            <p>{items.some(item => item.raw) ? "Some listens and watches couldn't load. The ones below are available." : "The catalogue couldn't load. Try again."}</p>
            <button type="button" disabled={loading} style={{ ...chip, alignSelf:"flex-start" }}
              onClick={() => { setCatalogueLoading(true); setLoadAttempt(value => value + 1); }}>Try again</button>
          </div>}
          {loading && <p role="status">Opening the library…</p>}
          {!loading && savedItem && targetIndex < 0 && !loadError && <p role="status">
            This episode is unavailable in the current selection.
          </p>}
          {!loading && !loadError && !shown.length && <p role="status">
            {timed && length !== "all" ? "Nothing at that length yet. Try another filter." : mode === "listen" ? "No episodes here yet. Try Shows to follow." : "No watches here yet."}
          </p>}
          {shown.length > 0 && <>
            <p style={meta}>{shown.length - unavailable} {mode === "watch" ? "to watch" : mode === "listen" ? "to hear" : "to watch & hear"}{unavailable ? ` · ${unavailable} unavailable` : ""}</p>
            <div style={{ display:"grid", gap:14, gridTemplateColumns:"minmax(0, 1fr)" }}>
              {visible.map(item =>
                <MediaTile key={item.id} item={item} selected={item.id === savedItem} targetRef={target}
                  details={detailHref(item)} remember={event => rememberItem(event, item)} rememberVideo={setLastVideo}/>)}
            </div>
          </>}
        </>}
        {remaining > 0 && <button type="button" onClick={showMore} style={{ ...chip, width:"100%", marginTop:18, justifyContent:"center" }}>
          More {shows ? "shows" : directoryLabel} · {remaining}
        </button>}
      </div>
    </div>
  );
}
