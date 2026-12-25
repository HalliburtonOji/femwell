import { useLayoutEffect, useRef } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Link } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { UI } from "@/components/journal/Editorial";
import { useScrollLock } from "@/utils/useScrollLock";

const backdrop = {
  position: "fixed", inset: 0, zIndex: 130,
  display: "flex", alignItems: "flex-end", justifyContent: "center",
  background: "rgba(39,31,42,.32)", backdropFilter: "blur(5px)",
};
const sheet = {
  width: "100%", maxWidth: 480,
  maxHeight: "calc(100dvh - 16px)", overflowY: "auto",
  overscrollBehavior: "contain",
  background: "linear-gradient(160deg, #FFFFFF 0%, #FBFAF8 72%, #F7FAF7 100%)",
  border: "1px solid rgba(168,137,63,.22)", borderBottom: 0,
  borderRadius: "28px 28px 0 0",
  padding: "22px 20px calc(22px + env(safe-area-inset-bottom, 0px))",
  boxShadow: "0 -12px 38px rgba(43,34,44,.16)",
};
const mainLink = {
  display: "block", width: "100%", textAlign: "center", padding: "13px 16px",
  minHeight: 46, borderRadius: 999, background: "#504252", color: "#FFFFFF",
  fontFamily: UI, fontSize: 14, fontWeight: 700, textDecoration: "none",
};
const closeButton = {
  width: "100%", padding: "12px 16px", minHeight: 44, borderRadius: 999,
  border: "1px solid rgba(80,66,82,.24)", background: "#FFFFFF",
  color: "#504252", fontFamily: UI, fontSize: 14, fontWeight: 700, cursor: "pointer",
};

export default function ProfileDataModals({ showExport, showDelete, onCloseExport, onCloseDelete }) {
  const open = showExport || showDelete;
  const onClose = showExport ? onCloseExport : onCloseDelete;
  const dialogRef = useRef(null);
  const opener = useRef(null);
  const clickedButton = useRef(null);
  useScrollLock(open);

  useLayoutEffect(() => {
    if (open) {
      opener.current = clickedButton.current || document.activeElement;
      clickedButton.current = null;
      return;
    }
    // Safari doesn't focus a tapped button. Keep its identity for this click only.
    let clearClick;
    const captureButton = event => {
      clearTimeout(clearClick);
      clickedButton.current = event.target.closest?.("button");
      clearClick = setTimeout(() => { clickedButton.current = null; }, 0);
    };
    document.addEventListener("click", captureButton, true);
    return () => document.removeEventListener("click", captureButton, true);
  }, [open]);

  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay style={backdrop} onClick={event => {
          if (event.target === event.currentTarget) onClose();
        }}>
          <Dialog.Content
            ref={dialogRef}
            className="fw-sheet-safe"
            style={sheet}
            aria-modal="true"
            onPointerDownOutside={event => event.preventDefault()}
            onOpenAutoFocus={event => {
              event.preventDefault();
              dialogRef.current?.focus({ preventScroll: true });
            }}
            onCloseAutoFocus={event => {
              event.preventDefault();
              if (!dialogRef.current && opener.current?.isConnected) {
                opener.current.focus({ preventScroll: true });
              }
            }}
          >
            <Dialog.Title asChild>
              <h3 style={{
                fontSize: 27, fontFamily: "Cormorant Garamond, Georgia, serif",
                color: showExport ? "#504252" : "#8D303B", fontWeight: 600, margin: "0 0 6px",
              }}>
                {showExport ? "Your data, yours to take" : "Delete my data"}
              </h3>
            </Dialog.Title>
            <Dialog.Description style={{ fontFamily: UI, fontSize: 14, color: "#5C515D", lineHeight: 1.55, margin: "0 0 16px" }}>
              {showExport
                ? "Settings can prepare a data file. Doctor Export makes a separate health summary."
                : "Review the records Settings can remove, or write to support about permanent account deletion. Nothing is deleted by opening the review."}
            </Dialog.Description>
            {showExport ? (
              <>
                <Link to={`${createPageUrl("Settings")}?section=privacy`} state={{ fromProfile: true }}
                  onClick={onCloseExport} style={{ ...mainLink, marginBottom: 9 }}>
                  Open data controls
                </Link>
                <Link to={createPageUrl("DoctorExport")} onClick={onCloseExport} style={{
                  display: "block", textAlign: "center", fontFamily: UI, color: "#504252",
                  padding: "9px 12px", marginBottom: 8, textDecoration: "underline", textUnderlineOffset: 3,
                }}>
                  Open Doctor Export
                </Link>
              </>
            ) : (
              <>
                <Link to={`${createPageUrl("Settings")}?section=privacy#account-deletion`} state={{ fromProfile: true }}
                  onClick={onCloseDelete} style={{ ...mainLink, background: "#8D303B", marginBottom: 10 }}>
                  Review deletion options
                </Link>
                <a href="mailto:support@femwells.com?subject=FemWell%20data%20deletion%20request" style={{
                  ...mainLink, color: "#8D303B", background: "transparent", textDecoration: "underline", textUnderlineOffset: 3,
                }}>
                  Write to support
                </a>
              </>
            )}
            <Dialog.Close type="button" style={closeButton}>Close</Dialog.Close>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
