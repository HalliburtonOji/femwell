import { base44 } from "@/api/base44Client";
import { saveSettingsProfile, settingsAccount } from "@/components/profile/profileData";
import { pickProfile } from "@/utils/userProfile";
import { withTimeout } from "@/utils/safeEntity";

export const consentConflict = "Your profile records disagree. You can turn permissions off, or contact support before turning them on.";

// A confirmed setting must apply to every profile the account can use. A
// withdrawal is safe across duplicate records, but a grant needs one clear owner.
export async function saveConsent(user, profile, patch, active) {
  const owner = user?.id;
  const check = async () => {
    if (!owner || !active()) throw new Error("Account changed");
    await settingsAccount(owner);
    if (!active()) throw new Error("Account changed");
  };
  const read = async () => {
    const rows = await withTimeout(base44.entities.UserProfile.filter({ user_id: owner }), 6000, "Consent settings");
    await check();
    if (!Array.isArray(rows) || rows.error || rows.failed || rows.partial || rows.ok === false ||
        rows.success === false || rows.some(row => typeof row?.id !== "string" || !row.id.trim() || row.user_id !== owner ||
          row.error || row.failed || row.partial || row.ok === false || row.success === false) ||
        new Set(rows.map(row => row.id)).size !== rows.length) throw new Error("Consent unavailable");
    return rows;
  };
  const fields = Object.keys(patch);
  const matches = row => fields.every(key => row[key] === patch[key]);
  await check();
  const before = await read();
  if (profile && (profile.user_id !== owner || !before.some(row => row.id === profile.id))) {
    throw new Error("Profile changed");
  }
  if (before.length < 2) {
    const saved = await saveSettingsProfile(user, profile, patch, active);
    const after = await read();
    if (after.length !== 1 || after[0].id !== saved.id || !matches(after[0])) {
      throw new Error("Consent not confirmed");
    }
    return after[0];
  }
  if (fields.some(key => patch[key] === true && before.some(row => row[key] !== true))) {
    throw new Error(consentConflict);
  }
  for (const row of before) {
    const withdrawal = Object.fromEntries(fields.filter(key => patch[key] === false && row[key] !== false)
      .map(key => [key, false]));
    if (!Object.keys(withdrawal).length) continue;
    await check();
    const receipt = await withTimeout(base44.entities.UserProfile.update(row.id, withdrawal), 6000, "Consent settings");
    if (receipt?.error || receipt?.failed || receipt?.partial || receipt?.ok === false || receipt?.success === false ||
        (receipt?.id && receipt.id !== row.id) || (receipt?.user_id && receipt.user_id !== owner)) {
      throw new Error("Consent not confirmed");
    }
  }
  const after = await read();
  const ids = new Set(before.map(row => row.id));
  if (after.length !== before.length || after.some(row => !ids.has(row.id) || !matches(row))) {
    throw new Error("Consent not confirmed");
  }
  return pickProfile(after);
}
