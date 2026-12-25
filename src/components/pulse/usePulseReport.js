import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { loadPulse } from "./pulseData";

export function usePulseReport(owner, weeklyLimit = 1) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const revision = useRef(0);

  const retry = useCallback(() => {
    // Invalidate the previous read immediately, even before React runs cleanup.
    revision.current++;
    setData(null);
    setError(false);
    setAttempt(revision.current);
  }, []);

  useLayoutEffect(() => {
    const saved = event => {
      if (event.detail?.ownerId === owner) retry();
    };
    window.addEventListener("femwell:checkin-saved", saved);
    return () => window.removeEventListener("femwell:checkin-saved", saved);
  }, [owner, retry]);

  useEffect(() => {
    let active = true;
    loadPulse(owner, weeklyLimit).then(snapshot => {
      if (active && revision.current === attempt) setData(snapshot);
    }).catch(() => {
      if (active && revision.current === attempt) setError(true);
    });
    return () => { active = false; };
  }, [owner, weeklyLimit, attempt]);

  return { data, error, retry };
}
