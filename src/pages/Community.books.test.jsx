import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
const mock = vi.hoisted(() => ({ load:vi.fn(),cohort:vi.fn(),me:vi.fn(),filter:vi.fn(),invoke:vi.fn() }));
vi.mock("@/api/base44Client",()=>({base44:{
  entities:{ClubNote:{filter:mock.filter}},auth:{me:mock.me},functions:{invoke:mock.invoke},
}}));
vi.mock("@/components/community/communityAnon", async original => ({
  ...await original(), communityHash: async id => "hash-" + id,
}));
import { CommunitySafetyContext } from "@/components/community/CommunitySafetyContext";
vi.mock("@/components/community/bookClubConfig",()=>({SEED_PICK:{pick_key:"seed",title:"Little Women",gutenberg_id:"514"},loadBookClubPick:mock.load,clubReached:()=>-1,setClubReached:(_key,index)=>index}));
vi.mock("@/components/community/readingActivity",()=>({cohortReachedCount:mock.cohort}));
vi.mock("@/components/share/ShareButton",()=>({default:({artifact,label})=><button data-book={artifact.line} data-url={artifact.url}>{label}</button>}));
import { BookClubView, BooksCircleSharedRead, LibraryView } from "./Community";
const pick={pick_key:"current",title:"Persuasion",author:"Jane Austen",gutenberg_id:"105",host_intro:"Our actual current read.",checkpoints:[{index:0,label:"First part",jess_prompt:"HIDDEN PROMPT"}]};
beforeEach(()=>{vi.clearAllMocks();mock.load.mockResolvedValue(pick);mock.cohort.mockResolvedValue(null);});
it("shows only allowed notes and retains an unconfirmed draft until the exact saved row is verified", async () => {
  localStorage.setItem("fw_cm_hidden_authors", JSON.stringify(["hidden"]));
  localStorage.setItem("fw_cm_muted_words", JSON.stringify(["muted"]));
  mock.me.mockResolvedValue({id:"first"});
  const row = {id:"a", pick_key:pick.pick_key, checkpoint_index:0, hidden:false,
    author_hash:"member", status:"visible", body:"A public note"};
  const others = [
    {author_hash:"blocked"}, {author_hash:"hidden"}, {author_hash:null}, {hidden:true},
    {status:"held"}, {visibility:"private"}, {pick_key:"different"}, {checkpoint_index:3},
    {expires_at:"2001-01-01"}, {body:"MUTED words"},
  ].map((change,i) => ({...row, id:String(i), body:"Other " + i, ...change}));
  const saved = {...row, id:"saved", body:"My first thought", author_hash:"hash-first"};
  let receipt = {...saved, author_hash:"wrong"};
  mock.filter.mockImplementation(async query => query.id ? [receipt] : [row,...others,...(receipt === saved ? [saved] : [])]);
  mock.invoke.mockResolvedValueOnce({data:{error:"Offline"}})
    .mockResolvedValueOnce({data:{ok:true}})
    .mockResolvedValue({data:{ok:true,note:saved}});
  render(<MemoryRouter>
    <CommunitySafetyContext.Provider value={{ready:true, blocked:new Set(["blocked"]), ownerId:"first"}}>
      <BookClubView user={{id:"first"}} />
    </CommunitySafetyContext.Provider>
  </MemoryRouter>);
  fireEvent.click(await screen.findByRole("button",{name:/I've read this far/}));
  expect(await screen.findByText(row.body)).toBeVisible();
  for (const other of others) expect(screen.queryByText(other.body)).toBeNull();
  const draft = screen.getByRole("textbox");
  fireEvent.change(draft,{target:{value:saved.body}});
  const add = screen.getByRole("button",{name:"Add a note"});
  for (let i = 0; i < 3; i++) {
    fireEvent.click(add);
    expect(await screen.findByRole("alert")).toHaveTextContent("Your words are still here");
    expect(draft).toHaveValue(saved.body);
  }
  receipt = saved;
  fireEvent.click(add);
  await waitFor(() => expect(draft).toHaveValue(""));
  expect(mock.invoke).toHaveBeenCalledTimes(3);
  expect(await screen.findByText(saved.body)).toBeVisible();
  localStorage.clear();
});
it("book club retries a read failure without substituting the seed and retains its Back control",async()=>{
  mock.load.mockRejectedValueOnce(new Error("offline")); const back=vi.fn(); render(<MemoryRouter><BookClubView onBack={back}/></MemoryRouter>);
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't refresh"); expect(screen.queryByText("Little Women")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Community",exact:true})); expect(back).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button",{name:"Try again"})); expect(await screen.findByText("Persuasion")).toBeVisible();
  expect(screen.getByText("First part")).toBeVisible(); expect(screen.queryByText("HIDDEN PROMPT")).not.toBeInTheDocument(); expect(screen.getByRole("button",{name:/I've read this far/})).toBeVisible();
});
it("keeps a live book with no checkpoints without borrowing prompts from another book",async()=>{
  mock.load.mockResolvedValue({...pick,checkpoints:[]}); render(<MemoryRouter><BookClubView/></MemoryRouter>);
  expect(await screen.findByText("Persuasion")).toBeVisible(); expect(screen.getByText(/checkpoints haven’t been published/)).toBeVisible(); expect(screen.getByRole("button",{name:"Read it in the Library"})).toBeVisible();
});
it("explicit missing edition keeps Back and never opens another book",async()=>{
  mock.load.mockResolvedValue(null); render(<MemoryRouter><BookClubView requestedPickKey="past" onBack={vi.fn()}/></MemoryRouter>);
  expect(await screen.findByText(/This club edition isn’t available/)).toBeVisible();
  expect(mock.load).toHaveBeenCalledWith("past");
  expect(screen.queryByRole("button",{name:"Read it in the Library"})).not.toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Community",exact:true})).toBeVisible();
});
it("a changed request clears prior book and ignores its delayed response",async()=>{
  let old; mock.load.mockImplementation(key=>key==="old"?new Promise(resolve=>{old=resolve;}):Promise.resolve({...pick,pick_key:key,title:"New exact edition"}));
  const mounted=render(<MemoryRouter><BookClubView requestedPickKey="old"/></MemoryRouter>);
  await waitFor(()=>expect(old).toBeTypeOf("function"));
  mounted.rerender(<MemoryRouter><BookClubView requestedPickKey="new"/></MemoryRouter>);
  expect(await screen.findByText("New exact edition")).toBeVisible();
  await act(async()=>old({...pick,pick_key:"old",title:"Old late book"}));
  expect(screen.queryByText("Old late book")).not.toBeInTheDocument();
});
it("Books circle uses the same canonical loader, retries failure and shows no invented cohort",async()=>{
  mock.load.mockRejectedValueOnce(new Error("offline")); render(<MemoryRouter><BooksCircleSharedRead/></MemoryRouter>);
  await screen.findByRole("alert"); expect(screen.queryByText(/Little Women/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Try again"})); expect(await screen.findByText("The Books circle is reading Persuasion.")).toBeVisible();
  expect(await screen.findByText(/No reading-along count/)).toBeVisible(); expect(mock.cohort).toHaveBeenCalledWith("105",0);
  expect(screen.getByRole("button",{name:"Read it in the Library"})).toBeVisible(); expect(screen.getByRole("button",{name:"The readers’ corner"})).toBeVisible();
});
it("Library room share and exact readers' corner identify the same real club book after retry",async()=>{
  mock.load.mockRejectedValueOnce(new Error("offline")); const corner=vi.fn(); render(<LibraryView onNav={vi.fn()} onOpenCorner={corner}/>);
  await screen.findByRole("alert"); expect(screen.queryByRole("button",{name:"Share this read"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Try again"})); const share=await screen.findByRole("button",{name:"Share this read"});
  expect(share).toHaveAttribute("data-book","Persuasion"); expect(share).toHaveAttribute("data-url","https://femwells.com/Community?view=bookclub");
  fireEvent.click(screen.getByRole("button",{name:/Readers' corners/})); expect(corner).toHaveBeenCalledExactlyOnceWith("dailyread-105","Persuasion");
  expect(screen.queryByText(/Little Women/)).not.toBeInTheDocument();
});
