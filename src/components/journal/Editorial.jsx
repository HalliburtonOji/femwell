// FemWell Journal — Editorial shell kit (Phase 0)
// Extracted byte-for-byte from the signed-off Editorial demo (src/pages/JournalDemo1.jsx,
// origin/main 2e80e7a): paper texture, frozen inkCarve pen-depth, palette, type roles,
// letterpress, masthead/footer primitives. Secondary voice = Cormorant italic (Caveat removed per Halli; palette = Ephesis + Cormorant only).
// Brand-pure: no emoji; Lucide + custom SVG only.
import { useEffect } from "react";
import { Lock } from "lucide-react";

// ── palette (brand cream + espresso; one restrained crimson) ──
export const T = {
  paper:    "#ECE7DA",   // light matte stationery cream (reference paper — lifted, cleaner)
  paperHi:  "#F4EFE3",   // insets / cards
  paperDeep:"#D8CFBC",   // deckle / hairline wash
  ink:      "#0B0805",   // primary ink — pushed to effectively black (Halli: really dark)
  inkSoft:  "#1A140D",   // secondary ink — much darker
  muted:    "#2E261B",   // muted labels/dates — much darker (Halli: darker x3)
  gold:     "#A8893F",   // deepened muted hairline accent
  crimson:  "#BC2E27",   // THE heart — the single colour pop
  blush:    "#E8B4B8", sage: "#8FAF8F",
  dusk:     "#211A12",   // the one warm near-black "dusk" surface (Tonight card) — NOT a violet
  wax:      "#EFE3C9",   // warm-cream inset for wax seals / mic / reaction discs (named, was a literal)
};

// ── z-index scale (H8) — one ladder so overlay peers don't collide and the 18+
// AgeGate always wins. Reference these instead of ad-hoc zIndex numbers.
export const Z = { sheet: 60, raised: 80, modal: 100, composer: 120, gate: 3000 };

// ── M1: shared Escape-to-close for every overlay (consistent dismissal). Pair with
// role="dialog" aria-modal on the container. (React import is at file top.)
export function useEscape(onClose) {
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}

// ── type roles ──
export const SCRIPT = '"Ephesis","Pinyon Script",cursive';        // display voice — MONOLINE roundhand matched to IMG_9854 (Ephesis: closest real web font)
export const HAND   = '"Cormorant Garamond","Fraunces",Georgia,serif'; // secondary VOICE — Cormorant (rendered italic by <Hand>). Caveat REMOVED per Halli: palette = Ephesis + Cormorant only.
export const SERIF  = '"Cormorant Garamond","Fraunces",Georgia,serif'; // long-form reading bodies only
export const UI     = 'ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif'; // editorial chrome (eyebrows, dates) — system sans, NOT 'Inter' (which is app-remapped to Cormorant)

// ── letterpress text-shadows ──
export const PRESS      = "0 1px 0 rgba(255,253,247,0.9), 0 -1px 0 rgba(28,20,12,0.5), 0 2px 2px rgba(40,30,18,0.10)";
export const PRESS_DARK = "0 1px 1px rgba(0,0,0,0.55), 0 -1px 0 rgba(255,255,255,0.16)"; // light ink debossed into the dusk card

// ── the heart — the single colour pop ──
export function Heart({ size = 18, style }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" style={{ display: "inline-block", verticalAlign: "middle", ...style }} aria-hidden>
      <path d="M12 20.3C7 16.6 3.6 13.8 3.6 9.7 3.6 7.2 5.5 5.4 7.9 5.4c1.6 0 3.1.9 3.9 2.3.2.3.6.3.8 0 .8-1.4 2.3-2.3 3.9-2.3 2.4 0 4.3 1.8 4.3 4.3 0 4.1-3.4 6.9-8.4 10.6-.2.1-.4.1-.6 0Z"
        fill={T.crimson} transform="rotate(-6 12 12)" />
      <circle cx="9.2" cy="9.4" r="1.5" fill="#fff" opacity="0.85" />
      <circle cx="6.6" cy="14.3" r="0.9" fill={T.crimson} opacity="0.55" />
    </svg>
  );
}

// ── real matte-cream paper texture (shared with index.css) ──
export const PAPER_TEX = "/paper-texture.png";

// ── paper background recipe (apply to the page root) ──
export const PAPER_BG = {
  backgroundColor: T.paper,
  backgroundImage:
    `radial-gradient(130% 80% at 28% -6%, rgba(255,253,247,0.6) 0%, rgba(255,253,247,0) 44%),` + // soft top-left light
    `radial-gradient(135% 120% at 50% 48%, rgba(0,0,0,0) 56%, rgba(58,48,32,0.16) 100%),` +       // gentle edge vignette (lighter than v2)
    `linear-gradient(rgba(238,233,222,0.5), rgba(238,233,222,0.5)),` +                            // cream wash — calms the grain for legibility
    `url("${PAPER_TEX}")`,                                                                        // real paper-grain image
  backgroundSize: "auto, auto, auto, 300px 300px",
  backgroundRepeat: "no-repeat, no-repeat, repeat, repeat",
  // SCROLL (not fixed): a fixed texture stays pinned to the viewport while content
  // scrolls — that read as a "second background scrolling separately" (parallax artifact),
  // and doubled when two PAPER_BG layers nested (page + hub root). Scroll = one coherent
  // background that moves with the page. (Also avoids the known iOS fixed-bg bugs.)
  backgroundAttachment: "scroll, scroll, scroll, scroll",
  backgroundBlendMode: "normal, normal, normal, multiply",
};

// ── FLAT sheet surface — for OVERLAYS that may nest (a sheet over the paper page,
// a full-page surface rendered inside a sheet). PAPER_BG carries POSITIONAL radial
// vignettes sized to each element; when one PAPER_BG element sits inside another the
// two vignettes don't align and their edges show ("a bigger background and a smaller
// one fighting"). SHEET_BG drops the vignettes and keeps only the uniform cream wash
// + the seamlessly-tiling paper grain — so nesting it is invisible (no positioned
// edge to mismatch). One coherent surface, every depth. */
export const SHEET_BG = {
  backgroundColor: T.paper,
  backgroundImage:
    `linear-gradient(rgba(238,233,222,0.5), rgba(238,233,222,0.5)),` +
    `url("${PAPER_TEX}")`,
  backgroundSize: "auto, 300px 300px",
  backgroundRepeat: "repeat, repeat",
  backgroundAttachment: "scroll, scroll",
  backgroundBlendMode: "normal, multiply",
};

// ── CANONICAL cycle-phase colours (brand-identity decision) ──────────────────
// One source of truth, drawn from the brand palette so phase colour never fights the
// cream/plum world: menstrual = crimson (the bleed), follicular = sage (rising, fresh),
// ovulatory = gold (peak), luteal = muted plum (winding down). Earlier the app carried
// several near-duplicate phase sets (#9A2845 vs #C4849A vs #8B2635…); new work uses THIS.
export const PHASE_COLORS = {
  menstrual:  "#BC2E27",   // brand crimson
  follicular: "#8FAF8F",   // brand sage
  ovulatory:  "#D4AF37",   // brand gold
  luteal:     "#8E6E8E",   // muted plum / mauve
};
export const PHASE_LABEL = {
  menstrual: "Menstrual", follicular: "Follicular", ovulatory: "Ovulatory", luteal: "Luteal",
};
export const phaseColor = (p) => PHASE_COLORS[p] || T.gold;

// ── small typographic helpers ──
export function Eyebrow({ children, mb = 0, color = T.muted }) {
  // Brand-P2 type-fix: 10.5 → 12 (chrome floor; the UI sans gets no size-adjust so it read tiny on-device).
  return <div style={{ fontFamily: UI, fontSize: 12, color, letterSpacing: 1.5, fontWeight: 700, textTransform: "uppercase", marginBottom: mb }}>{children}</div>;
}
export function Rule({ w = "100%", c = T.paperDeep, mt = 0, mb = 0 }) {
  return <div style={{ width: w, height: 1, background: c, marginTop: mt, marginBottom: mb }} />;
}
export function Chip({ active, onClick, children }) {
  return (
    <button onClick={onClick} disabled={!onClick} style={{
      background: active ? T.ink : "transparent", color: active ? T.paper : T.muted,
      border: `1px solid ${active ? T.ink : T.paperDeep}`, borderRadius: 999, padding: "5px 12px",
      fontFamily: UI, fontSize: 12, fontWeight: 700, letterSpacing: 0.6, textTransform: "uppercase",
      cursor: onClick ? "pointer" : "default", lineHeight: 1.4,
    }}>{children}</button>
  );
}

// ── carved ink (frozen pen-depth — do NOT iterate this phase) ──
export function carveFilter(size, carve) {
  if (!carve) return undefined;
  return size >= 46 ? "url(#inkCarve)" : "url(#inkCarveSm)";
}
// Display script (Ephesis monoline). Pass-6: depth comes entirely from the SVG carve filter
export function Script({ children, size = 40, color = T.ink, carve = true, style }) {
  return (
    <span style={{ fontFamily: SCRIPT, fontWeight: 400, fontSize: size, lineHeight: 1.2, color,
      display: "block", filter: carveFilter(size, carve),
      textShadow: carve ? undefined : PRESS_DARK, ...style }}>{children}</span>
  );
}
export function Hand({ children, size = 20, color = T.ink, carve = true, style }) {
  // The journal "voice" — formerly Caveat handwriting (removed per Halli). Now the
  // reading serif in ITALIC (Cormorant Garamond italic): legible, on-palette voice.
  return (
    <span style={{ fontFamily: HAND, fontStyle: "italic", fontWeight: 600, fontSize: size, lineHeight: 1.34, color,
      display: "block", filter: carve ? "url(#inkCarveSm)" : undefined, ...style }}>{children}</span>
  );
}


// ── SVG carve filter (the frozen inkCarve relief) ──
export function InkFilter() {
  // Two carved-ink filters (pass-6, research-led — Ms Deep Search). Pipeline per filter:
  //  · feTurbulence + feDisplacementMap  -> ink edges bleed a hair into the paper fibre
  //  · feMorphology(erode)+composite(out) -> a thin INNER perimeter band darkened = ink POOLING at the stroke edge
  //  · SourceAlpha offset DOWN, blur, composite(out) vs alpha -> dark band on the TOP inner wall = the GROOVE shadow (lit from above)
  //  · SourceAlpha offset UP, composite(out) -> light band on the BOTTOM inner edge = the raised BURR catch-light
  //  · (#inkCarve only) blurred+offset alpha flooded dark OUTSIDE the glyph = the paper DENTING/sinking around the stroke,
  //    plus a thin bright outer ring = the raised paper lip. So the PAPER itself reads pressed-in, not just the ink.
  // The original dark ink (SourceGraphic, fibre-displaced) stays on top so colour is preserved (no metallic wash).
  const channel = (
    <>
      <feTurbulence type="fractalNoise" baseFrequency="0.6 0.55" numOctaves="2" seed="4" result="nz" />
      <feDisplacementMap in="SourceGraphic" in2="nz" scale="0.6" xChannelSelector="R" yChannelSelector="G" result="ink" />
      <feMorphology in="SourceAlpha" operator="erode" radius="0.7" result="ero" />
      <feComposite in="SourceAlpha" in2="ero" operator="out" result="ringIn" />
      <feFlood floodColor="#000000" floodOpacity="0.42" result="pc" />
      <feComposite in="pc" in2="ringIn" operator="in" result="pool" />
      <feOffset in="SourceAlpha" dx="0" dy="1.4" result="d1" />
      <feGaussianBlur in="d1" stdDeviation="1" result="d1b" />
      <feComposite in="SourceAlpha" in2="d1b" operator="out" result="topband" />
      <feFlood floodColor="#000000" floodOpacity="0.6" result="gc" />
      <feComposite in="gc" in2="topband" operator="in" result="groove" />
      <feOffset in="SourceAlpha" dx="0" dy="-1.2" result="u1" />
      <feGaussianBlur in="u1" stdDeviation="0.7" result="u1b" />
      <feComposite in="SourceAlpha" in2="u1b" operator="out" result="botband" />
      <feFlood floodColor="#fff8ec" floodOpacity="0.72" result="bc" />
      <feComposite in="bc" in2="botband" operator="in" result="burr" />
    </>
  );
  return (
    <svg width="0" height="0" style={{ position: "absolute", pointerEvents: "none" }} aria-hidden focusable="false">
      {/* large display — includes the outer paper-dent halo + raised paper lip */}
      <filter id="inkCarve" x="-45%" y="-45%" width="190%" height="190%" colorInterpolationFilters="sRGB">
        {/* SYMMETRIC paper-dent: a soft dark ring hugging the stroke on ALL sides (no directional
            offset) = the paper sloping down into the groove around the pen line, not a drop-shadow. */}
        <feMorphology in="SourceAlpha" operator="dilate" radius="1.6" result="grown" />
        <feGaussianBlur in="grown" stdDeviation="1.7" result="grownB" />
        <feComposite in="grownB" in2="SourceAlpha" operator="out" result="ringSym" />
        <feFlood floodColor="#2a2014" floodOpacity="0.16" result="dc" />
        <feComposite in="dc" in2="ringSym" operator="in" result="dent" />
        {/* a thin raised paper lip just outside the edge catching light (symmetric, tight) */}
        <feMorphology in="SourceAlpha" operator="dilate" radius="0.9" result="dl" />
        <feComposite in="dl" in2="SourceAlpha" operator="out" result="outring" />
        <feGaussianBlur in="outring" stdDeviation="0.4" result="lipB" />
        <feFlood floodColor="#fffdf6" floodOpacity="0.42" result="lc" />
        <feComposite in="lc" in2="lipB" operator="in" result="plip" />
        {channel}
        <feMerge>
          <feMergeNode in="dent" /><feMergeNode in="plip" />
          <feMergeNode in="ink" /><feMergeNode in="pool" /><feMergeNode in="groove" /><feMergeNode in="burr" />
        </feMerge>
      </filter>
      {/* smaller voice lines — crisper, no outer halo */}
      <filter id="inkCarveSm" x="-35%" y="-35%" width="170%" height="170%" colorInterpolationFilters="sRGB">
        {channel}
        <feMerge>
          <feMergeNode in="ink" /><feMergeNode in="pool" /><feMergeNode in="groove" /><feMergeNode in="burr" />
        </feMerge>
      </filter>
    </svg>
  );
}

// ── privacy footer ──
export function EditorialFooter() {
  return (
    <footer style={{ textAlign: "center", paddingTop: 8 }}>
      <Rule w={40} c={T.paperDeep} mb={14} />
      <div style={{ display: "inline-flex", alignItems: "center", gap: 7, fontFamily: UI, fontSize: 12, color: T.muted, letterSpacing: 0.8, fontWeight: 600 }}>
        <Lock size={12} /> Locked to you. Always.
      </div>
    </footer>
  );
}

// ── font loader: Ephesis (display) + Cormorant (reading/voice) + Inter (chrome) ── (Caveat removed)
export function useEditorialFonts() {
  useEffect(() => {
    const id = "journal-editorial-fonts";
    if (document.getElementById(id)) return;
    const l = document.createElement("link");
    l.id = id; l.rel = "stylesheet";
    // Palette = Ephesis + Cormorant ONLY. Real Inter is NOT loaded here: 'Inter' is
    // an app-wide alias remapped to Cormorant (size-adjusted) in index.css; injecting
    // real Inter here would override that remap and render off-palette Inter. Pinyon
    // (an Ephesis fallback that never triggers) is likewise not loaded.
    l.href = "https://fonts.googleapis.com/css2?family=Ephesis&family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,400;1,500;1,600&display=swap";
    document.head.appendChild(l);
  }, []);
}
