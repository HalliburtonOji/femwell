import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { CONTENT_CATEGORIES, mapLegacyCategory } from "@/utils/contentCategory";

const validId = value => typeof value === "string" && value.trim() && value === value.trim();
const failed = value => !value || value.error || value.failed || value.partial || value.ok === false || value.success === false;
const sameFields = (row, fields) => Object.entries(fields).every(([key, value]) =>
  Array.isArray(value) ? JSON.stringify(row[key]) === JSON.stringify(value) : row[key] === value
);

export async function verifyAdmin(expectedId) {
  const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (failed(account) || account.role !== "admin" || !validId(account.id) ||
      (expectedId != null && account.id !== expectedId)) throw new Error("Admin access required");
  return account.id;
}

function validateRows(rows, query = {}) {
  if (failed(rows) || !Array.isArray(rows) || rows.some(row =>
    failed(row) || !validId(row.id) || !sameFields(row, query)) ||
    new Set(rows.map(row => row.id)).size !== rows.length) {
    throw new Error("Records unavailable");
  }
  return rows;
}

async function exact(entity, query) {
  const rows = validateRows(await withTimeout(
    base44.entities[entity].filter(query, "-created_date", 2), 6000, "Verify record"
  ), query);
  if (rows.length > 1) throw new Error("Duplicate records");
  return rows[0] || null;
}

const tools = {
  lifestyle: {
    title: "Fix legacy category labels", source: "LifestyleItems",
    description: "Change Womens Health to Women’s Health on one Lifestyle item.",
  },
  panic: {
    title: "Consolidate PanicLog → PanicSessions", source: "PanicLog",
    description: "Copy one dated entry to PanicSessions and keep its original. Check for existing copies first.",
    migration: "panic_log_to_sessions_v1",
  },
  content: {
    title: "Normalize ContentItems.category", source: "ContentItems",
    description: "Review one proposed category. Unrecognised labels map to other.",
    migration: "content_category_normalize_v1",
  },
};
export const migrationTools = Object.entries(tools);

function categoryPlan(row, tool) {
  if (tool === "lifestyle") {
    if (row.category !== "Womens Health") return null;
    return { before: row.category, fields: { category: "Women's Health" } };
  }
  if (CONTENT_CATEGORIES.includes(row.category)) return null;
  if (row.category != null && typeof row.category !== "string") return null;
  if (row.tags != null && (!Array.isArray(row.tags) || row.tags.some(tag => typeof tag !== "string"))) return null;
  if (row.content_type != null && typeof row.content_type !== "string") return null;
  const before = row.category || "";
  const mapped = mapLegacyCategory(before || row.tags?.join(" ") || row.content_type || "");
  return { before, fields: { category: mapped || "other" } };
}

function panicPlan(row) {
  const time = row.timestamp;
  if (!validId(row.user_id) || typeof time !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T/.test(time) || !Number.isFinite(Date.parse(time)) ||
      new Date(time.slice(0, 10) + "T12:00:00Z").toISOString().slice(0, 10) !== time.slice(0, 10)) return null;
  if (row.feeling_type && !["panic", "anxiety", "overwhelm", "anger", "sadness"].includes(row.feeling_type)) return null;
  if (row.trigger != null && typeof row.trigger !== "string") return null;
  if (row.actions_taken != null && (!Array.isArray(row.actions_taken) || row.actions_taken.some(action => typeof action !== "string"))) return null;
  if ([row.intensity, row.resolved_rating].some(value => value != null && !Number.isFinite(value))) return null;
  const fields = {
    user_id: row.user_id, day_key: time.slice(0, 10), logged_at: time, started_at: time,
    feeling_type: row.feeling_type || "anxiety", intensity: row.intensity ?? 3,
    trigger_tags: row.trigger ? [row.trigger] : [], techniques_used: row.actions_taken || [],
    migrated_from: "PanicLog",
  };
  if (row.resolved_rating != null) {
    fields.resolved_rating = row.resolved_rating;
    fields.post_session_rating = row.resolved_rating;
  }
  return { before: "PanicLog", fields, defaults: !row.feeling_type || row.intensity == null };
}

function changeFor(tool, row) {
  const change = tool === "panic" ? panicPlan(row) : categoryPlan(row, tool);
  if (!change) return null;
  return { tool, id: row.id, ...change };
}

export async function loadCandidates(tool, guard) {
  const source = base44.entities[tools[tool].source];
  await guard();
  const rows = validateRows(await withTimeout(tool === "lifestyle"
    ? source.filter({ category: "Womens Health" }, "-created_date", 500)
    : source.list("-created_date", 500), 6000, "Read candidates"),
  tool === "lifestyle" ? { category: "Womens Health" } : {});
  await guard();
  const seen = new Set();
  const duplicates = new Set();
  const candidates = [];
  let skipped = 0;
  for (const row of rows) {
    const plan = changeFor(tool, row);
    if (!plan) {
      if (tool === "panic" || (tool === "content" && !CONTENT_CATEGORIES.includes(row.category))) skipped++;
      continue;
    }
    if (tool === "panic") {
      const key = JSON.stringify([row.user_id, row.timestamp]);
      if (seen.has(key)) duplicates.add(key);
      seen.add(key);
    }
    candidates.push(plan);
  }
  const eligible = candidates.filter(plan => !duplicates.has(JSON.stringify([plan.fields.user_id, plan.fields.logged_at])));
  return { candidates: eligible, skipped: skipped + candidates.length - eligible.length, limited: rows.length >= 500 };
}

function auditFor(plan) {
  const config = tools[plan.tool];
  if (!config.migration) return null;
  return {
    entity_name: config.source, migration_name: config.migration, record_id: plan.id,
    before_value: plan.before, after_value: plan.tool === "panic" ? "PanicSessions.created" : plan.fields.category,
  };
}

async function inspect(plan, guard) {
  const source = tools[plan.tool].source;
  const audit = auditFor(plan);
  const key = audit && { entity_name: source, migration_name: audit.migration_name, record_id: plan.id };
  const copy = plan.tool === "panic" ? {
    user_id: plan.fields.user_id, logged_at: plan.fields.logged_at,
  } : null;
  await guard();
  const [row, existing, log] = await Promise.all([
    exact(source, copy ? { user_id: copy.user_id, timestamp: copy.logged_at } : { id: plan.id }),
    copy && exact("PanicSessions", copy), key && exact("MigrationLog", key),
  ]);
  await guard();
  if (!row || row.id !== plan.id) throw new Error("Source missing");
  const already = copy ? !!existing : sameFields(row, plan.fields);
  if (copy || !already) {
    if (JSON.stringify(changeFor(plan.tool, row)) !== JSON.stringify(plan)) throw new Error("Source changed");
  }
  if (existing && !sameFields(existing, plan.fields)) throw new Error("Different session");
  if (log && (!already || log.after_value !== audit.after_value)) throw new Error("Conflicting audit");
  return { already, log, audit, copy, key };
}

export async function reviewMigration(plan, guard) {
  const check = await inspect(plan, guard);
  if (check.already && (!check.audit || check.log)) return "complete";
  return check.already ? "audit" : "write";
}

const pending = new Set();
const applying = new Set();

async function write(key, send, fields, expectedId) {
  if (pending.has(key)) throw new Error("Write in progress");
  pending.add(key);
  const request = Promise.resolve().then(send).finally(() => pending.delete(key));
  const receipt = await withTimeout(request, 8000, "Save migration");
  if (failed(receipt) || !validId(receipt.id) || (expectedId && receipt.id !== expectedId) ||
      Object.keys(fields).some(field => field in receipt && !sameFields(receipt, { [field]: fields[field] }))) {
    throw new Error("Unconfirmed write");
  }
  return receipt.id;
}

export async function applyMigration(plan, action, guard) {
  const key = JSON.stringify([plan.tool, plan.id]);
  if (applying.has(key)) throw new Error("Write in progress");
  applying.add(key);
  try {
    await applyOne(plan, action, guard, key);
  } finally {
    applying.delete(key);
  }
}

async function applyOne(plan, action, guard, key) {
  const check = await inspect(plan, guard);
  if (check.already && (!check.audit || check.log)) return;
  if (action !== (check.already ? "audit" : "write")) throw new Error("Review changed");
  const source = tools[plan.tool].source;
  if (!check.already) {
    await guard();
    const id = await write(key, () => check.copy
      ? base44.entities.PanicSessions.create(plan.fields)
      : base44.entities[source].update(plan.id, plan.fields), plan.fields, check.copy ? null : plan.id);
    await guard();
    const saved = await exact(check.copy ? "PanicSessions" : source, check.copy || { id: plan.id });
    await guard();
    if (!saved || saved.id !== id || !sameFields(saved, plan.fields)) throw new Error("Change unconfirmed");
  }
  if (check.audit) {
    await guard();
    const id = await write(key + ":audit", () => base44.entities.MigrationLog.create(check.audit), check.audit);
    await guard();
    const saved = await exact("MigrationLog", check.key);
    await guard();
    if (!saved || saved.id !== id || !sameFields(saved, check.audit)) throw new Error("Audit unconfirmed");
  }
}
