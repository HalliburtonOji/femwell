import { useLayoutEffect, useRef } from "react";

// Serialize read/modify/write sequences between tabs on this device. The
// fallback still protects multiple mounted tools in the same document.
const writes = new Map();
export function withHealthLock(owner, action) {
  if (!owner) return Promise.reject(new Error("Account unavailable"));
  const key = JSON.stringify(["femwell:health", owner]);
  if (globalThis.navigator?.locks?.request) return navigator.locks.request(key, action);
  const previous = writes.get(key) || Promise.resolve();
  const pending = previous.catch(() => {}).then(action);
  writes.set(key, pending);
  const clear = () => { if (writes.get(key) === pending) writes.delete(key); };
  pending.then(clear, clear);
  return pending;
}

// A return from another tab/device can invalidate both the selected day's
// data and an open draft's original record. Refresh only the mounted reader.
export function useHealthRefresh(owner, onRefresh) {
  const refresh = useRef(onRefresh);
  useLayoutEffect(() => { refresh.current = onRefresh; }, [onRefresh]);
  useLayoutEffect(() => {
    let hidden = document.hidden;
    let timer;
    let changed = new Set();
    const schedule = sources => {
      if (!sources) changed = null;
      else if (changed) sources.forEach(source => changed.add(source));
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (document.hidden) return;
        const affected = changed ? [...changed] : null;
        changed = new Set();
        refresh.current(affected);
      }, 50);
    };
    const onReturn = event => {
      if (event.type === "pageshow" && !event.persisted) return;
      if (document.hidden) { hidden = true; return; }
      if (hidden || event.type === "pageshow") schedule(null);
      hidden = false;
    };
    const confirmed = event => {
      const { ownerId, entities } = event.detail || {};
      if (ownerId === owner && Array.isArray(entities) && entities.length) schedule(entities);
    };
    const profile = () => schedule(["UserProfile"]);
    const checkin = event => { if (event.detail?.ownerId === owner) schedule(["DailyCheckins"]); };
    window.addEventListener("pageshow", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("femwell:offline-confirmed", confirmed);
    window.addEventListener("femwell:checkin-saved", checkin);
    window.addEventListener("femwell:profile-updated", profile);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pageshow", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("femwell:offline-confirmed", confirmed);
      window.removeEventListener("femwell:checkin-saved", checkin);
      window.removeEventListener("femwell:profile-updated", profile);
    };
  }, [owner]);
}
