import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import DataExportCard from "./DataExportCard";

const api = vi.hoisted(() => ({ filter: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    entities: new Proxy({}, {
      get: (_, name) => ({ filter: query => api.filter(name, query) }),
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
      expect(api.filter).toHaveBeenCalledWith(name, { user_id: user.id });
    }
    const summary = await readText(html);
    expect(summary).toContain("a&amp;b&lt;em&gt;@example.test");
    expect(summary).toContain("JournalEntries");
    expect(summary).not.toContain(entry.body);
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
    rerender(<DataExportCard user={{ id: "new-owner" }} />);
    await act(async () => { finishRead([entry]); });
    expect(downloads).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Prepare data export" })).toBeEnabled();
  });
});
