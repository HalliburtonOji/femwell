import { useState, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { withTimeout } from "@/utils/safeEntity";
import { resolveSessionAudio, verifySessionOwner } from "./sessionAudio";
import { Volume2, Loader2, ChevronDown, RotateCcw } from "lucide-react";

const PHASE_TEXT = { inhale: "Inhale", hold: "Hold", exhale: "Exhale", hold2: "Hold" };
const PHASE_COLOR = { inhale: "#e8a4b0", hold: "#c97b8a", exhale: "#8fada0", hold2: "#c97b8a" };
const PHASE_BG = { inhale: "rgba(232,164,176,0.15)", hold: "rgba(201,123,138,0.15)", exhale: "rgba(143,173,160,0.15)", hold2: "rgba(201,123,138,0.15)" };

function buildPhases(cfg) {
  const phases = [];
  const valid = value => Number.isSafeInteger(value) && value > 0 && value <= 60;
  if (!valid(cfg?.inhale) || !valid(cfg?.exhale)) return [{ name: "inhale", duration: 4 }, { name: "exhale", duration: 6 }];
  phases.push({ name: "inhale", duration: cfg.inhale });
  if (valid(cfg.hold || cfg.hold1)) phases.push({ name: "hold", duration: cfg.hold || cfg.hold1 });
  phases.push({ name: "exhale", duration: cfg.exhale });
  if (valid(cfg.hold2)) phases.push({ name: "hold2", duration: cfg.hold2 });
  return phases;
}

function getScaleForPhase(phaseName, progress) {
  if (phaseName === "inhale") return 1 + progress * 0.22;
  if (phaseName === "exhale") return 1.22 - progress * 0.22;
  return 1.22; // hold phases stay expanded
}

function DemoVideo({ demoEmbedUrl }) {
  const [show, setShow] = useState(false);
  if (typeof demoEmbedUrl !== "string" || !/^https:\/\/(?:www\.)?(?:youtube(?:-nocookie)?\.com\/embed\/|player\.vimeo\.com\/video\/)/i.test(demoEmbedUrl)) return null;
  return (
    <div className="mt-4">
      <button
        onClick={() => setShow(!show)}
        className="flex items-center gap-2 text-xs transition-colors"
        style={{ color: "var(--mauve)" }}
      >
        <ChevronDown className={`w-3 h-3 transition-transform ${show ? "rotate-180" : ""}`} />
        {show ? "Hide demo video" : "Watch demo video"}
      </button>
      {show && (
        <div className="mt-2 w-full aspect-video rounded-xl overflow-hidden bg-black">
          <iframe
            src={demoEmbedUrl}
            className="w-full h-full"
            allow="autoplay; fullscreen; picture-in-picture"
            allowFullScreen
            title="Demo video"
          />
        </div>
      )}
    </div>
  );
}

export default function GuidedPlayer({ item, ownerId }) {
  return <GuidedSession key={JSON.stringify([ownerId, item?.id, item?.audio_file_url, item?.voice_script_key, item?.guided_config])}
    item={item} ownerId={ownerId} />;
}

function GuidedSession({ item, ownerId }) {
  let cfg = {};
  try { cfg = typeof item?.guided_config === "string" ? JSON.parse(item.guided_config) : item?.guided_config; } catch {}
  const phases = useMemo(() => buildPhases(cfg), [item?.guided_config]);
  const totalRounds = Number.isSafeInteger(cfg?.rounds) && cfg.rounds > 0 && cfg.rounds <= 60 ? cfg.rounds : 6;
  const [running, setRunning] = useState(false);
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(phases[0].duration);
  const [cycles, setCycles] = useState(0);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState("");
  const audioRef = useRef(null);
  const speech = useRef(null);
  const request = useRef(0);
  const pending = useRef(false);
  const storedAudio = item?.audio_file_url || item?.voice_script_key;

  const stopOutput = () => {
    request.current++;
    pending.current = false;
    const audio = audioRef.current;
    audioRef.current = null;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute?.("src");
    }
    if (speech.current) {
      speech.current.onerror = null;
      window.speechSynthesis?.cancel();
      speech.current = null;
    }
  };
  const reset = () => {
    stopOutput();
    setRunning(false);
    setAudioLoading(false);
    setPhaseIdx(0);
    setSecondsLeft(phases[0].duration);
    setCycles(0);
  };
  useLayoutEffect(() => {
    const hide = () => { if (document.visibilityState === "hidden") reset(); };
    window.addEventListener("pagehide", reset);
    document.addEventListener("visibilitychange", hide);
    return () => {
      stopOutput();
      window.removeEventListener("pagehide", reset);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);

  const start = async withVoice => {
    if (pending.current || running) return;
    const sequence = ++request.current;
    const active = () => sequence === request.current;
    const failed = () => {
      if (!active()) return;
      reset();
      setAudioError("We couldn’t play the guidance. Try again or continue without voice.");
    };
    pending.current = true;
    setAudioLoading(true);
    setAudioError("");
    setPhaseIdx(0);
    setSecondsLeft(phases[0].duration);
    setCycles(0);
    try {
      if (withVoice && storedAudio) {
        const source = await resolveSessionAudio(item, ownerId, active);
        if (!active()) return;
        const audio = new Audio(source);
        audioRef.current = audio;
        audio.onerror = failed;
        audio.onended = () => {
          if (!active()) return;
          stopOutput();
          setRunning(false);
          setCycles(totalRounds);
        };
        await withTimeout(audio.play(), 12000, "Guided playback");
      } else {
        await verifySessionOwner(ownerId);
        if (!active()) return;
        if (withVoice) {
          const voices = window.speechSynthesis?.getVoices?.() || [];
          const voice = voices.find(v => v.localService && /^en[-_]GB/i.test(v.lang)) ||
            voices.find(v => v.localService && /^en/i.test(v.lang));
          if (!voice || !window.SpeechSynthesisUtterance) throw new Error("No local voice");
          const utterance = new window.SpeechSynthesisUtterance(PHASE_TEXT[phases[0].name]);
          utterance.voice = voice;
          utterance.onerror = failed;
          speech.current = utterance;
          window.speechSynthesis.speak(utterance);
        }
      }
      if (active()) setRunning(true);
    } catch { failed(); }
    finally {
      if (active()) {
        setAudioLoading(false);
        pending.current = false;
      }
    }
  };

  // A recorded guide plays to its own ending. Local cues follow the timer.
  useEffect(() => {
    if (!running || audioRef.current) return;
    const timer = setTimeout(() => {
      if (secondsLeft > 1) {
        setSecondsLeft(secondsLeft - 1);
        return;
      }
      const next = (phaseIdx + 1) % phases.length;
      if (next === 0) {
        setCycles(cycles + 1);
        if (cycles + 1 >= totalRounds) {
          stopOutput();
          setRunning(false);
          return;
        }
      }
      setPhaseIdx(next);
      setSecondsLeft(phases[next].duration);
      if (speech.current) {
        const previous = speech.current;
        const utterance = new window.SpeechSynthesisUtterance(PHASE_TEXT[phases[next].name]);
        utterance.voice = previous.voice;
        utterance.onerror = previous.onerror;
        previous.onerror = null;
        speech.current = utterance;
        try {
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(utterance);
        } catch { utterance.onerror(); }
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [running, phaseIdx, secondsLeft, cycles, totalRounds, phases]);

  const currentPhase = phases[phaseIdx];
  const progress = 1 - secondsLeft / currentPhase.duration;
  const circleSize = 220;
  const r = 88;
  const circumference = 2 * Math.PI * r;
  const strokeDash = circumference * (1 - progress);
  const done = cycles >= totalRounds;
  const scale = running && !audioRef.current ? getScaleForPhase(currentPhase.name, progress) : 1;
  const bgColor = running ? PHASE_BG[currentPhase.name] : "rgba(245,214,220,0.1)";
  const strokeColor = PHASE_COLOR[currentPhase.name] || "#e8a4b0";

  return (
    <div className="fw-guided-session rounded-2xl p-6 flex flex-col items-center space-y-5 overflow-hidden relative" style={{ backgroundColor: "var(--rose-dust-subtle)" }}>
      <style>{`@media (prefers-reduced-motion: reduce) { .fw-guided-session * { transition: none !important; animation: none !important; } }`}</style>
      {/* Ambient background pulse */}
      {running && (
        <div
          className="absolute inset-0 rounded-2xl pointer-events-none"
          style={{
            background: `radial-gradient(ellipse at center, ${bgColor} 0%, transparent 70%)`,
            transition: "background 1.5s ease",
          }}
        />
      )}

      {/* Breathing orb + ring */}
      <div className="relative flex items-center justify-center" style={{ width: circleSize, height: circleSize }}>
        {/* Outer glow ring */}
        {running && (
          <div
            className="absolute rounded-full pointer-events-none"
            style={{
              width: circleSize * scale * 1.08,
              height: circleSize * scale * 1.08,
              background: `radial-gradient(ellipse, ${strokeColor}22 0%, transparent 70%)`,
              transition: "width 0.9s ease, height 0.9s ease",
            }}
          />
        )}

        {/* SVG progress ring */}
        <svg width={circleSize} height={circleSize} className="rotate-[-90deg] absolute inset-0">
          <circle cx={circleSize / 2} cy={circleSize / 2} r={r} fill="none" stroke="#f5d6dc" strokeWidth={6} />
          {running && (
            <circle
              cx={circleSize / 2} cy={circleSize / 2} r={r}
              fill="none"
              stroke={strokeColor}
              strokeWidth={6}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDash}
              style={{ transition: "stroke-dashoffset 0.9s linear, stroke 0.7s ease" }}
            />
          )}
        </svg>

        {/* Center orb — scales with breath */}
        <div
          className="absolute rounded-full"
          style={{
            width: 110,
            height: 110,
            background: running
              ? `radial-gradient(circle, ${strokeColor}55 0%, ${strokeColor}22 60%, transparent 100%)`
              : "radial-gradient(circle, rgba(232,164,176,0.3) 0%, transparent 70%)",
            transform: `scale(${scale})`,
            transition: "transform 0.9s ease, background 0.7s ease",
          }}
        />

        {/* Center text */}
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 z-10">
          {done ? (
            <p role="status" className="text-base font-semibold" style={{ color: "#51444e" }}>Complete</p>
          ) : running && audioRef.current ? (
            <p role="status">Playing guidance</p>
          ) : running ? (
            <div
              key={currentPhase.name}
              style={{
                opacity: 1,
                transform: "scale(1)",
                transition: "opacity 0.35s ease, transform 0.35s ease",
              }}
              className="flex flex-col items-center gap-1"
            >
              <p role="status" className="text-sm font-semibold tracking-widest uppercase" style={{ color: "#51444e" }}>
                {PHASE_TEXT[currentPhase.name]}
              </p>
              <p className="text-4xl font-bold" style={{ color: "var(--plum)" }}>{secondsLeft}</p>
            </div>
          ) : (
            <p className="text-sm text-center px-6 leading-relaxed" style={{ color: "var(--mauve)" }}>Tap below to begin</p>
          )}
        </div>
      </div>

      {/* Round counter */}
      {running && (
        <div className="flex gap-1.5 items-center">
          {Array.from({ length: totalRounds }).map((_, i) => (
            <div
              key={i}
              className="rounded-full transition-all duration-500"
              style={{
                width: i < cycles ? 8 : 6,
                height: i < cycles ? 8 : 6,
                background: i < cycles ? strokeColor : "#f5d6dc",
              }}
            />
          ))}
        </div>
      )}

      {audioError && <p role="alert" style={{ color: "#51444e" }}>{audioError}</p>}
      <div className="flex flex-wrap gap-3 items-center justify-center">
        {running || audioLoading ? (
          <button onClick={reset} className="px-6 py-3 rounded-full" style={{ background: "white", color: "#51444e" }}>
            {audioLoading ? <><Loader2 className="w-4 h-4 inline" /> Cancel preparation</> : "Stop"}
          </button>
        ) : <>
          <button onClick={() => start(true)} className="flex gap-2 items-center px-5 py-3 rounded-full"
            style={{ background: "#51444e", color: "white" }}>
            {done ? <RotateCcw size={16} /> : <Volume2 size={16} />}
            {done ? "Restart with voice" : "Begin with Voice"}
          </button>
          <button onClick={() => start(false)} className="px-5 py-3 rounded-full" style={{ background: "white", color: "#51444e" }}>
            Begin without voice
          </button>
        </>}
      </div>
      <p className="text-sm text-center max-w-xs leading-relaxed" style={{ color: "#51444e" }}>
        Find a comfortable position. Stop whenever you need to.
      </p>
      <DemoVideo demoEmbedUrl={item?.demo_embed_url} />
    </div>
  );
}
