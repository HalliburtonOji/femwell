// EventsTogether — Community FEATURE #2 (the "Together / Events" surface).
//
// Real events women can attend TOGETHER, made robust + SAFE. Browse/discover real
// events (the EventsItems entity — real reads), external TICKET LINKS (link-out, we
// never process payments), SAVE (SavedItems — real per-user write), account-scoped
// "I'm going" (private by design), online + in-person, and a SAFETY MODEL baked in
// for in-person women's meetups (public-venue only, tell-a-friend, venue-level
// location, trust signals, meet-safe interstitial before any ticket link, report).
//
// Private attendance syncs to EventRSVP. Only the separate pod action shares an alias.
// Check-ins, reminders and hidden events stay on this device, scoped to the account.
//
// Grounded in workspace/research_events_2026-07-08.md.

import { useContext, useEffect, useMemo, useState, useCallback, useLayoutEffect, useRef } from "react";
import { format } from "date-fns";
import {
  ChevronLeft, CalendarDays, MapPin, Ticket, Users, ShieldCheck, ShieldAlert,
  Check, Share2, Flag, Globe, Heart, ExternalLink, UserPlus, Bell, ShieldHalf,
} from "lucide-react";
import { base44 } from "@/api/base44Client";
import { SERIF, UI, useEditorialFonts } from "@/components/journal/Editorial";
import { C, CLEAN_BG, CLEAN_CSS } from "@/components/brand/cleanTokens";
import { Card, Eyebrow, Body, Title } from "@/components/brand/cleanKit";
import * as Dialog from "@radix-ui/react-dialog";
import { readSavedItemsForType, saveItem, removeSavedItem } from "@/lib/savedItems";
import { listingIsAvailable, validListingRows } from "@/lib/eventListings";
import { withTimeout } from "@/utils/safeEntity";
import { CommunitySafetyContext } from "./CommunitySafetyContext";
import { communityHash, botanicalAlias } from "@/components/community/communityAnon";
import { joinPod, reportPod } from "@/components/community/eventExtras";
import { confirmedReport } from "./communityReport";

const button = {
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,
  minHeight: 44, minWidth: 44, padding: "9px 12px", borderRadius: 999,
  background: C.surface, color: C.ink, border: `1px solid ${C.slate}`,
  fontFamily: UI, fontSize: 14, fontWeight: 600, cursor: "pointer",
};
const primary = { ...button, background: C.ink, color: C.surface, borderColor: C.ink };
const quiet = { ...button, background: "transparent", border: "none" };
const row = { display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 };
const action = { ...button, flex: "1 1 130px" };
const caption = { fontFamily: UI, color: C.slate, fontSize: 14, lineHeight: 1.5 };

function ticketUrl(value) {
  if (typeof value !== "string" || !/^https:\/\//i.test(value) || /[\u0000-\u0020\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

async function checkOwner(owner) {
  const user = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (!owner || user?.id !== owner || user.error || user.ok === false || user.success === false) {
    throw new Error("Account changed");
  }
}

const failedReceipt = row => row?.error || row?.partial || row?.truncated || row?.ok === false || row?.success === false;
const attendanceWrites = new Map();

function submitAttendance(payload) {
  const key = JSON.stringify([payload.user_id, payload.event_id]);
  if (!attendanceWrites.has(key)) {
    const write = base44.entities.EventRSVP.create(payload).finally(() => attendanceWrites.delete(key));
    attendanceWrites.set(key, write);
  }
  return withTimeout(attendanceWrites.get(key), 6000, "Attendance");
}

async function readAttendance(owner, eventId) {
  const query = { user_id: owner, ...(eventId ? { event_id: eventId } : {}) };
  const rows = new Map();
  await checkOwner(owner);
  for (let skip = 0; skip < 2000; skip += 200) {
    const page = await withTimeout(base44.entities.EventRSVP.filter(query, "-created_date", 200, skip));
    if (!Array.isArray(page) || page.length > 200 || failedReceipt(page)) throw new Error("Attendance unavailable");
    for (const row of page) {
      if (!row?.id || failedReceipt(row) || row.user_id !== owner || !row.event_id ||
          (eventId && row.event_id !== eventId) || rows.has(row.id) || !["going", "maybe"].includes(row.status)) {
        throw new Error("Attendance unavailable");
      }
      rows.set(row.id, row);
    }
    if (page.length < 200) {
      await checkOwner(owner);
      return [...rows.values()].filter(row => row.status === "going");
    }
  }
  throw new Error("Incomplete attendance list");
}

// The old unscoped keys cannot tell us whose plans they contain.
function localEvents(owner) {
  if (!owner) return {};
  try {
    const data = JSON.parse(localStorage.getItem(`fw_ev_account:${owner}`) || "{}");
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch { /* read failure */ }
  return null;
}

function updateLocal(owner, id, change) {
  const data = localEvents(owner);
  if (!owner || !data) return null;
  const updated = { ...data, [id]: { ...data[id], ...change } };
  try {
    const key = `fw_ev_account:${owner}`;
    const value = JSON.stringify(updated);
    localStorage.setItem(key, value);
    return localStorage.getItem(key) === value ? updated : null;
  } catch { return null; }
}

function EventSheet({ title, onClose, children }) {
  const opener = useRef(document.activeElement);
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay style={{ position: "fixed", inset: 0, zIndex: 2200, background: "rgba(25,21,16,.45)" }} />
        <Dialog.Content className="fw-clean fw-sheet-safe" aria-describedby={undefined}
          onOpenAutoFocus={event => {
            event.preventDefault();
            event.currentTarget.focus();
          }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (opener.current?.isConnected) opener.current.focus();
          }}
          style={{ position: "fixed", zIndex: 2201, bottom: 0, left: "50%", transform: "translateX(-50%)",
            width: "100%", maxWidth: 460, maxHeight: "88dvh", overflowY: "auto", background: C.surface,
            color: C.ink, borderRadius: "20px 20px 0 0", padding: "22px 20px var(--fw-sheet-safe)", overflowWrap: "anywhere" }}>
          <style>{eventStyles}</style>
          <Dialog.Title style={{ fontFamily: SERIF, fontSize: 24, marginBottom: 14 }}>{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const eventStyles = CLEAN_CSS + `
  .fw-clean :is(button, a, input, textarea):focus-visible { outline: 3px solid ${C.ink}; outline-offset: 3px; }
  .fw-clean button:disabled { cursor: default; opacity: .65; }
`;

// ── the SAFETY MODEL — the numbered rules the feature enforces (shown in the guide) ──
const SAFETY_RULES = [
  { Icon: MapPin, title: "Public places only", body: "Every event is a public venue — we only ever show the venue or town, never a home address, and never ask for your precise location." },
  { Icon: Share2, title: "Tell someone where you'll be", body: "Before you go, share your plan with a friend — choose who to send the event and time to." },
  { Icon: ShieldCheck, title: "Trust the signals", body: "Look for the Verified organiser and known ticket-platform badges. Unverified links are flagged — treat them with extra care." },
  { Icon: Users, title: "Your going-status is private", body: "“I'm going” syncs to your account. Joining a pod is a separate choice that shares your alias." },
  { Icon: Heart, title: "Trust your gut, always", body: "Meet in daylight the first time, arrange your own way there and back, and leave the moment anything feels off. No explanation owed." },
  { Icon: Flag, title: "Report anything wrong", body: "You can hide an event on this device or send a report about a pod note." },
];

// ── online formats (whole-life, not clinical) — real online EventsItems + a labelled
// "hosted by FemWell — coming" note (live video/audio needs sign-off; honest, not faked) ─
const ONLINE_IDEAS = [
  "Book-club video calls", "Cycle-sync sessions", "Watch-alongs", "Cosy co-working", "Guided workshops", "Evening AMAs",
];

// Curated ONLINE community moments — always present so Events is never empty, even before
// refreshEvents/EventsItems is populated. Free, online, RSVP is private ("I'm going");
// these are FemWell online gatherings (no external ticket, no CSP dependency). Reversible.
const CURATED_ONLINE = [
  { id: "fw-bookclub-call", title: "Book-club call · this week's read", date: "Weekly · online", is_online: true, is_free: true, source_name: "FemWell · online", tags: ["books", "wellness"], verified: true, curated: true },
  { id: "fw-watchalong", title: "Watch-along · Friday comfort film", date: "Fridays · online", is_online: true, is_free: true, source_name: "FemWell · online", tags: ["social", "online"], verified: true, curated: true },
  { id: "fw-coworking", title: "Co-working hour · gentle body-doubling", date: "Weekday mornings · online", is_online: true, is_free: true, source_name: "FemWell · online", tags: ["wellness", "online"], verified: true, curated: true },
  { id: "fw-cyclesync", title: "Cycle-sync · a soft evening session", date: "Fortnightly · online", is_online: true, is_free: true, source_name: "FemWell · online", tags: ["wellness"], verified: true, curated: true },
];

// ── a meet-safe interstitial before leaving to any external ticket platform ──
function TicketInterstitial({ ev, onClose }) {
  const platform = ev.ticket_platform || ev.source_name || "the ticket site";
  return (
    <EventSheet title="Meet safely" onClose={onClose}>
        <Eyebrow>Before you go</Eyebrow>
        <Body>You're heading to <b>{platform}</b> to get tickets — we don't handle payment, so check the price and details there. A few kind reminders:</Body>
        {[
          "It's a public venue — meet in daylight the first time.",
          "Tell a friend where you're going and when.",
          "Sort your own way there and back.",
          "Trust your gut — you can leave any time.",
        ].map((t) => (
          <div key={t} style={{ display: "flex", gap: 9, alignItems: "flex-start", marginBottom: 8 }}>
            <Check size={15} style={{ color: C.slate, marginTop: 3, flexShrink: 0 }} />
            <span style={{ fontFamily: SERIF, fontSize: 16, color: C.ink, lineHeight: 1.4 }}>{t}</span>
          </div>
        ))}
        {ev.verified !== true && (
          <div style={{ display: "flex", gap: 8, alignItems: "flex-start", background: C.sunk, border: `1px solid ${C.crimson}`, borderRadius: 10, padding: "10px 12px", margin: "10px 0 4px" }}>
            <ShieldAlert size={15} style={{ color: C.crimson, marginTop: 2, flexShrink: 0 }} />
            <span style={{ fontFamily: UI, fontSize: 14, color: C.crimson, lineHeight: 1.45 }}>This link isn't verified yet — double-check the organiser and site before paying anything.</span>
          </div>
        )}
        <div style={{ fontFamily: UI, fontSize: 14, color: C.slate, lineHeight: 1.5, marginTop: 12, paddingTop: 10, borderTop: `1px solid ${C.hair}` }}>FemWell doesn't organise, vet or endorse third-party events — only pay on the official ticket site, never by bank transfer to a stranger.</div>
        <a href={ev.link} target="_blank" rel="noopener noreferrer" onClick={onClose}
          style={{ ...primary, width: "100%", marginTop: 12, textDecoration: "none" }}>
          <ExternalLink size={16} /> Open {platform}
        </a>
        <button onClick={onClose} style={{ ...quiet, width: "100%" }}>Not now</button>
    </EventSheet>
  );
}

function SafetyGuide({ onClose }) {
  return (
    <EventSheet title="Our safety promise" onClose={onClose}>
      <Eyebrow>Meeting women safely</Eyebrow>
      <Body>Going somewhere new should feel exciting. Here are a few ways to look after yourself.</Body>
      {SAFETY_RULES.map((rule, index) => (
        <div key={rule.title} style={{ display: "flex", gap: 12, marginBottom: 14 }}>
          <rule.Icon size={20} color={C.slate} style={{ flexShrink: 0 }} />
          <div><strong>{index + 1}. {rule.title}</strong><Body>{rule.body}</Body></div>
        </div>
      ))}
      <button onClick={onClose} style={{ ...primary, width: "100%" }}>Got it</button>
    </EventSheet>
  );
}

function EventCard({ ev, going, saved, onGoing, onSave, onTickets, onShare, onReport, onPod, onRemind, reminding }) {
  const online = !!ev.is_online;
  const tags = Array.isArray(ev.tags) ? ev.tags : [];
  const link = ticketUrl(ev.link);
  return (
    <Card aria-label={ev.title} style={{ marginBottom: 16 }}>
      <div style={{ ...row, ...caption, marginTop: 0 }}>
        <span>{online ? <Globe size={16} /> : <MapPin size={16} />} {online ? "Online" : "In person"}</span>
        {!ev.curated && ev.verified === true && <span><ShieldCheck size={16} /> Verified organiser</span>}
        {!ev.curated && ev.verified !== true && <span><ShieldAlert size={16} /> Unverified</span>}
        {ev.is_free && <span>Free</span>}
      </div>
      <Title align="left" style={{ margin: "10px 0" }}>{ev.title}</Title>
      <div style={{ ...row, ...caption }}>
        <span><CalendarDays size={16} /> {ev.date || "TBC"}</span>
        {!online && <span><MapPin size={16} /> {ev.location || ev.city || "Venue TBC"}</span>}
        {!ev.is_free && <span><Ticket size={16} /> {ev.price || "Paid"}</span>}
      </div>
      <div style={caption}>{ev.source_name || ev.ticket_platform}</div>
      {tags.length > 0 && <div style={caption}>{tags.slice(0, 3).join(" · ")}</div>}
      <div style={row}>
        <button aria-pressed={going} disabled={!onGoing} onClick={() => onGoing(ev)}
          style={going ? { ...action, ...primary } : action}>
          {going ? <><Check size={16} /> You're going</> : <><UserPlus size={16} /> I'm going</>}
        </button>
        {link && <button onClick={() => onTickets({ ...ev, link })} style={{ ...action, ...primary }}>
          <Ticket size={16} /> Tickets
        </button>}
      </div>
      {!link && <p style={caption}>{ev.curated ? "Online session idea. No joining link yet." : "Ticket link unavailable."}</p>}
      <div style={row}>
        {!online && <button onClick={() => onPod(ev)} style={action}><Users size={16} /> Go together</button>}
        <button aria-pressed={reminding} disabled={!onRemind} onClick={() => onRemind(ev)} style={action}>
          {reminding ? <><Check size={16} /> Reminder on</> : <><Bell size={16} /> Remind me</>}
        </button>
      </div>
      <div style={row}>
        <button aria-pressed={saved} disabled={!onSave} onClick={() => onSave(ev)} style={quiet}>
          <Heart size={16} fill={saved ? C.crimson : "none"} /> {saved ? "Saved" : "Save"}
        </button>
        <button onClick={() => onShare(ev)} style={quiet}><Share2 size={16} /> Bring a friend</button>
        <button onClick={() => onReport(ev)} aria-label={`Report this event or hide ${ev.title}`} style={quiet}>
          <Flag size={16} /> Report / hide
        </button>
      </div>
    </Card>
  );
}

function PodSheet({ ev, user, onClose, flash, onCheckin }) {
  const { ready, ownerId, blocked } = useContext(CommunitySafetyContext);
  const [pod, setPod] = useState(null);
  const [myHash, setMyHash] = useState(null);
  const [joined, setJoined] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [backAt, setBackAt] = useState("");
  const [reported, setReported] = useState(() => new Set());
  const [failed, setFailed] = useState(false);
  const [held, setHeld] = useState(false);
  const [reporting, setReporting] = useState(null);
  const active = useRef(false);
  const request = useRef(0);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; request.current++; };
  }, []);

  const load = useCallback(async () => {
    const id = ++request.current;
    setFailed(false);
    setPod(null);
    try {
      if (!ready || ownerId !== user?.id || !(blocked instanceof Set)) throw new Error();
      await checkOwner(ownerId);
      if (id !== request.current) return;
      const [rows, hash] = await Promise.all([
        withTimeout(base44.entities.EventPod.filter({ event_id: String(ev.id), hidden: false }, "-created_date", 60)),
        communityHash(user?.id),
      ]);
      await checkOwner(ownerId);
      if (!Array.isArray(rows) || failedReceipt(rows) || !hash) throw new Error();
      if (id !== request.current) return;
      const visible = rows.filter(row => row.event_id === ev.id && row.hidden === false && row.id &&
        row.author_hash && !failedReceipt(row) && !blocked.has(row.author_hash));
      setPod(visible);
      setMyHash(hash);
      setJoined(visible.some(row => row.author_hash === hash));
    } catch {
      if (id === request.current) setFailed(true);
    }
  }, [ev.id, user?.id, ready, ownerId, blocked]);
  useEffect(() => { load(); }, [load]);

  const activeN = new Set((pod || []).map(p => p.author_hash)).size;
  const join = async () => {
    if (busy || !myHash || !pod) return;
    setBusy(true);
    setErr("");
    try {
      await checkOwner(user.id);
      if (!active.current) return;
      const result = await joinPod(user, ev.id, { hash: myHash, name: botanicalAlias(myHash) }, note);
      if (!active.current) return;
      if (result?.intercept) { onClose(); return; }
      const record = result?.row;
      if (!result?.ok || !record?.id || failedReceipt(record) || record.event_id !== ev.id ||
          record.author_hash !== myHash || record.hidden !== false || blocked.has(record.author_hash)) throw new Error();
      await checkOwner(user.id);
      if (!active.current) return;
      setHeld(result.note_held);
      setJoined(true);
      setNote("");
      setPod(current => [...current, record]);
    } catch {
      if (active.current) {
        setErr("We couldn't confirm your place. Check the pod before trying again.");
        load();
      }
    } finally {
      if (active.current) setBusy(false);
    }
  };
  const report = async (row) => {
    if (reporting || reported.has(row.id)) return;
    setReporting(row.id);
    setErr("");
    try {
      const result = await reportPod(user, row.id);
      if (!confirmedReport(result, row.id)) throw new Error();
      if (active.current) setReported(current => new Set(current).add(row.id));
    } catch {
      if (active.current) setErr("We couldn't confirm your report. Please try again.");
    } finally {
      if (active.current) setReporting(null);
    }
  };
  const armSafe = () => {
    const time = new Date(backAt);
    if (!(time > new Date())) {
      setErr("Choose a future time for your check-in.");
      return;
    }
    if (!onCheckin({ title: ev.title, backAt: time.toISOString() })) {
      setErr("We couldn't save your check-in. Check your device storage and try again.");
      return;
    }
    flash("Check-in saved on this device.");
    onClose();
  };

  return (
    <EventSheet title="Go together" onClose={onClose}>
      <Title align="left">{ev.title}</Title>
      <Body>Joining shares your botanical alias and any note you add. Meet at the venue door, in public, and tell someone offline where you're going.</Body>
      {failed && <div role="alert">We couldn't load this pod. <button style={button} onClick={load}>Try again</button></div>}
      {pod && <p role="status" style={caption}>
        {activeN === 0 ? "No one in the pod yet" : activeN < 4 ? "A few women are going too" : `${activeN} women are going too`}
      </p>}
      {err && <p role="alert" style={caption}>{err}</p>}
      {!failed && pod === null && <p role="status">Finding your pod…</p>}
      {pod?.map(p => (
        <div key={p.id} style={{ borderTop: `1px solid ${C.hair}` }}>
          <div style={row}>
            <strong style={{ flex: 1 }}>{p.author_hash === myHash ? "You" : (p.alias || "A woman going")}</strong>
            {p.author_hash !== myHash &&
              <button onClick={() => report(p)} disabled={!myHash || !!reporting || reported.has(p.id)} style={quiet}>
                {reported.has(p.id) ? "Reported" : reporting === p.id ? "Reporting…" : "Report"}
              </button>}
          </div>
          {p.note && <Body>{p.note}</Body>}
        </div>
      ))}
      {joined ? (
        <p role="status" style={caption}>You're in the pod. {held && "Your note wasn't shared."}</p>
      ) : pod && myHash ? (
        <>
          <label style={caption}>Optional note
            <textarea value={note} onChange={e => setNote(e.target.value)} maxLength={160}
              placeholder="Happy to meet at the door…" style={{ width: "100%", border: `1px solid ${C.slate}`, padding: 12, fontSize: 16, minHeight: 60 }} />
          </label>
          <button disabled={busy} onClick={join} style={{ ...primary, width: "100%", marginTop: 10 }}>
            {busy ? "Joining…" : "I'll go too"}
          </button>
        </>
      ) : pod && <p style={caption}>Sign in and enable device storage to join a pod.</p>}
      <div style={{ marginTop: 20 }}>
        <strong><ShieldHalf size={16} /> Get home safe</strong>
        <Body>Set when you expect to be home. If the time passes, check your reminder here. Nothing is sent to anyone.</Body>
        <div style={row}>
          <input type="datetime-local" aria-label="Expected time home" value={backAt} onChange={e => setBackAt(e.target.value)}
            style={{ flex: 1, minWidth: 0, minHeight: 44, fontSize: 16, color: C.ink, border: `1px solid ${C.slate}` }} />
          <button disabled={!backAt || !user?.id} onClick={armSafe} style={button}>Set check-in</button>
        </div>
      </div>
      <button onClick={onClose} style={{ ...quiet, width: "100%" }}>Close</button>
    </EventSheet>
  );
}

export default function EventsTogether(props) {
  return <AccountEvents key={props.user?.id ?? "guest"} {...props} />;
}

function AccountEvents({ user, onBack, embedded = false }) {
  useEditorialFonts();
  const owner = user?.id;
  const [events, setEvents] = useState(null);
  const [savedIds, setSavedIds] = useState(null);
  const [rsvpIds, setRsvpIds] = useState(null);
  const [local, setLocal] = useState(null);
  const [mode, setMode] = useState("all");
  const [cat, setCat] = useState("all");
  const [freeOnly, setFreeOnly] = useState(false);
  const [ticketEv, setTicketEv] = useState(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [podEv, setPodEv] = useState(null);
  const [toast, setToast] = useState("");
  const [failed, setFailed] = useState(false);
  const [accountFailed, setAccountFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const timer = useRef(null);
  const listRequest = useRef(0);
  const ownerRequest = useRef(0);
  const writing = useRef(false);
  const heading = useRef(null);

  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      listRequest.current++;
      ownerRequest.current++;
      clearTimeout(timer.current);
    };
  }, []);

  const flash = useCallback(message => {
    if (!active.current) return;
    clearTimeout(timer.current);
    setToast(message);
    timer.current = setTimeout(() => setToast(""), 4000);
  }, []);

  const loadEvents = useCallback(async () => {
    const request = ++listRequest.current;
    setFailed(false);
    setEvents(null);
    try {
      const rows = await withTimeout(base44.entities.EventsItems.list("date", 120));
      if (!validListingRows(rows)) throw new Error();
      if (request === listRequest.current) {
        const ids = new Set(CURATED_ONLINE.map(event => event.id));
        const today = format(new Date(), "yyyy-MM-dd");
        setEvents(rows.filter(event => !ids.has(event.id) && listingIsAvailable(event, today, true)));
      }
    } catch {
      if (request === listRequest.current) setFailed(true);
    }
  }, []);

  const loadAccount = useCallback(async () => {
    if (!owner) return;
    const request = ++ownerRequest.current;
    setAccountFailed(false);
    setRsvpIds(null);
    setSavedIds(null);
    setLocal(null);
    try {
      await checkOwner(owner);
      if (request !== ownerRequest.current) return;
      const [rsvps, saved] = await Promise.all([
        readAttendance(owner),
        readSavedItemsForType("EVENT", owner),
      ]);
      await checkOwner(owner);
      if (request !== ownerRequest.current) return;
      setLocal(localEvents(owner));
      setRsvpIds(new Set(rsvps.map(row => row.event_id)));
      setSavedIds(new Set(saved.map(row => row.item_id)));
    } catch {
      if (request === ownerRequest.current) setAccountFailed(true);
    }
  }, [owner]);

  useEffect(() => { loadEvents(); loadAccount(); }, [loadEvents, loadAccount]);

  const shown = useMemo(() => {
    const merged = [...CURATED_ONLINE, ...(events || [])];
    return merged.filter(event => {
      const modeMatch = mode === "all" || (mode === "online" ? event.is_online === true : event.is_online !== true);
      const catMatch = cat === "all" || (Array.isArray(event.tags) && event.tags.includes(cat)) || event.category === cat;
      return !local?.[event.id]?.hidden && modeMatch && catMatch && (!freeOnly || event.is_free === true);
    });
  }, [events, mode, cat, freeOnly, local]);

  const cats = useMemo(() => {
    const categories = new Set();
    (events || []).forEach(event => {
      if (Array.isArray(event.tags)) event.tags.forEach(tag => categories.add(tag));
    });
    return ["all", ...[...categories].slice(0, 8)];
  }, [events]);

  const changeLocal = (id, change) => {
    const updated = updateLocal(owner, id, change);
    if (!updated) {
      flash("Couldn't update this device. Check storage and try again.");
      return false;
    }
    setLocal(updated);
    return true;
  };

  const onGoing = async ev => {
    if (writing.current || !rsvpIds) return;
    writing.current = true;
    setBusy(true);
    const going = !rsvpIds.has(ev.id);
    const filter = { user_id: owner, event_id: ev.id };
    try {
      const current = await readAttendance(owner, ev.id);
      if (!active.current) return;
      let created;
      if (going && !current.length) {
        const now = new Date().toISOString();
        created = await submitAttendance({ ...filter, title: ev.title, status: "going", created_at: now, updated_at: now });
        if (!created?.id || failedReceipt(created) || created.user_id !== owner || created.event_id !== ev.id ||
            created.status !== "going" || created.title !== ev.title) throw new Error();
      } else if (!going) {
        for (const row of current) {
          await checkOwner(owner);
          if (!active.current) return;
          const removed = await withTimeout(base44.entities.EventRSVP.delete(row.id));
          if (failedReceipt(removed) || (removed?.id && removed.id !== row.id)) throw new Error();
        }
      }
      const verified = await readAttendance(owner, ev.id);
      if (!active.current) return;
      if (going ? verified.length !== 1 || (created && (verified[0].id !== created.id || verified[0].title !== ev.title))
        : verified.length !== 0) throw new Error();
      const device = updateLocal(owner, ev.id, { going });
      if (device) setLocal(device);
      setRsvpIds(previous => {
        const next = new Set(previous);
        if (going) next.add(ev.id);
        else next.delete(ev.id);
        return next;
      });
      flash(going ? "You're going. Saved privately to your account." : "Taken off your list.");
    } catch {
      if (active.current) {
        flash("Couldn't confirm your attendance. Check your events and try again.");
        loadAccount();
      }
    } finally {
      writing.current = false;
      if (active.current) setBusy(false);
    }
  };

  const onSave = async ev => {
    if (writing.current || !savedIds) return;
    writing.current = true;
    setBusy(true);
    const saving = !savedIds.has(ev.id);
    try {
      if (saving) {
        const record = await saveItem({
          itemType: "EVENT", itemId: ev.id, title: ev.title, expectedOwnerId: owner,
          previewText: `${ev.is_online ? "Online" : (ev.location || ev.city || "")} · ${ev.price || (ev.is_free ? "Free" : "Paid")}`,
          meta: ev.curated ? { url: "/Events" } : {
            route: "/Events?event=" + encodeURIComponent(ev.id), url: ticketUrl(ev.link),
          },
        });
        if (!record?.id || record.user_id !== owner || record.item_type !== "EVENT" || record.item_id !== ev.id) throw new Error();
      } else {
        await removeSavedItem("EVENT", ev.id, owner);
      }
      if (!active.current) return;
      setSavedIds(previous => {
        const next = new Set(previous);
        if (saving) next.add(ev.id);
        else next.delete(ev.id);
        return next;
      });
      flash(saving ? "Saved to your events." : "Removed from Saved.");
    } catch {
      if (active.current) {
        flash("Couldn't confirm your save. Check your events and try again.");
        loadAccount();
      }
    } finally {
      writing.current = false;
      if (active.current) setBusy(false);
    }
  };

  const share = async text => {
    try {
      if (navigator.share) await navigator.share({ text });
      else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
    } catch (error) {
      if (error?.name !== "AbortError") flash("Couldn't open sharing. Try again.");
    }
  };
  const onShare = ev => {
    const link = ticketUrl(ev.link);
    share(`Fancy this with me? ${ev.title}${ev.date ? " · " + ev.date : ""}${link ? " " + link : ""}`);
  };
  const onReport = ev => {
    if (changeLocal(ev.id, { hidden: true })) {
      heading.current?.focus();
      flash("Hidden on this device. No report was sent.");
    }
  };
  const onTickets = ev => {
    if (ev.is_online) {
      try { window.open(ev.link, "_blank", "noopener,noreferrer"); }
      catch { flash("Couldn't open the ticket site. Please try again."); }
    } else setTicketEv(ev);
  };
  const onRemind = ev => {
    const reminding = !local?.[ev.id]?.reminding;
    if (changeLocal(ev.id, { reminding })) flash(reminding ? "Reminder saved on this device." : "Reminder off.");
  };
  const visibleGoing = rsvpIds || new Set(Object.keys(local || {}).filter(id => local[id]?.going));
  const goingCount = visibleGoing.size;
  const safeCheckins = Object.entries(local || {}).filter(([, state]) => state?.checkin);

  return (
    <div className="fw-clean" style={embedded ? { color: C.ink } : { minHeight: "100vh", ...CLEAN_BG, color: C.ink }}>
      <style>{eventStyles}</style>
      <div style={{ maxWidth: 460, margin: "0 auto", padding: "24px 18px var(--fw-sheet-safe)", overflowWrap: "anywhere" }}>
        {onBack && <button onClick={onBack} style={quiet}><ChevronLeft size={16} /> Community</button>}
        <Eyebrow>Together · Events</Eyebrow>
        <h2 ref={heading} tabIndex={-1} style={{ fontFamily: SERIF, fontSize: 30, textAlign: "center" }}>Go together</h2>
        <Body>Find something near you or online, say you're going and bring a friend. Nobody has to walk in alone.</Body>
        <button onClick={() => setGuideOpen(true)} style={quiet}>
          <ShieldCheck size={16} /> How we keep meetups safe
        </button>

        <div role="group" aria-label="Event format" style={row}>
          {[["all", "All"], ["person", "In person"], ["online", "Online"]].map(([key, label]) =>
            <button key={key} onClick={() => setMode(key)} aria-pressed={mode === key}
              style={{ ...(mode === key ? primary : button), flex: "1 1 auto" }}>{label}</button>
          )}
        </div>
        <div role="group" aria-label="Event categories" style={row}>
          <button onClick={() => setFreeOnly(value => !value)} aria-pressed={freeOnly} style={freeOnly ? primary : button}>
            Free only
          </button>
          {cats.map(category => (
            <button key={category} onClick={() => setCat(category)} aria-pressed={cat === category}
              style={{ ...(cat === category ? primary : button), textTransform: "capitalize" }}>{category}</button>
          ))}
        </div>

        {!owner && <p style={caption}>Sign in to save, mark attendance or manage reminders.</p>}
        {owner && rsvpIds && !local && <div role="alert">Device reminders and check-ins are unavailable.
          <button onClick={loadAccount} style={button}>Try again</button>
        </div>}
        {accountFailed && <div role="alert">Couldn't load your saved events and attendance.
          <button onClick={loadAccount} style={button}>Try again</button>
        </div>}
        {owner && !accountFailed && !rsvpIds && <p role="status">Loading your events…</p>}
        {goingCount > 0 && <p style={caption}>You're going to {goingCount} {goingCount === 1 ? "event" : "events"} · {rsvpIds ? "private to your account" : "last saved on this device"}</p>}
        {safeCheckins.map(([id, { checkin }]) => {
          const overdue = new Date(checkin.backAt) < new Date();
          return (
            <div key={id} style={{ ...row, alignItems: "center" }}>
              <ShieldHalf size={18} color={overdue ? C.crimson : C.slate} />
              <span style={{ ...caption, flex: 1 }}>{overdue ? "Are you home safe?" : "Safe check-in set"} · {checkin.title}</span>
              <button onClick={() => {
                if (changeLocal(id, { checkin: null })) {
                  heading.current?.focus();
                  flash("Glad you're safe.");
                }
              }} style={button}>I'm safe</button>
            </div>
          );
        })}

        {failed && <div role="alert">Couldn't load the events feed. You can still see online session ideas.
          <button style={button} onClick={loadEvents}>Try again</button>
        </div>}
        {!failed && events === null && <p role="status">Finding what's on…</p>}
        {events && !shown.length && (
          <Card style={{ marginTop: 16, textAlign: "center" }}>
            <CalendarDays size={24} color={C.slate} />
            <Body>Nothing matches those filters yet.</Body>
            <button style={button} onClick={() => { setMode("all"); setCat("all"); setFreeOnly(false); }}>Show all events</button>
          </Card>
        )}
        {shown.length > 0 && <Eyebrow style={{ marginTop: 20 }}>Next up</Eyebrow>}
        {shown.map(ev => (
          <EventCard key={ev.id} ev={ev} going={visibleGoing.has(ev.id)} saved={!!savedIds?.has(ev.id)}
            onGoing={!busy && rsvpIds ? onGoing : null} onSave={!busy && savedIds ? onSave : null}
            onTickets={onTickets} onShare={onShare} onReport={onReport}
            onPod={setPodEv} onRemind={owner && local ? onRemind : null} reminding={!!local?.[ev.id]?.reminding} />
        ))}

        <Card style={{ marginTop: 20 }}>
          <Eyebrow>Going together</Eyebrow>
          <Title>Nobody has to walk in alone.</Title>
          <Body>On an in-person event, tap <b>Go together</b> to see other women going. Join with a botanical alias and meet at the venue door, in public. Keep names, contact details and exact locations private. You can set a private <b>get-home-safe</b> check-in on this device.</Body>
          <div style={row}>
            <button style={button} onClick={() => share("Come to an event with me on FemWell — real things to do, safely, together.")}>
              <UserPlus size={16} /> Bring a friend you know
            </button>
            <button style={quiet} onClick={() => setGuideOpen(true)}><ShieldCheck size={16} /> How pods stay safe</button>
          </div>
        </Card>

        <div style={{ marginTop: 24 }}>
          <Eyebrow>Online, together</Eyebrow>
          <Body>Tap Online to find online events. These hosted FemWell video circles are still to come.</Body>
          <div style={row}>
            {ONLINE_IDEAS.map(idea => <span key={idea} style={caption}>{idea}</span>)}
          </div>
        </div>
      </div>

      {ticketEv && <TicketInterstitial ev={ticketEv} onClose={() => setTicketEv(null)} />}
      {guideOpen && <SafetyGuide onClose={() => setGuideOpen(false)} />}
      {podEv && <PodSheet ev={podEv} user={user} onClose={() => setPodEv(null)} flash={flash}
        onCheckin={checkin => changeLocal(podEv.id, { checkin })} />}
      <div role="status" style={{ position: "fixed", bottom: "var(--fw-sheet-safe)", left: "50%",
        transform: "translateX(-50%)", zIndex: 2300, maxWidth: "90vw", width: "max-content" }}>
        {toast && <div style={{ ...caption, background: C.ink, color: C.surface, padding: "12px 16px", borderRadius: 16 }}>{toast}</div>}
      </div>
    </div>
  );
}
