import { beforeEach, expect, it, vi } from "vitest";
import {
  readerKey, readerPositions, readReaderPosition, readReaderBookmarks,
  saveReaderPosition, saveReaderBookmarks,
} from "./readerStorage";

const mark = { chapterIndex: 2, chapterId: "ch-3", pageInChapter: 3, paragraphIndex: 22, ts: 123 };

beforeEach(() => localStorage.clear());

it("keeps records scoped even when an account and book contain the key separator", () => {
  expect(readerKey("a__b", "c")).not.toBe(readerKey("a", "b__c"));
  expect(saveReaderPosition("a__b", "c", mark)).toBe(true);
  expect(saveReaderBookmarks("a__b", "c", [mark])).toBe(true);
  expect(readReaderPosition("a__b", "c")).toEqual(mark);
  expect(readReaderBookmarks("a__b", "c")).toEqual([mark]);
  expect(readReaderPosition("a", "b__c")).toBeNull();
  expect(readReaderBookmarks("a", "b__c")).toEqual([]);
  expect(readerPositions(localStorage, "a")).toEqual([]);
  expect(readerPositions(localStorage, "a__b")).toEqual([{ ...mark, bookId: "c", kind: "book" }]);
});

it("preserves unowned positions without importing them into a new account", () => {
  localStorage.setItem("fw_reader_pos_105", JSON.stringify(mark));
  localStorage.setItem("fw_reader_bookmarks_105", JSON.stringify([mark]));
  expect(readReaderPosition("reader", "105")).toBeNull();
  expect(readReaderBookmarks("reader", "105")).toEqual([]);
  expect(saveReaderPosition(null, "105", mark)).toBe(false);
  expect(saveReaderBookmarks(null, "105", [mark])).toBe(false);
  expect(localStorage.getItem("fw_reader_pos_105")).toBe(JSON.stringify(mark));
  expect(readerPositions(localStorage, null)).toEqual([]);
});

it("recovers valid scoped page-only records and ignores damaged values", () => {
  localStorage.setItem(readerKey("reader", "105"), JSON.stringify({ chapterIndex: 3, pageInChapter: 4 }));
  localStorage.setItem(readerKey("reader", "514"), JSON.stringify({ chapterIndex: -1 }));
  localStorage.setItem(readerKey("reader", "invalid"), "{");
  expect(readerPositions(localStorage, "reader")).toEqual([
    { chapterIndex: 3, pageInChapter: 4, paragraphIndex: null, ts: 0, kind: "book", bookId: "105" },
  ]);
});

it("requires bookmark and position readback before reporting a save", () => {
  const setter = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {});
  try {
    expect(saveReaderPosition("reader", "105", mark)).toBe(false);
    expect(saveReaderBookmarks("reader", "105", [mark])).toBe(false);
  } finally { setter.mockRestore(); }
});
