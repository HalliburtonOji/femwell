import { useRef } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowLeft, X } from "lucide-react";
import { C, CLEAN_BG, CLEAN_SHADOW } from "@/components/brand/cleanTokens";

export default function ProfileSheet({ title, children, onClose, busy = false, full = false, opener }) {
  const trigger = useRef(opener || document.activeElement);
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay style={{ position: "fixed", inset: 0, background: "rgba(25,21,16,.34)", zIndex: 9991 }} />
        <Dialog.Content
          className="fw-clean fw-profile fw-profile-sheet" aria-describedby={undefined}
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true });
          }}
          style={{
            position: "fixed", inset: full ? 0 : "auto 0 0", zIndex: 9992, margin: "auto",
            maxWidth: full ? undefined : 480, maxHeight: full ? undefined : "88dvh",
            background: C.surface, ...(full ? CLEAN_BG : {}), borderRadius: full ? 0 : "24px 24px 0 0",
            boxShadow: CLEAN_SHADOW, overflowY: "auto", overscrollBehavior: "contain",
            padding: "0 18px max(24px, env(safe-area-inset-bottom))",
          }}>
          <div style={{ margin: "auto", maxWidth: 480 }}>
            <div style={{ position: "sticky", top: 0, zIndex: 1, background: full ? C.ground : C.surface,
              display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12,
              padding: "max(16px, env(safe-area-inset-top)) 0 12px" }}>
              <Dialog.Title style={{ fontSize: 25, margin: 0, color: C.ink }}>{title}</Dialog.Title>
              <button aria-label={full ? "Back" : "Close"} onClick={onClose} disabled={busy}
                style={{ width: 44, flexShrink: 0, borderRadius: 24, background: C.sunk, border: "1px solid " + C.hair,
                  color: C.ink, display: "grid", placeItems: "center" }}>
                {full ? <ArrowLeft size={18} /> : <X size={18} />}
              </button>
            </div>
            {children}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
