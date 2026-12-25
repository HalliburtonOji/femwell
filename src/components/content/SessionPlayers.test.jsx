import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import BreathworkLoopPlayer from "./BreathworkLoopPlayer";
import GuideReadingPlayer from "./GuideReadingPlayer";

const api = vi.hoisted(() => ({ me:vi.fn(), filter:vi.fn(), invoke:vi.fn(), create:vi.fn() }));
vi.mock("@/api/base44Client", () => ({ base44:{
  auth:{me:api.me}, functions:{invoke:api.invoke},
  entities:{AudioSegments:{filter:api.filter},ContentHistory:{create:api.create}},
} }));
const user={id:"reader"};
const item={id:"session",content_key:"box-breathing",target_seconds:2,summary:"A short guide"};
const clip={id:"first",content_key:item.content_key,segment_role:"MAIN",sort_order:0,is_active:true,audio_url:"https://example.invalid/first.mp3"};
const play=vi.fn(), pause=vi.fn();
let audio;
const button=name=>screen.getByRole("button",{name,exact:true});
beforeEach(()=>{
  vi.resetAllMocks();
  api.me.mockResolvedValue(user);
  api.filter.mockResolvedValue([clip]);
  api.invoke.mockResolvedValue({data:{success:true,record:{id:"saved",user_id:user.id,content_id:item.id,is_deleted:false}}});
  play.mockResolvedValue(undefined);
  audio=null;
  vi.stubGlobal("Audio",class {
    constructor(url) { this.src=url;audio=this; }
    play=play;
    pause=pause;
  });
});
afterEach(()=>{ vi.useRealTimers(); vi.unstubAllGlobals(); });

it("keeps opening passive, plays only the chosen clip and stops on account change",async()=>{
  const view=render(<BreathworkLoopPlayer item={item} user={user}/>);
  expect(api.filter).not.toHaveBeenCalled();
  expect(play).not.toHaveBeenCalled();
  fireEvent.click(button("Start session"));
  await screen.findByRole("button",{name:"Pause session"});
  expect(audio.src).toBe(clip.audio_url);
  expect(api.filter).toHaveBeenCalledExactlyOnceWith({content_key:item.content_key,is_active:true},"sort_order",20);
  view.rerender(<BreathworkLoopPlayer item={item} user={{id:"other"}}/>);
  expect(pause).toHaveBeenCalled();
  expect(button("Start session")).toBeVisible();
  expect(api.create).not.toHaveBeenCalled();
});

it("does not start a stale clip after a cancellation and permits a silent session",async()=>{
  let finish;
  api.filter.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  render(<BreathworkLoopPlayer item={item} user={user}/>);
  fireEvent.click(button("Start session"));
  await waitFor(()=>expect(finish).toBeTypeOf("function"));
  fireEvent.click(button("Cancel preparation"));
  await act(async()=>finish([clip]));
  expect(play).not.toHaveBeenCalled();
  fireEvent.click(button("Continue without audio"));
  await screen.findByRole("button",{name:"Pause session"});
  expect(api.filter).toHaveBeenCalledTimes(1);
  expect(api.invoke).not.toHaveBeenCalled();
});

it("rejects unrelated segments and failed playback without starting the timer",async()=>{
  api.filter.mockResolvedValueOnce([{...clip,content_key:"other"}]);
  play.mockRejectedValueOnce(new Error("Blocked"));
  render(<BreathworkLoopPlayer item={item} user={user}/>);
  fireEvent.click(button("Start session"));
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t play");
  expect(play).not.toHaveBeenCalled();
  fireEvent.click(button("Start session"));
  expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t play");
  expect(play).toHaveBeenCalledTimes(1);
  expect(button("Start session")).toBeVisible();
});

it("waits for an explicit log and review after the timer completes",async()=>{
  vi.useFakeTimers();
  render(<BreathworkLoopPlayer item={item} user={user}/>);
  await act(async()=>{fireEvent.click(button("Continue without audio"));});
  await act(async()=>vi.advanceTimersByTimeAsync(1000));
  await act(async()=>vi.advanceTimersByTimeAsync(1000));
  expect(screen.getByText("Session complete")).toBeVisible();
  expect(api.create).not.toHaveBeenCalled();
  expect(api.invoke).not.toHaveBeenCalled();
  expect(button("Rate or reflect")).toBeVisible();
  await act(async()=>{fireEvent.click(button("Log this session"));});
  expect(api.invoke).toHaveBeenCalledExactlyOnceWith("markSessionComplete",expect.objectContaining({
    user_id:user.id,content_id:item.id,duration_seconds:2,
  }));
  expect(screen.getByText("Logged")).toBeVisible();
});

it("requires an owned receipt before confirming a guide and preserves retry",async()=>{
  api.invoke.mockResolvedValueOnce({data:{success:true,record:{id:"foreign",user_id:"other",content_id:item.id,is_deleted:false}}});
  render(<GuideReadingPlayer item={item} user={user}/>);
  fireEvent.click(button("I've read this"));
  expect(await screen.findByRole("alert")).toHaveTextContent("confirm");
  expect(screen.queryByText("Guide complete")).toBeNull();
  fireEvent.click(button("I've read this"));
  expect(await screen.findByText("Guide complete")).toBeVisible();
  expect(api.create).not.toHaveBeenCalled();
});

it("does not mark an unavailable guide or another account’s session",async()=>{
  const view=render(<GuideReadingPlayer item={{...item,summary:""}} user={user}/>);
  expect(screen.queryByRole("button",{name:"I've read this"})).toBeNull();
  view.rerender(<GuideReadingPlayer item={item} user={user}/>);
  api.me.mockResolvedValue({id:"other"});
  fireEvent.click(button("I've read this"));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(api.invoke).not.toHaveBeenCalled();
});
