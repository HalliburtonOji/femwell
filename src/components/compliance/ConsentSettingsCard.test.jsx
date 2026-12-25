import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ConsentSettingsCard from "./ConsentSettingsCard";
import AnalyticsConsentCard from "./AnalyticsConsentCard";
import { emptyConsentRow } from "@/utils/consent";

const api = vi.hoisted(() => ({ me: vi.fn(), filter: vi.fn(), create: vi.fn(), update: vi.fn() }));
vi.mock("@/api/base44Client", () => ({ base44: {
  auth: { me: api.me },
  entities: { UserProfile: { filter: api.filter, create: api.create, update: api.update } },
} }));
const user = { id: "owner" };
const profile = { user_id: user.id, id: "main", display_name: "Flo" };
let rows;
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save consents" }));
const ai = () => screen.getByRole("switch", { name: /Toggle AI insights/ });
const renderCard = () => render(<ConsentSettingsCard user={user} profile={profile} />);

beforeEach(() => {
  vi.resetAllMocks();
  rows = [{ ...profile }];
  api.me.mockResolvedValue(user);
  api.filter.mockImplementation(async () => rows.map(row => ({ ...row })));
  api.update.mockImplementation(async (id, patch) => Object.assign(rows.find(row => row.id === id), patch));
});

it("defaults all six settings off and confirms every value after a failed readback", async () => {
  renderCard();
  const choices = screen.getAllByRole("switch");
  expect(choices).toHaveLength(6);
  choices.forEach(choice => expect(choice).toHaveAttribute("aria-checked", "false"));
  fireEvent.click(ai());
  api.update.mockImplementationOnce(async (_, patch) => {
    Object.assign(rows[0], patch, { consent_marketing: true });
    return { ...profile, ...patch };
  });
  save();
  expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
  expect(ai()).toHaveAttribute("aria-checked", "true");
  expect(screen.queryByText("Saved")).toBeNull();
  rows[0].consent_marketing = false;
  save();
  expect(await screen.findByText("Saved")).toBeVisible();
  expect(api.update).toHaveBeenCalledExactlyOnceWith("main", { ...emptyConsentRow(), consent_ai_processing: true });
  fireEvent.click(ai());
  expect(screen.queryByText("Saved")).toBeNull();
});

it("blocks ambiguous permission grants without writing either record", async () => {
  rows.push({ id: "other", user_id: user.id, consent_ai_processing: false });
  renderCard();
  fireEvent.click(ai());
  save();
  expect(await screen.findByRole("alert")).toHaveTextContent("profile records disagree");
  expect(api.update).not.toHaveBeenCalled();
});

it("retries a partial withdrawal without repeating a confirmed write", async () => {
  rows = [profile, { id: "second", user_id: user.id }].map(row => ({
    ...row, ...emptyConsentRow(), consent_ai_processing: true,
  }));
  render(<ConsentSettingsCard user={user} profile={rows[0]} />);
  fireEvent.click(ai());
  api.update.mockImplementationOnce(async (_, patch) => Object.assign(rows[0], patch))
    .mockRejectedValueOnce(new Error("Offline"));
  save();
  expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
  save();
  await screen.findByText("Saved");
  expect(api.update.mock.calls.map(([id]) => id)).toEqual(["main", "second", "second"]);
  expect(rows.every(row => row.consent_ai_processing === false)).toBe(true);
});

it("rejects a foreign row before any consent write", async () => {
  rows.push({ id: "foreign", user_id: "other" });
  renderCard();
  save();
  expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
  expect(api.update).not.toHaveBeenCalled();
});

it("prevents another analytics toggle during a pending save and rolls back an unconfirmed update", async () => {
  let finish;
  api.update.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  render(<MemoryRouter><AnalyticsConsentCard user={user} profile={profile} /></MemoryRouter>);
  const toggle = screen.getByRole("switch", { name: "Help improve FemWell" });
  expect(toggle).toHaveAttribute("aria-checked", "true");
  fireEvent.click(toggle);
  await waitFor(() => expect(api.update).toHaveBeenCalledOnce());
  expect(toggle).toBeDisabled();
  fireEvent.click(toggle);
  await act(async () => finish({ ...profile, analytics_consent: false }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
  expect(toggle).toBeEnabled();
  expect(toggle).toHaveAttribute("aria-checked", "true");
  expect(api.update).toHaveBeenCalledOnce();
  fireEvent.click(toggle);
  expect(await screen.findByText("Saved")).toBeVisible();
  expect(toggle).toHaveAttribute("aria-checked", "false");
});
