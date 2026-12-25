import { useLayoutEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Star, X, BookOpen, Loader2 } from "lucide-react";
import { withTimeout } from "@/utils/safeEntity";
import { verifySessionOwner } from "./sessionAudio";

const MOOD_OPTIONS = [
  { value: 1, label: "1", desc: "Low" },
  { value: 2, label: "2", desc: "Okay" },
  { value: 3, label: "3", desc: "Good" },
  { value: 4, label: "4", desc: "Great" },
  { value: 5, label: "5", desc: "Amazing" },
];

const SUGGESTED_TAGS = ["calm", "focused", "peaceful", "energised", "emotional", "grateful", "sleepy", "clear-headed"];

export default function SessionReviewModal({ item, user, onClose }) {
  return <Review key={JSON.stringify([user?.id, item?.id])} item={item} user={user} onClose={onClose} />;
}

function Review({ item, user, onClose }) {
  const [step, setStep] = useState("rating");
  const [stars, setStars] = useState(0);
  const [hoverStars, setHoverStars] = useState(0);
  const [review, setReview] = useState("");
  const [mood, setMood] = useState(null);
  const [journalText, setJournalText] = useState("");
  const [selectedTags, setSelectedTags] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [journalSaved, setJournalSaved] = useState(false);
  const sequence = useRef(0);
  const locked = useRef(false);
  const pending = useRef(null);
  const closeButton = useRef(null);
  useLayoutEffect(() => {
    const previous = document.activeElement;
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      sequence.current++;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  const toggleTag = (tag) => setSelectedTags((prev) => prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]);

  const save = async (name, fields) => {
    if (!user?.id || !item?.id || locked.current) return;
    const request = ++sequence.current;
    const active = () => request === sequence.current;
    locked.current = true;
    setSaving(true);
    setError("");
    try {
      await verifySessionOwner(user.id);
      if (!active()) return;
      const entity = base44.entities[name];
      const payload = { user_id: user.id, content_id: item.id, content_key: item.content_key || "", ...fields };
      if (!pending.current) {
        const created_at = new Date().toISOString();
        const body = { ...payload, created_at, ...(name === "JournalEntries" ? { session_date: created_at } : {}) };
        pending.current = { body };
        const receipt = await withTimeout(entity.create(body), 6000, "Save review");
        if (!active()) return;
        if (!receipt?.id || receipt.error || receipt.ok === false || receipt.success === false ||
            (receipt.user_id && receipt.user_id !== user.id) || (receipt.content_id && receipt.content_id !== item.id)) {
          throw new Error("Unconfirmed review");
        }
        pending.current.id = receipt.id;
      }
      const { body, id } = pending.current;
      const matches = row => Object.entries(payload).every(([key, value]) =>
        Array.isArray(value) ? JSON.stringify(row[key]) === JSON.stringify(value) : row[key] === value);
      if (!matches(body)) throw new Error("Review changed");
      await verifySessionOwner(user.id);
      if (!active()) return;
      const query = { user_id: user.id, content_id: item.id, ...(id ? { id } : { created_at: body.created_at }) };
      const rows = await withTimeout(entity.filter(query, "-created_date", 2), 6000, "Confirm review");
      await verifySessionOwner(user.id);
      if (!active()) return;
      const row = rows?.[0];
      if (!Array.isArray(rows) || rows.length !== 1 || rows.error || rows.failed || rows.partial ||
          !row?.id || row.error || row.ok === false || row.success === false ||
          (id ? row.id !== id : row.created_at !== body.created_at) || !matches(row) ||
          (body.session_date && row.session_date !== body.session_date)) throw new Error("Unconfirmed review");
      pending.current = null;
      if (name === "JournalEntries") setJournalSaved(true);
      setStep(name === "ContentRatings" ? "journal" : "done");
    } catch {
      if (active()) setError("We couldn’t confirm this save. Your words are still here. Try again.");
    } finally {
      locked.current = false;
      if (active()) setSaving(false);
    }
  };

  const saveRating = () => stars && save("ContentRatings", { stars, review: review.trim() });
  const saveJournal = () => save("JournalEntries", {
    text: journalText.trim(), ...(mood ? { mood_rating: mood } : {}), tags: selectedTags,
  });
  const skipJournal = () => setStep("done");

  const inputStyle = { width: "100%", border: "1px solid var(--border)", borderRadius: 12, padding: "8px 12px", fontSize: 13, color: "var(--plum)", backgroundColor: "var(--ivory)", outline: "none", resize: "none", boxSizing: "border-box" };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center px-4 pb-4 sm:pb-0" style={{ backgroundColor: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)" }}>
      <div role="dialog" aria-modal="true" aria-label="Session review" className="w-full max-w-md rounded-3xl overflow-y-auto" style={{ maxHeight:"90dvh", backgroundColor: "var(--surface)", boxShadow: "var(--shadow-lg)" }}>
        <div className="flex items-center justify-between px-5 pt-5 pb-1">
          <div className="flex items-center gap-2">
            <BookOpen style={{ width: 16, height: 16, color: "var(--rose-dust)" }} />
            <span className="text-sm font-semibold" style={{ color: "var(--plum)" }}>
              {step === "rating" ? "Rate your session" : step === "journal" ? "Journal" : "All done"}
            </span>
          </div>
          <button ref={closeButton} onClick={onClose} disabled={saving} aria-label="Close review" className="w-11 h-11 rounded-full flex items-center justify-center" style={{ backgroundColor: "var(--ivory-dark)", border: "none", cursor: "pointer" }}>
            <X style={{ width: 14, height: 14, color: "var(--mauve)" }} />
          </button>
        </div>

        <div className="px-5 pb-6 pt-3">
          {error && <p role="alert">{error}</p>}
          {step === "rating" && (
            <div className="flex flex-col gap-4">
              <p className="text-xs -mt-1" style={{ color: "var(--mauve)" }}>How was <span className="font-medium" style={{ color: "var(--plum)" }}>{item.title}</span>?</p>
              <div className="flex justify-center gap-2">
                {[1, 2, 3, 4, 5].map((s) => (
                  <button key={s} aria-label={`${s} stars`} aria-pressed={stars === s} disabled={saving || !!pending.current} onMouseEnter={() => setHoverStars(s)} onMouseLeave={() => setHoverStars(0)} onClick={() => setStars(s)} className="transition-transform hover:scale-110" style={{ background: "none", border: "none", cursor: "pointer" }}>
                    <Star className="w-9 h-9" fill={(hoverStars || stars) >= s ? "#f59e0b" : "none"} stroke={(hoverStars || stars) >= s ? "#f59e0b" : "var(--border)"} />
                  </button>
                ))}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: "var(--mauve)" }}>Leave a note (optional)</label>
                <textarea rows={3} aria-label="Leave a note" readOnly={saving || !!pending.current} placeholder="What did you enjoy? Any thoughts..." value={review} onChange={(e) => setReview(e.target.value)} style={inputStyle} />
              </div>
              <button onClick={saveRating} disabled={!stars || saving}
                className="w-full py-3 rounded-2xl font-semibold text-sm flex items-center justify-center gap-2"
                style={{ backgroundColor: "var(--rose-dust)", color: "white", border: "none", cursor: "pointer", opacity: (!stars || saving) ? 0.5 : 1 }}>
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {saving ? "Saving..." : "Submit Rating"}
              </button>
              <button disabled={saving} onClick={onClose} className="text-center text-xs" style={{ color: "var(--mauve)", background: "none", border: "none", cursor: "pointer" }}>Skip</button>
            </div>
          )}

          {step === "journal" && (
            <div className="flex flex-col gap-4">
              <p className="text-xs -mt-1" style={{ color: "var(--mauve)" }}>Take a moment to capture how you feel.</p>
              <div>
                <label className="block text-xs font-medium mb-2" style={{ color: "var(--mauve)" }}>Your mood right now</label>
                <div className="flex justify-between gap-1">
                  {MOOD_OPTIONS.map((m) => (
                    <button key={m.value} disabled={saving || !!pending.current} aria-pressed={mood === m.value} onClick={() => setMood(m.value)}
                      className="flex flex-col items-center gap-0.5 flex-1 py-2 rounded-xl transition-all"
                      style={{ border: mood === m.value ? "1.5px solid var(--rose-dust)" : "1px solid var(--border)", backgroundColor: mood === m.value ? "var(--rose-dust-subtle)" : "var(--ivory)", cursor: "pointer" }}>
                      <span className="text-lg font-bold" style={{ color: mood === m.value ? "var(--rose-dust)" : "var(--mauve)" }}>{m.label}</span>
                      <span className="text-[10px]" style={{ color: "var(--mauve)" }}>{m.desc}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: "var(--mauve)" }}>Write your thoughts</label>
                <textarea rows={4} aria-label="Write your thoughts" readOnly={saving || !!pending.current} placeholder="How do you feel after this session? Any insights, sensations or reflections..." value={journalText} onChange={(e) => setJournalText(e.target.value)} style={inputStyle} />
              </div>
              <div>
                <label className="block text-xs font-medium mb-2" style={{ color: "var(--mauve)" }}>Tags</label>
                <div className="flex flex-wrap gap-1.5">
                  {SUGGESTED_TAGS.map((tag) => (
                    <button key={tag} disabled={saving || !!pending.current} aria-pressed={selectedTags.includes(tag)} onClick={() => toggleTag(tag)}
                      className="px-3 py-1 rounded-full text-xs font-medium transition-all"
                      style={{ backgroundColor: selectedTags.includes(tag) ? "var(--rose-dust)" : "var(--rose-dust-subtle)", color: selectedTags.includes(tag) ? "white" : "var(--rose-dust)", border: "none", cursor: "pointer" }}>
                      {tag}
                    </button>
                  ))}
                </div>
              </div>
              <button onClick={saveJournal} disabled={saving || (!journalText.trim() && !mood)}
                className="w-full py-3 rounded-2xl font-semibold text-sm flex items-center justify-center gap-2"
                style={{ backgroundColor: "var(--rose-dust)", color: "white", border: "none", cursor: "pointer", opacity: saving ? 0.5 : 1 }}>
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {saving ? "Saving..." : "Save Journal Entry"}
              </button>
              <button disabled={saving} onClick={skipJournal} className="text-center text-xs" style={{ color: "var(--mauve)", background: "none", border: "none", cursor: "pointer" }}>Skip journaling</button>
            </div>
          )}

          {step === "done" && (
            <div className="flex flex-col items-center gap-4 py-4 text-center">
              <div className="w-12 h-12 rounded-2xl flex items-center justify-center" style={{ backgroundColor: "var(--rose-dust-subtle)" }}>
                <span style={{ fontSize: 24 }}>&#10003;</span>
              </div>
              <p className="font-semibold" style={{ color: "var(--plum)" }}>Thank you</p>
              <p className="text-sm" style={{ color: "var(--mauve)" }}>{journalSaved ? "Your rating and reflection are saved." : "Your rating is saved."}</p>
              <button onClick={onClose} className="w-full py-3 rounded-2xl font-semibold text-sm"
                style={{ backgroundColor: "var(--rose-dust)", color: "white", border: "none", cursor: "pointer" }}>
                Close
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
