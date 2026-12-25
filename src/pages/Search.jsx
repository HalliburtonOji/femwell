import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, BookOpen, ListChecks, Search as SearchIcon, Stethoscope, Utensils } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { withTimeout } from "@/utils/safeEntity";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_PAGE_CSS } from "@/components/brand/cleanTokens";
import { Card, Eyebrow, Meta } from "@/components/brand/cleanKit";
import { UI } from "@/components/journal/Editorial";

const SOURCES = {
  journal: {
    label: "Journal", Icon: BookOpen, route: "/Journal", entity: "JournalEntries",
    date: "session_date", fields: ["text", "content", "prompt"], fallback: "Journal entry",
  },
  symptoms: {
    label: "Symptoms", Icon: Stethoscope, route: "/Track", entity: "SymptomLogs",
    date: "date", fields: ["symptom_type", "symptom_name", "notes"], fallback: "Symptom",
  },
  meals: {
    label: "Meals", Icon: Utensils, route: "/Nutrition", entity: "MealLog",
    date: "day_key", fields: ["raw_text", "description", "meal_type"], fallback: "Meal",
  },
  tasks: {
    label: "Tasks", Icon: ListChecks, route: "/Planner", entity: "PersonalTasks",
    date: "date", fields: ["title", "notes"], fallback: "Task",
  },
};
const ROW_LIMIT = 400;
const MATCH_LIMIT = 20;

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).split("T")[0];
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function excerpt(text, max = 140) {
  const t = String(text).trim().replace(/\s+/g, " ");
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

// The four bounded reads belong to the current account and search session.
// Typing filters their latest results locally, including rows that arrive late.
function useSearchRows(owner, active) {
  const [slices, setSlices] = useState({});
  const [accountError, setAccountError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retrySource = useRef(null);

  useEffect(() => {
    setSlices({});
    setAccountError(false);
    if (!owner || !active) return;

    let cancelled = false;
    async function read(kind) {
      const { entity, date } = SOURCES[kind];
      try {
        const rows = await withTimeout(base44.entities[entity].filter(
          { user_id: owner }, "-" + date, ROW_LIMIT,
        ));
        if (!Array.isArray(rows)) throw new Error("Invalid search response");
        return [kind, rows.filter(row => row?.id && row.user_id === owner)];
      } catch {
        return [kind, null];
      }
    }

    async function verifyOwner() {
      const account = await withTimeout(base44.auth.me({ fresh: true }));
      if (account?.id !== owner) throw new Error("Account changed");
    }

    async function load(kind) {
      if (kind) setSlices(previous => ({ ...previous, [kind]: undefined }));
      try {
        await verifyOwner();
        if (cancelled) return;
        const batch = kind ? [kind] : Object.keys(SOURCES);
        const rows = await Promise.all(batch.map(read));
        if (cancelled) return;
        // Verify the session once for the entire batch before showing any rows.
        await verifyOwner();
        if (!cancelled) setSlices(previous => ({ ...previous, ...Object.fromEntries(rows) }));
      } catch {
        if (!cancelled) {
          cancelled = true;
          setSlices({});
          setAccountError(true);
        }
      }
    }

    retrySource.current = load;
    load();
    return () => {
      cancelled = true;
      retrySource.current = null;
    };
  }, [owner, active, attempt]);

  return {
    slices, accountError,
    retryAccount: () => setAttempt(value => value + 1),
    retrySource: kind => retrySource.current?.(kind),
  };
}

export default function Search() {
  const { user, isAuthenticated, checkAppState } = useAuth();
  const owner = isAuthenticated && user?.id ? user.id : null;
  // Remount immediately on an account change, including while reads are pending.
  return <SearchLogs key={owner ? "user:" + owner : "signed-out"} owner={owner} checkAppState={checkAppState} />;
}

function SearchLogs({ owner, checkAppState }) {
  const navigate = useNavigate();
  const location = useLocation();
  const saved = location.state?.searchReturn;
  const restore = owner && saved?.owner === owner ? saved : null;
  const [query, setQuery] = useState(() => new URLSearchParams(location.search).get("q") ?? restore?.query ?? "");
  const [debounced, setDebounced] = useState("");
  const input = useRef(null);
  const returnTo = useRef(restore?.result);
  const returnLink = useRef(null);

  useLayoutEffect(() => {
    const params = new URLSearchParams(location.search);
    if (!params.has("q")) return;
    setQuery(params.get("q"));
    returnTo.current = null;
    params.delete("q");
    navigate({ pathname: location.pathname, search: params.toString(), hash: location.hash }, {
      replace: true, state: { ...location.state, searchReturn: null },
    });
  }, [location, navigate]);

  useEffect(() => {
    document.body.classList.add("fw-clean-page");
    if (!returnTo.current) input.current?.focus();
    return () => document.body.classList.remove("fw-clean-page");
  }, []);

  const term = query.trim().toLowerCase();
  useEffect(() => {
    if (!term) {
      setDebounced("");
      return;
    }
    const timer = setTimeout(() => setDebounced(term), 300);
    return () => clearTimeout(timer);
  }, [term]);

  const { slices, accountError, retryAccount, retrySource } = useSearchRows(owner, Boolean(term && debounced));
  const ready = term && term === debounced && owner && !accountError;
  const groups = ready ? Object.entries(SOURCES).map(([kind, source]) => {
    const rows = slices[kind];
    const matches = rows && rows.filter(row => source.fields.some(field =>
      String(row[field] ?? "").toLowerCase().includes(term)
    )).slice(0, MATCH_LIMIT);
    return { kind, source, matches };
  }) : [];
  const loading = term && owner && !accountError && (!ready || groups.some(group => group.matches === undefined));
  const total = groups.reduce((sum, group) => sum + (group.matches?.length || 0), 0);
  const failed = groups.some(group => group.matches === null);

  useEffect(() => {
    const target = returnTo.current;
    if (!target || !ready || slices[target.kind] === undefined) return;
    const element = returnLink.current;
    returnTo.current = null;
    if (document.activeElement !== document.body) return;
    if (element) {
      element.focus({ preventScroll: true });
      element.scrollIntoView?.({ block: "center" });
    } else {
      input.current?.focus();
    }
  }, [ready, slices]);

  function rememberResult(event, result) {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    // Replace this history entry before the Link pushes its destination.
    navigate(location, {
      replace: true,
      state: { ...location.state, searchReturn: { owner, query, result } },
    });
  }

  function retry(kind) {
    // The failed row and its retry button disappear during the read.
    input.current?.focus({ preventScroll: true });
    if (kind) retrySource(kind);
    else if (owner) retryAccount();
    else checkAppState?.();
  }

  return (
    <div className="fw-clean fw-search" style={{ ...CLEAN_BG, color: C.ink, fontFamily: UI, minHeight: "100dvh" }}>
      <style>{CLEAN_CSS + CLEAN_PAGE_CSS + `
        .fw-search { padding: 0 16px var(--fw-sheet-safe, 112px); }
        .fw-search header { position: sticky; top: 0; z-index: 10; background: ${C.ground};
          padding: calc(env(safe-area-inset-top, 0px) + 10px) 0 12px; }
        .fw-search button, .fw-search a { color: ${C.ink}; background: ${C.surface};
          min-height: 44px; cursor: pointer; border-radius: 12px; }
        .fw-search button { border: 1px solid ${C.hair}; padding: 0 12px; }
        .fw-search :is(button, a, input):focus-visible { outline: 3px solid ${C.crimson}; outline-offset: 2px; }
        .fw-search a { display: flex; align-items: baseline; gap: 12px; text-decoration: none;
          padding: 12px 4px; border-top: 1px solid ${C.hair}; scroll-margin: 150px 0 var(--fw-sheet-safe, 112px); }
        .fw-search input { min-width: 0; flex: 1; background: transparent; border: none;
          font: inherit; font-size: 16px; color: ${C.ink}; min-height: 44px; }
        .fw-search p { line-height: 1.5; margin: 10px 0; }
        @media (max-height: 460px) { .fw-search header { position: static; } }
      `}</style>
      <div style={{ maxWidth: 640, margin: "auto" }}>
        <header>
          <div style={{ display: "flex", alignItems: "center", gap: 12, paddingRight: 54, marginBottom: 12 }}>
            <button type="button" aria-label="Back" onClick={() => navigate(-1)}>
              <ArrowLeft size={20} aria-hidden />
            </button>
            <h1 style={{ fontFamily: UI, fontSize: 24, margin: 0 }}>Search</h1>
          </div>
          <div role="search" style={{ background: C.surface, border: "1px solid " + C.slate, borderRadius: 14,
            padding: "0 12px", display: "flex", alignItems: "center", gap: 10 }}>
            <SearchIcon size={20} aria-hidden />
            <input
              ref={input}
              type="search"
              value={query}
              onChange={event => {
                returnTo.current = null;
                setQuery(event.target.value);
              }}
              autoComplete="off"
              spellCheck={false}
              placeholder="Search your logs"
              aria-label="Search query"
            />
          </div>
        </header>

        <div role="status">
          {!term && <p>Start typing to search your journal, symptoms, meals and tasks.</p>}
          {loading && <p>Searching…</p>}
          {ready && !loading && !failed && !total && <p>Nothing found.</p>}
          {ready && total > 0 && <p>{total} {total === 1 ? "result" : "results"} shown</p>}
        </div>
        <p style={{ fontSize: 14, color: C.slate }}>
          Searches the latest {ROW_LIMIT} entries in each section and shows up to {MATCH_LIMIT} matches per section.
        </p>

        {(!owner || accountError) && (
          <div role="alert">
            <p>We couldn’t confirm your account.</p>
            <button type="button" onClick={() => retry()}>Retry account</button>
          </div>
        )}

        {groups.map(({ kind, source, matches }) => {
          const { label, Icon, route, fields, fallback } = source;
          if (matches === null) return (
            <div key={kind} role="alert">
              <p>We couldn’t search {label.toLowerCase()}.</p>
              <button type="button" onClick={() => retry(kind)}>Retry {label}</button>
            </div>
          );
          if (!matches?.length) return null;
          return (
            <Card key={kind} aria-label={label} style={{ marginTop: 14, padding: 16 }}>
              <Eyebrow align="left">Your logs</Eyebrow>
              <h2 style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 18, margin: "0 0 10px" }}>
                <Icon size={18} aria-hidden />{label} ({matches.length})
              </h2>
              <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {matches.map(row => {
                  const date = row[source.date] || row.date || row.created_date;
                  const title = excerpt(row[fields[0]] || row[fields[1]] || row[fields[2]] || fallback);
                  const searchResult = { kind, id: row.id, date };
                  const selected = returnTo.current?.kind === kind && returnTo.current.id === row.id;
                  return (
                    <li key={row.id}>
                      <Link
                        ref={selected ? returnLink : undefined}
                        to={kind === "journal" ? route + "?entry=" + encodeURIComponent(row.id) : route}
                        state={{ searchResult }}
                        onClick={event => rememberResult(event, searchResult)}
                        aria-label={"Open " + label + ": " + title + " " + fmtDate(date)}
                      >
                        <Meta style={{ flexShrink: 0, minWidth: 52 }}>{fmtDate(date)}</Meta>
                        <span style={{ minWidth: 0, overflowWrap: "anywhere", lineHeight: 1.45 }}>{title}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
