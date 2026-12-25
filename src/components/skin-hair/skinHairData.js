import { format, parseISO, subDays } from "date-fns";
import { base44 } from "@/api/base44Client";
import { readExportRows } from "@/utils/readExportRows";
import { withTimeout } from "@/utils/safeEntity";
import { storyScope } from "@/components/lifestyle/readStorySource";
import { pickProfile } from "@/utils/userProfile";
import { hasAiConsent } from "@/utils/consent";

export const today = () => format(new Date(), "yyyy-MM-dd");
export const validDay = date => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(parseISO(date).getTime());

export function safeUrl(value) {
  if (typeof value !== "string" || !/^https:\/\//i.test(value) || /[\u0000-\u0020\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}

export class TrackerAccountError extends Error {}

export async function verifyOwner(owner) {
  const user = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account").catch(() => null);
  if (!owner || user?.id !== owner) throw new TrackerAccountError("Account changed");
}

export async function checkPhotoConsent(owner) {
  await verifyOwner(owner);
  const profiles = await readExportRows("UserProfile", owner);
  await verifyOwner(owner);
  return hasAiConsent(pickProfile(profiles));
}

async function readCheckins(owner) {
  const from = format(subDays(new Date(), 89), "yyyy-MM-dd");
  const to = today();
  const query = { user_id: owner, date: { $gte: from, $lte: to } };
  const rows = [];
  const seen = new Set();
  for (;;) {
    const page = await withTimeout(base44.entities.DailyCheckins.filter(query, "-date", 100, rows.length));
    if (!Array.isArray(page) || page.length > 100) throw new Error("Check-ins unavailable");
    for (const row of page) {
      if (!row?.id || row.user_id !== owner || !validDay(row.date) || seen.has(row.id)) {
        throw new Error("Invalid check-in");
      }
      seen.add(row.id);
      rows.push(row);
    }
    if (page.length < 100) break;
    await verifyOwner(owner);
  }
  const days = new Map();
  for (const row of rows) {
    if (row.date < from || row.date > to) continue;
    const previous = days.get(row.date);
    const stamp = value => value.updated_date || value.updated_at || value.created_date || "";
    if (!previous || stamp(previous) < stamp(row)) days.set(row.date, row);
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}

async function readTip(owner) {
  const rows = await withTimeout(base44.entities.InsightCards.filter(
    { user_id: owner, type: "SKIN_TIP" }, "-created_date", 10,
  ));
  if (!Array.isArray(rows) || rows.some(row => !row?.id || row.user_id !== owner || row.type !== "SKIN_TIP")) {
    throw new Error("Tips unavailable");
  }
  return rows.find(row => (!row.expires_at || Date.parse(row.expires_at) > Date.now()) &&
    (!row.insight_date || row.insight_date <= today())) || null;
}

async function readTrends() {
  const rows = await withTimeout(base44.entities.LifestyleItems.filter(
    { content_type: "TREND", status: "PUBLISHED" }, "-published_at", 30,
  ));
  if (!Array.isArray(rows)) throw new Error("Trends unavailable");
  return rows.filter(row => storyScope(row) === "public" && row.title && row.content_type === "TREND" &&
    row.status === "PUBLISHED" && ["Skincare", "Fashion", "Haircare", "Beauty", "Skin & Hair"].includes(row.category))
    .slice(0, 10);
}

const sources = [
  ["profile", "cycle settings", owner => readExportRows("UserProfile", owner).then(pickProfile)],
  ["checkins", "check-ins", readCheckins],
  ["skin", "skincare routine", owner => readExportRows("SkinRoutine", owner)],
  ["hair", "wash days", owner => readExportRows("HairRoutine", owner)],
  ["tip", "skin insights", readTip],
  ["trends", "trending articles", readTrends],
];

export async function loadTracker(owner) {
  await verifyOwner(owner);
  const results = await Promise.allSettled(sources.map(([, , read]) => read(owner)));
  await verifyOwner(owner);
  return {
    ...Object.fromEntries(sources.map(([name], index) => [name, results[index].value])),
    failures: sources.filter((_, index) => results[index].status === "rejected").map(([, label]) => label),
  };
}

async function readRoutine(name, owner, query) {
  const scope = { user_id: owner, ...query };
  const rows = await withTimeout(base44.entities[name].filter(scope, undefined, 2));
  await verifyOwner(owner);
  if (!Array.isArray(rows) || rows.length > 1 || rows.some(row => !row?.id ||
    Object.entries(scope).some(([field, value]) => row[field] !== value))) throw new Error("Invalid record");
  return rows[0] || null;
}

export async function saveRoutine(name, owner, payload, request) {
  await verifyOwner(owner);
  const entity = base44.entities[name];
  if (!request.current) {
    const data = { ...payload, user_id: owner, created_at: new Date().toISOString() };
    const promise = entity.create(data);
    request.current = { data, promise };
    promise.catch(() => { request.current = null; });
  }
  const { data, promise } = request.current;
  const receipt = await withTimeout(promise, 6000, "Routine");
  await verifyOwner(owner);
  if (receipt?.error || receipt?.ok === false || receipt?.success === false ||
      (receipt?.user_id && receipt.user_id !== owner)) throw new Error("Routine save failed");
  const row = await readRoutine(name, owner, receipt?.id ? { id: receipt.id } : { created_at: data.created_at });
  if (!row || Object.entries(data).some(([field, value]) => field !== "created_at" && row[field] !== value)) {
    if (!row && !receipt?.id) request.current = null;
    throw new Error("Routine unconfirmed");
  }
  request.current = null;
  return row;
}

export async function removeRoutine(name, owner, id) {
  if (!id) throw new Error("Missing record");
  await verifyOwner(owner);
  const previous = await readRoutine(name, owner, { id });
  if (!previous) return;
  const receipt = await withTimeout(base44.entities[name].delete(id), 6000, "Remove routine");
  if (receipt?.error || receipt?.ok === false || receipt?.success === false ||
      (receipt?.id && receipt.id !== id)) throw new Error("Removal failed");
  await verifyOwner(owner);
  if (await readRoutine(name, owner, { id })) throw new Error("Routine still present");
}
