import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ExternalLink, ShieldCheck } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { format } from "date-fns";
import { listingIsAvailable, validListingRows } from "@/lib/eventListings";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_PAGE_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { Chip, Eyebrow } from "@/components/brand/cleanKit";
import ContentActionBar from "@/components/common/ContentActionBar";

const CATEGORIES = ["All", "Supplements", "Period care", "Skincare", "Fitness", "Books", "Other"];
const control = { background: C.surface, border: "1px solid " + C.hair, color: C.ink };
const categoryColours = {
  Supplements: "#E8F1EB",
  "Period care": "#F7E6E8",
  Skincare: "#F0EAF2",
  Fitness: "#E8F1EB",
  Books: "#FFF4DE",
};

function merchantUrl(value) {
  if (typeof value !== "string" || !/^https:\/\//i.test(value) || /[\u0000-\u0020\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    return !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function DealCard({ item }) {
  const image = merchantUrl(item.image_url);
  const shop = merchantUrl(item.external_url);
  return (
    <article className="min-w-0 flex flex-col rounded-[20px] overflow-hidden"
      style={{ ...control, boxShadow: CLEAN_SHADOW, overflowWrap: "anywhere" }}>
      {image && (
        <img src={image} alt="" width="320" height="140" loading="lazy" decoding="async"
          referrerPolicy="no-referrer" className="w-full h-[140px] object-cover"
          onError={event => { event.currentTarget.hidden = true; }} />
      )}
      <div className="flex flex-col flex-1 gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="rounded-full px-3 py-1 font-semibold"
            style={{ background: categoryColours[item.category] || C.sunk }}>
            {item.category}
          </span>
          {item.is_verified === true && (
            <span className="inline-flex items-center gap-1 font-semibold" style={{ color: "#375A47" }}>
              <ShieldCheck size={16} aria-hidden /> FemWell verified
            </span>
          )}
        </div>
        <div>
          <p className="text-sm mb-1" style={{ color: C.slate }}>{item.brand}</p>
          <h2 className="text-lg leading-snug">{item.title}</h2>
        </div>
        {item.description && <p className="text-base leading-relaxed">{item.description}</p>}
        <div className="mt-auto space-y-3">
          {item.discount_text && (
            <div className="rounded-xl px-3 py-2 font-semibold" style={{ background: "#F7E6E8", color: "#713340" }}>
              {item.discount_text}
            </div>
          )}
          {shop ? (
            <a href={shop} target="_blank" rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 rounded-xl px-4 font-semibold"
              style={{ background: C.ink, color: C.surface }}>
              Shop now <span className="sr-only">{item.title} (opens in a new tab)</span>
              <ExternalLink size={16} aria-hidden />
            </a>
          ) : item.external_url && <p className="text-sm" style={{ color: C.slate }}>Shop link unavailable.</p>}
        </div>
      </div>
    </article>
  );
}

export default function Deals() {
  const location = useLocation();
  const navigate = useNavigate();
  const direct = location.state?.dealsDirect ?? location.key === "default";
  const params = new URLSearchParams(location.search);
  const requested = params.get("category");
  const category = CATEGORIES.includes(requested) ? requested : "All";
  const [items, setItems] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const actions = useRef(null);
  const rail = useRef(null);
  const returning = useRef(location.state?.dealsReturn);

  useEffect(() => {
    document.body.classList.add("fw-clean-page");
    return () => document.body.classList.remove("fw-clean-page");
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const rows = await withTimeout(base44.entities.Deals.filter({ is_active: true }, "-created_date", 60));
        if (!validListingRows(rows) || rows.some(row => typeof row.category !== "string" || !row.category.trim() ||
            typeof row.is_active !== "boolean" || (row.brand != null && typeof row.brand !== "string") ||
            (row.description != null && typeof row.description !== "string") ||
            (row.discount_text != null && typeof row.discount_text !== "string"))) {
          throw new Error("Invalid offers");
        }
        const today = format(new Date(), "yyyy-MM-dd");
        if (active) setItems(rows.filter(row => listingIsAvailable(row, today)));
      } catch {
        if (active) setFailed(true);
      }
    }
    load();
    return () => { active = false; };
  }, [attempt]);

  useLayoutEffect(() => {
    const saved = returning.current;
    if (!items || !saved) return;
    const frame = requestAnimationFrame(() => {
      returning.current = null;
      if (document.activeElement !== document.body) return;
      rail.current.scrollLeft = saved.rail;
      actions.current.querySelector("a")?.focus({ preventScroll: true });
      window.scrollTo(0, saved.scroll);
    });
    return () => cancelAnimationFrame(frame);
  }, [items]);

  function rememberDiscussion(event) {
    if (!event.target.closest("a") || event.button || event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return;
    navigate(location, {
      replace: true,
      state: { ...location.state, dealsDirect: direct, dealsReturn: { scroll: window.scrollY, rail: rail.current.scrollLeft } },
    });
  }

  function choose(next) {
    if (next === "All") params.delete("category");
    else params.set("category", next);
    navigate({ ...location, search: params.toString() }, {
      replace: true,
      state: { ...location.state, dealsDirect: direct, dealsReturn: null },
    });
  }

  const visible = category === "All" ? items : items?.filter(item => item.category === category);
  const showOther = category === "Other" || items?.some(item => item.category === "Other");
  return (
    <div className="fw-clean fw-sheet-safe fw-deals min-h-screen" style={{ ...CLEAN_BG, color: C.ink }}>
      <style>{CLEAN_CSS + CLEAN_PAGE_CSS + `
        .fw-deals :is(button, a) { min-height: 44px; min-width: 44px; scroll-margin: 16px 0 var(--fw-sheet-safe); }
        .fw-deals :is(button, a):focus-visible { outline: 3px solid ${C.crimson}; outline-offset: -3px; }
        .fw-deals .fw-display { filter: none; font-size: clamp(36px, 10vw, 48px); }
        .fw-deals .fw-deal-categories { scrollbar-width: none; }
        .fw-deals .fw-deal-categories button { white-space: nowrap; flex-shrink: 0; }
      `}</style>
      <div className="max-w-2xl mx-auto px-4 pt-12">
        <header className="flex items-center gap-3 mb-5">
          <button type="button" aria-label="Back" className="rounded-full grid place-items-center shrink-0"
            style={control} onClick={() => direct ? navigate("/Lifestyle?section=good", { replace: true }) : navigate(-1)}>
            <ArrowLeft size={20} aria-hidden />
          </button>
          <div>
            <Eyebrow align="left" style={{ color: "#806634", marginBottom: 3 }}>Member perks</Eyebrow>
            <h1 className="fw-display">Wellbeing picks</h1>
          </div>
        </header>
        <div ref={rail} role="group" aria-label="Deal categories"
          className="fw-deal-categories flex gap-2 overflow-x-auto pb-2 mb-4">
          {CATEGORIES.map(label => (label !== "Other" || showOther) && (
            <Chip key={label} on={category === label} onClick={() => choose(label)}
              style={{ fontSize: 14, padding: "0 16px" }}>
              {label}
            </Chip>
          ))}
        </div>
        {failed ? (
          <div className="py-6 text-center">
            <p role="alert">We couldn’t load the deals.</p>
            <button className="mt-3 rounded-xl px-4" style={control}
              onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>
              Try again
            </button>
          </div>
        ) : !visible ? (
          <p role="status" className="py-6 text-center">Opening deals…</p>
        ) : visible.length === 0 ? (
          <div className="py-6 text-center">
            <p role="status">{category === "All" ? "No deals available right now." : "No deals in this category yet."}</p>
            {category !== "All" && (
              <button className="mt-3 rounded-xl px-4" style={control} onClick={() => choose("All")}>
                Show all deals
              </button>
            )}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {visible.map(item => <DealCard key={item.id} item={item} />)}
          </div>
        )}
        <div ref={actions} onClickCapture={rememberDiscussion}>
          <ContentActionBar
            discuss={{ room: "style", seed: "Is it worth it? After honest opinions before I buy.",
              state: { fromListing: "Deals" } }}
            jess="whether something's worth buying"
          />
        </div>
      </div>
    </div>
  );
}
