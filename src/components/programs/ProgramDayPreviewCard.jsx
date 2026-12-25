import { useId } from "react";
import { C, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import { BookOpen, CheckCircle2, ChevronDown, ChevronUp, Clock, ExternalLink, Headphones, Lock, Play } from "lucide-react";

const statuses = { completed: "Done", current: "Today", upcoming: "Upcoming" };
const divider = { borderTop: `1px solid ${C.hair}` };

export default function ProgramDayPreviewCard({ day, tasks, expanded, onToggle, openHref, status = "upcoming" }) {
  const previewId = useId();
  const readCount = tasks.filter(task => task.task_type === "READ").length;
  const externalCount = tasks.filter(task => task.external_url).length;
  const sessionCount = tasks.filter(task => task.content_key).length;
  const title = day.title || day.theme_title || `Day ${day.day_number}`;
  const summary = day.focus || day.theme_description;

  return (
    <article id={`day-${day.day_number}`} tabIndex={-1} className="rounded-2xl" style={{
      background: C.surface,
      border: `1px solid ${status === "current" ? C.goldHair : C.hair}`,
      boxShadow: CLEAN_SHADOW,
      color: C.ink,
    }}>
      <a href={openHref} className="flex items-start gap-3 rounded-2xl p-4 md:p-5">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full"
          style={{ background: status === "current" ? C.ink : C.sunk, color: status === "current" ? C.surface : C.ink }}>
          {status === "completed" && <CheckCircle2 size={20} aria-hidden />}
          {status === "upcoming" && <Lock size={18} aria-hidden />}
          {status === "current" && <span className="font-semibold">{day.day_number}</span>}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold">{title}</h3>
            <span className="rounded-full px-2 py-1 text-sm" style={{ background: C.sunk }}>{statuses[status]}</span>
            {day.estimated_minutes > 0 && (
              <span className="inline-flex items-center gap-1 text-sm" style={{ color: C.slate }}>
                <Clock size={15} aria-hidden /> {day.estimated_minutes} min
              </span>
            )}
          </div>
          {summary && <p className="mt-1 text-sm leading-relaxed" style={{ color: C.slate }}>{summary}</p>}
          <div className="mt-2 flex flex-wrap gap-3 text-sm" style={{ color: C.slate }}>
            {sessionCount > 0 && (
              <span className="inline-flex items-center gap-1"><Headphones size={16} aria-hidden /> {sessionCount} audio</span>
            )}
            {externalCount > 0 && (
              <span className="inline-flex items-center gap-1"><Play size={16} aria-hidden /> {externalCount} video</span>
            )}
            {readCount > 0 && (
              <span className="inline-flex items-center gap-1"><BookOpen size={16} aria-hidden /> {readCount} read</span>
            )}
          </div>
        </div>
      </a>

      <div className="flex flex-wrap items-center gap-2 px-4 py-3 md:px-5" style={divider}>
        <a href={openHref} aria-label={`Open day ${day.day_number}`}
          className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold"
          style={{ background: C.ink, color: C.surface }}>
          Open day
        </a>
        <button type="button" onClick={onToggle} aria-expanded={expanded} aria-controls={previewId}
          aria-label={`Preview day ${day.day_number}`}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold"
          style={{ background: C.sunk, color: C.ink }}>
          {expanded ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
          Preview
        </button>
      </div>

      <div id={previewId} hidden={!expanded} className="space-y-3 px-4 pb-4 pt-3 md:px-5 md:pb-5" style={divider}>
        <ol className="space-y-2">
          {tasks.map((task, i) => (
            <li key={task.id} className="flex items-start gap-2.5 text-sm">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full font-semibold" style={{ background: C.sunk }}>
                {i + 1}
              </span>
              <span className="min-w-0 leading-relaxed">{task.label || task.title || `Step ${i + 1}`}</span>
              {task.external_url && <ExternalLink size={16} className="mt-1 shrink-0" aria-label="External resource" />}
            </li>
          ))}
        </ol>
        {day.reflection_prompt && (
          <div className="rounded-xl p-3" style={{ background: C.sunk }}>
            <p className="mb-1 text-sm font-semibold">Reflection prompt</p>
            <p className="text-sm italic leading-relaxed">{day.reflection_prompt}</p>
          </div>
        )}
      </div>
    </article>
  );
}
