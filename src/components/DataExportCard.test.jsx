import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import DataExportCard from "./DataExportCard";

const api = vi.hoisted(() => ({ filter: vi.fn(), me: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.me },
    entities: new Proxy({}, {
      get: (_, name) => ({ filter: (...args) => api.filter(name, ...args) }),
    }),
  },
}));

const user = { id: "owner", email: "a&b<em>@example.test" };
const entry = { id: "entry", user_id: user.id, body: "A private note" };
const downloads = [];

function readText(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

function prepare() {
  fireEvent.click(screen.getByRole("button", { name: "Prepare data export" }));
}

beforeEach(() => {
  downloads.length = 0;
  api.me.mockReset().mockResolvedValue(user);
  api.filter.mockReset().mockResolvedValue([]);
  vi.stubGlobal("Blob", window.Blob);
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL(blob) {
      downloads.push(blob);
      return "blob:export";
    }
    static revokeObjectURL() {}
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Data export", () => {
  it("limits parallel requests and exports all pages and the freshly checked email", async () => {
    let inflight = 0;
    let highest = 0;
    const entries = Array.from({ length: 1101 }, (_, id) => ({ ...entry, id: String(id) }));
    api.filter.mockImplementation(async (name, query, sort, limit, skip) => {
      inflight++;
      highest = Math.max(highest, inflight);
      await Promise.resolve();
      inflight--;
      return name === "JournalEntries" ? entries.slice(skip, skip + limit) : [];
    });
    render(<DataExportCard user={{ ...user, email: "stale@example.invalid" }} />);
    prepare();
    await screen.findByText(/your export is ready/i);
    expect(highest).toBeLessThanOrEqual(3);
    const payload = JSON.parse(await readText(downloads[0]));
    expect(payload.account).toEqual(user);
    expect(payload.data.JournalEntries).toEqual(entries);
  });

  it("rejects explicitly partial responses, including an otherwise valid final page", async () => {
    api.filter.mockImplementation(async name => name === "JournalEntries" ? Object.assign([entry], { partial: true }) : []);
    render(<DataExportCard user={user} />);
    prepare();
    await screen.findByRole("alert");
    expect(downloads).toHaveLength(0);
  });

  it("stops paging when the export closes or changes account", async () => {
    let finish;
    api.filter.mockImplementation(name => name === "DailyCheckins"
      ? new Promise(resolve => { finish = resolve; }) : Promise.resolve([]));
    const view = render(<DataExportCard user={user} />);
    prepare();
    await act(async () => {});
    view.unmount();
    await act(async () => finish(Array.from({ length: 100 }, (_, id) => ({ ...entry, id: String(id) }))));
    expect(api.filter.mock.calls.filter(([name]) => name === "DailyCheckins")).toHaveLength(1);
    expect(downloads).toHaveLength(0);
  });

  it("blocks both files on a failed read and rebuilds both from fresh data on retry", async () => {
    api.filter.mockImplementation(async name => {
      if (name === "JournalEntries") throw new Error("Read failed");
      return name === "DailyCheckins" ? [{ id: "stale", user_id: user.id }] : [];
    });
    render(<DataExportCard user={user} />);
    prepare();
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(downloads).toHaveLength(0);

    api.filter.mockClear().mockImplementation(async name => name === "JournalEntries" ? [entry] : []);
    fireEvent.click(screen.getByRole("button", { name: "Retry export" }));
    await screen.findByText(/your export is ready/i);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(downloads).toHaveLength(2);
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(2);
    const json = downloads.find(blob => blob.type === "application/json");
    const html = downloads.find(blob => blob.type === "text/html");
    const payload = JSON.parse(await readText(json));
    expect(payload.account).toEqual(user);
    expect(Object.keys(payload.data)).toHaveLength(21);
    expect(payload.data.JournalEntries).toEqual([entry]);
    expect(payload.data.DailyCheckins).toEqual([]);
    for (const name of Object.keys(payload.data)) {
      expect(api.filter).toHaveBeenCalledWith(name, { user_id: user.id }, "-created_date", 100, 0);
    }
    const summary = await readText(html);
    expect(summary).toContain("a&amp;b&lt;em&gt;@example.test");
    expect(summary).toContain("JournalEntries");
    expect(summary).not.toContain(entry.body);
  });

  it("includes later pages and blocks duplicate rows", async () => {
    const page = Array.from({ length: 100 }, (_, id) => ({ ...entry, id: String(id) }));
    api.filter.mockImplementation(async (name, query, sort, limit, skip) =>
      name === "JournalEntries" ? (skip ? [entry] : page) : []);
    render(<DataExportCard user={user} />);
    prepare();
    await screen.findByText(/your export is ready/i);
    const payload = JSON.parse(await readText(downloads[0]));
    expect(payload.data.JournalEntries).toEqual([...page, entry]);
    api.filter.mockImplementation(async name => name === "JournalEntries" ? page : []);
    prepare();
    await screen.findByRole("alert");
    expect(downloads).toHaveLength(2);
  });

  it("checks the signed-in account again before downloading", async () => {
    let finish;
    api.filter.mockImplementation(name => name === "JournalEntries"
      ? new Promise(resolve => { finish = resolve; })
      : Promise.resolve([]));
    render(<DataExportCard user={user} />);
    prepare();
    await act(async () => {});
    api.me.mockResolvedValue({ id: "another-owner" });
    await act(async () => { finish([entry]); });
    await screen.findByRole("alert");
    expect(api.me.mock.calls).toEqual([[{ fresh: true }], [{ fresh: true }]]);
    expect(downloads).toHaveLength(0);
  });

  it("rejects a mixed-owner result even when the first row belongs to the account", async () => {
    api.filter.mockImplementation(async name => name === "JournalEntries"
      ? [entry, { ...entry, id: "other", user_id: "another-owner" }]
      : []);
    render(<DataExportCard user={user} />);
    prepare();
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(downloads).toHaveLength(0);
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  });

  it("discards pending results when the account changes before the read finishes", async () => {
    let finishRead;
    const pending = new Promise(resolve => { finishRead = resolve; });
    api.filter.mockImplementation(name => name === "JournalEntries" ? pending : Promise.resolve([]));
    const { rerender } = render(<DataExportCard user={user} />);
    prepare();
    await act(async () => {});
    rerender(<DataExportCard user={{ id: "new-owner" }} />);
    await act(async () => { finishRead([entry]); });
    expect(downloads).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Prepare data export" })).toBeEnabled();
  });
});
