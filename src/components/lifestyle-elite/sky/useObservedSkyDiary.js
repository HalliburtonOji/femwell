import { useEffect, useState } from "react";
import { base44 } from "@/api/base44Client";
import { settingsAccount } from "@/components/profile/profileData";
import { withTimeout } from "@/utils/safeEntity";
import { validSkyBirthday } from "./skyCompletion";

const EMPTY = { owner: null, loading: false, periodStarts: [], readings: [], readingError: "", cycleError: "" };
const missingReading = "Your earlier readings couldn’t load.";
const missingCycle = "Your cycle dates couldn’t load.";

function validDiaryDate(value) {
  if (typeof value !== "string" || !validSkyBirthday(value.slice(0, 10))) return false;
  return value.length === 10 || (value[10] === "T" && Number.isFinite(Date.parse(value)));
}

function incomplete(value) {
  return !value || value.error || value.partial || value.failed || value.partialFailure ||
    value.success === false || value.ok === false || ["partial", "error", "failed"].includes(value.status);
}

async function readHistory(entity, owner, dateField, size) {
  const rows = await withTimeout(entity.filter({ user_id: owner }, "-" + dateField, size), 6000, "Sky diary");
  if (!Array.isArray(rows) || incomplete(rows) || rows.length > size ||
      rows.some(row => incomplete(row) || typeof row.id !== "string" || !row.id.trim() ||
        row.user_id !== owner || (row.owner_id != null && row.owner_id !== owner) ||
        row.hidden || row.is_hidden || row.removed || row.deleted || row.is_deleted || row.archived ||
        row.visibility === "hidden" || !validDiaryDate(row[dateField]) ||
        (row.tags != null && (!Array.isArray(row.tags) || row.tags.some(tag =>
          typeof tag === "string" && tag.startsWith("user:") && tag !== "user:" + owner)))) ||
      new Set(rows.map(row => row.id)).size !== rows.length) throw new Error("Unverified diary");
  return rows;
}

export default function useObservedSkyDiary(userId) {
  const [state, setState] = useState(EMPTY);
  useEffect(() => {
    let cancelled = false;
    if (!userId) { setState(EMPTY); return; }
    setState({ ...EMPTY, owner: userId, loading: true });
    async function load() {
      try {
        await settingsAccount(userId);
        if (cancelled) return;
        const [cycles, readings] = await Promise.allSettled([
          readHistory(base44.entities.CycleEvents, userId, "date", 36),
          readHistory(base44.entities.HoroscopeReading, userId, "reading_date", 12),
        ]);
        if (cancelled) return;
        await settingsAccount(userId);
        if (cancelled) return;
        const starts = cycles.status === "fulfilled" ? cycles.value
          .filter(row => ["period_start", "periodstart"].includes(String(row.type || "").toLowerCase()))
          .map(raw => ({ date: new Date(`${raw.date.slice(0, 10)}T12:00:00`), raw }))
          .sort((a, b) => b.date - a.date).slice(0, 12) : [];
        setState({ owner: userId, loading: false, periodStarts: starts,
          readings: readings.status === "fulfilled" ? readings.value : [],
          readingError: readings.status === "rejected" ? missingReading : "",
          cycleError: cycles.status === "rejected" ? missingCycle : "" });
      } catch {
        if (!cancelled) setState({ ...EMPTY, owner: userId, readingError: missingReading, cycleError: missingCycle });
      }
    }
    load();
    return () => { cancelled = true; };
  }, [userId]);
  return state.owner === userId ? state : { ...EMPTY, loading: !!userId };
}
