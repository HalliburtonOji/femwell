import { lazy, Suspense, useEffect, useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";
import { C, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import JessErrorBoundary from "@/components/jess/JessErrorBoundary";
import { useScrollLock } from "@/utils/useScrollLock";

// JessDemoPanel filters private [JESS CONTEXT] messages from live and resumed chats.
const JessDemoPanel = lazy(() => import("./JessDemoPanel"));

export default function AssistantOverlay({ open, onClose, initialPrompt, initialDraft }) {
  useScrollLock(open);
  const dialogRef = useRef(null);
  const closeRef = useRef(null);

  useLayoutEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const previous = document.activeElement;
    closeRef.current.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      if (active !== document.body && !dialog.contains(active)) return;
      // Let another sheet or destination claim focus first.
      queueMicrotask(() => {
        if (previous?.isConnected && document.activeElement === document.body) {
          previous.focus({ preventScroll: true });
        }
      });
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = (event) => {
      if (event.defaultPrevented || event.isComposing || !["Tab", "Escape"].includes(event.key)) return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const nested = dialog.querySelector('[role="dialog"][aria-modal="true"]');
      if (event.key === "Escape") {
        // JessSettingsSheet handles Escape itself. Other panels use the overlay's close action.
        if (nested?.getAttribute("aria-label") === "Jess settings") return;
        event.preventDefault();
        onClose();
        return;
      }
      const scope = nested || dialog;
      const controls = [...scope.querySelectorAll("button, a[href], input, textarea, select, [tabindex]")]
        .filter(node => node.tabIndex >= 0 && !node.matches(":disabled") &&
          !node.closest('[hidden], [inert], [aria-hidden="true"]') &&
          node.checkVisibility?.({ visibilityProperty: true }) !== false);
      const first = controls[0];
      const last = controls[controls.length - 1];
      const active = document.activeElement;
      if (!controls.includes(active) || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    // Page-local Jess instances also close on navigation. Layout broadcasts a
    // separate close notification without fromNav when its own onClose runs.
    const closeFromNav = (event) => {
      if (event.detail?.fromNav) onClose();
    };
    window.addEventListener("keydown", handler);
    window.addEventListener("fw_close_assistant", closeFromNav);
    return () => {
      window.removeEventListener("keydown", handler);
      window.removeEventListener("fw_close_assistant", closeFromNav);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      {/* Keep the bottom nav tappable while Jess is open. */}
      <div
        aria-hidden="true"
        onClick={onClose}
        style={{
          position: "fixed", inset: "0 0 var(--fw-nav-h) 0", zIndex: 90,
          backgroundColor: "rgba(42,32,53,0.42)",
          backdropFilter: "blur(8px)",
        }}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Jess"
        style={{
          position: "fixed",
          inset: "max(env(safe-area-inset-top),12px) 12px max(var(--fw-sheet-safe), 12px)",
          zIndex: 91,
          backgroundColor: C.surface,
          border: `1px solid ${C.hair}`,
          borderRadius: 28,
          boxShadow: CLEAN_SHADOW,
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/* JessDemoPanel reserves 60px at the right of its header for this button. */}
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Close Jess"
          style={{
            position: "absolute",
            top: "max(env(safe-area-inset-top), 14px)",
            right: 14,
            zIndex: 5,
            width: 36, height: 36, borderRadius: 9999, border: `1px solid ${C.hair}`,
            backgroundColor: C.surface,
            color: C.ink,
            cursor: "pointer",
            display: "flex", alignItems: "center", justifyContent: "center",
            boxShadow: CLEAN_SHADOW,
          }}
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
        <div style={{ flex: 1, minHeight: 0 }}>
          <JessErrorBoundary variant="panel" label="AssistantOverlay">
            <Suspense fallback={
              <div role="status" style={{ padding: 24, color: C.ink }}>Opening Jess…</div>
            }>
              <JessDemoPanel initialPrompt={initialPrompt} initialDraft={initialDraft} />
            </Suspense>
          </JessErrorBoundary>
        </div>
      </div>
    </>
  );
}
