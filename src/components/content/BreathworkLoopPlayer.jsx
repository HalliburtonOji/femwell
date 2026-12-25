import { useState, useEffect, useRef, useLayoutEffect } from "react";
import { settingsAccount } from "@/components/profile/profileData";
import { withTimeout } from "@/utils/safeEntity";
import ManualCompleteButton from "@/components/sessions/ManualCompleteButton";
import { base44 } from "@/api/base44Client";
import { Play, Pause, RotateCcw, Plus, ChevronDown, ChevronUp } from "lucide-react";
import SessionReviewModal from "./SessionReviewModal";

const COACH_PROMPTS = [
  "Soft jaw.", "Shoulders down.", "Gentle breath.",
  "Longer exhale.", "Let go.", "Relax your hands.",
  "Breathe slowly.", "Stay present.", "Eyes soft.",
];

function BreathRing({ accent, playing, phase, secondsLeft }) {
  // Scale: inhale = expand (1→1.4), hold = stay, exhale = contract (1.4→1)
  const getScale = () => {
    if (!playing) return 1;
    if (phase === 'Inhale') return 1.4;
    if (phase === 'Exhale') return 1;
    return 1.2; // Hold phases maintain mid-size
  };

  const scale = getScale();
  const transitionDuration = phase === 'Inhale' || phase === 'Exhale' ? `${secondsLeft || 4}s` : '0.3s';

  return (
    <div className="relative flex items-center justify-center w-64 h-64">
      {/* Outer halo */}
      <div
        className="absolute inset-0 rounded-full transition-transform"
        style={{
          background: `radial-gradient(circle, ${accent}22 0%, transparent 70%)`,
          transform: `scale(${scale * 1.1})`,
          transition: `transform ${transitionDuration} ease-in-out`,
        }}
      />
      {/* Main ring */}
      <div
        className="w-52 h-52 rounded-full border-2 flex items-center justify-center transition-transform"
        style={{
          borderColor: `${accent}88`,
          boxShadow: `0 0 40px ${accent}44, inset 0 0 30px ${accent}22`,
          transform: `scale(${scale})`,
          transition: `transform ${transitionDuration} ease-in-out`,
        }}
      >
        {/* Inner glow */}
        <div
          className="w-36 h-36 rounded-full transition-transform"
          style={{
            background: `radial-gradient(circle, ${accent}33 0%, transparent 70%)`,
            transform: `scale(${scale * 0.85})`,
            transition: `transform ${transitionDuration} ease-in-out`,
          }}
        />
      </div>
    </div>
  );
}

function BreathWaves({ accent, playing }) {
  return (
    <div className="w-64 h-64 flex items-center justify-center overflow-hidden">
      <svg viewBox="0 0 200 100" className="w-full" style={{ animation: playing ? "none" : "none" }}>
        {[0, 1, 2].map((i) => (
          <path
            key={i}
            d="M0,50 Q25,20 50,50 T100,50 T150,50 T200,50"
            fill="none"
            stroke={accent}
            strokeWidth={2 - i * 0.5}
            opacity={0.6 - i * 0.15}
            style={{
              animation: playing
                ? `wave ${6 + i * 1.5}s ease-in-out infinite ${i * 0.5}s`
                : "none",
            }}
          />
        ))}
      </svg>
    </div>
  );
}

function BreathGlow({ accent, playing }) {
  return (
    <div className="relative flex items-center justify-center w-64 h-64">
      <div
        className="w-40 h-40 rounded-full"
        style={{
          background: `radial-gradient(circle, ${accent}88 0%, ${accent}22 50%, transparent 70%)`,
          filter: "blur(8px)",
          animation: playing ? "breathPulse 6s ease-in-out infinite" : "none",
        }}
      />
      <div
        className="absolute w-20 h-20 rounded-full"
        style={{
          background: `radial-gradient(circle, ${accent}cc 0%, ${accent}55 70%)`,
          filter: "blur(4px)",
          animation: playing ? "breathPulse 6s ease-in-out infinite 0.5s" : "none",
        }}
      />
    </div>
  );
}

function formatTime(s) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

export default function BreathworkLoopPlayer({ item, user }) {
  return <BreathSession key={JSON.stringify([user?.id, item?.id, item?.content_key])} item={item} user={user} />;
}

function BreathSession({ item, user }) {
  const initialSeconds = Number.isSafeInteger(item.target_seconds) && item.target_seconds > 0 && item.target_seconds <= 3600
    ? item.target_seconds : 300;
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [targetSeconds, setTargetSeconds] = useState(initialSeconds);
  const [done, setDone] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const [error, setError] = useState("");
  const [silent, setSilent] = useState(false);
  const audioRef = useRef(null);
  const request = useRef(0);
  const pending = useRef(false);
  const segments = useRef(null);

  const accent = item.accent_color || "#EAD7FF";
  const playerStyle = item.player_style || "BREATH_RING";

  // Parse breath pattern from content_key
  const BREATH_PATTERNS = {
    '4-7-8-breathing':           { inhale: 4, hold: 7, exhale: 8 },
    'box-breathing':             { inhale: 4, hold: 4, exhale: 4, hold2: 4 },
    'coherent-breathing':        { inhale: 5, exhale: 5 },
    'downshift-breathing':       { inhale: 4, hold: 2, exhale: 6 },
    'alternate-nostril-breathing': { inhale: 4, exhale: 4 },
    '3-minute-breathing-space':  { inhale: 3, exhale: 3 },
    'energising-breath':         { inhale: 2, exhale: 2 },
  };
  const patternCfg = BREATH_PATTERNS[item.content_key] || { inhale: 4, hold: 4, exhale: 4 };
  const breathPhases = [
    { name: 'Inhale', duration: patternCfg.inhale },
    ...(patternCfg.hold ? [{ name: 'Hold', duration: patternCfg.hold }] : []),
    { name: 'Exhale', duration: patternCfg.exhale },
    ...(patternCfg.hold2 ? [{ name: 'Hold', duration: patternCfg.hold2 }] : []),
  ];
  const cycleDuration = breathPhases.reduce((sum, p) => sum + p.duration, 0);
  const totalRounds = Math.max(1, Math.ceil(targetSeconds / cycleDuration));
  const breathRound = Math.min(totalRounds, Math.floor(elapsed / cycleDuration) + 1);
  let breathSecondsLeft = elapsed % cycleDuration;
  let breathPhaseIdx = 0;
  while (breathSecondsLeft >= breathPhases[breathPhaseIdx].duration) {
    breathSecondsLeft -= breathPhases[breathPhaseIdx].duration;
    breathPhaseIdx++;
  }
  breathSecondsLeft = breathPhases[breathPhaseIdx].duration - breathSecondsLeft;
  const coachText = COACH_PROMPTS[(Math.floor(elapsed / 30) - 1) % COACH_PROMPTS.length];
  const coachVisible = playing && elapsed >= 30 && elapsed % 30 < 3;

  const pause = () => {
    request.current++;
    pending.current = false;
    audioRef.current?.pause();
    setPlaying(false);
    setLoading(false);
  };
  const release = () => {
    const audio = audioRef.current;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute?.("src");
    }
    audioRef.current = null;
    segments.current = null;
  };
  useLayoutEffect(() => {
    const hide = () => { if (document.visibilityState === "hidden") pause(); };
    window.addEventListener("pagehide", pause);
    document.addEventListener("visibilitychange", hide);
    return () => {
      request.current++;
      release();
      window.removeEventListener("pagehide", pause);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);

  const start = async withoutAudio => {
    if (pending.current || playing || done || !user?.id || !item?.id) return;
    const sequence = ++request.current;
    const active = () => request.current === sequence;
    const fail = () => {
      if (!active()) return;
      pause();
      release();
      setError("We couldn’t play this session. Try again or continue without audio.");
    };
    pending.current = true;
    setError("");
    setLoading(true);
    try {
      await settingsAccount(user.id);
      if (!active()) return;
      if (withoutAudio) release();
      else if (!segments.current) {
        if (!item.content_key) throw new Error("Missing recording");
        const rows = await withTimeout(base44.entities.AudioSegments.filter({
          content_key: item.content_key, is_active: true,
        }, "sort_order", 20), 6000, "Session audio");
        if (!active()) return;
        if (!Array.isArray(rows) || !rows.length || rows.error || rows.failed || rows.partial ||
            rows.some(row => !row?.id || row.content_key !== item.content_key || row.is_active !== true ||
              (row.user_id && row.user_id !== user.id) || (row.owner_id && row.owner_id !== user.id) ||
              !["MAIN", "LOOP1", "LOOP2", "LOOP3"].includes(row.segment_role) ||
              !Number.isFinite(row.sort_order) || typeof row.audio_url !== "string" ||
              !/^https:\/\//i.test(row.audio_url) || row.error || row.ok === false || row.success === false) ||
            new Set(rows.map(row => row.id)).size !== rows.length ||
            new Set(rows.map(row => row.segment_role)).size !== rows.length) throw new Error("Invalid session recordings");
        await settingsAccount(user.id);
        if (!active()) return;
        for (const row of rows) {
          const url = new URL(row.audio_url);
          if (url.protocol !== "https:" || url.username || url.password) throw new Error("Invalid recording");
        }
        const clips = [...rows].sort((a,b) => a.sort_order - b.sort_order);
        const main = clips.find(row => row.segment_role === "MAIN");
        const loops = clips.filter(row => row.segment_role !== "MAIN");
        segments.current = { loops, index: 0 };
        audioRef.current = new Audio((main || loops[0]).audio_url);
        if (!main) segments.current.index = 1;
      }
      const audio = audioRef.current;
      if (audio) {
        audio.onerror = fail;
        audio.onended = async () => {
          if (!active()) return;
          const list = segments.current;
          if (!list?.loops.length) return;
          try {
            await settingsAccount(user.id);
            if (!active()) return;
            const next = list.loops[list.index % list.loops.length];
            list.index++;
            audio.src = next.audio_url;
            await withTimeout(audio.play(), 12000, "Session audio");
          } catch { fail(); }
        };
        await withTimeout(audio.play(), 12000, "Session audio");
      }
      if (active()) {
        setSilent(withoutAudio);
        setPlaying(true);
      }
    } catch { fail(); }
    finally {
      if (active()) {
        pending.current = false;
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!playing) return;
    if (elapsed >= targetSeconds) {
      pause();
      release();
      setDone(true);
      return;
    }
    const timer = setTimeout(() => setElapsed(value => value + 1), 1000);
    return () => clearTimeout(timer);
  }, [playing, elapsed, targetSeconds]);

  const handleRestart = () => {
    pause();
    release();
    setError("");
    setDone(false);
    setElapsed(0);
    setSilent(false);
    setTargetSeconds(initialSeconds);
  };

  const handleExtend = () => {
    setTargetSeconds(value => value + 120);
    setDone(false);
  };

  const remaining = Math.max(0, targetSeconds - elapsed);
  const progress = Math.min(1, elapsed / targetSeconds);

  const AnimComp = playerStyle === "BREATH_WAVES" ? BreathWaves
    : playerStyle === "BREATH_GLOW" ? BreathGlow
    : BreathRing;

  return (
    <>
      {showReview && user && (
        <SessionReviewModal item={item} user={user} onClose={() => setShowReview(false)} />
      )}
      <style>{`
        @media (prefers-reduced-motion: reduce) { .fw-breath-session * { animation: none !important; transition: none !important; } }
        @keyframes breathPulse {
          0%, 100% { transform: scale(0.92); opacity: 0.8; }
          50% { transform: scale(1.06); opacity: 1; }
        }
        @keyframes breathHalo {
          0%, 100% { transform: scale(0.85); opacity: 0.3; }
          50% { transform: scale(1.15); opacity: 0.7; }
        }
        @keyframes wave {
          0%, 100% { d: path("M0,50 Q25,20 50,50 T100,50 T150,50 T200,50"); }
          50% { d: path("M0,50 Q25,80 50,50 T100,50 T150,50 T200,50"); }
        }
        @keyframes confettiFall {
          0% { transform: translateY(-10px) rotate(0deg); opacity: 1; }
          100% { transform: translateY(120px) rotate(360deg); opacity: 0; }
        }
        @keyframes coachFade {
          0% { opacity: 0; transform: translateY(4px); }
          20% { opacity: 1; transform: translateY(0); }
          80% { opacity: 1; }
          100% { opacity: 0; }
        }
      `}</style>

      <div
        className="fw-breath-session relative rounded-3xl overflow-hidden p-6 flex flex-col items-center gap-5"
        style={{
          background: "linear-gradient(145deg, #1a0a2e 0%, #12001f 40%, #0d1a2e 100%)",
          boxShadow: `0 20px 60px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.05)`,
          minHeight: 480,
        }}
      >
        {/* Pattern label */}
        {item.breath_pattern_label && (
          <p className="text-xs font-medium tracking-widest uppercase" style={{ color: `${accent}aa` }}>
            {item.breath_pattern_label}
          </p>
        )}

        {/* Animation */}
        <AnimComp accent={accent} playing={playing} phase={breathPhases[breathPhaseIdx]?.name} secondsLeft={breathSecondsLeft} />

        {/* Breath phase label — shown when playing */}
        {playing && !done && (
          <div className="flex flex-col items-center gap-1 -mt-2">
            <p className="text-sm font-semibold tracking-widest uppercase" style={{ color: `${accent}dd`, transition: "color 0.5s" }}>
              {breathPhases[breathPhaseIdx].name}
            </p>
            <p className="text-3xl font-bold tabular-nums" style={{ color: "white" }}>
              {breathSecondsLeft}
            </p>
            <div className="flex gap-1.5 mt-1">
              {breathPhases.map((ph, i) => (
                <div key={i} className="rounded-full transition-all" style={{
                  width: i === breathPhaseIdx ? 20 : 6,
                  height: 6,
                  backgroundColor: i === breathPhaseIdx ? accent : `${accent}44`,
                  transition: "all 0.3s ease",
                }} />
              ))}
            </div>
            <p className="text-xs mt-1" style={{ color: `${accent}88`, }}>
              Round {breathRound} of {totalRounds}
            </p>
          </div>
        )}

        {/* Coach prompt */}
        <div className="h-5 flex items-center">
          {coachVisible && (
            <p
              className="text-sm font-light tracking-wide"
              style={{ color: `${accent}cc`, animation: "coachFade 3s ease-in-out forwards" }}
            >
              {coachText}
            </p>
          )}
        </div>

        {/* Progress ring / bar */}
        <div className="w-full">
          <div className="w-full h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: "rgba(255,255,255,0.1)" }}>
            <div
              className="h-full rounded-full transition-all duration-1000"
              style={{ width: `${progress * 100}%`, background: accent }}
            />
          </div>
          <div className="flex justify-between mt-1 text-xs" style={{ color: `${accent}88` }}>
            <span>{formatTime(elapsed)}</span>
            <span>{done ? "Complete ✓" : `${formatTime(remaining)} left`}</span>
          </div>
        </div>

        {/* Controls */}
        {done ? (
          <div className="flex flex-col items-center gap-3">
            <p role="status" className="text-white font-semibold text-lg">Session complete</p>
            {user?.id && <ManualCompleteButton user={user} item={item} durationSeconds={elapsed} label="Log this session" />}
            {user?.id && <button onClick={() => setShowReview(true)} style={{ color: "white", minHeight: 44 }}>Rate or reflect</button>}
            <div className="flex gap-3">
              <button onClick={handleRestart} className="flex items-center gap-2 px-4 py-2 rounded-full text-sm transition-colors" style={{ backgroundColor: "rgba(255,255,255,0.1)", color: "white" }}
                onMouseEnter={e => e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.2)"}
                onMouseLeave={e => e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.1)"}>
                <RotateCcw className="w-4 h-4" /> Restart
              </button>
              <button onClick={handleExtend} className="flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium hover:opacity-90 transition-opacity" style={{ background: accent, color: "#1a0a2e" }}>
                <Plus className="w-4 h-4" /> +2 min
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-4">
            <button aria-label="Restart session" onClick={handleRestart} className="w-10 h-10 rounded-full flex items-center justify-center transition-colors" style={{ backgroundColor: "rgba(255,255,255,0.1)" }}
              onMouseEnter={e => e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.2)"}
              onMouseLeave={e => e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.1)"}>
              <RotateCcw className="w-4 h-4" style={{ color: "rgba(255,255,255,0.6)" }} />
            </button>

            {!playing ? (
              <button
                aria-label={loading ? "Cancel preparation" : elapsed ? "Resume session" : "Start session"}
                onClick={() => loading ? pause() : start(silent)}
                className="w-16 h-16 rounded-full flex items-center justify-center shadow-lg hover:scale-105 transition-transform"
                style={{ background: accent }}
              >
                <Play className="w-6 h-6 ml-1" style={{ color: "#1a0a2e" }} />
              </button>
            ) : (
              <button
                aria-label="Pause session" onClick={pause}
                className="w-16 h-16 rounded-full flex items-center justify-center shadow-lg hover:scale-105 transition-transform"
                style={{ background: accent }}
              >
                <Pause className="w-6 h-6" style={{ color: "#1a0a2e" }} />
              </button>
            )}

            <button
              onClick={handleExtend}
              className="flex items-center gap-1 px-3 py-2 rounded-full text-xs transition-colors"
              style={{ backgroundColor: "rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.7)" }}
              onMouseEnter={e => e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.2)"}
              onMouseLeave={e => e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.1)"}
            >
              <Plus className="w-3 h-3" /> 2 min
            </button>
          </div>
        )}

        {loading && <p role="status" style={{ color:"white" }}>Checking session audio…</p>}
        {error && <p role="alert" style={{ color:"white" }}>{error}</p>}
        {!playing && !loading && !done && !silent && (
          <button onClick={() => start(true)} style={{ minHeight:44, color:"white" }}>Continue without audio</button>
        )}

        {/* Safety note accordion */}
        {item.breath_safety_note && (
          <div className="w-full mt-1">
            <button
              onClick={() => setSafetyOpen((o) => !o)}
              className="flex items-center justify-between w-full text-xs py-2 border-t border-white/10"
              style={{ color: `${accent}88` }}
            >
              <span>Safety note</span>
              {safetyOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
            {safetyOpen && (
              <p className="text-xs leading-relaxed mt-1 pb-1" style={{ color: `${accent}77` }}>
                {item.breath_safety_note}
              </p>
            )}
          </div>
        )}
      </div>
    </>
  );
}
