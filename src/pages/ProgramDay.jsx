import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { ArrowLeft, ArrowRight, Bell, BookOpen, Check, Clock, Flame, Lock, Menu, Sparkles } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_PAGE_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { Heart } from "@/components/journal/Editorial";
import ProgramTaskCard from "../components/programs/ProgramTaskCard";
import ProgramProgressBar from "../components/programs/ProgramProgressBar";
import { getMilestoneKey } from "../components/programs/MilestoneCelebrationModal";
import { programMembership, readProgramRows, requireProgramOwner, saveProgramme } from "../components/programs/programAccess";

const TIER_ORDER = { free: 0, plus: 1, pro: 2 };

function isReminderDue(reminderTime) {
  if (!reminderTime) return false;
  const now = new Date();
  const current = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return current >= reminderTime;
}

function getYesterdayKey() {
  const date = new Date();
  date.setDate(date.getDate() - 1);
  return date.toISOString().split("T")[0];
}

function returnPath(params, key) {
  const source = params.get("return_to") || document.referrer;
  try {
    const url = new URL(source || "/", window.location.origin);
    const path = url.pathname;
    if (url.origin === window.location.origin && (
      ["/ProgramsHub", "/ProgramsHubClassic", "/Today", "/Planner", "/Explore", "/Saved"].includes(path) ||
      (path === "/ProgramDetail" && url.searchParams.get("key") === key)
    )) return path + url.search + url.hash;
  } catch {
    // Malformed return links fall back to the linked programme.
  }
  return key ? `/ProgramsHub?program_key=${encodeURIComponent(key)}` : "/ProgramsHub";
}

function single(rows) {
  if (rows.length > 1) throw new Error("Ambiguous programme record");
  return rows[0] || null;
}

async function accessFor(userId, key) {
  const [programs, entitlements] = await Promise.all([
    readProgramRows("Programs", { program_key: key }),
    readProgramRows("Entitlements", { user_id: userId }),
  ]);
  const program = single(programs);
  if (!program) return null;
  const plan = entitlements[0]?.plan || "free";
  return { program, plan, locked: !accessible(program, plan) };
}

async function readMembership(userId, program) {
  const rows = await readProgramRows("UserPrograms", { user_id: userId, program_id: program.id });
  return programMembership(rows, userId, program);
}

async function readReflection(query, program) {
  const entry = single(await readProgramRows("JournalEntries", query));
  if (entry && ((entry.content_id && entry.content_id !== program.id) ||
      (entry.content_key && entry.content_key !== program.program_key))) {
    throw new Error("Reflection mismatch");
  }
  return entry;
}

function accessible(item, plan) {
  const tier = item.access_tier || "free";
  const rank = Object.hasOwn(TIER_ORDER, plan) ? TIER_ORDER[plan] : 0;
  return Object.hasOwn(TIER_ORDER, tier) && TIER_ORDER[tier] <= rank;
}

async function loadDay(key, dayNumber) {
  const user = await withTimeout(base44.auth.me({ fresh: true }), 4000);
  if (!user?.id) throw new Error("Account required");
  const access = await accessFor(user.id, key);
  if (!access) return null;
  const { program, locked, plan } = access;
  const [days, tasks] = await Promise.all([
    readProgramRows("ProgramDays", { program_key: key }, "day_number"),
    readProgramRows("ProgramTasks", { program_key: key, day_number: dayNumber }),
  ]);
  const day = single(days.filter(row => row.day_number === dayNumber));
  if (!day) return null;
  if (days.some(row => !Number.isSafeInteger(row.day_number) || row.day_number < 1) ||
      new Set(days.map(row => row.day_number)).size !== days.length) {
    throw new Error("Invalid programme days");
  }
  days.sort((a, b) => a.day_number - b.day_number);
  tasks.sort((a, b) => (a.order_index || a.task_order || 0) - (b.order_index || b.task_order || 0));
  const data = { ...access, userId: user.id, days, day, tasks };
  if (locked) {
    await requireProgramOwner(user.id);
    return data;
  }

  const taskQuery = { user_id: user.id, program_id: program.id, day_number: dayNumber };
  const noteQuery = { user_id: user.id, program_key: key, day_number: dayNumber };
  const keys = [...new Set(tasks.map(task => task.content_key).filter(Boolean))];
  const [membership, completions, entry, content] = await Promise.all([
    readMembership(user.id, program),
    readProgramRows("UserTaskCompletions", taskQuery),
    readReflection(noteQuery, program),
    Promise.all(keys.map(async content_key => single(await readProgramRows("ContentItems", { content_key })))),
  ]);
  await requireProgramOwner(user.id);
  const contentMap = new Map(content.filter(item => item && accessible(item, plan)).map(item => [item.content_key, item]));
  return { ...data, membership, completions, entry, contentMap, taskQuery, noteQuery };
}

function progressPatch(membership, dayNumber, lastDay) {
  if (membership.status === "completed" || membership.current_day > dayNumber) return null;
  const today = new Date().toISOString().split("T")[0];
  const streak = membership.streak_count || 0;
  const last = membership.last_activity_date;
  return {
    current_day: lastDay ? dayNumber : dayNumber + 1,
    status: lastDay ? "completed" : "active",
    completed_at: lastDay ? new Date().toISOString() : null,
    last_activity_date: today,
    streak_count: last === today ? streak || 1 : last === getYesterdayKey() ? streak + 1 : 1,
    is_saved: true,
  };
}

function dayComplete(tasks, completions) {
  const required = tasks.filter(task => !task.is_optional);
  return required.length > 0 && required.every(task => completions.some(row => row.task_id === task.id));
}

async function confirmWrite(entity, query, original, patch, read) {
  const store = base44.entities[entity];
  await requireProgramOwner(query.user_id);
  const result = await withTimeout(original ? store.update(original.id, patch) : store.create({ ...query, ...patch }));
  if (!result?.id || (original && original.id !== result.id) ||
      Object.entries(query).some(([key, value]) => result[key] !== value)) {
    throw new Error("Write could not be confirmed");
  }
  const saved = await read();
  if (saved?.id !== result.id || Object.entries(patch).some(([key, value]) => saved[key] !== value)) {
    throw new Error("Write could not be confirmed");
  }
  return saved;
}

const surface = { background: C.surface, border: `1px solid ${C.hair}`, boxShadow: CLEAN_SHADOW };
const control = "inline-flex items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold";
const primary = { background: C.ink, color: C.surface };
const secondary = { background: C.surface, color: C.ink, border: `1px solid ${C.hair}` };

export default function ProgramDay() {
  const { search } = useLocation();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    document.body.classList.add("fw-clean-page");
    const restore = event => { if (event.persisted) setAttempt(value => value + 1); };
    window.addEventListener("pageshow", restore);
    return () => {
      document.body.classList.remove("fw-clean-page");
      window.removeEventListener("pageshow", restore);
    };
  }, []);

  const params = new URLSearchParams(search);
  const key = params.get("key");
  const day = params.get("day") ?? "1";
  const valid = key?.trim() && params.getAll("key").length === 1 && params.getAll("day").length <= 1 &&
    /^[1-9]\d*$/.test(day) && Number.isSafeInteger(Number(day));
  const back = returnPath(params, key);
  const href = number => `/ProgramDay?${new URLSearchParams({ key, day: number, return_to: back })}`;

  return (
    <div className="fw-clean fw-program-day fw-sheet-safe min-h-screen" style={{ ...CLEAN_BG, color: C.ink }}>
      <style>{CLEAN_CSS + CLEAN_PAGE_CSS + `
        .fw-program-day { overflow-wrap: anywhere; --surface:${C.surface}; --ivory:${C.sunk}; --ivory-dark:${C.sunk};
          --plum:${C.ink}; --mauve:${C.slate}; --rose-dust:${C.crimson}; --rose-dust-subtle:${C.sunk};
          --rose-dust-light:${C.hair}; --sage:${C.ink}; --sage-subtle:${C.sunk}; --sage-light:${C.hair};
          --border:${C.hair}; --shadow-sm:${CLEAN_SHADOW}; }
        .fw-program-day :is(a, button) { min-height: 44px; }
        .fw-program-day :is(a, button, textarea):focus-visible { outline: 3px solid ${C.crimson}; outline-offset: 2px; }
        .fw-program-day :is(a, button, textarea) { scroll-margin: 96px 0 var(--fw-sheet-safe); }
        .fw-program-day button:disabled { opacity: .65; }
        .fw-program-day .day-task > div { opacity: 1 !important; }
        .fw-program-day .day-task :is(p, span) { font-size: .875rem; line-height: 1.5; }
        .fw-program-day .day-task .line-clamp-2 { display: block; }
        .fw-program-day .day-task .ml-\\[3\\.25rem\\] { margin-left: 0; }
        .fw-program-day .day-task [style*="rgb(255, 248, 238)"] { background: ${C.sunk} !important; color: ${C.ink} !important; border-color: ${C.hair} !important; }
        @media (max-height: 480px) { .fw-program-day nav { position: static; } }
      `}</style>
      <div className="mx-auto max-w-4xl px-4 md:px-6">
        <header className="flex flex-wrap items-center gap-2 py-4">
          <a href={back} className={control} style={secondary}><ArrowLeft size={17} /> Back</a>
          <a href="/ProgramsHub" className={control} style={secondary}>Programmes</a>
          <a href="/Today" className="hidden min-h-11 items-center rounded-full px-4 text-sm font-semibold sm:inline-flex" style={secondary}>Today</a>
          <button type="button" className="ml-auto grid w-11 place-items-center rounded-full lg:hidden"
            aria-label="Open programme menu" style={secondary}
            onClick={() => window.dispatchEvent(new CustomEvent("open-nav-drawer"))}>
            <Menu size={20} />
          </button>
        </header>
        {valid ? (
          <Day key={`${search}:${attempt}`} programKey={key} dayNumber={Number(day)} href={href} back={back}
            retry={() => setAttempt(value => value + 1)} />
        ) : <p role="alert">This programme day isn’t available.</p>}
      </div>
    </div>
  );
}

function Day({ programKey, dayNumber, back, href, retry }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [opened, setOpened] = useState([]);
  const [busy, setBusy] = useState("");
  const [failedTask, setFailedTask] = useState(null);
  const [noteError, setNoteError] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [showMilestone, setShowMilestone] = useState(false);
  const [milestoneMessage, setMilestoneMessage] = useState("");
  const [milestoneFailed, setMilestoneFailed] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);
  const pending = useRef(false);
  const dialog = useRef(null);
  const status = useRef(null);

  useEffect(() => {
    let active = true;
    loadDay(programKey, dayNumber).then(result => {
      if (!active) return;
      if (!result) return setError("This programme day isn’t available.");
      setData(result);
      setNote(result.entry?.text || "");
      setShowMilestone(Boolean(getMilestoneKey(result.membership)));
    }).catch(() => {
      if (active) setError("We couldn’t load this day. Please try again.");
    });
    return () => { active = false; };
  }, [programKey, dayNumber]);

  const done = data && !data.locked && dayComplete(data.tasks, data.completions);
  const plan = data?.plan;
  useEffect(() => {
    if (!done) return;
    let active = true;
    const types = new Date().getHours() >= 18 ? ["MEDITATION", "BREATHWORK"] : ["WORKOUT", "BREATHWORK", "MEDITATION"];
    withTimeout(base44.entities.ContentItems.list("-created_date", 200)).then(items => {
      if (active) setSuggestions(items.filter(item => item.content_key && types.includes(item.content_type) && accessible(item, plan)).slice(0, 3));
    }).catch(() => { if (active) setSuggestions([]); });
    return () => { active = false; };
  }, [done, plan]);

  useEffect(() => {
    if (showMilestone) dialog.current?.showModal();
  }, [showMilestone]);

  if (!data) return (
    <div className="py-8">
      <p role={error ? "alert" : "status"}>{error || "Opening your programme…"}</p>
      {error && <button type="button" className={control + " mt-4"} style={primary} onClick={retry}>Try again</button>}
    </div>
  );

  const { program, day, days, tasks, locked, userId, membership, completions, contentMap, entry, taskQuery, noteQuery } = data;
  const next = days.find(row => row.day_number > dayNumber);
  const previous = days.filter(row => row.day_number < dayNumber).at(-1);
  const dayTitle = day.title || day.theme_title || `Day ${dayNumber}`;
  const summary = day.focus || day.theme_description;
  const milestone = getMilestoneKey(membership);
  const progressPending = done && membership?.status !== "completed" && (membership?.current_day || 1) <= dayNumber;
  const resolved = tasks.filter(task => completions?.some(row => row.task_id === task.id));
  const skipped = resolved.filter(task => completions.some(row => row.task_id === task.id && row.skipped)).length;
  const progress = tasks.length ? resolved.length / tasks.length * 100 : 0;
  const minutes = task => contentMap?.get(task.content_key)?.duration_minutes || task.duration_minutes || 0;
  const remaining = tasks.some(minutes)
    ? tasks.filter(task => !resolved.includes(task)).reduce((total, task) => total + minutes(task), 0)
    : Math.round((day.estimated_minutes || 0) * (tasks.length - resolved.length) / Math.max(tasks.length, 1));

  async function run(action, write, failure) {
    if (pending.current || locked) return;
    pending.current = true;
    setBusy(action);
    try {
      const access = await accessFor(userId, programKey);
      if (!access || access.locked || access.program.id !== program.id || access.plan !== plan) {
        setData(null);
        setError("Your programme access has changed. Please try again.");
        return;
      }
      await write();
    } catch {
      try {
        await requireProgramOwner(userId);
        failure();
      } catch {
        setData(null);
        setError("Please check your account and try again.");
      }
    } finally {
      pending.current = false;
      setBusy("");
    }
  }

  function finishTask(taskId, skippedTask = false) {
    if (pending.current || (taskId && !tasks.some(task => task.id === taskId))) return;
    setFailedTask(null);
    run("task", async () => {
      const [current, rows] = await Promise.all([
        readMembership(userId, program),
        readProgramRows("UserTaskCompletions", taskQuery),
      ]);
      let member = current;
      if (membership && membership.id !== member?.id) throw new Error("Membership changed");
      if (!taskId && !dayComplete(tasks, rows)) throw new Error("Progress changed");
      if (!member) {
        member = await saveProgramme(userId, program, null, {
          started_at: new Date().toISOString(), current_day: dayNumber, status: "active", is_saved: true,
        });
      }
      const query = { ...taskQuery, task_id: taskId };
      if (taskId && !rows.some(row => row.task_id === taskId)) {
        const saved = await confirmWrite("UserTaskCompletions", query, null, {
          completed_at: new Date().toISOString(), skipped: skippedTask,
        }, async () => single(await readProgramRows("UserTaskCompletions", query)));
        rows.push(saved);
      }
      setData(old => ({ ...old, membership: member, completions: rows }));
      if (dayComplete(tasks, rows)) {
        const patch = progressPatch(member, dayNumber, !next);
        if (patch) {
          member = await saveProgramme(userId, program, member, patch);
          setData(old => ({ ...old, membership: member }));
          setShowMilestone(Boolean(getMilestoneKey(member)));
        }
      }
      status.current?.focus({ preventScroll: true });
    }, () => setFailedTask({ taskId, skippedTask }));
  }

  function saveNote() {
    if (pending.current) return;
    setNoteError(false);
    setNoteSaved(false);
    run("note", async () => {
      const read = () => readReflection(noteQuery, program);
      const current = await read();
      if (entry && entry.id !== current?.id) throw new Error("Reflection changed");
      if (current?.text === note) {
        setData(old => ({ ...old, entry: current }));
        setNoteSaved(true);
        return;
      }
      if (current && current.text !== entry?.text) throw new Error("Reflection changed");
      const saved = await confirmWrite("JournalEntries", noteQuery, current, {
        ...(current ? {} : { content_id: program.id, content_key: programKey }),
        text: note, session_date: new Date().toISOString().split("T")[0], prompt: day.reflection_prompt || "",
      }, read);
      setData(old => ({ ...old, entry: saved }));
      setNoteSaved(true);
    }, () => setNoteError(true));
  }

  function dismissMilestone() {
    setMilestoneFailed(false);
    setMilestoneMessage("");
    run("milestone", async () => {
      const current = await readMembership(userId, program);
      if (current?.id !== membership.id) throw new Error("Membership changed");
      if (getMilestoneKey(current) !== milestone) {
        setData(old => ({ ...old, membership: current }));
        setShowMilestone(false);
        return;
      }
      const reached = [...new Set([...(current.milestones_reached || []), milestone])];
      const saved = await saveProgramme(userId, program, current, {
        last_milestone_shown: milestone, milestones_reached: reached,
      });
      setData(old => ({ ...old, membership: saved }));
      setShowMilestone(false);
    }, () => {
      setMilestoneFailed(true);
      setMilestoneMessage("We couldn’t save this milestone. Please try again.");
    });
  }

  async function copyMilestone() {
    try {
      await requireProgramOwner(userId);
      const label = milestone === "complete" ? "completed" : `completed ${milestone.replace("_", " ")} of`;
      await navigator.clipboard.writeText(`I just ${label} ${program.title} on FemWell`);
      setMilestoneMessage("Copied!");
    } catch {
      setMilestoneMessage("We couldn’t copy this. Please try again.");
    }
  }

  return (
    <>
      <div className="pb-5 pt-4">
        <h1 className="fw-display flex items-center gap-2">Programme <Heart size={18} /></h1>
        <p className="mt-2 text-sm" style={{ color: C.slate }}>{program.title} · Day {dayNumber}</p>
        <h2 className="fw-heading">{dayTitle}</h2>
      </div>
      <nav aria-label="Programme days" className="sticky top-0 z-20 flex gap-2 rounded-2xl p-2" style={surface}>
        {previous && <a href={href(previous.day_number)} aria-label="Previous day" className={control} style={secondary}><ArrowLeft size={18} /></a>}
        <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto">
          {days.map(row => (
            <a key={row.id} href={href(row.day_number)} aria-current={row === day ? "page" : undefined}
              className={control + " shrink-0"} style={row === day ? primary : secondary}>Day {row.day_number}</a>
          ))}
        </div>
        {next && <a href={href(next.day_number)} aria-label="Next day" className={control} style={secondary}><ArrowRight size={18} /></a>}
      </nav>
      <div className="my-4 flex flex-wrap gap-2">
        <a href={`/ProgramsHub?program_key=${encodeURIComponent(programKey)}`} className={control} style={secondary}>Back to programme</a>
        <a href="/Today" className={control} style={secondary}>Back to Today</a>
      </div>
      <section className="rounded-3xl p-5" style={surface}>
        <h3 className="flex items-center gap-2 text-base"><Sparkles size={18} /> Today’s flow</h3>
        {summary && <p className="mt-2 leading-relaxed">{summary}</p>}
        <div className="mt-3 flex flex-wrap gap-3 text-sm" style={{ color: C.slate }}>
          {day.estimated_minutes > 0 && <span className="flex items-center gap-2"><Clock size={16} /> Around {day.estimated_minutes} minutes</span>}
          {membership?.streak_count > 0 && <span className="flex items-center gap-2"><Flame size={16} /> {membership.streak_count} day streak</span>}
          {isReminderDue(membership?.reminder_time) && <span className="flex items-center gap-2"><Bell size={16} /> Day {dayNumber} is ready</span>}
        </div>
        {!locked && (
          <div className="mt-4 border-t pt-4" style={{ borderColor: C.hair }}>
            <h3 ref={status} tabIndex={-1} className="flex items-center gap-2"><BookOpen size={18} /> Day progress</h3>
            <p role="status" className="my-2 text-sm" style={{ color: C.slate }}>
              {resolved.length - skipped} of {tasks.length} tasks done{skipped > 0 && ` · ${skipped} skipped`} · {Math.max(remaining, 0)} min remaining · {Math.round(progress)}%
            </p>
            <ProgramProgressBar value={progress} label="Day progress" />
          </div>
        )}
      </section>

      {locked ? (
        <section className="mt-6 rounded-3xl p-5" style={surface}>
          <Lock size={24} />
          <h3 className="mt-3 text-lg">This day is included in the {program.access_tier} plan</h3>
          <p className="mt-2" style={{ color: C.slate }}>Preview the day here. To complete tasks and save progress, unlock the guided session.</p>
          <ol className="my-4 space-y-2">
            {tasks.map((task, index) => (
              <li key={task.id}>{index + 1}. {task.label || task.title || `Task ${index + 1}`}</li>
            ))}
          </ol>
          <a href={`/Upgrade?return_to=${encodeURIComponent(href(dayNumber))}`} className={control} style={primary}>Upgrade to unlock</a>
        </section>
      ) : (
        <>
          {failedTask && (
            <div role="alert" className="mt-5">
              <p>We couldn’t confirm your progress. Please try again.</p>
              <button type="button" className={control + " mt-2"} style={secondary} disabled={!!busy}
                onClick={() => finishTask(failedTask.taskId, failedTask.skippedTask)}>Try again</button>
            </div>
          )}
          {progressPending && !failedTask && (
            <div className="mt-5">
              <p>Your tasks are saved. Save your progress to continue.</p>
              <button type="button" className={control + " mt-2"} style={primary} disabled={!!busy}
                onClick={() => finishTask(null)}>Save progress</button>
            </div>
          )}
          {busy === "task" && <p role="status" className="mt-4">Saving progress…</p>}
          <div className="mt-6 space-y-4">
            {!tasks.length && <p>There are no tasks for this day yet.</p>}
            {tasks.map((task, index) => {
              const content = contentMap.get(task.content_key);
              if (task.content_key && !content && !task.external_url && !resolved.includes(task)) return (
                <div key={task.id} className="rounded-2xl p-4" style={surface}>
                  <p>{task.label || task.title || `Task ${index + 1}`}</p>
                  <p style={{ color: C.slate }}>This session is currently unavailable.</p>
                  <button type="button" className={control + " mt-2"} style={secondary} disabled={!!busy}
                    onClick={() => finishTask(task.id, true)}>Skip</button>
                </div>
              );
              return (
                <fieldset key={task.id} className="day-task min-w-0" disabled={!!busy}>
                  <legend className="sr-only">{task.label || task.title || `Task ${index + 1}`}</legend>
                  <ProgramTaskCard
                    task={task}
                    content={content && { ...content, content_key: encodeURIComponent(content.content_key) }}
                    done={resolved.includes(task)}
                    opened={opened.includes(task.id)}
                    index={index}
                    onOpen={() => setOpened(ids => [...ids, task.id])}
                    onComplete={() => finishTask(task.id)}
                    onSkip={() => finishTask(task.id, true)}
                  />
                </fieldset>
              );
            })}
          </div>
          <section className="mt-6 rounded-3xl p-5" style={surface}>
            <h3 className="text-lg">Day reflection</h3>
            <label htmlFor="day-reflection" className="mt-2 block">How did today feel?</label>
            {day.reflection_prompt && <p className="mt-2 italic" id="day-prompt">{day.reflection_prompt}</p>}
            <textarea
              id="day-reflection"
              aria-describedby={day.reflection_prompt ? "day-prompt" : undefined}
              className="mt-3 w-full rounded-2xl p-4 text-base"
              style={{ background: C.sunk, border: `1px solid ${C.hair}` }}
              rows={5}
              placeholder="What helped today? What do you want to carry forward?"
              value={note}
              onChange={event => { setNote(event.target.value); setNoteError(false); setNoteSaved(false); }}
            />
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button type="button" className={control} style={primary} disabled={!!busy} onClick={saveNote}>
                {busy === "note" ? "Saving…" : "Save note"}
              </button>
              {entry && <a href="/Journal" className={control} style={secondary}><BookOpen size={16} /> See this in your Journal</a>}
            </div>
            {noteError && <p role="alert" className="mt-2">We couldn’t confirm your reflection. Your note is still here. Please try again.</p>}
            {noteSaved && entry?.text === note && <p role="status" className="mt-2">Saved to your Journal.</p>}
          </section>
        </>
      )}
      {done && !progressPending && !failedTask && (
        <section className="mt-6 rounded-3xl p-5" style={surface}>
          <h3 className="flex items-center gap-2 text-lg"><Check size={20} /> Day {dayNumber} complete</h3>
          <a className={control + " mt-4"} style={primary} href={next ? href(next.day_number) : back}>
            {next ? "Next day" : "Back to programme"}
          </a>
          {suggestions.length > 0 && (
            <div className="mt-6">
              <h4>Try this now</h4>
              <div className="mt-3 grid gap-3 md:grid-cols-3">
                {suggestions.map(item => (
                  <a key={item.id} href={`/ContentPlayer?key=${encodeURIComponent(item.content_key)}`}
                    className="rounded-2xl p-4" style={{ background: C.sunk }}>
                    <p>{item.title}</p>
                    <p className="mt-1 text-sm" style={{ color: C.slate }}>
                      {item.content_type}{item.duration_minutes > 0 && ` · ${item.duration_minutes} min`}
                    </p>
                  </a>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
      {showMilestone && milestone && (
        <dialog ref={dialog} aria-labelledby="milestone-title" className="m-auto w-[90%] max-w-sm rounded-3xl p-6"
          style={surface} onCancel={event => { event.preventDefault(); dismissMilestone(); }}>
          <Sparkles size={26} color={C.crimson} />
          <h2 id="milestone-title" className="fw-heading mt-3">
            {milestone === "complete" ? "Programme complete!" : `${milestone.replace("_", " ")} together`}
          </h2>
          <p className="mt-2">{program.title} · How do you feel?</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={control} style={primary} disabled={!!busy} onClick={dismissMilestone}>Keep going</button>
            <button type="button" className={control} style={secondary} disabled={!!busy} onClick={copyMilestone}>Share</button>
            {milestoneFailed && <button type="button" className={control} style={secondary} disabled={!!busy}
              onClick={() => setShowMilestone(false)}>Close</button>}
          </div>
          <p role="status" className="mt-2">{milestoneMessage}</p>
        </dialog>
      )}
    </>
  );
}
