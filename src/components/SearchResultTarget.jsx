import { useEffect, useRef, useState } from "react";
import { Link, useInRouterContext, useLocation, useNavigate } from "react-router-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, Activity, ListChecks, Utensils } from "lucide-react";
import { format, isValid, parseISO } from "date-fns";
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { lifestyleReturnLink } from "@/lib/lifestyleReturns";

const sources = {
  symptoms: { entity: "SymptomLogs", field: "date", label: "Symptom", Icon: Activity },
  tasks: { entity: "PersonalTasks", field: "date", label: "Task", Icon: ListChecks },
  meals: { entity: "MealLog", field: "day_key", label: "Meal", Icon: Utensils },
};

function calendarDate(value) {
  if (typeof value !== "string") return null;
  const day = value.split("T")[0];
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && isValid(parseISO(day)) ? day : null;
}

// Results identify a single record. A recent list, day index or title match
// cannot establish that this is the entry the user chose.
async function readResult(kind, id, date, owner) {
  const source = sources[kind];
  const day = calendarDate(date);
  if (typeof id !== "string" || !id.trim() || (date && !day)) return { status: "missing" };
  const account = await withTimeout(base44.auth.me(), 3500, "Account");
  if (!account?.id || (owner.current && account.id !== owner.current)) return { status: "account" };
  owner.current = account.id;
  const rows = await withTimeout(base44.entities[source.entity].filter({
    user_id: account.id, id,
  }, "-created_date", 2), 5000, source.label);
  const confirmed = await withTimeout(base44.auth.me({ fresh: true }), 3500, "Account");
  if (confirmed?.id !== account.id) return { status: "account" };
  if (!Array.isArray(rows)) throw new Error("Record unavailable");
  const row = rows[0];
  const recordedDay = calendarDate(row?.[source.field] || row?.created_date);
  if (rows.length !== 1 || row?.id !== id || row.user_id !== account.id || (day && day !== recordedDay)) {
    return { status: "missing" };
  }
  return { status: "ready", row, day: recordedDay };
}

const text = value => typeof value === "string" ? value.trim() : "";
const sentence = value => value.charAt(0).toUpperCase() + value.slice(1);
const severityLabels = ["", "Mild", "Moderate", "Significant", "Severe", "Extreme"];

function RecordBody({ kind, row }) {
  const details = [];
  let title;
  if (kind === "symptoms") {
    title = sentence(text(row.symptom_type) || text(row.symptom_name)) || "Symptom";
    if (Number.isFinite(row.severity)) details.push(["Severity", severityLabels[row.severity] || row.severity]);
    if (Number.isFinite(row.duration_minutes)) details.push(["Duration", `${row.duration_minutes} min`]);
  } else if (kind === "tasks") {
    title = text(row.title) || "Task";
    if (text(row.time)) details.push(["Time", row.time]);
    if (text(row.category)) details.push(["Category", sentence(row.category)]);
    if (typeof row.completed === "boolean") details.push(["Status", row.completed ? "Completed" : "Open"]);
  } else {
    title = text(row.raw_text) || text(row.description) || "Meal";
    if (text(row.meal_type)) details.push(["Meal", sentence(row.meal_type)]);
    if (text(row.logged_at) && isValid(parseISO(row.logged_at))) {
      details.push(["Logged", format(parseISO(row.logged_at), "HH:mm")]);
    }
    if (text(row.portion_size)) details.push(["Portion", sentence(row.portion_size)]);
  }
  const source = lifestyleReturnLink(row);
  return (
    <article style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
      <h2 style={{ fontSize: 24, margin: "0 0 16px", lineHeight: 1.3 }}>{title}</h2>
      {details.length > 0 && <dl style={{ margin: 0 }}>
        {details.map(([label, value]) => <div key={label} style={{
          display: "flex", gap: 12, justifyContent: "space-between", padding: "10px 0",
          borderTop: `1px solid ${C.hair}`,
        }}>
          <dt style={{ color: C.slate }}>{label}</dt>
          <dd style={{ margin: 0, textAlign: "right" }}>{value}</dd>
        </div>)}
      </dl>}
      {text(row.notes) && <div style={{ padding: 14, background: C.sunk, borderRadius: 14, marginTop: 12 }}>
        <h3 style={{ margin: "0 0 6px", fontSize: 16 }}>Notes</h3>
        <p style={{ margin: 0, lineHeight: 1.5 }}>{row.notes}</p>
      </div>}
      {source && <Link style={{ display: "inline-flex", alignItems: "center", minHeight: 44, color: C.ink }}
        to={source.href}>{source.label}</Link>}
    </article>
  );
}

function ResultSheet({ result }) {
  const { kind, id, date } = result;
  const { label, Icon } = sources[kind];
  const navigate = useNavigate();
  const owner = useRef(null);
  const [state, setState] = useState({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const close = () => navigate(-1);
  useEffect(() => {
    let active = true;
    setState({ status: "loading" });
    readResult(kind, id, date, owner).then(value => {
      if (active) setState(value);
    }).catch(() => {
      if (active) setState({ status: "error" });
    });
    return () => { active = false; };
  }, [kind, id, date, attempt]);

  return (
    <div style={{ ...CLEAN_BG, minHeight: "100dvh" }}>
      <Dialog.Root open onOpenChange={open => { if (!open) close(); }}>
        <Dialog.Portal>
          <Dialog.Overlay style={{ position: "fixed", inset: 0, background: "rgba(25,21,16,.24)", zIndex: 9990 }} />
          <Dialog.Content className="fw-clean" aria-describedby={undefined} style={{
            position: "fixed", zIndex: 9991, inset: "auto 0 0", margin: "auto",
            maxWidth: 480, maxHeight: "88dvh", overflowY: "auto", overscrollBehavior: "contain",
            borderRadius: "24px 24px 0 0", background: C.surface, boxShadow: CLEAN_SHADOW,
            padding: "20px 20px max(28px, env(safe-area-inset-bottom))", color: C.ink,
            fontFamily: "system-ui, sans-serif", fontSize: 16,
          }}>
            <style>{CLEAN_CSS}</style>
            <button onClick={close} style={{
              display: "inline-flex", alignItems: "center", gap: 8, minHeight: 44,
              background: "transparent", border: 0, color: C.ink, cursor: "pointer",
            }}><ArrowLeft size={18} aria-hidden="true" /> Back to search</button>
            <Dialog.Title style={{ fontSize: 18, display: "flex", gap: 8, alignItems: "center", margin: "16px 0 6px" }}>
              <Icon size={18} aria-hidden="true" /> {label} details
            </Dialog.Title>
            {state.status === "loading" && <p role="status">Opening this {label.toLowerCase()}…</p>}
            {state.status === "account" && <p role="alert">Your account couldn’t be confirmed. Return to search.</p>}
            {state.status === "missing" && <p role="alert">This {label.toLowerCase()} isn’t available in your account.</p>}
            {state.status === "error" && <p role="alert">
              This {label.toLowerCase()} couldn’t load. <button style={{ minHeight: 44 }} onClick={() => setAttempt(value => value + 1)}>Try again</button>
            </p>}
            {state.status === "ready" && <>
              {state.day && <p style={{ margin: "0 0 14px", color: C.slate }}>{format(parseISO(state.day), "d MMMM yyyy")}</p>}
              <RecordBody kind={kind} row={state.row} />
            </>}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

function RoutedTarget({ kind, children }) {
  const { key, state } = useLocation();
  const result = state?.searchResult;
  return result?.kind === kind ? <ResultSheet key={key} result={result} /> : children;
}

// Preserve standalone previews and avoid mounting unrelated data loaders when
// a user only wants to read the item they just picked in Search.
export default function SearchResultTarget({ kind, children }) {
  const routed = useInRouterContext();
  return routed ? <RoutedTarget kind={kind}>{children}</RoutedTarget> : children;
}
