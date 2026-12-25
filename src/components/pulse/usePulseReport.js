import { useCallback, useEffect, useRef, useState } from "react";
import { useLocalDay } from "@/hooks/useLocalDay";
import { useHealthRefresh } from "@/utils/healthWrites";
import { loadPulse } from "./pulseData";

export function usePulseReport(owner, weeklyLimit = 1) {
  const day = useLocalDay();
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const revision = useRef(0);
  const lastLoad = useRef(null);

  const retry = useCallback(() => {
    // Invalidate the previous read immediately, even before React runs cleanup.
    revision.current++;
    setData(null);
    setError(false);
    setAttempt(revision.current);
  }, []);

  useHealthRefresh(owner, sources => {
    // A return after midnight already started the new day's read.
    if (!sources && lastLoad.current?.day === day && Date.now() - lastLoad.current.started < 250) return;
    retry();
  });

  useEffect(() => {
    let active = true;
    lastLoad.current = { day, started: Date.now() };
    setError(false);
    loadPulse(owner, weeklyLimit, day).then(snapshot => {
      if (active && revision.current === attempt) setData(snapshot);
    }).catch(() => {
      if (active && revision.current === attempt) setError(true);
    });
    return () => { active = false; };
  }, [owner, weeklyLimit, day, attempt]);

  return { data: data?.today === day ? data : null, error, retry };
}
