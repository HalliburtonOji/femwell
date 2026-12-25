import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";

const sharingKeys = ["show_mood_energy", "show_phase", "show_tips"];

export function validCode(code) {
  return typeof code === "string" && /^[A-Z0-9]{6}$/.test(code);
}

export function confirmedChoices(profile) {
  return sharingKeys.every(key => typeof profile?.partner_sharing_settings?.[key] === "boolean");
}

export function sameSharing(before, current) {
  return before?.id === current?.id && before?.user_id === current?.user_id &&
    before?.partner_share_code === current?.partner_share_code &&
    sharingKeys.every(key => before?.partner_sharing_settings?.[key] === current?.partner_sharing_settings?.[key]);
}

async function checkOwner(owner) {
  const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (!owner || account?.id !== owner) throw new Error("Account changed");
}

// Several old profiles can belong to a single account. Only the row with
// the saved code controls the public preview. Never pick an arbitrary row.
export async function readOwnerProfile(owner) {
  await checkOwner(owner);
  const rows = await withTimeout(base44.entities.UserProfile.filter({ user_id: owner }, "-created_date", 100));
  if (!Array.isArray(rows) || rows.length >= 100 || rows.some(row => !row?.id || row.user_id !== owner)) {
    throw new Error("Unverified account");
  }
  const matches = rows.filter(row => row.partner_share_code);
  if (matches.length > 1 || (matches.length && !validCode(matches[0].partner_share_code))) {
    throw new Error("Unverified code");
  }
  const profile = matches[0] || null;
  const settings = profile?.partner_sharing_settings;
  if (settings != null && (typeof settings !== "object" || Array.isArray(settings) ||
      sharingKeys.some(key => settings[key] !== undefined && typeof settings[key] !== "boolean"))) {
    throw new Error("Unverified choices");
  }
  await checkOwner(owner);
  return profile;
}

function localDate() {
  const today = new Date();
  return [today.getFullYear(), today.getMonth() + 1, today.getDate()]
    .map(value => String(value).padStart(2, "0")).join("-");
}

export async function readPublicPreview(code) {
  const result = await withTimeout(base44.functions.invoke("getPartnerView", {
    partner_share_code: code, date: new Date().toISOString().slice(0, 10),
  }), 15000, "Partner preview");
  const snapshot = result.data?.data;
  if (result.data?.success !== true || result.data.error ||
      !sharingKeys.every(key => typeof snapshot?.settings?.[key] === "boolean")) {
    throw new Error("Unverified link");
  }
  const { settings, phase, mood, energy } = snapshot;
  return {
    settings,
    phase: settings.show_phase ? phase : null,
    mood: settings.show_mood_energy ? mood : null,
    energy: settings.show_mood_energy ? energy : null,
  };
}

export async function readCheckin(profile) {
  if (!confirmedChoices(profile) || !profile.partner_sharing_settings.show_mood_energy) return null;
  const date = localDate();
  const user_id = profile.user_id;
  const rows = await withTimeout(base44.entities.DailyCheckins.filter({ user_id, date }, "-updated_date", 1));
  if (!Array.isArray(rows) || rows.length > 1 || rows.some(row => !row?.id || row.user_id !== user_id || row.date !== date)) {
    throw new Error("Unverified check-in");
  }
  return rows[0] || null;
}
