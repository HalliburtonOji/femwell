import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useLocalDay } from "./useLocalDay";

function Clock() {
  return <span>{useLocalDay()}</span>;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("shares one timer and refreshes both views at local midnight, then stops on unmount", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 2, 28, 23, 59, 59, 900));
  const view = render(<><Clock /><Clock /></>);
  expect(screen.getAllByText("2026-03-28")).toHaveLength(2);
  expect(vi.getTimerCount()).toBe(1);
  act(() => { vi.advanceTimersByTime(100); });
  expect(screen.getAllByText("2026-03-29")).toHaveLength(2);
  expect(vi.getTimerCount()).toBe(1);
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("suspends the timer while hidden and reads the current calendar day on return", () => {
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.setSystemTime(new Date(2026, 11, 31, 23, 59));
  render(<Clock />);
  hidden.mockReturnValue(true);
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  expect(vi.getTimerCount()).toBe(0);
  vi.setSystemTime(new Date(2027, 0, 2));
  hidden.mockReturnValue(false);
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  expect(screen.getByText("2027-01-02")).toBeVisible();
  vi.setSystemTime(new Date(2027, 0, 3));
  act(() => window.dispatchEvent(new Event("focus")));
  expect(screen.getByText("2027-01-03")).toBeVisible();
  vi.setSystemTime(new Date(2027, 0, 4));
  act(() => window.dispatchEvent(new Event("pageshow")));
  expect(screen.getByText("2027-01-04")).toBeVisible();
});
