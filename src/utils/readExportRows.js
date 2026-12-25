import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";

// A partial page, duplicate record or wrong owner must never produce a file.
export async function readExportRows(name, userId, active = () => true) {
  if (!userId) throw new Error("Missing account");
  const rows = [];
  const ids = new Set();
  const limit = 100;
  for (;;) {
    if (!active()) throw new Error("Export cancelled");
    const page = await withTimeout(
      base44.entities[name].filter({ user_id: userId }, "-created_date", limit, rows.length),
      12000, name,
    );
    if (!active() || !Array.isArray(page) || page.length > limit || page.error || page.partial ||
        page.failed || page.ok === false || page.success === false) throw new Error("Invalid export data");
    for (const row of page) {
      if (typeof row?.id !== "string" || !row.id.trim() || row.user_id !== userId ||
          row.error || row.partial || row.failed || row.ok === false || row.success === false || ids.has(row.id)) {
        throw new Error("Invalid export record");
      }
      ids.add(row.id);
      rows.push(row);
    }
    if (page.length < limit) return rows;
  }
}
