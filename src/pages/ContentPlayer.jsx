import { useState, useEffect } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { withTimeout } from "@/utils/safeEntity";
import { CLEAN_CSS, CLEAN_BG } from "@/components/brand/cleanTokens";
import { base44 } from "@/api/base44Client";
import { pickProfile } from "@/utils/userProfile";
import { ArrowLeft, Play, Lock, BookmarkCheck, Bookmark, Flower2, Sparkles } from "lucide-react";

const PHASE_ACCENTS = {
  menstrual: "var(--rose-dust)",
  follicular: "var(--mauve)",
  ovulatory: "var(--gold)",
  luteal: "var(--sage)",
};
import { createPageUrl } from "@/utils";
import { loadExploreBookmarks, saveExploreBookmark } from "@/components/explore/exploreBookmarks";
import GuidedPlayer from "../components/content/GuidedPlayer";
import AudioPlayer from "../components/content/AudioPlayer";
import BreathworkLoopPlayer from "../components/content/BreathworkLoopPlayer";
import WorkoutPlayer from "../components/content/WorkoutPlayer";
import GuideReadingPlayer from "../components/content/GuideReadingPlayer";
import ManualCompleteButton from "../components/sessions/ManualCompleteButton";

import { canAccessContent } from "@/utils/contentAccess";

function getYoutubeId(url) {
  if (!url) return null;
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

function getVimeoId(url) {
  if (!url) return null;
  const m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  return m ? m[1] : null;
}

function VideoPlayer({ embedUrl }) {
  const [clicked, setClicked] = useState(false);
  const ytId = getYoutubeId(embedUrl);
  const thumbUrl = ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : null;

  let iframeSrc = embedUrl;
  if (ytId) {
    iframeSrc = `https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&playsinline=1&rel=0`;
  } else {
    const vimeoId = getVimeoId(embedUrl);
    if (vimeoId) iframeSrc = `https://player.vimeo.com/video/${vimeoId}?autoplay=1&playsinline=1`;
  }

  if (!clicked) {
    return (
      <button type="button" aria-label="Play video" className="relative w-full aspect-video rounded-2xl overflow-hidden cursor-pointer group"
        style={{ backgroundColor: "#111" }} onClick={() => setClicked(true)}>
        {thumbUrl
          ? <img src={thumbUrl} alt="Video thumbnail" className="w-full h-full object-cover" />
          : <div className="w-full h-full" style={{ backgroundColor: "#0B0805" }} />
        }
        <div className="absolute inset-0 flex items-center justify-center"
          style={{ backgroundColor: "rgba(0,0,0,0.25)" }}>
          <div className="w-16 h-16 rounded-full flex items-center justify-center"
            style={{ backgroundColor: "rgba(255,255,255,0.92)", boxShadow: "0 4px 20px rgba(0,0,0,0.3)" }}>
            <Play className="w-7 h-7 ml-1" style={{ color: "var(--rose-dust)" }} />
          </div>
        </div>
      </button>
    );
  }

  return (
    <div className="w-full aspect-video rounded-2xl overflow-hidden bg-black">
      <iframe src={iframeSrc} className="w-full h-full" allow="autoplay; fullscreen; picture-in-picture" allowFullScreen title="Content Player" />
    </div>
  );
}

export default function ContentPlayer() {
  const location = useLocation();
  const urlParams = new URLSearchParams(location.search);
  const contentKey = urlParams.get("key");
  const contentId = urlParams.get("id"); // fallback for old links
  const savedVideo = /^youtube:([A-Za-z0-9_-]{11})$/.exec(contentId || "");
  if (savedVideo && !contentKey) {
    return <Navigate replace to={"/Explore?type=Saved&video=" + savedVideo[1]} />;
  }
  return <Session key={location.search} contentId={contentId} contentKey={contentKey} />;
}

function Session({ contentId, contentKey }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState(null);
  const [item, setItem] = useState(null);
  const [userPlan, setUserPlan] = useState("free");
  const [bookmarked, setBookmarked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [bookmarkError, setBookmarkError] = useState("");
  const [readError, setReadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const back = () => location.key === "default" ? navigate("/Explore") : navigate(-1);
  const [userProfile, setUserProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [generatingAudio, setGeneratingAudio] = useState(false);
  const [audioError, setAudioError] = useState(false);


  useEffect(() => {
    let active = true;
    setItem(null);
    setLoading(true);
    setReadError(false);
    setBookmarkError("");
    const load = async () => {
      try {
        const owner = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
        if (!owner?.id) throw new Error("Account unavailable");
        if (!active || (!contentKey && !contentId)) return;
        const filter = contentKey ? { content_key: contentKey } : { id: contentId };
        const [rows, plans, profiles, saved] = await Promise.all([
          withTimeout(base44.entities.ContentItems.filter(filter, "-created_date", 2)),
          withTimeout(base44.entities.Entitlements.filter({ user_id: owner.id })),
          withTimeout(base44.entities.UserProfile.filter({ user_id: owner.id })).catch(() => []),
          loadExploreBookmarks(owner.id).catch(() => null),
        ]);
        const verified = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
        if (!active) return;
        if (verified?.id !== owner.id || !Array.isArray(rows) || !Array.isArray(plans) ||
            plans.some(plan => plan?.user_id !== owner.id)) throw new Error("Couldn’t verify access");
        const matches = rows.filter(row => row?.id && (contentKey ? row.content_key === contentKey : row.id === contentId));
        if (matches.length > 1) throw new Error("Ambiguous session");
        const current = matches[0] || null;
        setUser(owner);
        setItem(current);
        setUserProfile(pickProfile(Array.isArray(profiles) ? profiles.filter(row => row?.user_id === owner.id) : []));
        setUserPlan(plans[0]?.plan || "free");
        setBookmarked(!!current && !!saved?.has(current.id));
        if (!saved) setBookmarkError("Couldn’t load your saved sessions.");
      } catch {
        if (active) setReadError(true);
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [contentKey, contentId, attempt]);

  const MEDITATION_SCRIPTS = {
    "anxiety-reset": "Close your eyes and take a deep breath in... and out. You are safe. Whatever is weighing on you right now doesn't need to be solved in this moment. Breathe in for four counts... hold... and release. Let your shoulders drop. Let your jaw soften. You are here, and that is enough. Take another breath...",
    "grounding-calm": "Begin by feeling your feet on the floor. Press down gently and notice the ground beneath you. This earth supports you completely. Take a breath in... and let it go. Look around and name five things you can see. Four things you can touch. Three things you can hear. Two things you can smell. One thing you can taste. You are here. You are present. You are grounded.",
    "self-compassion": "Place one hand on your heart. Feel it beating — steady, constant, working for you every single moment. Breathe in kindness toward yourself. Whatever you're going through right now, you are not alone. Millions of people feel this too. May you be kind to yourself. May you give yourself the grace you would give a dear friend.",
    "pms-kindness": "Your body is working so hard right now. The changes you feel are your hormones doing what they're meant to do. Breathe in and acknowledge how much your body does for you. Breathe out any frustration or impatience with yourself. You are allowed to feel tender this week. You are allowed to rest. Be gentle with yourself.",
    "sleep-wind-down": "It's time to let the day go. You've done enough. You've been enough. As you breathe out, release any thoughts about tomorrow. They can wait. Right now, there is only this moment, this breath, this softening. Let your body feel heavy and warm. You are safe to rest now.",
  };

  const getOrGenerateMeditationAudio = async (contentItem) => {
    if (contentItem.audio_file_url) return;
    setAudioError(false);
    setGeneratingAudio(true);
    try {
      const script = MEDITATION_SCRIPTS[contentItem.content_key] ||
      `Take a comfortable seat and close your eyes. Welcome to ${contentItem.title}. Take a deep breath in... and slowly release. Allow yourself to arrive fully in this moment. ${contentItem.summary || "Breathe gently, noticing the rise and fall of your chest."} Take your time here. There is nowhere else to be.`;
      const owner = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
      if (owner?.id !== user.id) throw new Error("Account changed");
      const response = await withTimeout(base44.functions.invoke("generateAudio", {
        text: script,
        voice: "nova",
        speed: 0.9,
        cacheKey: `meditation_${contentItem.content_key || contentItem.id}`,
      }), 45000, "Guided audio");
      const audioUrl = response.data?.audio_url;
      if (!audioUrl) throw new Error("Audio unavailable");
      await withTimeout(base44.entities.ContentItems.update(contentItem.id, { audio_file_url: audioUrl }));
      setItem(prev => prev?.id === contentItem.id ? { ...prev, audio_file_url: audioUrl } : prev);
    } catch { setAudioError(true); }
    finally { setGeneratingAudio(false); }
  };

  const toggleBookmark = async () => {
    if (!user || !item || saving) return;
    setSaving(true);
    try {
      setBookmarked(await saveExploreBookmark(user.id, item, !bookmarked));
      setBookmarkError("");
    } catch {
      setBookmarkError("Couldn’t confirm that bookmark.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: "var(--ivory)" }}>
      <div className="w-10 h-10 rounded-full border-4 border-t-transparent animate-spin"
        style={{ borderColor: "var(--rose-dust-light)", borderTopColor: "var(--rose-dust)" }} />
    </div>
  );

  if (!item) return (
    <div className="fw-clean min-h-screen flex flex-col items-center justify-center gap-4" style={CLEAN_BG}>
      <p role="alert">{readError ? "We couldn’t open this session." : "This session is unavailable."}</p>
      {readError && <button onClick={() => setAttempt(n => n + 1)} style={{ minHeight: 44 }}>Try again</button>}
      <button onClick={back} style={{ minHeight: 44 }}>Back</button>
    </div>
  );

  const locked = !canAccessContent(item.access_tier, userPlan);
  const isBreathwork = item.content_type === "BREATHWORK";
  const isMeditation = item.content_type === "MEDITATION";
  const isWorkout = item.content_type === "WORKOUT" || item.content_type === "MOBILITY";
  const isGuideType = item.content_type === "GUIDE";
  const isGuided = item.play_mode === "GUIDED";
  const embedUrl = item.embed_url || null;

  const shouldShowPhaseTag = Array.isArray(item.cycle_phases)
    && item.cycle_phases.length > 0
    && !(item.cycle_phases.length === 1 && String(item.cycle_phases[0]).toLowerCase() === "all")
    && userProfile?.last_period_start_date;

  const currentPhase = (() => {
    if (!shouldShowPhaseTag) return null;
    const today = new Date();
    const lastPeriod = new Date(userProfile.last_period_start_date);
    const daysSince = Math.floor((today - lastPeriod) / (1000 * 60 * 60 * 24));
    const cycleDay = (daysSince % userProfile.cycle_avg_length) + 1;
    const periodLength = userProfile.period_length || 5;
    return cycleDay <= periodLength ? 'menstrual'
      : cycleDay <= 13 ? 'follicular'
      : cycleDay <= 17 ? 'ovulatory'
      : 'luteal';
  })();

  return (
    <div className="fw-clean min-h-screen pb-10" style={CLEAN_BG}>
      <style>{CLEAN_CSS}{".fw-session button{min-height:44px;min-width:44px}.fw-session button:focus-visible{outline:2px solid #51444e;outline-offset:2px}"}</style>
      <div className="fw-session max-w-md mx-auto px-4">
        <div className="pt-12 pb-4 flex items-center justify-between">
          <button onClick={back} aria-label="Back" className="w-9 h-9 rounded-full flex items-center justify-center"
            style={{ backgroundColor: "var(--surface)", border: "1px solid var(--border)" }}>
            <ArrowLeft className="w-4 h-4" style={{ color: "var(--plum)" }} />
          </button>
          <button onClick={toggleBookmark} disabled={saving || !!bookmarkError} aria-label={bookmarked ? "Remove from Saved" : "Save session"} aria-pressed={bookmarked} className="w-9 h-9 rounded-full flex items-center justify-center"
            style={{ backgroundColor: "var(--surface)", border: "1px solid var(--border)" }}>
            {bookmarked
              ? <BookmarkCheck className="w-4 h-4" style={{ color: "var(--rose-dust)" }} />
              : <Bookmark className="w-4 h-4" style={{ color: "var(--mauve)" }} />
            }
          </button>
        </div>

        {bookmarkError && <div role="alert">
          {bookmarkError} <button onClick={() => setAttempt(n => n + 1)}>Check saved sessions</button>
        </div>}
        <div style={{ textAlign: "center", padding: "8px 0" }}>
          <h1 className="fw-display" style={{ fontSize: 32, margin: 0, overflowWrap: "anywhere" }}>{item.title || "Session"}</h1>
        </div>

        {currentPhase && (
          <div className="mb-3">
            <span
              className="inline-flex rounded-full"
              style={{
                fontSize: "12px",
                padding: "4px 12px",
                borderRadius: "20px",
                color: PHASE_ACCENTS[currentPhase],
                backgroundColor: `${PHASE_ACCENTS[currentPhase]}1F`,
                border: `1px solid ${PHASE_ACCENTS[currentPhase]}40`,
                }}
            >
              Recommended for your {currentPhase.charAt(0).toUpperCase() + currentPhase.slice(1)} phase
            </span>
          </div>
        )}

        {/* Manual complete card — shown for video/audio content */}
        {!locked && !isBreathwork && !isWorkout && (
          <div className="mt-3 rounded-2xl p-4 flex flex-wrap gap-2 items-center justify-between"
            style={{ backgroundColor: "var(--surface)", border: "1px solid var(--border)", boxShadow: "var(--shadow-sm)" }}>
            <div>
              <p className="text-sm" style={{ color: "var(--plum)" }}>Session log</p>
            </div>
            {user && item && (
              <ManualCompleteButton item={item} user={user} source="CONTENT_PLAYER" />
            )}
          </div>
        )}

        {locked ? (
          <div className="aspect-video rounded-2xl flex flex-col items-center justify-center gap-3"
            style={{ backgroundColor: "var(--rose-dust-subtle)", border: "1px solid var(--rose-dust-light)" }}>
            <Lock className="w-10 h-10" style={{ color: "var(--rose-dust-light)" }} />
            <p className="font-semibold text-sm" style={{ color: "var(--mauve)" }}>Requires {item.access_tier} plan</p>
            <a href={createPageUrl("Upgrade")} className="btn-primary text-sm px-5 py-2">Upgrade to unlock</a>
          </div>
        ) : isBreathwork ? (
          <BreathworkLoopPlayer item={item} user={user} />
        ) : isMeditation && !item.audio_file_url ? (
          <div className="aspect-video rounded-2xl flex flex-col items-center justify-center gap-3"
            style={{ backgroundColor: "var(--rose-dust-subtle)", border: "1px solid var(--rose-dust-light)" }}>
            {generatingAudio ? (
              <>
                <div className="w-8 h-8 rounded-full animate-spin" style={{ border: "3px solid var(--rose-dust-light)", borderTopColor: "var(--rose-dust)" }} />
                <p className="text-sm font-medium" style={{ color: "var(--mauve)" }}>Preparing your guided audio…</p>
                <p className="text-xs" style={{ color: "var(--mauve)", opacity: 0.7 }}>This only happens once</p>
              </>
            ) : (
              <button onClick={() => getOrGenerateMeditationAudio(item)}>
                {audioError ? "Retry guided audio" : "Prepare guided audio"}
              </button>
            )}
          </div>
        ) : isWorkout ? (
          <WorkoutPlayer item={item} user={user} />
        ) : isGuideType ? (
          <GuideReadingPlayer item={item} user={user} />
        ) : isGuided ? (
          <GuidedPlayer item={item} />
        ) : item.audio_file_url ? (
          <AudioPlayer item={item} />
        ) : embedUrl ? (
          <VideoPlayer embedUrl={embedUrl} />
        ) : (
          <div className="aspect-video rounded-2xl flex items-center justify-center"
            style={{ backgroundColor: "var(--rose-dust-subtle)" }}>
            {item.content_type === "MEDITATION"
              ? <Flower2 className="w-12 h-12" style={{ color: "var(--rose-dust-light)" }} />
              : <Sparkles className="w-12 h-12" style={{ color: "var(--rose-dust-light)" }} />}
          </div>
        )}

        <div className="mt-5 space-y-3">
          <div>
            <div className="flex items-start justify-between gap-2">
              <h2 className="fw-heading leading-tight">{item.title}</h2>
              {item.access_tier && item.access_tier !== "free" && (
                <span className="flex-shrink-0 text-xs font-bold px-2 py-1 rounded-full uppercase"
                  style={{ backgroundColor: "var(--rose-dust-subtle)", color: "var(--rose-dust)" }}>{item.access_tier}</span>
              )}
            </div>
            <div className="flex gap-3 mt-1 text-xs" style={{ color: "var(--mauve)" }}>
              {item.duration_minutes && <span>{item.duration_minutes} min</span>}
              {item.content_type && <span className="capitalize">{item.content_type.toLowerCase()}</span>}
              {item.level && <span>{item.level}</span>}
            </div>
          </div>

          {item.summary && <p className="text-sm leading-relaxed" style={{ color: "var(--mauve)" }}>{item.summary}</p>}

          {item.safety_notes && (
            <div className="rounded-xl p-3" style={{ backgroundColor: "#FBF6E6", border: "1px solid #E6D49A" }}>
              <p className="text-xs font-semibold mb-1" style={{ color: "#8A6D1F" }}>Safety notes</p>
              <p className="text-xs" style={{ color: "#8A6D1F" }}>{item.safety_notes}</p>
            </div>
          )}

          {item.modifications && (
            <div className="rounded-xl p-3" style={{ backgroundColor: "#EDF2ED", border: "1px solid #C7D8C7" }}>
              <p className="text-xs font-semibold mb-1" style={{ color: "#4A634A" }}>Modifications</p>
              <p className="text-xs" style={{ color: "#4A634A" }}>{item.modifications}</p>
            </div>
          )}

          {item.tags && (
            <div className="flex flex-wrap gap-1.5">
              {(Array.isArray(item.tags) ? item.tags : []).map((tag) => (
                <span key={tag} className="text-xs px-2 py-1 rounded-full capitalize"
                  style={{ backgroundColor: "var(--rose-dust-subtle)", color: "var(--rose-dust)" }}>{String(tag).trim()}</span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
