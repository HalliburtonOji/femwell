import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import BreathworkAudioManager from "./BreathworkAudioManager";

const api = vi.hoisted(() => ({
  viewer: { id: "admin", role: "admin" },
  auth: { me: vi.fn() },
  integrations: { Core: { UploadFile: vi.fn() } },
  entities: {
    ContentItems: { filter: vi.fn(), update: vi.fn() },
    AudioSegments: { filter: vi.fn(), create: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("@/api/base44Client", () => ({ base44: api }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: api.viewer }) }));

const { ContentItems, AudioSegments } = api.entities;
const upload = api.integrations.Core.UploadFile;
const session = { id: "one", content_key: "breath&one", content_type: "BREATHWORK", title: "Pause" };
const second = { id: "two", content_key: "rest", content_type: "MEDITATION", title: "Rest" };
const file = name => new File(["fixture"], name + ".mp3", { type: "audio/mpeg" });
const button = name => screen.getByRole("button", { name });
const choose = async (key = session.content_key) => {
  const input = await screen.findByLabelText(/Select Breathwork/);
  fireEvent.change(input, { target: { value: key } });
};
const open = async () => {
  render(<BreathworkAudioManager />);
  await choose();
  return screen.findByLabelText("Upload Main (Intro)");
};
let items;
let rows;
beforeEach(() => {
  vi.resetAllMocks();
  api.viewer = { id: "admin", role: "admin" };
  api.auth.me.mockResolvedValue(api.viewer);
  items = [session, second];
  rows = [];
  ContentItems.filter.mockImplementation(async query => items.filter(item =>
    Object.entries(query).every(([field, value]) => item[field] === value)));
  ContentItems.update.mockImplementation(async (id, patch) => {
    items = items.map(item => item.id === id ? { ...item, ...patch } : item);
    return items.find(item => item.id === id);
  });
  AudioSegments.filter.mockImplementation(async query => rows.filter(row => row.content_key === query.content_key));
  AudioSegments.create.mockImplementation(async data => {
    const row = { id: data.segment_role, ...data };
    rows.push(row);
    return row;
  });
  upload.mockImplementation(async ({ file }) => ({ file_url: "https://fixture.invalid/" + file.name }));
});

it("requires freshly verified admin access before reading sessions", async () => {
  api.auth.me.mockResolvedValue({ id: "admin", role: "user" });
  render(<BreathworkAudioManager />);
  expect(await screen.findByRole("alert")).toHaveTextContent("admin access");
  expect(api.auth.me).toHaveBeenCalledWith({ fresh: true });
  expect(ContentItems.filter).not.toHaveBeenCalled();
});

it.each(["visibilitychange", "pageshow"])("clears the selected session after losing admin access on %s", async event => {
  await open();
  api.auth.me.mockResolvedValue({ id: "admin", role: "user" });
  if (event === "pageshow") {
    fireEvent(window, new Event("pagehide"));
    expect(screen.queryByLabelText("Upload Main (Intro)")).toBeNull();
    fireEvent(window, new PageTransitionEvent("pageshow", { persisted: true }));
  } else {
    fireEvent(document, new Event("visibilitychange"));
  }
  expect(await screen.findByRole("alert")).toHaveTextContent("admin access");
  expect(screen.queryByLabelText(/Select Breathwork/)).toBeNull();
});

it("ignores a late first selection and resets the form for the next session", async () => {
  let resolve;
  AudioSegments.filter.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  render(<BreathworkAudioManager />);
  await choose();
  await waitFor(() => expect(resolve).toBeDefined());
  await choose("rest");
  await screen.findByLabelText("Upload Main (Intro)");
  await act(async () => resolve([{ id: "old", content_key: session.content_key, segment_role: "MAIN", audio_url: "old" }]));
  expect(screen.queryByText("Uploaded")).toBeNull();
  expect(screen.getByRole("link", { name: "Preview" })).toHaveAttribute("href", "/ContentPlayer?key=rest");
});

it("blocks foreign segments, then retries an empty verified result", async () => {
  AudioSegments.filter.mockResolvedValueOnce([{ id: "other", content_key: "rest", segment_role: "MAIN" }]);
  render(<BreathworkAudioManager />);
  await choose();
  expect(await screen.findByRole("alert")).toHaveTextContent("audio segments");
  fireEvent.click(button("Try again"));
  await screen.findByLabelText("Upload Main (Intro)");
  expect(screen.getByRole("link", { name: "Preview" })).toHaveAttribute("href", "/ContentPlayer?key=breath%26one");
});

it("halts before writing if the admin changes during upload", async () => {
  const input = await open();
  upload.mockImplementationOnce(async () => {
    api.auth.me.mockResolvedValue({ id: "other", role: "admin" });
    return { file_url: "https://fixture.invalid/audio.mp3" };
  });
  fireEvent.change(input, { target: { files: [file("Main")] } });
  expect(await screen.findByRole("alert")).toHaveTextContent("admin access");
  expect(AudioSegments.create).not.toHaveBeenCalled();
  expect(AudioSegments.update).not.toHaveBeenCalled();
});

it("stops before overwriting a segment changed by another editor", async () => {
  rows = [{ id: "intro", content_key: session.content_key, segment_role: "MAIN", audio_url: "old" }];
  const input = await open();
  rows[0] = { ...rows[0], audio_url: "new" };
  fireEvent.change(input, { target: { files: [file("Main")] } });
  await screen.findByRole("alert");
  expect(AudioSegments.update).not.toHaveBeenCalled();
  expect(AudioSegments.create).not.toHaveBeenCalled();
});

it("refuses duplicate segment roles instead of selecting an arbitrary row", async () => {
  rows = ["first", "second"].map(id => ({ id, content_key: session.content_key, segment_role: "MAIN" }));
  render(<BreathworkAudioManager />);
  await choose();
  expect(await screen.findByRole("alert")).toHaveTextContent("audio segments");
  expect(screen.queryByLabelText("Upload Main (Intro)")).toBeNull();
});

it("recovers an unconfirmed creation without uploading or creating twice", async () => {
  const input = await open();
  AudioSegments.create.mockImplementationOnce(async data => {
    rows.push({ id: "saved", ...data });
    return { id: "foreign", ...data, content_key: "rest" };
  });
  fireEvent.change(input, { target: { files: [file("Main")] } });
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(input).toHaveFocus();
  fireEvent.click(button("Retry Main (Intro)"));
  expect(await screen.findByText("Main (Intro) uploaded")).toBeVisible();
  expect(input).toHaveFocus();
  expect(upload).toHaveBeenCalledTimes(1);
  expect(AudioSegments.create).toHaveBeenCalledTimes(1);
});

it("validates all filenames and retries only the remaining bulk files", async () => {
  await open();
  const input = screen.getByLabelText("Select all four files");
  const files = ["Main", "Loop1", "Loop2", "Loop3"].map(file);
  fireEvent.change(input, { target: { files: [file("Loop10"), ...files.slice(1)] } });
  expect(screen.queryByText("Upload All")).toBeNull();
  upload.mockImplementationOnce(async () => ({ file_url: "https://fixture.invalid/main.mp3" }))
    .mockRejectedValueOnce(new Error("Offline"));
  fireEvent.change(input, { target: { files } });
  fireEvent.click(button("Upload All"));
  expect(await screen.findByRole("alert")).toHaveTextContent("1 saved");
  expect(button("Retry remaining")).toHaveFocus();
  fireEvent.click(button("Retry remaining"));
  await screen.findByText("Bulk upload complete");
  expect(rows.map(row => row.segment_role)).toEqual(["MAIN", "LOOP1", "LOOP2", "LOOP3"]);
  expect(upload).toHaveBeenCalledTimes(5);
  expect(input).toHaveFocus();
});

it("retains a safety note after an unconfirmed update and verifies the retry", async () => {
  await open();
  const input = screen.getByLabelText("Safety Note");
  fireEvent.change(input, { target: { value: "Existing note" } });
  ContentItems.update.mockResolvedValueOnce({ id: "other" });
  fireEvent.click(button("Save Settings"));
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(input).toHaveValue("Existing note");
  fireEvent.click(button("Save Settings"));
  await screen.findByText("Settings saved");
  expect(button("Save Settings")).toHaveFocus();
  expect(items[0].breath_safety_note).toBe("Existing note");
});
