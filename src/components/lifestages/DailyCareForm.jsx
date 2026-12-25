import { useCallback } from "react";
import { careDate, dailyPermissions, useDailyCare, validCareDate } from "./dailyCare";
import { stageRows, useStageRead } from "./stageData";
import StageStatus from "./StageStatus";
import SupportMetricSlider from "./SupportMetricSlider";

const fields = {
  Pregnancy: [
    ["energy", "Energy", 3], ["mood", "Mood", 3], ["sleep_quality", "Sleep quality", 3],
    ["nausea", "Nausea (1=none, 5=severe)", 1], ["pelvic_pain", "Pelvic discomfort", 1],
    ["swelling", "Swelling", 1],
  ],
  Menopause: [
    ["hot_flashes", "Hot flashes (1=none, 5=severe)", 1], ["night_sweats", "Night sweats", 1],
    ["sleep_quality", "Sleep quality", 3], ["mood", "Mood", 3], ["energy", "Energy", 3],
  ],
};

export function DailyPermissions({ permissions }) {
  if (permissions.health && permissions.mood) return null;
  return <p role="status">
    {permissions.health ? "Mood and energy are paused." : "Health logging is paused."}{" "}
    <a href="/Settings?section=privacy">Review consent</a>
  </p>;
}

export default function DailyCareForm({ owner, name, date = careDate(), onClose, autosave = false }) {
  const stage = name.toLowerCase();
  const load = useCallback(async () => {
    if (!validCareDate(date)) throw new Error("Invalid day");
    const profiles = await stageRows(name + "Profile", owner, {}, "-created_date", 2);
    if (profiles.length > 1) throw new Error("Multiple profiles");
    if (!profiles.length) return { setup: true };
    const [logs, permissions] = await Promise.all([
      stageRows(name + "DailyLog", owner, { date }, "-date", 2), dailyPermissions(owner),
    ]);
    if (logs.length > 1) throw new Error("Multiple daily logs");
    return { original: logs[0], permissions };
  }, [date, name, owner]);
  const state = useStageRead(owner, load);
  if (!state.data) return <StageStatus state={state} label={stage + " log"} />;
  if (state.data.setup) return <div style={{ textAlign: "center", padding: "16px 8px" }}>
    <p>Set up {stage} support to log here.</p>
    <a href={"/LifeStageCare?tab=" + stage + "&section=setup"} onClick={onClose}
      style={{ display: "inline-flex", alignItems: "center", minHeight: 44, textDecoration: "underline" }}>
      Set up {stage} support
    </a>
  </div>;
  return <DailyFields key={date} owner={owner} name={name} date={date} autosave={autosave} {...state.data} />;
}

function DailyFields({ owner, name, date, autosave, original, permissions }) {
  const defaults = Object.fromEntries(fields[name].map(([field, , value]) => [field, value]));
  const daily = useDailyCare({ owner, name, date, original, permissions, autosave, defaults: { ...defaults, notes: "" } });
  const { form, edit, saving, saved, allowed, error } = daily;
  const update = (key, value) => edit({ ...form, [key]: value });
  return <>
    <p style={{ fontSize: 12, fontWeight: 700, marginBottom: 12 }}>{name} daily log · {date}</p>
    <DailyPermissions permissions={allowed} />
    <fieldset disabled={!allowed.health || (saving && !autosave)} style={{ display: "grid", gap: 14, minWidth: 0 }}>
      {fields[name].map(([field, label]) => (
        <fieldset key={field} disabled={!allowed.mood && ["mood", "energy"].includes(field)} style={{ minWidth: 0 }}>
          <SupportMetricSlider label={label} value={form[field]} onChange={value => update(field, value)} />
        </fieldset>
      ))}
      <textarea value={form.notes} onChange={event => update("notes", event.target.value)}
        placeholder="Notes (optional)" aria-label={name + " notes"} rows={3}
        style={{ width: "100%", fontSize: 16, padding: 10, border: "1px solid var(--border)", borderRadius: 12 }} />
      {(!autosave || daily.pending) && <button type="button" onClick={daily.save} disabled={saving}
        style={{ padding: 12, borderRadius: 999, color: "#fff", background: "#504252" }}>
        {saving ? "Saving…" : error ? "Try again" : "Save " + name.toLowerCase() + " log"}
      </button>}
    </fieldset>
    {error && <p role="alert">{error}</p>}
    {saved && <p role="status">Saved</p>}
    {autosave && saving && <p role="status">Saving…</p>}
  </>;
}
