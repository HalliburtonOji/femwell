import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { Play, Pause, RotateCcw, Loader2 } from "lucide-react";
import { resolveSessionAudio, verifySessionOwner } from "./sessionAudio";
import { withTimeout } from "@/utils/safeEntity";

const PHASE_COLORS = {
  BREATHWORK: { from: "#e8a4b0", to: "#c97b8a", text: "#c97b8a" },
  MEDITATION: { from: "#a8c5d8", to: "#7a9fb8", text: "#5a82a0" },
  GUIDE: { from: "#b8d4c0", to: "#8fada0", text: "#6a9080" },
  WORKOUT: { from: "#f0c080", to: "#d4956a", text: "#b87040" },
  MOBILITY: { from: "#c8b8e0", to: "#9a85c0", text: "#7a60a8" },
};

function WaveAnimation({ playing, color }) {
  return (
    <div className="flex items-end justify-center gap-1 h-12">
      {Array.from({ length: 9 }).map((_, i) => (
        <div
          key={i}
          className="rounded-full transition-all"
          style={{
            width: 4,
            background: color,
            height: playing ? `${20 + Math.sin(i * 0.8) * 16}px` : "8px",
            animation: playing ? `wave-bar ${0.8 + i * 0.1}s ease-in-out infinite alternate` : "none",
            animationDelay: `${i * 0.08}s`,
            opacity: playing ? 0.85 : 0.3,
            transition: "height 0.5s ease, opacity 0.5s ease",
          }}
        />
      ))}
      <style>{`
        @keyframes wave-bar {
          0% { transform: scaleY(0.4); }
          100% { transform: scaleY(1.6); }
        }
      `}</style>
    </div>
  );
}

function BreathOrb({ playing, color }) {
  const [scale, setScale] = useState(1);
  const [phaseLabel, setPhaseLabel] = useState("Breathe");
  const phaseRef = useRef(null);

  useEffect(() => {
    if (!playing) {
      setScale(1);
      setPhaseLabel("Ready");
      clearInterval(phaseRef.current);
      return;
    }
    // Simple 4-in, 4-hold, 6-out cycle for visual
    const CYCLE = [
      { label: "Inhale", scale: 1.35, duration: 4000 },
      { label: "Hold", scale: 1.35, duration: 4000 },
      { label: "Exhale", scale: 0.85, duration: 6000 },
    ];
    let idx = 0;
    const run = () => {
      const p = CYCLE[idx % CYCLE.length];
      setScale(p.scale);
      setPhaseLabel(p.label);
      idx++;
    };
    run();
    phaseRef.current = setInterval(run, 6000);
    return () => clearInterval(phaseRef.current);
  }, [playing]);

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative flex items-center justify-center w-36 h-36">
        {/* Outer glow */}
        <div
          className="absolute rounded-full"
          style={{
            width: "100%",
            height: "100%",
            background: `radial-gradient(circle, ${color}33 0%, transparent 70%)`,
            transform: `scale(${playing ? scale * 1.1 : 1})`,
            transition: `transform ${playing ? 4 : 0.5}s ease-in-out`,
          }}
        />
        {/* Main orb */}
        <div
          className="rounded-full flex items-center justify-center text-white font-semibold text-sm"
          style={{
            width: 80,
            height: 80,
            background: `radial-gradient(circle, ${color}cc 0%, ${color}88 100%)`,
            transform: `scale(${playing ? scale : 1})`,
            transition: `transform ${playing ? 4 : 0.5}s ease-in-out`,
            boxShadow: playing ? `0 0 30px ${color}66` : "none",
          }}
        >
          {playing ? phaseLabel : ""}
        </div>
      </div>
    </div>
  );
}

function PulseOrb({ playing, color }) {
  return (
    <div className="flex items-center justify-center w-36 h-36 relative">
      {playing && (
        <>
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="absolute rounded-full"
              style={{
                width: 60 + i * 22,
                height: 60 + i * 22,
                border: `2px solid ${color}`,
                opacity: 0.4 - i * 0.1,
                animation: `pulse-ring 2s ease-out infinite`,
                animationDelay: `${i * 0.4}s`,
              }}
            />
          ))}
        </>
      )}
      <div
        className="w-16 h-16 rounded-full flex items-center justify-center"
        style={{
          background: `radial-gradient(circle, ${color}cc, ${color}55)`,
          animation: playing ? "pulse-orb 2s ease-in-out infinite" : "none",
          boxShadow: playing ? `0 0 20px ${color}44` : "none",
        }}
      />
      <style>{`
        @keyframes pulse-ring {
          0% { transform: scale(0.8); opacity: 0.5; }
          100% { transform: scale(1.4); opacity: 0; }
        }
        @keyframes pulse-orb {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.08); }
        }
      `}</style>
    </div>
  );
}

export default function AudioPlayer({ item, ownerId }) {
  return <AudioSession key={JSON.stringify([ownerId, item?.id, item?.audio_file_url, item?.voice_script_key])}
    item={item} ownerId={ownerId} />;
}

function AudioSession({ item, ownerId }) {
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [finished, setFinished] = useState(false);
  const audioRef = useRef(null);

  const colors = PHASE_COLORS[item?.content_type] || PHASE_COLORS.GUIDE;
  const isBreathwork = item?.content_type === "BREATHWORK";
  const isMeditation = item?.content_type === "MEDITATION";

  const sequence = useRef(0);
  const pending = useRef(false);
  const [error, setError] = useState("");

  function release() {
    sequence.current++;
    pending.current = false;
    const audio = audioRef.current;
    audioRef.current = null;
    if (!audio) return;
    audio.onended = null;
    audio.onerror = null;
    audio.onloadedmetadata = null;
    audio.ontimeupdate = null;
    audio.onpause = null;
    audio.pause();
    audio.removeAttribute?.("src");
  }
  function reset() {
    release();
    setLoading(false);
    setPlaying(false);
    setFinished(false);
    setProgress(0);
    setDuration(0);
  }
  useLayoutEffect(() => {
    const hide = () => { if (document.visibilityState === "hidden") reset(); };
    window.addEventListener("pagehide", reset);
    document.addEventListener("visibilitychange", hide);
    return () => {
      release();
      window.removeEventListener("pagehide", reset);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);

  const handlePlayPause = async () => {
    if (pending.current) {
      reset();
      return;
    }
    if (playing) {
      audioRef.current?.pause();
      setPlaying(false);
      return;
    }
    const request = ++sequence.current;
    const active = () => request === sequence.current;
    const failed = () => {
      if (!active()) return;
      reset();
      setError("We couldn’t play this audio. Try again.");
    };
    pending.current = true;
    setLoading(true);
    setError("");
    try {
      let audio = audioRef.current;
      if (audio) await verifySessionOwner(ownerId);
      else {
        const source = await resolveSessionAudio(item, ownerId, active);
        if (!active()) return;
        audio = new Audio(source);
        audioRef.current = audio;
      }
      if (!active()) return;
      audio.onerror = failed;
      audio.onloadedmetadata = () => {
        if (active() && Number.isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
      };
      audio.ontimeupdate = () => {
        if (active() && Number.isFinite(audio.duration) && audio.duration > 0) {
          setProgress(Math.min(1, Math.max(0, audio.currentTime / audio.duration)));
        }
      };
      audio.onpause = () => { if (active()) setPlaying(false); };
      audio.onended = () => {
        if (!active()) return;
        setPlaying(false);
        setFinished(true);
        setProgress(1);
      };
      if (finished) {
        audio.currentTime = 0;
        setProgress(0);
        setFinished(false);
      }
      await withTimeout(audio.play(), 12000, "Audio playback");
      if (active()) setPlaying(!audio.ended);
    } catch { failed(); }
    finally {
      if (active()) {
        pending.current = false;
        setLoading(false);
      }
    }
  };

  const formatTime = (secs) => {
    if (!secs || isNaN(secs)) return "0:00";
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  const currentTime = audioRef.current ? audioRef.current.currentTime : 0;

  return (
    <div
      className="rounded-2xl p-6 flex flex-col items-center gap-5 relative overflow-hidden"
      style={{
        background: `linear-gradient(145deg, ${colors.from}18 0%, ${colors.to}10 100%)`,
        border: `1px solid ${colors.from}44`,
      }}
    >
      {/* Ambient background */}
      {playing && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: `radial-gradient(ellipse at center, ${colors.from}22 0%, transparent 70%)`,
            animation: "ambient-pulse 3s ease-in-out infinite",
          }}
        />
      )}
      <style>{`
        @media (prefers-reduced-motion: reduce) { .fw-session * { animation: none !important; transition: none !important; } }
        @keyframes ambient-pulse {
          0%, 100% { opacity: 0.5; }
          50% { opacity: 1; }
        }
      `}</style>

      {/* Title */}
      <div className="text-center z-10">
        <p className="text-xs font-semibold uppercase tracking-widest mb-1" style={{ color: colors.text }}>
          {item?.content_type}
        </p>
        <h3 className="text-base font-semibold" style={{ color: "var(--plum)" }}>{item?.title}</h3>
        <p className="text-xs mt-0.5" style={{ color: "var(--mauve)" }}>{item?.duration_minutes}m · {item?.level}</p>
      </div>

      {/* Animation */}
      <div className="z-10">
        {isBreathwork ? (
          <BreathOrb playing={playing} color={colors.from} />
        ) : isMeditation ? (
          <PulseOrb playing={playing} color={colors.from} />
        ) : (
          <WaveAnimation playing={playing} color={colors.from} />
        )}
      </div>

      {/* Progress bar */}
      <div className="w-full z-10">
        <div
          className="w-full h-1 rounded-full cursor-pointer overflow-hidden"
          style={{ background: `${colors.from}33` }}
          onClick={(e) => {
            if (!audioRef.current || !duration) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = (e.clientX - rect.left) / rect.width;
            audioRef.current.currentTime = ratio * audioRef.current.duration;
          }}
        >
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${progress * 100}%`,
              background: colors.from,
            }}
          />
        </div>
        <div className="flex justify-between text-[10px] mt-1" style={{ color: "var(--mauve)" }}>
          <span>{formatTime(currentTime)}</span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>

      {/* Play button */}
      <button
        onClick={handlePlayPause}
        aria-label={loading ? "Cancel loading audio" : playing ? "Pause audio" : finished ? "Replay audio" : "Play audio"}
        disabled={!item?.audio_file_url}
        className="z-10 w-14 h-14 rounded-full flex items-center justify-center shadow-lg transition-all hover:scale-105 active:scale-95 disabled:opacity-50"
        style={{
          background: `linear-gradient(135deg, ${colors.from}, ${colors.to})`,
        }}
      >
        {loading ? (
          <Loader2 className="w-6 h-6 text-white animate-spin" />
        ) : finished ? (
          <RotateCcw className="w-6 h-6 text-white" />
        ) : playing ? (
          <Pause className="w-6 h-6 text-white" />
        ) : (
          <Play className="w-6 h-6 text-white ml-0.5" />
        )}
      </button>

      {error && <p role="alert" style={{ color: "#51444e" }}>{error}</p>}
      {!item?.audio_file_url && (
        <p className="text-xs z-10" style={{ color: "var(--mauve)" }}>Audio not yet generated</p>
      )}
    </div>
  );
}
