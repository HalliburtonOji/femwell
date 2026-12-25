import { useLayoutEffect, useRef, useState } from "react";
import { workoutMedia } from "@/lib/workoutMedia";
import { Play, ChevronDown, ChevronUp } from "lucide-react";
import ManualCompleteButton from "../sessions/ManualCompleteButton";

export function SessionVideo({ media, title }) {
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const player = useRef(null);

  useLayoutEffect(() => {
    if (playing || failed) player.current?.focus({ preventScroll: true });
  }, [playing, failed]);

  if (!media) {
    return (
      <div className="rounded-2xl flex items-center justify-center aspect-video"
        style={{ backgroundColor: "var(--ivory-dark)", border: "1px solid var(--border)" }}>
        <p role="status" style={{ color: "var(--mauve)", fontSize: 14 }}>No video available</p>
      </div>
    );
  }

  if (!playing) {
    return (
      <div>
        {failed && <p role="alert">We couldn’t play this video. Try again.</p>}
        <button type="button" ref={player} aria-label={failed ? "Retry video" : "Play video"}
          className="relative w-full aspect-video rounded-2xl overflow-hidden cursor-pointer"
          style={{ backgroundColor: "#1a0a1a" }} onClick={() => { setFailed(false); setPlaying(true); }}>
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="w-16 h-16 rounded-full flex items-center justify-center"
              style={{ backgroundColor: "rgba(255,255,255,0.92)", boxShadow: "0 4px 20px rgba(0,0,0,0.3)" }}>
              <Play className="w-7 h-7 ml-1" style={{ color: "var(--rose-dust)" }} />
            </span>
          </span>
        </button>
      </div>
    );
  }

  const fail = () => { setPlaying(false); setFailed(true); };
  if (media.kind === "file") {
    return (
      <video ref={player} tabIndex={0} src={media.src} aria-label={title} controls playsInline autoPlay preload="none"
        className="w-full aspect-video rounded-2xl bg-black" onError={fail} />
    );
  }

  const url = new URL(media.src);
  url.searchParams.set("autoplay", "1");
  url.searchParams.set("playsinline", "1");
  if (media.youtubeId) url.searchParams.set("rel", "0");
  return (
    <div className="w-full aspect-video rounded-2xl overflow-hidden bg-black" style={{ minHeight: 200 }}>
      <iframe ref={player} src={url.href} className="w-full h-full"
        allow="autoplay; fullscreen; picture-in-picture" allowFullScreen title={title} onError={fail} />
    </div>
  );
}

export default function WorkoutPlayer({ item, user }) {
  const [modsOpen, setModsOpen] = useState(false);
  const media = workoutMedia(item);

  return (
    <div className="space-y-4">
      <SessionVideo key={media?.src} media={media} title={item.title || "Workout"} />

      {/* Manual complete */}
      {user && media && (
        <div className="rounded-2xl p-4 flex flex-wrap gap-2 items-center justify-between"
          style={{ backgroundColor: "var(--surface)", border: "1px solid var(--border)" }}>
          <div>
            <p className="text-sm font-semibold" style={{ color: "var(--plum)" }}>Mark as complete</p>
            <p className="text-xs" style={{ color: "var(--mauve)" }}>Log this session</p>
          </div>
          <ManualCompleteButton item={item} user={user} source="CONTENT_PLAYER" />
        </div>
      )}

      {/* Safety notes */}
      {item.safety_notes && (
        <div className="rounded-xl p-3" style={{ backgroundColor: "#FFF8EE", border: "1px solid #F5DFA8" }}>
          <p className="text-xs font-semibold mb-1" style={{ color: "#7A5A20" }}>Safety notes</p>
          <p className="text-xs" style={{ color: "#7A5A20" }}>{item.safety_notes}</p>
        </div>
      )}

      {/* Modifications */}
      {item.modifications && (
        <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--border)" }}>
          <button
            aria-expanded={modsOpen}
            onClick={() => setModsOpen(o => !o)}
            className="w-full flex items-center justify-between p-3"
            style={{ backgroundColor: "var(--ivory-dark)" }}
          >
            <p className="text-xs font-semibold" style={{ color: "var(--plum)" }}>Easier options</p>
            {modsOpen ? <ChevronUp className="w-4 h-4" style={{ color: "var(--mauve)" }} /> : <ChevronDown className="w-4 h-4" style={{ color: "var(--mauve)" }} />}
          </button>
          {modsOpen && (
            <div className="p-3" style={{ backgroundColor: "#EEF4FF", borderTop: "1px solid var(--border)" }}>
              <p className="text-xs" style={{ color: "#3D5A8A" }}>{item.modifications}</p>
            </div>
          )}
        </div>
      )}

      {/* Evidence note */}
      {item.evidence_note && (
        <p className="text-xs italic px-1" style={{ color: "var(--mauve)" }}>{item.evidence_note}</p>
      )}
    </div>
  );
}
