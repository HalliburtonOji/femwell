import { differenceInCalendarDays, format, isValid, parseISO } from "date-fns";
import { base44 } from "@/api/base44Client";
import { settingsAccount } from "@/components/profile/profileData";
import { withTimeout } from "@/utils/safeEntity";
import { readyToUnseal } from "@/utils/sealedLetters";
import { decryptText, hasDeviceKey, isEncryptedEnvelope } from "@/utils/journalCrypto";

const today = () => format(new Date(), "yyyy-MM-dd");

export function validDay(day) {
  return typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && isValid(parseISO(day));
}

export function openingLabel(day) {
  if (!validDay(day)) return "Date unavailable";
  const days = differenceInCalendarDays(parseISO(day), new Date());
  if (days <= 0) return "Waiting to open";
  if (days === 1) return "Opens tomorrow";
  if (days < 14) return `Opens in ${days} days`;
  return "Opens " + format(parseISO(day), "d MMMM yyyy");
}

export function canRead(letter, ownerId) {
  return !!ownerId && !!letter?.id && letter.user_id === ownerId && validDay(letter.seal_date) &&
    letter.seal_date <= today() && typeof letter.unsealed_at === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(letter.unsealed_at) &&
    parseISO(letter.unsealed_at) <= new Date();
}

export async function readLetters(ownerId, query = {}) {
  if (!ownerId) throw new Error("Account unavailable");
  await settingsAccount(ownerId);
  const exact = Object.keys(query).length > 0;
  const size = exact ? 2 : 100;
  const rows = new Map();
  for (let skip = 0; ; skip += size) {
    const page = await withTimeout(base44.entities.SealedLetters.filter(
      { ...query, user_id: ownerId }, "-created_date", size, skip,
    ), 6000, "Letters");
    if (!Array.isArray(page) || page.length > size || page.partial || page.failed || page.error ||
        page.ok === false || page.success === false || (exact && page.length > 1)) {
      throw new Error("Letters unavailable");
    }
    for (const row of page) {
      if (typeof row?.id !== "string" || !row.id.trim() || rows.has(row.id) || row.user_id !== ownerId ||
          row.error || row.partial || row.failed || row.success === false || row.ok === false ||
          !Object.entries(query).every(([key, value]) => row[key] === value)) throw new Error("Letters unavailable");
      rows.set(row.id, row);
    }
    if (page.length < size) break;
    if (skip >= 900) throw new Error("Incomplete letters");
  }
  await settingsAccount(ownerId);
  return [...rows.values()];
}

export async function confirmChange(ownerId, letter, field, active) {
  if (!letter?.id || letter.user_id !== ownerId || !["unsealed_at", "unseal_seen_at"].includes(field)) {
    throw new Error("Letter unavailable");
  }
  const [before] = await readLetters(ownerId, { id: letter.id });
  if (!active() || !before || before.seal_date !== letter.seal_date) throw new Error("Letter changed");
  if (field === "unsealed_at") {
    if (canRead(before, ownerId)) return before;
    if (before.unsealed_at != null || !validDay(before.seal_date) || !readyToUnseal(before)) throw new Error("Letter still held");
  } else if (!canRead(before, ownerId) || before.unsealed_at !== letter.unsealed_at) throw new Error("Letter still held");
  if (before[field]) return before;
  const stamp = new Date().toISOString();
  const result = await withTimeout(base44.entities.SealedLetters.update(letter.id, { [field]: stamp }));
  if (!active() || result?.id !== letter.id || result.user_id !== ownerId || result[field] !== stamp ||
      result.error || result.success === false || result.ok === false) throw new Error("Change unconfirmed");
  const [verified] = await readLetters(ownerId, { id: letter.id });
  if (!active() || !canRead(verified, ownerId) || verified.seal_date !== letter.seal_date ||
      verified[field] !== stamp) throw new Error("Change unconfirmed");
  return verified;
}

export async function revealLetter(ownerId, letter, active) {
  if (!canRead(letter, ownerId)) throw new Error("Letter unavailable");
  const [current] = await readLetters(ownerId, { id: letter.id });
  if (!active() || !canRead(current, ownerId) || current.seal_date !== letter.seal_date ||
      current.unsealed_at !== letter.unsealed_at || typeof current.body !== "string") {
    throw new Error("Letter unavailable");
  }
  const encrypted = isEncryptedEnvelope(current.body);
  if (encrypted && !hasDeviceKey()) throw new Error("Missing key");
  const text = encrypted ? await withTimeout(decryptText(current.body), 6000, "Open letter") : current.body;
  await settingsAccount(ownerId);
  if (!active() || typeof text !== "string" || !text.trim()) throw new Error("Letter unavailable");
  return { current, text, encrypted };
}
