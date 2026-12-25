import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AccountDeletionCard from "./AccountDeletionCard";

const api = vi.hoisted(() => ({ auth: { me: vi.fn(), logout: vi.fn() }, entities: {} }));
vi.mock("@/api/base44Client", () => ({ base44: api }));
const user = { id: "owner" };
const profile = { user_id: user.id, id: "profile" };
const log = { user_id: user.id, id: "log" };
const stores = {};

beforeEach(() => {
  vi.resetAllMocks();
  api.auth.me.mockResolvedValue(user);
  api.entities = new Proxy({}, {
    get(_target, name) {
      if (!stores[name]) {
        let rows = name === "UserProfile" ? [profile] : name === "DailyCheckins" ? [log] : [];
        stores[name] = {
          filter: vi.fn(async query => rows.filter(row => !query.id || query.id === row.id)),
          delete: vi.fn(async id => { rows = rows.filter(row => row.id !== id); }),
        };
      }
      return stores[name];
    },
  });
  for (const name of Object.keys(stores)) delete stores[name];
});

function review() {
  render(<MemoryRouter initialEntries={["/Settings?section=privacy#account-deletion"]}>
    <AccountDeletionCard user={user} profile={profile} />
  </MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Review deletion" }));
}

async function confirm() {
  const input = await screen.findByLabelText("Type DELETE to confirm");
  const submit = screen.getByRole("button", { name: "Delete reviewed records" });
  expect(submit).toBeDisabled();
  fireEvent.change(input, { target: { value: "DELETE" } });
  fireEvent.click(submit);
}

it("keeps deletion unavailable after a failed lookup", async () => {
  api.entities.HydrationLog.filter.mockRejectedValue(new Error("offline"));
  review();
  expect(await screen.findByRole("alert")).toHaveTextContent("No deletion started");
  expect(screen.queryByLabelText("Type DELETE to confirm")).toBeNull();
  expect(api.entities.DailyCheckins.delete).not.toHaveBeenCalled();
});

it.each(["new record", "changed account", "wrong owner"])("requires a fresh review for %s", async type => {
  review();
  await screen.findByLabelText("Type DELETE to confirm");
  if (type === "new record") api.entities.DailyCheckins.filter.mockResolvedValue([log, { ...log, id: "new" }]);
  if (type === "changed account") api.auth.me.mockResolvedValue({ id: "other" });
  if (type === "wrong owner") api.entities.DailyCheckins.filter.mockResolvedValue([{ ...log, user_id: "other" }]);
  await confirm();
  expect(await screen.findByRole("alert")).toHaveTextContent("Review them again");
  expect(api.entities.DailyCheckins.delete).not.toHaveBeenCalled();
  expect(api.auth.logout).not.toHaveBeenCalled();
});

it("does not delete the profile or log out after an unconfirmed removal", async () => {
  api.entities.DailyCheckins.delete.mockResolvedValue({ success: false });
  review();
  await confirm();
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(api.entities.UserProfile.delete).not.toHaveBeenCalled();
  expect(api.auth.logout).not.toHaveBeenCalled();
});

it("offers a separate sign-out retry without repeating deletion", async () => {
  api.auth.logout.mockRejectedValueOnce(new Error("offline"));
  review();
  await confirm();
  expect(await screen.findByRole("alert")).toHaveTextContent("sign-out");
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(api.entities.UserProfile.delete).toHaveBeenCalledTimes(1);
  expect(await screen.findByRole("button", { name: "Sign out" })).toBeVisible();
});

it("verifies each reviewed record and removes the profile last", async () => {
  review();
  await confirm();
  expect(await screen.findByText(/reviewed records have been removed/)).toBeVisible();
  expect(api.entities.DailyCheckins.delete).toHaveBeenCalledExactlyOnceWith("log");
  expect(api.entities.UserProfile.delete).toHaveBeenCalledExactlyOnceWith("profile");
  expect(api.auth.logout).toHaveBeenCalledExactlyOnceWith("/Privacy?account=deleted");
});
