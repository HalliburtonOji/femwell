// Sprint C C2 — Settings card that surfaces the six GDPR consent toggles
// to the user and persists them to UserProfile. Each toggle has a plain-
// English label, a short description, and a "Learn more" placeholder
// (links to /privacy where the policy lives).
//
// Mount on Settings → Privacy. Pass `user` + `profile` + `onChange`
// (called with the merged updated row so the parent Settings page can
// update its in-memory profile).

import { useEffect, useRef, useState } from "react";
import { consentConflict, saveConsent } from "./saveConsent";
import { Check, Info } from "lucide-react";
import { CONSENT_FIELDS, emptyConsentRow } from "@/utils/consent";

export default function ConsentSettingsCard({ user, profile, onChange }) {
  const getValues = () => {
    const row = emptyConsentRow();
    if (profile?.user_id === user?.id) {
      for (const field of CONSENT_FIELDS) row[field.key] = profile[field.key] === true;
    }
    return row;
  };
  const [values, setValues] = useState(getValues);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const request = useRef(null);
  const timer = useRef(null);

  useEffect(() => {
    setValues(getValues());
    setSaving(false);
    setError("");
    setSaved(false);
    return () => {
      request.current = null;
      clearTimeout(timer.current);
    };
  }, [user?.id]);

  const toggle = key => {
    if (request.current) return;
    setSaved(false);
    setError("");
    setValues(previous => ({ ...previous, [key]: !previous[key] }));
  };

  const save = async () => {
    if (!user?.id || request.current) return;
    const token = {};
    request.current = token;
    const active = () => request.current === token;
    clearTimeout(timer.current);
    setError("");
    setSaved(false);
    setSaving(true);
    try {
      const updated = await saveConsent(user, profile, values, active);
      if (!active()) return;
      onChange?.(updated);
      setSaved(true);
      timer.current = setTimeout(() => setSaved(false), 2000);
    } catch (failure) {
      if (active()) setError(failure.message === consentConflict ? consentConflict : "Couldn’t confirm your changes. Try again.");
    } finally {
      if (active()) {
        request.current = null;
        setSaving(false);
      }
    }
  };

  return (
    <section
      style={{
        background: "white",
        borderRadius: 16,
        padding: 18,
        boxShadow: "var(--shadow-sm)",
        border: "1px solid #FECACA",
        marginBottom: 16,
      }}
      aria-label="Consent settings"
    >
      <header style={{ marginBottom: 12 }}>
        <h2 style={{
          fontSize: 18, fontWeight: 700,
          color: "var(--plum)", margin: 0,
        }}>What you're sharing with FemWell</h2>
        <p style={{
          fontSize: 12, color: "var(--mauve)",
          margin: "4px 0 0", lineHeight: 1.5,
        }}>
          Each toggle controls a specific category. You can change these at any
          time, and any data type you turn off stops being stored or processed.
        </p>
      </header>

      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
        {CONSENT_FIELDS.map((f) => {
          const on = values[f.key] === true;
          return (
            <li
              key={f.key}
              style={{
                display: "flex", alignItems: "flex-start", justifyContent: "space-between",
                padding: "10px 0", borderBottom: "1px solid #FCE7EA", gap: 12,
              }}
            >
              <div style={{ flex: 1 }}>
                <div style={{
                  display: "flex", alignItems: "center", gap: 6,
                  fontSize: 13, fontWeight: 600, color: "var(--plum)",
                  }}>
                  {f.label}
                  <a
                    href="/privacy"
                    title="Learn more in our Privacy Policy"
                    aria-label={`Learn more about ${f.label}`}
                    style={{ color: "#9B8B7A", lineHeight: 0 }}
                  >
                    <Info size={12} />
                  </a>
                </div>
                <p style={{
                  fontSize: 12, color: "var(--mauve)",
                  margin: "2px 0 0", lineHeight: 1.4,
                }}>{f.description}</p>
              </div>
              <button
                type="button"
                disabled={saving}
                role="switch"
                aria-checked={on}
                aria-label={`Toggle ${f.label}`}
                onClick={() => toggle(f.key)}
                style={{
                  flexShrink: 0,
                  width: 46, height: 44, borderRadius: 9999,
                  background: on ? "#8FAF8F" : "#E5E7EB",
                  border: "none", cursor: "pointer",
                  position: "relative",
                  transition: "background 180ms ease",
                }}
              >
                <span
                  aria-hidden
                  style={{
                    position: "absolute",
                    top: 11,
                    left: on ? 24 : 4,
                    width: 22, height: 22, borderRadius: 9999,
                    background: "white",
                    transition: "left 180ms ease",
                    boxShadow: "0 1px 3px rgba(0,0,0,0.2)",
                  }}
                />
              </button>
            </li>
          );
        })}
      </ul>

      <footer style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 10, marginTop: 14 }}>
        {error && <span role="alert" style={{ color: "#8D303B", fontSize: 14 }}>{error}</span>}
        {saved && (
          <span role="status" style={{
            fontSize: 12, color: "#059669", display: "inline-flex", alignItems: "center", gap: 4,
          }}>
            <Check className="w-3.5 h-3.5" /> Saved
          </span>
        )}
        <button
          type="button"
          onClick={save}
          disabled={saving}
          style={{
            padding: "8px 16px", borderRadius: 9999, minHeight: 44,
            background: "#E11D48", color: "white",
            border: "none", cursor: "pointer",
            fontSize: 13, fontWeight: 700,
            opacity: saving ? 0.6 : 1,
          }}
        >{saving ? "Saving…" : "Save consents"}</button>
      </footer>
    </section>
  );
}
