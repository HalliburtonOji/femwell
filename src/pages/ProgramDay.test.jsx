import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import ProgramDay from "./ProgramDay";

const api = vi.hoisted(() => ({ owner: "owner", me: vi.fn(), filter: vi.fn(), create: vi.fn(), update: vi.fn() }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: api.owner } }) }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.me },
    entities: new Proxy({}, { get: (_, entity) => ({
      filter: (...args) => api.filter(entity, ...args),
      create: (...args) => api.create(entity, ...args),
      update: (...args) => api.update(entity, ...args),
    }) }),
  },
}));

const program = { id: "p", program_key: "calm", title: "Calm", access_tier: "free" };
const session = { id: "c", title: "Quiet session", content_key: "quiet&rest", access_tier: "free" };
let rows;
beforeEach(() => {
  vi.resetAllMocks();
  api.owner = "owner";
  api.me.mockImplementation(async () => ({ id: api.owner }));
  rows = {
    Programs: [program], Entitlements: [], UserPrograms: [], UserTaskCompletions: [], JournalEntries: [],
    ProgramDays: [1, 2].map(day_number => ({ id: "day" + day_number, program_key: "calm", day_number })),
    ProgramTasks: [
      { id: "task", program_key: "calm", day_number: 1, task_type: "CONTENT", content_key: session.content_key },
      { id: "note", program_key: "calm", day_number: 2, task_type: "READ", title: "A note" },
    ],
    ContentItems: [session],
  };
  api.filter.mockImplementation(async (entity, query) => rows[entity].filter(row =>
    Object.entries(query).every(([field, value]) => row[field] === value)));
  api.create.mockImplementation(async (entity, payload) => {
    const row = { id: "new", ...payload };
    rows[entity].push(row);
    return row;
  });
  api.update.mockImplementation(async (entity, id, patch) => {
    const row = rows[entity].find(item => item.id === id);
    Object.assign(row, patch);
    return row;
  });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});

function Session() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>Return from session</button>;
}

function open(day = 1) {
  render(<MemoryRouter initialEntries={["/ProgramDay?key=calm&day=" + day]}>
    <Routes>
      <Route path="/ProgramDay" element={<ProgramDay />} />
      <Route path="/ContentPlayer" element={<Session />} />
    </Routes>
  </MemoryRouter>);
}

it("keeps the original task and focus after opening the exact session and returning", async () => {
  open();
  const link = await screen.findByRole("link", { name: "Open session" });
  expect(link).toHaveAttribute("href", "/ContentPlayer?key=quiet%26rest");
  fireEvent.click(link);
  fireEvent.click(await screen.findByRole("button", { name: "Return from session" }));
  await screen.findByRole("button", { name: "Mark complete" });
  await waitFor(() => expect(screen.getByRole("link", { name: "Open session" })).toHaveFocus());
  expect(api.create).not.toHaveBeenCalled();
});

it("does not let a different account inherit the previously opened session", async () => {
  open();
  fireEvent.click(await screen.findByRole("link", { name: "Open session" }));
  api.owner = "other";
  fireEvent.click(await screen.findByRole("button", { name: "Return from session" }));
  await screen.findByRole("link", { name: "Open session" });
  expect(screen.queryByRole("button", { name: "Mark complete" })).toBeNull();
});

it("previews upcoming days without starting the programme on the wrong day", async () => {
  open(2);
  const mark = await screen.findByRole("button", { name: "Mark read" });
  expect(mark).toBeDisabled();
  fireEvent.click(mark);
  expect(api.create).not.toHaveBeenCalled();
});

it("keeps malformed resource links and invalid external URLs from breaking the day", async () => {
  rows.ProgramTasks[0] = { ...rows.ProgramTasks[0], content_key: null, external_url: "javascript:alert(1)", resource_links_json: "{bad" };
  open();
  await screen.findByText("This video link is unavailable.");
  expect(screen.queryByRole("link", { name: "Watch video" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Mark complete" })).toBeNull();
  expect(screen.getByRole("button", { name: "Skip" })).toBeEnabled();
});

it("does not complete a step from a partial task receipt or an unrelated task ID", async () => {
  rows.ProgramTasks[0] = { ...rows.ProgramTasks[0], task_type: "READ", content_key: null };
  api.create.mockImplementationOnce(async (entity, payload) => {
    const row = { id: "enrolment", ...payload };
    rows[entity].push(row);
    return row;
  }).mockImplementationOnce(async (_, payload) => ({ ...payload, id: "bad", partial: true }));
  open();
  fireEvent.click(await screen.findByRole("button", { name: "Mark read" }));
  await screen.findByText(/couldn’t confirm your progress/);
  expect(rows.UserPrograms[0].current_day).toBe(1);
  expect(api.update).not.toHaveBeenCalled();
});
