// Today calendar uses the Planner's stored rows and the universal logger.
import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, Plus, X, Check, Trash2, Footprints, Pill, CalendarClock, ListChecks, Stethoscope, CalendarDays, Utensils } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { openLogger } from "@/components/UniversalLogger";
import { phaseForDay } from "@/hooks/useCycleDay";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_SHADOW, PHASE_CLEAN } from "@/components/brand/cleanTokens";
import { plannerBlockPatch, plannerItemToBlock } from "@/components/planner-v2/plannerItems";
import { withTimeout } from "@/utils/safeEntity";

const TYPES = { habit: Footprints, task: ListChecks, med: Pill, event: CalendarClock };
const tones = { habit: PHASE_CLEAN.follicular, task: PHASE_CLEAN.luteal, med: C.crimson, event: C.gold };
const hours = Array.from({ length: 18 }, (_, i) => i + 6);
const readLimit = 200;
const cap = value => value.charAt(0).toUpperCase() + value.slice(1);
const toISO = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const hourText = hour => `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`;
const hourTime = hour => `${String(hour).padStart(2, "0")}:00`;

function logForDay(type, dateISO, hour) {
  openLogger(type, { date: dateISO, scope: "today-calendar", ...(hour == null ? {} : { time: hourTime(hour) }) });
}

function phaseForDateISO(cycle, dateISO) {
  if (!cycle?.cycleDay) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(dateISO + "T00:00:00");
  const diff = Math.round((target - today) / 86400000);
  const len = cycle.cycleLen || 28;
  const day = (((cycle.cycleDay - 1 + diff) % len) + len) % len + 1;
  return phaseForDay(day, cycle.periodLen || 5, len);
}

async function assertOwner(userId) {
  if (!userId || (await withTimeout(base44.auth.me(), 3500, "Account check"))?.id !== userId) {
    throw new Error("Account unavailable");
  }
}

async function readRows(userId, date, id) {
  await assertOwner(userId);
  const query = { user_id: userId, date, ...(id ? { id } : {}) };
  const rows = await withTimeout(
    base44.entities.PlannerItems.filter(query, "-created_date", id ? 2 : readLimit),
    5000, "Schedule read",
  );
  await assertOwner(userId);
  if (!Array.isArray(rows) || (id && rows.length > 1) || rows.some(row =>
    !row?.id || row.user_id !== userId || row.date !== date || (id && row.id !== id)
  )) throw new Error("Unexpected schedule response");
  return rows;
}

// Keep unrelated fields and unrecognised legacy values intact. The existing
// Planner adapter encodes type and duration in notes for the current schema.
function changesFor(block, draft) {
  const patch = {};
  if (draft.title !== block.title) patch.title = draft.title.trim();
  if (draft.hour !== block.hour) patch.time = hourTime(draft.hour);
  if (draft.done !== block.done) patch.is_completed = draft.done;
  if (draft.type !== block.type || draft.duration !== block.duration) {
    const encoded = plannerBlockPatch(draft);
    patch.notes = encoded.notes;
    if (draft.type !== block.type) patch.category = encoded.category;
    if (draft.duration !== block.duration && block._raw.duration_minutes != null) {
      patch.duration_minutes = draft.duration;
    }
  }
  return patch;
}

const checkedFields = ["title", "time", "start_time", "category", "duration_minutes", "notes", "is_completed", "source", "ref", "repeat"];
function matches(row, expected) {
  return !!row && checkedFields.every(field => row[field] === expected[field]);
}

async function persistBlock(block, draft, stillOpen, attemptedDelete) {
  const original = block._raw;
  const { user_id: userId, date, id } = original;
  const patch = draft && changesFor(block, draft);
  const [current] = await readRows(userId, date, id);
  // If a previous write reached the server but its response was lost, a
  // retry can confirm the requested result without repeating the mutation.
  if (!draft && !current && attemptedDelete.current) return null;
  if (draft && matches(current, { ...original, ...patch })) return plannerItemToBlock(current);
  if (!matches(current, original) || current.updated_date !== original.updated_date ||
      current.updated_at !== original.updated_at) {
    throw new Error("This plan changed. Close the editor and reload the day before trying again.");
  }
  if (!stillOpen()) throw new Error("Editor closed");
  if (!draft) attemptedDelete.current = true;
  const write = draft ? base44.entities.PlannerItems.update(id, patch) : base44.entities.PlannerItems.delete(id);
  await withTimeout(write, 6000, "Schedule update");
  const [confirmed] = await readRows(userId, date, id);
  if (!draft && !confirmed) return null;
  if (draft && matches(confirmed, { ...original, ...patch })) return plannerItemToBlock(confirmed);
  throw new Error("The change couldn’t be confirmed. Try again.");
}

// The calendar owns the outer modal. Radix keeps focus within each inner
// layer and restores the selected day or block on the way back.
function DayDialog({ title, onClose, children, fullPage = false, busy = false }) {
  const opener = useRef(document.activeElement);
  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <Dialog.Portal>
      {!fullPage && <Dialog.Overlay style={backdrop} />}
      <Dialog.Content className="fw-clean" aria-describedby={undefined}
        style={fullPage ? overlayShell : modalCard}
        onCloseAutoFocus={event => {
          event.preventDefault();
          if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
        }}>
        <style>{CLEAN_CSS}</style>
        <Dialog.Title className="sr-only">{title}</Dialog.Title>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

export function PlannerDayView({ dateISO, userId, returnTarget, onClose }) {
  return <DaySchedule key={`${userId || ""}:${dateISO}`} dateISO={dateISO} userId={userId} returnTarget={returnTarget} onClose={onClose} />;
}

function DaySchedule({ dateISO, userId, returnTarget, onClose }) {
  const [blocks, setBlocks] = useState(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [blockEdit, setBlockEdit] = useState(null);
  const schedule = useRef(null);
  const restoredFocus = useRef(false);
  const dateObj = new Date(dateISO + "T00:00:00");
  const now = new Date();
  const isToday = dateISO === toISO(now);
  useEffect(() => {
    let alive = true;
    readRows(userId, dateISO).then(rows => {
      if (alive) setBlocks(rows.map(plannerItemToBlock));
    }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [userId, dateISO, revision]);

  useEffect(() => {
    if (!blocks || !returnTarget || restoredFocus.current) return;
    const { blockId, hour } = returnTarget;
    restoredFocus.current = true;
    const root = schedule.current;
    const block = blockId && [...root.querySelectorAll("[data-planner-block]")]
      .find(button => button.dataset.plannerBlock === String(blockId));
    const slot = Number.isInteger(hour) && root.querySelector(`[data-planner-hour="${hour}"]`);
    const target = block || slot || root.querySelector('[aria-label="Add to this day"]');
    target?.focus();
  }, [blocks, returnTarget]);

  const retry = () => {
    setFailed(false);
    setRevision(value => value + 1);
  };
  const add = hour => logForDay("event", dateISO, hour);
  const editBlock = blocks?.find(block => block.id === blockEdit);
  const saved = next => {
    setBlocks(previous => previous.flatMap(block => block.id !== blockEdit ? [block] : next ? [next] : []));
    setBlockEdit(null);
  };

  return <DayDialog title="Day schedule" onClose={onClose} fullPage>
    <div ref={schedule}>
      <div style={overlayHead}>
        <button type="button" onClick={onClose} style={closeButton} aria-label="Back"><ArrowLeft size={18} /></button>
        <div style={{ flex: 1 }}>
          <span style={kicker}>{dateObj.toLocaleDateString("en-GB", { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</span>
          <h2 style={heading}>{isToday ? "Today, hour by hour" : "Plan this day, hour by hour"}</h2>
        </div>
        <button type="button" onClick={() => add()} style={closeButton} aria-label="Add to this day"><Plus size={18} /></button>
      </div>
      <div className="fw-sheet-safe" style={{ padding: "0 16px" }}>
        {failed ? <div role="alert">
          <p>{userId ? "We couldn’t load this day’s plans." : "Sign in to see your plans."}</p>
          <button type="button" style={secondary} onClick={retry}>Try again</button>
        </div> : !blocks ? <p role="status">Loading this day’s plans…</p> : <>
          <p style={{ color: C.slate }}>Tap a block to edit. Tap a free hour to add.</p>
          {blocks.length === readLimit && <p role="status">Showing the latest {readLimit} plans. Check Planner for the full day.</p>}
          {[...new Set([...hours, ...blocks.map(block => block.hour)])].sort((a, b) => a - b).map(hour =>
            <ScheduleHour key={hour} hour={hour} blocks={blocks.filter(block => block.hour === hour)}
              isCurrent={isToday && hour === now.getHours()} currentMinute={now.getMinutes()}
              onBlockTap={setBlockEdit} onAdd={add} />
          )}
        </>}
      </div>
    </div>
    {editBlock && <BlockEditSheet block={editBlock} onClose={() => setBlockEdit(null)} onSaved={saved} />}
  </DayDialog>;
}

function ScheduleHour({ hour, blocks, isCurrent, currentMinute, onBlockTap, onAdd }) {
  const label = hourText(hour);
  return <div style={{ display: "grid", gridTemplateColumns: "54px 6px minmax(0, 1fr)", gap: 8, padding: "4px 0" }}>
    <span style={{ fontSize: 13, color: C.slate, fontWeight: 600, paddingTop: 12 }}>{label}</span>
    <div style={{ position: "relative", background: C.goldHair, borderRadius: 8 }}>
      {isCurrent && <span aria-label="Now" style={{ position: "absolute", left: -2, top: `${currentMinute / 60 * 100}%`, width: 10, height: 10, borderRadius: "50%", background: C.crimson }} />}
    </div>
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {!blocks.length && <button type="button" data-planner-hour={hour} aria-label={`Add at ${label}`} onClick={() => onAdd(hour)} style={secondary}><Plus size={16} /> Add</button>}
      {blocks.map(block => {
        const Icon = TYPES[block.type];
        const time = String(block._raw.time || block._raw.start_time || "").slice(0, 5);
        return <button type="button" key={block.id} data-planner-block={block.id} onClick={() => onBlockTap(block.id)}
          style={{ ...secondary, textAlign: "left", minHeight: Math.max(44, 28 + Math.min(60, block.duration) / 2) }}>
          <Icon size={18} color={tones[block.type]} aria-hidden="true" />
          <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
            {block.title} {block.done && <><Check size={16} /><span className="sr-only">Done</span></>}
            <span style={{ display: "block", color: C.slate, fontSize: 13 }}>{time && `${time} · `}{block.duration} min · {cap(block.type)}</span>
          </span>
          {block.anchor && <span>Anchor</span>}
        </button>;
      })}
    </div>
  </div>;
}

function BlockEditSheet({ block, onClose, onSaved }) {
  const [draft, setDraft] = useState(block);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  const pending = useRef(false);
  const attemptedDelete = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const change = (field, value) => setDraft(previous => ({ ...previous, [field]: value }));
  const submit = async next => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await persistBlock(block, next, () => mounted.current, attemptedDelete);
      if (mounted.current) onSaved(result);
    } catch (error) {
      if (mounted.current) {
        setError(error?.message?.startsWith("This plan changed") ? error.message :
          next ? "We couldn’t confirm your changes. Your draft is still here. Try again." :
            "We couldn’t confirm removal. Check the plan or try again.");
      }
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const durations = [...new Set([5, 15, 30, 45, 60, 90, 120, block.duration])].sort((a, b) => a - b);
  const availableHours = [...new Set([...hours, block.hour])].sort((a, b) => a - b);
  return <DayDialog title="Edit planned block" busy={busy} onClose={onClose}>
    <div style={modalHead}>
      <span style={kicker}>Edit block</span>
      <button type="button" onClick={onClose} disabled={busy} style={closeButton} aria-label="Close"><X size={18} /></button>
    </div>
    <h3 style={{ ...heading, overflowWrap: "anywhere" }}>{block.title}</h3>
    <fieldset disabled={busy} style={{ minWidth: 0, padding: 0, border: 0, margin: 0 }}>
      <label style={{ display: "block", marginBottom: 14 }}>
        <span style={label}>Title</span>
        <input type="text" value={draft.title} onChange={event => change("title", event.target.value)} style={input} />
      </label>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8, marginBottom: 14 }}>
        <label><span style={label}>Hour</span>
          <select value={draft.hour} onChange={event => change("hour", Number(event.target.value))} style={input}>
            {availableHours.map(hour => {
              const value = String(block._raw.time || block._raw.start_time || "");
              const minute = hour === block.hour && /^\d{1,2}:\d{2}/.test(value) ? value.split(":")[1].slice(0, 2) : "00";
              return <option key={hour} value={hour}>{hour % 12 || 12}:{minute} {hour < 12 ? "AM" : "PM"}</option>;
            })}
          </select>
        </label>
        <label><span style={label}>Duration (min)</span>
          <select value={draft.duration} onChange={event => change("duration", Number(event.target.value))} style={input}>
            {durations.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
      </div>
      <span style={label}>Type</span>
      <div style={actions}>
        {Object.keys(TYPES).map(type => <button key={type} type="button" aria-pressed={draft.type === type}
          onClick={() => change("type", type)} style={draft.type === type ? primary : secondary}>{cap(type)}</button>)}
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 44 }}>
        <input type="checkbox" checked={draft.done} onChange={event => change("done", event.target.checked)} /> Done
      </label>
      <div style={actions}>
        <button type="button" onClick={() => submit(null)} style={{ ...secondary, color: C.crimson }}><Trash2 size={16} /> Delete</button>
        <button type="button" onClick={onClose} style={secondary}>Cancel</button>
        <button type="button" onClick={() => submit(draft)} disabled={!draft.title.trim()} style={primary}>Save</button>
      </div>
    </fieldset>
    {busy && <p role="status">Checking your plan…</p>}
    {error && <p role="alert" style={{ color: C.crimson }}>{error}</p>}
  </DayDialog>;
}

export function DayActionsSheet({ dateISO, cycle, onPlanDay, onClose }) {
  const date = new Date(dateISO + "T00:00:00");
  const phase = phaseForDateISO(cycle, dateISO);
  const phaseHint = {
    menstrual: "Inner winter. Slow, soft, restorative.",
    follicular: "Inner spring. Curious, building, fresh.",
    ovulatory: "Peak energy window. Visibility, bold asks, creative output.",
    luteal: "Inner autumn. Reflective, narrowing, finishing.",
  }[phase];
  return <DayDialog title="Day actions" onClose={onClose}>
    <div style={modalHead}>
      <button type="button" style={closeButton} aria-label="Back to calendar" onClick={onClose}><ArrowLeft size={18} /></button>
      <span>{date.toLocaleDateString("en-GB", { month: "long", day: "numeric", year: "numeric" })}</span>
    </div>
    <h3 style={heading}>{phase ? `${cap(phase)} · the day` : "This day"}</h3>
    {phase && <div style={{ padding: 16, background: C.surface, borderRadius: 14, marginBottom: 18 }}>
      <span style={kicker}>Phase</span>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ width: 10, height: 10, borderRadius: 10, background: PHASE_CLEAN[phase] }} />
        {cap(phase)}
      </div>
      <p>{phaseHint}</p>
    </div>}
    <span style={kicker}>Do for this day</span>
    <button type="button" onClick={onPlanDay} style={{ ...primary, width: "100%", margin: "12px 0" }}>
      <CalendarDays size={16} /> Plan this day, hour by hour
    </button>
    <div style={actions}>
      <button type="button" data-day-action="event" onClick={() => logForDay("event", dateISO)} style={secondary}>Add to plan</button>
      <button type="button" data-day-action="meal" onClick={() => logForDay("meal", dateISO)} style={secondary}><Utensils size={15} /> Log a meal</button>
      {dateISO <= toISO(new Date()) && <button type="button" data-day-action="symptom" onClick={() => logForDay("symptom", dateISO)} style={secondary}>
        <Stethoscope size={15} /> Log a symptom
      </button>}
    </div>
  </DayDialog>;
}

const backdrop = { position: "fixed", inset: 0, background: "rgba(25,21,16,.38)", zIndex: 9991 };
const overlayShell = { ...CLEAN_BG, position: "fixed", inset: 0, zIndex: 9990, overflowY: "auto", overscrollBehavior: "contain", color: C.ink };
const overlayHead = { position: "sticky", top: 0, zIndex: 1, display: "flex", alignItems: "center", gap: 10, padding: "max(14px, env(safe-area-inset-top)) 16px 14px", background: C.ground, borderBottom: `1px solid ${C.hair}` };
const modalCard = { ...CLEAN_BG, position: "fixed", bottom: 0, left: "50%", transform: "translateX(-50%)", zIndex: 9992, width: "100%", maxWidth: 520, maxHeight: "92dvh", overflowY: "auto", overscrollBehavior: "contain", borderRadius: "22px 22px 0 0", padding: "18px 20px var(--fw-sheet-safe)", boxShadow: CLEAN_SHADOW, color: C.ink };
const modalHead = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 12 };
const heading = { fontSize: 24, fontWeight: 600, lineHeight: 1.25, margin: "4px 0 14px" };
const kicker = { fontSize: 12, fontWeight: 700, color: C.slate, letterSpacing: ".1em", textTransform: "uppercase" };
const label = { display: "block", fontSize: 13, color: C.slate, fontWeight: 600, marginBottom: 6 };
const input = { width: "100%", minHeight: 44, borderRadius: 12, padding: "8px 10px", border: `1px solid ${C.hair}`, background: C.surface, color: C.ink, fontSize: 16 };
const actions = { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" };
const secondary = { display: "inline-flex", alignItems: "center", gap: 8, padding: "10px 12px", minHeight: 44, background: C.surface, color: C.ink, border: `1px solid ${C.hair}`, borderRadius: 14, fontSize: 14, fontWeight: 600, cursor: "pointer" };
const primary = { ...secondary, justifyContent: "center", background: C.ink, color: C.surface };
const closeButton = { ...secondary, justifyContent: "center", width: 44, height: 44, padding: 0, flexShrink: 0, borderRadius: "50%" };
