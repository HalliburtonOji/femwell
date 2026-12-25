import { base44 } from "@/api/base44Client";
import { settingsAccount } from "@/components/profile/profileData";
import { withTimeout } from "@/utils/safeEntity";

const pending = new Map();
const keyFor = (owner, title) => JSON.stringify([owner, title]);
const validId = id => typeof id === "string" && !!id.trim() && id === id.trim();
const complete = value => !!value && !value.error && !value.failed && !value.partial &&
  !value.partialFailure && value.ok !== false && value.success !== false &&
  value.confirmed !== false && value.saved !== false && !["failed", "error", "partial"].includes(value.status);

export function checkingMoneyIntent(owner, title) {
  return pending.has(keyFor(owner, title));
}

async function verify(owner, active) {
  if (!validId(owner) || !active()) throw new Error("Account changed");
  await settingsAccount(owner);
  if (!active()) throw new Error("Account changed");
}

export async function readMoneyIntentions(owner, active, title) {
  const fields = { user_id: owner, domain: "Money", ...(title ? { title } : {}) };
  const rows = new Map();
  const size = title ? 2 : 100;
  await verify(owner, active);
  for (let offset = 0; offset < 2000; offset += size) {
    const page = await withTimeout(base44.entities.Goal.filter(fields, "-created_date", size, offset), 6000, "Money intentions");
    await verify(owner, active);
    if (!Array.isArray(page) || !complete(page) || page.length > size || (title && page.length > 1)) {
      throw new Error("Incomplete intentions");
    }
    for (const row of page) {
      if (!complete(row) || !validId(row.id) || rows.has(row.id) || !validId(row.title) ||
          row.user_id !== owner || row.domain !== "Money" || (title && row.title !== title)) {
        throw new Error("Unverified intention");
      }
      rows.set(row.id, row);
    }
    if (page.length < size) {
      const results = [...rows.values()];
      for (const row of results) {
        const expected = pending.get(keyFor(owner, row.title))?.id;
        if (expected && expected !== row.id) throw new Error("Unconfirmed intention");
      }
      return results;
    }
  }
  throw new Error("Incomplete intentions");
}

// Both Money surfaces can reopen while a create is still settling. A retry must
// confirm the exact intention and its known receipt ID before offering success.
export async function keepMoneyIntention(owner, title, accent, active) {
  if (!validId(title)) throw new Error("Missing intention");
  const key = keyFor(owner, title);
  const [existing] = await readMoneyIntentions(owner, active, title);
  let attempt = pending.get(key);
  if (!existing && !attempt) {
    attempt = { id: null };
    pending.set(key, attempt);
    const payload = { user_id: owner, title, type: "short", domain: "Money", stage: "seed",
      status: "active", flower: "sunflower", accent, next_action: "" };
    const request = base44.entities.Goal.create(payload).then(receipt => {
      if (validId(receipt?.id)) attempt.id = receipt.id;
      return receipt;
    });
    const receipt = await withTimeout(request, 6000, "Keep intention");
    if (!complete(receipt) || !attempt.id ||
        Object.entries(payload).some(([key, value]) => receipt[key] != null && receipt[key] !== value)) {
      throw new Error("Unconfirmed intention");
    }
  }
  const [confirmed] = await readMoneyIntentions(owner, active, title);
  const expected = attempt?.id || existing?.id;
  if (!confirmed || (expected && confirmed.id !== expected)) throw new Error("Unconfirmed intention");
  if (pending.get(key) === attempt) pending.delete(key);
  return confirmed;
}
