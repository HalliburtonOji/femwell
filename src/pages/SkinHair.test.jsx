import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { format, subDays } from "date-fns";
import SkinHair from "./SkinHair";
import { useAuth } from "@/lib/AuthContext";
import { base44 } from "@/api/base44Client";

vi.mock("@/lib/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn() },
    entities: Object.fromEntries(["UserProfile", "DailyCheckins", "SkinRoutine", "HairRoutine", "InsightCards", "LifestyleItems"]
      .map(name => [name, { filter: vi.fn(), create: vi.fn(), delete: vi.fn() }])),
    integrations: { Core: { GenerateImage: vi.fn() } },
  },
}));

const owner = { id: "member" };
const { entities, auth } = base44;
const generate = base44.integrations.Core.GenerateImage;
const date = n => format(subDays(new Date(), n), "yyyy-MM-dd");
const profile = { id: "profile", user_id: owner.id, last_period_start_date: date(10), cycle_avg_length: 28, period_length: 5 };
const product = { id: "product", user_id: owner.id, product_name: "Cleanser", routine_slot: "morning", product_type: "cleanser", started_date: date(1) };
const button = name => screen.getByRole("button", { name });
const click = name => fireEvent.click(button(name));
const change = (input, value) => fireEvent.change(input, { target: { value } });
function Destination() {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>Return</button>;
}
function page() {
  return <MemoryRouter initialEntries={["/SkinHairLegacy"]}>
    <Routes>
      <Route path="/SkinHairLegacy" element={<SkinHair />} />
      <Route path="/Health" element={<p>Health</p>} />
      <Route path="*" element={<Destination />} />
    </Routes>
  </MemoryRouter>;
}

beforeEach(() => {
  vi.resetAllMocks();
  useAuth.mockReturnValue({ user: owner, isAuthenticated: true });
  auth.me.mockResolvedValue(owner);
  for (const entity of Object.values(entities)) entity.filter.mockResolvedValue([]);
  entities.UserProfile.filter.mockResolvedValue([profile]);
});

it("loads both routines even without check-ins and scopes personal tips to the owner", async () => {
  entities.InsightCards.filter.mockResolvedValue([{ id: "tip", type: "SKIN_TIP", user_id: owner.id, insight_text: "My note" }]);
  render(page());
  expect(await screen.findByText("My note")).toBeVisible();
  expect(entities.InsightCards.filter).toHaveBeenCalledExactlyOnceWith({ user_id: owner.id, type: "SKIN_TIP" }, "-created_date", 10);
  expect(button("Add product")).toBeVisible();
  click("hair");
  expect(button("Log wash day")).toBeVisible();
  expect(generate).not.toHaveBeenCalled();
});

it("keeps a foreign tip and routine out of the tracker and retries a partial read", async () => {
  entities.InsightCards.filter.mockResolvedValueOnce([{ id: "tip", type: "SKIN_TIP", user_id: "other", insight_text: "Other note" }]);
  entities.SkinRoutine.filter.mockResolvedValueOnce([{ ...product, user_id: "other" }]);
  render(page());
  expect(await screen.findByRole("alert")).toHaveTextContent("skincare routine, skin insights");
  expect(screen.queryByText("Other note")).toBeNull();
  expect(screen.queryByText("Cleanser")).toBeNull();
  expect(screen.queryByRole("button", { name: "Add product" })).toBeNull();
  click("Try again");
  expect(await screen.findByRole("button", { name: "Add product" })).toBeVisible();
});

it("clears the tracker on a late account change and refuses a stale session after logout", async () => {
  auth.me.mockResolvedValueOnce(owner).mockResolvedValueOnce({ id: "different" });
  const { rerender } = render(page());
  expect(await screen.findByRole("alert")).toHaveTextContent("verify your tracker");
  expect(screen.queryByRole("button", { name: "Add product" })).toBeNull();
  click("Try again");
  expect(await screen.findByRole("button", { name: "Add product" })).toBeVisible();
  useAuth.mockReturnValue({ user: owner, isAuthenticated: false });
  rerender(page());
  expect(screen.getByText("Sign in to view your tracker.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Add product" })).toBeNull();
});

it("does not duplicate a product when its first readback is missing", async () => {
  entities.SkinRoutine.create.mockResolvedValue({ id: "product", user_id: owner.id });
  render(page());
  fireEvent.click(await screen.findByRole("button", { name: "Add product" }));
  change(screen.getByLabelText("Product name"), "Cleanser");
  click("Save");
  expect(await screen.findByRole("alert")).toHaveTextContent("draft is still here");
  expect(screen.getByLabelText("Product name")).toHaveValue("Cleanser");
  const payload = entities.SkinRoutine.create.mock.calls[0][0];
  entities.SkinRoutine.filter.mockResolvedValueOnce([{ ...payload, id: "product" }]);
  click("Try again");
  expect(await screen.findByText("Product saved.")).toBeVisible();
  expect(entities.SkinRoutine.create).toHaveBeenCalledOnce();
  expect(button("Add product")).toHaveFocus();
});

it("clears the previous owner’s tracker when identity changes during a product write", async () => {
  entities.SkinRoutine.filter.mockResolvedValue([product]);
  entities.SkinRoutine.create.mockImplementationOnce(async data => {
    auth.me.mockResolvedValue({ id: "other" });
    return { id: "new", ...data };
  });
  render(page());
  fireEvent.click(await screen.findByRole("button", { name: "Add product" }));
  change(screen.getByLabelText("Product name"), "New cream");
  click("Save");
  expect(await screen.findByRole("alert")).toHaveTextContent("verify your tracker");
  expect(screen.queryByText("Cleanser")).toBeNull();
  expect(screen.queryByText("Product saved.")).toBeNull();
  expect(entities.SkinRoutine.create).toHaveBeenCalledOnce();
});

it("retains an existing product until its exact deletion is verified", async () => {
  entities.SkinRoutine.filter.mockResolvedValue([product]);
  render(page());
  fireEvent.click(await screen.findByRole("button", { name: "Remove Cleanser" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("confirm removal");
  expect(screen.getByText("Cleanser")).toBeVisible();
  entities.SkinRoutine.filter.mockResolvedValueOnce([]);
  click("Retry removal");
  expect(await screen.findByText("Removed.")).toBeVisible();
  expect(entities.SkinRoutine.delete).toHaveBeenCalledExactlyOnceWith("product");
  expect(screen.queryByText("Cleanser")).toBeNull();
});

it("validates a wash date and retains the draft through a rejected write", async () => {
  entities.HairRoutine.create.mockRejectedValueOnce(new Error("Offline")).mockImplementationOnce(async data => ({ id: "wash", ...data }));
  render(page());
  await screen.findByText("No products logged yet.");
  click("hair");
  click("Log wash day");
  change(screen.getByLabelText("Wash date"), date(-1));
  expect(button("Save")).toBeDisabled();
  change(screen.getByLabelText("Wash date"), date(2));
  change(screen.getByLabelText("Shampoo"), "My shampoo");
  click("Save");
  await screen.findByRole("alert");
  expect(screen.getByLabelText("Shampoo")).toHaveValue("My shampoo");
  entities.HairRoutine.filter.mockResolvedValueOnce([{ id: "wash", ...entities.HairRoutine.create.mock.calls[0][0] }]);
  click("Try again");
  expect(await screen.findByText("Wash day saved.")).toBeVisible();
  expect(screen.getByText(/My shampoo/)).toBeVisible();
  expect(entities.HairRoutine.create).toHaveBeenCalledTimes(2);
});

it("counts unique days, excludes future readings and avoids claiming consecutive shedding across gaps", async () => {
  entities.DailyCheckins.filter.mockResolvedValue([0, 3, 5, -1, 0].map((days, i) =>
    ({ id: "row-" + i, user_id: owner.id, date: date(days), skin_condition: "Clear", hair_shedding: "A lot" })));
  render(page());
  expect(await screen.findByText(/3 days logged/)).toBeVisible();
  expect(screen.getByText("Skin clarity by phase")).toBeVisible();
  click("hair");
  expect(screen.getByText("Shedding over time")).toBeVisible();
  expect(screen.queryByText(/consecutive/)).toBeNull();
});

it("returns to the selected tab, range and exact link after visiting Today", async () => {
  render(page());
  await screen.findByText("No products logged yet.");
  click("hair");
  click("90d");
  fireEvent.click(screen.getByRole("link", { name: "Go to check-in" }));
  click("Return");
  await screen.findByText("No wash days logged yet.");
  expect(button("hair")).toHaveAttribute("aria-pressed", "true");
  expect(button("90d")).toHaveAttribute("aria-pressed", "true");
  await waitFor(() => expect(screen.getByRole("link", { name: "Go to check-in" })).toHaveFocus());
  click("Back");
  expect(await screen.findByText("Health")).toBeVisible();
});

async function photo() {
  fireEvent.click(await screen.findByRole("button", { name: "Try it" }));
  const input = screen.getByLabelText("Your photo");
  fireEvent.change(input, { target: { files: [new File(["example"], "example.jpg", { type: "image/jpeg" })] } });
  await screen.findByAltText("Your photo");
  change(screen.getByLabelText("Describe the change"), "auburn");
  expect(button("Generate")).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
}

it("keeps the photo local unless permission and explicit confirmation are both present", async () => {
  render(page());
  await photo();
  expect(generate).not.toHaveBeenCalled();
  click("Generate");
  expect(await screen.findByRole("alert")).toHaveTextContent("Allow AI processing");
  expect(generate).not.toHaveBeenCalled();
  click("Close");
  await waitFor(() => expect(button("Try it")).toHaveFocus());
  click("Try it");
  expect(screen.queryByAltText("Your photo")).toBeNull();
  expect(screen.getByRole("checkbox")).not.toBeChecked();
});

it("discards an in-flight preview on close and prevents repeated generation", async () => {
  entities.UserProfile.filter.mockResolvedValue([{ ...profile, consent_ai_processing: true }]);
  let finish;
  generate.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(page());
  await photo();
  click("Generate");
  await waitFor(() => expect(generate).toHaveBeenCalledOnce());
  expect(button("Generating…")).toBeDisabled();
  click("Close");
  await act(() => finish({ url: "https://example.invalid/preview.png" }));
  click("Try it");
  expect(screen.queryByAltText("Your new look")).toBeNull();
  expect(generate).toHaveBeenCalledOnce();
});
