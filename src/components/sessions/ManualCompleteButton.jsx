import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CheckCircle, Undo2 } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";

export default function ManualCompleteButton({
  item, user, source = "CONTENT_PLAYER", durationSeconds = 0, onDone,
  label = "Mark as Complete", completedLabel = "Logged",
}) {
  const [state, setstate] = useState("idle"); // idle | saving | done | undoing
  const [recordId, setRecordId] = useState(null);
  const [canUndo, setCanUndo] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);
  const busy = useRef(false);
  useLayoutEffect(() => () => { request.current++; }, [user?.id, item?.id]);

  useEffect(() => {
    if (!canUndo) return;
    const timer = setTimeout(() => setCanUndo(false), 8000);
    return () => clearTimeout(timer);
  }, [canUndo]);

  const checkOwner = async () => {
    const owner = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
    if (!user?.id || owner?.id !== user.id || owner.error || owner.success === false || owner.ok === false) throw new Error("Account changed");
  };

  const handleComplete = async () => {
    if (busy.current || !item?.id || !user?.id) return;
    busy.current = true;
    const sequence = ++request.current;
    setstate("saving");
    setError("");
    let record;
    try {
      await checkOwner();
      if (sequence !== request.current) return;
      const res = await withTimeout(base44.functions.invoke("markSessionComplete", {
        user_id: user.id,
        content_id: item.id,
        content_key: item.content_key,
        duration_seconds: durationSeconds,
        target_seconds: item.target_seconds || 0,
        completion_source: source,
      }), 12000, "Session log");
      record = res.data?.record;
      if (res.data?.success !== true || res.data.error || res.data.ok === false || !record?.id ||
          record.error || record.ok === false || record.success === false || record.user_id !== user.id ||
          (record.content_key && record.content_key !== item.content_key) ||
          record.content_id !== item.id || record.is_deleted !== false) {
        throw new Error("Missing session receipt");
      }
      await checkOwner();
      if (sequence !== request.current) return;
    } catch {
      if (sequence !== request.current) return;
      setstate("idle");
      setError("Couldn’t confirm your session. Try again.");
      return;
    } finally {
      busy.current = false;
    }
    setRecordId(record.id);
    setstate("done");
    setCanUndo(true);
    onDone?.(record);
  };

  const handleUndo = async () => {
    if (busy.current || !recordId) return;
    busy.current = true;
    const sequence = ++request.current;
    setstate("undoing");
    setError("");
    try {
      const readRecord = async () => {
        const rows = await withTimeout(base44.entities.ContentHistory.filter({
          id: recordId, user_id: user.id, content_id: item.id,
        }, "-created_date", 2));
        const row = rows?.[0];
        if (!Array.isArray(rows) || rows.length !== 1 || rows.error || rows.failed ||
            row?.id !== recordId || row.user_id !== user.id || row.content_id !== item.id ||
            row.error || row.ok === false || row.success === false || typeof row.is_deleted !== "boolean") {
          throw new Error("Missing session");
        }
        return row;
      };
      await checkOwner();
      if (sequence !== request.current) return;
      const before = await readRecord();
      await checkOwner();
      if (sequence !== request.current) return;
      if (!before.is_deleted) {
        const result = await withTimeout(base44.entities.ContentHistory.update(recordId, { is_deleted: true }));
        if (result?.id !== recordId || result.user_id !== user.id || result.is_deleted !== true ||
            result.error || result.success === false || result.ok === false) {
          throw new Error("Missing undo receipt");
        }
        await checkOwner();
        if (sequence !== request.current) return;
        const confirmed = await readRecord();
        await checkOwner();
        if (sequence !== request.current) return;
        if (!confirmed.is_deleted) throw new Error("Undo unconfirmed");
      }
    } catch {
      if (sequence !== request.current) return;
      setstate("done");
      setError("Couldn’t confirm undo. Try again.");
      setCanUndo(true);
      return;
    } finally {
      busy.current = false;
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
          {state === "undoing" ? "Undoing…" : error ? "Check log" : completedLabel}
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
      {state === "saving" ? "Saving..." : label}
    </button>
    {error && <span role="alert">{error}</span>}</>
  );
}
