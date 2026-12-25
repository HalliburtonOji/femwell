import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import GuideVoiceMode from "./GuideVoiceMode";

const api = vi.hoisted(() => ({
  auth: { me: vi.fn() },
  entities: { UserProfile: { filter: vi.fn() } },
  functions: { invoke: vi.fn() },
}));
vi.mock("@/api/base44Client", () => ({ base44: api }));

const ownerId = "reader";
const profile = { id: "profile", user_id: ownerId, consent_ai_processing: true };
const token = { data: { user_id: ownerId, client_secret: { value: "token" } } };
const media = vi.fn();
const fetch = vi.fn();
const track = { enabled: true, stop: vi.fn() };
const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
const channel = { readyState: "open", send: vi.fn(), close: vi.fn() };
const connection = {
  addTrack: vi.fn(), createDataChannel: () => channel, createOffer: async () => ({ sdp: "offer" }),
  setLocalDescription: vi.fn(), setRemoteDescription: vi.fn(), close: vi.fn(),
};

const originalMedia = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: media } });
  vi.stubGlobal("RTCPeerConnection", class { constructor() { return connection; } });
  vi.stubGlobal("fetch", fetch);
  fetch.mockResolvedValue({ ok: true, text: async () => "answer" });
  media.mockResolvedValue(stream);
  api.auth.me.mockResolvedValue({ id: ownerId });
  api.entities.UserProfile.filter.mockResolvedValue([profile]);
  api.functions.invoke.mockResolvedValue(token);
});
afterEach(() => {
  if (originalMedia) Object.defineProperty(navigator, "mediaDevices", originalMedia);
  else delete navigator.mediaDevices;
  vi.unstubAllGlobals();
});

function open() {
  return render(<GuideVoiceMode ownerId={ownerId} guideName="Guide" onClose={vi.fn()} />);
}

it("skips the token, microphone and provider when AI insights are off", async () => {
  api.entities.UserProfile.filter.mockResolvedValue([{ ...profile, consent_ai_processing: false }]);
  open();
  await screen.findByRole("alert");
  expect(api.functions.invoke).not.toHaveBeenCalled();
  expect(media).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("skips the microphone after a mismatched credential or revoked consent", async () => {
  api.functions.invoke.mockResolvedValueOnce({ data: { ...token.data, user_id: "other" } });
  open();
  await screen.findByRole("alert");
  expect(media).not.toHaveBeenCalled();
  api.entities.UserProfile.filter.mockResolvedValueOnce([profile]).mockResolvedValue([]);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByRole("alert");
  expect(api.functions.invoke).toHaveBeenCalledTimes(2);
  expect(media).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("does not prompt after a late session token arrives for a closed overlay", async () => {
  let finish;
  api.functions.invoke.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const view = open();
  await waitFor(() => expect(api.functions.invoke).toHaveBeenCalledTimes(1));
  view.unmount();
  await act(async () => finish(token));
  expect(media).not.toHaveBeenCalled();
});

it("releases a microphone stream received after closing the overlay", async () => {
  let finish;
  media.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const view = open();
  await waitFor(() => expect(media).toHaveBeenCalledTimes(1));
  view.unmount();
  await act(async () => finish(stream));
  expect(track.stop).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
});

it("ends the session if consent changes while the microphone is opening", async () => {
  media.mockImplementation(async () => {
    api.entities.UserProfile.filter.mockResolvedValue([]);
    return stream;
  });
  open();
  await screen.findByRole("alert");
  expect(track.stop).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
});

it("enables the microphone only after a verified connection and stops on page hide", async () => {
  open();
  await waitFor(() => expect(connection.setRemoteDescription).toHaveBeenCalled());
  expect(api.functions.invoke).toHaveBeenCalledWith("guideVoiceSession", expect.objectContaining({ user_id: ownerId }));
  expect(track.enabled).toBe(false);
  await act(async () => channel.onopen());
  expect(track.enabled).toBe(true);
  expect(channel.send).toHaveBeenCalledTimes(3);
  act(() => window.dispatchEvent(new Event("pagehide")));
  expect(track.stop).toHaveBeenCalledTimes(1);
  expect(connection.close).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  expect(api.functions.invoke).toHaveBeenCalledTimes(1);
});

it("never reconnects automatically on session expiry", async () => {
  open();
  await waitFor(() => expect(connection.setRemoteDescription).toHaveBeenCalled());
  await act(async () => channel.onopen());
  act(() => channel.onmessage({ data: JSON.stringify({ type: "error", error: { code: "session_expired" } }) }));
  expect(track.stop).toHaveBeenCalledTimes(1);
  expect(api.functions.invoke).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
});
