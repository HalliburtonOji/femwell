import { base44 } from "@/api/base44Client";
import { withTimeout } from "@/utils/safeEntity";
import { parseJessResponse } from "@/services/jessActions";

const live = () => true;
const validId = value => typeof value === "string" && !!value.trim() && value === value.trim();
const voice = row => row.conversation_type === "voice_session";
const text = value => typeof value === "string" ? value : "";
const unavailable = () => new Error("Conversation unavailable");
const refused = row => !row || row.error || row.ok === false || row.success === false;

async function verify(ownerId, active) {
  if (!validId(ownerId) || !active()) throw unavailable();
  const account = await withTimeout(base44.auth.me({ fresh: true }), 4500, "Account");
  if (!active() || account?.id !== ownerId || refused(account)) throw unavailable();
}

function validRow(row, ownerId) {
  return !refused(row) && validId(row.id) && row.user_id === ownerId &&
    (row.is_deleted == null || typeof row.is_deleted === "boolean");
}

function usable(row) {
  if (voice(row)) return !!text(row.transcript).trim();
  return validId(row.agent_conv_id) &&
    (row.conversation_type == null || ["chat", "text", "text_session"].includes(row.conversation_type));
}

function record(row) {
  const updated = [row.updated_date, row.updated_at, row.created_date, row.created_at]
    .find(value => typeof value === "string" && Number.isFinite(Date.parse(value)));
  return {
    ...row,
    name: text(row.name).trim() || (voice(row) ? "Voice session" : null),
    preview_text: text(row.preview_text).trim(),
    message_count: Number.isSafeInteger(row.message_count) && row.message_count >= 0 ? row.message_count : 0,
    updated_date: updated || null,
  };
}

// Legacy voice sessions have no is_deleted flag. Filter by owner at the
// source and check each record before applying the visible history limit.
export async function readJessHistory(ownerId, active = live) {
  await verify(ownerId, active);
  const found = [];
  const seen = new Set();
  const limit = 50;
  for (let offset = 0; offset < 1000 && found.length < limit; offset += limit) {
    const page = await withTimeout(base44.entities.JessConversation.filter(
      { user_id: ownerId }, "-updated_date", limit, offset,
    ), 6000, "History");
    if (!active() || !Array.isArray(page) || page.length > limit) throw unavailable();
    for (const row of page) {
      if (!validRow(row, ownerId) || seen.has(row.id)) throw unavailable();
      seen.add(row.id);
      if (!row.is_deleted && usable(row)) found.push(record(row));
    }
    if (page.length < limit) break;
    if (offset === 950 && found.length < limit) throw unavailable();
  }
  await verify(ownerId, active);
  return found.sort((a, b) => (Date.parse(b.updated_date) || 0) - (Date.parse(a.updated_date) || 0)).slice(0, limit);
}

async function exact(ownerId, query, active) {
  await verify(ownerId, active);
  const rows = await withTimeout(base44.entities.JessConversation.filter(
    { user_id: ownerId, ...query }, "-created_date", 2,
  ), 6000, "Conversation");
  if (!Array.isArray(rows) || rows.length !== 1 || !validRow(rows[0], ownerId) ||
      !Object.entries(query).every(([key, value]) => rows[0][key] === value)) throw unavailable();
  await verify(ownerId, active);
  return rows[0];
}

async function ownedConversation(ownerId, original, active) {
  if (!validRow(original, ownerId) || original.is_deleted || !usable(original)) throw unavailable();
  const row = await exact(ownerId, { id: original.id }, active);
  if (!usable(row) || voice(row) !== voice(original) ||
      (!voice(row) && row.agent_conv_id !== original.agent_conv_id)) throw unavailable();
  return row;
}

const privateBlock = /^\s*\[(?:JESS CONTEXT|ACTION LAYER|WEEKLY STATS|FEEDBACK NOTE|MEMORY CONTEXT|GROUNDING SCRIPT|MODE|VOICE MODE|SYSTEM|TASK|USER|CRITICAL|PRIVATE|INTERNAL)\b/i;
const separator = /\r?\n\r?\n---\r?\n\r?\n/;

function userText(content) {
  if (!privateBlock.test(content)) return content.trim();
  const segments = content.split(separator);
  const action = segments.findLastIndex(segment => /^\s*\[ACTION LAYER\b/i.test(segment));
  const visible = action >= 0 ? segments.slice(action + 1) : segments.slice(-1);
  if (segments.length < 2 || visible.some(segment => privateBlock.test(segment))) return "";
  return visible.join("\n\n---\n\n").trim();
}

function replyText(content) {
  const parsed = parseJessResponse(content);
  const message = text(parsed.message).trim();
  if (privateBlock.test(message) || /^\s*(?:\{|\[|```|"actions"\s*:)/.test(message)) return "";
  return message;
}

function messagesOf(data) {
  const source = data?.messages ?? data;
  const list = Array.isArray(source) ? source : source?.items ?? source?.list;
  if (!Array.isArray(list)) throw unavailable();
  return list;
}

// This is a display-only projection. Never run an action or reinsert
// context, tool output, hidden turns or metadata into the conversation.
export function historyMessages(data, ownerId, conversationId) {
  if ((ownerId && [data?.user_id, data?.owner_id, data?.created_by_id].some(value => value != null && value !== ownerId)) ||
      (conversationId && data?.id != null && data.id !== conversationId)) throw unavailable();
  const result = new Map();
  messagesOf(data).forEach((message, index) => {
    if ((ownerId && message?.user_id != null && message.user_id !== ownerId) ||
        (conversationId && message?.conversation_id != null && message.conversation_id !== conversationId)) {
      throw unavailable();
    }
    if (!message || message.hidden || message.is_hidden || message.is_deleted || message.internal ||
        message.is_private || message.visibility === "private" || message.visibility === "hidden" ||
        message.metadata?.hidden || message.metadata?.is_private ||
        message.tool_call_id || message.tool_calls?.length ||
        !["user", "assistant"].includes(message.role) || typeof message.content !== "string") return;
    const content = message.role === "user" ? userText(message.content) : replyText(message.content);
    if (!content) return;
    const id = validId(message.id) ? message.id : "history-" + index;
    const role = message.role === "user" ? "user" : "jess";
    if (result.has(id) && result.get(id).role !== role) throw unavailable();
    result.set(id, { id, role, type: "bubble", text: content });
  });
  return [...result.values()];
}

function voiceMessages(row) {
  const messages = [];
  const sections = row.transcript.trim().split(/(?:^|\r?\n\r?\n)(User|Jess|Assistant):\s*/i);
  if (sections[0].trim()) throw unavailable();
  for (let i = 1; i < sections.length; i += 2) {
    const role = sections[i].toLowerCase() === "user" ? "user" : "jess";
    const content = sections[i + 1]?.trim();
    if (!content || privateBlock.test(content)) continue;
    messages.push({ id: "voice-" + row.id + "-" + i, role, type: "bubble", text: content });
  }
  if (!messages.length) throw unavailable();
  if (row.message_count > 0 && messages.length > row.message_count) throw unavailable();
  return messages;
}

export async function openJessHistory(ownerId, original, active = live) {
  const row = await ownedConversation(ownerId, original, active);
  if (row.is_deleted) throw unavailable();
  if (voice(row)) {
    return { record: record(row), messages: voiceMessages(row), seenIds: new Set(), readOnly: true };
  }
  const data = await withTimeout(base44.agents.getConversation(row.agent_conv_id), 7000, "Conversation");
  if (!active() || refused(data) || data.id !== row.agent_conv_id ||
      (data.created_by_id != null && data.created_by_id !== ownerId) ||
      (data.user_id != null && data.user_id !== ownerId) || (data.owner_id != null && data.owner_id !== ownerId) ||
      (data.agent_name != null && data.agent_name !== "personal_assistant")) throw unavailable();
  const confirmed = await ownedConversation(ownerId, row, active);
  if (confirmed.is_deleted) throw unavailable();
  const list = messagesOf(data);
  const seenIds = new Set(list.filter(message => validId(message?.id)).map(message => message.id));
  const messages = historyMessages(list, ownerId, row.agent_conv_id);
  if (!messages.length && confirmed.message_count > 0) throw unavailable();
  return { record: record(confirmed), messages, seenIds, readOnly: false };
}

function checkReceipt(receipt, ownerId, id) {
  if (refused(receipt) || (receipt.user_id != null && receipt.user_id !== ownerId) ||
      (id && receipt.id != null && receipt.id !== id)) throw unavailable();
}

export async function createJessHistory(ownerId, payload, active = live, pending = { current: null }) {
  if (payload?.user_id !== ownerId || !usable(payload) || payload.is_deleted ||
      (voice(payload) && payload.agent_conv_id)) throw unavailable();
  await verify(ownerId, active);
  if (!pending.current) {
    const fields = { ...payload, is_deleted: false, created_at: new Date().toISOString() };
    const request = base44.entities.JessConversation.create(fields).catch(() => null);
    pending.current = { fields, request };
  }
  const { request, fields } = pending.current;
  if (fields.user_id !== ownerId || !Object.entries(payload).every(([key, value]) => fields[key] === value)) {
    throw unavailable();
  }
  const receipt = await withTimeout(request, 6000, "Save conversation");
  if (!active()) throw unavailable();
  if (receipt) checkReceipt(receipt, ownerId);
  if (receipt?.id != null && !validId(receipt.id)) throw unavailable();
  const lookup = validId(receipt?.id) ? { id: receipt.id } : { created_at: fields.created_at };
  const saved = await exact(ownerId, lookup, active);
  if (saved.is_deleted || !usable(saved) || !Object.entries(payload).every(([key, value]) => saved[key] === value)) {
    throw unavailable();
  }
  pending.current = null;
  return record(saved);
}

const editable = new Set(["name", "name_status", "preview_text", "message_count", "updated_date"]);

async function change(ownerId, original, patch, active) {
  const before = await ownedConversation(ownerId, original, active);
  const deleting = patch.is_deleted === true;
  if ((before.is_deleted && !deleting) || (!deleting && voice(before))) throw unavailable();
  const agrees = row => Object.entries(patch).every(([key, value]) => row[key] === value);
  if (agrees(before)) return record(before);
  if (!deleting && Object.keys(patch).some(key => key !== "updated_date" && before[key] !== original[key])) {
    throw unavailable();
  }
  if (!active()) throw unavailable();
  const receipt = await withTimeout(base44.entities.JessConversation.update(before.id, patch), 6000, "Update conversation");
  checkReceipt(receipt, ownerId, before.id);
  const after = await ownedConversation(ownerId, original, active);
  if (!agrees(after) || (!deleting && after.is_deleted)) throw unavailable();
  return record(after);
}

export function updateJessHistory(ownerId, original, patch, active = live) {
  if (!patch || !Object.keys(patch).length || Object.keys(patch).some(key => !editable.has(key)) ||
      Object.entries(patch).some(([key, value]) => key !== "message_count" && typeof value !== "string") ||
      (patch.message_count !== undefined && (!Number.isSafeInteger(patch.message_count) || patch.message_count < 0))) {
    return Promise.reject(unavailable());
  }
  return change(ownerId, original, patch, active);
}

export function deleteJessHistory(ownerId, original, active = live) {
  return change(ownerId, original, { is_deleted: true }, active);
}
