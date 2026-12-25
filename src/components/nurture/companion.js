// companion.js — per-user identity + device-local state for the Nurture Companion.
//
// UNIQUE PER USER: a deterministic seed from the account id gives each woman a distinct
// FORM (bloom species), an identity ACCENT colour, and a PERSONALITY — so two users never
// open the same companion. She can then CHANGE it (rename / reshape) — overrides stored
// device-local. Growth comes from real engagement (read elsewhere); this file is identity
// + her choices + the gentle "tend" timestamp. No scores, no streaks, never dies.

const FORMS = [
  { key: "peony",    name: "Peony",    petals: 8, round: true,  bell: false, fern: false },
  { key: "daisy",    name: "Daisy",    petals: 12, round: false, bell: false, fern: false },
  { key: "foxglove", name: "Foxglove", petals: 5, round: false, bell: true,  fern: false },
  { key: "fern",     name: "Fern",     petals: 0, round: false, bell: false, fern: true  },
  { key: "poppy",    name: "Poppy",    petals: 4, round: true,  bell: false, fern: false },
  { key: "forget",   name: "Forget-me-not", petals: 5, round: true, bell: false, fern: false },
];
export const FORM_LIST = FORMS;

// identity accent colours (the bit that stays HERS while the bloom tints with her phase)
const ACCENTS = ["#D4AF37", "#BC2E27", "#8FAF8F", "#8E6E8E", "#C17B4E", "#7FA0B0"];
const PERSONALITIES = [
  { key: "steady",  label: "Quiet & steady",  voice: "I'm here, in no hurry. We grow at our own pace." },
  { key: "curious", label: "Bright & curious", voice: "Ooh — what did we tend today? I love watching you go." },
  { key: "tender",  label: "Tender & deep",    voice: "I hold the soft things with you. Gently does it." },
  { key: "playful", label: "Playful & light",  voice: "Little and often, that's us. Come say hello." },
  { key: "wild",    label: "Wild & free",      voice: "Some days untamed, some days still — all of it allowed." },
];

// tiny deterministic string hash (FNV-ish) → unsigned int
function hash(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || "anon");
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// the SEEDED (procedural) base companion for a user — stable for that account
export function baseCompanion(userId) {
  const h = hash(userId);
  // unsigned shifts (>>>): a signed >> on a hash with the high bit set yields a NEGATIVE
  // value, and negative % len → a negative index → undefined accent/personality.
  const form = FORMS[h % FORMS.length];
  const accent = ACCENTS[(h >>> 3) % ACCENTS.length];
  const personality = PERSONALITIES[(h >>> 6) % PERSONALITIES.length];
  const defaultName = `Little ${form.name}`;
  return { seed: h, form, accent, personality, defaultName };
}

// ── her choices + the tend timestamp — CROSS-DEVICE via the CompanionState entity,
// with localStorage as a synchronous cache + offline/failure fallback. ──
//
// The entity (CompanionState) is the cross-device source of truth; localStorage mirrors it
// so the UI renders INSTANTLY and keeps working if a write wedges or the user is offline.
// Every write is OPTIMISTIC (localStorage first, synchronous) then a guarded, fire-and-forget
// entity upsert — never awaited on the interaction path, so a slow/hung backend never blocks
// or breaks the companion (see [[base44-fetch-no-timeout-hangs]]). Reads are guarded + fail-open.
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { checkGardenOwner } from "@/components/garden-elite/gardenRecords";

const keyFor = (userId) => "fw_companion_" + hash(userId);
function read(userId) { try { return JSON.parse(localStorage.getItem(keyFor(userId)) || "{}") || {}; } catch { return {}; } }
function write(userId, obj) { try { localStorage.setItem(keyFor(userId), JSON.stringify(obj)); } catch { /* ignore */ } }

// HYDRATE from the entity (call once on mount). Merges server state into the local cache —
// name/formKey from the server, tendedAt = the later of the two — so choices made on another
// device appear here. Fail-open: any error just leaves the local cache untouched.
export async function loadCompanionState(userId, suppliedRow) {
  if (!userId) return false;
  try {
    const row = suppliedRow === undefined
      ? (await base44.entities.CompanionState.filter({ user_id: userId }, "-updated_date", 1))?.[0]
      : suppliedRow;
    if (!row?.id || row.user_id !== userId) return false;
    const ov = read(userId);
    const localT = ov.tendedAt ? Date.parse(ov.tendedAt) : 0;
    const remoteT = row.tended_at ? Date.parse(row.tended_at) : 0;
    const merged = {
      name: row.name ?? ov.name ?? "",
      formKey: row.form_key || ov.formKey || "",
      tendedAt: (remoteT >= localT ? row.tended_at : ov.tendedAt) || null,
      tendNote: (remoteT >= localT ? row.tended_note : ov.tendNote) ?? "",
    };
    write(userId, merged);
    return true;
  } catch { return false; }
}

// The Garden shell reads one owned image of the companion for its identity,
// milestones and all visible editors. Failed reads never authorise a create.
export async function readCompanionRow(userId) {
  if (!userId) throw new Error("Account unavailable");
  const rows = await withTimeout(base44.entities.CompanionState.filter({ user_id: userId }, "-updated_date", 1), 6000, "Companion");
  if (!Array.isArray(rows) || rows.some(row => !row?.id || row.user_id !== userId)) throw new Error("Companion unavailable");
  return rows[0] || null;
}

// Serialise the identity and milestone updates for this account. If the first
// action creates a companion, the next one must update that newly owned row.
const writes = new Map();
export function saveCompanionFields(userId, fields) {
  const previous = writes.get(userId) || Promise.resolve();
  const task = previous.catch(() => {}).then(async () => {
    await checkGardenOwner(userId);
    const row = await readCompanionRow(userId);
    const body = fields.milestones ? { milestones: [...new Set([
      ...(Array.isArray(row?.milestones) ? row.milestones : []), ...fields.milestones,
    ])] } : fields;
    const matches = saved => saved?.id && saved.user_id === userId && (!row || row.id === saved.id) &&
      Object.entries(body).every(([key, val]) => key === "milestones"
        ? Array.isArray(saved.milestones) && val.every(k => saved.milestones.includes(k))
        : saved[key] === val);
    await checkGardenOwner(userId);
    if (matches(row)) return row;
    const request = row ? base44.entities.CompanionState.update(row.id, body)
      : base44.entities.CompanionState.create({ user_id: userId, ...body });
    const response = await withTimeout(request, 6000, "Saving companion").catch(() => null);
    const confirmed = matches(response) ? response : await readCompanionRow(userId);
    if (!matches(confirmed)) throw new Error("Change unconfirmed");
    await checkGardenOwner(userId);
    return confirmed;
  });
  writes.set(userId, task);
  return task.finally(() => { if (writes.get(userId) === task) writes.delete(userId); });
}

export async function saveGardenCompanion(userId, action, value) {
  const text = String(value ?? "").trim();
  const fields = action === "rename" ? { name: text.slice(0, 40) }
    : action === "reshape" && FORMS.some(form => form.key === text) ? { form_key: text }
    : action === "tend" ? { tended_at: new Date().toISOString(), tended_note: text.slice(0, 120) } : null;
  if (!fields) throw new Error("Invalid companion choice");
  await saveCompanionFields(userId, fields);
  const local = read(userId);
  if (action === "rename") local.name = fields.name;
  if (action === "reshape") local.formKey = fields.form_key;
  if (action === "tend") { local.tendedAt = fields.tended_at; local.tendNote = fields.tended_note; }
  write(userId, local);
  return true;
}

// WRITE-THROUGH upsert — fire-and-forget, guarded. Never awaited by the caller's UI path.
function persist(userId, patch) {
  if (!userId) return;
  const body = {};
  if ("name" in patch) body.name = patch.name;
  if ("formKey" in patch) body.form_key = patch.formKey;
  if ("tendedAt" in patch) body.tended_at = patch.tendedAt;
  if ("tendNote" in patch) body.tended_note = patch.tendNote;
  saveCompanionFields(userId, body).catch(() => {});
}

// the resolved companion = seeded base + her overrides (from the local cache)
export function getCompanion(userId) {
  const base = baseCompanion(userId);
  const ov = read(userId);
  const form = ov.formKey ? (FORMS.find((f) => f.key === ov.formKey) || base.form) : base.form;
  return {
    ...base,
    form,
    name: (ov.name && ov.name.trim()) || base.defaultName,
    tendedAt: ov.tendedAt || null,
    tendNote: ov.tendNote || "",
    customised: !!(ov.name || ov.formKey),
    formChosen: !!ov.formKey,   // she explicitly reshaped → honour it over the chapter's branched form
  };
}
export function renameCompanion(userId, name) { const v = String(name || "").slice(0, 40); const ov = read(userId); ov.name = v; write(userId, ov); persist(userId, { name: v }); }
export function reshapeCompanion(userId, formKey) { const ov = read(userId); ov.formKey = formKey; write(userId, ov); persist(userId, { formKey }); }
// "Leave a line" — a REAL reflective ritual (naming how you feel), saved cross-device.
// Replaces the old meaningless flag-flip tend: this is a genuine small act of self-care
// that counts as showing up for yourself today.
export function tendCompanion(userId, note) { const t = new Date().toISOString(); const n = String(note || "").slice(0, 120); const ov = read(userId); ov.tendedAt = t; ov.tendNote = n; write(userId, ov); persist(userId, { tendedAt: t, tendNote: n }); return t; }
export function tendedToday(userId) {
  const t = read(userId).tendedAt;
  if (!t) return false;
  try { return new Date(t).toDateString() === new Date().toDateString(); } catch { return false; }
}
