import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import GardenEliteShell from "./GardenEliteShell";
import { archiveChapter, localChapters, pendingChapters } from "@/components/nurture/garden";
import { getCompanion, saveGardenCompanion } from "@/components/nurture/companion";
import { detectMilestones, localMilestones } from "@/components/nurture/milestones";
import { rememberMine } from "@/components/journal/echo/echoAnon";
import { saveGardenRecord } from "./gardenRecords";

const api = vi.hoisted(() => {
  const entity = () => ({ filter: vi.fn(), update: vi.fn(), create: vi.fn() });
  return { owner: vi.fn(), auth: null, companion: entity(), chapters: entity(), journal: entity(), empty: entity(), loadTier: vi.fn(), share: vi.fn() };
});
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ isAuthenticated: true, user: { id: api.auth } }) }));
vi.mock("@/api/base44Client", () => ({
  base44: { auth: { me: api.owner }, entities: new Proxy({
    CompanionState: api.companion, GardenChapter: api.chapters, JournalEntries: api.journal,
  }, { get: (obj, name) => obj[name] || api.empty }) },
}));
vi.mock("@/components/nurture/companionShare", () => ({
  loadShareTier: api.loadTier,
  optIntoSharedGarden: api.share, optOutOfSharedGarden: vi.fn(), loadSharedGarden: vi.fn(),
}));
vi.mock("@/components/brand/PageTop", () => ({ FwFloraHero: ({ title }) => <h1>{title}</h1> }));
vi.mock("@/components/brand/flora", async (original) => ({
  ...await original(), Bouquet: () => null, RichBloomV2: () => null, Pollinator: () => null,
}));
vi.mock("@/components/growth/GrowthLive", () => ({ GardenGrowth: () => null }));

const owner = "garden-owner";
const row = { id: "flower-1", user_id: owner, name: "Iris", form_key: "fern", milestones: ["first_book_chapter"] };
const chapter = { chapter_key: "2025-01", label: "January 2025", season: "winter", summary: "A saved chapter" };

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  api.auth = owner;
  api.owner.mockResolvedValue({ id: owner });
  api.loadTier.mockResolvedValue("veiled");
  api.empty.filter.mockResolvedValue([]);
  api.chapters.filter.mockResolvedValue([]);
  api.journal.filter.mockResolvedValue([]);
  api.companion.filter.mockResolvedValue([row]);
  api.companion.update.mockImplementation(async (id, fields) => ({ ...row, id, ...fields }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("one Garden, one owned companion", () => {
  it("holds activity until the companion is requested, supports immediate Share and does not duplicate the batch", async () => {
    const observers = new Map();
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback) { this.callback = callback; }
      observe(node) { observers.set(node, this.callback); }
      disconnect() {}
    });
    let finish;
    api.journal.filter.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    render(<MemoryRouter><GardenEliteShell /></MemoryRouter>);
    await screen.findByText("Iris · your companion");
    expect(api.journal.filter).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Tend" })).toBeEnabled();
    const share = screen.getByRole("button", { name: "Share" });
    fireEvent.click(share);
    const panel = await screen.findByRole("dialog", { name: "Share your companion" });
    await waitFor(() => expect(api.journal.filter).toHaveBeenCalledTimes(1));
    expect(within(panel).queryByText("Save image")).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(share).toHaveFocus());
    fireEvent.click(share);
    await act(async () => finish([]));
    await screen.findByRole("button", { name: "Save image" });
    expect(api.journal.filter).toHaveBeenCalledTimes(1);
  });

  it("loads the activity once on scroll, rejects an incomplete batch and recovers with a fresh read", async () => {
    const observers = new Map();
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback) { this.callback = callback; }
      observe(node) { observers.set(node, this.callback); }
      disconnect() {}
    });
    api.journal.filter.mockRejectedValueOnce(new Error("offline"));
    rememberMine("echo", owner);
    render(<MemoryRouter><GardenEliteShell /></MemoryRouter>);
    await screen.findByText("Iris · your companion");
    expect(api.journal.filter).not.toHaveBeenCalled();
    const node = [...observers.keys()].find(element => element.style.minHeight === "600px");
    const reveal = observers.get(node);
    act(() => reveal([{ isIntersecting: true }]));
    await screen.findByText(/Some garden activity is unavailable/);
    expect(api.companion.update).not.toHaveBeenCalled();
    expect(api.chapters.create).not.toHaveBeenCalled();
    expect(screen.queryByText(/This week:/)).toBeNull();
    expect(screen.getByRole("checkbox", { name: /Add my companion/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(localMilestones(owner)).toContain("first_community_act"));
    expect(api.journal.filter).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("checkbox", { name: /Add my companion/ })).toBeEnabled();
  });

  it("discards pending activity on an account switch and never archives the first member’s activity", async () => {
    let finish;
    api.journal.filter.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const view = render(<MemoryRouter><GardenEliteShell /></MemoryRouter>);
    await waitFor(() => expect(api.journal.filter).toHaveBeenCalledTimes(1));
    api.auth = "second";
    api.owner.mockResolvedValue({ id: "second" });
    api.companion.filter.mockResolvedValue([{ ...row, user_id: "second", name: "Dahlia" }]);
    view.rerender(<MemoryRouter><GardenEliteShell /></MemoryRouter>);
    await screen.findByText("Dahlia · your companion");
    await act(async () => finish([{ user_id: owner, id: "previous", date: "2025-02-02" }]));
    expect(api.chapters.create).not.toHaveBeenCalled();
    expect(screen.queryByText("Iris · your companion")).toBeNull();
  });
  it.each([false, true])("counts only an owned echo for a community bloom (owned: %s)", async owned => {
    localStorage.setItem("fw_game_old", "1");
    rememberMine("echo", owned ? owner : "other");
    render(<MemoryRouter><GardenEliteShell /></MemoryRouter>);
    await screen.findByRole("checkbox", { name: /Add my companion/ });
    expect(localMilestones(owner).includes("first_community_act")).toBe(owned);
    expect(api.journal.filter).toHaveBeenCalledTimes(1);
    expect(api.chapters.filter).toHaveBeenCalledTimes(1);
  });

  it("clears private garden data if the account changes during the activity batch", async () => {
    api.journal.filter.mockImplementationOnce(async () => {
      api.owner.mockResolvedValue({ id: "other" });
      return [];
    });
    render(<MemoryRouter><GardenEliteShell /></MemoryRouter>);
    await screen.findByText(/Couldn’t load your account/, {}, { timeout: 5000 });
    expect(screen.queryByText("Iris · your companion")).toBeNull();
    expect(api.companion.update).not.toHaveBeenCalled();
    expect(api.chapters.create).not.toHaveBeenCalled();
  });

  it("withholds the first account's garden if the owner changes during a read and retries for the new owner", async () => {
    api.owner.mockResolvedValueOnce({ id: owner }).mockResolvedValue({ id: "second" });
    const view = render(<MemoryRouter><GardenEliteShell /></MemoryRouter>);
    await screen.findByRole("button", { name: "Try again" });
    expect(api.owner).toHaveBeenLastCalledWith({ fresh: true });
    expect(screen.queryByText("Iris · your companion")).toBeNull();
    expect(screen.getByRole("button", { name: "Tend" })).toBeDisabled();
    api.companion.filter.mockResolvedValue([{ ...row, name: "Dahlia", user_id: "second" }]);
    api.auth = "second";
    view.rerender(<MemoryRouter><GardenEliteShell /></MemoryRouter>);
    await screen.findByText("Dahlia · your companion");
    expect(screen.queryByText("Iris · your companion")).toBeNull();
  });

  it("shares the identity and history, keeps a failed draft and confirms a retry across both views", async () => {
    api.chapters.filter.mockResolvedValue([{ ...chapter, id: "chapter", user_id: owner }]);
    render(<MemoryRouter><GardenEliteShell /></MemoryRouter>);
    await screen.findByText("Iris · your companion");
    await screen.findByRole("button", { name: /January 2025/ });
    expect(api.companion.filter).toHaveBeenCalledTimes(1);
    expect(api.chapters.filter).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Explore the four stages of a flower.")).toBeVisible();
    const opener = screen.getByRole("button", { name: "Tend" });
    fireEvent.click(opener);
    const panel = await screen.findByRole("dialog", { name: /Leave a line/ });
    const draft = within(panel).getByRole("textbox");
    fireEvent.change(draft, { target: { value: "A quiet moment" } });
    api.companion.update.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(within(panel).getByRole("button", { name: "Tend the garden" }));
    await within(panel).findByRole("alert");
    expect(draft).toHaveValue("A quiet moment");
    expect(getCompanion(owner).tendNote).toBe("");
    fireEvent.click(within(panel).getByRole("button", { name: "Try again" }));
    await screen.findByText(/Today you wrote/);
    expect(getCompanion(owner).tendNote).toBe("A quiet moment");
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("clears both sharing controls after an unconfirmed write and restores the actual tier by reading again", async () => {
    api.share.mockRejectedValueOnce(new Error("readback lost"));
    render(<MemoryRouter><GardenEliteShell /></MemoryRouter>);
    const toggle = await screen.findByRole("checkbox", { name: /Add my companion/ });
    fireEvent.click(toggle);
    const check = await screen.findByRole("button", { name: "Check sharing" });
    expect(screen.queryByRole("checkbox", { name: /Add my companion/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Veiled" })).toHaveAttribute("aria-pressed", "false");
    api.loadTier.mockResolvedValue("my-flower");
    fireEvent.click(check);
    expect(await screen.findByRole("checkbox", { name: /Add my companion/ })).toBeChecked();
    expect(screen.getByRole("button", { name: "My flower" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText(/couldn’t confirm your sharing choice/)).toBeNull();
    expect(api.share).toHaveBeenCalledTimes(1);
    expect(api.loadTier).toHaveBeenLastCalledWith(owner);
  });

  it("rejects a foreign record instead of treating it as an empty garden", async () => {
    api.companion.filter.mockResolvedValue([{ ...row, user_id: "other" }]);
    await expect(saveGardenCompanion(owner, "rename", "Bluebell")).rejects.toThrow();
    expect(api.companion.create).not.toHaveBeenCalled();
    expect(api.companion.update).not.toHaveBeenCalled();
  });

  it("serialises two writes to a new companion and preserves previously earned blooms", async () => {
    let saved = null;
    api.companion.filter.mockImplementation(async () => saved ? [saved] : []);
    api.companion.create.mockImplementation(async body => { saved = { ...body, id: "first" }; return saved; });
    api.companion.update.mockImplementation(async (id, body) => { saved = { ...saved, id, ...body }; return saved; });
    await Promise.all([saveGardenCompanion(owner, "rename", "Daisy"), detectMilestones(owner, { journalCount: 50 }).saved]);
    expect(api.companion.create).toHaveBeenCalledTimes(1);
    expect(saved).toMatchObject({ name: "Daisy", milestones: ["journal_50"] });
  });

  it("shows older months immediately, uploads one at a time and joins a repeated request", async () => {
    let release;
    api.chapters.create.mockImplementationOnce(body => new Promise(resolve => {
      release = () => resolve({ ...body, id: "first" });
    }));
    api.chapters.create.mockImplementation(async body => ({ ...body, id: "second" }));
    const next = { ...chapter, chapter_key: "2025-02", label: "February 2025" };
    const uploads = [archiveChapter(owner, chapter), archiveChapter(owner, next), archiveChapter(owner, chapter)];
    expect(localChapters(owner)).toEqual([next, chapter]);
    await waitFor(() => expect(release).toBeTypeOf("function"));
    expect(api.chapters.filter).toHaveBeenCalledTimes(1);
    release();
    expect(await Promise.all(uploads)).toEqual([true, true, true]);
    expect(api.chapters.create).toHaveBeenCalledTimes(2);
    expect(pendingChapters(owner)).toEqual([]);
  });

  it("keeps a chapter on device and retries after the remote lookup fails", async () => {
    api.chapters.filter.mockRejectedValueOnce(new Error("offline"));
    expect(await archiveChapter(owner, chapter)).toBe(false);
    expect(localChapters(owner)).toEqual([chapter]);
    expect(pendingChapters(owner)).toEqual([chapter.chapter_key]);
    expect(api.chapters.create).not.toHaveBeenCalled();
    api.chapters.create.mockImplementation(async body => ({ ...body, id: "saved" }));
    expect(await archiveChapter(owner, chapter)).toBe(true);
    expect(pendingChapters(owner)).toEqual([]);
    expect(api.chapters.create).toHaveBeenCalledTimes(1);
  });

  it("checks a lost journal acknowledgement on retry before issuing another create", async () => {
    const identity = { session_date: "2026-12-25", text: "A gentle day" };
    const payload = { user_id: owner, ...identity };
    api.journal.create.mockRejectedValueOnce(new Error("lost response"));
    await expect(saveGardenRecord("JournalEntries", payload, identity)).rejects.toThrow();
    api.journal.filter.mockResolvedValue([{ ...payload, id: "saved" }]);
    expect(await saveGardenRecord("JournalEntries", payload, identity)).toMatchObject({ id: "saved" });
    expect(api.journal.create).toHaveBeenCalledTimes(1);
  });
});
