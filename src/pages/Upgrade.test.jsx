import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import Upgrade from "./Upgrade";

const api = vi.hoisted(() => ({ me: vi.fn(), create: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: { auth: { me: api.me }, entities: { NotificationLog: { create: api.create } } },
}));

const account = { id: "owner", email: "member@example.invalid" };
const trial = "Join the Plus waitlist";

function Location() {
  const { pathname, search, hash } = useLocation();
  return <output>{pathname + search + hash}</output>;
}

function renderPage(path = "/Upgrade") {
  render(<MemoryRouter initialEntries={[path]}><Upgrade /><Location /></MemoryRouter>);
}

async function openWaitlist() {
  renderPage();
  fireEvent.click(screen.getByRole("button", { name: trial }));
  return screen.findByRole("textbox", { name: "Email address" });
}

function join() {
  fireEvent.click(screen.getByRole("button", { name: "Join waitlist" }));
}

beforeEach(() => {
  vi.resetAllMocks();
  api.me.mockResolvedValue(account);
  api.create.mockImplementation(async payload => ({ ...payload, id: "saved" }));
});

describe("Plus waitlist", () => {
  it("preserves the offer, waits for consent and restores focus after confirmation", async () => {
    const input = await openWaitlist();
    expect(input).toHaveValue(account.email);
    expect(api.create).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "contact@example.invalid" } });
    join();
    const done = await screen.findByRole("button", { name: "Done" });
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(api.create).toHaveBeenCalledWith({
      user_id: account.id, body: "contact@example.invalid", notification_type: "waitlist",
      created_at: expect.any(String),
    });
    expect(api.me).toHaveBeenLastCalledWith({ fresh: true });
    await waitFor(() => expect(done).toHaveFocus());
    fireEvent.click(done);
    await waitFor(() => expect(screen.getByRole("button", { name: trial })).toHaveFocus());
    for (const text of ["£6.99/month", "or £49.99/year", "£12.99/month", "Always free", "Cancel anytime"]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
  });

  it("keeps the edited email on write failure and allows a deliberate retry", async () => {
    api.create.mockRejectedValueOnce(new Error("Offline"));
    const input = await openWaitlist();
    fireEvent.change(input, { target: { value: "other@example.invalid" } });
    join();
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
    expect(input).toHaveValue("other@example.invalid");
    expect(screen.queryByText("You're on the list!")).toBeNull();
    join();
    expect(await screen.findByText("You're on the list!")).toBeInTheDocument();
  });

  it("does not submit twice while the write is pending", async () => {
    let finish;
    api.create.mockImplementationOnce(payload => new Promise(resolve => {
      finish = () => resolve({ ...payload, id: "saved" });
    }));
    await openWaitlist();
    join();
    const pending = await screen.findByRole("button", { name: "Joining…" });
    expect(pending).toBeDisabled();
    fireEvent.submit(pending.closest("form"));
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    finish();
    expect(await screen.findByRole("button", { name: "Done" })).toBeInTheDocument();
  });

  it.each([
    ["missing ID", { id: "" }],
    ["wrong owner", { user_id: "foreign" }],
    ["wrong email", { body: "different@example.invalid" }],
    ["wrong type", { notification_type: "other" }],
    ["explicit failure", { success: false }],
    ["error", { error: "Failed" }],
  ])("rejects an unconfirmed response with %s", async (_, override) => {
    api.create.mockImplementationOnce(async payload => ({ ...payload, id: "saved", ...override }));
    await openWaitlist();
    join();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("You're on the list!")).toBeNull();
  });

  it.each([false, true])("clears the previous account on a switch after write = %s", async afterWrite => {
    await openWaitlist();
    if (afterWrite) api.me.mockResolvedValueOnce(account);
    api.me.mockResolvedValueOnce({ id: "different" });
    join();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(api.create).toHaveBeenCalledTimes(afterWrite ? 1 : 0);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText("You're on the list!")).toBeNull();
  });

  it("blocks submission until an unavailable account can be verified", async () => {
    api.me.mockRejectedValueOnce(new Error("Offline"));
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: trial }));
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("textbox")).toHaveValue(account.email);
    expect(api.create).not.toHaveBeenCalled();
  });

  it.each([
    "/ProgramDetail?key=rest&from=hub#day",
    "/ProgramsHubClassic?program_key=rest",
  ])("returns to the exact programme route %s", target => {
    renderPage("/Upgrade?return_to=" + encodeURIComponent(target));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByText(target)).toBeInTheDocument();
  });
});
