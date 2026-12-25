import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { pickProfile } from "@/utils/userProfile";

// A timeout does not cancel an SDK write. Keep it pending until it actually
// settles so a second tap cannot create another row in this session.
const writes = new Map();
const pageSize = 100;

async function verifyOwner(owner) {
  const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (!owner || account?.id !== owner) throw new Error("Account changed");
  return account;
}

async function rowsFor(owner, entity) {
  const rows = new Map();
  for (;;) {
    const page = await withTimeout(entity.filter({ user_id: owner }, "-created_date", pageSize, rows.size));
    if (!Array.isArray(page) || page.length > pageSize) throw new Error("Profile unavailable");
    for (const row of page) {
      if (!row?.id || row.user_id !== owner || rows.has(row.id)) throw new Error("Profile mismatch");
      rows.set(row.id, row);
    }
    if (page.length < pageSize) break;
  }
  return [...rows.values()];
}

function stageEntity(stage) {
  if (stage === "pregnancy") return base44.entities.PregnancyProfile;
  if (stage === "menopause") return base44.entities.MenopauseProfile;
  return null;
}

export async function loadOnboarding(owner) {
  await verifyOwner(owner);
  const profile = pickProfile(await rowsFor(owner, base44.entities.UserProfile));
  const entity = stageEntity(profile?.life_stage);
  const details = entity ? (await rowsFor(owner, entity))[0] : null;
  await verifyOwner(owner);
  return { profile, details };
}

function matches(row, patch) {
  return !!row && Object.entries(patch).every(([key, value]) =>
    Array.isArray(value)
      ? Array.isArray(row[key]) && value.length === row[key].length && value.every((item, i) => row[key][i] === item)
      : row[key] === value
  );
}

async function saveRow(owner, entity, current, patch, read) {
  if (matches(current, patch)) return current;
  if (writes.has(owner)) throw new Error("Previous save pending");
  const write = current ? entity.update(current.id, patch) : entity.create({ user_id: owner, ...patch });
  const pending = write.finally(() => writes.delete(owner));
  writes.set(owner, pending);
  const receipt = await withTimeout(pending, 10000, "Onboarding save");
  if (!receipt?.id || receipt.user_id !== owner || receipt.error || receipt.success === false ||
      (current && receipt.id !== current.id)) throw new Error("Unverified save");
  const confirmed = await read();
  if (confirmed?.id !== receipt.id || !matches(confirmed, patch)) throw new Error("Save unconfirmed");
  return confirmed;
}

export async function saveOnboarding(owner, profileId, patch, { cycle, stage, active }) {
  const profiles = base44.entities.UserProfile;
  const readProfile = async () => {
    const rows = await rowsFor(owner, profiles);
    await verifyOwner(owner);
    const selected = profileId ? rows.find(row => row.id === profileId) : pickProfile(rows);
    if (profileId && !selected) throw new Error("Profile changed");
    return selected;
  };

  const account = await verifyOwner(owner);
  let profile = await readProfile();
  if (cycle && !matches(profile, cycle)) throw new Error("Cycle details changed");

  // Complete the stage-specific record first. A failed stage save must
  // never leave an onboarding_complete flag that bypasses the next retry.
  if (stage) {
    const entity = stageEntity(patch.life_stage);
    const readStage = async () => {
      const rows = await rowsFor(owner, entity);
      await verifyOwner(owner);
      return rows[0] || null;
    };
    const current = await readStage();
    if (!active()) throw new Error("Onboarding closed");
    await saveRow(owner, entity, current, stage, readStage);
    profile = await readProfile();
    if (cycle && !matches(profile, cycle)) throw new Error("Cycle details changed");
  }

  const fields = { ...patch, ...(account.email ? { user_email: account.email } : {}) };
  if (!active()) throw new Error("Onboarding closed");
  return saveRow(owner, profiles, profile, fields, readProfile);
}
