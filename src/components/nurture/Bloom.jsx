// ── the bloom — genuinely distinct artwork per FORM, drawn in the phase colour with the
// user's identity accent, opening across five growth stages and breathing gently (stilled
// for resting + reduced-motion). Hand-drawn SVG; no emoji, no raster. ──
const STEM = "#73855F", STEM_HI = "#8FAF8F", LEAF = "#86A479", LEAF_DK = "#6E8A63", SOIL = "#8A7A63";

// a soft upward teardrop petal centred at (x,y), length L, width W, rotated `rot°`
function petal(x, y, L, W, rot, fill, op, key) {
  const d = `M${x} ${y} C ${x - W} ${y - L * 0.34}, ${x - W * 0.55} ${y - L}, ${x} ${y - L} C ${x + W * 0.55} ${y - L}, ${x + W} ${y - L * 0.34}, ${x} ${y} Z`;
  return <path key={key} d={d} fill={fill} opacity={op} transform={`rotate(${rot} ${x} ${y})`} />;
}
function lighten(hex, t) {
  try { const n = parseInt(hex.slice(1), 16); let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.round(r + (255 - r) * t); g = Math.round(g + (255 - g) * t); b = Math.round(b + (255 - b) * t);
    return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`; } catch { return hex; }
}

export function Bloom({ form, stageIdx, color, accent, resting, bright, size = 190, rare = null }) {
  const open = Math.min(1, Math.max(0, stageIdx / 4));   // 0 → 1 across the five stages
  const seed = stageIdx === 0;
  const op = resting ? 0.5 : (bright ? 1 : 0.92);
  const tall = form.key === "foxglove";
  const headY = seed ? 70 : (tall ? 60 - open * 16 : 74 - open * 38);   // flower head rises as it grows
  const cx = 50;
  const light = lighten(color, 0.4), deep = color;
  // RARE / MILESTONE treatment — a tasteful gold halo (collection, not a badge). No emoji.
  const GOLD = "#A8893F";
  const gid = `${form.key}-${color.replace("#", "")}`;          // unique-enough gradient id
  const breath = { transformOrigin: `${cx}px ${headY}px`, animation: resting ? "none" : "fwBreath 6s ease-in-out infinite" };
  const stemTopY = seed ? 80 : headY + (tall ? 4 : (form.fern ? 0 : 5));
  const showStem = !seed && !form.fern;
  const leaf1 = stageIdx >= 1, leaf2 = stageIdx >= 2;

  return (
    <div aria-hidden style={{ width: size, height: size, position: "relative" }}>
      <style>{`@keyframes fwBreath{0%,100%{transform:scale(1)}50%{transform:scale(1.04)}}@keyframes fwSway{0%,100%{transform:rotate(-1.5deg)}50%{transform:rotate(1.5deg)}}@media (prefers-reduced-motion:reduce){.fw-breath,.fw-sway{animation:none!important}}`}</style>
      <svg viewBox="0 0 100 100" width={size} height={size}>
        <defs>
          <radialGradient id={`glow-${gid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={color} stopOpacity={bright ? 0.26 : 0.16} />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`pet-${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={light} /><stop offset="100%" stopColor={deep} />
          </linearGradient>
        </defs>

        {/* soft halo */}
        <circle cx={cx} cy={headY} r={20 + open * 22} fill={`url(#glow-${gid})`} />
        {/* RARE — a gold halo ring + a quiet scatter of radiating points (gilded / haloed /
            inked variants differ only in weight). Tasteful, brand gold, no emoji, no "badge". */}
        {rare && (() => {
          const rr = 30 + open * 8;
          const ringW = rare === "gilded" ? 1.8 : rare === "inked" ? 1.0 : 1.4;
          const dash = rare === "haloed" ? "1.4 4.2" : (rare === "inked" ? "0.6 3" : "none");
          return (
            <g opacity={resting ? 0.4 : 0.85}>
              <circle cx={cx} cy={headY} r={rr} fill="none" stroke={GOLD} strokeWidth={ringW} strokeDasharray={dash} opacity="0.7" />
              {Array.from({ length: 12 }).map((_, i) => {
                const a = (i * 30) * Math.PI / 180; const ro = rr + 3.4;
                return <circle key={i} cx={cx + Math.cos(a) * ro} cy={headY + Math.sin(a) * ro} r={i % 3 === 0 ? 1 : 0.6} fill={GOLD} opacity={0.8} />;
              })}
            </g>
          );
        })()}
        {/* ground + soil mound */}
        <path d="M22 90 Q50 84 78 90" stroke={SOIL} strokeWidth="1.6" fill="none" opacity="0.5" strokeLinecap="round" />
        {seed && <g><ellipse cx={cx} cy="87" rx="11" ry="5" fill={SOIL} opacity="0.4" /><path d={`M50 86 q -1 -5 0 -8`} stroke={STEM} strokeWidth="2" fill="none" strokeLinecap="round" /><circle cx={cx} cy="77" r="2.4" fill={STEM_HI} /><ellipse cx="46" cy="80" rx="3" ry="1.6" fill={LEAF} opacity="0.9" transform="rotate(-24 46 80)" /><ellipse cx="54" cy="80" rx="3" ry="1.6" fill={LEAF} opacity="0.9" transform="rotate(24 54 80)" /></g>}

        {/* stem + leaves (radiating + poppy + bells; fern draws its own) */}
        {showStem && <path d={`M50 88 C 49 ${72} 51 ${stemTopY + 8} 50 ${stemTopY}`} stroke={STEM} strokeWidth="2.4" fill="none" strokeLinecap="round" />}
        {showStem && leaf1 && <path d={`M50 72 C 39 68 33 71 31 78 C 40 79 48 76 50 71 Z`} fill={LEAF} opacity="0.92" />}
        {showStem && leaf2 && <path d={`M50 66 C 61 62 67 65 69 72 C 60 73 52 70 50 65 Z`} fill={LEAF_DK} opacity="0.86" />}

        {!seed && (
          <g className={tall || form.fern ? "fw-sway" : "fw-breath"} style={tall || form.fern ? { transformOrigin: "50px 84px", animation: resting ? "none" : "fwSway 7s ease-in-out infinite" } : breath}>
            {/* ───────── PEONY — lush layered ruffle ───────── */}
            {form.key === "peony" && (() => {
              const R = 8 + open * 10;
              const ring = (count, len, wid, rad, fill, o) => Array.from({ length: count }).map((_, i) => {
                const ang = i * (360 / count); const a = ang * Math.PI / 180;
                const px = cx + Math.cos(a - Math.PI / 2) * rad, py = headY + Math.sin(a - Math.PI / 2) * rad;
                return petal(px, py, len, wid, ang, fill, o, `${count}-${i}`);
              });
              return <g>
                {ring(9, R + 4, R * 0.62, R * 0.5, `url(#pet-${gid})`, op * 0.95)}
                {ring(8, R, R * 0.55, R * 0.28, light, op)}
                {open > 0.4 && ring(6, R * 0.7, R * 0.5, R * 0.12, lighten(color, 0.6), op)}
                <circle cx={cx} cy={headY} r={2 + open * 2} fill={resting ? "#C9BCA6" : accent} />
              </g>;
            })()}

            {/* ───────── DAISY — fine rays (pale phase tint, so the phase reads) + accent disc ───────── */}
            {form.key === "daisy" && (() => {
              const n = 16, L = 8 + open * 13, W = 1.8 + open * 1.7;
              const ray = lighten(color, 0.5);                 // pale, but carries the phase hue
              return <g>
                {Array.from({ length: n }).map((_, i) => { const ang = i * (360 / n);
                  return petal(cx, headY, L, W, ang, ray, op, i); })}
                {Array.from({ length: n }).map((_, i) => { const ang = i * (360 / n) + 360 / (n * 2);
                  return petal(cx, headY, L * 0.62, W * 0.85, ang, lighten(color, 0.68), op * 0.9, `b${i}`); })}
                <circle cx={cx} cy={headY} r={3.4 + open * 3.4} fill={accent} />
                <circle cx={cx} cy={headY} r={1.6 + open * 1.6} fill={deep} opacity="0.5" />
              </g>;
            })()}

            {/* ───────── FOXGLOVE — full spire of speckled tubular bells ───────── */}
            {form.key === "foxglove" && (() => {
              const bells = 3 + Math.round(open * 4);          // up to 7 — a fuller spike
              const top = headY - 4;
              return <g>
                <path d={`M50 88 C 49 72 51 ${top + 12} 50 ${top - 2}`} stroke={STEM} strokeWidth="2.6" fill="none" strokeLinecap="round" />
                {leaf1 && <path d="M50 76 C 39 73 33 76 31 83 C 40 84 48 81 50 75 Z" fill={LEAF} opacity="0.92" />}
                {leaf2 && <path d="M50 70 C 60 67 66 70 68 76 C 59 77 52 74 50 69 Z" fill={LEAF_DK} opacity="0.85" />}
                {/* bells hang along the stalk, larger and lower, smaller toward the tip */}
                {Array.from({ length: bells }).map((_, i) => {
                  const y = top + 6 + i * (5 + open * 1.2); const sx = cx + (i % 2 ? 6.5 : -6.5);
                  const w = 4.5 + open * 2.6 + i * 0.6, h = 6.5 + open * 3.5;
                  return <g key={i}>
                    <path d={`M${sx} ${y - h} C ${sx - w} ${y - h} ${sx - w} ${y} ${sx - w * 0.6} ${y + 2} C ${sx} ${y + 4} ${sx + w * 0.6} ${y + 4} ${sx + w * 0.6} ${y + 2} C ${sx + w} ${y} ${sx + w} ${y - h} ${sx} ${y - h} Z`} fill={`url(#pet-${gid})`} opacity={op} />
                    <path d={`M${sx - w * 0.5} ${y - 1} C ${sx} ${y + 1.5} ${sx + w * 0.5} ${y + 1.5} ${sx + w * 0.5} ${y - 1}`} fill={lighten(color, 0.45)} opacity={op * 0.7} />
                    <circle cx={sx - 1.3} cy={y - h * 0.4} r="0.8" fill={accent} opacity={op} />
                    <circle cx={sx + 1.1} cy={y - h * 0.25} r="0.8" fill={accent} opacity={op} />
                    <circle cx={sx} cy={y - h * 0.6} r="0.7" fill={accent} opacity={op * 0.8} />
                  </g>;
                })}
                {/* unopened buds clustered at the tip */}
                <ellipse cx={cx - 2} cy={top} rx="2" ry="3" fill={deep} opacity={op * 0.9} />
                <ellipse cx={cx + 2} cy={top - 2} rx="1.8" ry="2.6" fill={lighten(color, 0.3)} opacity={op * 0.9} />
                <ellipse cx={cx} cy={top - 4} rx="1.5" ry="2.2" fill={lighten(color, 0.5)} opacity={op * 0.85} />
              </g>;
            })()}

            {/* ───────── FERN — arching frond of paired leaflets ───────── */}
            {form.fern && (() => {
              const pairs = 3 + Math.round(open * 4);
              return <g>
                <path d={`M50 88 C 50 70 ${50 + open * 10} ${50} ${50 + open * 14} ${82 - open * 52}`} stroke={STEM} strokeWidth="2" fill="none" strokeLinecap="round" />
                {Array.from({ length: pairs }).map((_, i) => {
                  const t = i / (pairs - 1 || 1);
                  const ry = 82 - open * 52 * (1 - t) - t * 4;
                  const rx = 50 + open * 14 * t * t;
                  const w = (9 - i * 1.0) * (0.45 + open * 0.7); if (w <= 1) return null;
                  return <g key={i}>
                    <ellipse cx={rx - 3.4} cy={ry} rx={w / 2} ry="2.1" fill={color} opacity={op * 0.9} transform={`rotate(-34 ${rx - 3.4} ${ry})`} />
                    <ellipse cx={rx + 3.4} cy={ry} rx={w / 2} ry="2.1" fill={LEAF_DK} opacity={op * 0.9} transform={`rotate(34 ${rx + 3.4} ${ry})`} />
                  </g>;
                })}
                {/* young fiddlehead curl in accent */}
                {open < 0.5 ? <circle cx={50 + open * 14} cy={82 - open * 52} r={2 + (0.5 - open) * 4} fill="none" stroke={accent} strokeWidth="1.4" opacity={op} />
                  : <circle cx={50 + open * 14} cy={82 - open * 52} r="1.8" fill={accent} opacity={op} />}
              </g>;
            })()}

            {/* ───────── POPPY — four crinkled cups, dark eye ───────── */}
            {form.key === "poppy" && (() => {
              const L = 10 + open * 13, W = 8 + open * 6.5;
              return <g>
                {[18, 105, 195, 285].map((ang, i) => petal(cx, headY, L, W, ang, i % 2 ? `url(#pet-${gid})` : deep, op * (i % 2 ? 0.95 : 0.88), i))}
                {open > 0.45 && <g>
                  <circle cx={cx} cy={headY} r={2.6 + open * 2} fill="#2A1F16" opacity={resting ? 0.5 : 0.85} />
                  {Array.from({ length: 8 }).map((_, i) => { const a = i * 45 * Math.PI / 180; const r = 3.4 + open * 2.4;
                    return <circle key={i} cx={cx + Math.cos(a) * r} cy={headY + Math.sin(a) * r} r="0.8" fill={accent} opacity={op} />; })}
                </g>}
              </g>;
            })()}

            {/* ───────── FORGET-ME-NOT — cluster of tiny five-petal flowers ───────── */}
            {form.key === "forget" && (() => {
              const florets = open < 0.4 ? 3 : open < 0.75 ? 5 : 7;
              const spots = [[0, 0], [-7, 2], [7, 2], [-3.5, -6], [3.5, -6], [-9, -4], [9, -4]];
              const fr = 1.4 + open * 1.6;
              return <g>
                {spots.slice(0, florets).map(([dx, dy], i) => {
                  const fx = cx + dx * (0.6 + open * 0.5), fy = headY + dy * (0.6 + open * 0.5);
                  return <g key={i}>
                    {[0, 72, 144, 216, 288].map((ang) => { const a = ang * Math.PI / 180;
                      return <circle key={ang} cx={fx + Math.cos(a) * fr * 1.1} cy={fy + Math.sin(a) * fr * 1.1} r={fr} fill={i % 2 ? color : light} opacity={op} />; })}
                    <circle cx={fx} cy={fy} r={fr * 0.6} fill={accent} opacity={op} />
                  </g>;
                })}
              </g>;
            })()}

          </g>
        )}
      </svg>
    </div>
  );
}
