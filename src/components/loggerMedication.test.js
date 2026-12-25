import { beforeEach, expect, it, vi } from "vitest";
import { readMedications, setMedicationTaken } from "./loggerMedication";

const api = vi.hoisted(() => ({ me: vi.fn(), filter: vi.fn(), create: vi.fn(), update: vi.fn() }));
vi.mock("@/api/base44Client", () => ({ base44: { auth: { me: api.me }, entities: { MedicationLogs: api } } }));

const owner = "member";
const date = "2026-12-25";
const existing = { id: "first", user_id: owner, date, item_name: "Sample", dose: "one", taken: true, notes: "Keep this" };
const active = () => true;
let rows;

beforeEach(() => {
  vi.resetAllMocks();
  rows = [{ ...existing }, { ...existing, id: "second", dose: "two" },
    { ...existing, id: "old", date: "2026-12-24", dose: "previous" }];
  api.me.mockResolvedValue({ id: owner });
  api.filter.mockImplementation(async query => rows.filter(row => Object.entries(query).every(([key, value]) => row[key] === value)));
  api.update.mockImplementation(async (id, patch) => Object.assign(rows.find(row => row.id === id), patch));
  api.create.mockImplementation(async payload => {
    const added = { id: "new", ...payload };
    rows.push(added);
    return added;
  });
});

it("preserves each dose and the previous day when correcting and restoring a single entry", async () => {
  const meds = await readMedications(owner, date);
  expect(meds.filter(med => med.name === "Sample").map(med => [med.dose, med.taken])).toEqual([
    ["one", true], ["two", true], ["previous", false],
  ]);
  await setMedicationTaken(owner, date, meds[0], false, active);
  expect(rows[0]).toEqual({ ...existing, taken: false });
  await setMedicationTaken(owner, date, meds[0], true, active);
  expect(rows[0]).toEqual(existing);
  expect(rows[1].taken).toBe(true);
  expect(rows[2].taken).toBe(true);
  expect(api.create).not.toHaveBeenCalled();
  expect(api.update.mock.calls).toEqual([["first", { taken: false }], ["first", { taken: true }]]);
});

it("does not create another row on repeat submissions or after reopening", async () => {
  const med = { name: "Other", dose: "separate" };
  await Promise.all([setMedicationTaken(owner, date, med, true, active), setMedicationTaken(owner, date, med, true, active)]);
  expect(api.create).toHaveBeenCalledExactlyOnceWith({ user_id: owner, date, item_name: "Other", dose: "separate", taken: true });
  expect((await readMedications(owner, date)).find(row => row.name === med.name)?.taken).toBe(true);
});

it("refuses ambiguous rows without touching previous records", async () => {
  rows.push({ ...existing, id: "duplicate" });
  const [med] = await readMedications(owner, date);
  expect(med.ambiguous).toBe(true);
  await expect(setMedicationTaken(owner, date, med, false, active)).rejects.toThrow();
  expect(api.update).not.toHaveBeenCalled();
  expect(api.create).not.toHaveBeenCalled();
});

it("rejects a partial read and prevents a late owner change from writing", async () => {
  api.filter.mockResolvedValueOnce(Object.assign([], { partial: true }));
  await expect(readMedications(owner, date)).rejects.toThrow();
  api.filter.mockImplementationOnce(async () => {
    api.me.mockResolvedValue({ id: "different" });
    return [existing];
  });
  await expect(setMedicationTaken(owner, date, { name: "Sample", dose: "one", row: existing }, false, active)).rejects.toThrow();
  expect(api.update).not.toHaveBeenCalled();
});

it("requires exact persisted read-back even if a write returns complete fields", async () => {
  api.update.mockResolvedValueOnce({ ...existing, taken: false });
  await expect(setMedicationTaken(owner, date, { name: "Sample", dose: "one", row: existing }, false, active)).rejects.toThrow();
  expect(rows[0]).toEqual(existing);
});
