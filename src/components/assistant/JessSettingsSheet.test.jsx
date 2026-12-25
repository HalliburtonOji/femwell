import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import {
  allowsJessMemory, readJessPrivacy, loadTopMemories, createUserMemory, deactivateAllMemories,
  deactivateMemory, updateMemoryContent, extractMemoriesFromConversation, saveJessPreferences,
} from "@/services/jessMemoryService";
import JessSettingsSheet from "./JessSettingsSheet";

vi.mock("@/lib/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn() },
    entities: Object.fromEntries(["UserProfile", "JessMemory"].map(name =>
      [name, { filter: vi.fn(), create: vi.fn(), update: vi.fn() }])),
    agents: { createConversation: vi.fn(), addMessage: vi.fn() },
  },
}));

const owner = { id: "owner", email: "fixture@example.invalid" };
const profile = { id: "profile", user_id: owner.id, consent_ai_processing: true, jess_name: "Jess" };
const memory = { id: "memory", user_id: owner.id, content: "I prefer quiet mornings", is_active: true, memory_type: "preference" };
const profiles = base44.entities.UserProfile;
const memories = base44.entities.JessMemory;
const sheet = props => <JessSettingsSheet open user={owner} {...props} />;
const button = name => screen.getByRole("button", { name });
const click = name => fireEvent.click(button(name));
let rows;
let current;

beforeEach(() => {
  vi.resetAllMocks();
  window.localStorage.clear();
  rows = [{ ...memory }];
  current = { ...profile };
  useAuth.mockReturnValue({ isAuthenticated: true, user: owner });
  base44.auth.me.mockResolvedValue(owner);
  profiles.filter.mockImplementation(async () => current ? [current] : []);
  profiles.update.mockImplementation(async (id, patch) => {
    current = { ...current, ...patch };
    return current;
  });
  memories.filter.mockImplementation(async (query, sort, limit, offset) => rows
    .filter(row => Object.entries(query).every(([key, value]) => row[key] === value))
    .slice(offset, offset + limit));
  memories.create.mockImplementation(async patch => {
    const row = { id: "new", ...patch };
    rows.push(row);
    return row;
  });
  memories.update.mockImplementation(async (id, patch) => {
    const row = rows.find(item => item.id === id);
    Object.assign(row, patch);
    return row;
  });
});

describe("Jess consent and memory boundaries", () => {
  it("uses the existing AI consent and defaults to memory only on a real consented profile", () => {
    expect(allowsJessMemory(null)).toBe(false);
    expect(allowsJessMemory({ ...profile, consent_ai_processing: "true" })).toBe(false);
    expect(allowsJessMemory(profile)).toBe(true);
    expect(allowsJessMemory({ ...profile, jess_privacy: "{bad" })).toBe(false);
    expect(allowsJessMemory({ ...profile, jess_privacy: '{"reference_past":false}' })).toBe(false);
    expect(readJessPrivacy({ ...profile, jess_privacy: '{"read_journal":true,"share_anon":"false"}' }))
      .toEqual({ read_journal: true, reference_past: true, share_anon: false });
  });

  it.each([null, { ...profile, consent_ai_processing: false }, { ...profile, jess_privacy: { reference_past: false } }])(
    "does not read or create memories without consent", async denied => {
      current = denied;
      expect(await loadTopMemories(owner.id)).toEqual([]);
      await expect(createUserMemory(owner.id, "A new memory")).rejects.toThrow();
      expect(memories.filter).not.toHaveBeenCalled();
      expect(memories.create).not.toHaveBeenCalled();
    },
  );

  it("excludes stale memories after consent is withdrawn during a read", async () => {
    memories.filter.mockImplementationOnce(async () => {
      current = { ...profile, jess_privacy: { reference_past: false } };
      return rows;
    });
    expect(await loadTopMemories(owner.id)).toEqual([]);
  });

  it("rejects conflicting profiles and mixed accounts", async () => {
    profiles.filter.mockResolvedValueOnce([profile, { ...profile, id: "old", jess_privacy: { reference_past: false } }]);
    expect(await loadTopMemories(owner.id)).toEqual([]);
    memories.filter.mockResolvedValueOnce([...rows, { ...memory, id: "private", user_id: "other" }]);
    expect(await loadTopMemories(owner.id)).toEqual([]);
    memories.filter.mockResolvedValueOnce([{ ...memory, user_id: "other" }]);
    await expect(deactivateMemory(memory.id, owner.id)).rejects.toThrow();
    expect(memories.update).not.toHaveBeenCalled();
  });

  it("does not invoke a background extractor", async () => {
    await extractMemoriesFromConversation([{ role: "user", text: "private transcript".repeat(5) }], owner.id, "thread");
    expect(base44.agents.createConversation).not.toHaveBeenCalled();
    expect(memories.create).not.toHaveBeenCalled();
  });

  it("blocks duplicate saves and waits for a verified record", async () => {
    let resolve;
    memories.create.mockImplementationOnce(patch => new Promise(done => {
      resolve = () => {
        const row = { ...patch, id: "new" };
        rows.push(row);
        done(row);
      };
    }));
    const first = createUserMemory(owner.id, "A new memory");
    await waitFor(() => expect(memories.create).toHaveBeenCalledOnce());
    await expect(createUserMemory(owner.id, "A new memory")).rejects.toThrow();
    resolve();
    expect((await first).id).toBe("new");
    expect((await createUserMemory(owner.id, "A new memory")).id).toBe("new");
    expect(memories.create).toHaveBeenCalledOnce();
  });

  it("stops a lost receipt from causing a second create", async () => {
    memories.create.mockImplementationOnce(async patch => {
      rows.push({ id: "lost", ...patch });
      throw new Error("Lost receipt");
    });
    await expect(createUserMemory(owner.id, "A saved note")).rejects.toThrow();
    expect((await createUserMemory(owner.id, "A saved note")).id).toBe("lost");
    expect(memories.create).toHaveBeenCalledOnce();
  });

  it("checks the exact saved content instead of trusting a write response", async () => {
    memories.update.mockResolvedValueOnce({ ...memory, content: "Updated" });
    await expect(updateMemoryContent(memory.id, "Updated", owner.id)).rejects.toThrow();
    expect(rows[0].content).toBe(memory.content);
  });

  it("stops a bulk clear on the first unverified row and preserves recent turns", async () => {
    window.localStorage.setItem("jess_memory_owner", "[1]");
    rows.push({ ...memory, id: "second" });
    memories.update.mockResolvedValueOnce({ ...memory, is_active: false, success: false });
    await expect(deactivateAllMemories(owner.id)).rejects.toThrow();
    expect(memories.update).toHaveBeenCalledOnce();
    expect(window.localStorage.getItem("jess_memory_owner")).toBe("[1]");
  });

  it("does not claim a clear if the final read still contains a memory", async () => {
    window.localStorage.setItem("jess_memory_owner", "[1]");
    memories.update.mockResolvedValueOnce({ ...memory, is_active: false });
    await expect(deactivateAllMemories(owner.id)).rejects.toThrow();
    expect(window.localStorage.getItem("jess_memory_owner")).toBe("[1]");
  });

  it("clears active memories beyond the first page and only this account’s recent turns", async () => {
    window.localStorage.setItem("jess_memory_owner", "[1]");
    window.localStorage.setItem("jess_memory_other", "[2]");
    current = { ...profile, jess_privacy: { reference_past: false } };
    rows = Array.from({ length: 101 }, (_, i) => ({ ...memory, id: "m" + i }));
    expect(await deactivateAllMemories(owner.id)).toBe(101);
    expect(rows.every(row => row.is_active === false)).toBe(true);
    expect(window.localStorage.getItem("jess_memory_owner")).toBeNull();
    expect(window.localStorage.getItem("jess_memory_other")).toBe("[2]");
  });

  it("does not write to a stale profile", async () => {
    current = { ...profile, id: "replacement" };
    await expect(saveJessPreferences(owner, profile, {})).rejects.toThrow();
    expect(profiles.update).not.toHaveBeenCalled();
  });
});

describe("Jess settings", () => {
  it("hides memories when disabled and only confirms a verified preference save", async () => {
    const onProfileChange = vi.fn();
    const changed = vi.fn();
    window.addEventListener("jess-memory-change", changed, { once: true });
    current = { ...profile, jess_privacy: { read_journal: true, reference_past: true } };
    render(sheet({ onProfileChange }));
    await screen.findByText(memory.content);
    fireEvent.click(screen.getByRole("switch", { name: /past conversations/ }));
    fireEvent.click(screen.getByRole("switch", { name: /journal entries/ }));
    expect(screen.queryByText(memory.content)).toBeNull();
    expect(screen.queryByLabelText("New memory")).toBeNull();
    click("Save preferences");
    expect(await screen.findByText("Preferences saved.")).toBeVisible();
    expect(changed.mock.calls[0][0].detail).toEqual({ owner: owner.id });
    expect(onProfileChange).toHaveBeenCalledWith(expect.objectContaining({
      jess_privacy: { reference_past: false, read_journal: false, share_anon: false },
    }));
    expect(await loadTopMemories(owner.id)).toEqual([]);
  });

  it("keeps a draft after a failed write and does not show a false success", async () => {
    const onProfileChange = vi.fn();
    profiles.update.mockResolvedValueOnce({ id: profile.id });
    render(sheet({ onProfileChange }));
    const name = await screen.findByLabelText("Name for Jess");
    fireEvent.change(name, { target: { value: "Violet" } });
    click("Save preferences");
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
    expect(name).toHaveValue("Violet");
    expect(onProfileChange).not.toHaveBeenCalled();
    expect(screen.queryByText("Preferences saved.")).toBeNull();
  });

  it("keeps a memory draft when the service cannot verify the change", async () => {
    memories.update.mockRejectedValueOnce(new Error("Offline"));
    render(sheet());
    await screen.findByText(memory.content);
    click("Edit: " + memory.content);
    fireEvent.change(screen.getByLabelText("Edit memory"), { target: { value: "New text" } });
    click("Save");
    await screen.findByRole("alert");
    expect(screen.getByLabelText("Edit memory")).toHaveValue("New text");
    expect(screen.queryByText("Memory updated.")).toBeNull();
  });

  it("hides old records on sign out and ignores late results", async () => {
    let finish;
    memories.filter.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const view = render(sheet());
    await waitFor(() => expect(memories.filter).toHaveBeenCalledOnce());
    useAuth.mockReturnValue({ isAuthenticated: false, user: owner });
    view.rerender(sheet());
    await act(async () => finish(rows));
    expect(screen.getByText(/Sign in to manage/)).toBeVisible();
    expect(screen.queryByText(memory.content)).toBeNull();
  });

  it("allows a privacy change even when the memory collection can’t load", async () => {
    memories.filter.mockRejectedValueOnce(new Error("Offline"));
    render(sheet());
    expect(await screen.findByRole("alert")).toHaveTextContent("Memories are unavailable");
    fireEvent.click(screen.getByRole("switch", { name: /past conversations/ }));
    click("Save preferences");
    expect(await screen.findByText("Preferences saved.")).toBeVisible();
  });
});
