import * as Dialog from "@radix-ui/react-dialog";
import { C, CLEAN_BG, CLEAN_CSS, CLEAN_SHADOW } from "@/components/brand/cleanTokens";

const controls = `
  .fw-journal-dialog {color:${C.ink};overflow-wrap:anywhere}
  .fw-journal-dialog button {min-height:44px;min-width:44px;box-sizing:border-box;text-shadow:none!important}
  .fw-journal-dialog button:focus-visible,.fw-journal-dialog a:focus-visible,
  .fw-journal-dialog input:focus-visible,.fw-journal-dialog textarea:focus-visible {
    outline:2px solid ${C.ink};outline-offset:2px
  }
  .fw-journal-dialog input:not([type=checkbox]),.fw-journal-dialog textarea {
    background:${C.sunk}!important;color:${C.ink}!important;border-color:${C.hair}!important;
    border-radius:12px!important;font-size:16px!important
  }
  .fw-journal-dialog [role=alert] {color:${C.crimson};line-height:1.5}
  .fw-journal-dialog [aria-pressed=true] {border-color:${C.ink}!important}
  .fw-journal-dialog .fw-dialog-cap {box-shadow:${CLEAN_SHADOW}}
  .fw-journal-dialog [style*="text-shadow"] {text-shadow:none!important}
`;

export default function JournalDialog({ title, onClose, children, full = false, busy = false, focusSelector, restoreFocus, style }) {
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(25,21,16,.32)" }} />
        <Dialog.Content aria-label={title} aria-describedby={undefined} className="fw-clean fw-journal-dialog fw-sheet-safe"
          onCloseAutoFocus={event => {
            if (restoreFocus) {
              event.preventDefault();
              restoreFocus();
            }
          }}
          onOpenAutoFocus={event => {
            const target = focusSelector && event.currentTarget?.querySelector(focusSelector);
            if (target) {
              event.preventDefault();
              target.focus({ preventScroll: true });
            }
          }}
          style={{
            position: "fixed", zIndex: 10001, insetInline: 0, margin: "auto",
            boxSizing: "border-box", overflowY: "auto", overscrollBehavior: "contain",
            padding: "20px 18px max(24px, env(safe-area-inset-bottom))",
            ...(full ? { ...CLEAN_BG, insetBlock: 0 }
              : { background: C.surface, maxWidth: 520, borderRadius: "24px 24px 0 0", bottom: 0,
                boxShadow: CLEAN_SHADOW, maxHeight: "88dvh" }),
            ...style,
          }}>
          <style>{CLEAN_CSS}{controls}</style>
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
