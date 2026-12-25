import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
const checkOwner = vi.hoisted(() => vi.fn());
vi.mock("@/components/community/communityRooms", () => ({ checkCommunityOwner: checkOwner }));
vi.mock("@/api/base44Client", () => ({ base44: { entities: {}, auth: {}, functions: {} } }));
const state = vi.hoisted(() => ({ load: vi.fn(), local: vi.fn(), add: vi.fn(), status: vi.fn(), club: vi.fn(), reached: vi.fn(), pos: null, monthSet: null }));
vi.mock("@/lib/app-params", () => ({ appParams: { appId: null, token: null, fromUrl: "" } }));
vi.mock("@/components/community/bookshelf", () => ({ loadShelf: state.load, readLocal: state.local, addBook: state.add, setStatus: state.status }));
vi.mock("@/components/community/bookClubConfig", () => ({ loadBookClubPick: state.club, clubReached: state.reached }));
vi.mock("@/components/lifestyle/dailyStory", () => ({ readingPosition: () => state.pos, isChapterRead: () => false }));
vi.mock("@/components/community/readingActivity", () => ({ readingDaySet: () => new Set() }));
vi.mock("./ReadingRoomHeader", () => ({ RestingBook: () => <div aria-hidden="true"/> }));
vi.mock("@/components/lifestyle/booksMonthly", () => ({ monthlySet: () => state.monthSet || ({ monthName:"October",featured:{title:"Persuasion",author:"Jane Austen",gutenberg_id:"105",why:"A second chance, beautifully told.",doorway:"comfort"},alternates:[],reveal:null }), DOORWAYS:{comfort:{label:"Comfort"}}, DOORWAY_KEYS:[],getDoorway:()=>"comfort",setDoorway:vi.fn(),passBook:vi.fn() }));
import BooksStoryFocus from "./BooksStoryFocus";
const pick = { pick_key:"actual",title:"Jane Eyre",author:"Charlotte Brontë",gutenberg_id:"1260",host_intro:"Our current read.",checkpoints:[{index:0,label:"First part",jess_prompt:"SECRET QUESTION"}] };
const shelf = [{key:"g:105",gutenberg_id:"105",title:"Persuasion",status:"want"}];
const deferred = () => { let resolve,reject; const promise = new Promise((a,b)=>{resolve=a;reject=b;}); return {promise,resolve,reject}; };
const storage = () => { const entries=new Map(); return {get length(){return entries.size;},key:index=>[...entries.keys()][index] ?? null,getItem:key=>entries.get(String(key)) ?? null,setItem:(key,value)=>entries.set(String(key),String(value)),removeItem:key=>entries.delete(String(key)),clear:()=>entries.clear()}; };
beforeEach(() => { vi.stubGlobal("localStorage", storage()); vi.clearAllMocks(); state.pos=null; state.monthSet=null; state.load.mockResolvedValue(shelf); state.local.mockReturnValue(shelf); state.club.mockResolvedValue(pick); state.reached.mockReturnValue(-1); state.status.mockResolvedValue([{...shelf[0],status:"reading"}]); state.add.mockResolvedValue(shelf); });
afterEach(() => vi.unstubAllGlobals());
it("keeps the complete chapter run, real actions and locked chapters in approved table mode", async () => {
  const pool=Array.from({length:30},(_,i)=>({id:`chapter-${i}`,day_number:i+1,title:`Chapter ${i+1}`,segment_text:"The author’s actual opening."}));
  state.pos={pool,chapter:pool[1],index:1,total:30,unlockedCount:6,waiting:5};
  const read=vi.fn(); const {container}=render(<BooksStoryFocus artDirection="reading-room" userId="alice" onRead={read}/>);
  const run=container.querySelector(".fw-books-run6grid"); expect(run.querySelectorAll("button")).toHaveLength(30);
  const open=screen.getByRole("button",{name:"Chapter 5",exact:true}); expect(open).toHaveStyle({minHeight:"44px",minWidth:"44px"}); fireEvent.click(open); expect(read).toHaveBeenLastCalledWith(4);
  expect(screen.getByRole("button",{name:"Chapter 30 — opens later"})).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:/Read straight through/})); expect(read).toHaveBeenLastCalledWith(0);
  await screen.findByText("Jane Eyre");
});
it("keeps today's open chapter directly reachable when her held place is earlier", () => {
  const pool=Array.from({length:30},(_,i)=>({id:`chapter-${i+1}`,day_number:i+1,title:`Chapter ${i+1}`,segment_text:"The author's complete chapter."}));
  state.pos={pool,chapter:pool[8],index:8,total:30,unlockedCount:15,waiting:7,caughtUp:false};
  const read=vi.fn();
  render(<BooksStoryFocus calmLayout artDirection="reading-room" chapters={pool} pick={{index:14,chapter:pool[14],monthName:"October"}} onRead={read}/>);
  fireEvent.click(screen.getByText("Chapters & short reads"));
  fireEvent.click(screen.getByRole("button",{name:/Another available chapter · 15/}));
  expect(read).toHaveBeenCalledWith(14);
  fireEvent.click(screen.getByRole("button",{name:"Chapter 9",exact:true}));
  expect(read).toHaveBeenLastCalledWith(8);
});
it("does not duplicate a latest-chapter link when her place is already current", () => {
  const pool=Array.from({length:15},(_,i)=>({id:`chapter-${i+1}`,day_number:i+1,title:`Chapter ${i+1}`,segment_text:"The author's complete chapter."}));
  state.pos={pool,chapter:pool[14],index:14,total:15,unlockedCount:15,waiting:0,caughtUp:true};
  render(<BooksStoryFocus calmLayout chapters={pool} pick={{index:14,chapter:pool[14],monthName:"October"}}/>);
  fireEvent.click(screen.getByText("Chapters & short reads"));
  expect(screen.queryByRole("button",{name:/Another available chapter/})).not.toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Chapter 15",exact:true})).toBeVisible();
});
it("uses the actual club edition in scheduling and withholds unreached prompts", async () => {
  const schedule=vi.fn(); render(<BooksStoryFocus userId="alice" onSchedule={schedule}/>);
  await screen.findByText("Jane Eyre"); expect(screen.getByText(/Gutenberg 1260/)).toBeVisible(); expect(screen.queryByText("SECRET QUESTION")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:/Plan the club’s checkpoints/})); expect(schedule).toHaveBeenCalledWith({club:pick});
});
it("hands the exact edition back to the owning Books route", async () => {
  const onClub = vi.fn();
  render(<BooksStoryFocus userId="alice" calmLayout onClub={onClub} />);
  await screen.findByText("Jane Eyre");
  fireEvent.click(screen.getByText("Read with the book club"));
  fireEvent.click(screen.getByRole("button", { name: "Open the book club" }));
  expect(onClub).toHaveBeenCalledExactlyOnceWith("/Community?view=bookclub&pick=actual&appearance=calm");
});
it("shows the actual checkpoint prompt only once the reader reached it", async () => {
  state.reached.mockReturnValue(0); render(<BooksStoryFocus userId="alice"/>); expect(await screen.findByText("SECRET QUESTION")).toBeVisible();
  expect(state.reached).toHaveBeenCalledWith("actual", "alice");
});
it("hides the previous reader’s prompt immediately and rechecks the owner on return", async () => {
  state.reached.mockImplementation((key, userId) => userId === "alice" ? 0 : -1);
  const { rerender } = render(<BooksStoryFocus userId="alice"/>);
  expect(await screen.findByText("SECRET QUESTION")).toBeVisible();
  rerender(<BooksStoryFocus userId="bob"/>);
  expect(screen.queryByText("SECRET QUESTION")).toBeNull();
  await waitFor(() => expect(state.reached).toHaveBeenCalledWith("actual", "bob"));
  expect(screen.queryByText("SECRET QUESTION")).toBeNull();
  state.reached.mockReturnValue(0);
  await act(async () => window.dispatchEvent(new CustomEvent("fw_club_checkpoint_changed", {
    detail: { userId: "bob", pickKey: "actual" },
  })));
  expect(screen.getByText("SECRET QUESTION")).toBeVisible();
  checkOwner.mockRejectedValueOnce(new Error("Account changed"));
  await act(async () => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  expect(screen.queryByText("SECRET QUESTION")).toBeNull();
});
it("keeps the previous selected shelf status during a pending write and retains it on error before retry", async () => {
  const gate=deferred(); state.status.mockReturnValueOnce(gate.promise);
  render(<BooksStoryFocus userId="alice"/>); const reading=await screen.findByRole("button",{name:"Reading",exact:true});
  await waitFor(()=>expect(reading).not.toBeDisabled()); fireEvent.click(reading);
  expect(screen.getByRole("button",{name:"Want to read",pressed:true})).toBeDisabled(); expect(reading).toHaveAttribute("aria-pressed","false");
  gate.reject(new Error("offline")); await screen.findByRole("alert");
  expect(screen.getByRole("button",{name:"Want to read",pressed:true})).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Try again"})); await waitFor(()=>expect(screen.getByRole("button",{name:"Reading",pressed:true})).toBeVisible());
  expect(state.status).toHaveBeenCalledTimes(2);
});
it("shows an owned shelf edition, opens its exact reader and changes its real status", async () => {
  const owned=[{key:"g:1342",gutenberg_id:"1342",title:"Pride and Prejudice",author:"Jane Austen",status:"reading"}];
  state.load.mockResolvedValue(owned);state.local.mockReturnValue(owned);
  state.status.mockResolvedValue([{...owned[0],status:"finished"}]);
  const openBook=vi.fn();render(<BooksStoryFocus calmLayout userId="alice" onOpenBook={openBook}/>);
  fireEvent.click(screen.getByText("Your shelf & free classics",{selector:"summary"}));
  expect(await screen.findByText("Pride and Prejudice")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Read this edition"}));
  expect(openBook).toHaveBeenLastCalledWith(expect.objectContaining({_gutenbergId:"1342",_book:"gutenberg"}));
  fireEvent.change(screen.getByRole("combobox",{name:"Reading status for Pride and Prejudice"}),{target:{value:"finished"}});
  await waitFor(()=>expect(state.status).toHaveBeenCalledWith("alice","g:1342","finished"));
});
it("does not offer a false reader for an owned manual book",async()=>{
  const owned=[{key:"manual:one",gutenberg_id:null,title:"My own paperback",author:"A Writer",status:"want"}];
  state.load.mockResolvedValue(owned);state.local.mockReturnValue(owned);
  render(<BooksStoryFocus calmLayout userId="alice"/>);
  fireEvent.click(screen.getByText("Your shelf & free classics",{selector:"summary"}));
  expect(await screen.findByText("My own paperback")).toBeVisible();
  expect(screen.getByText("No in-app edition linked")).toBeVisible();
  expect(screen.queryByRole("button",{name:"Read this edition"})).not.toBeInTheDocument();
  expect(screen.getByRole("combobox",{name:"Reading status for My own paperback"})).toHaveValue("want");
});
it("does not substitute seed when the club cannot be read", async () => {
  state.club.mockRejectedValueOnce(new Error("offline")); render(<BooksStoryFocus/>);
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't refresh the book club"); expect(screen.queryByText("Little Women")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Try again"})); expect(await screen.findByText("Jane Eyre")).toBeVisible();
});
it("refuses a stale shelf acknowledgement after changing account", async () => {
  const gate=deferred(); state.status.mockReturnValueOnce(gate.promise);
  const {rerender}=render(<BooksStoryFocus userId="alice"/>);
  const reading=await screen.findByRole("button",{name:"Reading",exact:true}); await waitFor(()=>expect(reading).not.toBeDisabled()); fireEvent.click(reading);
  state.load.mockResolvedValue([]); state.local.mockReturnValue([]); rerender(<BooksStoryFocus userId="bob"/>);
  await waitFor(()=>expect(screen.getByRole("button",{name:"Add to shelf"})).not.toBeDisabled());
  gate.resolve([{...shelf[0],status:"reading"}]); await waitFor(()=>expect(screen.getByRole("button",{name:"Add to shelf"})).toBeVisible());
  expect(screen.queryByRole("button",{name:"Reading",pressed:true})).not.toBeInTheDocument();
});
it("does not promise a monthly drop from evergreen books and keeps the full club note behind a named disclosure", async () => {
  state.monthSet={monthName:"October",hasMonthlyEdition:false,featured:{title:"Persuasion",author:"Jane Austen",gutenberg_id:"105",why:"A second chance, beautifully told.",doorway:"comfort"},alternates:[],reveal:{title:"Moby-Dick",author:"Herman Melville",gutenberg_id:"2701",doorway:"comfort",why:"A strange, funny book about obsession.",revealed:false,day:25,chapter_start_url:"https://www.gutenberg.org/cache/epub/2701/pg2701-images.html#link2HCH0001"}};
  state.club.mockResolvedValue({...pick,host_intro:"The complete club invitation stays here.",trigger_warnings:["A difficult family loss"]});
  const openBook=vi.fn(); render(<BooksStoryFocus calmLayout userId="alice" onOpenBook={openBook}/>);
  expect(screen.getByText("A book you can start")).toBeVisible();
  expect(screen.queryByText("October's book")).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("Browse 1 more books"));
  expect(screen.getByText("Moby-Dick")).toBeVisible();
  expect(screen.getByRole("link",{name:/Start chapter 1 · Gutenberg/})).toHaveAttribute("href",state.monthSet.reveal.chapter_start_url);
  fireEvent.click(screen.getByRole("button",{name:/Read here · chapter 1/}));
  expect(openBook).toHaveBeenLastCalledWith(expect.objectContaining({_gutenbergId:"2701"}));
  await screen.findByText("Jane Eyre");
  fireEvent.click(screen.getByText("Read with the book club",{selector:"summary"}));
  expect(screen.getByRole("button",{name:"Open the book club"})).toBeVisible();
  expect(screen.getByText("The complete club invitation stays here.")).not.toBeVisible();
  fireEvent.click(screen.getByText("About the read & content notes"));
  expect(screen.getByText("The complete club invitation stays here.")).toBeVisible();
  expect(screen.getByText("A difficult family loss")).toBeVisible();
});
