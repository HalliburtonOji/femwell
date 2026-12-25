import { memo } from "react";
import { T } from "@/components/journal/Editorial";
import { OXBLOOD } from "@/components/brand/SliderKit";

// ── §2 THE FLORA VISUALISER — our living-ecosystem answer to a bar meter. A row of
// stems topped with blooms that SWAY + PULSE while audio plays, each on its own seeded
// phase so it breathes like a meadow, not an equaliser. Pure CSS animation (GPU-cheap,
// zero JS loop) with `animationPlayState` tied to playback; reduced-motion → it rests.
const VIZ_KEYS = `
@keyframes fwVizStem{0%{transform:scaleY(.5)}100%{transform:scaleY(1)}}
@keyframes fwVizBloom{0%{transform:scale(.78) rotate(-7deg)}100%{transform:scale(1.14) rotate(7deg)}}
@media (prefers-reduced-motion:reduce){.fw-viz-stem,.fw-viz-bloom{animation:none!important}}
`;
function MiniBloom({ size = 11, color, accent }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" style={{ display: "block", overflow: "visible" }} aria-hidden>
      {[0, 72, 144, 216, 288].map((a) => (
        <ellipse key={a} cx="10" cy="5.6" rx="3.1" ry="4.4" fill={color} opacity="0.92" transform={`rotate(${a} 10 10)`} />
      ))}
      <circle cx="10" cy="10" r="2.4" fill={accent} />
    </svg>
  );
}
// `fading` — the sleep timer's final ramp: the meadow visibly FOLDS CLOSED over the same
// ~20s the volume eases away, so the ending is watched, not suffered.
export const FloraVisualiser = memo(function FloraVisualiser({ playing, height = 66, fading = false }) {
  // oxblood · gold · sage · cream — the brand's own palette, not a rainbow
  const STEMS = [
    { h: 0.42, c: T.sage, a: T.gold, d: 1.55, p: -0.2 },
    { h: 0.68, c: T.gold, a: OXBLOOD, d: 1.15, p: -0.9 },
    { h: 0.92, c: OXBLOOD, a: T.gold, d: 1.35, p: -0.45 },
    { h: 0.6, c: T.sage, a: T.gold, d: 1.7, p: -1.3 },
    { h: 0.8, c: T.gold, a: OXBLOOD, d: 1.25, p: -0.6 },
    { h: 0.5, c: T.crimson, a: T.gold, d: 1.45, p: -1.05 },
    { h: 0.72, c: T.sage, a: OXBLOOD, d: 1.6, p: -0.3 },
  ];
  return (
    <div aria-hidden style={{
      display: "flex", alignItems: "flex-end", justifyContent: "center", gap: 9, height, padding: "0 4px",
      transformOrigin: "bottom", transform: fading ? "scaleY(0.45)" : "scaleY(1)", opacity: fading ? 0.4 : 1,
      transition: fading ? "transform 20s linear, opacity 20s linear" : "transform .4s ease, opacity .4s ease",
    }}>
      <style>{VIZ_KEYS}</style>
      {STEMS.map((s, i) => {
        const run = playing ? "running" : "paused";
        return (
          <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>
            <span className="fw-viz-bloom" style={{ lineHeight: 0, transformOrigin: "center bottom", animation: `fwVizBloom ${s.d}s ease-in-out ${s.p}s infinite alternate`, animationPlayState: run }}>
              <MiniBloom size={12} color={s.c} accent={s.a} />
            </span>
            <span className="fw-viz-stem" style={{ width: 2.5, height: Math.round(height * s.h), borderRadius: 999, background: `linear-gradient(180deg, ${s.c}, ${T.sage}66)`, transformOrigin: "bottom", animation: `fwVizStem ${s.d}s ease-in-out ${s.p}s infinite alternate`, animationPlayState: run }} />
          </div>
        );
      })}
    </div>
  );
});
