// ─────────────────────────────────────────────────────────────────────────────
// expandCards.jsx — THE CLIPBOARD'S CARD LANGUAGE (BRAND_IDENTITY §6.7.7).
//
// A collapsed FloraCover <CoverCard> → tap → a full-screen <ExpandDetailCard>
// (big flora cover · Fraunces title · typed blocks · sticky Save + primary action)
// with a scale-fade expand + back/Esc/scrim. ONE expand for every content type, so
// the swipe-through + tap-to-open feel identical everywhere.
//
// THE VARIATION SET (§6.7.7): one `type` per content kind drives the eyebrow, icon,
// colourway, flora scene + the default primary action; typed BLOCKS render only when
// the item carries their data. Consumers (Lifestyle, Library, Programs…) build items
// and the cards do the rest.
//
//   item = {
//     id, type,                       // type ∈ CARD_TYPES (defaults kind/Icon/cw/category/action)
//     title, subtitle, author?, overline?,
//     summary?,                       // §5 a real hook — shown on the COVER + as "In short"
//     meta: [[iconKey, label]…], chips: [str], body: [str],
//     // typed blocks (each optional — presence renders the block):
//     videoSrc?,                      // §1 plays INLINE (FloraCover = the poster). external:true → link out instead
//     audioSrc?,                      // §2 plays INLINE + the flora visualiser
//     external?,                      // true = an off-platform embed (TikTok/YouTube) → never fake-embed, link out
//     gutenbergId? | readingText?,    // §3 books open INTO a paged reading pane (2 taps)
//     onOpenFullReader?,              // §3 the one clear "Open the full reader" option
//     player?, mediaKind?: "audio"|"video", duration?, playerLabel?,  // simulated fallback (demos/no src)
//     excerpt?,                       // an inset pull from the text (story/book)
//     quote?: { text, attrib },       // a big pull-quote (quote/affirmation)
//     reading?: { headline, lines[] },// an almanac/horoscope reading
//     ingredients?: { serves, time, items[] },
//     steps?: [str], stepsLabel?,     // a numbered method (ritual/session/recipe)
//     actions?: [{ label, Icon, primary, onClick }],  // defaults to the type's primary;
//                                     // onClick(item) fires on tap — wire the real deep-link/handler
//     safe?,                          // the anonymity note (content rooms)
//   }
//
// SAVE is CONTROLLED-optional: pass `saved` + `onSave(next, item)` to persist it (e.g. to
// UserProfile + recordLifestyleAction); omit both and it falls back to local state (demos).
//
// CONTENT ONLY. Pointed at people/connection this pattern must run through the DM /
// connection safety rails (consent-gated messaging, anonymity, report/block) — never
// repurpose these cards for people.
// ─────────────────────────────────────────────────────────────────────────────
import React, { useState, useEffect, useRef, useCallback } from "react";
import useReadingPlace from "@/components/lifestyle-elite/useReadingPlace";
import { T, SERIF, UI, PAPER_BG, Heart } from "@/components/journal/Editorial";
import { OXBLOOD } from "@/components/brand/SliderKit";
import { base44 } from "@/api/base44Client";
import { usePodcastPlayer } from "@/hooks/usePodcastPlayer";
import { Link, useInRouterContext } from "react-router-dom";
import { playableEpisode, episodeSourceUrl, episodeOwner, mediaUrl } from "@/components/lifestyle/listen/episode";
import { withTimeout } from "@/utils/safeEntity";
import ReadingColumn from "@/components/brand/ReadingColumn";
import FloraCover from "@/components/brand/FloraCover";
import FocusedLifestyleSheet, { FocusedText, firstSentences } from "@/components/lifestyle-elite/FocusedLifestyleSheet";
import ReadStoryVoice from "@/components/lifestyle-elite/ReadStoryVoice";
import { isCurrentEditorialNews } from "@/data/lifestyleEditorialDrafts";
import { isOwnLifestyleDetailUrl } from "@/lib/editorialRelease";
import { availableEpisodeSource, knownUnplayableAudio } from "@/data/lifestyleMediaAvailability";
import { ChapterBlock } from "@/utils/chapterProse";
import { cwOf, Pollinator, floraKeyframes, FlowerGlyph } from "@/components/brand/flora";
import {
  ChevronRight, ChevronLeft, ArrowLeft, Play, Pause, Bookmark, BookmarkCheck, Quote as QuoteIcon,
  BookOpen, Feather, Headphones, Moon, Clock, HeartPulse, Book, Users, Flame,
  MessageCircle, Sparkles, Leaf, Film, UtensilsCrossed, ListChecks, Star, Sun, Wind, ExternalLink,
} from "lucide-react";

export const SCRIPT = '"Ephesis","Pinyon Script",cursive';
export const FRAUNCES = '"Fraunces","Cormorant Garamond",Georgia,serif';
export const reduceMotion = () => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
export const ICON = {
  BookOpen, Feather, Headphones, Moon, Clock, HeartPulse, Book, Users, Flame,
  MessageCircle, Sparkles, Leaf, Play, ChevronRight, Film, UtensilsCrossed, ListChecks, Star, Sun, Wind, Quote: QuoteIcon,
};

// Decode HTML entities so a real title/body reads as text, not "&apos;The Interview&apos;:
// Robby Hoffman". Named set covers the common ones; numeric (&#39; &#8217; …) handled
// generically. Applied at the shared card layer (resolveCard) so EVERY card is covered.
const HTML_ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", middot: "·", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", deg: "°", pound: "£", euro: "€" };
const decodeOnce = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]*);/gi, (m, e) => {
  if (e[0] === "#") { const cp = (e[1] === "x" || e[1] === "X") ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(cp) ? String.fromCodePoint(cp) : m; }
  const v = HTML_ENT[e.toLowerCase()]; return v != null ? v : m;
});
// Ingested titles are sometimes DOUBLE-encoded ("Legs &amp;amp; Back" → "&amp;" → "&"), so decode
// repeatedly until it settles (capped, so a literal "&amp;" in prose can't loop).
export const decodeEntities = (s) => {
  if (typeof s !== "string") return s;
  let out = s, prev;
  for (let i = 0; i < 3 && out !== prev; i++) { prev = out; out = decodeOnce(out); }
  return out;
};

// ── THE VARIATION SET — one entry per content type (§6.7.7) ──────────────────
// kind = the card's eyebrow · Icon = its mark · cw = colourway (carries meaning)
// category = the FloraCover scene segment · primary = the default inline action.
export const CARD_TYPES = {
  article:     { kind: "Read · Essay",        Icon: "BookOpen",        cw: "cream",    category: "essay read longread",     primary: { label: "Read this",    Icon: "BookOpen" } },
  book:        { kind: "Book · Book club",    Icon: "Book",            cw: "gold",     category: "book fiction read",       primary: { label: "Open reader",  Icon: "Book" } },
  audio:       { kind: "Listen · Podcast",    Icon: "Headphones",      cw: "sage",     category: "listen podcast rest",     primary: { label: "Open episode", Icon: "Headphones" } },
  session:     { kind: "Session · Guided",    Icon: "HeartPulse",      cw: "sky",      category: "calm breathe meditation", primary: { label: "Begin",        Icon: "Play" } },
  daily_story: { kind: "Daily Story · Today", Icon: "Feather",         cw: "plum",     category: "story chapter fiction",   primary: { label: "Read today's chapter", Icon: "Feather" } },
  video:       { kind: "Watch · Film",        Icon: "Film",            cw: "gold",     category: "creative watch make",     primary: { label: "Watch",        Icon: "Film" } },
  ritual:      { kind: "Ritual · Practice",   Icon: "Sparkles",        cw: "sage",     category: "ritual practice calm",    primary: { label: "Begin",        Icon: "Play" } },
  quote:       { kind: "A line · To keep",    Icon: "Quote",           cw: "blush",    category: "spirit ritual affirm",    primary: { label: "Set as today's", Icon: "Star" } },
  horoscope:   { kind: "Your sky · Almanac",  Icon: "Moon",            cw: "lavender", category: "astrology moon sky",      primary: { label: "Read your reading", Icon: "Moon" } },
  recipe:      { kind: "Recipe · Tonight",    Icon: "UtensilsCrossed", cw: "coral",    category: "recipe nourish cook",     primary: { label: "Cook this",    Icon: "Flame" } },
};
export const CARD_TYPE_KEYS = Object.keys(CARD_TYPES);

// merge the type's defaults into an item — consumers can pass just the content.
export function resolveCard(item) {
  const t = CARD_TYPES[item?.type] || {};
  const D = decodeEntities;
  // Headline fields also get emoji + hashtag tails stripped — ingested third-party titles carry
  // them ("Family Reif over the years ♥️", "#yoga") and the brand is no-emoji anywhere. Applied
  // to title/subtitle ONLY, never to body prose.
  const H = (s) => (typeof s === "string"
    ? D(s).replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\u{FE0F}\u{1F1E6}-\u{1F1FF}\u{2764}]/gu, "")
        .replace(/(^|\s)#[\w-]+/g, "").replace(/\s+/g, " ").trim()
    : s);
  return {
    ...t, ...item,
    // decode entities on every text field a card renders (fixes raw "&apos;"/"&amp;" etc.)
    title: H(item.title), subtitle: H(item.subtitle), summary: D(item.summary),
    author: D(item.author), overline: D(item.overline), excerpt: D(item.excerpt),
    kind: item.kind || t.kind,
    Icon: item.Icon || t.Icon,
    cw: item.cw || t.cw || "gold",
    category: item.category || t.category,
    meta: item.meta || [],
    chips: (item.chips || []).map(D),
    body: (item.body || []).map(D),
    ...(Array.isArray(item.takeaways) ? { takeaways: item.takeaways.map(D) } : {}),
    actions: item.actions || (t.primary ? [{ ...t.primary, primary: true }] : []),
  };
}

export const Chip = ({ children, accent }) => (
  <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: accent, background: `${accent}14`, border: `1px solid ${accent}44`, borderRadius: 999, padding: "5px 12px" }}>#{children}</span>
);

// a SIMULATED inline player (the reference's "anthem") — audio or video framing
export function InlinePlayer({ label, duration = 300, accent, mediaKind = "audio" }) {
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const raf = useRef(null);
  const last = useRef(0);
  const tick = useCallback((now) => {
    if (!last.current) last.current = now;
    const dt = (now - last.current) / 1000; last.current = now;
    setT((prev) => {
      const next = prev + dt;
      if (next >= duration) { setPlaying(false); return 0; }
      raf.current = requestAnimationFrame(tick);
      return next;
    });
  }, [duration]);
  useEffect(() => {
    if (playing) { last.current = 0; raf.current = requestAnimationFrame(tick); }
    return () => raf.current && cancelAnimationFrame(raf.current);
  }, [playing, tick]);
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const pct = Math.min(100, (t / duration) * 100);
  const Mark = mediaKind === "video" ? Film : Headphones;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 13, background: T.paper, border: `1px solid ${T.paperDeep}`, borderRadius: 16, padding: "12px 14px", boxShadow: "inset 0 1px 0 rgba(255,253,247,0.6)" }}>
      <button onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause" : "Play"} style={{ width: 46, height: 46, borderRadius: 999, background: accent, color: "#fff", border: "none", display: "grid", placeItems: "center", cursor: "pointer", flexShrink: 0, boxShadow: `0 4px 14px ${accent}55` }}>
        {playing ? <Pause size={19} /> : <Play size={19} style={{ marginLeft: 2 }} />}
      </button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Mark size={12} color={T.muted} />
          <div style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 700, color: T.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</div>
        </div>
        <div style={{ height: 5, borderRadius: 999, background: T.paperDeep, margin: "8px 0 4px", overflow: "hidden" }}>
          <div style={{ width: `${pct}%`, height: "100%", background: accent, borderRadius: 999, transition: "width .15s linear" }} />
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontFamily: UI, fontSize: 10.5, fontWeight: 600, color: T.muted }}>
          <span>{fmt(t)}</span><span>{fmt(duration)}</span>
        </div>
      </div>
    </div>
  );
}

// ── typed BLOCKS — render only when the item carries their data ───────────────
const blockHead = (accent) => ({ fontFamily: UI, fontSize: 10.5, fontWeight: 800, letterSpacing: ".1em", textTransform: "uppercase", color: accent, marginBottom: 7 });

function PullQuote({ quote, accent }) {
  return (
    <div style={{ textAlign: "center", padding: "18px 14px", background: `${accent}0F`, border: `1px solid ${accent}33`, borderRadius: 18, marginBottom: 16 }}>
      <QuoteIcon size={20} color={accent} style={{ transform: "scaleX(-1)", opacity: 0.7 }} />
      <p style={{ fontFamily: FRAUNCES, fontWeight: 600, fontSize: 23, lineHeight: 1.3, color: OXBLOOD, margin: "8px 0 6px" }}>{quote.text}</p>
      {quote.attrib && <p style={{ fontFamily: UI, fontSize: 12, fontWeight: 700, color: T.muted, margin: 0 }}>— {quote.attrib}</p>}
    </div>
  );
}
function ReadingBlock({ reading, accent }) {
  return (
    <div style={{ background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderLeft: `4px solid ${accent}`, borderRadius: 16, padding: "14px 15px", marginBottom: 16 }}>
      <div style={blockHead(accent)}>Today's reading</div>
      {reading.headline && <p style={{ fontFamily: SERIF, fontStyle: "italic", fontWeight: 600, fontSize: 19, color: OXBLOOD, margin: "0 0 8px", lineHeight: 1.3 }}>{reading.headline}</p>}
      {(reading.lines || []).map((l, i) => <p key={i} style={{ fontFamily: SERIF, fontSize: 15.5, color: T.inkSoft, lineHeight: 1.55, margin: "0 0 8px" }}>{l}</p>)}
    </div>
  );
}
function ExcerptBlock({ excerpt, accent, label = "An excerpt" }) {
  return (
    <div style={{ borderLeft: `2px solid ${accent}`, padding: "2px 0 2px 14px", marginBottom: 16 }}>
      <div style={blockHead(accent)}>{label}</div>
      <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 16.5, color: T.inkSoft, lineHeight: 1.55, margin: 0 }}>{excerpt}</p>
    </div>
  );
}
function IngredientsBlock({ ingredients, accent }) {
  return (
    <div style={{ background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderRadius: 16, padding: "14px 15px", marginBottom: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <span style={blockHead(accent)}>Ingredients</span>
        <span style={{ fontFamily: UI, fontSize: 11, fontWeight: 700, color: T.muted }}>{[ingredients.serves, ingredients.time].filter(Boolean).join(" · ")}</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {(ingredients.items || []).map((it, i) => (
          <div key={i} style={{ display: "flex", gap: 9, alignItems: "flex-start" }}>
            <span style={{ width: 6, height: 6, borderRadius: 999, background: accent, marginTop: 8, flexShrink: 0 }} />
            <span style={{ fontFamily: SERIF, fontSize: 15.5, color: T.ink, lineHeight: 1.45 }}>{it}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
function StepsBlock({ steps, accent, label = "How it goes" }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={blockHead(accent)}>{label}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {steps.map((s, i) => (
          <div key={i} style={{ display: "flex", gap: 11, alignItems: "flex-start" }}>
            <span style={{ width: 24, height: 24, borderRadius: 999, background: `${accent}1F`, color: accent, display: "grid", placeItems: "center", flexShrink: 0, fontFamily: UI, fontSize: 12, fontWeight: 800 }}>{i + 1}</span>
            <span style={{ fontFamily: SERIF, fontSize: 15.5, color: T.ink, lineHeight: 1.5 }}>{s}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── §5 SUMMARY — a card must never look empty. One real, warm sentence of substance.
// Ladder: summary → subtitle → excerpt → first line of body. Never a label, never lorem.
//
// RESEARCHED (16/07/2026): honesty does NOT cost taps — concreteness→clicks is an inverted-U
// (8,977 A/B tests): being too VAGUE lowers clicks, and habitual clickbait cuts trust for
// 54.5% of readers. So write the real thing. And per NN/g's "4 Ss", a summary that merely
// RESTATES THE TITLE is worse than nothing — it's the empty space, with words in it. We guard
// against it here rather than trusting copy discipline.
const normText = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
export function restatesTitle(s, title) {
  const a = normText(s), b = normText(title);
  if (!a || !b) return false;
  return a === b || a.startsWith(b) || b.startsWith(a);
}
// The card's hook AT REST. A card with room must not show two lines and a void — so we don't
// take the FIRST candidate (that let a one-line `subtitle` beat a full body), we take the first
// genuinely SUBSTANTIAL one, and fall back to the richest text we actually have.
// Never invents: everything here is the item's own words.
const SUBSTANTIAL = 160; // chars — roughly three lines on a card; below this a card looks starved
export function summaryOf(item) {
  const cands = [item?.summary, item?.excerpt, item?.subtitle, ...(Array.isArray(item?.body) ? item.body : [item?.body])]
    .map((c) => (typeof c === "string" ? c.trim() : ""))
    .filter((s) => s && !restatesTitle(s, item?.title));
  if (!cands.length) return "";
  return cands.find((s) => s.length >= SUBSTANTIAL) || cands.slice().sort((a, b) => b.length - a.length)[0];
}
// The FULL read for the expand — every distinct paragraph the item carries, richest first,
// de-duplicated (the hook is usually also body[0], and repeating it reads like a stutter).
export function paragraphsOf(item) {
  const seen = new Set();
  const out = [];
  const push = (s) => {
    const t = (typeof s === "string" ? s : "").trim();
    if (!t) return;
    const key = t.slice(0, 60).toLowerCase();
    if (seen.has(key)) return;
    seen.add(key); out.push(t);
  };
  (Array.isArray(item?.body) ? item.body : [item?.body]).forEach(push);
  if (!out.length) { push(item?.summary); push(item?.excerpt); push(item?.subtitle); }
  // a blob carrying real paragraph breaks → split it, so the expand reads as prose rather than
  // one lump. (No length threshold: if the author put a paragraph break there, honour it.)
  return out.flatMap((p) => (/\n\s*\n/.test(p) ? p.split(/\n\s*\n+/).map((s) => s.trim()).filter(Boolean) : [p]));
}
// piece G — the OPEN state's prose reads the item's OWN body ONLY, never falling back to
// the summary/subtitle (that echoed the collapsed teaser — the exact "open just repeats the
// card" bug). Consumers feed `body` the real full text (the ~4,300-char lede / chapter
// bodies); a summary-only item renders NO prose here and leans on its "In short" + takeaways
// blocks instead. Same paragraph-splitting + de-dup as paragraphsOf, minus the fallback.
export function bodyParagraphs(item) {
  const seen = new Set();
  const out = [];
  const push = (s) => {
    const t = (typeof s === "string" ? s : "").trim();
    if (!t) return;
    const k = t.slice(0, 60).toLowerCase();
    if (seen.has(k)) return;
    seen.add(k); out.push(t);
  };
  (Array.isArray(item?.body) ? item.body : [item?.body]).forEach(push);
  return out.flatMap((p) => (/\n\s*\n/.test(p) ? p.split(/\n\s*\n+/).map((s) => s.trim()).filter(Boolean) : [p]));
}
// piece G — real takeaways from the item's OWN data. For the 85% of articles with no
// full lede but real `takeaways`, this is how the open still says MORE than the teaser —
// without inventing a word. (Never renders unless the item carries them.)
function TakeawaysBlock({ items, accent }) {
  if (!items || !items.length) return null;
  return (
    <div style={{ background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderLeft: `4px solid ${accent}`, borderRadius: 16, padding: "14px 15px", marginBottom: 16 }}>
      <div style={blockHead(accent)}>Worth taking away</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {items.map((t, i) => (
          <div key={i} style={{ display: "flex", gap: 11, alignItems: "flex-start" }}>
            <span style={{ width: 22, height: 22, borderRadius: 999, background: `${accent}1F`, color: accent, display: "grid", placeItems: "center", flexShrink: 0, marginTop: 1 }}><Leaf size={12} /></span>
            <span style={{ fontFamily: SERIF, fontSize: 15.5, color: T.ink, lineHeight: 1.5 }}>{t}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
function SummaryBlock({ text, accent }) {
  if (!text) return null;
  return (
    <div style={{ background: `${accent}0E`, border: `1px solid ${accent}30`, borderRadius: 16, padding: "13px 15px", marginBottom: 16 }}>
      <div style={blockHead(accent)}>In short</div>
      <p style={{ fontFamily: SERIF, fontSize: 16, color: T.inkSoft, lineHeight: 1.55, margin: 0 }}>{text}</p>
    </div>
  );
}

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
  const r = size / 2;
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
export function FloraVisualiser({ playing, height = 66, fading = false }) {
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
}

const fmtTime = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00");

// ── §2 REAL inline AUDIO + the flora visualiser ──────────────────────────────
//
// RESEARCHED (16/07/2026) — the card does NOT own a dead-end <audio>. A great spoken-word
// player wants scrub, ±skip, speed, resume, LOCK-SCREEN controls and background continue…
// and `PodcastPlayerProvider` already has ALL of it (Media Session, sleep timer, speed,
// resume-from-position via PodcastListens) with its MiniPlayer mounted globally in Layout.
// So we ROUTE card audio into the app's real player: tap play here and it keeps playing when
// she navigates or locks the phone, and resumes where she left off. Reuse, don't duplicate.
// (Falls back to a local <audio> when rendered outside the provider — e.g. a standalone demo.)
function ActiveClock(props) {
  const player = usePodcastPlayer();
  return <AudioClock {...props} position={player.position} playing={player.isPlaying} status={player.playbackStatus} />;
}

function AudioClock({ focused, accent, duration, position, playing, status }) {
  const pct = duration > 0 ? Math.min(100, (position / duration) * 100) : 0;
  return <>
    <div style={{ height: 5, borderRadius: 999, background: focused ? "#DFE5E1" : T.paperDeep, margin: "8px 0 4px", overflow: "hidden" }}>
      <div style={{ width: `${pct}%`, height: "100%", background: accent, borderRadius: 999, transition: "width .2s linear" }} />
    </div>
    <div style={{ display: "flex", justifyContent: "space-between", fontFamily: UI, fontSize: focused ? 12 : 10.5, fontWeight: 600, color: focused ? "#51444e" : T.muted }}>
      <span>{fmtTime(position)}</span>
      <span role="status">{status === "buffering" ? "Buffering…" : status === "loading" ? "Starting…" : playing ? "keeps playing while you browse" : duration > 0 ? fmtTime(duration) : "Duration unavailable"}</span>
    </div>
  </>;
}

export function FloraAudio({ src, label, accent, initialDuration = 0, item = {}, compact = false, presentation }) {
  const focused = presentation === "focused";
  const player = usePodcastPlayer({ live: false });
  const ref = useRef(null);
  const [localPlaying, setLocalPlaying] = useState(false);
  const [localT, setLocalT] = useState(0);
  const [localDur, setLocalDur] = useState(initialDuration);
  const [err, setErr] = useState(false);

  const episode = playableEpisode(item,src,initialDuration,label);
  const isThis = !!player?.currentEpisode && player.currentEpisode.id === episode.id &&
    player.currentEpisode.audio_url === episode.audio_url;
  const externalUrl = episodeSourceUrl(episode);
  const playerError = isThis && player.error;
  const busy = isThis && ['loading','buffering'].includes(player.playbackStatus);
  const playing = player ? (isThis && player.isPlaying) : localPlaying;
  const dur = player ? (isThis ? (player.duration || initialDuration) : initialDuration) : localDur;

  const toggle = async () => {
    if (player) {
      if (isThis) { player.togglePlay(); return; }
      setErr(false);
      const started = await player.play(episode);
      if (started === false) setErr(true);
      return;
    }
    const a = ref.current; if (!a) return;
    if (a.paused) {
      setErr(false);
      try {
        const owner = episodeOwner(episode);
        if (owner === false || (owner && (await base44.auth.me({ fresh: true }))?.id !== owner)) throw new Error("Owner changed");
        if (ref.current !== a || !mediaUrl(src)) return;
        window.dispatchEvent(new Event("fw-audio-start"));
        if (a.getAttribute("src") !== src) a.src = src;
        await a.play();
        if (ref.current === a && !a.paused) setLocalPlaying(true);
      } catch { if (ref.current === a) setErr(true); }
    }
    else { a.pause(); setLocalPlaying(false); }
  };

  return (
    <div className="fw-audio-transport" style={{ background: focused ? "#FFFFFF" : T.paper, border: `1px solid ${focused ? "#EAE7E0" : T.paperDeep}`, borderRadius: 16, padding: "12px 14px 10px", boxShadow: focused ? "none" : "inset 0 1px 0 rgba(255,253,247,0.6)" }}>
      <div className="fw-audio-garden"><FloraVisualiser playing={playing} height={compact ? 36 : 66} /></div>
      <div style={{ display: "flex", alignItems: "center", gap: 13, marginTop: 6 }}>
        <button onClick={toggle} aria-label={playing || busy ? "Pause" : playerError || err ? "Retry playback" : "Play"} style={{ width: 46, height: 46, borderRadius: 999, background: accent, color: "#fff", border: "none", display: "grid", placeItems: "center", cursor: "pointer", flexShrink: 0, boxShadow: `0 4px 14px ${accent}55` }}>
          {playing || busy ? <Pause size={19} /> : <Play size={19} style={{ marginLeft: 2 }} />}
        </button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: UI, fontSize: focused ? 14 : 12.5, fontWeight: 700, color: focused ? "#51444e" : T.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</div>
          {isThis ? <ActiveClock focused={focused} accent={accent} duration={dur} />
            : <AudioClock focused={focused} accent={accent} duration={dur} position={player ? 0 : localT} playing={playing} />}
        </div>
      </div>
      {/* SC 1.2.1 — audio-only wants a TRANSCRIPT (not captions). Also just kind: she may
          want to READ the sleep story instead of hearing it. */}
      {(playerError || err) && <p role="alert" style={{fontFamily:UI,fontSize:13,lineHeight:1.5,margin:'10px 0 0',color:T.ink}}>{playerError || 'This one didn’t play.'} {externalUrl && <a href={externalUrl} target="_blank" rel="noopener noreferrer" style={{color:accent}}>Open episode</a>}</p>}
      {episode.transcript && <TranscriptDisclosure text={episode.transcript} accent={accent} focused={focused} />}
      {!player && <audio ref={ref} src={episodeOwner(episode) === null ? mediaUrl(src) || undefined : undefined} preload="none"
        onPause={() => setLocalPlaying(false)}
        onLoadedMetadata={(e) => setLocalDur(e.currentTarget.duration)}
        onTimeUpdate={(e) => setLocalT(e.currentTarget.currentTime)}
        onEnded={() => { setLocalPlaying(false); setLocalT(0); }}
        onError={() => { setErr(true); setLocalPlaying(false); }} />}
    </div>
  );
}

// "Read it instead" — the transcript, folded away until she wants it (WCAG SC 1.2.1).
function TranscriptDisclosure({ text, accent, focused = false }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ marginTop: 10, borderTop: `1px solid ${focused ? "#DFE5E1" : T.paperDeep}`, paddingTop: 9 }}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "transparent", border: "none", padding: 0, cursor: "pointer", fontFamily: UI, fontSize: 12, fontWeight: 700, color: accent }}>
        <BookOpen size={13} /> {open ? "Hide the words" : "Read it instead"}
      </button>
      {open && <p style={{ fontFamily: SERIF, fontSize: 15.5, color: focused ? "#51444e" : T.inkSoft, lineHeight: 1.6, margin: "9px 0 2px", maxHeight: 240, overflowY: "auto" }}>{text}</p>}
    </div>
  );
}

// ── §1 REAL inline VIDEO — the FloraCover IS the poster; tap the bloom-play and the
// real <video> takes its place and plays in-card. Never autoplays; reduced-motion safe.
//
// RESEARCHED (16/07/2026):
//  • Tap-to-play is right for editorial (NN/g: users don't want to be surprised by video).
//    iOS defeats muted-autoplay anyway (pauses when non-visible; disabled in Low Power Mode),
//    so poster + play affordance is the ONLY consistent experience. `playsInline` is mandatory
//    or iPhone forces fullscreen.
//  • NATIVE `controls` beat a custom bar: free fullscreen, PiP, AirPlay, OS caption styling,
//    keyboard. (Do NOT build a custom control bar.)
//  • CAPTIONS are a WCAG SC 1.2.2 **Level A** requirement — and for this app they're a primary
//    use case, not an a11y tax (watched in bed, on mute, beside a sleeping partner). A remote
//    .vtt needs `crossOrigin` on the media element or the track is blocked.
//  • DATA: `preload="metadata"` is NOT cheap (browsers can't predict metadata location → a
//    range-fetch per card on her mobile data). We render NO <video> at all until she taps —
//    and then `preload="none"`. The FloraCover poster is generative SVG: zero fetch.
const isRemote = (u) => { try { return new URL(u, window.location.href).origin !== window.location.origin; } catch { return false; } };
function useWatchPlayback(item, source) {
  const [started, setStarted] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef(0);
  const stop = () => { request.current += 1; setStarted(false); };
  useEffect(() => {
    setStarted(false);
    setError(false);
    return () => { request.current += 1; };
  }, [source, item.id]);
  useEffect(() => {
    if (!started) return;
    const interrupt = event => { if (event.detail !== request) stop(); };
    window.addEventListener("fw-audio-start", interrupt);
    window.addEventListener("fw-video-start", interrupt);
    window.addEventListener("pagehide", interrupt);
    return () => {
      window.removeEventListener("fw-audio-start", interrupt);
      window.removeEventListener("fw-video-start", interrupt);
      window.removeEventListener("pagehide", interrupt);
    };
  }, [started]);
  const play = async () => {
    const ticket = ++request.current;
    const owner = episodeOwner(item);
    setError(false);
    try {
      if (!source || owner === false) throw new Error("Video unavailable");
      if (owner && (await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account"))?.id !== owner) throw new Error("Owner changed");
      if (ticket !== request.current) return;
      window.dispatchEvent(new CustomEvent("fw-video-start", { detail: request }));
      setStarted(true);
    } catch {
      if (ticket === request.current) setError(true);
    }
  };
  const fail = () => { stop(); setError(true); };
  return { started, error, play, fail };
}

export function FloraVideo({ src, item, accent }) {
  const { started, error, play, fail } = useWatchPlayback(item, mediaUrl(src));
  if (started) {
    return (
      <video src={src} controls autoPlay playsInline preload="none" loading="lazy" onError={fail}
        crossOrigin={item.captionsSrc && isRemote(item.captionsSrc) ? "anonymous" : undefined}
        style={{ width: "100%", maxHeight: 260, borderRadius: 16, display: "block", background: T.ink, border: `1px solid ${T.paperDeep}` }}>
        {item.captionsSrc && <track default kind="captions" srcLang={item.captionsLang || "en"} label={item.captionsLabel || "English"} src={item.captionsSrc} />}
      </video>
    );
  }
  return (
    <><button onClick={play} aria-label={error ? "Retry video" : "Play"} className="fw-ce-press" style={{ position: "relative", width: "100%", padding: 0, border: `1px solid ${T.paperDeep}`, borderRadius: 16, overflow: "hidden", cursor: "pointer", display: "block", background: "transparent" }}>
      <FloraCover title={item.title} category={item.category} colorway={item.cw} seed={`${item.id}-poster`} height={180} radius={0} showTitle={false} idx={`vpost-${item.id}`} />
      <span style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "rgba(28,20,12,0.16)" }}>
        <span style={{ width: 60, height: 60, borderRadius: 999, background: "rgba(244,239,227,0.94)", border: `1px solid ${accent}`, display: "grid", placeItems: "center", boxShadow: "0 6px 20px rgba(58,44,26,0.28)" }}>
          <Play size={26} color={accent} style={{ marginLeft: 3 }} />
        </span>
      </span>
    </button>{error && <p role="alert">This video couldn’t play. Try again.</p>}</>
  );
}

// ── REAL inline YOUTUBE — the facade pattern. The library is 284 YouTube rows; sending her
// out to youtube.com was 3+ taps and lost the page. This plays IN the card in 2.
//
// RESEARCHED (17/07/2026):
//  • FACADE, not a cold iframe: a YouTube embed pulls ~1.5MB+ of player JS on mount. Mounting
//    one per card is why the boards loaded slowly. We render NO iframe until she taps — the
//    poster is the generative FloraCover (zero fetch) — then swap in the iframe with autoplay=1
//    so her ONE tap both loads and plays it. This is the lite-embed pattern.
//  • youtube-nocookie.com: no tracking cookie until playback (privacy + her page stays clean).
//  • playsinline=1 or iPhone forces fullscreen; rel=0 keeps suggestions to the same channel.
//  • allow="autoplay" is required for the tap-to-play swap to actually start.
//  • NOT gated on `is_embeddable === true`: that field is undefined on all 284 live rows (the
//    embed-gate never ran over them), and gating on it is exactly why every video link-outs
//    today. We treat unknown as playable and only honour an explicit `false`. YouTube itself
//    degrades gracefully with its own "watch on YouTube" if a video ever refuses to embed.
export function FloraYouTube({ videoId, item, accent }) {
  const valid = /^[A-Za-z0-9_-]{11}$/.test(videoId) && item.is_embeddable !== false && item._raw?.is_embeddable !== false;
  const { started, error, play, fail } = useWatchPlayback(item, valid ? videoId : null);
  if (started) {
    return (
      <iframe
        onError={fail}
        src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&modestbranding=1&playsinline=1`}
        title={item.title || "Video"} loading="lazy" allowFullScreen
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        style={{ width: "100%", aspectRatio: "16 / 9", maxHeight: 260, border: `1px solid ${T.paperDeep}`, borderRadius: 16, display: "block", background: T.ink }}
      />
    );
  }
  return (
    <><button onClick={play} aria-label={`Play ${item.title || "video"}`} className="fw-ce-press"
      style={{ position: "relative", width: "100%", padding: 0, border: `1px solid ${T.paperDeep}`, borderRadius: 16, overflow: "hidden", cursor: "pointer", display: "block", background: "transparent" }}>
      <FloraCover title={item.title} category={item.category} colorway={item.cw} seed={`${item.id}-poster`} height={180} radius={0} showTitle={false} idx={`ypost-${item.id}`} />
      <span style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", background: "rgba(28,20,12,0.16)" }}>
        <span style={{ width: 60, height: 60, borderRadius: 999, background: "rgba(244,239,227,0.94)", border: `1px solid ${accent}`, display: "grid", placeItems: "center", boxShadow: "0 6px 20px rgba(58,44,26,0.28)" }}>
          <Play size={26} color={accent} style={{ marginLeft: 3 }} />
        </span>
      </span>
    </button>{error && <p role="alert">This video couldn’t open. Try again.</p>}</>
  );
}

// picks the right media for the item: real video file → YouTube (inline facade) → real audio
// → the simulated player (demos/no-src). Only TikTok/Instagram link out — they genuinely
// can't be embedded honestly, so `external` stays a real escape hatch.
function MediaBlock({ item, accent }) {
  if (item.videoSrc && !item.external) return <FloraVideo src={item.videoSrc} item={item} accent={accent} />;
  if (item.youtubeId && !item.external) return <FloraYouTube videoId={item.youtubeId} item={item} accent={accent} />;
  if (item.audioSrc && !item.external) return <FloraAudio src={item.audioSrc} label={item.playerLabel || item.title} accent={accent} initialDuration={item.duration || 0} item={item} />;
  if (item.player) return <InlinePlayer label={item.playerLabel || item.title} duration={item.duration || 300} accent={accent} mediaKind={item.mediaKind || "audio"} />;
  return null;
}

// ── §3 THE READING PANE — books open INTO reading (2 taps, not 3). Paginates the
// opening pages right here; the FULL reader stays one clear button away. Reuses the
// EXISTING `fetchGutenbergBook` function — no new backend.
//
// RESEARCHED (16/07/2026):
//  • PAGINATE FOR FEEL, NOT FOR SCIENCE. A 2025 CHI study (n=100, real phones) found NO
//    significant difference vs scrolling on comprehension, duration or workload — the old
//    "pagination aids comprehension" line is desktop-era. What paginating DOES buy is real
//    but qualitative: "a sense of progression", "less intimidating", "more digestible".
//  • PROGRESS IS PERMISSION, NOT A SCORE. "62%" scores her; "~6 min left" gives her
//    permission to start. The enemy was never comprehension — it's not opening it.
//  • MEASURE INVERTS ON A PHONE. The risk at 390px isn't lines too LONG, it's too SHORT
//    (under ~45 characters). v1 double-framed the text (a card inside the expand) down to
//    ~41 CPL — so the pane is now UN-FRAMED: it reads on the page's own paper, edge to edge.
//  • INDENT XOR SPACE (Butterick) — a book indents its paragraphs and does NOT space them.
const READ_WORDS = 150;
const WPM = 200;   // the reading rate behind "~N min left"
// Pack PARAGRAPHS into pages (never word-slice across them) so the page can be typeset like a
// book: each paragraph indents and does NOT gap. v1 flattened the whitespace, which destroyed
// the paragraph breaks and left one block carrying both an indent AND a margin — indent-AND-
// space, the exact defect the rule forbids. Returns: pages[] of paragraph[].
function paginateText(text, per = READ_WORDS) {
  const paras = String(text || "").replace(/\r/g, "").split(/\n\s*\n+/)
    .map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  const pages = [];
  let cur = [], count = 0;
  for (const p of paras) {
    const w = p.split(" ").length;
    if (count && count + w > per) { pages.push(cur); cur = []; count = 0; }
    cur.push(p); count += w;
  }
  if (cur.length) pages.push(cur);
  return pages;
}
export function ReadingPane({ item, accent, onOpenFull }) {
  const [pages, setPages] = useState(() => (item.readingText ? paginateText(item.readingText) : null));
  const [page, setPage] = useState(0);
  const [state, setState] = useState(item.readingText ? "ready" : (item.gutenbergId ? "loading" : "none"));
  useEffect(() => {
    let alive = true;
    if (pages || !item.gutenbergId) return;
    (async () => {
      try {
        const res = await base44.functions.invoke("fetchGutenbergBook", { gutenberg_id: item.gutenbergId });
        const raw = res?.data?.text || res?.text || "";
        if (!alive) return;
        // strip the Gutenberg header, then keep the opening stretch — this is a taster,
        // the full reader does the real chaptering.
        const start = raw.search(/\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG/i);
        const body = start > -1 ? raw.slice(raw.indexOf("\n", start) + 1) : raw;
        const opening = body.replace(/\r/g, "").trim().slice(0, 14000);
        const p = paginateText(opening);
        if (p.length) { setPages(p); setState("ready"); } else setState("error");
      } catch { if (alive) setState("error"); }
    })();
    return () => { alive = false; };
  }, [item.gutenbergId, pages]);

  const full = onOpenFull && (
    <button onClick={onOpenFull} className="fw-ce-press" style={{ display: "inline-flex", alignItems: "center", gap: 7, background: T.paperHi, border: `1px solid ${accent}`, color: accent, borderRadius: 12, padding: "10px 14px", fontFamily: UI, fontSize: 13, fontWeight: 800, cursor: "pointer" }}>
      <Book size={15} /> Open the full reader
    </button>
  );

  // silent auto-resume — she returns to the page she left, with no ceremony
  const resumeKey = `fw_readpane_${item.id}`;
  useEffect(() => {
    if (state !== "ready" || !pages) return;
    try { const p = parseInt(localStorage.getItem(resumeKey) || "0", 10); if (p > 0 && p < pages.length) setPage(p); } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, pages]);
  useEffect(() => { try { localStorage.setItem(resumeKey, String(page)); } catch { /* ignore */ } }, [page, resumeKey]);

  if (state === "none") return null;
  // "~N min left" — permission to start, not a score
  const minsLeft = pages ? Math.max(1, Math.round(((pages.length - page) * READ_WORDS) / WPM)) : 0;
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={blockHead(accent)}>Start reading</div>
      {/* UN-FRAMED: the text reads on the page's own paper. A card-inside-the-expand starved
          the measure to ~41 CPL — under the ~45 floor. Only a hairline holds the page. */}
      <div style={{ position: "relative", borderTop: `1px solid ${T.paperDeep}`, paddingTop: 14 }}>
        <span aria-hidden style={{ position: "absolute", top: 6, right: -4, opacity: 0.35, lineHeight: 0 }}><FlowerGlyph variant="camellia" size={24} color={accent} idx={`rp-${item.id}`} /></span>
        {state === "loading" && <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 15.5, color: T.muted, margin: "6px 0 10px" }}>Turning to the first page…</p>}
        {state === "error" && <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 15.5, color: T.muted, margin: "6px 0 10px" }}>The pages wouldn't come through here — the full reader will have them.</p>}
        {state === "ready" && pages && (
          <>
            {/* §6.7.8 — the shared ReadingColumn owns measure/padding/leading and enforces
                indent-XOR-space via `variant="book"`. It is the SOLE padding owner, so it
                bleeds out of this pane's own padding rather than being framed by it. */}
            <ReadingColumn variant="book" size={17.5} style={{ minHeight: 150, marginBottom: 14, paddingInline: 0 }}>
              {/* authored chapters carry markdown (## heading, **bold**) — render it, not raw */}
              {pages[page].map((para, i) => <ChapterBlock key={i} keyIndex={i} block={para} accent={accent} pStyle={{ hyphens: "auto" }} />)}
            </ReadingColumn>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: `1px solid ${T.paperDeep}`, paddingTop: 10 }}>
              <button onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0} aria-label="Previous page" style={pageBtn(page === 0, accent)}><ChevronLeft size={16} /></button>
              <span style={{ fontFamily: UI, fontSize: 11.5, fontWeight: 700, color: T.muted }}>~{minsLeft} min left</span>
              <button onClick={() => setPage((p) => Math.min(pages.length - 1, p + 1))} disabled={page >= pages.length - 1} aria-label="Next page" style={pageBtn(page >= pages.length - 1, accent)}><ChevronRight size={16} /></button>
            </div>
          </>
        )}
      </div>
      {full && <div style={{ marginTop: 12 }}>{full}</div>}
    </div>
  );
}
const pageBtn = (disabled, accent) => ({ width: 34, height: 34, borderRadius: 999, border: `1px solid ${disabled ? T.paperDeep : accent}`, background: disabled ? "transparent" : T.paper, color: disabled ? T.paperDeep : accent, display: "grid", placeItems: "center", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1 });

// ── COLLAPSED cover card — `compact` = the StackedCard-half variant ───────────
// Is this item playable media whose player should sit ON THE CARD FACE (never behind an
// expand)? Video (a real file or a YouTube id) and podcast audio all qualify; TikTok/Instagram
// and anything explicitly `external` genuinely can't embed, so they keep the link-out.
function facePlayable(item) {
  if (item.external) return null;
  if (item.videoSrc) return "video-file";
  if (item.youtubeId) return "youtube";
  if (item.audioSrc) return "audio";
  return null;
}

// The play surface that lives on the card face. ONE tap starts playback IN PLACE — the
// FloraCover poster IS the artwork, tapping the bloom-play swaps in the real <video>/iframe
// (autoplay) or the flora audio player, with no expand and no page navigation.
function CardMediaFace({ item, accent, kind, compact }) {
  const h = compact ? 150 : 180;
  if (kind === "video-file") {
    return <div style={{ borderRadius: "18px 18px 0 0", overflow: "hidden" }}><FloraVideo src={item.videoSrc} item={item} accent={accent} /></div>;
  }
  if (kind === "youtube") {
    return <div style={{ borderRadius: "18px 18px 0 0", overflow: "hidden" }}><FloraYouTube videoId={item.youtubeId} item={item} accent={accent} /></div>;
  }
  // audio: the poster stays as identity, the flora player sits right under it — its play
  // button is on the face, so it's one tap to hear it (with the visualiser), in place.
  return (
    <div>
      <FloraCover title={item.title} category={item.category} colorway={item.cw} seed={item.id}
        height={compact ? 120 : 140} roundTop showTitle={false} idx={`cov-${item.id}`} />
      <div style={{ padding: "8px 12px 4px" }}>
        <FloraAudio src={item.audioSrc} label={item.playerLabel || item.title} accent={accent} initialDuration={item.duration || 0} item={item} />
      </div>
    </div>
  );
}

export function CoverCard({ item: raw, onOpen, onConsume, consumeLabel, previewText, compact = false, presentation, mediaPresentation }) {
  const item = resolveCard(raw);
  const c = cwOf(item.cw);
  const I = ICON[item.Icon] || Sparkles;
  const playKind = facePlayable(item);

  if (presentation === "folio") {
    const direct = playKind ? null : onConsume || (item.external ? item.actions.find(action=>action.primary)?.onClick : null);
    const hook = previewText ?? summaryOf(item);
    const details = <><span className="fw-folio-card__kind"><I size={13}/>{item.kind}</span><span className="fw-folio-card__title">{item.title}</span>{hook && <span className="fw-folio-card__hook">{hook}</span>}<span className="fw-folio-card__meta">{item.meta.map(([ic,label]) => {const M = ICON[ic] || Clock; return <span key={label}><M size={13}/>{label}</span>;})}</span><span className="fw-folio-card__actions">{playKind ? "Details" : consumeLabel || (item.external ? "Open source" : "Open")}<ChevronRight size={15}/></span></>;
    return <div className="fw-folio-card" data-compact={compact} data-media={playKind || undefined}>
      {playKind && <div className="fw-folio-card__media">{playKind === "audio" ? <FloraAudio compact presentation={mediaPresentation} src={item.audioSrc} label={item.playerLabel || "Episode controls"} accent={c.petal} initialDuration={item.duration || 0} item={item}/> : <CardMediaFace item={item} accent={c.petal} kind={playKind} compact={compact}/>}</div>}
      <button type="button" className="fw-folio-card__open" onClick={direct || onOpen}>{details}</button>
      {direct && onOpen && <button type="button" className="fw-folio-details" onClick={onOpen}>Details & tools</button>}
    </div>;
  }

  // ── playable media: player ON THE FACE (§ audit fix). The whole card is no longer one
  // "Open" button — the media area plays in place in ONE tap; the text area below is a
  // SEPARATE, secondary tap that opens the full detail. (A button can't nest a button, so
  // the card is a div with two independent controls.)
  if (playKind) {
    return (
      <div className="fw-ce-press" style={{ width: "100%", height: "100%", textAlign: "left", padding: 0, border: `1px solid ${T.paperDeep}`, borderRadius: 18, overflow: "hidden", background: `linear-gradient(165deg, ${T.paperHi} 0%, ${c.petal}12 100%)`, boxShadow: "0 6px 22px rgba(58,44,26,.10), 0 1px 4px rgba(58,44,26,.06)", display: "flex", flexDirection: "column" }}>
        <CardMediaFace item={item} accent={c.petal} kind={playKind} compact={compact} />
        <button onClick={onOpen} className="fw-ce-press" style={{ textAlign: "left", padding: compact ? "8px 13px 12px" : "10px 15px 15px", flex: 1, display: "flex", flexDirection: "column", background: "transparent", border: "none", cursor: "pointer", width: "100%" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontFamily: UI, fontSize: 10, fontWeight: 800, letterSpacing: ".1em", textTransform: "uppercase", color: c.petal }}><I size={12} /> {item.kind}</div>
          <div style={{ fontFamily: FRAUNCES, fontWeight: 600, fontSize: compact ? 18 : 21, lineHeight: 1.14, color: OXBLOOD, margin: "4px 0 3px" }}>{item.title}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: "auto", paddingTop: 8 }}>
            {(compact ? item.meta.slice(0, 1) : item.meta).map(([ic, label]) => { const M = ICON[ic] || Clock; return (
              <span key={label} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontFamily: UI, fontSize: 11.5, fontWeight: 600, color: T.muted }}><M size={13} color={c.accent} /> {label}</span>
            ); })}
            <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 3, fontFamily: UI, fontSize: 12, fontWeight: 800, color: c.petal }}>Details <ChevronRight size={15} /></span>
          </div>
        </button>
      </div>
    );
  }

  return (
    <button onClick={onOpen} className="fw-ce-press" style={{ width: "100%", height: "100%", textAlign: "left", padding: 0, border: `1px solid ${T.paperDeep}`, borderRadius: 18, overflow: "hidden", cursor: "pointer", background: `linear-gradient(165deg, ${T.paperHi} 0%, ${c.petal}12 100%)`, boxShadow: "0 6px 22px rgba(58,44,26,.10), 0 1px 4px rgba(58,44,26,.06)", display: "flex", flexDirection: "column" }}>
      {/* When an item genuinely carries no text to summarise (e.g. an ingested video whose row
          has a title and nothing else), the flora art GROWS to fill the card rather than leaving
          a void under two lines. The art is real content — a blank rectangle isn't. */}
      <FloraCover title={item.title} category={item.category} colorway={item.cw} seed={item.id}
        height={summaryOf(item) ? (compact ? 150 : 180) : (compact ? 200 : 240)}
        roundTop showTitle={false} idx={`cov-${item.id}`} />
      <div style={{ padding: compact ? "10px 13px 12px" : "13px 15px 15px", flex: 1, display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontFamily: UI, fontSize: 10, fontWeight: 800, letterSpacing: ".1em", textTransform: "uppercase", color: c.petal }}><I size={12} /> {item.kind}</div>
        <div style={{ fontFamily: FRAUNCES, fontWeight: 600, fontSize: compact ? 20 : 24, lineHeight: 1.14, color: OXBLOOD, margin: "5px 0 3px" }}>{item.title}</div>
        {/* THE HOOK AT REST. Previously clamped to 2 lines, which is exactly why a card with
            plenty of room showed two lines and then a void. It now FILLS the space the card
            actually has (flex + overflow) and shows as many real lines as fit, with a soft fade
            where the text runs past the edge so a truncation reads as "there's more", not a cut. */}
        {(() => {
          const s = summaryOf(item);
          if (!s) return null;
          return (
            <div style={{ position: "relative", flex: "1 1 auto", minHeight: 0, overflow: "hidden", marginTop: 1 }}>
              <div style={{ fontFamily: SERIF, fontSize: compact ? 15 : 16, color: T.inkSoft, lineHeight: 1.5 }}>{s}</div>
              {/* fade must FULLY hide the half-cut last line — was 20px @ 90% opacity, which left cut
                  text bleeding through above the footer. Now ~1.8 lines tall, ramping to solid paper. */}
              <div aria-hidden style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 56, background: `linear-gradient(180deg, ${T.paperHi}00 0%, ${T.paperHi} 62%)` }} />
            </div>
          );
        })()}
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: "auto", paddingTop: 9 }}>
          {(compact ? item.meta.slice(0, 1) : item.meta).map(([ic, label]) => { const M = ICON[ic] || Clock; return (
            <span key={label} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontFamily: UI, fontSize: 11.5, fontWeight: 600, color: T.muted }}><M size={13} color={c.accent} /> {label}</span>
          ); })}
          <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 3, fontFamily: UI, fontSize: 12, fontWeight: 800, color: c.petal }}>Open <ChevronRight size={15} /></span>
        </div>
      </div>
    </button>
  );
}

// ── EXPANDED full-screen detail card — ONE expand, typed blocks ───────────────
// Exact source paragraphs, without the legacy taster cap or prefix deduplication.
export function focusedSourceParagraphs(item) {
  const raw = item?._raw;
  const source = raw?.chapters_json?.length ? raw.chapters_json.map(chapter => chapter.body || "")
    : raw?.lede ? [raw.lede] : Array.isArray(item.body) ? item.body : [item.body];
  return source.filter(value => typeof value === "string").flatMap(value => value.replace(/<[^>]*>/g," ").split(/\n\s*\n+/)).map(value=>value.trim()).filter(Boolean);
}

function PublishedArticleLink({ href, onClick }) {
  const routed = useInRouterContext();
  const props = { className: "fw-focused-button", onClick, children: "Open published version" };
  return routed ? <Link to={href} {...props}/> : <a href={href} {...props}/>;
}

export function FocusedCardContents({ item: raw, room, publishedHref, onOpenPublished }) {
  const item = resolveCard(raw);
  const book = item.type === "book" || !!item.gutenbergId;
  const body = focusedSourceParagraphs(item);
  const synopsis = item.summary || item.subtitle;
  const source = item._raw;
  const readArticle = room === "read-ideas" && (item.type === "article" || item.type === "guide" ||
    (source?.editorial_local && /STORY|FICTION/i.test(String(source.content_type || ""))));
  const folioIntro = source?.summary || source?.why_it_matters || (source?.editorial_local ? synopsis : "");
  const visibleSynopsis = room === "books" && synopsis ? firstSentences(synopsis, 2) : synopsis;
  const warnings = source?.trigger_warnings || source?.content_warnings || [];
  const sourceUrl = knownUnplayableAudio(source) ? availableEpisodeSource(source) : source?.content_url || source?.source_url || item.externalUrl;
  // Old authored imports carry a placeholder on femwell.app, although the
  // complete article is already here. Keep genuine publisher source exits.
  const authoredPlaceholder = body.length > 0 && /^https:\/\/femwell\.app\/(?:articles|stories)\//i.test(sourceUrl || "");
  const ownArticleRoute = isOwnLifestyleDetailUrl(sourceUrl, source?.id || item.id);
  const ingredients = Array.isArray(item.ingredients) ? item.ingredients : item.ingredients?.items || [];
  return <div className="fw-focused-prose">
    {readArticle && <div className="fw-read-folio">
      {!item.archived && <p className="fw-read-folio-label">{source?.release_href ? "Ideas original · published version available" : source?.editorial_local ? `Ideas draft · ${/STORY|FICTION/i.test(String(source?.content_type || "")) ? "Fiction" : /NEWS/i.test(String(source?.content_type || "")) ? "News" : /GUIDE/i.test(String(source?.content_type || "")) ? "Guide" : "Essay"} · unreviewed` : /news/i.test(String(source?.content_type || "") + String(source?.provider || "") + String(source?.category || "")) ? "News & context" : source?.category || "Read"}</p>}
      {source?.release_href && <PublishedArticleLink href={publishedHref || source.release_href} onClick={onOpenPublished}/>}
      {folioIntro && body.length > 0 && <p className="fw-read-folio-standfirst"><FocusedText text={firstSentences(folioIntro, 1)}/></p>}
      <p className="fw-read-folio-credit">{[item.archived ? null : item.sourceName || item.author || source?.author_name, source?.published_at && !source?.editorial_local && Number.isFinite(Date.parse(source.published_at)) ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(new Date(source.published_at)) : null].filter(Boolean).join(" · ")}</p>
      {source?.editorial_local && /NEWS/i.test(String(source.content_type || "")) && !isCurrentEditorialNews(source) && <p className="fw-read-folio-history">Past edition · source recheck needed before relying on this. The full original draft remains below.</p>}
    </div>}
    {room === "read-ideas" && source?.id === "ideas-read-the-long-way-home-v1" && <ReadStoryVoice/>}
    {!readArticle && item.author && <p className="fw-focused-note">{item.author}</p>}
    {!item.external && (item.videoSrc || item.youtubeId) && <MediaBlock item={item} accent="#51444e"/>}
    {!item.external && item.audioSrc && <FloraAudio src={item.audioSrc} label={item.title} accent="#51444e" initialDuration={item.duration || 0} item={item} presentation="focused"/>}
    {book ? synopsis && <><p><FocusedText text={visibleSynopsis}/></p>{visibleSynopsis !== synopsis && <details className="fw-focused-depth"><summary>The whole blurb</summary><p><FocusedText text={synopsis}/></p></details>}</> : <>
      {item.quote && <blockquote><FocusedText text={typeof item.quote === "string" ? item.quote : item.quote.text}/>{item.quote.attrib && <cite className="fw-focused-note">{item.quote.attrib}</cite>}</blockquote>}
      {body.length ? body.map((text,i)=>/^\s*#{1,6}\s/.test(text) ? <h3 key={i}><FocusedText text={text.replace(/^\s*#{1,6}\s+/,"")}/></h3> : <p key={i} className={i === 0 && /^[“\"'‘]/.test(text) ? 'fw-read-quoted' : undefined} data-fw-reading-paragraph={readArticle ? i : undefined}><FocusedText text={text}/></p>) : synopsis && <p><FocusedText text={synopsis}/></p>}
      {item.reading && <section><h3>Your reading</h3>{item.reading.headline && <p><FocusedText text={item.reading.headline}/></p>}{(item.reading.lines || []).map((line,i)=><p key={i}><FocusedText text={line}/></p>)}</section>}
      {item.excerpt && !body.includes(item.excerpt) && <blockquote><FocusedText text={item.excerpt}/></blockquote>}
      {ingredients.length > 0 && <><h3>Ingredients</h3>{(item.ingredients.serves || item.ingredients.time) && <p className="fw-focused-note">{[item.ingredients.serves ? `Serves ${item.ingredients.serves}` : null,item.ingredients.time].filter(Boolean).join(" · ")}</p>}<ul>{ingredients.map((value,i)=><li key={i}>{typeof value === "string" ? value : value.name || value.text}</li>)}</ul></>}
      {item.steps?.length > 0 && <><h3>{item.stepsLabel || "Give it a go"}</h3><ol>{item.steps.map((value,i)=><li key={i}>{typeof value === "string" ? value : value.text || value.title}</li>)}</ol></>}
    </>}
    {warnings.length > 0 && <details className="fw-focused-depth"><summary>Worth knowing</summary>{(Array.isArray(warnings) ? warnings : [warnings]).map((text,i)=><p key={i}>{text}</p>)}</details>}
    {!book && item.takeaways?.length > 0 && <details className="fw-focused-depth"><summary>A few things to keep</summary><ul>{item.takeaways.map((text,i)=><li key={i}><FocusedText text={text}/></li>)}</ul></details>}
    {readArticle && source?.source_links?.length > 0 && <section className="fw-read-folio-sources" aria-label={source.editorial_local ? "Sources for this draft" : "Sources"}><h3>{source.editorial_local ? "Sources for this draft" : "Sources"}</h3><ul>{source.source_links.filter(link => /^https:\/\//i.test(link?.url || "")).map(link => <li key={link.url}><a href={link.url} target="_blank" rel="noopener noreferrer">{link.label || "Original source"}<ExternalLink size={14}/></a></li>)}</ul></section>}
    {item.audioUnavailable && <p role="status" className="fw-focused-note">This episode's in-app audio isn't available right now.</p>}
    {!book && !authoredPlaceholder && !ownArticleRoute && (room === "good" || item.external || (!item.audioSrc && !item.videoSrc && !item.youtubeId)) && /^https?:\/\//i.test(sourceUrl || "") && <a className="fw-focused-button" href={sourceUrl} target="_blank" rel="noopener noreferrer">{item.type === "video" ? "Watch" : item.type === "audio" ? "Listen" : "Read"} at {item.sourceName || "the source"}<ExternalLink size={15}/></a>}
    {item.meta.some(([,label])=>label && !/duration unavailable/i.test(label)) && <details className="fw-focused-depth"><summary>About this {book ? "book" : item.type === "audio" ? "episode" : "piece"}</summary><div className="fw-focused-note">{item.meta.filter(([,label])=>label && !/duration unavailable/i.test(label)).map(([,label],i)=><p key={i}>{label}</p>)}</div></details>}
  </div>;
}

function FocusedCardDetail({ item, active, onClose, saved, saving, onSave, room, error, ownerId }) {
  const body = focusedSourceParagraphs(item);
  const [sheetNode, setSheetNode] = useState(null);
  const source = item._raw || {};
  const readingInSheet = active && !!sheetNode && room === 'read-ideas' && body.length > 1 && !source.editorial_local;
  // Radix portals the scrollable sheet after this component's first render.
  // Wait for its ref before binding scroll/progress; window is not the scroller.
  const saveReadingPlace = useReadingPlace({ itemId: source.id, content: source.lede || body.join('\n\n'), active: readingInSheet,
    containerNode: sheetNode, ownable: !!source.id && source.provider === 'FEMWELL_EDITORIAL' && source.status === 'PUBLISHED', knownOwnerId: ownerId });
  const closeWithPlace = () => readingInSheet
    ? Promise.race([saveReadingPlace(), new Promise(resolve => setTimeout(resolve, 3500))]).then(onClose)
    : onClose();
  const media = !!(item.audioSrc || item.videoSrc || item.youtubeId);
  // Already reading/playing here. Keep genuine external and book/tool actions.
  const sourceUrl = knownUnplayableAudio(item._raw) ? availableEpisodeSource(item._raw) : item._raw?.content_url || item._raw?.source_url;
  const readableSource = !media && item.type !== "book" && /^https?:\/\//i.test(sourceUrl || "");
  const actions = item.actions.filter(action => !(item.audioUnavailable && readableSource && action.label === "At publisher") && (item.type === "book" || item.external || (!body.length && !media && !readableSource) || !/^(read this|open episode|open full-screen)$/i.test(action.label)));
  return <FocusedLifestyleSheet title={item.title} eyebrow={item.kind} active={active} onClose={closeWithPlace} room={room} contentRef={setSheetNode}
    footer={<>{error && <p role="alert" className="fw-focused-note">{error}</p>}{item.saveable !== false && <button className="fw-focused-button" onClick={onSave} disabled={saving} aria-busy={saving} aria-pressed={saved}>{saved ? <BookmarkCheck size={16}/> : <Bookmark size={16}/>} {saving ? "Saving…" : saved ? "Saved" : "Save"}</button>}{actions.map(action=><button key={action.label} className={`fw-focused-button${action.primary ? " fw-focused-button--primary" : ""}`} onClick={()=>{if(readingInSheet) closeWithPlace().then(()=>action.onClick?.(item)); else {onClose(); action.onClick?.(item);}}}>{action.label}</button>)}</>}>
    <FocusedCardContents item={item} room={room}/>
    {!body.length && !media && !readableSource && !item.audioUnavailable && !item.quote && item.type !== "book" && !item.showDirectory && <p className="fw-focused-note">Only a summary is published here so far.</p>}
  </FocusedLifestyleSheet>;
}

export function ExpandDetailCard({ item: raw, onClose, saved: savedProp, onSave, presentation, active = true, room, error, ownerId }) {
  const item = resolveCard(raw);
  const [show, setShow] = useState(false);
  // SAVE is controlled when `saved`/`onSave` are supplied (so a page can persist it);
  // otherwise it falls back to local state so demos/standalone use still works.
  const [savedLocal, setSavedLocal] = useState(false);
  const [saving,setSaving] = useState(false);
  const savePending = useRef(false);
  const saved = savedProp !== undefined ? savedProp : savedLocal;
  const toggleSave = async () => {
    if(savePending.current)return;
    if(!onSave){setSavedLocal(s=>!s);return;}
    savePending.current=true;setSaving(true);
    try{await onSave(!saved,item);}catch{ /* caller retains error/draft */ }finally{savePending.current=false;setSaving(false);}
  };
  // Flower petals are decoration; pale petals cannot carry white action labels.
  // The selected folio keeps the original cover colourway, with readable semantic ink.
  const colourway = cwOf(item.cw);
  const c = presentation === "folio" ? { ...colourway, petal: "#51444e", accent: "#51444e" } : colourway;
  const I = ICON[item.Icon] || Sparkles;
  const close = useCallback(() => { setShow(false); setTimeout(onClose, reduceMotion() ? 0 : 280); }, [onClose]);
  useEffect(() => {
    if (presentation === "focused" || !active) return;
    const r = requestAnimationFrame(() => setShow(true));
    const onKey = (e) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => { cancelAnimationFrame(r); window.removeEventListener("keydown", onKey); };
  }, [close,presentation,active]);
  const anim = reduceMotion() ? {} : { opacity: show ? 1 : 0, transform: show ? "scale(1) translateY(0)" : "scale(0.96) translateY(14px)", transition: "opacity .28s ease, transform .32s cubic-bezier(.32,.72,.24,1)" };

  if (presentation === "focused") return <FocusedCardDetail item={item} active={active} onClose={onClose} saved={saved} saving={saving} onSave={toggleSave} room={room} error={error} ownerId={ownerId}/>;

  return (
    <div className={presentation === "folio" ? "fw-selected-detail" : undefined} style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(28,20,12,0.28)", backdropFilter: "blur(2px)", display: "flex", justifyContent: "center" }} onClick={close}>
      <style>{floraKeyframes}{`.fw-ce-press{transition:transform .12s ease}.fw-ce-press:active{transform:scale(0.98)}`}</style>
      <div onClick={(e) => e.stopPropagation()} style={{ ...PAPER_BG, width: "100%", maxWidth: 460, height: "100%", overflowY: "auto", position: "relative", ...anim }}>
        <div style={{ position: "relative" }}>
          <FloraCover title={item.title} category={item.category} colorway={item.cw} seed={item.id} height={288} radius={0} showTitle={false} animate idx={`xcov-${item.id}`} />
          <div style={{ position: "absolute", top: 0, left: 0, right: 0, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 14px 0" }}>
            <button onClick={close} aria-label="Back" style={{ width: 44, height: 44, borderRadius: 999, background: "rgba(244,239,227,0.86)", border: `1px solid ${T.paperDeep}`, color: T.ink, display: "grid", placeItems: "center", cursor: "pointer", backdropFilter: "blur(4px)" }}><ArrowLeft size={19} /></button>
            <button onClick={toggleSave} disabled={saving} aria-busy={saving} aria-label={saving ? (saved ? "Removing from saved" : "Saving") : saved ? "Remove from saved" : "Save"} aria-pressed={saved} style={{ width: 44, height: 44, borderRadius: 999, background: "rgba(244,239,227,0.86)", border: `1px solid ${saved ? c.petal : T.paperDeep}`, color: saved ? c.petal : T.ink, display: "grid", placeItems: "center", cursor: "pointer", backdropFilter: "blur(4px)" }}>{saved ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}</button>
          </div>
          <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "40px 20px 16px", background: "linear-gradient(180deg, transparent, rgba(236,231,218,0.72) 55%, var(--paper,#ECE7DA))" }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: UI, fontSize: 10.5, fontWeight: 800, letterSpacing: ".1em", textTransform: "uppercase", color: c.petal }}><I size={13} /> {item.kind}</div>
          </div>
        </div>

        <div style={{ maxWidth: 440, margin: "0 auto", padding: "6px 20px 130px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Heart size={15} />
            <span style={{ fontFamily: SCRIPT, fontSize: 30, color: c.accent, lineHeight: 1 }}>{item.overline || "for you"}</span>
          </div>
          <h1 style={{ fontFamily: FRAUNCES, fontWeight: 600, fontSize: 30, lineHeight: 1.1, color: OXBLOOD, margin: "6px 0 6px" }}>{item.title}</h1>
          {item.author && <p style={{ fontFamily: SERIF, fontSize: 15, color: c.accent, margin: "0 0 4px", fontWeight: 600 }}>{item.author}</p>}
          {item.subtitle && <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 17, color: T.muted, lineHeight: 1.45, margin: "0 0 16px" }}>{item.subtitle}</p>}

          {/* typed blocks — presence renders the block */}
          {/* §1/§2 media: real inline video (FloraCover poster) · real inline audio + the
              flora visualiser · the simulated player when there's no src (demos). */}
          {(item.videoSrc || item.youtubeId || item.audioSrc || item.player) && !item.external && (
            <div style={{ marginBottom: 16 }}><MediaBlock item={item} accent={c.petal} /></div>
          )}
          {/* §3 books open INTO reading — 2 taps, with the full reader one clear button away */}
          {(item.gutenbergId || item.readingText) && (
            <ReadingPane item={item} accent={c.petal} onOpenFull={item.onOpenFullReader} />
          )}
          {/* §5 a summary block, so the page opens with substance instead of air.
              Only when it ADDS something — never an echo of the subtitle above it. */}
          {!item.quote && item.summary && item.summary !== item.subtitle && (
            <SummaryBlock text={item.summary} accent={c.petal} />
          )}
          {item.quote && <PullQuote quote={item.quote} accent={c.petal} />}
          {item.reading && <ReadingBlock reading={item.reading} accent={c.petal} />}
          {item.excerpt && <ExcerptBlock excerpt={item.excerpt} accent={c.petal} label={item.excerptLabel} />}
          {item.ingredients && <IngredientsBlock ingredients={item.ingredients} accent={c.petal} />}
          {item.steps && <StepsBlock steps={item.steps} accent={c.petal} label={item.stepsLabel} />}
          {item.takeaways && <TakeawaysBlock items={item.takeaways} accent={c.petal} />}

          {item.meta.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 1, background: T.paperHi, border: `1px solid ${T.paperDeep}`, borderRadius: 14, overflow: "hidden", marginBottom: 16 }}>
              {item.meta.map(([ic, label], i) => { const M = ICON[ic] || Clock; return (
                <div key={label} style={{ display: "flex", alignItems: "center", gap: 11, padding: "12px 14px", borderTop: i ? `1px solid ${T.paperDeep}` : "none" }}>
                  <span style={{ width: 30, height: 30, borderRadius: 9, background: `${c.petal}1C`, display: "grid", placeItems: "center", flexShrink: 0 }}><M size={15} color={c.petal} /></span>
                  <span style={{ fontFamily: SERIF, fontSize: 15, color: T.ink }}>{label}</span>
                </div>
              ); })}
              {item.safe && (
                <div style={{ display: "flex", alignItems: "center", gap: 11, padding: "12px 14px", borderTop: `1px solid ${T.paperDeep}`, background: `${T.sage}10` }}>
                  <span style={{ width: 30, height: 30, borderRadius: 9, background: `${T.sage}22`, display: "grid", placeItems: "center", flexShrink: 0 }}><Heart size={14} /></span>
                  <span style={{ fontFamily: SERIF, fontSize: 13.5, color: T.inkSoft, lineHeight: 1.35 }}>Anonymous by default, screened for kindness — a content room, never a place you're put on show.</span>
                </div>
              )}
            </div>
          )}

          {item.chips.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 18 }}>
              {item.chips.map((ch) => <Chip key={ch} accent={c.petal}>{ch}</Chip>)}
            </div>
          )}

          {/* §6.7.8 — the expand's body reads through the shared column (spaced paragraphs;
              `card` variant). piece G: this is the item's OWN full body (the ~4,300-char lede /
              chapter bodies), de-duped against the "In short" block above so it never stutters —
              and it NEVER falls back to the summary/subtitle, so open always says MORE, not the
              same. paddingInline:0 because the expand already owns the gutter. */}
          {(() => {
            const shown = (!item.quote && item.summary && item.summary !== item.subtitle) ? item.summary.trim() : null;
            const paras = bodyParagraphs(item).filter((p) => p !== shown);
            if (!paras.length) return null;
            return (
              <ReadingColumn variant="card" size={16.5} style={{ paddingInline: 0, marginBottom: 4 }}>
                {paras.map((p, i) => <p key={i}>{p}</p>)}
              </ReadingColumn>
            );
          })()}
          {/* piece G — the honest content-gap fallback: an item with NO real body and NO typed
              blocks (the ~8% of articles that are truly bare) says so plainly and points to the
              reader, rather than echoing its own teaser or inventing a body. */}
          {(() => {
            const hasBody = bodyParagraphs(item).length > 0;
            const hasBlocks = item.quote || item.reading || item.excerpt || item.ingredients || item.steps
              || item.videoSrc || item.youtubeId || item.audioSrc || item.player || (item.takeaways && item.takeaways.length)
              || item.gutenbergId || item.readingText;
            if (hasBody || hasBlocks || !(item.summary || item.subtitle)) return null;
            const openLabel = (item.actions && item.actions[0] && item.actions[0].label) || "Read this";
            return (
              <p style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 15.5, color: T.muted, lineHeight: 1.55, margin: "2px 0 6px" }}>
                The whole piece opens in the reader — tap “{openLabel}” below.
              </p>
            );
          })()}

          <div style={{ display: "grid", placeItems: "center", margin: "18px 0 0" }}>
            <Pollinator kind="butterfly" size={30} color={c.petal} color2={T.gold} pattern="bands" animate idx={`xcr-${item.id}`} />
          </div>
        </div>

        {/* sticky primary actions */}
        <div style={{ position: "sticky", bottom: 0, left: 0, right: 0, padding: "12px 16px calc(14px + env(safe-area-inset-bottom))", background: "linear-gradient(180deg, transparent, var(--paper,#ECE7DA) 34%)", display: "flex", gap: 10, maxWidth: 460, margin: "0 auto" }}>
          <button onClick={toggleSave} disabled={saving} aria-busy={saving} className="fw-ce-press" aria-label={saving ? (saved ? "Removing from saved" : "Saving") : saved ? "Remove from saved" : "Save"} aria-pressed={saved} style={{ flex: "0 0 auto", display: "inline-flex", alignItems: "center", gap: 7, background: T.paperHi, border: `1px solid ${saved ? c.petal : T.paperDeep}`, color: saved ? c.petal : T.muted, borderRadius: 14, padding: "13px 15px", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: "pointer" }}>{saved ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}{item.actions.length < 2 ? (saved ? " Saved" : " Save") : ""}</button>
          {item.actions.map((a) => { const A = ICON[a.Icon] || ChevronRight; return (
            <button key={a.label} onClick={() => a.onClick?.(item)} className={a.primary ? "fw-ce-press fw-ce-primary" : "fw-ce-press"} style={{ flex: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7, background: a.primary ? c.petal : T.paperHi, color: a.primary ? "#fff" : c.petal, border: a.primary ? "none" : `1px solid ${c.petal}`, borderRadius: 14, padding: "13px 12px", fontFamily: UI, fontSize: 13.5, fontWeight: 800, cursor: "pointer", boxShadow: a.primary ? `0 4px 16px ${c.petal}44` : "none" }}><A size={16} /> {a.label}</button>
          ); })}
        </div>
      </div>
    </div>
  );
}

// ── SAMPLE_CARDS — one worked example per type. Reference content for demos and a
// template for consumers (Lifestyle/Library/Programs) building real items. ──────
export const SAMPLE_CARDS = [
  { id: "v-article", type: "article", title: "The quiet power of leaving early", subtitle: "On protecting your evenings without apology.",
    meta: [["BookOpen", "8 min read"], ["Feather", "The FemWell desk"]], chips: ["boundaries", "slow living"],
    body: ["There's a freedom in being first to leave — coat on while the room is still warm, the night still yours.",
      "It isn't rudeness; it's self-trust. You know what tomorrow-you needs, and you give it to her tonight."] },
  { id: "v-book", type: "book", title: "Hamnet", author: "by Maggie O'Farrell", overline: "Book club",
    subtitle: "Grief, motherhood, and a marriage, in Warwickshire.",
    meta: [["Book", "Chapter 1 open"], ["Users", "A room reading along"]], chips: ["fiction", "grief"],
    excerpt: "He cannot find her. Every room he enters is empty of the person he is looking for.", excerptLabel: "From chapter one",
    body: ["We read a chapter a week and talk about it anonymously — no spoilers past where the room is."],
    actions: [{ label: "Talk about it", Icon: "MessageCircle" }, { label: "Open reader", Icon: "Book", primary: true }] },
  { id: "v-audio", type: "audio", title: "The friendship recession", subtitle: "Why adult friendship got hard — and what actually helps.",
    meta: [["Headphones", "32 min"], ["Users", "Episode 14"]], chips: ["friendship", "connection"],
    player: true, duration: 1920, playerLabel: "Ep. 14 — The friendship recession",
    body: ["We talk to a sociologist about why proximity built our old friendships, and what replaces it at 35."] },
  { id: "v-session", type: "session", title: "A five-minute reset", subtitle: "Voiced, gentle, for a racing mind.",
    meta: [["Clock", "5 min"], ["HeartPulse", "Anytime"]], chips: ["anxiety", "breathe"],
    player: true, duration: 300, playerLabel: "A five-minute reset (voiced)",
    steps: ["Sit however you are. No fixing your posture.", "Breathe in for four, out for six — six times.", "Name one thing you can hear, then one you can feel.", "Come back slowly. That's the whole thing."],
    stepsLabel: "What you'll do",
    body: ["If your mind wanders — and it will — that noticing is the practice, not a failure."] },
  { id: "v-story", type: "daily_story", title: "The lighthouse keeper's good night", subtitle: "Today's chapter — ten minutes to drift off to.",
    meta: [["Feather", "Chapter 6"], ["Moon", "Bedtime"]], chips: ["sleep", "serial"],
    excerpt: "Far out where the sea goes quiet, the keeper trims the last lamp and lets the dark do its slow, kind work.", excerptLabel: "From today's chapter",
    body: ["Let the words blur. You don't have to reach the end — the story keeps your place."] },
  { id: "v-video", type: "video", title: "One-pan, no washing up", subtitle: "Three minutes, start to plate.",
    meta: [["Film", "3 min watch"], ["Flame", "Cook along"]], chips: ["easy dinner", "cook along"],
    player: true, mediaKind: "video", duration: 180, playerLabel: "One-pan, no washing up",
    body: ["Watch it once, then cook it with the pan already hot. That's the whole method."] },
  { id: "v-ritual", type: "ritual", title: "The Sunday reset", subtitle: "Twenty minutes that make Monday kinder.",
    meta: [["Clock", "20 min"], ["Sparkles", "Weekly"]], chips: ["slow sunday", "reset"],
    steps: ["Open a window. Put something on that you like.", "Clear one surface — only one.", "Write down the three things actually due this week.", "Make a drink and stop. Deliberately."],
    body: ["Not a productivity system. A soft landing into the week, on purpose."] },
  { id: "v-quote", type: "quote", title: "A line to keep", subtitle: "Today's, if you want it.",
    meta: [["Star", "Today"], ["Feather", "Saved 2,140 times"]], chips: ["self-worth"],
    quote: { text: "You do not have to be useful to be worth keeping.", attrib: "The FemWell desk" },
    body: ["Pin it to today, or let it go. Either is allowed."],
    actions: [{ label: "Set as today's", Icon: "Star", primary: true }] },
  { id: "v-horoscope", type: "horoscope", title: "The moon is waning", subtitle: "Your sky, read against where you are.",
    meta: [["Moon", "Waning gibbous"], ["Sparkles", "Luteal week"]], chips: ["almanac", "your sky"],
    reading: { headline: "A week for finishing, not starting.", lines: ["The moon is letting go of light, and your body is turning inward at the same time — that's not a coincidence you have to believe in to use.",
      "They say a waning moon is for endings: the email you've drafted four times, the thing you've outgrown. Send it, or let it go."] },
    body: ["Hope-only, always. Nothing here predicts harm — it's folklore, held lightly, with a kettle on."] },
  { id: "v-recipe", type: "recipe", title: "One-pan harissa butter beans", subtitle: "Fifteen minutes, one pan, kind to a tired Tuesday.",
    meta: [["Clock", "15 min"], ["Flame", "One pan"]], chips: ["easy dinner", "iron-rich"],
    ingredients: { serves: "Serves 2", time: "15 min", items: ["1 onion, sliced thin", "2 tbsp rose harissa", "A big knob of butter", "2 tins butter beans, drained", "A lemon, and whatever green is wilting"] },
    steps: ["Soften the onion in the butter, slowly, until sweet.", "Spoon in the harissa; let it sizzle for a minute.", "Tip in the beans with a splash of their water; let them get jammy.", "Lemon, the green thing, bread. Done."],
    stepsLabel: "Method",
    body: ["Double it and tomorrow's lunch is already handled."] },
];
