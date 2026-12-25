import { useState } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { useStageWriter } from "./stageData";

function draft(defaults, row) {
  return Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, row?.[key] ?? value]));
}

export default function useCareForms(user, initial, name, setupDefaults, logDefaults) {
  const [profile, setProfile] = useState(initial.profile);
  const [logs, setLogs] = useState(initial.logs);
  const [profileForm, setProfileForm] = useState(() => draft(setupDefaults, profile));
  const [logForm, setLogForm] = useState(() => {
    const date = format(new Date(), "yyyy-MM-dd");
    return { date, ...draft(logDefaults, logs.find(row => row.date === date)) };
  });
  const setup = useStageWriter(user.id);
  const daily = useStageWriter(user.id);
  const saveProfile = fields => setup.save(name + "Profile", fields, row => {
    setProfile(row);
    toast.success(name + " setup saved");
  }, profile, {});
  const saveTodayLog = () => {
    const { date } = logForm;
    if (date !== format(new Date(), "yyyy-MM-dd")) {
      toast.error("This draft is for " + date + ". Reopen care for today’s log.");
      return;
    }
    daily.save(name + "DailyLog", logForm, row => {
      setLogs(previous => [row, ...previous.filter(l => l.id !== row.id)].sort((a, b) => b.date.localeCompare(a.date)));
      toast.success("Today’s log saved");
    }, logs.find(row => row.date === date), { date });
  };
  const toggleFocus = value => setProfileForm(current => ({
    ...current,
    care_focus: current.care_focus.includes(value)
      ? current.care_focus.filter(item => item !== value)
      : [...current.care_focus, value],
  }));
  return { profile, profileForm, setProfileForm, logForm, setLogForm, logs, setup, daily, toggleFocus, saveProfile, saveTodayLog };
}
