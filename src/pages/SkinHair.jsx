import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { addDays, differenceInCalendarDays, format, parseISO, subDays } from "date-fns";
import { useAuth } from "@/lib/AuthContext";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_PAGE_CSS } from "@/components/brand/cleanTokens";
import { Card, Chip, Eyebrow } from "@/components/brand/cleanKit";
import ContentActionBar from "@/components/common/ContentActionBar";
import HairTryOn from "@/components/skin-hair/HairTryOn";
import SkinHairRoutine from "@/components/skin-hair/SkinHairRoutine";
import { loadTracker, safeUrl, today, validDay } from "@/components/skin-hair/skinHairData";

// ── Ingredient data ─────────────────────────────────────────────────────────
const SKIN_INGREDIENTS = {
  menstrual: {
    use: [
      { name: "Ceramides", why: "Restore the compromised skin barrier" },
      { name: "Hyaluronic acid", why: "Deep hydration without irritation" },
      { name: "Centella asiatica", why: "Reduces redness and supports healing" },
      { name: "Colloidal oatmeal", why: "Calms reactive, sensitive skin" },
    ],
    avoid: [
      { name: "Retinoids", why: "Too harsh for low-oestrogen skin" },
      { name: "AHA / BHA", why: "Exfoliants worsen compromised barrier" },
      { name: "Vitamin C (high %)", why: "Can irritate sensitised skin" },
    ],
  },
  follicular: {
    use: [
      { name: "Vitamin C (10\u201315%)", why: "Collagen boost when oestrogen is high" },
      { name: "Retinol (0.025\u20130.05%)", why: "Best tolerated in this resilient window" },
      { name: "AHA (glycolic/lactic)", why: "Exfoliate while barrier is at its strongest" },
      { name: "Niacinamide", why: "Maintains even tone as skin brightens" },
    ],
    avoid: [
      { name: "Heavy occlusives", why: "Unnecessary when skin is naturally balanced" },
    ],
  },
  ovulatory: {
    use: [
      { name: "Niacinamide", why: "Controls the testosterone-driven sebum spike" },
      { name: "BHA (salicylic acid 1\u20132%)", why: "Keeps pores clear during oily surge" },
      { name: "Zinc-based SPF", why: "Oil-control and UV protection in one" },
      { name: "Lightweight hyaluronic acid", why: "Hydration without congestion" },
    ],
    avoid: [
      { name: "Rich face oils", why: "Amplify oiliness during testosterone peak" },
      { name: "Heavy night creams", why: "Pore-clogging when sebum is already high" },
    ],
  },
  luteal: {
    use: [
      { name: "Salicylic acid (0.5\u20132%)", why: "Unclogs pores as progesterone rises" },
      { name: "Niacinamide", why: "Anti-inflammatory, reduces cystic swelling" },
      { name: "Benzoyl peroxide (2.5%)", why: "Targeted spot treatment for cystic acne" },
      { name: "Zinc", why: "Regulates sebum and calms inflammation" },
    ],
    avoid: [
      { name: "Pore-clogging oils (coconut, algae)", why: "High comedogenic rating during sebum peak" },
      { name: "Fragrance", why: "Skin is more reactive premenstrually" },
    ],
  },
};

const HAIR_INGREDIENTS = {
  menstrual: {
    use: [
      { name: "Ceramides (hair)", why: "Repairs the cuticle when oestrogen is at its lowest" },
      { name: "Argan oil", why: "Seals moisture into brittle, low-shine strands" },
      { name: "Protein treatments (light)", why: "Rebuilds fragile bonds without overloading" },
    ],
    avoid: [
      { name: "Sulphate shampoos", why: "Strip already-depleted scalp oils" },
      { name: "Heat styling daily", why: "Brittle strands break more easily this week" },
    ],
  },
  follicular: {
    use: [
      { name: "Keratin masks", why: "Maximise strength during your best growth window" },
      { name: "Biotin-enriched treatments", why: "Supports anagen phase extension" },
      { name: "Scalp serums with caffeine", why: "Stimulate follicles during the growth peak" },
    ],
    avoid: [
      { name: "Over-conditioning fine hair", why: "Can weigh down strands when they\u2019re already strong" },
    ],
  },
  ovulatory: {
    use: [
      { name: "Clarifying shampoo", why: "Removes testosterone-driven oil build-up" },
      { name: "Apple cider vinegar rinse", why: "Balances scalp pH, reduces residue" },
      { name: "Lightweight leave-in", why: "Moisture without weighing down oily roots" },
    ],
    avoid: [
      { name: "Heavy root oils", why: "Amplify the sebum surge at the scalp" },
      { name: "Dry shampoo overuse", why: "Clogs follicles if scalp is already congested" },
    ],
  },
  luteal: {
    use: [
      { name: "Glycerin-based leave-in", why: "Draws moisture into frizzy, dry strands" },
      { name: "Sealing oils (jojoba, avocado)", why: "Lock moisture in as oestrogen drops" },
      { name: "Castor oil (scalp)", why: "Supports follicle health during pre-period shedding" },
    ],
    avoid: [
      { name: "Protein overload", why: "Causes brittleness when hair is already stressed" },
      { name: "Alcohol-based styling products", why: "Exacerbate dryness as moisture retention drops" },
    ],
  },
};

const PHASES = ["menstrual", "follicular", "ovulatory", "luteal"];
const PHASE_COLORS = {
  menstrual: "#C4849A",
  follicular: "#7A9E8E",
  ovulatory: "#B89E6A",
  luteal: "#8A7E88",
};
const PHASE_LABELS = {
  menstrual: "Menstrual",
  follicular: "Follicular",
  ovulatory: "Ovulatory",
  luteal: "Luteal",
};
function skinConditionScore(val) {
  if (typeof val !== "string") return null;
  const v = val.toLowerCase();
  if (v.includes("clear") || v.includes("glow")) return 5;
  if (v === "normal") return 4;
  if (v.includes("mild") || v.includes("very oily")) return 3;
  if (v.includes("moderate") || v.includes("very dry")) return 2;
  return null;
}

function hairSheddingScore(val) {
  if (!val) return null;
  if (val === "Normal") return 1;
  if (val === "More than usual") return 2;
  if (val === "A lot") return 3;
  return null;
}

function CycleSkinForecast({ profile }) {
  if (!profile?.last_period_start_date) return null;
  const cycleLen = profile.cycle_avg_length;
  const lastPeriod = parseISO(profile.last_period_start_date);
  const today = new Date();
  const todayDay = (differenceInCalendarDays(today, lastPeriod) % cycleLen) + 1;

  const days = Array.from({ length: 28 }, (_, i) => {
    const dayOfCycle = ((todayDay + i - 1) % cycleLen) + 1;
    const date = addDays(today, i);
    const phase = phaseForDay(dayOfCycle, profile);
    return { date, dayOfCycle, phase, daysFromNow: i };
  });

  const segments = [];
  let current = null;
  for (const d of days) {
    if (!current || d.phase !== current.phase) {
      current = { phase: d.phase, start: d.date, startDaysFromNow: d.daysFromNow, days: [d] };
      segments.push(current);
    } else {
      current.days.push(d);
    }
  }

  const nextSegment = segments.find((s) => s.startDaysFromNow > 0);

  return (
    <Card>
      <h2 className="text-lg">28-day skin forecast</h2>
      <p className="text-sm mb-3" style={{ color: C.slate }}>Estimated cycle phases from your saved dates.</p>
      <div className="space-y-2">
        {segments.map(segment => (
          <div key={segment.startDaysFromNow} className="flex flex-wrap gap-2 justify-between text-sm">
            <span>{segment.startDaysFromNow === 0 ? "Today" : format(segment.start, "d MMM")}</span>
            <span>{PHASE_LABELS[segment.phase]} · {segment.days.length}d</span>
          </div>
        ))}
      </div>
      {nextSegment && <p className="mt-3 text-sm">
        Next estimated phase · {PHASE_LABELS[nextSegment.phase]} in {nextSegment.startDaysFromNow} {nextSegment.startDaysFromNow === 1 ? "day" : "days"}
      </p>}
    </Card>
  );
}

function phaseForDay(day, profile) {
  const length = profile.cycle_avg_length;
  if (day <= profile.period_length) return "menstrual";
  if (day <= Math.round(length * 0.4)) return "follicular";
  if (day <= Math.round(length * 0.55)) return "ovulatory";
  return "luteal";
}

function phaseForDate(date, profile) {
  if (!validDay(profile?.last_period_start_date) || !Number.isInteger(profile.cycle_avg_length) ||
      !Number.isInteger(profile.period_length) || profile.period_length < 1 ||
      profile.period_length >= profile.cycle_avg_length) return null;
  const days = differenceInCalendarDays(parseISO(date), parseISO(profile.last_period_start_date));
  if (days < 0) return null;
  return phaseForDay((days % profile.cycle_avg_length) + 1, profile);
}

function phaseScores(rows, profile, field) {
  const groups = Object.fromEntries(PHASES.map(phase => [phase, []]));
  for (const row of rows) {
    const phase = phaseForDate(row.date, profile);
    const score = field === "skin" ? skinConditionScore(row.skin_condition) : hairSheddingScore(row.hair_shedding);
    if (phase && score != null) groups[phase].push(score);
  }
  return PHASES.map(phase => {
    const values = groups[phase];
    return { phase, count: values.length, score: values.length
      ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1)) : null };
  });
}

function PhaseGuide({ phase, skin }) {
  if (!phase) return null;
  const guide = skin ? SKIN_INGREDIENTS[phase] : HAIR_INGREDIENTS[phase];
  return (
    <Card>
      <h2 className="text-lg">{PHASE_LABELS[phase]} phase</h2>
      <details>
        <summary className="cursor-pointer font-semibold">Ingredient guide</summary>
        <p className="text-sm mb-3" style={{ color: C.slate }}>General reference for this phase. Your own routine may differ.</p>
        {["use", "avoid"].map(key => (
          <div key={key} className="space-y-2 mb-3">
            <h3 className="font-semibold">{key === "use" ? "Products in the guide" : "Products to be cautious with"}</h3>
            {guide[key].map(item => (
              <p key={item.name} className="text-sm"><strong>{item.name}</strong> · {item.why}</p>
            ))}
          </div>
        ))}
      </details>
    </Card>
  );
}

function PhaseChart({ scores, skin }) {
  const measured = scores.filter(row => row.count > 0);
  const scale = skin ? 5 : 3;
  return (
    <Card>
      <h2 className="text-lg mb-2">{skin ? "Skin clarity by phase" : "Hair shedding by phase"}</h2>
      <p className="text-sm mb-3" style={{ color: C.slate }}>Higher scores reflect {skin ? "clearer skin" : "more shedding"} in the logged entries.</p>
      {measured.length ? scores.map(({ phase, score, count }) => (
        <div key={phase} className="mb-3">
          <div className="flex justify-between gap-2 text-sm">
            <span>{PHASE_LABELS[phase]}</span><strong>{score == null ? "—" : score + " · " + count + (count === 1 ? " day" : " days")}</strong>
          </div>
          {score != null && <div className="h-2 rounded-full mt-1" style={{ background: C.hair }}>
            <div className="h-2 rounded-full" style={{ width: score * 100 / scale + "%", background: PHASE_COLORS[phase] }} />
          </div>}
        </div>
      )) : <p>No readings with an estimated phase in this range.</p>}
    </Card>
  );
}

function TimeSeries({ rows, skin }) {
  const series = rows.map(row => ({
    date: row.date,
    value: skin ? row.skin : hairSheddingScore(row.hair_shedding),
  })).filter(row => Number.isFinite(row.value) && row.value >= 0 && row.value <= (skin ? 5 : 3)).reverse();
  if (series.length < 3) return null;
  const start = parseISO(series[0].date);
  const days = differenceInCalendarDays(parseISO(series.at(-1).date), start);
  const points = series.map(row => {
    const x = 4 + 312 * differenceInCalendarDays(parseISO(row.date), start) / days;
    const y = 124 - 118 * row.value / (skin ? 5 : 3);
    return x + "," + y;
  }).join(" ");
  return (
    <Card>
      <h2 className="text-lg mb-3">{skin ? "Skin score over time" : "Shedding over time"}</h2>
      <svg viewBox="0 0 320 130" aria-hidden className="w-full">
        {[6, 65, 124].map(y => <line key={y} x1="4" x2="316" y1={y} y2={y} stroke={C.hair} />)}
        <polyline points={points} fill="none" stroke={skin ? "#B7494D" : "#557D62"} strokeWidth="2.5" strokeLinejoin="round" />
      </svg>
      <div className="flex justify-between text-sm" style={{ color: C.slate }}>
        <span>{format(start, "d MMM")}</span><span>{format(parseISO(series.at(-1).date), "d MMM")}</span>
      </div>
      <details>
        <summary className="cursor-pointer font-semibold">View daily scores</summary>
        {series.map(row => <p className="text-sm py-1" key={row.date}>{format(parseISO(row.date), "d MMM")} · {row.value}</p>)}
      </details>
    </Card>
  );
}
function PatternSummary({ rows, scores, skin, products }) {
  const measured = scores.filter(row => row.count).sort((a, b) => b.score - a.score);
  const best = measured[0], worst = measured.at(-1);
  const enough = measured.reduce((total, row) => total + row.count, 0) >= 14;
  if (!skin) {
    const logged = rows.filter(row => row.hair_shedding);
    let consecutive = 0;
    for (const row of logged) {
      if (row.hair_shedding !== "A lot" ||
          (consecutive && differenceInCalendarDays(parseISO(logged[consecutive - 1].date), parseISO(row.date)) !== 1)) break;
      consecutive++;
    }
    const from = format(subDays(new Date(), 6), "yyyy-MM-dd");
    const elevated = logged.filter(row => row.date >= from && ["A lot", "More than usual"].includes(row.hair_shedding)).length;
    if (consecutive < 3 && elevated < 4) return null;
    return (
      <Card>
        <h2 className="text-lg mb-2">Shedding pattern</h2>
        <p>{consecutive >= 3
          ? "Your last " + consecutive + " consecutive daily records say “A lot”."
          : "You noted more shedding on " + elevated + " of the last seven days."}</p>
      </Card>
    );
  }
  if (!enough || best.score === worst.score) return null;
  const active = (products || []).filter(item => !item.ended_date);
  const missing = worst.phase === "ovulatory" ? "SPF" : "treatment";
  return (
    <Card>
      <h2 className="text-lg mb-2">Pattern insight</h2>
      <p>The highest average score was in {PHASE_LABELS[best.phase].toLowerCase()} and the lowest was in {PHASE_LABELS[worst.phase].toLowerCase()}.</p>
      {active.length > 0 && !active.some(item => item.product_type === missing) &&
        <p className="mt-2 text-sm">Your current routine has no {missing} listed.</p>}
    </Card>
  );
}

function Snapshot({ rows, skinScores, hairScores }) {
  const counts = new Map();
  for (const row of rows) {
    if (typeof row.skin_condition === "string" && row.skin_condition.trim()) {
      counts.set(row.skin_condition, (counts.get(row.skin_condition) || 0) + 1);
    }
  }
  const common = [...counts].sort((a, b) => b[1] - a[1])[0];
  const peak = scores => {
    const byScore = scores.filter(row => row.count).sort((a, b) => b.score - a.score);
    return byScore.length > 1 && byScore[0].score > byScore[1].score ? PHASE_LABELS[byScore[0].phase] : null;
  };
  const items = [
    ["Most recorded skin condition", common?.[0]],
    ["Highest skin score", peak(skinScores)],
    ["Most shedding", peak(hairScores)],
  ].filter(([, value]) => value);
  if (!items.length) return null;
  return (
    <dl className="grid grid-cols-2 gap-2 text-sm">
      {items.map(([label, value]) => <div key={label} className="rounded-2xl p-3" style={{ background: C.surface }}>
        <dt style={{ color: C.slate }}>{label}</dt><dd className="font-semibold mt-1">{value}</dd>
      </div>)}
    </dl>
  );
}

function Locations({ rows, skin }) {
  const totals = new Map();
  for (const row of rows) {
    const values = skin ? row.breakout_location : [row.scalp_condition];
    if (!Array.isArray(values)) continue;
    for (const name of new Set(values)) {
      if (typeof name === "string" && name.trim()) totals.set(name, (totals.get(name) || 0) + 1);
    }
  }
  if (!totals.size) return null;
  const sorted = [...totals].sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((sum, [, count]) => sum + count, 0);
  const chinJaw = (totals.get("Chin") || 0) + (totals.get("Jawline") || 0);
  return (
    <Card>
      <h2 className="text-lg mb-3">{skin ? "Breakout locations" : "Scalp condition"}</h2>
      {sorted.map(([name, count]) => (
        <div key={name} className="mb-2">
          <div className="flex justify-between gap-2 text-sm">
            <span>{name}</span><strong>{count} {count === 1 ? "day" : "days"}{!skin && " · " + Math.round(count * 100 / total) + "%"}</strong>
          </div>
          <div className="h-2 rounded-full mt-1" style={{ background: C.hair }}>
            <div className="h-2 rounded-full" style={{ width: count * 100 / (skin ? sorted[0][1] : total) + "%", background: skin ? "#B7494D" : "#557D62" }} />
          </div>
        </div>
      ))}
      {skin && chinJaw / total > 0.6 && <p className="text-sm">Chin and jaw account for {Math.round(chinJaw * 100 / total)}% of recorded locations.</p>}
    </Card>
  );
}

function RecentLog({ rows, skin }) {
  const visible = rows.filter(row => skin ? row.skin_condition || Number.isFinite(row.skin) : row.hair_shedding || row.scalp_condition);
  if (!visible.length) return null;
  return (
    <Card>
      <h2 className="text-lg mb-3">{skin ? "Recent skin log" : "Recent hair log"}</h2>
      {visible.slice(0, 14).map(row => (
        <div key={row.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm" style={{ borderTop: "1px solid " + C.hair }}>
          <span>{format(parseISO(row.date), "d MMM")}</span>
          <span>{(skin ? [row.skin_condition, Number.isFinite(row.skin) ? row.skin + "/5" : null,
            ...(Array.isArray(row.breakout_location) ? row.breakout_location : [])] :
            [row.hair_shedding, row.scalp_condition]).filter(Boolean).join(" · ")}</span>
        </div>
      ))}
    </Card>
  );
}

function Tip({ tip }) {
  if (!tip) return null;
  let parsed;
  try { parsed = JSON.parse(tip.content); } catch { /* Legacy records use insight_text. */ }
  const notes = [parsed?.skin_tip, parsed?.hair_tip].filter(value => typeof value === "string" && value.trim());
  if (!notes.length && tip.insight_text) notes.push(tip.insight_text);
  if (!notes.length) return null;
  return (
    <Card>
      <h2 className="text-lg mb-2">{tip.title || "Your skin and hair notes"}</h2>
      {notes.map((text, index) => <p key={index} className="text-sm mb-2">{text}</p>)}
    </Card>
  );
}

function Trending({ items }) {
  if (!items?.length) return null;
  return (
    <section>
      <h2 className="text-lg mb-3">Trending</h2>
      <div className="flex gap-3 overflow-x-auto pb-2">
        {items.map(item => {
          const image = safeUrl(item.image_url);
          const url = safeUrl(item.content_url);
          return (
            <article key={item.id} className="w-48 shrink-0 overflow-hidden rounded-2xl" style={{ background: C.surface }}>
              {image && <img loading="lazy" decoding="async" alt="" referrerPolicy="no-referrer"
                src={image} className="w-full h-24 object-cover" />}
              <div className="p-3 text-sm">
                {url ? <a href={url} target="_blank" rel="noopener noreferrer" className="font-semibold underline">{item.title}</a> :
                  <p>{item.title}</p>}
                <p style={{ color: C.slate }}>{item.source_name}</p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

const styles = `
.fw-skin-hair :is(button, a, summary, select, label) { min-height:44px; min-width:44px; scroll-margin:16px 0 var(--fw-sheet-safe); }
.fw-skin-hair :is(summary,label) { align-content:center; }
.fw-skin-hair :focus-visible { outline:3px solid ${C.crimson}; outline-offset:3px; }
.fw-skin-hair .fw-display { filter:none; font-size:clamp(32px, 9vw, 44px); }
.fw-skin-hair { overflow-wrap:anywhere; }
.fw-skin-hair .skin-action {
  display:inline-flex; align-items:center; justify-content:center; gap:6px;
  border-radius:999px; padding:8px 14px; font-size:14px; font-weight:600;
  border:1px solid ${C.hair}; background:${C.surface}; color:${C.ink};
}
.fw-skin-hair .skin-action[aria-pressed=true],.fw-skin-hair .skin-primary {
  background:${C.ink}; color:${C.surface}; border-color:${C.ink};
}
.fw-skin-hair button:disabled { opacity:.6; }
.fw-skin-hair label { font-size:14px; font-weight:600; }
.fw-skin-hair :is(input:not([type=checkbox]),textarea,select) {
  display:block; width:100%; max-width:100%; min-width:0; min-height:44px; font-size:16px; font-weight:400;
  padding:8px; border-radius:12px; background:${C.surface}; border:1px solid ${C.hair};
}
.fw-skin-hair input[type=checkbox] { width:20px; height:20px; flex-shrink:0; }
`;

export default function SkinHair() {
  const { user, isAuthenticated } = useAuth();
  const owner = isAuthenticated && user?.id;
  const navigate = useNavigate();
  const location = useLocation();
  const direct = location.state?.skinHairDirect ?? location.key === "default";
  return (
    <div className="fw-clean fw-skin-hair fw-sheet-safe min-h-screen" style={{ ...CLEAN_BG, color: C.ink }}>
      <style>{CLEAN_CSS + CLEAN_PAGE_CSS + styles}</style>
      <div className="max-w-2xl mx-auto px-4 pt-12 space-y-5">
        <header className="flex items-center gap-3">
          <button aria-label="Back" className="rounded-full grid place-items-center shrink-0"
            style={{ background: C.surface, border: "1px solid " + C.hair }}
            onClick={() => direct ? navigate("/Health", { replace: true }) : navigate(-1)}>
            <ArrowLeft size={20} aria-hidden />
          </button>
          <div>
            <Eyebrow align="left" style={{ color: "#806634", marginBottom: 3 }}>Skin &amp; hair</Eyebrow>
            <h1 className="fw-display">Your Glow Tracker</h1>
          </div>
        </header>
        {owner ? <Tracker key={owner} owner={owner} direct={direct} /> : <p role="status">Sign in to view your tracker.</p>}
      </div>
    </div>
  );
}

function Tracker({ owner, direct }) {
  const location = useLocation();
  const navigate = useNavigate();
  const isReturn = useNavigationType() === "POP";
  const state = location.state?.skinHairReturn;
  const returning = useRef(isReturn && state?.owner === owner ? state : null);
  const [mode, setMode] = useState(returning.current?.mode === "hair" ? "hair" : "skin");
  const [range, setRange] = useState([30, 60, 90].includes(returning.current?.range) ? returning.current.range : 30);
  const [data, setData] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState(false);
  const root = useRef(null);
  const retry = useRef(null);
  const skin = mode === "skin";
  useEffect(() => {
    document.body.classList.add("fw-clean-page");
    return () => document.body.classList.remove("fw-clean-page");
  }, []);
  useEffect(() => {
    let active = true;
    setError(false);
    setData(null);
    loadTracker(owner).then(value => {
      if (active) setData(value);
    }).catch(() => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [owner, attempt]);

  const cutoff = format(subDays(new Date(), range - 1), "yyyy-MM-dd");
  const rows = useMemo(() => (data?.checkins || []).filter(row => row.date >= cutoff), [data, cutoff]);
  const phase = phaseForDate(today(), data?.profile);
  const skinScores = useMemo(() => phaseScores(rows, data?.profile, "skin"), [rows, data?.profile]);
  const hairScores = useMemo(() => phaseScores(rows, data?.profile, "hair"), [rows, data?.profile]);
  const scores = skin ? skinScores : hairScores;
  const logged = rows.filter(row => row.skin_condition || row.hair_shedding || Number.isFinite(row.skin) || row.scalp_condition).length;

  useLayoutEffect(() => {
    if (error) retry.current?.focus();
    if (!data || !returning.current) return;
    const entry = returning.current;
    const frame = requestAnimationFrame(() => {
      returning.current = null;
      if (document.activeElement !== document.body) return;
      const target = Array.from(root.current?.querySelectorAll("a") || []).find(link => link.getAttribute("href") === entry.href);
      if (target) {
        target.focus({ preventScroll: true });
        if (window.scrollY !== entry.scroll) window.scrollTo(0, entry.scroll);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [data, error]);

  function remember(event) {
    const link = event.target.closest("a");
    if (!link || link.target || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    navigate(location.pathname + location.search, {
      replace: true, preventScrollReset: true,
      state: { ...location.state, skinHairDirect: direct, skinHairReturn: {
        owner, mode, range, href: link.getAttribute("href"), scroll: window.scrollY,
      } },
    });
  }

  const retryButton = <button type="button" ref={retry} className="skin-action skin-primary" onClick={() => setAttempt(n => n + 1)}>Try again</button>;
  if (error) return <div role="alert" className="space-y-3"><p>We couldn’t verify your tracker.</p>{retryButton}</div>;
  if (!data) return <p role="status">Opening your tracker…</p>;
  const updateRoutine = key => update => setData(previous => ({ ...previous, [key]: update(previous[key]) }));
  const onAccountChange = () => {
    setError(true);
    setData(null);
  };
  return (
    <div className="space-y-5" ref={root} onClickCapture={remember}>
      {data.failures.length > 0 && <div role="alert" className="space-y-3">
        <p>We couldn’t load {data.failures.join(", ")}.</p>{retryButton}
      </div>}
      <div className="flex flex-wrap justify-between gap-2">
        <div role="group" aria-label="Tracker" className="flex gap-2">
          {["skin", "hair"].map(key => <Chip key={key} on={mode === key} onClick={() => setMode(key)}
            style={{ fontSize: 14, textTransform: "capitalize" }}>{key}</Chip>)}
        </div>
        <div role="group" aria-label="Time range" className="flex gap-2">
          {[30, 60, 90].map(days => <Chip key={days} on={range === days} onClick={() => setRange(days)}
            style={{ fontSize: 14 }}>{days}d</Chip>)}
        </div>
      </div>
      {data.checkins && <p role="status" className="text-sm" style={{ color: C.slate }}>
        {logged} {logged === 1 ? "day" : "days"} logged in the last {range} days
        {phase && " · " + PHASE_LABELS[phase] + " phase"}
      </p>}
      {data.checkins && !logged && <Card>
        <h2 className="text-lg">No skin or hair data yet</h2>
        <Link to="/Today" className="skin-action mt-3">Go to check-in</Link>
      </Card>}
      {logged > 0 && <Snapshot rows={rows} skinScores={skinScores} hairScores={hairScores} />}
      {["skin", "hair"].map(key => (
        <div hidden={mode !== key} key={key}>
          <SkinHairRoutine mode={key} owner={owner} items={data[key]} setItems={updateRoutine(key)} onAccountChange={onAccountChange} />
        </div>
      ))}
      <Tip tip={data.tip} />
      <HairTryOn owner={owner} onAccountChange={onAccountChange} />
      <PhaseGuide phase={phase} skin={skin} />
      {data.checkins && logged > 0 && (
        <>
          <PhaseChart scores={scores} skin={skin} />
          <TimeSeries rows={rows} skin={skin} />
          <Locations rows={rows} skin={skin} />
          <PatternSummary rows={rows} scores={scores} skin={skin} products={data.skin} />
          <RecentLog rows={rows} skin={skin} />
        </>
      )}
      {skin && phase && <CycleSkinForecast profile={data.profile} />}
      <Trending items={data.trends} />
      <ContentActionBar reflect={{ seed: "What my skin and hair seem to need this phase — ", type: "reflection" }}
        discuss={{ room: "style", seed: "Phase skincare — what's actually working for you?" }} jess="skincare for my cycle phase" />
    </div>
  );
}
