import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Compatibility as SkyPairing } from "@/components/lifestyle-elite/sky/SkyMovements";
import ClassicPairing from "./sections/Compatibility";

const api = vi.hoisted(() => ({
  auth: { me: vi.fn() },
  entities: { UserProfile: { filter: vi.fn() }, CompatibilityReading: { filter: vi.fn() } },
  functions: { invoke: vi.fn() },
}));
vi.mock("@/api/base44Client", () => ({ base44: api }));
const pair = { name: "Zoë", birthday: "1998-05-16" };
const row = { id: "pair", user_id: "owner", their_name: pair.name, their_birthday: pair.birthday,
  narrative: "A conversation starter.", score: 65 };
const consent = { id: "profile", user_id: "owner", consent_ai_processing: true };

beforeEach(() => {
  vi.resetAllMocks();
  api.auth.me.mockResolvedValue({ id: "owner" });
  api.entities.UserProfile.filter.mockResolvedValue([consent]);
  api.entities.CompatibilityReading.filter.mockResolvedValue([]);
  api.functions.invoke.mockResolvedValue({ data: { ok: true, reading: row } });
  window.history.replaceState({}, "", "/Lifestyle?section=sky&private=secret&compat=" + encodeURIComponent(JSON.stringify(pair)));
});

it.each([ClassicPairing, SkyPairing])("prefills without generating, then checks consent on explicit action", async Form => {
  api.entities.UserProfile.filter.mockResolvedValue([{ ...consent, consent_ai_processing: false }]);
  render(<Form userId="owner" complete />);
  expect(screen.getByLabelText("Their name")).toHaveValue(pair.name);
  await act(async () => {});
  expect(api.functions.invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /Read us|Read this pairing/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("AI insights");
  expect(api.functions.invoke).not.toHaveBeenCalled();
});

it("keeps legacy history owner-scoped and opens a shared link only on a tap", async () => {
  api.entities.CompatibilityReading.filter.mockResolvedValue([{ ...row, user_id: "foreign", their_name: "Other" }, row]);
  window.history.replaceState({}, "", "/Lifestyle?compat=" + encodeURIComponent(btoa("Sam|1998-05-16")));
  render(<ClassicPairing userId="owner" />);
  await screen.findByRole("button", { name: /Zoë/ });
  expect(screen.queryByText(/Other/)).toBeNull();
  expect(screen.getByLabelText("Their name")).toHaveValue("Sam");
  expect(api.functions.invoke).not.toHaveBeenCalled();
});

it("does not show a different pairing on a valid owner's request", async () => {
  api.functions.invoke.mockResolvedValue({ data: { reading: { ...row, their_birthday: "1998-05-17" } } });
  render(<SkyPairing userId="owner" complete />);
  fireEvent.click(screen.getByRole("button", { name: "Read this pairing" }));
  await screen.findByRole("alert");
  expect(screen.queryByText(row.narrative)).toBeNull();
});

it("drops delayed results when the account changes", async () => {
  let finish;
  api.functions.invoke.mockImplementation(() => new Promise(done => { finish = done; }));
  const view = render(<SkyPairing userId="owner" complete />);
  fireEvent.click(screen.getByRole("button", { name: "Read this pairing" }));
  await waitFor(() => expect(finish).toBeDefined());
  view.rerender(<SkyPairing userId="other" complete />);
  await act(async () => finish({ data: { reading: row } }));
  expect(screen.queryByText(row.narrative)).toBeNull();
});

it("shares only the entered pairing details and sky route", async () => {
  render(<SkyPairing userId="owner" complete />);
  fireEvent.click(screen.getByRole("button", { name: "Read this pairing" }));
  fireEvent.click(await screen.findByRole("button", { name: "Copy pairing link" }));
  const link = new URL((await screen.findByLabelText("Pairing link to copy")).value);
  expect(link.searchParams.get("section")).toBe("sky");
  expect(JSON.parse(link.searchParams.get("compat"))).toEqual(pair);
  expect(link.href).not.toContain("secret");
  expect(link.href).not.toContain("owner");
  expect(link.href).not.toContain("conversation");
});
