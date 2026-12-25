import { beforeEach, expect, it, vi } from "vitest";
import {
  createJessHistory, deleteJessHistory, historyMessages, openJessHistory, readJessHistory, updateJessHistory,
} from "./jessHistory";

const api = vi.hoisted(() => ({
  rows: [], auth: { me: vi.fn() }, agents: { getConversation: vi.fn() },
  entities: { JessConversation: { filter: vi.fn(), create: vi.fn(), update: vi.fn() } },
}));
vi.mock("@/api/base44Client", () => ({ base44: api }));

const { filter, create, update } = api.entities.JessConversation;
const chat = {
  id: "chat", user_id: "owner", agent_conv_id: "agent", name: "A note", name_status: "named",
  is_deleted: false, message_count: 1, updated_date: "2026-01-02T10:00:00Z",
};
const voice = {
  id: "voice", user_id: "owner", conversation_type: "voice_session", message_count: 2,
  transcript: "User: Morning\n\nJess: Hi there", created_at: "2026-02-01T00:00:00Z",
};
const conversation = { id: "agent", messages: [{ id: "u", role: "user", content: "A real question" }] };
const payload = {
  user_id: "owner", conversation_type: "voice_session", message_count: 2,
  transcript: voice.transcript, preview_text: voice.transcript, name: "Voice session",
};

beforeEach(() => {
  vi.resetAllMocks();
  api.rows = [{ ...chat }, { ...voice }];
  api.auth.me.mockResolvedValue({ id: "owner" });
  filter.mockImplementation(async (query, sort, limit, skip = 0) => api.rows
    .filter(row => Object.entries(query).every(([key, value]) => row[key] === value))
    .slice(skip, skip + limit).map(row => ({ ...row })));
  update.mockImplementation(async (id, patch) => Object.assign(api.rows.find(row => row.id === id), patch));
  create.mockImplementation(async values => {
    const row = { ...values, id: "new" };
    api.rows.push(row);
    return row;
  });
  api.agents.getConversation.mockResolvedValue(conversation);
});

it("reads scoped recent history and recovers legacy voice sessions without agent IDs", async () => {
  api.rows.push({ ...chat, id: "deleted", is_deleted: true }, { ...voice, id: "broken", transcript: null });
  const rows = await readJessHistory("owner");
  expect(rows.map(row => row.id)).toEqual(["voice", "chat"]);
  expect(rows[0].name).toBe("Voice session");
  expect(filter).toHaveBeenCalledWith({ user_id: "owner" }, "-updated_date", 50, 0);
  expect(api.auth.me).toHaveBeenLastCalledWith({ fresh: true });
  const opened = await openJessHistory("owner", rows[0]);
  expect(opened.readOnly).toBe(true);
  expect(opened.messages.map(({ role, text }) => [role, text])).toEqual([["user", "Morning"], ["jess", "Hi there"]]);
  expect(api.agents.getConversation).not.toHaveBeenCalled();
});

it("never displays a deleted row or substitutes another account’s history", async () => {
  filter.mockResolvedValueOnce([chat, { ...voice, user_id: "other" }]);
  await expect(readJessHistory("owner")).rejects.toThrow();
  api.rows[1].is_deleted = true;
  await expect(openJessHistory("owner", voice)).rejects.toThrow();
  expect(api.agents.getConversation).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it("continues past a full page of deleted conversations", async () => {
  api.rows.unshift(...Array.from({ length: 50 }, (_, i) => ({ ...chat, id: "gone" + i, is_deleted: true })));
  expect((await readJessHistory("owner")).map(row => row.id)).toEqual(["voice", "chat"]);
  expect(filter).toHaveBeenCalledTimes(2);
});

it.each(["items", "list", "bare"])("replays %s messages, filtering private blocks and non-chat roles", async shape => {
  const list = [
    { id: "hidden", role: "user", content: "[JESS CONTEXT]\nPrivate details" },
    { id: "tool", role: "tool", content: "Private tool output" },
    { id: "system", role: "system", content: "Private system" },
    { id: "hidden-assistant", role: "assistant", hidden: true, content: "Another private detail" },
    { id: "u", role: "user", content: "[JESS CONTEXT]\nPrivate\n\n---\n\n[ACTION LAYER]\nSecret\n\n---\n\nMy question\n\n---\n\nAnd more detail" },
    { id: "a", role: "assistant", content: "Partial" },
    { id: "a", role: "assistant", content: JSON.stringify({ message: "One response", actions: [{ type: "WRITE_JOURNAL" }] }) },
    { id: "blank", role: "assistant", content: "" },
  ];
  api.agents.getConversation.mockResolvedValue({ id: "agent", messages: shape === "bare" ? list : { [shape]: list } });
  const result = await openJessHistory("owner", chat);
  expect(result.readOnly).toBe(false);
  expect(result.messages).toEqual([
    { id: "u", type: "bubble", role: "user", text: "My question\n\n---\n\nAnd more detail" },
    { id: "a", type: "bubble", role: "jess", text: "One response" },
  ]);
  expect(result.seenIds.has("hidden-assistant")).toBe(true);
  expect(result.seenIds.has("blank")).toBe(true);
});

it("does not reinterpret arbitrary ordinary user text as metadata", () => {
  const text = "[Hello] I need help\n\n---\n\nMore information";
  expect(historyMessages([{ role: "user", content: text }])[0].text).toBe(text);
  expect(historyMessages([{ role: "user", content: "[MODE: PRIVATE]\nSecret" }])).toEqual([]);
  expect(() => historyMessages({ messages: { bad: true } })).toThrow();
});

it.each([{ id: "other" }, { user_id: "other" }, { created_by_id: "other" }, { agent_name: "internal" }, { messages: null }])(
  "rejects unrelated or malformed agent responses %j", async fields => {
    api.agents.getConversation.mockResolvedValue({ ...conversation, ...fields });
    await expect(openJessHistory("owner", chat)).rejects.toThrow();
  },
);

it("rejects a live message from a different conversation or account", () => {
  const message = { role: "assistant", content: "Another account" };
  expect(() => historyMessages([{ ...message, user_id: "other" }], "owner", "agent")).toThrow();
  expect(() => historyMessages([{ ...message, conversation_id: "wrong" }], "owner", "agent")).toThrow();
  expect(historyMessages([{ ...message, metadata: { hidden: true } }], "owner", "agent")).toEqual([]);
});

it("detects deletion or a changed owner during an agent read before returning any content", async () => {
  api.agents.getConversation.mockImplementationOnce(async () => {
    api.rows[0].is_deleted = true;
    return conversation;
  });
  await expect(openJessHistory("owner", chat)).rejects.toThrow();
  api.rows[0].is_deleted = false;
  api.agents.getConversation.mockImplementationOnce(async () => {
    api.auth.me.mockResolvedValue({ id: "other" });
    return conversation;
  });
  await expect(openJessHistory("owner", chat)).rejects.toThrow();
});

it("does not fetch an agent conversation for a changed record or malformed voice transcript", async () => {
  api.rows[0].agent_conv_id = "changed";
  await expect(openJessHistory("owner", chat)).rejects.toThrow();
  api.rows[1].transcript = "Unknown content";
  await expect(openJessHistory("owner", voice)).rejects.toThrow();
  expect(api.agents.getConversation).not.toHaveBeenCalled();
});

it("checks exact payload and ownership when creating voice history after a lost receipt", async () => {
  create.mockImplementationOnce(async values => {
    api.rows.push({ ...values, id: "new" });
    throw new Error("Lost response");
  });
  const result = await createJessHistory("owner", payload);
  expect(result.id).toBe("new");
  expect(filter).toHaveBeenCalledWith({ user_id: "owner", created_at: expect.any(String) }, "-created_date", 2);
  expect(create).toHaveBeenCalledTimes(1);
});

it("rechecks the original pending receipt without duplicating a voice record", async () => {
  const pending = { current: null };
  filter.mockResolvedValueOnce([]);
  await expect(createJessHistory("owner", payload, undefined, pending)).rejects.toThrow();
  await expect(createJessHistory("owner", payload, undefined, pending)).resolves.toMatchObject({ id: "new" });
  expect(create).toHaveBeenCalledTimes(1);
});

it("rejects a wrong receipt or stale account before confirming a new chat", async () => {
  const fields = { user_id: "owner", agent_conv_id: "new-agent", name_status: "pending" };
  create.mockResolvedValueOnce({ id: "wrong", user_id: "other" });
  await expect(createJessHistory("owner", fields)).rejects.toThrow();
  create.mockImplementationOnce(async values => {
    api.auth.me.mockResolvedValue({ id: "other" });
    return { ...values, id: "new" };
  });
  await expect(createJessHistory("owner", fields)).rejects.toThrow();
});

it("prevents stale metadata writes or writes to a deleted row", async () => {
  api.rows[0].message_count = 3;
  await expect(updateJessHistory("owner", chat, { message_count: 2 })).rejects.toThrow();
  api.rows[0].is_deleted = true;
  await expect(updateJessHistory("owner", chat, { name: "New name" })).rejects.toThrow();
  expect(update).not.toHaveBeenCalled();
});

it("checks the persisted change and allows a safe soft-delete retry", async () => {
  await expect(updateJessHistory("owner", chat, { name: "Renamed" })).resolves.toMatchObject({ name: "Renamed" });
  update.mockResolvedValueOnce({ ...chat, is_deleted: true });
  await expect(deleteJessHistory("owner", chat)).rejects.toThrow();
  await expect(deleteJessHistory("owner", chat)).resolves.toMatchObject({ is_deleted: true });
  await expect(deleteJessHistory("owner", chat)).resolves.toMatchObject({ is_deleted: true });
  expect(update).toHaveBeenCalledTimes(3);
  expect((await readJessHistory("owner")).map(row => row.id)).toEqual(["voice"]);
});

it("drops late operations after a panel closes", async () => {
  let active = true;
  filter.mockImplementationOnce(async () => {
    active = false;
    return [chat];
  });
  await expect(deleteJessHistory("owner", chat, () => active)).rejects.toThrow();
  expect(update).not.toHaveBeenCalled();
});
