import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { confirmAdult, revokeAdult } from "@/components/safety/ageAssurance";
import PenPalDemo from "./PenPalDemo";

const api = vi.hoisted(() => ({ owner: "first", me: vi.fn(), invoke: vi.fn() }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: api.owner } }) }));
vi.mock("@/api/base44Client", () => ({ base44: { auth: { me: api.me }, functions: { invoke: api.invoke } } }));
vi.mock("@/components/brand/PageTop", () => ({ FwFloraHero: ({ title }) => <h1>{title}</h1> }));
vi.mock("@/components/brand/flora", async original => ({
  ...await original(), FlowerGlyph: () => null, CardCorner: () => null, Pollinator: () => null,
}));

const page = () => <MemoryRouter><PenPalDemo /></MemoryRouter>;
const click = name => fireEvent.click(screen.getByRole("button", { name }));
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.owner = "first";
  api.me.mockImplementation(async () => ({ id: api.owner }));
});

it("gates examples by account and clears a draft on switch", async () => {
  const view = render(page());
  expect(screen.queryByText("Letters between women")).toBeNull();
  click(/18 or over/);
  const button = await screen.findByRole("button", { name: "Write a sealed letter" });
  fireEvent.click(button);
  fireEvent.change(screen.getByRole("textbox", { name: "Your letter" }), { target: { value: "Private draft" } });
  api.owner = "second";
  view.rerender(page());
  expect(screen.queryByText("Private draft")).toBeNull();
  expect(screen.getByRole("button", { name: /18 or over/ })).toBeVisible();
  expect(api.invoke).not.toHaveBeenCalled();
});

it("opens the selected example and restores its exact button after the local reply", async () => {
  confirmAdult(api.owner);
  render(page());
  const buttons = await screen.findAllByRole("button", { name: "Break the seal" });
  fireEvent.click(buttons[1]);
  const reader = screen.getByRole("dialog", { name: /starting something new/ });
  expect(within(reader).getByText(/Tiny brave thing today/)).toBeVisible();
  click("Holding this with you");
  expect(await screen.findByText("You previewed a reply. Nothing was sent.", {}, { timeout: 4000 })).toBeVisible();
  click("Close");
  await waitFor(() => expect(screen.getByRole("button", { name: "Read again" })).toHaveFocus());
  expect(api.invoke).not.toHaveBeenCalled();
});

it("cancels the simulated check if age confirmation is withdrawn", async () => {
  confirmAdult(api.owner);
  render(page());
  fireEvent.click(await screen.findByRole("button", { name: "Write a sealed letter" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Your letter" }), { target: { value: "Example note" } });
  click("Preview sealing");
  revokeAdult(api.owner);
  expect(await screen.findByRole("button", { name: /18 or over/ })).toBeVisible();
  expect(screen.queryByText("Example note")).toBeNull();
  expect(api.invoke).not.toHaveBeenCalled();
});
