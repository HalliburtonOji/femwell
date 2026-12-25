import { base44 } from "@/api/base44Client";
import { settingsAccount } from "@/components/profile/profileData";
import { hasAiConsent } from "@/utils/consent";
import { pickProfile } from "@/utils/userProfile";
import { withTimeout } from "@/utils/safeEntity";

// Manual logs remain available. Only the outbound analysis and its derived
// writes need a fresh decision, including after a long-running request.
export async function requireAiConsent(owner, active = () => true, requiredFlags = []) {
  if (typeof owner !== "string" || !owner.trim() || !active()) throw new Error("Account unavailable");
  const account = await settingsAccount(owner);
  if (account.failed || account.partial) throw new Error("Account unavailable");
  if (!active()) throw new Error("Account changed");
  const profiles = await withTimeout(base44.entities.UserProfile.filter({ user_id: owner }), 5000, "AI settings");
  if (!Array.isArray(profiles) || !profiles.length || profiles.length >= 100 || profiles.error ||
      profiles.partial || profiles.failed || profiles.ok === false || profiles.success === false ||
      profiles.some(row => typeof row?.id !== "string" || !row.id.trim() || row.user_id !== owner ||
        row.error || row.failed || row.partial || row.ok === false || row.success === false) ||
      new Set(profiles.map(row => row.id)).size !== profiles.length) {
    throw new Error("AI settings unavailable");
  }
  const profile = pickProfile(profiles);
  if (!profiles.every(hasAiConsent)) throw new Error("AI insights are off");
  if (requiredFlags.some(flag => !profiles.every(row => row[flag] === true))) {
    throw new Error("Required permissions are off");
  }
  const fresh = await settingsAccount(owner);
  if (fresh.failed || fresh.partial) throw new Error("Account unavailable");
  if (!active()) throw new Error("Account changed");
  return profile;
}
