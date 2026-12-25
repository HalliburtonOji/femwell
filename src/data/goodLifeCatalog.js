import { storyScope } from "@/components/lifestyle/readStorySource";
import { queryClientInstance } from "@/lib/query-client";
import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";

const PAGE_SIZE = 500;
const incomplete = value => value?.partial || value?.partialFailure || value?.error || value?.failed ||
  value?.ok === false || value?.success === false || value?.confirmed === false || value?.saved === false;

export function goodLifeVisibleRows(rows, ownerId) {
  return rows.filter(row => {
    if (incomplete(row) || typeof row?.id !== "string" || !row.id || row.id !== row.id.trim() ||
        typeof row.title !== "string" || !row.title.trim() ||
        (row.status != null && row.status !== "PUBLISHED") ||
        (row.tags != null && (!Array.isArray(row.tags) || row.tags.some(tag => typeof tag !== "string"))) ||
        (row.summary != null && typeof row.summary !== "string") ||
        (row.excerpt != null && typeof row.excerpt !== "string")) return false;
    const scope = storyScope(row, ownerId);
    const visibility = String(row.visibility ?? "public").toLowerCase();
    if (visibility !== "public" && !(scope === "owned" && visibility === "private")) return false;
    return scope === "public" || scope === "owned";
  });
}

export async function readGoodLifePage(query, sort, limit, offset) {
  const args = [query, sort, limit];
  if (offset) args.push(offset);
  const rows = await withTimeout(base44.entities.LifestyleItems.filter(...args), 8000, "Good life");
  if (!Array.isArray(rows) || incomplete(rows) || rows.length > limit) throw new Error("Library unavailable");
  const visible = goodLifeVisibleRows(rows).filter(row => !query.media_type || row.media_type === query.media_type);
  const ids = new Set(visible.map(row => row.id));
  if (ids.size !== visible.length) throw new Error("Repeated library item");
  // Pagination follows the source page, including excluded rows. Only public
  // records are kept in the shared query cache.
  return { rows: visible, count: rows.length, hasMore: rows.length === limit };
}

export function goodLifeCatalogPage(offset = 0) {
  const query = { status: "PUBLISHED" };
  const sort = "-engagement_score";
  if (offset) return readGoodLifePage(query, sort, PAGE_SIZE, offset);
  return queryClientInstance.fetchQuery({
    queryKey: ["good-life", "LifestyleItems", "PUBLISHED", sort, PAGE_SIZE],
    queryFn: () => readGoodLifePage(query, sort, PAGE_SIZE),
    staleTime: 30_000,
    retry: false,
  });
}

export async function goodLifePublishedCatalog() {
  return (await goodLifeCatalogPage()).rows;
}
