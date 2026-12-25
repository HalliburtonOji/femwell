import { useEffect, useRef, useState } from "react";
import { format, isValid, parseISO, subDays } from "date-fns";
import { settingsAccount } from "@/components/profile/profileData";
import { stageRows, saveStageRow, useStageAction } from "./stageData";

export const careDate = () => format(new Date(), "yyyy-MM-dd");
export const validCareDate = date => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  isValid(parseISO(date)) && date <= careDate();

export function recentCareDays(logs, days) {
  const end = careDate();
  const start = format(subDays(new Date(), days - 1), "yyyy-MM-dd");
  return logs.filter(log => log.date >= start && log.date <= end);
}

export function careAverage(logs, field) {
  const values = logs.map(row => row[field]).filter(value => Number.isFinite(value) && value >= 1 && value <= 5);
  return values.length ? (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1) : null;
}

// Manual logging predates these flags. Honour explicit opt-outs and never
// use a failed or partial profile read as permission to write.
export async function dailyPermissions(owner) {
  const rows = await stageRows("UserProfile", owner);
  if (!rows.length || rows.length >= 100) throw new Error("Settings unavailable");
  await settingsAccount(owner);
  return {
    health: rows.every(row => row.consent_health_data == null || row.consent_health_data === true),
    mood: rows.every(row => row.consent_mood_data == null || row.consent_mood_data === true),
  };
}

export function useDailyCare({ owner, name, date, original, defaults, permissions, onSaved, autosave = false }) {
  const [form, setForm] = useState(() => ({
    date,
    ...Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, original?.[key] ?? value])),
  }));
  const [dirty, setDirty] = useState({});
  const [saved, setSaved] = useState(false);
  const [allowed, setAllowed] = useState(permissions);
  const baseline = useRef(original);
  const pending = useRef(new Map());
  const action = useStageAction(owner);
  const { saving, error, run } = action;
  const edit = update => {
    const next = typeof update === "function" ? update(form) : update;
    const patch = Object.fromEntries(Object.entries(next).filter(([key, value]) => key !== "date" && value !== form[key]));
    setForm(next);
    setDirty(previous => ({ ...previous, ...patch }));
    setSaved(false);
  };
  const save = () => {
    if (!allowed.health || !validCareDate(date) || (autosave && !Object.keys(dirty).length)) return;
    const fields = autosave ? { date, ...dirty } : { ...form };
    if (!allowed.mood) {
      delete fields.mood;
      delete fields.energy;
    }
    run(async check => {
      const fresh = await dailyPermissions(owner);
      check();
      setAllowed(fresh);
      if (!fresh.health || (!fresh.mood && ("mood" in fields || "energy" in fields))) {
        if (!fresh.mood) setDirty(previous => Object.fromEntries(Object.entries(previous)
          .filter(([key]) => key !== "mood" && key !== "energy")));
        throw new Error("Permissions changed");
      }
      return saveStageRow({
        entity: name + "DailyLog", ownerId: owner, fields, original: baseline.current, scope: { date },
        pending: pending.current, check,
      });
    }, row => {
      baseline.current = row;
      setDirty(previous => Object.fromEntries(Object.entries(previous).filter(([key, value]) => fields[key] !== value)));
      setSaved(true);
      onSaved?.(row);
    });
  };
  useEffect(() => {
    if (!autosave || saving || error || !Object.keys(dirty).length) return;
    const timer = setTimeout(save, "notes" in dirty ? 600 : 150);
    return () => clearTimeout(timer);
  }, [autosave, dirty, saving, error]);
  return { form, edit, save, saving, error, allowed, pending: !!Object.keys(dirty).length,
    saved: saved && !Object.keys(dirty).length };
}
