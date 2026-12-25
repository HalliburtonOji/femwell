// Keep requests independent of the UI so an opener can run before the logger loads.
let _state = { open: false, type: null, ctx: null, savedEvent: null, savedType: null, sequence: 0 };
const _subs = new Set();
function _notify() { for (const fn of _subs) fn(); }

export function isCalendarRequest(ctx) {
  return ctx?.scope === "today-calendar" || ctx?.scope === "planner-calendar";
}

/**
 * Programmatically open the logger. Pass a type id to skip the
 * type grid and go straight to that form. Valid types:
 *   habit · task · med · meal · event · ritual · hydration · note
 *   · checkin · symptom
 *
 * Optional second arg `ctx` = { date, time, scope } lets a caller (e.g. the
 * calendar day-tap or the Planner time-slot) prefill the target date/time.
 * BACKWARD COMPATIBLE: omitted → ctx is null and every existing call-site
 * (openLogger(), openLogger("symptom")) behaves exactly as before (today/now).
 */
export function openLogger(type, ctx) {
  _state = { open: true, type: type || null, ctx: ctx || null, savedEvent: null, savedType: null, sequence: _state.sequence + 1 };
  _notify();
}
export function closeLogger(savedEvent = null, savedType = null) {
  _state = { open: false, type: null, ctx: null, savedEvent: savedType === "event" ? savedEvent : null, savedType, sequence: _state.sequence };
  _notify();
}
/** External subscription to the logger singleton. Returns an unsubscribe fn. */
export function subscribeLoggerState(fn) {
  _subs.add(fn);
  return () => _subs.delete(fn);
}
/** Read the current logger singleton state. */
export function getLoggerState() {
  return _state;
}
