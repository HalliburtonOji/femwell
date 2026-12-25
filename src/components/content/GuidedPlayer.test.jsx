import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ContentPlayer from "@/pages/ContentPlayer";
import GuidedPlayer from "./GuidedPlayer";
import AudioPlayer from "./AudioPlayer";
import SessionReviewModal from "./SessionReviewModal";

const api = vi.hoisted(() => ({
  owner: "reader", me: vi.fn(), invoke: vi.fn(), items: vi.fn(), profiles: vi.fn(), update: vi.fn(),
  ratings: { create:vi.fn(), filter:vi.fn() }, journal: { create:vi.fn(), filter:vi.fn() },
}));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ isAuthenticated: true, user: { id: api.owner } }) }));
vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: api.me }, functions: { invoke: api.invoke },
    entities: {
      UserProfile: { filter: api.profiles },
      ContentItems: { filter: api.items, update: api.update },
      Entitlements: { filter: async () => [] },
      ContentRatings: api.ratings, JournalEntries: api.journal,
    },
  },
}));
vi.mock("@/components/explore/exploreBookmarks", () => ({ loadExploreBookmarks: async () => new Set() }));
vi.mock("@/components/sessions/ManualCompleteButton", () => ({ default: () => null }));
vi.mock("./BreathworkLoopPlayer", () => ({ default: () => null }));
vi.mock("./WorkoutPlayer", () => ({ default: () => null }));
vi.mock("./GuideReadingPlayer", () => ({ default: () => null }));

const meditation = { id:"meditation", title:"A quiet page", content_key:"grounding-calm",
  content_type:"MEDITATION", access_tier:"free", play_mode:"GUIDED", guided_config:'{"inhale":1,"exhale":1,"rounds":1}' };
const audio = "https://audio.example.invalid/quiet.mp3";
const play = vi.fn();
const pause = vi.fn();
let lastAudio = null;
const profile = { id:"profile", user_id:"reader", consent_ai_processing:true };

beforeEach(() => {
  vi.resetAllMocks();
  api.owner = "reader";
  api.me.mockImplementation(async () => ({ id:api.owner, full_name:"Private Name" }));
  api.profiles.mockResolvedValue([profile]);
  api.items.mockResolvedValue([meditation]);
  api.invoke.mockResolvedValue({ data:{ audio_data_url:audio } });
  for (const entity of [api.ratings,api.journal]) {
    entity.create.mockImplementation(async payload => {
      const saved = { ...payload, id:"saved" };
      entity.filter.mockResolvedValue([saved]);
      return saved;
    });
  }
  play.mockResolvedValue(undefined);
  lastAudio = null;
  vi.stubGlobal("Audio", class {
    constructor(source) { this.src = source; lastAudio = this; }
    play = play;
    pause = pause;
  });
});
afterEach(() => vi.unstubAllGlobals());
const button = name => screen.getByRole("button", { name, exact:true });
const player = () => <MemoryRouter initialEntries={["/ContentPlayer?key=grounding-calm"]}><ContentPlayer /></MemoryRouter>;
it("opens a meditation without preparing audio or sending a name and permits a silent session", async () => {
  render(player());
  await screen.findByRole("button", { name:"Prepare guided audio" });
  expect(api.invoke).not.toHaveBeenCalled();
  fireEvent.click(button("Begin without voice"));
  expect(await screen.findByText("Inhale")).toBeVisible();
  expect(api.invoke).not.toHaveBeenCalled();
  expect(screen.queryByText(/Private Name/)).toBeNull();
  fireEvent.click(button("Stop"));
  expect(button("Begin without voice")).toBeEnabled();
});
it("uses exactly one stored script after verified consent and stops on account change", async () => {
  const item = { ...meditation, voice_script_key:"stored" };
  const view = render(<GuidedPlayer ownerId="reader" item={item} />);
  expect(api.invoke).not.toHaveBeenCalled();
  fireEvent.click(button("Begin with Voice"));
  await screen.findByText("Playing guidance");
  expect(api.invoke).toHaveBeenCalledExactlyOnceWith("voiceTTS",{
    user_id:"reader", content_id:item.id, voice_script_key:"stored", content_key:item.content_key,
  });
  view.rerender(<GuidedPlayer ownerId="another" item={item} />);
  expect(pause).toHaveBeenCalledOnce();
  expect(button("Begin with Voice")).toBeEnabled();
});
it("withdraws a delayed recording on cancellation before playback", async () => {
  let finish;
  api.invoke.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<GuidedPlayer ownerId="reader" item={{...meditation, audio_file_url:"script://stored"}} />);
  fireEvent.click(button("Begin with Voice"));
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  fireEvent.click(button("Cancel preparation"));
  await act(async () => finish({ data:{audio_data_url:audio} }));
  expect(play).not.toHaveBeenCalled();
  expect(button("Begin with Voice")).toBeEnabled();
});
it("does not generate a meditation when AI consent is off and ignores unconsented cycle data", async () => {
  api.profiles.mockResolvedValue([{ ...profile, consent_ai_processing:false, last_period_start_date:"2026-01-01", cycle_avg_length:28 }]);
  api.items.mockResolvedValue([{ ...meditation, cycle_phases:["luteal"] }]);
  render(player());
  expect(await screen.findByText(/Enable AI insights/)).toBeVisible();
  expect(screen.queryByText(/Recommended for your/)).toBeNull();
  expect(screen.queryByRole("button",{name:"Prepare guided audio"})).toBeNull();
  expect(api.invoke).not.toHaveBeenCalled();
});
it("does not write an unverified recording after an account change", async () => {
  let finish;
  api.invoke.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(player());
  fireEvent.click(await screen.findByRole("button", { name:"Prepare guided audio" }));
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  api.owner = "other";
  await act(async () => finish({data:{audio_url:audio}}));
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(api.update).not.toHaveBeenCalled();
});
it("rejects an external URL for a generated recording", async () => {
  api.invoke.mockResolvedValue({ data:{ audio_url:audio } });
  render(player());
  fireEvent.click(await screen.findByRole("button", { name:"Prepare guided audio" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(api.update).not.toHaveBeenCalled();
  expect(play).not.toHaveBeenCalled();
});
it("prepares once on explicit request and only plays on a second tap", async () => {
  const local = "data:audio/mpeg;base64,AA==";
  api.invoke.mockResolvedValue({ data:{ audio_url:local } });
  render(player());
  fireEvent.click(await screen.findByRole("button", { name:"Prepare guided audio" }));
  await waitFor(() => expect(screen.queryByRole("button", { name:"Prepare guided audio" })).toBeNull());
  expect(play).not.toHaveBeenCalled();
  fireEvent.click(button("Begin with Voice"));
  expect(await screen.findByText("Playing guidance")).toBeVisible();
  expect(api.invoke).toHaveBeenCalledTimes(1);
  expect(lastAudio.src).toBe(local);
  expect(api.update).not.toHaveBeenCalled();
  expect(api.invoke).toHaveBeenCalledWith("generateAudio", expect.objectContaining({
    user_id:"reader", content_id:meditation.id, content_key:meditation.content_key,
  }));
  act(() => lastAudio.onended());
  expect(screen.getByText("Complete")).toBeVisible();
});
it("never claims audio is playing when the browser rejects play and supports retry", async () => {
  play.mockRejectedValueOnce(new Error("Playback blocked"));
  render(<AudioPlayer ownerId="reader" item={{ ...meditation, audio_file_url:audio }} />);
  fireEvent.click(button("Play audio"));
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t play");
  fireEvent.click(button("Play audio"));
  await screen.findByRole("button",{name:"Pause audio"});
  fireEvent.click(button("Pause audio"));
  expect(pause).toHaveBeenCalledTimes(2);
  expect(api.invoke).not.toHaveBeenCalled();
});
it("checks the rating and journals selected tags as an array only after confirmation", async () => {
  render(<SessionReviewModal item={meditation} user={{id:"reader"}} onClose={vi.fn()} />);
  fireEvent.click(button("4 stars"));
  fireEvent.click(button("Submit Rating"));
  await screen.findByRole("textbox",{name:"Write your thoughts"});
  expect(api.ratings.create).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByRole("textbox",{name:"Write your thoughts"}),{target:{value:"Quiet thought"}});
  fireEvent.click(button("calm"));
  fireEvent.click(button("Save Journal Entry"));
  expect(await screen.findByText("Your rating and reflection are saved.")).toBeVisible();
  expect(api.journal.create).toHaveBeenCalledWith(expect.objectContaining({user_id:"reader",text:"Quiet thought",tags:["calm"]}));
});
it("keeps a rating draft after readback fails and retries verification without duplicating it", async () => {
  api.ratings.filter.mockResolvedValueOnce([]);
  render(<SessionReviewModal item={meditation} user={{id:"reader"}} onClose={vi.fn()} />);
  fireEvent.click(button("4 stars"));
  fireEvent.change(screen.getByRole("textbox",{name:"Leave a note"}),{target:{value:"First review"}});
  fireEvent.click(button("Submit Rating"));
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(screen.getByRole("textbox",{name:"Leave a note"})).toHaveValue("First review");
  fireEvent.click(button("Submit Rating"));
  await screen.findByRole("textbox",{name:"Write your thoughts"});
  expect(api.ratings.create).toHaveBeenCalledTimes(1);
  fireEvent.click(button("Skip journaling"));
  expect(screen.getByText("Your rating is saved.")).toBeVisible();
  expect(api.journal.create).not.toHaveBeenCalled();
});
it("never submits a review for another account", async () => {
  api.owner = "another";
  render(<SessionReviewModal item={meditation} user={{id:"reader"}} onClose={vi.fn()} />);
  fireEvent.click(button("3 stars"));
  fireEvent.click(button("Submit Rating"));
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t confirm");
  expect(api.ratings.create).not.toHaveBeenCalled();
});
