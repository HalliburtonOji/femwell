import { format, isValid, parse, parseISO } from "date-fns";

const unavailable = new Set(["draft", "inactive", "unpublished", "expired", "cancelled", "canceled", "deleted", "hidden", "archived"]);

// The catalogue includes full dates and text such as “Weekly · online”.
// Only compare dates that have an explicit year, without guessing at a
// missing month or day. Keep an event available throughout its listed day.
function calendarDate(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(text)) {
    const date = parseISO(text);
    return isValid(date) ? format(date, "yyyy-MM-dd") : null;
  }
  if (!/^\d{1,2}(?:\/\d{1,2}\/| [a-zA-Z]+ )\d{4}$/.test(text)) return null;
  const pattern = text.includes("/") ? "d/M/yyyy" : "d MMMM yyyy";
  const date = parse(text, pattern, new Date());
  return isValid(date) ? format(date, "yyyy-MM-dd") : null;
}

export function listingIsAvailable(row, today, event = false) {
  if (row.is_active === false || row.active === false || row.published === false ||
      row.is_published === false || row.is_draft === true || row.draft === true ||
      row.hidden === true || row.is_hidden === true || row.expired === true || row.is_expired === true ||
      unavailable.has(String(row.status || "").trim().toLowerCase())) return false;
  const end = row.expires_at || row.expires_on || row.expiry_date || row.valid_until ||
    row.end_date || row.ends_at || (event ? row.date : null);
  const day = calendarDate(end);
  return !day || day >= today;
}

export function validListingRows(rows) {
  return Array.isArray(rows) && !rows.error && !rows.partial && !rows.truncated &&
    rows.ok !== false && rows.success !== false && rows.every(row =>
      typeof row?.id === "string" && !!row.id.trim() && typeof row.title === "string" && !!row.title.trim() &&
      !row.error && !row.partial && !row.truncated && row.ok !== false && row.success !== false) &&
    new Set(rows.map(row => row.id)).size === rows.length;
}
