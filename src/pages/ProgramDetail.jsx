import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { createPageUrl } from "@/utils";
import { safeWrite, withTimeout } from "@/utils/safeEntity";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_PAGE_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { ArrowLeft, Bell, BookOpen, Bookmark, BookmarkCheck, Clock, Flame, Headphones, Lock, Menu, Play, RotateCcw } from "lucide-react";
import ProgramDayPreviewCard from "../components/programs/ProgramDayPreviewCard";
import ProgramProgressBar from "../components/programs/ProgramProgressBar";
import { failedProgramRecord, programMembership, readProgramRows, requireProgramOwner, saveProgramme } from "../components/programs/programAccess";
import { saveItem, removeSavedItem } from "@/lib/savedItems";

import { canAccessContent } from "@/utils/contentAccess";
const panel = { background: C.surface, border: `1px solid ${C.hair}`, boxShadow: CLEAN_SHADOW };
const primary = { backgroundColor: C.ink, color: C.surface };
const secondary = { backgroundColor: C.surface, border: `1px solid ${C.hair}`, color: C.ink };

function returnDestination(value) {
  try {
    const source = new URL(value || document.referrer || "/", window.location.origin);
    if (source.origin === window.location.origin &&
        ["/ProgramsHub", "/ProgramsHubClassic", "/Today", "/Saved", "/Explore", "/Planner", "/ProgramDay"].includes(source.pathname)) {
      return source.pathname + source.search + source.hash;
    }
  } catch {
    // Invalid links fall back to the selected programme.
  }
  return null;
}

async function readSelection(programKey, userId) {
  const [programs, entitlements] = await Promise.all([
    readProgramRows("Programs", { program_key: programKey }),
    readProgramRows("Entitlements", { user_id: userId }),
  ]);
  if (programs.length > 1 || entitlements.length > 1) throw new Error("Ambiguous programme");
  const program = programs[0];
  if (!program || program.is_active === false) return null;
  const tier = program.access_tier || "free";
  const plan = entitlements[0]?.plan || "free";
  const locked = !canAccessContent(tier, plan);
  return { program, locked };
}

async function loadDetail(programKey, owner) {
  if (!programKey) return null;
  const user = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (!owner || user?.id !== owner || failedProgramRecord(user)) throw new Error("Account required");
  const selection = await readSelection(programKey, user.id);
  if (!selection) return null;
  const { program } = selection;
  const scope = { user_id: user.id, program_id: program.id };
  const [days, tasks, memberships, completions] = await Promise.all([
    readProgramRows("ProgramDays", { program_key: programKey }),
    readProgramRows("ProgramTasks", { program_key: programKey }),
    readProgramRows("UserPrograms", scope),
    readProgramRows("UserTaskCompletions", scope),
  ]);
  const userProgram = programMembership(memberships, user.id, program);
  const taskDays = new Map(tasks.map(task => [task.id, task.day_number]));
  const seen = new Set();
  for (const row of completions) {
    if (!taskDays.has(row.task_id) || taskDays.get(row.task_id) !== row.day_number || seen.has(row.task_id)) {
      throw new Error("Invalid programme progress");
    }
    seen.add(row.task_id);
  }
  const numbers = new Set(days.map(day => day.day_number));
  if (numbers.size !== days.length || days.some(day => !Number.isSafeInteger(day.day_number) || day.day_number < 1)) {
    throw new Error("Invalid programme days");
  }
  await requireProgramOwner(user.id);
  days.sort((a, b) => a.day_number - b.day_number);
  tasks.sort((a, b) => (a.order_index || a.task_order || 0) - (b.order_index || b.task_order || 0));
  return { ...selection, userId: user.id, days, tasks, userProgram, completions };
}

// Saved and the programme hub use different collections. Confirm both before
// changing the bookmark. A retry always targets the same desired state.
async function syncSavedItem(userId, program, saved) {
  if (saved) {
    const item = await saveItem({
      expectedOwnerId: userId, itemType: "PROGRAM", itemId: program.id,
      title: program.title,
      previewText: program.summary || program.description || "",
      meta: { route: createPageUrl(`ProgramsHub?program_key=${encodeURIComponent(program.program_key)}`) },
    });
    if (!item?.id || item.user_id !== userId || item.item_id !== program.id ||
        item.item_type !== "PROGRAM" || failedProgramRecord(item)) throw new Error("Bookmark receipt mismatch");
  } else await removeSavedItem("PROGRAM", program.id, userId);
}

async function restartProgramme(userId, program, original, completions) {
  const scope = { user_id: userId, program_id: program.id };
  const memberships = await readProgramRows("UserPrograms", scope);
  const currentMembership = programMembership(memberships, userId, program);
  if (currentMembership?.id !== original.id || currentMembership.current_day !== original.current_day ||
      currentMembership.status !== original.status) throw new Error("Membership changed");
  const current = await readProgramRows("UserTaskCompletions", scope);
  const visible = new Map(completions.map(row => [row.id, row]));
  if (current.length !== visible.size || current.some(row => {
    const prior = visible.get(row.id);
    return !prior || prior.day_number !== row.day_number || prior.task_id !== row.task_id ||
      prior.completed_at !== row.completed_at || prior.skipped !== row.skipped;
  })) throw new Error("Progress changed");
  for (const row of current) {
    await requireProgramOwner(userId);
    const removed = await safeWrite(base44.entities.UserTaskCompletions.delete(row.id));
    if (failedProgramRecord(removed) || (removed?.id && removed.id !== row.id)) throw new Error("Progress remains");
  }
  if ((await readProgramRows("UserTaskCompletions", scope)).length) throw new Error("Progress remains");
  return saveProgramme(userId, program, original, {
    current_day: 1, status: "active", completed_at: "", last_activity_date: "", streak_count: 0, is_saved: true,
  });
}

function isReminderDue(reminderTime) {
  if (!reminderTime) return false;
  const now = new Date();
  const current = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return current >= reminderTime;
}

export default function ProgramDetail() {
  const { pathname, search, hash } = useLocation();
  const owner = useAuth().user?.id;
  const params = new URLSearchParams(search);
  const key = params.getAll("key");
  const programKey = key.length === 1 && key[0].trim() === key[0] ? key[0] : "";
  const returnTo = returnDestination(params.get("return_to"));
  if (returnTo) params.set("return_to", returnTo);
  else params.delete("return_to");
  const detail = `${pathname}?${params}${hash}`;
  return <Detail key={JSON.stringify([owner, detail])} owner={owner} programKey={programKey} detail={detail} returnTo={returnTo} />;
}

function Detail({ programKey, detail, returnTo, owner }) {
  const navigate = useNavigate();
  const [data, setData] = useState(undefined);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [action, setAction] = useState("");
  const [actionError, setActionError] = useState("");
  const [bookmarkTarget, setBookmarkTarget] = useState(null);
  const [expandedDay, setExpandedDay] = useState(1);
  const [reminderTime, setReminderTime] = useState("");
  const [notice, setNotice] = useState("");
  const active = useRef(false);
  const writing = useRef(false);

  function goBack() {
    if (returnTo) navigate(returnTo, { replace: true });
    else if (window.history.state?.idx > 0) navigate(-1);
    else navigate(createPageUrl(programKey ? `ProgramsHub?program_key=${encodeURIComponent(programKey)}` : "ProgramsHub"), { replace: true });
  }

  useEffect(() => {
    let cancelled = false;
    active.current = true;
    document.body.classList.add("fw-clean-page");
    loadDetail(programKey, owner).then(result => {
      if (cancelled) return;
      setData(result);
      setExpandedDay(result?.days[0]?.day_number || 1);
      setReminderTime(result?.userProgram?.reminder_time || "");
    }).catch(() => {
      if (!cancelled) setLoadError(true);
    });
    return () => {
      cancelled = true;
      active.current = false;
      document.body.classList.remove("fw-clean-page");
    };
  }, [programKey, owner, attempt]);

  function retry() {
    setLoadError(false);
    setData(undefined);
    setActionError("");
    setBookmarkTarget(null);
    setAttempt(value => value + 1);
  }

  const { program, userId, userProgram, locked, days = [], tasks = [], completions = [] } = data || {};
  const currentDay = userProgram?.current_day || 1;
  const busy = Boolean(action);
  const blocked = busy || bookmarkTarget !== null;
  const dayHref = (day, fromRoadmap = false) => {
    const source = fromRoadmap ? `${detail.split("#")[0]}#day-${day}` : detail;
    return createPageUrl(`ProgramDay?key=${encodeURIComponent(programKey)}&day=${day}&return_to=${encodeURIComponent(source)}`);
  };

  useEffect(() => {
    const day = Number(detail.match(/#day-(\d+)$/)?.[1]);
    if (!days.some(entry => entry.day_number === day)) return;
    const target = document.getElementById(`day-${day}`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "center" });
    setExpandedDay(day);
  }, [data?.days, detail]);

  async function change(kind) {
    if (!program || locked || writing.current || (bookmarkTarget !== null && kind !== "save")) return;
    if (kind === "restart" && !window.confirm("Restart this programme and clear your current progress?")) return;
    writing.current = true;
    setAction(kind);
    setActionError("");
    setNotice("");
    const saved = bookmarkTarget ?? !userProgram?.is_saved;
    try {
      const selection = await readSelection(programKey, userId);
      if (!active.current) return;
      if (!selection || selection.program.id !== program.id || selection.locked) {
        setData(undefined);
        setLoadError(true);
        return;
      }
      let next;
      if (kind === "start" && userProgram?.status === "completed") {
        navigate(dayHref(currentDay));
        return;
      }
      if (kind === "restart") {
        next = await restartProgramme(userId, program, userProgram, completions);
      } else {
        const defaults = userProgram ? {} : { status: "paused", current_day: 1, started_at: new Date().toISOString() };
        const patch = { ...defaults, is_saved: true };
        if (kind === "start") {
          patch.status = "active";
          patch.started_at = userProgram?.started_at || defaults.started_at || new Date().toISOString();
          patch.current_day = currentDay;
        }
        if (kind === "reminder") patch.reminder_time = reminderTime;
        if (kind === "save") patch.is_saved = saved;
        next = await saveProgramme(userId, program, userProgram, patch);
        if (kind === "save") {
          setBookmarkTarget(saved);
          await syncSavedItem(userId, program, saved);
        }
      }
      await requireProgramOwner(userId);
      if (!active.current) return;
      setData({ ...data, userProgram: next, completions: kind === "restart" ? [] : completions });
      setBookmarkTarget(null);
      if (kind === "start") navigate(dayHref(next.current_day || 1));
      if (kind === "reminder") setNotice("Reminder saved.");
      if (kind === "save") setNotice(saved ? "Programme saved." : "Programme removed from Saved.");
      if (kind === "restart") setNotice("Programme restarted.");
    } catch {
      if (!active.current) return;
      try {
        await requireProgramOwner(userId);
      } catch {
        setData(undefined);
        setLoadError(true);
        return;
      }
      if (kind === "restart") {
        setData(undefined);
        setLoadError(true);
        setActionError("We couldn’t confirm the restart. Reload your progress before trying again.");
      } else {
        setActionError({
          save: "We couldn’t confirm your bookmark. Please try again.",
          start: "We couldn’t confirm your enrolment. Please try again.",
          reminder: "We couldn’t confirm your reminder. Please try again.",
        }[kind]);
      }
    } finally {
      writing.current = false;
      if (active.current) setAction("");
    }
  }

  const tasksForDay = dayNumber => tasks.filter(task => task.day_number === dayNumber);
  const completedDays = new Set();
  const completedTasks = new Set(completions.map(entry => entry.task_id));
  for (const day of days) {
    const required = tasksForDay(day.day_number).filter(task => !task.is_optional);
    if (required.length && required.every(task => completedTasks.has(task.id))) completedDays.add(day.day_number);
  }

  const frame = children => (
    <div className="fw-clean fw-program-detail" style={{ ...CLEAN_BG, color: C.ink, minHeight: "100dvh", paddingBottom: "var(--fw-sheet-safe, 112px)" }}>
      <style>{CLEAN_CSS + CLEAN_PAGE_CSS + `
        .fw-program-detail { overflow-wrap: anywhere; }
        .fw-program-detail :is(a,button,input) { min-height: 44px; scroll-margin: 96px 0 var(--fw-sheet-safe, 112px); }
        .fw-program-detail :is(a,button,input):focus-visible { outline: 3px solid ${C.crimson}; outline-offset: 2px; }
        .fw-program-detail :is(a,button) { touch-action: manipulation; }
        .fw-program-detail button:disabled { opacity: .65; cursor: default; }
      `}</style>
      <nav aria-label="Programme navigation" className="sticky top-0 z-30" style={{ background: C.surface, borderBottom: `1px solid ${C.hair}` }}>
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-2 md:px-6" style={{ paddingRight: 56 }}>
          <button type="button" onClick={goBack} className="inline-flex items-center gap-1 px-2 text-sm font-semibold"><ArrowLeft size={16} aria-hidden /> Back</button>
          <a href={createPageUrl("ProgramsHub")} className="inline-flex items-center text-sm font-semibold">Programmes</a>
          <a href={createPageUrl("Today")} className="hidden items-center text-sm font-semibold sm:inline-flex">Today</a>
          {program && <span className="ml-auto hidden truncate text-sm md:block">{program.title}</span>}
          <button type="button" aria-label="Open programme menu" className="ml-auto grid w-11 shrink-0 place-items-center lg:hidden"
            onClick={() => window.dispatchEvent(new CustomEvent("open-nav-drawer"))}>
            <Menu size={20} aria-hidden />
          </button>
        </div>
      </nav>
      <div className="mx-auto max-w-6xl px-4 py-6 md:px-6">{children}</div>
    </div>
  );

  if (loadError) return frame(
    <div role="alert">
      <p>{actionError || "We couldn’t load this programme. Please try again."}</p>
      <button type="button" className="mt-3 rounded-full px-5" style={primary} onClick={retry}>Try again</button>
    </div>
  );
  if (data === undefined) return frame(<p role="status">Loading programme…</p>);
  if (!program) return frame(<p role="status">Programme not found.</p>);
  if (!days.length && !tasks.length) return frame(
    <section className="space-y-3">
      <h1 className="fw-heading">{program.title || "Programme"}</h1>
      <p>{program.description || program.subtitle || "Tailored sessions and read-ups for this stage."}</p>
      <div className="rounded-2xl p-4" style={panel}>
        <h2 className="fw-heading">This programme is coming soon</h2>
        <p className="mt-2">We’re preparing the sessions and read-ups. Your daily reflections, mood and energy logs and Jess conversations are still in your records.</p>
      </div>
    </section>
  );

  const thumb = program.cover_thumbnail_url || program.thumbnail_url;
  const totalVideos = tasks.filter(task => task.external_url).length;
  const totalReadUps = tasks.filter(task => task.task_type === "READ").length;
  const totalSessions = tasks.filter(task => task.content_key).length;
  const totalDays = days.length || program.duration_days || 1;
  const programProgress = completedDays.size / totalDays * 100;
  const dayEstimates = days.map(day => day.estimated_minutes).filter(value => value > 0);
  const completeEstimates = dayEstimates.length > 0 && dayEstimates.length === days.length;
  const minPerDay = program.time_per_day_min || (completeEstimates ? Math.min(...dayEstimates) : 0);
  const maxPerDay = program.time_per_day_max || (completeEstimates ? Math.max(...dayEstimates) : 0);
  const dailyTime = minPerDay > 0 && maxPerDay >= minPerDay
    ? (minPerDay === maxPerDay ? minPerDay : minPerDay + "–" + maxPerDay) + " minutes"
    : "";
  const reminderIsDue = isReminderDue(userProgram?.reminder_time);
  const hasCurrentDay = days.some(day => day.day_number === currentDay);
  const bookmarkLabel = userProgram?.is_saved ? "Remove programme from Saved" : "Save programme";

  return frame(
    <div className="space-y-6">
      <header className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm" style={{ color: C.slate }}>
            <span>{program.category || "Programme"}</span>
            <span className="capitalize">{program.access_tier || "free"}</span>
            <span>{totalDays} days</span>
            {program.level && <span className="capitalize">{program.level}</span>}
            {userProgram?.streak_count > 0 && (
              <span className="inline-flex items-center gap-1">
                <Flame size={16} aria-hidden /> {userProgram.streak_count} day streak
              </span>
            )}
          </div>
          <h1 className="fw-heading">{program.title}</h1>
          <p className="leading-relaxed">{program.summary || program.description}</p>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>Programme progress</span>
              <span>{completedDays.size} of {totalDays} days</span>
            </div>
            <ProgramProgressBar value={programProgress} />
          </div>
        </div>
        {thumb && <img src={thumb} alt="" className="h-40 w-full rounded-2xl object-cover md:h-56" />}
      </header>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricCard icon={<Clock size={18} aria-hidden />} value={totalDays} label="Days" />
        <MetricCard icon={<Play size={18} aria-hidden />} value={totalVideos} label="Videos" />
        <MetricCard icon={<Headphones size={18} aria-hidden />} value={totalSessions} label="Audio sessions" />
        <MetricCard icon={<BookOpen size={18} aria-hidden />} value={totalReadUps} label="Read-ups" />
      </div>

      <div className="grid gap-5 md:grid-cols-[1.1fr_0.9fr]">
        <section className="space-y-4 rounded-2xl p-4 md:p-6" style={panel} aria-busy={busy}>
          {locked ? (
            <>
              <Lock size={24} aria-hidden />
              <h2 className="fw-heading">Requires the {program.access_tier} plan</h2>
              <p>Preview the roadmap below or open a day to see what’s included.</p>
              <a href={createPageUrl(`Upgrade?return_to=${encodeURIComponent(detail)}`)}
                className="inline-flex items-center rounded-full px-5 font-semibold" style={primary}>Upgrade</a>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <h2 className="fw-heading">{userProgram ? `You’re on Day ${currentDay}` : "Ready to begin?"}</h2>
                <button type="button" onClick={() => change("save")} disabled={busy}
                  aria-label={bookmarkLabel} aria-pressed={Boolean(userProgram?.is_saved)}
                  className="grid w-11 shrink-0 place-items-center rounded-full" style={secondary}>
                  {userProgram?.is_saved ? <BookmarkCheck size={20} aria-hidden /> : <Bookmark size={20} aria-hidden />}
                </button>
              </div>
              <p className="text-sm" style={{ color: C.slate }}>
                {userProgram ? `${completedDays.size} of ${totalDays} days completed.` : "You’ll start at Day 1 and can come back where you left off."}
              </p>
              {reminderIsDue && (
                <p className="flex items-center gap-2 text-sm"><Bell size={18} aria-hidden /> Day {currentDay} is ready</p>
              )}
              {actionError && <p role="alert" className="text-sm" style={{ color: C.crimson }}>{actionError}</p>}
              {notice && <p role="status" className="text-sm">{notice}</p>}
              {bookmarkTarget !== null && !busy && (
                <button type="button" className="rounded-full px-4 font-semibold" style={secondary}
                  onClick={() => change("save")}>Retry {bookmarkTarget ? "saving" : "removing"} bookmark</button>
              )}
              {!hasCurrentDay && <p role="status">Day {currentDay} is unavailable. Choose a day from the roadmap.</p>}
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => change("start")} disabled={blocked || !hasCurrentDay}
                  className="w-full rounded-full px-5 py-2 font-semibold" style={primary}>
                  {action === "start" ? "Opening…" : userProgram ? `Resume day ${currentDay}` : "Start programme"}
                </button>
                {hasCurrentDay && (
                  <a href={dayHref(currentDay)} className="inline-flex items-center rounded-full px-4 text-sm font-semibold" style={secondary}>
                    Open current day
                  </a>
                )}
                <button type="button" onClick={goBack} className="inline-flex items-center rounded-full px-4 text-sm font-semibold" style={secondary}>
                  {returnTo && !returnTo.startsWith("/ProgramsHub") ? "Back" : "Back to programmes"}
                </button>
              </div>

              {userProgram && (
                <button type="button" onClick={() => change("restart")} disabled={blocked}
                  className="inline-flex items-center gap-2 rounded-full px-4 text-sm font-semibold" style={secondary}>
                  <RotateCcw size={16} aria-hidden /> {action === "restart" ? "Restarting…" : "Restart programme"}
                </button>
              )}
              <div className="pt-4" style={{ borderTop: `1px solid ${C.hair}` }}>
                <label htmlFor="programme-reminder" className="mb-2 block text-sm font-semibold">Reminder time</label>
                <div className="flex flex-wrap gap-2">
                  <input id="programme-reminder" type="time" value={reminderTime} disabled={blocked}
                    onChange={event => setReminderTime(event.target.value)}
                    className="min-w-0 flex-1 rounded-xl px-3 text-base" style={secondary} />
                  <button type="button" onClick={() => change("reminder")} disabled={!reminderTime || blocked}
                    className="rounded-full px-4 text-sm font-semibold" style={secondary}>
                    {action === "reminder" ? "Saving…" : "Save reminder"}
                  </button>
                </div>
              </div>
            </>
          )}
        </section>

        <div className="grid gap-4 sm:grid-cols-2">
          {program.daily_activities_summary && <OverviewCard title="What you’ll do daily" body={program.daily_activities_summary} />}
          {dailyTime && <OverviewCard title="Time per day" body={dailyTime} />}
          {program.what_you_need && <OverviewCard title="What you’ll need" body={program.what_you_need} />}
          {(program.best_for_tags?.length > 0 || program.expected_results) && (
            <OverviewCard title="Who it’s best for" body={[program.best_for_tags?.join(", "), program.expected_results].filter(Boolean).join(". ")} />
          )}
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="fw-heading">Day by day roadmap</h2>
        <nav aria-label="Programme days" className="flex gap-2 overflow-x-auto py-2">
          {days.map(day => (
            <a key={day.id} href={dayHref(day.day_number, true)}
              aria-current={day.day_number === currentDay ? "step" : undefined}
              className="inline-flex shrink-0 items-center rounded-full px-4 text-sm font-semibold"
              style={day.day_number === currentDay ? primary : secondary}>
              Day {day.day_number}
            </a>
          ))}
        </nav>
        {days.map(day => (
          <ProgramDayPreviewCard key={day.id} day={day} tasks={tasksForDay(day.day_number)}
            openHref={dayHref(day.day_number, true)}
            status={completedDays.has(day.day_number) ? "completed" : day.day_number === currentDay ? "current" : "upcoming"}
            expanded={expandedDay === day.day_number}
            onToggle={() => setExpandedDay(expandedDay === day.day_number ? null : day.day_number)} />
        ))}
      </section>
    </div>
  );
}

function MetricCard({ icon, value, label }) {
  return (
    <div className="flex items-center gap-2 rounded-2xl p-3" style={{ background: C.surface }}>
      <span className="shrink-0" style={{ color: C.slate }}>{icon}</span>
      <p className="text-sm"><strong>{value}</strong> {label}</p>
    </div>
  );
}

function OverviewCard({ title, body }) {
  return (
    <div className="space-y-2 py-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-sm leading-relaxed" style={{ color: C.slate }}>{body}</p>
    </div>
  );
}
