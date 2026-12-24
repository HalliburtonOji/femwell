import React from 'react';
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playableEpisode, episodeSourceUrl } from '@/components/lifestyle/listen/episode';

const calls = vi.hoisted(() => ({ filter: vi.fn(), audio: vi.fn() }));
vi.mock('@/api/base44Client', () => ({ base44: { entities: { LifestyleItems: { filter: calls.filter } } } }));
vi.mock('@/components/brand/PageTop', () => ({ FwFloraHero: () => <h1>Listen & watch</h1> }));
vi.mock('@/components/brand/FloraCover', () => ({ default: () => <div /> }));
vi.mock('@/components/brand/expandCards', () => ({
  FloraAudio: props => { calls.audio(props); return <button type="button">Play audio</button>; },
  FloraYouTube: () => <div />,
  decodeEntities: value => value,
}));

import WatchListen from './WatchListen';

const row = {
  id: 'podcast-one', media_type: 'PODCAST', status: 'PUBLISHED', title: 'A good hour',
  audio_url: 'https://audio.example/one.mp3', episode_url: 'https://publisher.example/one',
  source_url: 'https://publisher.example', source_name: 'The publisher',
  transcript: 'A complete transcript from the publisher.', duration_seconds: 3600,
};

const renderDirectory = (url = "/WatchListen?appearance=calm&from=lifestyle-main&mode=listen") =>
  render(<MemoryRouter initialEntries={[url]}><WatchListen /></MemoryRouter>);
beforeEach(() => { calls.filter.mockReset(); calls.audio.mockClear(); });
afterEach(cleanup);

describe('opened Listen directory', () => {
  it("keeps the active filter, expanded window and exact source through an opened episode", async () => {
    const rows = Array.from({ length: 8 }, (_, i) => ({ ...row, id: "pod-" + i, title: "Episode " + i, duration_seconds: 420 }));
    calls.filter.mockImplementation(async query => query.media_type === "PODCAST" ? rows : []);
    renderDirectory("/WatchListen?mode=listen");
    fireEvent.click(await screen.findByRole("button", { name: "5–15 min" }));
    fireEvent.click(screen.getByRole("button", { name: "More listens · 2" }));
    const link = screen.getByRole("link", { name: "Details & tools for Episode 7" });
    expect(link).toHaveAttribute("href", "/LifestyleDetail?id=pod-7&from=watch-listen&mode=listen&length=mid&limit=12&item=pod-7");
    fireEvent.click(screen.getByRole("button", { name: "Watch" }));
    expect(screen.queryByRole("group", { name: "Episode length" })).toBeNull();
    expect(screen.queryByText("Episode 7")).toBeNull();
    expect(calls.filter).toHaveBeenCalledTimes(4);
  });
  it("filters by exact seconds on either side of the five and fifteen minute boundaries", async () => {
    const rows = [299, 300, 900, 901].map(seconds => ({ ...row, id: String(seconds), title: "Episode " + seconds, duration_seconds: seconds }));
    calls.filter.mockImplementation(async query => query.media_type === "PODCAST" ? rows : []);
    renderDirectory("/WatchListen?mode=listen&length=mid");
    expect(await screen.findByText("Episode 300")).toBeVisible();
    expect(screen.getByText("Episode 900")).toBeVisible();
    expect(screen.queryByText("Episode 299")).toBeNull();
    expect(screen.queryByText("Episode 901")).toBeNull();
  });

  it("drops withdrawn rows in refreshed windows while keeping other failed windows", async () => {
    const practice = { ...row, id: "practice", title: "A practice", media_type: "PRACTICE" };
    calls.filter.mockImplementation(async query => {
      if (!query.media_type) return [practice];
      if (query.media_type === "PODCAST") return [row];
      throw new Error("offline");
    });
    renderDirectory();
    expect(await screen.findByText(row.title)).toBeVisible();
    calls.filter.mockImplementation(async query => {
      if (query.media_type === "PODCAST") return [];
      throw new Error("offline");
    });
    fireEvent.click(screen.getByRole("button", {name:"Try again"}));
    await waitFor(() => expect(screen.queryByText(row.title)).toBeNull());
    expect(screen.getByText(practice.title)).toBeVisible();
  });

  it("preserves confirmed items when retrying a partial failure", async () => {
    calls.filter.mockImplementation(async query => {
      if (query.media_type === "PODCAST") return [row];
      throw new Error("offline");
    });
    renderDirectory();
    expect(await screen.findByText(row.title)).toBeVisible();
    calls.filter.mockRejectedValue(new Error("offline"));
    fireEvent.click(screen.getByRole("button", {name:"Try again"}));
    await waitFor(() => expect(screen.getByRole("button", {name:"Try again"})).toBeEnabled());
    expect(screen.getByText(row.title)).toBeVisible();
    expect(screen.getByRole("alert")).toBeVisible();
  });
  it('hands the full episode source and transcript to the shared player', async () => {
    calls.filter.mockImplementation(async query => query.media_type === 'PODCAST' ? [row] : []);
    renderDirectory();
    await waitFor(() => expect(calls.audio).toHaveBeenCalled());
    const props = calls.audio.mock.calls.find(([item]) => item.item.id === row.id)?.[0];
    const episode = playableEpisode(props.item, props.src, props.initialDuration, props.label);
    expect(episode.transcript).toBe(row.transcript);
    expect(episodeSourceUrl(episode)).toBe(row.episode_url);
    expect(episode.audio_url).toBe(row.audio_url);
  });

  it('reports a failed catalogue and lets the reader retry without a false empty shelf', async () => {
    calls.filter.mockRejectedValue(new Error('unavailable'));
    renderDirectory();
    expect(await screen.findByRole('alert')).toHaveTextContent("couldn't load");
    calls.filter.mockImplementation(async query => query.media_type === 'PODCAST' ? [row] : []);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(screen.getByText('A good hour')).toBeInTheDocument();
  });

  it('retains published practice audio from the mixed source window', async () => {
    const practice = { ...row, id: 'practice-one', media_type: 'PRACTICE', title: 'A useful pause' };
    calls.filter.mockImplementation(async query => query.media_type ? [] : [practice]);
    renderDirectory();
    expect(await screen.findByText('A useful pause')).toBeInTheDocument();
    expect(calls.audio.mock.calls.some(([props]) => props.item._raw.media_type === 'PRACTICE')).toBe(true);
  });

  it('keeps a 404 episode in Browse without a false player or dead publisher link', async () => {
    const url='https://www.buzzsprout.com/1112270/episodes/19238113-rainbows-with-lulu-miller.mp3';
    const broken = { ...row, id:'6a59e9430cd4a2ee47b7c5e3', title:'Rainbows with Lulu Miller', audio_url:url, episode_url:url, content_url:url, source_url:'', transcript:null };
    calls.filter.mockImplementation(async query => query.media_type === 'PODCAST' ? [broken] : []);
    renderDirectory();
    expect(await screen.findByText('Rainbows with Lulu Miller')).toBeInTheDocument();
    expect(screen.getByText(/audio isn't available right now/)).toBeInTheDocument();
    expect(screen.queryByRole('link',{name:/Open at publisher/})).toBeNull();
    expect(calls.audio).not.toHaveBeenCalled();
  });
});
