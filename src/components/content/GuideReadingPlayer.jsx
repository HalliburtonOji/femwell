import { BookOpen } from "lucide-react";
import ManualCompleteButton from "@/components/sessions/ManualCompleteButton";

export default function GuideReadingPlayer({ item, user }) {
  const content = [item.summary, item.description].find(value => typeof value === "string" && value.trim());
  const readTime = Number.isFinite(item.duration_minutes) && item.duration_minutes > 0 ? item.duration_minutes :
    Math.max(1, Math.round((content || "").split(/\s+/).length / 200));

  return (
    <div className="space-y-5">
      {/* Header card */}
      <div className="rounded-2xl p-5" style={{ backgroundColor: "var(--rose-dust-subtle)", border: "1px solid var(--rose-dust-light)" }}>
        <div className="flex items-center gap-2 mb-2">
          <BookOpen className="w-4 h-4" style={{ color: "var(--rose-dust)" }} />
          <span className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--rose-dust)" }}>Guide</span>
        </div>
        <p className="text-xs" style={{ color: "var(--mauve)" }}>~{readTime} min read</p>
      </div>

      {/* Content */}
      <div className="rounded-2xl p-5 space-y-4" style={{ backgroundColor: "var(--surface)", border: "1px solid var(--border)", boxShadow: "var(--shadow-sm)" }}>
        <p className="text-sm leading-relaxed" style={{ color: "var(--plum)", lineHeight: 1.8 }}>
          {content || "No content available."}
        </p>

        {item.safety_notes && (
          <div className="rounded-xl p-3" style={{ backgroundColor: "#FFF8EE", border: "1px solid #F5DFA8" }}>
            <p className="text-xs font-semibold mb-1" style={{ color: "#7A5A20" }}>Safety notes</p>
            <p className="text-xs" style={{ color: "#7A5A20" }}>{item.safety_notes}</p>
          </div>
        )}
      </div>

      {/* Complete button */}
      {content && user?.id && item.id && <ManualCompleteButton
        key={JSON.stringify([user.id, item.id])} user={user} item={item}
        label="I've read this" completedLabel="Guide complete" durationSeconds={Math.round(readTime * 60)}
      />}
    </div>
  );
}
