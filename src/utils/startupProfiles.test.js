import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createStartupProfiles } from "./startupProfiles";

const read = vi.hoisted(() => vi.fn());
vi.mock("./userProfile", () => ({ readProfileRows: read }));

beforeEach(() => {
  vi.useFakeTimers();
  read.mockReset().mockImplementation(async user_id => [{ id: "p", user_id }]);
});
afterEach(() => vi.useRealTimers());

it("starts the shared profile request only after the initial page is ready", async () => {
  const startup = createStartupProfiles("owner");
  const first = startup.read();
  const second = startup.read();
  expect(read).not.toHaveBeenCalled();
  const page = startup.start();
  expect(page).toBe(first);
  expect(second).toBe(first);
  await expect(page).resolves.toEqual([{ id: "p", user_id: "owner" }]);
  expect(read).toHaveBeenCalledExactlyOnceWith("owner");
  await startup.read();
  expect(read).toHaveBeenCalledTimes(2);
});

it("allows onboarding and reminders to continue when the page never starts", async () => {
  const startup = createStartupProfiles("owner");
  const request = startup.read();
  await vi.advanceTimersByTimeAsync(650);
  await expect(request).resolves.toEqual([{ id: "p", user_id: "owner" }]);
  expect(read).toHaveBeenCalledOnce();
});

it("discards delayed data and cancels a waiting request on account switch", async () => {
  const first = createStartupProfiles("old");
  const waiting = expect(first.read()).rejects.toThrow("Account changed");
  first.cancel();
  await waiting;
  expect(read).not.toHaveBeenCalled();
  let release;
  read.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const second = createStartupProfiles("another");
  const request = expect(second.start()).rejects.toThrow("Account changed");
  await Promise.resolve();
  second.cancel();
  release([{ id: "old", user_id: "another" }]);
  await request;
  await expect(createStartupProfiles("new").start()).resolves.toEqual([{ id: "p", user_id: "new" }]);
});
