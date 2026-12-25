import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { communityHash } from "./communityAnon";

export async function checkCommunityOwner(userId) {
  const account = await withTimeout(base44.auth.me({ fresh: true }), 4000, "Account");
  if (!userId || account?.id !== userId || account.error || account.failed || account.partial ||
    account.ok === false || account.success === false) throw new Error("Account changed");
}

export async function communityAuthor(userId) {
  await checkCommunityOwner(userId);
  const author = await communityHash(userId);
  if (!author) throw new Error("Community identity unavailable");
  return author;
}

export async function updateMembership(userId, type, key, joining, consented = false) {
  const author_hash = await communityAuthor(userId);
  const circle = type === "circle";
  const action = joining ? "join" : "leave";
  const name = circle ? "joinCircle" : joining ? "joinClub" : "leaveClub";
  const field = circle ? "circle_key" : "club_key";
  const result = await withTimeout(base44.functions.invoke(name, {
    user_id: userId, author_hash, [field]: key,
    ...(circle ? { action, consented } : {}),
  }), 8000, "Membership");
  const data = result?.data ?? result;
  const confirmed = joining ? data?.already === true || data?.joined?.[field] === key
    : Number.isInteger(data?.left) && data.left > 0;
  if (data?.ok !== true || !confirmed) throw new Error("Membership unconfirmed");
  await checkCommunityOwner(userId);
}

export function confirmedPost(data, room, circle, club, payload) {
  const post = data?.post;
  if (data?.ok !== true || data.error || data.failed || data.partial || data.success === false ||
      typeof post?.id !== "string" || !post.id.trim() || post.room !== room || post.hidden ||
      post.private || post.is_private || (post.visibility && post.visibility !== "public") ||
      (post.status && post.status !== "visible") ||
      (post.circle || "") !== (circle || "") || (post.club || "") !== (club || "") ||
      (payload && (post.body !== payload.body || post.comments_mode !== payload.comments_mode ||
        (post.content_warning || "") !== (payload.content_warning || "") ||
        (post.author_hash != null && post.author_hash !== payload.author_hash) ||
        (post.user_id != null && post.user_id !== payload.user_id)))) {
    throw new Error("Post unconfirmed");
  }
  return post;
}

export async function readConnectionPrefs(userId) {
  await checkCommunityOwner(userId);
  const rows = await withTimeout(base44.entities.ConnectionPref.filter(
    { user_id: userId }, "-created_date", 1,
  ), 6000, "Connection preferences");
  const failed = value => value?.error || value?.failed || value?.ok === false ||
    value?.success === false || value?.partial || value?.partialFailure || value?.readError || value?.syncError;
  if (!Array.isArray(rows) || failed(rows) || rows.length > 1 || rows.some(row =>
    failed(row) || typeof row?.id !== "string" || !row.id.trim() || row.user_id !== userId ||
    (row.blocked_hashes != null && (!Array.isArray(row.blocked_hashes) ||
      row.blocked_hashes.some(hash => typeof hash !== "string" || !hash.trim()))))) {
    throw new Error("Preferences unavailable");
  }
  await checkCommunityOwner(userId);
  return rows[0] || null;
}

export async function saveConnectionPrefs(userId, original, patch) {
  const before = await readConnectionPrefs(userId);
  if (original?.id !== before?.id) throw new Error("Preferences changed");
  const updated_at = new Date().toISOString();
  const action = before
    ? base44.entities.ConnectionPref.update(before.id, { ...patch, updated_at })
    : base44.entities.ConnectionPref.create({ user_id: userId, ...patch, created_at: updated_at, updated_at });
  const result = await withTimeout(action, 6000, "Update preferences");
  const after = await readConnectionPrefs(userId);
  if (!after || after.id !== (before?.id || result?.id) ||
      Object.entries(patch).some(([field, value]) => after[field] !== value)) {
    throw new Error("Preferences unconfirmed");
  }
  return after;
}
