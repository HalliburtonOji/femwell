import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, it, expect, vi } from "vitest";
import AdminMigrations from "./AdminMigrations";

const api = vi.hoisted(() => ({
  me: vi.fn(),
  entities: Object.fromEntries(["LifestyleItems", "ContentItems", "PanicLog", "PanicSessions", "MigrationLog"]
    .map(name => [name, { list: vi.fn(), filter: vi.fn(), create: vi.fn(), update: vi.fn() }])),
}));
vi.mock("@/api/base44Client", () => ({ base44: { auth: { me: api.me }, entities: api.entities } }));
const { LifestyleItems, ContentItems, PanicSessions, MigrationLog } = api.entities;
const account = { id: "admin", role: "admin" };
const log = { id: "old", user_id: "reader", timestamp: "2026-01-01T12:00:00Z", intensity: 2, feeling_type: "panic" };
const click = async name => fireEvent.click(await screen.findByRole("button", { name, exact: true }));
const open = () => render(<AdminMigrations accountId="admin" />);
const begin = async (tool, id) => {
  await click("Review records for " + tool);
  await click("Review record " + id);
  await screen.findByRole("button", { name: "Confirm this change" });
};
const records = {};
beforeEach(() => {
  vi.resetAllMocks();
  api.me.mockResolvedValue(account);
  for (const [name, entity] of Object.entries(api.entities)) {
    records[name] = [];
    entity.list.mockImplementation(async () => records[name]);
    entity.filter.mockImplementation(async query => records[name].filter(row =>
      Object.entries(query).every(([key, value]) => row[key] === value)));
    entity.update.mockImplementation(async (id, patch) => Object.assign(records[name].find(row => row.id === id), patch));
    entity.create.mockImplementation(async fields => {
      const row = { ...fields, id: name + "-" + records[name].length };
      records[name].push(row);
      return row;
    });
  }
});

it.each([{id:"other",role:"admin"},{id:"admin",role:"user"},{...account,ok:false}])("blocks an unverified administrator", async user => {
  api.me.mockResolvedValue(user);
  open();
  expect(await screen.findByRole("alert")).toHaveTextContent("verify admin");
  expect(screen.queryByText("Review records")).toBeNull();
  expect(api.me).toHaveBeenCalledWith({ fresh:true });
});

it("reviews one exact category and requires confirmation before a single write", async () => {
  records.LifestyleItems = [{ id:"first", category:"Womens Health" },{ id:"second", category:"Womens Health" }];
  open();
  await begin("Fix legacy category labels","first");
  expect(LifestyleItems.update).not.toHaveBeenCalled();
  await click("Cancel");
  expect(LifestyleItems.update).not.toHaveBeenCalled();
  await click("Review record first");
  const confirm = await screen.findByRole("button", { name:"Confirm this change" });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(await screen.findByText("One change confirmed.")).toBeVisible();
  expect(LifestyleItems.update).toHaveBeenCalledTimes(1);
  expect(records.LifestyleItems[0].category).toBe("Women's Health");
  expect(records.LifestyleItems[1].category).toBe("Womens Health");
});

it("stops a stale or malformed category update without reporting it as confirmed", async () => {
  records.LifestyleItems = [{ id:"first", category:"Womens Health" }];
  open();
  await begin("Fix legacy category labels","first");
  LifestyleItems.update.mockResolvedValue({ id:"first", ok:false });
  await click("Confirm this change");
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(screen.queryByText("One change confirmed.")).toBeNull();
  expect(screen.queryByText("Review records")).toBeNull();
});

it("rejects a positive receipt if the verified category did not change", async () => {
  records.ContentItems = [{ id:"first", category:"sleep habits" }];
  open();
  await begin("Normalize ContentItems.category","first");
  ContentItems.update.mockResolvedValueOnce({ id:"first", category:"sleep" });
  await click("Confirm this change");
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(MigrationLog.create).not.toHaveBeenCalled();
  expect(screen.queryByText("One change confirmed.")).toBeNull();
});

it("aborts if the source changes between review and confirmation", async () => {
  records.ContentItems = [{ id:"first", category:"healthy recipes" }];
  open();
  await begin("Normalize ContentItems.category","first");
  records.ContentItems[0].category = "walking";
  await click("Confirm this change");
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(ContentItems.update).not.toHaveBeenCalled();
  expect(MigrationLog.create).not.toHaveBeenCalled();
});

it("checks authority again after a delayed source read and cancels a pending write", async () => {
  records.ContentItems = [{ id:"first", category:"healthy recipes" }];
  open();
  await begin("Normalize ContentItems.category","first");
  let finish;
  ContentItems.filter.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await click("Confirm this change");
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  api.me.mockResolvedValue({id:"another", role:"admin"});
  await act(async () => finish(records.ContentItems));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(ContentItems.update).not.toHaveBeenCalled();
  expect(MigrationLog.create).not.toHaveBeenCalled();
});

it("excludes missing and duplicated source times without inventing dates", async () => {
  records.PanicLog = [log, { ...log, id:"second" }, { ...log,id:"missing",timestamp:"" }];
  open();
  await click("Review records for Consolidate PanicLog → PanicSessions");
  expect(await screen.findByText("3 ambiguous or incomplete records skipped.")).toBeVisible();
  expect(PanicSessions.create).not.toHaveBeenCalled();
  expect(screen.queryByText("Review")).toBeNull();
});

it("verifies the copied session and audit row and skips a matching retry", async () => {
  records.PanicLog = [log];
  open();
  await begin("Consolidate PanicLog → PanicSessions","old");
  await click("Confirm this change");
  expect(await screen.findByText("One change confirmed.")).toBeVisible();
  expect(PanicSessions.create).toHaveBeenCalledTimes(1);
  expect(records.PanicSessions[0]).toMatchObject({ user_id:"reader", logged_at:log.timestamp, day_key:"2026-01-01" });
  expect(records.MigrationLog[0]).toMatchObject({ record_id:"old", after_value:"PanicSessions.created" });
  await click("Review records for Consolidate PanicLog → PanicSessions");
  await click("Review record old");
  expect(await screen.findByText("This record already matches.")).toBeVisible();
  expect(PanicSessions.create).toHaveBeenCalledTimes(1);
  expect(MigrationLog.create).toHaveBeenCalledTimes(1);
});

it("requires a separate confirmation to finish a failed audit without repeating the update", async () => {
  records.ContentItems = [{ id:"first", category:"healthy recipes" }];
  MigrationLog.create.mockResolvedValueOnce({ error:"offline" });
  open();
  await begin("Normalize ContentItems.category","first");
  await click("Confirm this change");
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(records.ContentItems[0].category).toBe("nutrition");
  await click("Check admin access");
  await click("Review record first");
  expect(await screen.findByText("Confirm audit entry")).toBeVisible();
  await click("Confirm audit");
  expect(await screen.findByText("Audit entry confirmed.")).toBeVisible();
  expect(ContentItems.update).toHaveBeenCalledTimes(1);
  expect(records.MigrationLog).toHaveLength(1);
});

it("withdraws the confirmation while hidden and ignores stale responses after navigation", async () => {
  records.LifestyleItems = [{ id:"first", category:"Womens Health" }];
  open();
  await begin("Fix legacy category labels","first");
  fireEvent(window, new Event("pagehide"));
  expect(screen.queryByText("Confirm this change")).toBeNull();
  expect(LifestyleItems.update).not.toHaveBeenCalled();
});
