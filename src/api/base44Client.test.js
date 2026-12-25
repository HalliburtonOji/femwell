import { beforeEach, describe, expect, it, vi } from "vitest";
import { base44 } from "./base44Client";

const auth = vi.hoisted(() => ({ me: vi.fn(), logout: vi.fn() }));
vi.mock("@base44/sdk", () => ({ createClient: () => ({ auth }) }));
vi.mock("@/lib/app-params", () => ({ appParams: {} }));

describe("Account cache", () => {
  beforeEach(() => {
    base44.auth.logout();
    vi.resetAllMocks();
  });

  it("shares ordinary reads but refreshes the account before using private data", async () => {
    auth.me.mockResolvedValueOnce({ id: "a" }).mockResolvedValue({ id: "b" });
    await Promise.all([base44.auth.me(), base44.auth.me()]);
    expect(auth.me).toHaveBeenCalledTimes(1);
    expect(await base44.auth.me({ fresh: true })).toEqual({ id: "b" });
    expect(await base44.auth.me()).toEqual({ id: "b" });
  });

  it("discards the ordinary cache after a failed independent check", async () => {
    auth.me.mockResolvedValueOnce({ id: "a" }).mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValue({ id: "b" });
    await base44.auth.me();
    await expect(base44.auth.me({ fresh: true })).rejects.toThrow("Offline");
    expect(await base44.auth.me()).toEqual({ id: "b" });
  });

  it("keeps a response started before logout from reintroducing the previous user", async () => {
    let resolve;
    auth.me.mockImplementationOnce(() => new Promise(done => { resolve = done; }))
      .mockResolvedValue({ id: "b" });
    const first = base44.auth.me();
    await Promise.resolve();
    base44.auth.logout();
    await base44.auth.me();
    resolve({ id: "a" });
    await first;
    expect(await base44.auth.me()).toEqual({ id: "b" });
  });
});
