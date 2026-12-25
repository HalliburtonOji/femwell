import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "@/lib/AuthContext";
import { base44 } from "@/api/base44Client";
import { safeMediaUrl, uploadedFileUrl, workoutMedia, youtubeId } from "@/lib/workoutMedia";
import VideoManager from "./VideoManager";

vi.mock("@/lib/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn() },
    entities: { ContentItems: { filter: vi.fn(), update: vi.fn() } },
    integrations: { Core: { UploadFile: vi.fn() } },
  },
}));

const owner = { id: "admin", role: "admin" };
const workout = {
  id: "one", title: "Yoga", content_key: "yoga&stretch", content_type: "WORKOUT",
  tags: ["gentle", "evening"], play_mode: "VIDEO", embed_url: "https://youtu.be/abcdefghijk",
};
const another = { ...workout, id: "two", content_key: "other", title: "Balance" };
const content = base44.entities.ContentItems;
const upload = base44.integrations.Core.UploadFile;
const choose = id => fireEvent.change(screen.getByRole("combobox"), { target: { value: id } });
const click = name => fireEvent.click(screen.getByRole("button", { name }));
const edit = (name, value) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const videoFile = new File(["fixture"], "film.mp4", { type: "video/mp4" });
const thumbnailFile = new File(["fixture"], "still.png", { type: "image/png" });
const chooseFile = (name, file) => fireEvent.change(screen.getByLabelText(name), { target: { files: [file] } });
const mediaUrl = "https://cdn.example.test/film.mp4";
let rows;

beforeEach(() => {
  vi.resetAllMocks();
  rows = [{ ...workout }, { ...another }];
  useAuth.mockReturnValue({ user: owner, isAuthenticated: true });
  base44.auth.me.mockResolvedValue(owner);
  content.filter.mockImplementation(async (query, sort, limit, offset = 0) =>
    rows.filter(row => Object.entries(query).every(([key, value]) => row[key] === value)).slice(offset, offset + limit));
  content.update.mockImplementation(async (id, patch) => {
    const row = rows.find(item => item.id === id);
    Object.assign(row, patch);
    return { ...row };
  });
  upload.mockResolvedValue({ file_url: mediaUrl });
});

async function open() {
  const view = render(<VideoManager />);
  await screen.findByRole("combobox");
  choose("one");
  return view;
}

describe("Workout video addresses", () => {
  it.each([
    "https://youtu.be/abcdefghijk?t=4", "https://m.youtube.com/watch?feature=share&v=abcdefghijk",
    "https://www.youtube.com/shorts/abcdefghijk", "https://www.youtube-nocookie.com/embed/abcdefghijk",
  ])("recognises the exact YouTube ID on %s", url => {
    expect(youtubeId(url)).toBe("abcdefghijk");
    expect(workoutMedia({ embed_url: url })).toMatchObject({
      kind: "embed", src: "https://www.youtube-nocookie.com/embed/abcdefghijk",
      thumbnail: "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg",
    });
  });

  it.each([
    "https://youtube.com.attacker.test/watch?v=abcdefghijk",
    "https://user:pw@youtube.com/watch?v=abcdefghijk", "https://youtu.be/abcdefghijk123",
    "https://youtu.be/abcdefghijk/extra", "https://youtube.com/watch?v=abcdefghijk&v=ABCDEFGHIJK",
    "javascript:alert(1)", "data:text/html,hi", "http://youtu.be/abcdefghijk", "https://localhost/file",
  ])("rejects the forged or malformed embed %s", value => {
    expect(youtubeId(value)).toBeNull();
    expect(workoutMedia({ embed_url: value })).toBeNull();
  });

  it("preserves Vimeo and native files without turning direct media into an iframe", () => {
    expect(workoutMedia({ embed_url: "https://vimeo.com/1234" }).src).toBe("https://player.vimeo.com/video/1234");
    expect(workoutMedia({ source_url: mediaUrl })).toMatchObject({ kind: "file", src: mediaUrl });
    expect(workoutMedia({ embed_url: mediaUrl })).toMatchObject({ kind: "file", src: mediaUrl });
    expect(workoutMedia({ video_file_url: mediaUrl })).toMatchObject({ kind: "file", src: mediaUrl });
    expect(safeMediaUrl("https://localhost/test.mp4")).toBeNull();
    expect(uploadedFileUrl({ data: { file_url: mediaUrl } })).toBe(mediaUrl);
    expect(uploadedFileUrl({ success: false, file_url: mediaUrl })).toBeNull();
  });
});

describe("Video Manager", () => {
  it.each([false, true])("blocks a non-admin before reading the catalogue, authenticated=%s", authenticated => {
    useAuth.mockReturnValue({ isAuthenticated: authenticated, user: { id: "viewer", role: "user" } });
    render(<VideoManager />);
    expect(screen.getByText("Admin access required.")).toBeVisible();
    expect(content.filter).not.toHaveBeenCalled();
  });

  it("requires a fresh admin account, including on retry", async () => {
    base44.auth.me.mockResolvedValueOnce({ ...owner, role: "user" });
    render(<VideoManager />);
    expect(await screen.findByRole("alert")).toHaveTextContent("admin access");
    expect(content.filter).not.toHaveBeenCalled();
    click("Try again");
    expect(await screen.findByRole("combobox")).toBeVisible();
    expect(base44.auth.me).toHaveBeenCalledWith({ fresh: true });
  });

  it("uses a verified row ID, encodes the content link and clears all prior fields on deselection", async () => {
    await open();
    expect(screen.getByLabelText("Tags")).toHaveValue("gentle, evening");
    expect(screen.getByRole("link", { name: "Preview in App" })).toHaveAttribute("href", "/ContentPlayer?key=yoga%26stretch");
    expect(screen.queryByTitle("Video preview")).toBeNull();
    click("Preview video");
    expect(screen.getByTitle("Video preview")).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/abcdefghijk");
    choose("");
    expect(screen.queryByLabelText("Tags")).toBeNull();
    expect(screen.queryByTitle("Video preview")).toBeNull();
  });

  it("loads later pages and opens ambiguous business keys by exact record ID", async () => {
    rows.push({ ...workout, id: "three" });
    rows.push(...Array.from({ length: 100 }, (_, i) => ({ ...workout, id: "item" + i, content_key: "item" + i })));
    await open();
    expect(content.filter).toHaveBeenCalledWith({ content_type: "WORKOUT" }, "title", 100, 100);
    expect(screen.getByRole("link", { name: "Preview in App" })).toHaveAttribute("href", "/ContentPlayer?id=one");
  });

  it("rejects an unsafe source or thumbnail and prevents an unsupported file from uploading", async () => {
    await open();
    edit("YouTube URL", "https://bad.example/youtube.com/watch?v=abcdefghijk");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Preview video" })).toBeNull();
    edit("YouTube URL", "https://youtu.be/abcdefghijk");
    edit("Thumbnail URL", "javascript:alert(1)");
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    chooseFile("Upload thumbnail", new File(["bad"], "bad.svg", { type: "image/svg+xml" }));
    expect(upload).not.toHaveBeenCalled();
  });

  it("keeps upload separate from save and confirms exact video, thumbnail and array tags", async () => {
    await open();
    chooseFile("Upload video", videoFile);
    expect(await screen.findByText(/Video uploaded/)).toBeVisible();
    expect(content.update).not.toHaveBeenCalled();
    click("Preview video");
    expect(screen.getByLabelText("Video preview")).toHaveAttribute("src", mediaUrl);
    expect(screen.queryByTitle("Video preview")).toBeNull();
    const thumbnail = "https://cdn.example.test/photo.png";
    upload.mockResolvedValueOnce({ data: { file_url: thumbnail } });
    chooseFile("Upload thumbnail", thumbnailFile);
    await screen.findByText(/Thumbnail uploaded/);
    edit("Tags", "movement, stretch, , evening");
    click("Save");
    expect(await screen.findByText("Saved and verified.")).toBeVisible();
    expect(content.update).toHaveBeenCalledExactlyOnceWith("one", {
      embed_url: "", source_url: mediaUrl, thumbnail_url: thumbnail,
      tags: ["movement", "stretch", "evening"], play_mode: "VIDEO",
    });
    expect(content.filter).toHaveBeenLastCalledWith({ id: "one" }, "-created_date", 2);
  });

  it("keeps previous values on a missing upload receipt and accepts a deliberate retry", async () => {
    upload.mockResolvedValueOnce({ file_url: "https://bad.test/photo.png", error: "Failed" });
    await open();
    chooseFile("Upload video", videoFile);
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm the upload");
    expect(screen.getByLabelText("YouTube URL")).toHaveValue(workout.embed_url);
    chooseFile("Upload video", videoFile);
    await screen.findByText(/Video uploaded/);
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it("prevents writes after a competing edit and offers a fresh catalogue", async () => {
    await open();
    edit("Tags", "new");
    rows[0].tags = ["changed"];
    click("Save");
    expect(await screen.findByRole("alert")).toHaveTextContent("selected workout changed");
    expect(content.update).not.toHaveBeenCalled();
    click("Reload workouts");
    await screen.findByRole("combobox");
    choose("one");
    expect(screen.getByLabelText("Tags")).toHaveValue("changed");
  });

  it("does not claim a save if the server returns just an ID and the record did not change", async () => {
    await open();
    edit("Tags", "draft");
    content.update.mockResolvedValueOnce({ id: "one" });
    click("Save");
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm the save");
    expect(screen.getByLabelText("Tags")).toHaveValue("draft");
    expect(screen.queryByText("Saved and verified.")).toBeNull();
  });

  it("reconciles a lost reply from the stored record without repeating the update", async () => {
    await open();
    edit("Tags", "draft");
    content.update.mockImplementationOnce(async (id, patch) => {
      Object.assign(rows[0], patch);
      throw new Error("Lost reply");
    });
    click("Save");
    await screen.findByRole("alert");
    click("Save");
    await screen.findByText("Saved and verified.");
    expect(content.update).toHaveBeenCalledOnce();
  });

  it("discards a late upload after a switch and never offers it on a new workout", async () => {
    let finish;
    upload.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const view = await open();
    chooseFile("Upload video", videoFile);
    await waitFor(() => expect(upload).toHaveBeenCalledOnce());
    expect(screen.getByRole("combobox")).toBeDisabled();
    useAuth.mockReturnValue({ user: { id: "other", role: "admin" }, isAuthenticated: true });
    base44.auth.me.mockResolvedValue({ id: "other", role: "admin" });
    view.rerender(<VideoManager />);
    await act(async () => { finish({ file_url: mediaUrl }); });
    await screen.findByRole("combobox");
    choose("two");
    expect(screen.getByLabelText("YouTube URL")).toHaveValue(another.embed_url);
    expect(screen.queryByText(/Video uploaded/)).toBeNull();
    expect(content.update).not.toHaveBeenCalled();
  });

  it("refuses a save after the admin role changes", async () => {
    await open();
    edit("Tags", "draft");
    base44.auth.me.mockResolvedValue({ ...owner, role: "user" });
    click("Save");
    expect(await screen.findByRole("alert")).toHaveTextContent("admin access");
    expect(content.update).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Tags")).toBeNull();
  });

  it("removes the selected workout when returning to an expired admin session", async () => {
    await open();
    base44.auth.me.mockResolvedValue({ id: "other", role: "admin" });
    fireEvent(document, new Event("visibilitychange"));
    expect(await screen.findByRole("alert")).toHaveTextContent("admin access");
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByLabelText("Tags")).toBeNull();
  });

  it("rejects an upload when the selected record changes before the receipt arrives", async () => {
    await open();
    upload.mockImplementationOnce(async () => {
      rows[0] = { ...rows[0], updated_at: "newer" };
      return { file_url: mediaUrl };
    });
    chooseFile("Upload video", videoFile);
    expect(await screen.findByRole("alert")).toHaveTextContent("selected workout changed");
    expect(screen.queryByText(/Video uploaded/)).toBeNull();
    expect(content.update).not.toHaveBeenCalled();
  });
});
