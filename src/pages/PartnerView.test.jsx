import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import PartnerView from "./PartnerView";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/api/base44Client", () => ({ base44: { functions: { invoke } } }));

const renderLink = (query = "?token=one") => {
  const router = createMemoryRouter([{ path: "/PartnerView", element: <PartnerView /> }], {
    initialEntries: ["/PartnerView" + query],
  });
  render(<RouterProvider router={router} />);
  return router;
};
const success = data => ({ data: { success: true, data } });
beforeEach(() => vi.resetAllMocks());

describe("Partner token view", () => {
  it.each(["", "?token=", "?token=one&token=two"])("omits a request for incomplete link %s", query => {
    renderLink(query);
    expect(screen.getByRole("alert")).toBeVisible();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("shows only the fields returned by the permitted view", async () => {
    invoke.mockResolvedValue(success({ mood_emoji: "🙂", journal: "private", symptoms: ["private"] }));
    renderLink();
    await screen.findByText("Mood today");
    expect(invoke).toHaveBeenCalledWith("getPartnerView", { access_token: "one" });
    expect(screen.queryByText(/private|Energy today|Right now|This week|Active programme/)).toBeNull();
  });

  it("recovers from a malformed success without exposing the token or server errors", async () => {
    invoke.mockResolvedValueOnce(success(null)).mockResolvedValueOnce({ data: { error: "private" } })
      .mockResolvedValue(success({ energy_emoji: "⚡" }));
    renderLink();
    await screen.findByRole("alert");
    fireEvent.click(screen.getByText("Try again"));
    await screen.findByRole("alert");
    expect(screen.queryByText(/private|one/)).toBeNull();
    fireEvent.click(screen.getByText("Try again"));
    await screen.findByText("Energy today");
  });

  it("discards an older response when a different link opens", async () => {
    let finish;
    invoke.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
      .mockResolvedValue(success({ energy_emoji: "⚡" }));
    const router = renderLink();
    await act(async () => router.navigate("/PartnerView?token=two"));
    await screen.findByText("Energy today");
    await act(async () => finish(success({ mood_emoji: "🙂" })));
    expect(screen.queryByText("Mood today")).toBeNull();
  });
});
