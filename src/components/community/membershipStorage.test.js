import { beforeEach, expect, it } from "vitest";
import {
  isJoined, markJoined, clearJoined, circlePostedEver, markCirclePosted, circleSeenCount, markCircleSeen,
} from "./circlesConfig";
import { isClubJoined, markClubJoined, clearClubJoined, dailyReadClubKey } from "./clubsConfig";

beforeEach(() => localStorage.clear());

it("does not assign old device-wide markers to a signed-in owner", () => {
  localStorage.setItem("fw_circle_pcos", "1");
  localStorage.setItem("fw_circle_seen_pcos", "17");
  localStorage.setItem("fw_circle_posted_pcos", "1");
  localStorage.setItem("fw_club_join_slow-mornings", "1");
  expect(isJoined("pcos", "first")).toBe(false);
  expect(circleSeenCount("pcos", "first")).toBe(0);
  expect(circlePostedEver("pcos", "first")).toBe(false);
  expect(isClubJoined("slow-mornings", "first")).toBe(false);
});

it("isolates circle joins, first posts and seen counts on a shared device", () => {
  markJoined("pcos", "first");
  markCirclePosted("pcos", "first");
  markCircleSeen("pcos", 8, "first");
  expect(isJoined("pcos", "second")).toBe(false);
  expect(circlePostedEver("pcos", "second")).toBe(false);
  expect(circleSeenCount("pcos", "second")).toBe(0);
  markJoined("pcos", "second");
  clearJoined("pcos", "second");
  expect(isJoined("pcos", "first")).toBe(true);
  expect(circlePostedEver("pcos", "first")).toBe(true);
  expect(circleSeenCount("pcos", "first")).toBe(8);
});

it("isolates club membership including a reader’s corner and ignores missing owners", () => {
  const key = dailyReadClubKey("a-book");
  markClubJoined(key, "first");
  expect(isClubJoined(key, "second")).toBe(false);
  clearClubJoined(key, "second");
  expect(isClubJoined(key, "first")).toBe(true);
  markClubJoined("slow-mornings");
  markJoined("pcos", "");
  expect(isClubJoined("slow-mornings")).toBe(false);
  expect(isJoined("pcos", "")).toBe(false);
  expect(localStorage.length).toBe(1);
});
