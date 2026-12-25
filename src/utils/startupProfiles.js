import { readProfileRows } from "./userProfile";

// A lazy initial tab starts its own read only after a fresh account check.
// Let startup consumers join it briefly. A slow import cannot hold onboarding
// or device reminders indefinitely, and settled responses are never cached.
export function createStartupProfiles(owner) {
  let pending;
  let release;
  let timer;
  let cancelled = false;
  let started = false;

  const read = () => {
    if (cancelled) return Promise.reject(new Error("Account changed"));
    if (pending) return pending;
    if (started) return readProfileRows(owner);
    started = true;
    const ready = new Promise(resolve => {
      release = resolve;
      timer = setTimeout(resolve, 650);
    });
    pending = ready.then(() => {
      clearTimeout(timer);
      release = null;
      if (cancelled) throw new Error("Account changed");
      return readProfileRows(owner);
    }).then(rows => {
      if (cancelled) throw new Error("Account changed");
      return rows;
    }).finally(() => { pending = null; });
    return pending;
  };
  return {
    read,
    start() {
      const request = read();
      release?.();
      return request;
    },
    cancel() {
      cancelled = true;
      release?.();
    },
  };
}
