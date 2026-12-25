import { lazy, Suspense, useLayoutEffect, useRef } from "react";
import { X } from "lucide-react";
import { C, CLEAN_SHADOW } from "@/components/brand/cleanTokens";
import JessErrorBoundary from "@/components/jess/JessErrorBoundary";
import { useScrollLock } from "@/utils/useScrollLock";

// JessDemoPanel filters private [JESS CONTEXT] messages from live and resumed chats.
const JessDemoPanel = lazy(() => import("./JessDemoPanel"));

const modal = '[role="dialog"][aria-modal="true"]';
const opener = {
  "Past conversations": "Past conversations",
  "Jess settings": "Jess settings",
  "Jess voice mode": "Talk to Jess",
};

function nestedClose(dialog) {
  const label = dialog.getAttribute("aria-label");
  if (label === "Past conversations") return dialog.querySelector('button[aria-label="Close"]');
  // Supported voice mode uses Done to stop listening and save the session.
  return dialog.querySelector("button");
}

function focusable(node) {
  return node.tabIndex >= 0 && !node.matches(":disabled") &&
    !node.closest('[hidden], [inert], [aria-hidden="true"]') &&
    node.checkVisibility?.({ visibilityProperty: true }) !== false;
}

export default function AssistantOverlay({ open, onClose, expectedOwnerId, initialPrompt, initialDraft, initialView }) {
  useScrollLock(open);
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const closeAction = useRef(onClose);
  useLayoutEffect(() => {
    closeAction.current = onClose;
  }, [onClose]);

  useLayoutEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const previous = document.activeElement;
    closeRef.current.focus({ preventScroll: true });

    // The lazy panel owns its dialogs. Track their mounts, including dismissal
    // by a backdrop, a saved setting or selection of a past conversation.
    let nested = null;
    let trigger = null;
    let suspended = [];
    const syncNested = () => {
      const next = dialog.querySelector(modal);
      if (next === nested) return;
      suspended.forEach(node => { node.inert = false; });
      suspended = [];
      nested = next;
      if (nested) {
        const label = opener[nested.getAttribute("aria-label")];
        trigger = dialog.querySelector(`header button[aria-label="${label}"]`);
        // Keep the settings backdrop tappable while excluding the chat
        // and outer close button from keyboard and screen reader navigation.
        const backdrop = label === "Jess settings" ? nested.previousElementSibling : null;
        suspended = [closeRef.current, ...nested.parentElement.children]
          .filter(node => node !== nested && node !== backdrop && !node.inert);
        suspended.forEach(node => { node.inert = true; });
        nestedClose(nested)?.focus({ preventScroll: true });
      } else {
        const target = trigger?.isConnected ? trigger : closeRef.current;
        target?.focus({ preventScroll: true });
        trigger = null;
      }
    };
    const observer = new MutationObserver(syncNested);
    observer.observe(dialog, { childList: true, subtree: true });
    syncNested();

    const viewport = window.visualViewport;
    const resize = () => {
      const covered = window.innerHeight - viewport.height - viewport.offsetTop;
      dialog.style.setProperty("--jess-top", `${viewport.offsetTop}px`);
      dialog.style.setProperty("--jess-bottom", `${Math.max(0, covered)}px`);
      dialog.style.setProperty("--jess-height", `${viewport.height}px`);
    };
    if (viewport) {
      resize();
      viewport.addEventListener("resize", resize);
      viewport.addEventListener("scroll", resize);
    }

    const handler = (event) => {
      if (event.defaultPrevented || event.isComposing || !["Tab", "Escape"].includes(event.key)) return;
      const active = document.activeElement;
      if (!dialog.contains(active) && active.closest(modal)) return;
      syncNested();
      if (event.key === "Escape") {
        // JessSettingsSheet already handles Escape on window.
        if (nested?.getAttribute("aria-label") === "Jess settings") return;
        event.preventDefault();
        if (event.repeat) return;
        if (nested) nestedClose(nested)?.click();
        else closeAction.current();
        return;
      }
      const scope = nested || dialog;
      const controls = [...scope.querySelectorAll("button, a[href], input, textarea, select, [tabindex]")]
        .filter(focusable);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!controls.includes(active) || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    // Page-local Jess instances also close on navigation. Layout broadcasts a
    // separate close notification without fromNav when its own onClose runs.
    const closeFromNav = (event) => {
      if (event.detail?.fromNav) closeAction.current();
    };
    window.addEventListener("keydown", handler);
    window.addEventListener("fw_close_assistant", closeFromNav);
    return () => {
      observer.disconnect();
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
      window.removeEventListener("keydown", handler);
      window.removeEventListener("fw_close_assistant", closeFromNav);
      const active = document.activeElement;
      if (active !== document.body && !dialog.contains(active)) return;
      // Let another sheet or destination claim focus first.
      queueMicrotask(() => {
        if (document.activeElement !== document.body) return;
        const target = previous?.isConnected && focusable(previous) ? previous :
          document.querySelector('nav[aria-label="Primary"] button[aria-label="Open Jess"]');
        target?.focus({ preventScroll: true });
      });
    };
  }, [open]);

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
        className="fw-jess-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="Jess"
        style={{
          position: "fixed",
          top: "calc(var(--jess-top, 0px) + max(env(safe-area-inset-top), 12px))",
          bottom: "max(var(--fw-sheet-safe, 112px), calc(var(--jess-bottom, 0px) + 12px))",
          left: 12,
          right: 12,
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
        <style>{`
          .fw-jess-overlay :focus-visible { outline: 2px solid ${C.crimson} !important; outline-offset: -2px; }
          .fw-jess-overlay input { min-width: 0; font-size: 16px !important; }
          .fw-jess-overlay [aria-label="Jess settings"][role="dialog"] {
            --nav-clearance: max(0px, var(--fw-nav-h, 96px) - var(--jess-bottom, 0px));
            bottom: calc(var(--jess-bottom, 0px) + var(--nav-clearance)) !important;
            max-height: calc(var(--jess-height, 100dvh) - var(--nav-clearance) - 12px) !important;
          }
          @media (max-width: 430px) {
            .fw-jess-overlay .jess-shell > header {
              flex-wrap: wrap;
              gap: 4px !important;
              padding-left: 8px !important;
              padding-bottom: 8px !important;
            }
            .fw-jess-overlay .jess-shell > header > div:nth-child(3) {
              order: 1;
              flex: 1 0 100% !important;
              overflow-wrap: anywhere;
            }
            .fw-jess-overlay .jess-shell > header > button { min-height: 44px !important; }
            .fw-jess-overlay .jess-shell > [role="tablist"] > button { min-width: 0; }
          }
        `}</style>
        {/* JessDemoPanel reserves 60px at the right of its header for this button. */}
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="Close Jess"
          style={{
            position: "absolute",
            top: 12,
            right: 10,
            zIndex: 5,
            width: 44, height: 44, borderRadius: 9999, border: `1px solid ${C.hair}`,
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
              <div role="status" style={{ padding: "24px 64px 24px 24px", color: C.ink }}>Opening Jess…</div>
            }>
              <JessDemoPanel key={expectedOwnerId} expectedOwnerId={expectedOwnerId} initialPrompt={initialPrompt}
                initialDraft={initialDraft} initialView={initialView} />
            </Suspense>
          </JessErrorBoundary>
        </div>
      </div>
    </>
  );
}
