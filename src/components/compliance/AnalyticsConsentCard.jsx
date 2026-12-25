// AnalyticsConsentCard — Sprint 12 batch 1
//
// Drop-in for the Privacy section of /Settings. One opt-out toggle
// for anonymous analytics + a small "privacy@femwells.com" contact
// line + footer links to the Privacy Policy and Terms.
//
// Persists to UserProfile.analytics_consent (added to the live
// schema in the same commit). Default true on first read — opt-out
// model rather than opt-in to match the spec.

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { consentConflict, saveConsent } from "./saveConsent";
import SettingsCard from "@/components/settings/SettingsCard";
import SettingsToggle from "@/components/settings/SettingsToggle";
import { Check, Mail } from "lucide-react";

export default function AnalyticsConsentCard({ user, profile, onProfileChange }) {
  const [consent, setConsent] = useState(profile?.analytics_consent !== false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const request = useRef(null);
  const timer = useRef(null);
  useEffect(() => {
    setConsent(profile?.analytics_consent !== false);
  }, [profile?.id, profile?.analytics_consent]);
  useEffect(() => {
    setError("");
    setSaved(false);
    setSaving(false);
    return () => {
      request.current = null;
      clearTimeout(timer.current);
    };
  }, [user?.id]);

  const save = async next => {
    if (!user?.id || request.current) return;
    const token = {};
    request.current = token;
    const active = () => request.current === token;
    clearTimeout(timer.current);
    setConsent(next);
    setError("");
    setSaved(false);
    setSaving(true);
    try {
      const updated = await saveConsent(user, profile, { analytics_consent: next }, active);
      if (!active()) return;
      onProfileChange?.(updated);
      setSaved(true);
      timer.current = setTimeout(() => setSaved(false), 1800);
    } catch (failure) {
      if (active()) {
        setError(failure.message === consentConflict ? consentConflict : "Couldn’t confirm this change. Try again.");
        setConsent(!next);
      }
    } finally {
      if (active()) {
        request.current = null;
        setSaving(false);
      }
    }
  };

  return (
    <SettingsCard
      title="Privacy & analytics"
      description="Choose how FemWell uses your data and find the policies."
      footer={
        error ? <span role="alert" style={{ color: "#8D303B" }}>{error}</span> : saved ? (
          <span role="status" style={{ fontSize: 12, color: "#059669", display: "inline-flex", alignItems: "center", gap: 4 }}>
            <Check className="w-3.5 h-3.5" /> Saved
          </span>
        ) : null
      }
    >
      <SettingsToggle
        label="Help improve FemWell"
        description="Share anonymous usage data to help us improve the app. You can turn this off any time."
        checked={consent}
        onChange={save}
        disabled={saving}
      />

      <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--border, #D4C9B4)" }}>
        <p style={{
          display: "flex", alignItems: "center", gap: 8,
          margin: "0 0 6px",
          fontSize: 13, color: "var(--plum, #3A2C1A)",
          }}>
          <Mail className="w-3.5 h-3.5" />
          <span>Questions? Contact us at <strong>privacy@femwells.com</strong></span>
        </p>
        <p style={{ margin: 0, fontSize: 12, color: "var(--mauve, #9B8B7A)", lineHeight: 1.55 }}>
          <Link to="/Privacy" style={{ color: "var(--plum, #3A2C1A)", textDecoration: "underline" }}>Privacy Policy</Link>
          {" · "}
          <Link to="/Terms" style={{ color: "var(--plum, #3A2C1A)", textDecoration: "underline" }}>Terms &amp; Conditions</Link>
        </p>
      </div>
    </SettingsCard>
  );
}
