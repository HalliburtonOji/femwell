import { base44 } from "@/api/base44Client";
import { requireAiConsent } from "@/utils/aiConsent";
import { withTimeout } from "@/utils/safeEntity";
import { validSkyBirthday } from "@/components/lifestyle-elite/sky/skyCompletion";

const normalise = value => value.trim().toLowerCase().replace(/\s+/g, " ");

export function ownedPairing(row, owner) {
  return typeof row?.id === "string" && row.id.trim() && row.user_id === owner &&
    !row.error && row.ok !== false && row.success !== false &&
    typeof (row.their_name ?? "") === "string" && validSkyBirthday(row.their_birthday);
}

export function pairingError(error) {
  if (error?.message === "AI insights are off") return "Turn on AI insights in Settings to request a reading.";
  if (error?.message === "Account changed" || error?.message === "Sign in to run a reading.") {
    return "Sign in again to request a reading.";
  }
  return "Couldn’t verify this pairing. Try again.";
}

export async function readPairing(owner, pair, active) {
  if (!owner) throw new Error("Sign in to run a reading.");
  if (!validSkyBirthday(pair.birthday)) throw new Error("Check the day, month and year.");
  if (pair.name.length > 100) throw new Error("Use a name of up to 100 characters.");
  await requireAiConsent(owner, active);
  if (!active()) return null;
  const result = await withTimeout(base44.functions.invoke("generateCompatibility", {
    user_id: owner, their_name: pair.name, their_birthday: pair.birthday,
  }), 45000, "Pairing");
  if (!active()) return null;
  const data = result?.data ?? result;
  const row = data?.reading;
  if (data?.error || data?.ok === false || !ownedPairing(row, owner) ||
      row.their_birthday !== pair.birthday || normalise(row.their_name ?? "") !== normalise(pair.name)) {
    throw new Error("Couldn’t verify this pairing. Try again.");
  }
  await requireAiConsent(owner, active);
  return active() ? row : null;
}

export function pairingLink(pair, legacy = false) {
  const current = new URL(window.location.href);
  const url = new URL(current.pathname, current.origin);
  if (legacy) url.searchParams.set("tab", "horoscope");
  else {
    url.searchParams.set("section", "sky");
    const direction = current.searchParams.get("direction");
    if (current.pathname === "/SkyWorldsDemo" && /^[a-z-]{1,40}$/.test(direction || "")) {
      url.searchParams.set("direction", direction);
    }
  }
  url.searchParams.set("compat", JSON.stringify(pair));
  return url.href;
}

export const pairingDisclosure = "AI uses two Sun signs. Your saved reading includes the name and birthday you enter.";
export const pairingLinkDisclosure = "Anyone with this link can see the name and birthday you entered. Share only with their permission.";
