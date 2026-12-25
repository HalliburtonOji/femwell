import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowRight, Bell, BookOpen, Check, Clock, Flame, Headphones, Lock, Play, Search } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { withTimeout } from "@/utils/safeEntity";
import { canAccessContent } from "@/utils/contentAccess";
import { getCurrentCyclePhase, phaseLabel } from "@/utils/cyclePhase";
import { pickProfile } from "@/utils/userProfile";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_PAGE_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { Heart as BrandHeart } from "@/components/journal/Editorial";
import { FlowerGlyph, cwOf } from "@/components/brand/flora";
import { failedProgramRecord, programMembership, readProgramRows, requireProgramOwner } from "@/components/programs/programAccess";
import ProgramProgressBar from "../components/programs/ProgramProgressBar";

const NEEDS = [
  { id: null, label: "All" },
  { id: "sleep", label: "Sleep" },
  { id: "stress", label: "Stress" },
  { id: "pms", label: "PMS" },
  { id: "mobility", label: "Mobility" },
  { id: "menopause", label: "Menopause" },
  { id: "postpartum", label: "Postpartum" },
];

const COLLECTIONS = [
  { title: "Sleep & calm", tags: ["sleep", "stress", "calm"] },
  { title: "Hormone support", tags: ["hormone", "cycle", "menopause"] },
  { title: "PMS relief", tags: ["pms", "cramps", "luteal"] },
  { title: "Postpartum reset", tags: ["postpartum", "recovery"] },
  { title: "Mobility & energy", tags: ["mobility", "energy", "movement"] },
];

const card = { background: C.surface, border: `1px solid ${C.hair}`, boxShadow: CLEAN_SHADOW };
const primary = { background: C.ink, color: C.surface };
const secondary = { background: C.surface, color: C.ink, border: `1px solid ${C.hair}` };
const control = "inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-center text-sm font-semibold";
const returnKey = "fw-classic-programme-return";

function tagText(program) {
  return [program.title, program.summary, program.description, program.need_tags, program.category,
    program.goal_tags, program.best_for_tags].flat().join(" ").toLowerCase();
}

function isReminderDue(time) {
  const now = new Date();
  const current = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return time && current >= time;
}

async function loadCatalogue(owner) {
  const scope = { user_id: owner };
  const [programs, entries, plans, profiles] = await Promise.all([
    readProgramRows("Programs", {}),
    readProgramRows("UserPrograms", scope),
    readProgramRows("Entitlements", scope),
    readProgramRows("UserProfile", scope),
  ]);
  await requireProgramOwner(owner);
  if (plans.length > 1) throw new Error("Ambiguous plan");
  const seen = new Set();
  const plan = plans[0]?.plan || "free";
  const items = programs.map(program => {
    if (!program.program_key?.trim() || seen.has(program.program_key)) throw new Error("Invalid programme");
    seen.add(program.program_key);
    return {
      program,
      entry: programMembership(entries, owner, program),
      locked: !canAccessContent(program.access_tier, plan),
      tags: tagText(program),
    };
  });
  const profile = pickProfile(profiles);
  const start = Date.parse(profile?.last_period_start_date);
  const phase = Number.isFinite(start) && start <= Date.now() ? getCurrentCyclePhase(profile) : null;
  const active = items.filter(({ entry }) => entry?.status === "active" || entry?.is_saved)
    .sort((a, b) => (b.entry.last_activity_date || "").localeCompare(a.entry.last_activity_date || ""));
  return { items, active, phase };
}

function sortItems(list, sort) {
  if (sort === "shortest") return list.sort((a, b) =>
    (a.program.duration_days || Infinity) - (b.program.duration_days || Infinity));
  if (sort === "newest") return list.sort((a, b) =>
    new Date(b.program.created_date || 0) - new Date(a.program.created_date || 0));
  const score = item => (item.entry ? 4 : 0) + (item.program.is_featured ? 3 : 0);
  return list.sort((a, b) => score(b) - score(a));
}

// Programme Day can return by full navigation. Keep one short-lived, owner-scoped
// snapshot in this tab. Neither private search text nor account IDs enter a URL.
function readReturn(owner, source) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(returnKey));
    if (saved?.owner === owner && saved.source === source && Date.now() < saved.expires &&
        typeof saved.search === "string" && NEEDS.some(need => need.id === saved.need) &&
        (saved.recommendations === null || Array.isArray(saved.recommendations)) &&
        ["recommended", "newest", "shortest"].includes(saved.sort)) return saved;
  } catch {
    // Browsers may disable session storage.
  }
  return null;
}

export default function ProgramsHub() {
  const { user, isAuthenticated } = useAuth();
  const owner = isAuthenticated && user?.id;
  if (!owner) return <p role="status">Sign in to see your programmes.</p>;
  return <Catalogue key={owner} owner={owner} />;
}

function Catalogue({ owner }) {
  const { pathname, search: routeSearch, hash } = useLocation();
  const source = pathname + routeSearch + hash;
  const [catalogue, setCatalogue] = useState(null);
  const [failure, setFailure] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("recommended");
  const [need, setNeed] = useState(null);
  const [recommendations, setRecommendations] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const [summaries, setSummaries] = useState({});
  const root = useRef(null);
  const restore = useRef(null);
  const searchInput = useRef(null);

  useEffect(() => {
    let alive = true;
    setFailure(false);
    setCatalogue(null);
    loadCatalogue(owner).then(data => {
      if (!alive) return;
      const previous = readReturn(owner, source);
      if (previous) {
        restore.current = previous;
        setSearch(previous.search);
        setNeed(previous.need);
        setSort(previous.sort);
        setRecommendations(previous.recommendations);
      }
      try { sessionStorage.removeItem(returnKey); } catch { /* Storage disabled. */ }
      setCatalogue(data);
    }).catch(() => {
      if (alive) setFailure(true);
    });
    return () => { alive = false; };
  }, [owner, source, attempt]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return sortItems((catalogue?.items || []).filter(item =>
      (!need || item.tags.includes(need)) && item.tags.includes(term)), sort);
  }, [catalogue, search, need, sort]);

  useLayoutEffect(() => {
    if (!catalogue || !restore.current) return;
    const previous = restore.current;
    restore.current = null;
    const target = Array.from(root.current.querySelectorAll("[data-journey]"))
      .find(link => link.dataset.journey === previous.target);
    if (!target) {
      searchInput.current?.focus();
      return;
    }
    const rail = target.closest("[data-rail]");
    if (rail) rail.scrollLeft = previous.rail;
    root.current.querySelector("[data-needs]").scrollLeft = previous.needs;
    target.focus({ preventScroll: true });
    window.scrollTo(0, previous.scroll);
  }, [catalogue]);

  const { items = [], active = [], phase } = catalogue || {};
  const [current, ...other] = active;
  const featured = visible.find(item => item.program.is_featured) || visible[0];
  const linked = new URLSearchParams(routeSearch).getAll("program_key");
  const selected = linked.length === 1 && items.find(item => item.program.program_key === linked[0]);
  const summaryKeys = useMemo(() => {
    const keys = [selected, current, featured].filter(Boolean).map(item => item.program.program_key);
    return [...new Set(keys)].filter(key => !Object.hasOwn(summaries, key));
  }, [selected, current, featured, summaries]);

  useEffect(() => {
    if (!summaryKeys.length) return;
    let alive = true;
    const timer = setTimeout(async () => {
      const entries = await Promise.all(summaryKeys.map(async key => {
        const [days, tasks] = await Promise.all([
          readProgramRows("ProgramDays", { program_key: key }, "day_number"),
          readProgramRows("ProgramTasks", { program_key: key }, "order_index"),
        ]).catch(() => []);
        if (!days || !tasks) return [key, { failed: true }];
        return [key, {
          dayCount: days.length,
          videos: tasks.filter(task => task.external_url).length,
          sessions: tasks.filter(task => task.content_key).length,
          reads: tasks.filter(task => task.task_type === "READ").length,
        }];
      }));
      if (!alive) return;
      try {
        await requireProgramOwner(owner);
        if (alive) setSummaries(previous => ({ ...previous, ...Object.fromEntries(entries) }));
      } catch {
        if (alive) {
          setCatalogue(null);
          setSummaries({});
          setFailure(true);
        }
      }
    }, 120);
    return () => { alive = false; clearTimeout(timer); };
  }, [owner, summaryKeys]);

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    setRefreshError(false);
    try {
      await requireProgramOwner(owner);
      const result = await withTimeout(base44.functions.invoke("generateProgramRecommendations", {}), 18000);
      const data = result?.data;
      if (failedProgramRecord(result) || failedProgramRecord(data) || data?.success !== true ||
          !Array.isArray(data.recommendations) || failedProgramRecord(data.recommendations) ||
          data.recommendations.length > 3 || (data.count != null && data.count !== data.recommendations.length) ||
          data.recommendations.some(item => failedProgramRecord(item) || !item?.program_id ||
            (item.user_id != null && item.user_id !== owner) ||
            !catalogue.items.some(({ program, entry }) => program.id === item.program_id && entry?.status !== "active"))) {
        throw new Error("Refresh failed");
      }
      const ids = data.recommendations.map(item => item.program_id);
      const saved = await readProgramRows("ProgramRecommendations", { user_id: owner });
      if (saved.length !== ids.length || new Set(ids).size !== ids.length ||
          ids.some(id => !id || !saved.some(row => row.program_id === id))) {
        throw new Error("Recommendations unconfirmed");
      }
      setRecommendations(ids);
    } catch {
      try {
        await requireProgramOwner(owner);
        setRefreshError(true);
      } catch {
        setCatalogue(null);
        setSummaries({});
        setFailure(true);
      }
    } finally {
      setRefreshing(false);
    }
  }

  if (!catalogue) return (
    <div className="fw-clean min-h-screen grid place-items-center" style={CLEAN_BG}>
      {failure ? (
        <div role="alert" className="p-5 text-center">
          <p>We couldn’t open your programmes.</p>
          <button className={control + " mt-3 min-h-11"} style={primary} onClick={() => setAttempt(n => n + 1)}>Try again</button>
        </div>
      ) : <p role="status">Loading your programmes…</p>}
    </div>
  );

  const matchingPhase = phase && items.filter(({ program }) =>
    program.trigger_phase?.split("/").some(value => value.trim() === phase));
  const picks = recommendations
    ? recommendations.map(id => items.find(item => item.program.id === id)).filter(Boolean)
    : matchingPhase?.sort((a, b) => Number(!!b.program.is_featured) - Number(!!a.program.is_featured)).slice(0, 2);

  function remember(event) {
    if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const link = event.target.closest("[data-journey]");
    if (!link) return;
    try {
      sessionStorage.setItem(returnKey, JSON.stringify({
        owner, source, search, sort, need, recommendations, target: link.dataset.journey, scroll: window.scrollY,
        rail: link.closest("[data-rail]")?.scrollLeft || 0,
        needs: root.current.querySelector("[data-needs]").scrollLeft,
        expires: Date.now() + 15 * 60 * 1000,
      }));
    } catch {
      // Links remain usable with storage disabled.
    }
  }

  function show(item, section, kind) {
    const key = item.program.program_key;
    return <Journey key={item.program.id} item={item} section={section} kind={kind}
      meta={Object.hasOwn(summaries, key) ? summaries[key] : null}
      retry={() => setSummaries(previous => {
        const next = { ...previous };
        delete next[key];
        return next;
      })}
      source={source} />;
  }

  return (
    <div ref={root} onClickCapture={remember} className="fw-clean fw-classic" style={{ ...CLEAN_BG, paddingBottom: "calc(96px + env(safe-area-inset-bottom))" }}>
      <style>{CLEAN_PAGE_CSS}{CLEAN_CSS}{`
        .fw-classic { color: ${C.ink}; overflow-wrap: anywhere }
        .fw-classic :is(a,button,input,select) { min-height: 44px }
        .fw-classic :focus-visible { outline: 3px solid ${C.crimson}; outline-offset: 2px }
        .fw-classic [data-rail] { overscroll-behavior-inline: contain }
      `}</style>
      <header className="mx-auto max-w-5xl px-4 pt-10">
        <div className="flex items-center justify-center gap-2">
          <BrandHeart size={15} />
          <h1 className="fw-display">Programmes</h1>
          <FlowerGlyph variant="sunflower" size={22} color={cwOf("gold").petal} color2={cwOf("gold").tip} accent={cwOf("gold").accent} idx="ph-hdr" />
        </div>
        <p className="mt-2 text-center text-sm" style={{ color: C.slate }}>
          {current ? `Pick up ${current.program.title} or browse by what you need today.` : "Choose a journey and take it one day at a time."}
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <div className="flex min-w-0 grow basis-48 items-center gap-2 rounded-xl px-3" style={secondary}>
            <Search size={17} aria-hidden />
            <input ref={searchInput} value={search} onChange={event => setSearch(event.target.value)}
              type="search" aria-label="Search programmes" placeholder="Title, need or goal"
              className="w-full min-w-0 bg-transparent text-base" />
          </div>
          <select value={sort} onChange={event => setSort(event.target.value)} aria-label="Sort programmes"
            className="rounded-xl px-3 text-sm" style={secondary}>
            <option value="recommended">Recommended</option>
            <option value="shortest">Shortest</option>
            <option value="newest">Newest</option>
          </select>
        </div>
        <div data-needs className="mt-3 flex gap-2 overflow-x-auto py-1" role="group" aria-label="Find by need">
          {NEEDS.map(option => (
            <button key={option.label} onClick={() => setNeed(option.id)} aria-pressed={option.id === need}
              className="shrink-0 rounded-full px-4 text-sm" style={option.id === need ? primary : secondary}>
              {option.label}
            </button>
          ))}
        </div>
      </header>
      <div className="mx-auto max-w-5xl space-y-8 px-4 pt-6">
        {linked.length > 0 && (selected
          ? <Section title="Selected programme">{show(selected, "linked", "featured")}</Section>
          : <p role="alert">This programme is unavailable.</p>)}
        {current && (
          <Section title="Continue your journey">
            {show(current, "continue", "continue")}
            {other.length > 0 && (
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {other.map(item => show(item, "other", "compact"))}
              </div>
            )}
          </Section>
        )}
        {featured && <Section title="A good place to start">{show(featured, "featured", "featured")}</Section>}
        {COLLECTIONS.map(row => {
          const matches = visible.filter(item => row.tags.some(tag => item.tags.includes(tag))).slice(0, 6);
          return matches.length > 0 && (
            <Section key={row.title} title={row.title}>
              <div data-rail className="flex gap-3 overflow-x-auto pb-2">
                {matches.map(item => show(item, row.title, "rail"))}
              </div>
            </Section>
          );
        })}
        <Section title={phase && !recommendations ? `For your ${phaseLabel(phase)} phase` : "Recommendations"}>
          {picks?.length > 0 && (
            <div className="grid gap-4 md:grid-cols-2">
              {picks.map(item => show(item, "picks", "browse"))}
            </div>
          )}
          {refreshError && <p role="alert" className="mt-2">We couldn’t refresh your recommendations. Try again.</p>}
          {recommendations && !picks.length && <p role="status">No new recommendations today.</p>}
          <button onClick={refresh} disabled={refreshing} className={control + " mt-3"} style={secondary}>
            {refreshing ? "Refreshing…" : "Refresh recommendations"}
          </button>
        </Section>
        <Section title="Browse all journeys">
          {visible.length > 0 ? (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {visible.map(item => show(item, "browse", "browse"))}
            </div>
          ) : items.length ? (
            <div className="p-5 text-center rounded-2xl" style={card}>
              <p role="status">Nothing matches that search.</p>
              <button className={control + " mt-3"} style={secondary}
                onClick={() => { setSearch(""); setNeed(null); searchInput.current?.focus(); }}>Clear filters</button>
            </div>
          ) : <p role="status">There are no programmes to browse yet.</p>}
        </Section>
      </div>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section>
      <h2 className="fw-heading mb-3">{title}</h2>
      {children}
    </section>
  );
}

function Journey({ item, source, section, kind, meta, retry }) {
  const { program, entry, locked } = item;
  const key = program.program_key;
  const isWide = kind === "continue" || kind === "featured";
  const completed = entry?.status === "completed";
  const day = entry?.current_day || 1;
  const count = meta?.dayCount || program.duration_days;
  const percent = completed ? 100 : count > 0 ? Math.min(100, Math.max(0, (day - 1) / count * 100)) : null;
  const image = program.cover_thumbnail_url || program.thumbnail_url;
  const details = `/ProgramDetail?${new URLSearchParams({ key, return_to: source })}`;
  const resume = `/ProgramDay?${new URLSearchParams({ key, day, return_to: source })}`;
  const upgrade = `/Upgrade?${new URLSearchParams({ return_to: source })}`;
  const target = (name, href) => ({
    to: href, "data-journey": JSON.stringify([section, program.id, name]),
    "aria-label": `${name} · ${program.title}`,
  });

  const firstAction = locked ? "Preview" : "Details";
  const action = locked ? "Unlock" : completed ? "Restart" : entry ? `Continue day ${day}` : "Start";
  const destination = locked ? upgrade : entry && !completed ? resume : details;

  return (
    <article className={`overflow-hidden rounded-2xl ${kind === "rail" ? "w-72 max-w-full shrink-0" : ""} ${isWide ? "md:grid md:grid-cols-2" : ""}`} style={card}>
      {image && kind !== "compact" && (
        <img alt="" loading={kind === "continue" ? "eager" : "lazy"} decoding="async"
          src={image} className={`w-full object-cover ${isWide ? "h-44 md:h-full" : "h-36"}`} />
      )}
      <div className={`space-y-3 p-4 ${isWide && !image ? "md:col-span-2" : ""}`}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" style={{ color: C.slate }}>
          {program.access_tier && program.access_tier !== "free" && <span className="capitalize">{program.access_tier}</span>}
          {locked && <span className="inline-flex items-center gap-1"><Lock size={15} aria-hidden /> Locked</span>}
          {completed && <span className="inline-flex items-center gap-1"><Check size={15} aria-hidden /> Complete</span>}
          {count > 0 && <span className="inline-flex items-center gap-1"><Clock size={15} aria-hidden /> {count} {count === 1 ? "day" : "days"}</span>}
          {program.level && <span className="capitalize">{program.level}</span>}
          {kind === "featured" && program.is_featured && <span>Featured</span>}
        </div>
        <h3 className="text-lg font-semibold leading-snug">{program.title}</h3>
        {kind !== "compact" && (
          <p className={`text-sm leading-relaxed ${isWide ? "" : "line-clamp-2"}`} style={{ color: C.slate }}>
            {program.summary || program.description}
          </p>
        )}
        {entry && (
          <div className="space-y-2">
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              <span>{completed ? "Complete" : `Day ${day}${count > 0 ? ` of ${count}` : ""}`}</span>
              {entry.streak_count > 0 && <span className="inline-flex items-center gap-1"><Flame size={14} aria-hidden /> {entry.streak_count} day streak</span>}
              {percent !== null && <span>{Math.round(percent)}%</span>}
            </div>
            {percent !== null && <ProgramProgressBar value={percent} />}
            {entry.reminder_time && !completed && (
              <p className="flex items-center gap-2 text-sm">
                <Bell size={15} aria-hidden />
                {isReminderDue(entry.reminder_time) ? `Day ${day} is ready` : `Daily at ${entry.reminder_time}`}
              </p>
            )}
          </div>
        )}
        {isWide && <Contents meta={meta} retry={retry} />}
        {kind === "featured" && program.daily_activities_summary && (
          <p className="text-sm">{program.daily_activities_summary}</p>
        )}
        <div className="flex flex-wrap gap-2">
          <Link {...target(firstAction, details)} className={control} style={secondary}>
            {firstAction}
          </Link>
          <Link {...target(action, destination)} className={control} style={primary}>
            {action} <ArrowRight size={16} aria-hidden />
          </Link>
        </div>
      </div>
    </article>
  );
}

function Contents({ meta, retry }) {
  if (!meta) return <p role="status" className="text-sm">Checking what’s inside…</p>;
  if (meta.failed) return (
    <p role="alert" className="text-sm">We couldn’t load the activities. <button onClick={retry} className="underline">Try again</button></p>
  );
  return (
    <div className="flex flex-wrap gap-3 text-sm">
      {meta.sessions > 0 && <span className="inline-flex items-center gap-1"><Headphones size={15} aria-hidden /> {meta.sessions} {meta.sessions === 1 ? "session" : "sessions"}</span>}
      {meta.videos > 0 && <span className="inline-flex items-center gap-1"><Play size={15} aria-hidden /> {meta.videos} {meta.videos === 1 ? "video" : "videos"}</span>}
      {meta.reads > 0 && <span className="inline-flex items-center gap-1"><BookOpen size={15} aria-hidden /> {meta.reads} {meta.reads === 1 ? "read-up" : "read-ups"}</span>}
    </div>
  );
}
