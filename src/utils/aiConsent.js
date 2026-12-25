import { base44 } from "@/api/base44Client";
import { settingsAccount } from "@/components/profile/profileData";
import { hasAiConsent } from "@/utils/consent";
import { pickProfile } from "@/utils/userProfile";
import { withTimeout } from "@/utils/safeEntity";

// Manual logs remain available. Only the outbound analysis and its derived
// writes need a fresh decision, including after a long-running request.
export async function requireAiConsent(owner, active = () => true) {
  if (typeof owner !== "string" || !owner.trim() || !active()) throw new Error("Account unavailable");
  await settingsAccount(owner);
  if (!active()) throw new Error("Account changed");
  const profiles = await withTimeout(base44.entities.UserProfile.filter({ user_id: owner }), 5000, "AI settings");
  if (!Array.isArray(profiles) || !profiles.length || profiles.error || profiles.partial || profiles.failed ||
      profiles.some(row => typeof row?.id !== "string" || !row.id.trim() || row.user_id !== owner ||
        row.error || row.ok === false || row.success === false) ||
      new Set(profiles.map(row => row.id)).size !== profiles.length) {
    throw new Error("AI settings unavailable");
  }
  const profile = pickProfile(profiles);
  if (!profiles.every(hasAiConsent)) throw new Error("AI insights are off");
  await settingsAccount(owner);
  if (!active()) throw new Error("Account changed");
  return profile;
}
