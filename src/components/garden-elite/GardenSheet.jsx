import { useRef } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { C, CLEAN_SHADOW } from "@/components/brand/cleanTokens";

export default function GardenSheet({ title, eyebrow, onClose, children, busy = false, opener }) {
  const previous = useRef(document.activeElement);
  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay style={{ position: "fixed", inset: 0, background: "rgba(25,21,16,.36)", zIndex: 1300 }} />
      <Dialog.Content className="fw-clean fw-garden fw-garden-sheet" aria-describedby={undefined}
        onCloseAutoFocus={event => {
          event.preventDefault();
          (opener?.current || previous.current)?.focus({ preventScroll: true });
        }}
        style={{
          position: "fixed", zIndex: 1301, inset: "auto 0 0", margin: "auto", maxWidth: 480,
          maxHeight: "88dvh", overflowY: "auto", overscrollBehavior: "contain", background: C.surface,
          borderRadius: "24px 24px 0 0", padding: "0 20px max(24px, env(safe-area-inset-bottom))",
          boxShadow: CLEAN_SHADOW, color: C.ink,
        }}>
        <div style={{ position: "sticky", top: 0, zIndex: 1, display: "flex", alignItems: "center", gap: 12,
          background: C.surface, padding: "18px 0 14px" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <span style={{ font: "700 13px/1.4 system-ui", color: "#42634c" }}>{eyebrow}</span>
            <Dialog.Title style={{ font: '600 24px/1.2 "FemWell Editorial", Georgia, serif', overflowWrap: "anywhere", margin: 0 }}>{title}</Dialog.Title>
          </div>
          <Dialog.Close aria-label="Close" disabled={busy} style={{ width: 44, height: 44, flexShrink: 0,
            display: "grid", placeItems: "center", background: C.sunk, border: "1px solid " + C.hair, borderRadius: 22 }}>
            <X size={18} />
          </Dialog.Close>
        </div>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
