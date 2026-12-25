export function openPulseLog() {
  window.dispatchEvent(new CustomEvent("fw_open_calendar", { detail: { logToday: true } }));
}

export function pulseView(search, hash) {
  const view = new URLSearchParams(search).get("view");
  if (view === "mood" || view === "energy" || view === "sleep") {
    return { board: 2, metric: view === "sleep" ? "sleep_quality" : view };
  }
  if (view === "patterns") return { board: 1 };
  if (view === "phase" || hash === "#week") return { board: 0 };
  return null;
}
