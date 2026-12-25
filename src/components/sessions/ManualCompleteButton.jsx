import { useEffect, useState } from "react";
import { CheckCircle, Undo2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";

export default function ManualCompleteButton({ item, user, source = "CONTENT_PLAYER", durationSeconds = 0, onDone }) {
  const [state, setstate] = useState("idle"); // idle | saving | done | undoing
  const [recordId, setRecordId] = useState(null);
  const [canUndo, setCanUndo] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!canUndo) return;
    const timer = setTimeout(() => setCanUndo(false), 8000);
    return () => clearTimeout(timer);
  }, [canUndo]);

  const checkOwner = async () => {
    const owner = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
    if (!user?.id || owner?.id !== user.id) throw new Error("Account changed");
  };

  const handleComplete = async () => {
    setstate("saving");
    setError("");
    let record;
    try {
      await checkOwner();
      const res = await withTimeout(base44.functions.invoke("markSessionComplete", {
        content_id: item.id,
        content_key: item.content_key,
        duration_seconds: durationSeconds,
        target_seconds: item.target_seconds || 0,
        completion_source: source,
      }), 12000, "Session log");
      record = res.data?.record;
      if (res.data?.success !== true || !record?.id || record.user_id !== user.id ||
          record.content_id !== item.id || record.is_deleted !== false) {
        throw new Error("Missing session receipt");
      }
      await checkOwner();
    } catch {
      setstate("idle");
      setError("Couldn’t confirm your session. Try again.");
      return;
    }
    setRecordId(record.id);
    setstate("done");
    setCanUndo(true);
    onDone?.(record);
  };

  const handleUndo = async () => {
    setstate("undoing");
    setError("");
    try {
      await checkOwner();
      const result = await withTimeout(base44.entities.ContentHistory.update(recordId, { is_deleted: true }));
      if (result?.id !== recordId || result.user_id !== user.id || result.is_deleted !== true) {
        throw new Error("Missing undo receipt");
      }
    } catch {
      setstate("done");
      setError("Couldn’t confirm undo. Try again.");
      setCanUndo(true);
      return;
    }
    setCanUndo(false);
    setstate("idle");
    setRecordId(null);
  };

  if (state === "done" || state === "undoing") {
    return (
      <div className="flex items-center flex-wrap gap-2">
        <div className="flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium"
          style={{ backgroundColor: "var(--sage-subtle)", color: "var(--sage)" }}>
          <CheckCircle className="w-4 h-4" />
          {state === "undoing" ? "Undoing…" : error ? "Check log" : "Logged"}
        </div>
        {error && <span role="alert">{error}</span>}
        {(canUndo || error) && (
          <button
            onClick={handleUndo}
            disabled={state === "undoing"}
            type="button"
            className="flex items-center gap-1 px-3 py-2 rounded-full text-xs transition-colors"
            style={{ backgroundColor: "var(--ivory-dark)", color: "var(--mauve)", minHeight: 44 }}
          >
            <Undo2 className="w-3 h-3" /> Undo
          </button>
        )}
      </div>
    );
  }

  return (
    <><button
      type="button"
      onClick={handleComplete}
      disabled={state === "saving"}
      className="flex items-center gap-2 px-4 py-2.5 rounded-full text-sm font-medium transition-colors disabled:opacity-60"
      style={{ backgroundColor: "var(--rose-dust-subtle)", color: "var(--rose-dust)", minHeight: 44 }}
    >
      <CheckCircle className="w-4 h-4" />
      {state === "saving" ? "Saving..." : "Mark as Complete"}
    </button>
    {error && <span role="alert">{error}</span>}</>
  );
}
