import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Bookmark, BookmarkCheck, CalendarDays, ExternalLink, MapPin, Share2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { readSavedItemsForType, removeSavedItem, saveItem } from "@/lib/savedItems";
import { withTimeout } from "@/utils/safeEntity";
import { format } from "date-fns";
import { listingIsAvailable, validListingRows } from "@/lib/eventListings";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_PAGE_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { Eyebrow } from "@/components/brand/cleanKit";
import ContentActionBar from "@/components/common/ContentActionBar";

const TAG_FILTERS = ["all", "social", "fitness", "networking", "culture", "food", "online", "wellness", "nightlife", "dating"];
const PRICE_FILTERS = ["all", "free", "paid"];
const PLATFORM_FILTERS = ["All", "Dice", "Fatsoma", "Meetup", "Time Out", "RA", "Fever"];
const TAG_COLORS = {
  social: "#B66970", fitness: "#53775C", nightlife: "#51444E",
  culture: C.gold, online: "#53775C",
};

const style = `
.fw-events :is(a,button,select) { min-height:44px; min-width:44px; scroll-margin:16px 0 var(--fw-sheet-safe); }
.fw-events .fw-display { filter:none; font-size:clamp(36px, 10vw, 48px); }
.fw-events :focus-visible { outline:3px solid ${C.crimson}; outline-offset:3px; }
.fw-events .event-action {
  display:inline-flex; align-items:center; justify-content:center; gap:6px;
  border-radius:999px; padding:8px 14px; font-size:14px; font-weight:600;
  border:1px solid ${C.hair}; background:${C.surface}; color:${C.ink};
}
.fw-events .event-action[aria-pressed=true],.fw-events .event-primary {
  background:${C.ink}; color:${C.surface}; border-color:${C.ink};
}
.fw-events button:disabled { opacity:.65; }
.fw-events .event-card { overflow-wrap:anywhere; }
`;

function ticketUrl(value) {
  if (typeof value !== "string" || !/^https:\/\//i.test(value) || /[\u0000-\u0020\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function eventRoute(id) {
  return "/Events?event=" + encodeURIComponent(id);
}

function eventLocation(item) {
  return item.is_online ? "Online" : item.location || item.city || "TBC";
}

function eventPrice(item) {
  return item.is_free ? "Free" : item.price || "Paid";
}

async function readEvents(id) {
  const entity = base44.entities.EventsItems;
  const rows = await withTimeout(id ? entity.filter({ id }, undefined, 1) : entity.list("date", 120));
  if (!validListingRows(rows) || rows.some(row => (id && row.id !== id) ||
      ["date", "price", "location", "city", "source_name", "ticket_platform"].some(field =>
        row[field] != null && typeof row[field] !== "string") ||
      (row.tags != null && (!Array.isArray(row.tags) || row.tags.some(tag => typeof tag !== "string"))))) {
    throw new Error("Events unavailable");
  }
  const today = format(new Date(), "yyyy-MM-dd");
  return rows.filter(row => listingIsAvailable(row, today, true));
}

async function checkOwner(owner) {
  const user = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (!owner || user?.id !== owner || user.error || user.ok === false || user.success === false) {
    throw new Error("Account changed");
  }
}

async function readEventSaves(owner) {
  const rows = await readSavedItemsForType("EVENT", owner);
  return new Set(rows.map(row => row.item_id));
}

const EventCard = memo(function EventCard({ item, saved, busy, pending, error, onSave }) {
  const tags = Array.isArray(item.tags) ? item.tags.slice(0, 2) : [];
  const url = ticketUrl(item.link);
  const price = eventPrice(item);
  const place = eventLocation(item);
  const BookmarkIcon = saved ? BookmarkCheck : Bookmark;
  return (
    <article className="event-card rounded-[20px] p-4 space-y-3"
      style={{ background: C.surface, border: "1px solid " + C.hair, boxShadow: CLEAN_SHADOW }}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" style={{ color: C.slate }}>
        <span className="inline-flex items-center gap-2">
          <CalendarDays size={16} color={TAG_COLORS[tags[0]] || C.slate} aria-hidden />
          {item.date || "Date to be confirmed"}
        </span>
        {item.verified === true && <span className="font-semibold" style={{ color: "#42624B" }}>Verified</span>}
        {item.verified !== true && <span>Link unverified</span>}
      </div>
      <h2 className="text-xl leading-tight">{item.title}</h2>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="inline-flex items-center gap-2">
          <MapPin size={16} className="shrink-0" aria-hidden /> {place}
        </span>
        <strong>{price}</strong>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm" style={{ color: C.slate }}>
        {[...new Set(tags)].map(tag => <span className="capitalize" key={tag}>{tag}</span>)}
        {item.source_name && <span>{item.source_name}</span>}
        {item.ticket_platform && item.ticket_platform !== item.source_name && <span>{item.ticket_platform}</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        {url && (
          <a className="event-action event-primary" target="_blank" rel="noopener noreferrer" href={url}
            aria-label={"View event " + item.title}>
            View event <ExternalLink size={16} aria-hidden />
          </a>
        )}
        <button type="button" className="event-action" onClick={() => onSave(item)}
          aria-label={(saved ? "Remove from Saved " : "Save ") + item.title}
          aria-pressed={saved} disabled={saved == null || busy} aria-busy={pending}>
          <BookmarkIcon size={16} aria-hidden />
          {pending ? "Saving…" : saved ? "Saved" : "Save"}
        </button>
        {url && (
          <a className="event-action" target="_blank" rel="noopener noreferrer"
            aria-label={"Share " + item.title + " on WhatsApp"}
            href={"https://wa.me/?text=" + encodeURIComponent(item.title + " " + url)}>
            <Share2 size={16} aria-hidden /> Share
          </a>
        )}
      </div>
      {!url && <p className="text-sm" style={{ color: C.slate }}>Ticket link unavailable.</p>}
      {error && <p role="alert" className="text-sm">We couldn’t confirm this change. Try again.</p>}
    </article>
  );
});

function FilterChoice({ label, options, value, onChange }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-sm">
      {label}
      <select className="w-full rounded-xl px-2 text-sm" style={{ background: C.surface, border: "1px solid " + C.hair }}
        value={value} onChange={event => onChange(event.target.value)}>
        {options.map(name => <option key={name} value={name}>{name.charAt(0).toUpperCase() + name.slice(1)}</option>)}
      </select>
    </label>
  );
}

export default function Events() {
  const { user, isAuthenticated } = useAuth();
  const owner = isAuthenticated ? user?.id : null;
  const [params] = useSearchParams();
  const event = params.get("event") || "";
  return <EventsPage key={JSON.stringify([owner, event])} owner={owner} eventId={event} />;
}

function EventsPage({ owner, eventId }) {
  const location = useLocation();
  const navigate = useNavigate();
  const direct = location.state?.eventsDirect ?? location.key === "default";
  const state = { ...location.state, eventsDirect: direct };
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [saved, setSaved] = useState(null);
  const [saveError, setSaveError] = useState("");
  const [accountError, setAccountError] = useState(false);
  const [pending, setPending] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [accountAttempt, setAccountAttempt] = useState(0);
  const inFlight = useRef(false);
  const actions = useRef(null);
  const heading = useRef(null);
  const returning = useRef(location.state?.eventsReturn);
  const price = PRICE_FILTERS.includes(params.get("price")) ? params.get("price") : "all";
  const topic = TAG_FILTERS.includes(params.get("topic")) ? params.get("topic") : "all";
  const platform = PLATFORM_FILTERS.includes(params.get("platform")) ? params.get("platform") : "All";
  const onlineOnly = params.get("online") === "1";
  const filtered = price !== "all" || topic !== "all" || platform !== "All" || onlineOnly;

  useEffect(() => {
    document.body.classList.add("fw-clean-page");
    return () => document.body.classList.remove("fw-clean-page");
  }, []);

  useEffect(() => {
    let active = true;
    setLoadError(false);
    readEvents(eventId).then(rows => {
      if (active) setItems(rows);
    }).catch(() => {
      if (active) setLoadError(true);
    });
    return () => { active = false; };
  }, [eventId, attempt]);

  useEffect(() => {
    if (!owner) return;
    let active = true;
    setAccountError(false);
    readEventSaves(owner).then(ids => {
      if (active) setSaved(ids);
    }).catch(() => {
      if (active) setAccountError(true);
    });
    return () => { active = false; };
  }, [owner, accountAttempt]);

  const visible = useMemo(() => {
    if (!items || eventId) return items;
    return items.filter(item => {
      const source = String(item.ticket_platform || item.source_name || "").toLowerCase();
      const platformMatch = platform === "All" || (platform === "RA"
        ? /\bra\b|resident advisor/.test(source) : source.includes(platform.toLowerCase()));
      const topicMatch = topic === "all" || (Array.isArray(item.tags) && item.tags.includes(topic));
      const priceMatch = price === "all" || (price === "free" ? item.is_free === true : item.is_free !== true);
      return platformMatch && topicMatch && priceMatch && (!onlineOnly || item.is_online === true);
    });
  }, [items, eventId, platform, topic, price, onlineOnly]);

  useLayoutEffect(() => {
    if (!items || (owner && !saved && !accountError)) return;
    const entry = returning.current;
    if (entry?.owner !== owner || !entry?.discuss) return;
    // The account message can change the list height after the public catalogue settles.
    const frame = requestAnimationFrame(() => {
      returning.current = null;
      if (document.activeElement !== document.body) return;
      actions.current?.querySelector("a")?.focus({ preventScroll: true });
      if (window.scrollY !== entry.scroll) window.scrollTo(0, entry.scroll);
    });
    return () => cancelAnimationFrame(frame);
  }, [items, owner, saved, accountError]);

  useLayoutEffect(() => {
    if (items && !returning.current && (eventId || attempt > 0)) {
      heading.current?.focus({ preventScroll: true });
    }
  }, [items, eventId, attempt]);

  function updateFilter(name, value) {
    const next = new URLSearchParams(params);
    if (!value || value === "all" || value === "All") next.delete(name);
    else next.set(name, value);
    setParams(next, { replace: true, preventScrollReset: true, state: { ...state, eventsReturn: null } });
  }

  function rememberDiscussion(event) {
    if (!event.target.closest("a") || event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    navigate(location.pathname + location.search, {
      replace: true, preventScrollReset: true,
      state: { ...state, eventsReturn: { owner, discuss: true, scroll: window.scrollY } },
    });
  }

  const handleSave = useCallback(async item => {
    if (!owner || !saved || inFlight.current) return;
    inFlight.current = true;
    setPending(item.id);
    setSaveError("");
    const saving = !saved.has(item.id);
    try {
      if (saving) {
        const record = await saveItem({
          expectedOwnerId: owner, itemType: "EVENT", itemId: item.id, title: item.title,
          previewText: [item.date, eventLocation(item), eventPrice(item)].filter(Boolean).join(" · "),
          meta: { route: eventRoute(item.id), url: ticketUrl(item.link) },
        });
        if (!record?.id || record.user_id !== owner || record.item_id !== item.id || record.item_type !== "EVENT") {
          throw new Error("Unconfirmed save");
        }
      } else {
        await removeSavedItem("EVENT", item.id, owner);
      }
      setSaved(previous => {
        const next = new Set(previous);
        if (saving) next.add(item.id);
        else next.delete(item.id);
        return next;
      });
    } catch {
      setSaveError(item.id);
      // An account change must clear all private markers, including those on other cards.
      try {
        await checkOwner(owner);
      } catch {
        setSaved(null);
        setAccountError(true);
      }
    } finally {
      inFlight.current = false;
      setPending("");
    }
  }, [owner, saved]);

  const back = () => direct ? navigate("/Lifestyle?section=good", { replace: true }) : navigate(-1);
  return (
    <div className="fw-events fw-clean fw-sheet-safe min-h-screen" style={{ ...CLEAN_BG, color: C.ink }}>
      <style>{CLEAN_CSS + CLEAN_PAGE_CSS + style}</style>
      <div className="max-w-2xl mx-auto px-4 pt-12">
        <header className="flex gap-3 items-center pb-5">
          <button type="button" className="event-action w-11 shrink-0" aria-label="Back" onClick={back}>
            <ArrowLeft size={20} aria-hidden />
          </button>
          <div>
            <Eyebrow align="left" style={{ color: "#806634", marginBottom: 3 }}>Community</Eyebrow>
            <h1 className="fw-display" ref={heading} tabIndex={-1}>Events</h1>
          </div>
        </header>
        {eventId ? (
          <Link to="/Events" replace state={{ ...state, eventsReturn: null }} className="event-action mb-4">Browse all events</Link>
        ) : (
          <section className="space-y-3" aria-label="Event filters">
            <div className="flex flex-wrap gap-2">
              {PRICE_FILTERS.map(name => (
                <button key={name} type="button" className="event-action capitalize"
                  aria-pressed={price === name} onClick={() => updateFilter("price", name)}>
                  {name.charAt(0).toUpperCase() + name.slice(1)}
                </button>
              ))}
              <button type="button" className="event-action" aria-pressed={onlineOnly}
                onClick={() => updateFilter("online", onlineOnly ? "" : "1")}>Online events only</button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <FilterChoice label="Topic" options={TAG_FILTERS} value={topic}
                onChange={value => updateFilter("topic", value)} />
              <FilterChoice label="Ticket source" options={PLATFORM_FILTERS} value={platform}
                onChange={value => updateFilter("platform", value)} />
            </div>
            <div className="flex items-center justify-between gap-2">
              {visible && <p role="status" className="text-sm" style={{ color: C.slate }}>
                {visible.length} {visible.length === 1 ? "event" : "events"} · UK and online
              </p>}
              {filtered && <button type="button" className="event-action" onClick={() => setParams({}, { replace: true, state })}>
                Clear filters
              </button>}
            </div>
          </section>
        )}
        {visible?.length > 0 && <p className="text-sm mt-3" style={{ color: C.slate }}>
          Check the organiser, price and details on the ticket site before booking.
        </p>}
        {loadError ? (
          <div role="alert" className="py-4">
            <p>We couldn’t load events.</p>
            <button type="button" className="event-action mt-2" onClick={() => setAttempt(n => n + 1)}>Try again</button>
          </div>
        ) : !visible ? (
          <p role="status" className="py-4">Opening events…</p>
        ) : visible.length === 0 ? (
          <p className="py-4">{eventId ? "This event is no longer available." :
            filtered ? "No events match these filters." : "No events listed yet."}</p>
        ) : (
          <div className="space-y-4 mt-4">
            {!owner && <p>Sign in to save events.</p>}
            {owner && !saved && !accountError && <p role="status">Checking saved events…</p>}
            {accountError && (
              <div role="alert">
                <p>We couldn’t check your saved events.</p>
                <button type="button" className="event-action mt-2" onClick={() => setAccountAttempt(n => n + 1)}>
                  Retry saved events
                </button>
              </div>
            )}
            {visible.map(item => (
              <EventCard key={item.id} item={item} saved={saved?.has(item.id)} busy={!!pending}
                pending={pending === item.id} error={saveError === item.id} onSave={handleSave} />
            ))}
          </div>
        )}
        <div ref={actions} onClickCapture={rememberDiscussion}>
          <ContentActionBar
            discuss={{ room: "lounge", seed: "Anywhere good to go lately? Sharing events worth knowing about.",
              state: { fromListing: "Events" } }}
            jess="things to do near me"
          />
        </div>
      </div>
    </div>
  );
}
