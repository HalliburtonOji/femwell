import { useEffect, useState } from "react";
import { useAuth } from "@/lib/AuthContext";
import { verifyOwner } from "@/components/trends/trendData";
import { useLocalDay } from "@/hooks/useLocalDay";

// The cards are used by both Pulse routes. A retained user object after
// sign-out must never keep earlier readings visible or trigger another read.
export function usePulseCardRows(userId, read) {
  const day = useLocalDay();
  const { user, isAuthenticated } = useAuth();
  const owner = isAuthenticated && userId && user?.id === userId ? userId : null;
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setResult(null);
    if (!owner) return;
    async function load() {
      try {
        await verifyOwner(owner);
        if (!active) return;
        const rows = await read(owner);
        await verifyOwner(owner);
        if (active) setResult({ owner, day, rows });
      } catch {
        if (active) setResult({ owner, day, failed: true });
      }
    }
    load();
    return () => { active = false; };
  }, [owner, read, attempt, day]);

  return {
    owner,
    rows: owner && result?.owner === owner && result.day === day ? result.rows : null,
    failed: !!owner && result?.owner === owner && result.day === day && result.failed,
    retry: () => { setResult(null); setAttempt(n => n + 1); },
  };
}
