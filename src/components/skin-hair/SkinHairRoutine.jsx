import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { format, parseISO } from "date-fns";
import { Plus, X } from "lucide-react";
import { Card } from "@/components/brand/cleanKit";
import { C } from "@/components/brand/cleanTokens";
import { removeRoutine, saveRoutine, today, TrackerAccountError, validDay } from "./skinHairData";

const slots = ["morning", "evening", "both"];
const types = ["cleanser", "serum", "moisturiser", "SPF", "treatment", "eye_cream", "toner", "mask"];

function blank(skin) {
  return skin
    ? { product_name: "", product_type: "cleanser", routine_slot: "morning", notes: "" }
    : { wash_date: today(), shampoo: "", conditioner: "", treatment: "", heat_used: false,
      scalp_condition: "Normal", shedding_noted: false, notes: "" };
}

function Fields({ skin, draft, update }) {
  const bind = field => ({ value: draft[field], onChange: event => update(field, event.target.value) });
  const checkbox = field => ({ checked: draft[field], onChange: event => update(field, event.target.checked) });
  return (
    <div className="space-y-3">
      {skin ? (
        <>
          <label>Product name<input required placeholder="Product name" {...bind("product_name")} /></label>
          <div className="grid grid-cols-2 gap-3">
            <label>Product type<select {...bind("product_type")}>
              {types.map(type => <option value={type} key={type}>{type.replace(/_/g, " ")}</option>)}
            </select></label>
            <label>Routine<select {...bind("routine_slot")}>
              {slots.map(slot => <option value={slot} key={slot}>{slot}</option>)}
            </select></label>
          </div>
        </>
      ) : (
        <>
          <label>Wash date<input required type="date" max={today()} {...bind("wash_date")} /></label>
          <label>Scalp<select {...bind("scalp_condition")}>
            {["Normal", "Oily", "Dry/flaky"].map(value => <option value={value} key={value}>{value}</option>)}
          </select></label>
          <label>Shampoo<input {...bind("shampoo")} /></label>
          <label>Conditioner<input {...bind("conditioner")} /></label>
          <label>Treatment<input {...bind("treatment")} /></label>
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2"><input type="checkbox" {...checkbox("heat_used")} />Heat used</label>
            <label className="flex items-center gap-2"><input type="checkbox" {...checkbox("shedding_noted")} />Shedding noted</label>
          </div>
        </>
      )}
      <label>Notes (optional)<textarea rows={2} {...bind("notes")} /></label>
    </div>
  );
}

function RoutineRows({ items, skin, remove, busy }) {
  return (
    <div className="space-y-2">
      {items.map(item => {
        const title = skin ? item.product_name : validDay(item.wash_date) ? format(parseISO(item.wash_date), "d MMM yyyy") : "Wash day";
        const details = skin ? [item.product_type?.replace(/_/g, " ")] :
          [item.scalp_condition, item.shampoo, item.conditioner, item.treatment,
            item.heat_used && "Heat used", item.shedding_noted && "Shedding noted"];
        return (
          <div key={item.id} className="flex items-start justify-between gap-3 p-3 rounded-xl" style={{ background: C.sunk }}>
            <div className="min-w-0">
              <p className="font-semibold">{title}</p>
              <p className="text-sm" style={{ color: C.slate }}>{details.filter(Boolean).join(" · ")}</p>
              {item.notes && <p className="text-sm whitespace-pre-wrap mt-1">{item.notes}</p>}
            </div>
            <button type="button" className="shrink-0 grid place-items-center" aria-label={"Remove " + title}
              onClick={() => remove(item.id)} disabled={busy}>
              <X size={18} aria-hidden />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export default function SkinHairRoutine({ owner, mode, items, setItems, onAccountChange }) {
  const skin = mode === "skin";
  const entity = skin ? "SkinRoutine" : "HairRoutine";
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => blank(skin));
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [limit, setLimit] = useState(8);
  const opener = useRef(null);
  const fields = useRef(null);
  const request = useRef(null);
  const pending = useRef(false);
  const mounted = useRef(true);
  const restoreFocus = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (open) fields.current?.querySelector("input")?.focus();
  }, [open]);
  useLayoutEffect(() => {
    if (busy || !restoreFocus.current) return;
    restoreFocus.current = false;
    opener.current?.focus({ preventScroll: true });
  }, [busy, open]);

  const close = () => {
    restoreFocus.current = true;
    setOpen(false);
  };
  function update(key, value) {
    setDraft(previous => ({ ...previous, [key]: value }));
    setFeedback(null);
  }
  const valid = skin ? !!draft.product_name.trim() : validDay(draft.wash_date) && draft.wash_date <= today();

  async function commit(id) {
    if (pending.current || (!id && !valid)) return;
    pending.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      if (id) {
        await removeRoutine(entity, owner, id);
        if (!mounted.current) return;
        setItems(previous => previous.filter(item => item.id !== id));
        setFeedback({ text: "Removed." });
        restoreFocus.current = true;
      } else {
        const payload = skin ? { ...draft, product_name: draft.product_name.trim(), started_date: today() } : draft;
        const row = await saveRoutine(entity, owner, payload, request);
        if (!mounted.current) return;
        setItems(previous => [row, ...previous.filter(item => item.id !== row.id)]);
        setDraft(blank(skin));
        setFeedback({ text: skin ? "Product saved." : "Wash day saved." });
        close();
      }
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof TrackerAccountError) {
        onAccountChange();
        return;
      }
      if (mounted.current) setFeedback({ error: true, id,
        text: id ? "We couldn’t confirm removal." : "We couldn’t confirm this save. Your draft is still here." });
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  if (!items) return null;
  const active = skin ? items.filter(item => !item.ended_date) : items;
  const sorted = [...active].sort((a, b) =>
    String(b.started_date || b.wash_date || "").localeCompare(a.started_date || a.wash_date || ""));
  return (
    <Card style={{ padding: 16 }}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h2 className="text-lg">{skin ? "Skincare routine" : "Wash day log"}</h2>
        <button ref={opener} type="button" className="skin-action" disabled={busy} aria-expanded={open}
          onClick={() => { setFeedback(null); if (open) close(); else setOpen(true); }}>
          <Plus size={16} aria-hidden /> {skin ? "Add product" : "Log wash day"}
        </button>
      </div>
      {open && (
        <form className="space-y-3 mb-4" onSubmit={event => { event.preventDefault(); commit(); }}>
          <fieldset ref={fields} className="min-w-0" disabled={busy || !!request.current}>
            <Fields skin={skin} draft={draft} update={update} />
          </fieldset>
          <div className="flex gap-3">
            <button type="button" className="skin-action" disabled={busy} onClick={close}>Cancel</button>
            <button type="submit" className="skin-action skin-primary" disabled={busy || !valid}>
              {busy ? "Saving…" : feedback?.error && !feedback.id ? "Try again" : "Save"}
            </button>
          </div>
        </form>
      )}
      {feedback && (
        <p role={feedback.error ? "alert" : "status"} className="mb-3 text-sm">
          {feedback.text} {feedback.id && <button className="underline" disabled={busy} onClick={() => commit(feedback.id)}>Retry removal</button>}
        </p>
      )}
      {!sorted.length ? <p className="text-sm" style={{ color: C.slate }}>{skin ? "No products logged yet." : "No wash days logged yet."}</p> :
        skin ? slots.map(slot => {
          const rows = sorted.filter(item => item.routine_slot === slot);
          return rows.length ? (
            <section key={slot} className="mb-3">
              <h3 className="capitalize mb-1">{slot}</h3>
              <RoutineRows items={rows} skin remove={commit} busy={busy} />
            </section>
          ) : null;
        }) : (
          <>
            <RoutineRows items={sorted.slice(0, limit)} remove={commit} busy={busy} />
            {sorted.length > limit && <button className="underline" onClick={() => setLimit(n => n + 8)}>Show earlier wash days</button>}
          </>
        )}
    </Card>
  );
}
