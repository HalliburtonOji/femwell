import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import PartnerSettings from "./PartnerSettings";

const api = vi.hoisted(() => ({
  auth: { me: vi.fn() },
  entities: { PartnerAccess: { filter: vi.fn(), create: vi.fn(), update: vi.fn() } },
}));
vi.mock("@/api/base44Client", () => ({ base44: api }));

const links = api.entities.PartnerAccess;
const link = {
  id: "link", owner_user_id: "owner", partner_email: "partner@example.invalid",
  access_token: "test-token", permissions: ["cycle_phase", "mood", "energy"], is_active: true,
};
const copy = vi.fn();
const button = name => screen.getByRole("button", { name });
const click = name => fireEvent.click(button(name));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("navigator", { clipboard: { writeText: copy } });
  api.auth.me.mockResolvedValue({ id: "owner" });
  links.filter.mockResolvedValue([link]);
  copy.mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllGlobals());

describe("Partner settings", () => {
  it("keeps a failed read distinct from an empty list and allows a retry", async () => {
    links.filter.mockRejectedValueOnce(new Error("Offline"));
    render(<PartnerSettings />);
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t load");
    expect(screen.queryByText("No partner links yet")).toBeNull();
    expect(screen.queryByText("Create partner link")).toBeNull();
    click("Try again");
    expect(await screen.findByText(link.partner_email)).toBeVisible();
    expect(api.auth.me).toHaveBeenCalledWith({ fresh: true });
    expect(copy).not.toHaveBeenCalled();
  });

  it("withholds a mixed list and blocks actions on another account", async () => {
    links.filter.mockResolvedValueOnce([link, { ...link, id: "other", owner_user_id: "other" }]);
    render(<PartnerSettings />);
    await screen.findByRole("alert");
    expect(screen.queryByText(link.partner_email)).toBeNull();
    expect(screen.queryByText("Copy link")).toBeNull();
    expect(links.update).not.toHaveBeenCalled();
  });

  it("clears private data if the account changes during copy verification", async () => {
    render(<PartnerSettings />);
    await screen.findByText(link.partner_email);
    api.auth.me.mockResolvedValueOnce({ id: "owner" }).mockResolvedValueOnce({ id: "other" });
    click("Copy link");
    expect(await screen.findByRole("alert")).toHaveTextContent("verify your account");
    expect(screen.queryByText(link.partner_email)).toBeNull();
    expect(copy).not.toHaveBeenCalled();
  });

  it("blocks revocation if a fresh lookup returns a foreign row", async () => {
    render(<PartnerSettings />);
    await screen.findByText(link.partner_email);
    links.filter.mockResolvedValueOnce([{ ...link, owner_user_id: "other" }]);
    click("Revoke");
    click("Confirm revoke");
    await screen.findByRole("alert");
    expect(links.update).not.toHaveBeenCalled();
    expect(screen.queryByText(link.partner_email)).toBeNull();
  });

  it("confirms copying only after an explicit request and a successful clipboard write", async () => {
    copy.mockRejectedValueOnce(new Error("Denied"));
    render(<PartnerSettings />);
    await screen.findByText(link.partner_email);
    click("Copy link");
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t copy");
    expect(screen.queryByText("Copied!")).toBeNull();
    click("Copy link");
    await screen.findByText("Copied!");
    expect(copy).toHaveBeenLastCalledWith(window.location.origin + "/PartnerView?token=test-token");
  });

  it("requires confirmation and leaves a failed revoke available for retry", async () => {
    links.update.mockRejectedValueOnce(new Error("Offline")).mockResolvedValue({});
    render(<PartnerSettings />);
    await screen.findByText(link.partner_email);
    click("Revoke");
    expect(links.update).not.toHaveBeenCalled();
    click("Keep link");
    click("Revoke");
    click("Confirm revoke");
    expect(await screen.findByRole("alert")).toHaveTextContent("may still work");
    expect(screen.getByText("Active")).toBeVisible();
    click("Confirm revoke");
    await screen.findByRole("alert");
    expect(screen.getByText("Active")).toBeVisible();
    links.filter.mockResolvedValueOnce([{ ...link, is_active: false }]);
    click("Confirm revoke");
    await screen.findByText("Inactive");
    expect(links.update).toHaveBeenCalledTimes(2);
    expect(links.update).toHaveBeenCalledWith(link.id, { is_active: false });
    expect(screen.queryByText("Copy link")).toBeNull();
  });

  it("preserves the three defaults and reconciles a lost create response without another write", async () => {
    links.filter.mockResolvedValue([]);
    links.create.mockImplementationOnce(async payload => {
      links.filter.mockResolvedValue([{ ...payload, id: "created" }]);
      throw new Error("Lost response");
    });
    render(<PartnerSettings />);
    await screen.findByText("No partner links yet");
    click("Create partner link");
    expect(screen.getAllByRole("checkbox").map(box => box.checked)).toEqual([true, true, true, false]);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: link.partner_email } });
    click("Create link");
    await screen.findByRole("alert");
    expect(screen.queryByText("Copy link")).toBeNull();
    click("Try again");
    await screen.findByText(link.partner_email);
    expect(links.create).toHaveBeenCalledTimes(1);
    expect(links.create).toHaveBeenCalledWith(expect.objectContaining({
      owner_user_id: "owner", permissions: link.permissions, is_active: true,
    }));
    expect(copy).not.toHaveBeenCalled();
  });

  it("blocks creation when the signed-in account changes after the form opens", async () => {
    links.filter.mockResolvedValue([]);
    render(<PartnerSettings />);
    await screen.findByText("No partner links yet");
    click("Create partner link");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: link.partner_email } });
    api.auth.me.mockResolvedValue({ id: "other" });
    click("Create link");
    await screen.findByRole("alert");
    expect(links.create).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});
