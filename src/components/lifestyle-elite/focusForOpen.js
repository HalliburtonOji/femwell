// Safari touch activation leaves buttons unfocused. Let the sheet capture
// the exact trigger without moving the page before the modal opens.
export function focusForOpen(open) {
  return event => {
    event.currentTarget.focus({ preventScroll: true });
    open?.(event);
  };
}
