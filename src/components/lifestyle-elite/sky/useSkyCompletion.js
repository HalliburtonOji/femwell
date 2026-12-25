import { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { classifyRedWhite } from "@/lib/astrology/redWhite";
import { getMoonPhase } from "@/utils/astrology";
import { plusUnlocked } from "@/config/plusTier";
import { validSkyBirthday } from "./skyCompletion";
import { settingsAccount } from "@/components/profile/profileData";
import { withTimeout } from "@/utils/safeEntity";

const EMPTY = { letter: null, unlocked: false, rw: null, loading: false, letterError: "", cycleError: "" };

async function readOwned(entity, query, sort, size) {
  const rows = await withTimeout(entity.filter(query, sort, size), 6000, "Sky history");
  const failed = value => !value || value.error || value.partial || value.failed || value.partialFailure ||
    value.ok === false || value.success === false || ["partial", "failed", "error"].includes(value.status);
  if (!Array.isArray(rows) || failed(rows) || rows.length > size) throw new Error("Incomplete sky history");
  const owned = rows.filter(row => row?.user_id === query.user_id);
  if (owned.some(row => failed(row) || row.hidden || row.is_hidden || row.deleted || row.is_deleted ||
    row.archived || row.removed || row.visibility === "hidden" ||
    (row.owner_id != null && row.owner_id !== query.user_id))) throw new Error("Unverified sky history");
  return owned;
}

export default function useSkyCompletion(user, enabled) {
  const userId = enabled ? user?.id : null;
  const [state, setState] = useState({ ...EMPTY, owner: null });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let cancelled = false;
    if (!userId) { setState({ ...EMPTY, owner: null }); return; }
    setState({ ...EMPTY, owner: userId, loading: true });
    (async () => {
      await settingsAccount(userId);
      if (cancelled) return;
      const [cycles, entitlements, letters] = await Promise.allSettled([
        readOwned(base44.entities.CycleEvents, { user_id: userId }, "-date", 100),
        readOwned(base44.entities.Entitlements, { user_id: userId }, "-updated_at", 1),
        readOwned(base44.entities.AtelierLetters, { user_id: userId, draft: false }, "-month", 24),
      ]);
      if (cancelled) return;
      await settingsAccount(userId);
      if (cancelled) return;
      const events = cycles.status === "fulfilled" ? cycles.value : [];
      const starts = events.filter(row => ["period_start", "periodstart"].includes(String(row.type).toLowerCase()) && validSkyBirthday(row.date));
      const unique = [...new Map(starts.map(row => [row.date, row])).values()].sort((a,b) => b.date.localeCompare(a.date)).slice(0,6);
      const rw = classifyRedWhite(unique.map(row=>({...row,date:`${row.date}T12:00:00`})), getMoonPhase);
      // Even one or two starts are useful observations, not an invented pattern.
      rw.bleeds_at_phases = unique.map(row => getMoonPhase(new Date(`${row.date}T12:00:00`))?.key || "unknown");
      const plans = entitlements.status === "fulfilled" ? entitlements.value : [];
      const hasPlan = ["plus", "pro", "premium"].includes(String(plans[0]?.plan || "").toLowerCase());
      const published = letters.status === "fulfilled" ? letters.value.filter(row => row.draft === false) : [];
      setState({ owner: userId, loading: false, rw, unlocked: plusUnlocked(hasPlan, !!user?.is_operator), letter: published[0] || null,
        cycleError: cycles.status === "rejected" ? "Your cycle dates didn't load. Try again?" : "",
        letterError: letters.status === "rejected" || entitlements.status === "rejected" ? "Your monthly letter didn't load. Try again?" : "" });
    })().catch(() => {
      if (!cancelled) setState({ ...EMPTY, owner: userId,
        cycleError: "Your cycle dates didn't load. Try again?", letterError: "Your monthly letter didn't load. Try again?" });
    });
    return () => { cancelled = true; };
  }, [userId, user?.is_operator, revision]);
  return { ...(state.owner === userId ? state : { ...EMPTY, loading: !!userId }), retry: () => setRevision(value => value + 1) };
}
