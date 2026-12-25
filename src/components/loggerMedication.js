import { base44 } from "@/api/base44Client";
import { withHealthLock } from "@/utils/healthWrites";
import { withTimeout } from "@/utils/safeEntity";
import { rowsFor } from "@/pages/trackData";
import { checkOwner, loggerReceipt } from "./manualLogger";

const presets = ["Iron supplement", "Vitamin D", "Magnesium"];
export const medicationKey = ({ name, dose }) => JSON.stringify([name.trim().toLowerCase(), dose.trim()]);
const pendingCreates = new Set();
const isTaken = row => row.taken === true || row.taken === "true";

function describe(row) {
  const name = row.item_name ?? row.medication_name;
  const dose = row.dose ?? row.dosage ?? "";
  if (!loggerReceipt(row) || typeof name !== "string" || !name.trim() || typeof dose !== "string") {
    throw new Error("Medication history unavailable");
  }
  return { name: name.trim(), dose: dose.trim() };
}

function choices(today, recent) {
  const entries = new Map();
  const add = row => {
    const med = describe(row);
    const key = medicationKey(med);
    if (!entries.has(key)) entries.set(key, { ...med, key, rows: [] });
    return entries.get(key);
  };
  today.forEach(row => add(row).rows.push(row));
  let extras = 0;
  for (const row of recent) {
    const med = describe(row);
    if (entries.has(medicationKey(med))) continue;
    if (extras >= 5 && !presets.includes(med.name)) continue;
    add(row);
    if (!presets.includes(med.name)) extras++;
  }
  const names = new Set([...entries.values()].map(med => med.name.toLowerCase()));
  for (const name of presets) {
    if (!names.has(name.toLowerCase())) add({ item_name: name, dose: "" });
  }
  return [...entries.values()].map(({ rows, ...med }) => ({
    ...med, row: rows[0] || null,
    taken: rows.length === 1 && isTaken(rows[0]),
    ambiguous: rows.length > 1 || rows.some(row => ![true, false, "true", "false"].includes(row.taken)),
  }));
}

export async function readMedications(owner, date) {
  await checkOwner(owner);
  const [today, recent] = await Promise.all([
    rowsFor("MedicationLogs", owner, { date }),
    withTimeout(base44.entities.MedicationLogs.filter({ user_id: owner }, "-created_date", 60), 6000, "Medications"),
  ]);
  await checkOwner(owner);
  if (!Array.isArray(recent) || !loggerReceipt(recent) || recent.length > 60 ||
      recent.some(row => !row?.id || row.user_id !== owner) || new Set(recent.map(row => row.id)).size !== recent.length) {
    throw new Error("Medication history unavailable");
  }
  return choices(today, recent.filter(row => row.date !== date));
}

export function setMedicationTaken(owner, date, med, taken, active) {
  return withHealthLock(owner, async () => {
    const verify = async () => {
      await checkOwner(owner);
      if (!active()) throw new Error("Medication log closed");
    };
    const read = async () => {
      const rows = await rowsFor("MedicationLogs", owner, { date });
      await verify();
      return rows.filter(row => medicationKey(describe(row)) === medicationKey(med));
    };
    await verify();
    const matches = await read();
    const previous = matches[0];
    if (matches.length > 1 || (med.row && previous?.id !== med.row.id) ||
        (previous && ![true, false, "true", "false"].includes(previous.taken))) {
      throw new Error("Check this medication in Track");
    }
    if (previous && isTaken(previous) === taken) return previous;
    if (!taken && (!med.row || !previous)) throw new Error("Medication changed");
    const payload = { user_id: owner, date, item_name: med.name, dose: med.dose, taken };
    const source = base44.entities.MedicationLogs;
    const key = JSON.stringify([owner, date, medicationKey(med)]);
    if (pendingCreates.has(key)) throw new Error("Medication still pending");
    const action = previous ? source.update(previous.id, { taken }) : source.create(payload);
    if (!previous) {
      pendingCreates.add(key);
      const clear = () => pendingCreates.delete(key);
      action.then(clear, clear);
    }
    const result = await withTimeout(action, 6000, "Medication");
    if (!loggerReceipt(result) || !result.id || (previous && result.id !== previous.id) ||
        (result.user_id != null && result.user_id !== owner) || (result.date != null && result.date !== date) ||
        (result.item_name != null && result.item_name !== (previous?.item_name ?? med.name)) ||
        (result.dose != null && result.dose !== (previous?.dose ?? med.dose)) ||
        (result.taken != null && result.taken !== taken)) throw new Error("Medication not confirmed");
    const confirmed = await read();
    if (confirmed.length !== 1 || confirmed[0].id !== result.id || confirmed[0].taken !== taken ||
        (previous && Object.entries(previous).some(([key, value]) =>
          !["taken", "updated_at", "updated_date"].includes(key) && JSON.stringify(confirmed[0][key]) !== JSON.stringify(value)
        ))) throw new Error("Medication not confirmed");
    return confirmed[0];
  });
}
