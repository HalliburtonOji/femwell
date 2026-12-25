import { useState } from "react";
import { careDate, useDailyCare } from "./dailyCare";
import { toast } from "sonner";
import { useStageWriter } from "./stageData";

function draft(defaults, row) {
  return Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, row?.[key] ?? value]));
}

export default function useCareForms(user, initial, name, setupDefaults, logDefaults, accountProfile) {
  const [profile, setProfile] = useState(initial.profile);
  const [logs, setLogs] = useState(initial.logs);
  const [profileForm, setProfileForm] = useState(() => draft(setupDefaults, profile));
  const [date] = useState(careDate);
  const setup = useStageWriter(user.id);
  const daily = useDailyCare({
    owner: user.id, name, date, defaults: logDefaults, original: logs.find(row => row.date === date),
    permissions: { health: accountProfile?.consent_health_data !== false, mood: accountProfile?.consent_mood_data !== false },
    onSaved: row => {
      setLogs(previous => [row, ...previous.filter(l => l.id !== row.id)].sort((a, b) => b.date.localeCompare(a.date)));
      toast.success("Today’s log saved");
    },
  });
  const saveProfile = fields => setup.save(name + "Profile", fields, row => {
    setProfile(row);
    toast.success(name + " setup saved");
  }, profile, {});
  const saveTodayLog = () => {
    if (date !== careDate()) {
      toast.error("This draft is for " + date + ". Reopen care for today’s log.");
      return;
    }
    daily.save();
  };
  const toggleFocus = value => setProfileForm(current => ({
    ...current,
    care_focus: current.care_focus.includes(value)
      ? current.care_focus.filter(item => item !== value)
      : [...current.care_focus, value],
  }));
  return { profile, profileForm, setProfileForm, logForm: daily.form, setLogForm: daily.edit,
    logs, setup, daily, toggleFocus, saveProfile, saveTodayLog };
}
