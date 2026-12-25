import { useSyncExternalStore } from "react";
import { addDays, format, startOfDay } from "date-fns";

const listeners = new Set();
let timer;
let current;

function syncDay() {
  clearTimeout(timer);
  if (document.hidden) return;
  const now = new Date();
  const day = format(now, "yyyy-MM-dd");
  // Use the next local midnight. A calendar day can be 23 or 25 hours.
  timer = setTimeout(syncDay, startOfDay(addDays(now, 1)).getTime() - now.getTime());
  if (day === current) return;
  current = day;
  for (const notify of listeners) notify();
}

function subscribe(notify) {
  listeners.add(notify);
  if (listeners.size === 1) {
    document.addEventListener("visibilitychange", syncDay);
    window.addEventListener("focus", syncDay);
    window.addEventListener("pageshow", syncDay);
    syncDay();
  }
  return () => {
    listeners.delete(notify);
    if (listeners.size) return;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", syncDay);
    window.removeEventListener("focus", syncDay);
    window.removeEventListener("pageshow", syncDay);
    current = undefined;
  };
}

const snapshot = () => current ?? format(new Date(), "yyyy-MM-dd");

export function useLocalDay() {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
