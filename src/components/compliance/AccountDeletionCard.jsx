import { useLayoutEffect, useRef, useState } from "react"
import { useLocation } from "react-router-dom"
import { settingsAccount } from "@/components/profile/profileData"
import { readExportRows } from "@/utils/readExportRows"
import { withTimeout } from "@/utils/safeEntity"
import { base44 } from "@/api/base44Client";
import { Trash2, X, AlertTriangle } from "lucide-react";

// Keep the existing deletion scope explicit. Sign-in credentials require support.
const DATA_ENTITIES = [
  "DailyCheckins",
  "SymptomLogs",
  "MealLog",
  "HydrationLog",
  "DrinkLog",
  "HabitLogs",
  "JournalEntries",
  "MedicationLogs",
  "SupplementLog",
  "PersonalTasks",
  "PlannerItems",
  "CycleEvents",
  "BbtLog",
  "OpkLog",
  "HrtLog",
  "PregnancyDailyLog",
  "PregnancyKickSession",
  "MenopauseDailyLog",
  "ContractionSession",
  "KickLog",
  "NutritionInsight",
];

async function checkAccount(owner, active) {
  if (!active()) throw new Error("Review cancelled")
  const account = await settingsAccount(owner)
  if (!active() || account.failed || account.partial) throw new Error("Account changed")
}

async function inventory(owner, profileId, active) {
  const groups = []
  for (const name of [...DATA_ENTITIES, "UserProfile"]) {
    await checkAccount(owner, active)
    const rows = await readExportRows(name, owner, active)
    groups.push({ name, ids: rows.map(row => row.id).sort() })
  }
  await checkAccount(owner, active)
  const profiles = groups.at(-1).ids
  if (profiles.length > 1 || profiles[0] !== profileId) throw new Error("Profile changed")
  return groups
}

async function removeRecord(name, id, owner, active) {
  const entity = base44.entities[name]
  const read = () => withTimeout(entity.filter({ user_id: owner, id }, undefined, 2), 8000, name)
  await checkAccount(owner, active)
  const rows = await read()
  if (!Array.isArray(rows) || rows.length !== 1 || rows.error || rows.failed || rows.partial ||
      rows.ok === false || rows.success === false || rows[0]?.user_id !== owner || rows[0]?.id !== id ||
      rows[0].error || rows[0].failed || rows[0].partial || rows[0].ok === false || rows[0].success === false) {
    throw new Error("Record changed")
  }
  await checkAccount(owner, active)
  const result = await withTimeout(entity.delete(id), 8000, name)
  if (result === false || result?.error || result?.failed || result?.partial || result?.ok === false ||
      result?.success === false || (result?.id && result.id !== id) || (result?.user_id && result.user_id !== owner)) {
    throw new Error("Deletion unavailable")
  }
  await checkAccount(owner, active)
  const remaining = await read()
  if (!Array.isArray(remaining) || remaining.length || remaining.error || remaining.failed ||
      remaining.partial || remaining.ok === false || remaining.success === false) {
    throw new Error("Deletion unconfirmed")
  }
}

export default function AccountDeletionCard({ user, profile }) {
  const { hash } = useLocation()
  const section = useRef(null)
  const review = useRef(null)
  const generation = useRef(0)
  const owner = user?.id
  const profileId = profile?.id
  const [open, setOpen] = useState(false)
  const [confirmText, setConfirmText] = useState("")
  const [running, setRunning] = useState(false)
  const [report, setReport] = useState(null)
  const [error, setError] = useState("")
  const [done, setDone] = useState(false)
  const canDelete = confirmText.trim().toUpperCase() === "DELETE" && !running && !!owner && !!report

  useLayoutEffect(() => {
    if (hash === "#account-deletion") {
      section.current?.scrollIntoView?.({ block: "center" })
      section.current?.focus({ preventScroll: true })
    }
  }, [hash])
  useLayoutEffect(() => () => { generation.current++ }, [owner, profileId])

  function reset() {
    generation.current++
    setOpen(false)
    setConfirmText("")
    setRunning(false)
    setReport(null)
    setError("")
    review.current?.focus()
  }

  async function inspect() {
    if (!owner || running) return
    setOpen(true)
    setRunning(true)
    setReport(null)
    setError("")
    setConfirmText("")
    const current = ++generation.current
    const active = () => current === generation.current
    try {
      const groups = await inventory(owner, profileId, active)
      if (active()) setReport(groups)
    } catch {
      if (active()) setError("We couldn’t check all the records. No deletion started. Try again or contact support.")
    } finally {
      if (active()) setRunning(false)
    }
  }

  async function signOut(current) {
    const active = () => current === generation.current
    setRunning(true)
    setError("")
    try {
      await checkAccount(owner, active)
      const result = await base44.auth.logout("/Privacy?account=deleted")
      if (result === false || result?.error || result?.success === false) throw new Error("Sign-out unconfirmed")
    } catch {
      if (active()) setError("We couldn’t confirm sign-out. Please try again.")
    } finally {
      if (active()) setRunning(false)
    }
  }

  async function runDelete() {
    if (!canDelete) return
    const current = ++generation.current
    const active = () => current === generation.current
    let started = false
    setRunning(true)
    setError("")
    try {
      const groups = await inventory(owner, profileId, active)
      if (JSON.stringify(groups) !== JSON.stringify(report)) throw new Error("Review changed")
      for (const { name, ids } of groups) {
        if (name === "UserProfile") {
          const remaining = await inventory(owner, profileId, active)
          if (remaining.slice(0, -1).some(group => group.ids.length)) throw new Error("Records remain")
        }
        for (const id of ids) {
          started = true
          await removeRecord(name, id, owner, active)
        }
      }
      if (!active()) return
      setDone(true)
      await signOut(current)
    } catch {
      if (!active()) return
      setReport(null)
      setConfirmText("")
      setError(started
        ? "We couldn’t confirm the full deletion. Some records may have been removed. Review the remaining records or contact support."
        : "Your records changed or could not be checked. Review them again before deleting.")
    } finally {
      if (active()) setRunning(false)
    }
  }

  return (
    <section id="account-deletion" tabIndex={-1} ref={section}
      style={{
        background: "white",
        borderRadius: 16,
        padding: 18,
        boxShadow: "var(--shadow-sm)",
        border: "1px solid #FCA5A5",
        marginBottom: 16,
      }}
      aria-label="Delete my account"
    >
      <header style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 8 }}>
        <AlertTriangle size={18} style={{ color: "#B91C1C", flexShrink: 0, marginTop: 2 }} />
        <div style={{ flex: 1 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, color: "#B91C1C", margin: 0 }}>
            Delete my account
          </h2>
          <p style={{ fontSize: 12, color: "var(--mauve)", margin: "4px 0 0", lineHeight: 1.5 }}>
            Review the records this app can remove. Deletion is permanent.
          </p>
        </div>
      </header>

      {!open ? (
        <button
          type="button"
          onClick={inspect} ref={review} disabled={!owner}
          style={{
            display: "inline-flex", alignItems: "center", gap: 6,
            padding: "8px 14px", borderRadius: 9999,
            background: "white", color: "#B91C1C",
            border: "1.5px solid #FCA5A5",
            fontSize: 13, fontWeight: 700,
            cursor: "pointer", marginTop: 6,
          }}
        ><Trash2 className="w-4 h-4" /> Review deletion</button>
      ) : done ? (
        <div>
          <p role="status">The reviewed records have been removed. Contact support to remove your sign-in credentials.</p>
          {error && <p role="alert">{error}</p>}
          <button type="button" disabled={running} onClick={() => signOut(generation.current)}>
            {running ? "Signing out…" : "Sign out"}
          </button>
        </div>
      ) : (
        <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 10 }}>
          {error && <p role="alert">{error}</p>}
          {running && <p role="status">{report ? "Checking and removing your records…" : "Checking your records…"}</p>}
          {!report && !running && <button type="button" onClick={inspect}>Review records again</button>}
          {report && <>
          <p>{report.reduce((sum, group) => sum + group.ids.length, 0)} records in the listed categories, including your profile if present.</p>
          <details>
            <summary>Review categories</summary>
            <ul>{report.map(group => <li key={group.name}>{group.name.replace(/([a-z])([A-Z])/g, "$1 $2")} · {group.ids.length}</li>)}</ul>
          </details>
          <label htmlFor="confirm-account-deletion" style={{ fontSize: 12, color: "var(--plum)", fontWeight: 600 }}>
            Type DELETE to confirm
          </label>
          <input
            id="confirm-account-deletion" type="text" disabled={running}
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="DELETE"
            autoComplete="off"
            style={{
              padding: "10px 12px", borderRadius: 10,
              border: "1.5px solid #FCA5A5",
              fontSize: 14, fontWeight: 600,
              color: "var(--plum)", letterSpacing: "0.08em",
            }}
          />
          </>}
          <div style={{ display: "flex", gap: 10 }}>
            {report && <button
              type="button"
              onClick={runDelete}
              disabled={!canDelete}
              style={{
                flex: 1, padding: "10px 14px", borderRadius: 9999,
                background: canDelete ? "#B91C1C" : "#FCA5A5",
                color: "white", border: "none",
                fontSize: 13, fontWeight: 700,
                cursor: canDelete ? "pointer" : "not-allowed",
              }}
            >{running ? "Deleting…" : "Delete reviewed records"}</button>}
            <button
              type="button"
              onClick={reset}
              disabled={running}
              style={{
                padding: "10px 14px", borderRadius: 9999,
                background: "white", color: "var(--plum)",
                border: "1px solid #E5E7EB",
                fontSize: 13, fontWeight: 600,
                cursor: "pointer",
              }}
            ><X className="w-4 h-4" /> Cancel</button>
          </div>
          <p style={{ fontSize: 11, color: "var(--mauve)", margin: 0, lineHeight: 1.5 }}>
            For sign-in credentials and data outside these categories, contact
            <a href="mailto:support@femwells.com" style={{ color: "#B91C1C", fontWeight: 600 }}> support@femwells.com</a>
            .
          </p>
        </div>
      )}
    </section>
  );
}
