import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
const club = vi.hoisted(() => ({ owner: vi.fn(), reached: vi.fn(), cohort: vi.fn(), pick: vi.fn(), buddies:vi.fn(), invoke:vi.fn() }));
vi.mock("@/api/base44Client",()=>({base44:{entities:{BuddyRead:{filter:club.buddies}},functions:{invoke:club.invoke}}}));
vi.mock("@/components/community/bookClubConfig",()=>({loadBookClubPick:club.pick,clubReached:club.reached}));
vi.mock("./communityRooms", () => ({ checkCommunityOwner: club.owner, communityAuthor: async id => "hash-" + id }));
vi.mock("./communityAnon", async original => ({ ...await original(), communityHash: async id => "hash-" + id }));
vi.mock("./readingActivity", () => ({ cohortReachedCount: club.cohort }));
vi.mock("./bookshelf", async original => ({ ...await original(), loadShelf: async () => [], readLocal: () => [] }));
import LibraryTogether, { AddBookSheet } from "./LibraryTogether";
import { CommunitySafetyContext } from "./CommunitySafetyContext";
import { readProgress, joinBuddyRead } from "./libraryExtras";
import { bookKey } from "./bookshelf";
beforeEach(()=>{vi.clearAllMocks();localStorage.clear();});
it("rechecks a buddy receipt without reposting an unconfirmed note", async () => {
  const row = {book_key:"g:105",id:"row",hidden:false,author_hash:"hash-alice",note:"[20%] First chapter"};
  club.invoke.mockResolvedValue({data:{ok:true,row}});
  club.buddies.mockResolvedValueOnce([{...row,author_hash:"other"}]).mockResolvedValueOnce([row]);
  const join = receipt => joinBuddyRead({id:"alice"},row.book_key,"Persuasion",{hash:"hash-alice"},"First chapter",20,receipt);
  const unconfirmed = await join();
  expect(unconfirmed.error).toBe(true);
  expect(await join(unconfirmed.receipt)).toMatchObject({ok:true,row});
  expect(club.invoke).toHaveBeenCalledTimes(1);
});
it("filters reading buddies, isolates progress and persists only confirmed reports", async () => {
  const pick = { title:"Persuasion", pick_key:"exact", gutenberg_id:"105" };
  const book_key = bookKey(pick);
  const row = { book_key, id:"buddy", hidden:false, note:"[0%] Welcome", author_hash:"reader" };
  const onNav = vi.fn();
  club.pick.mockResolvedValue(pick);
  club.buddies.mockRejectedValueOnce(new Error("Offline")).mockResolvedValue([
    row, {...row,id:"wrong",book_key:"different",note:"Other book"},
    {...row,id:"block",author_hash:"blocked",note:"Blocked note"},
    {...row,id:"mute",note:"MUTED word"},
  ]);
  club.invoke.mockResolvedValueOnce({data:{ok:true}}).mockResolvedValue({
    data:{ok:true,reported:true,confirmed:true,target_id:"buddy"},
  });
  localStorage.setItem("fw_cm_muted_words",JSON.stringify(["muted"]));
  localStorage.setItem("fw_read_pct_" + book_key,"95");
  render(<MemoryRouter><CommunitySafetyContext.Provider value={{ready:true,ownerId:"alice",blocked:new Set(["blocked"])}}>
    <LibraryTogether user={{id:"alice"}} onNav={onNav} />
  </CommunitySafetyContext.Provider></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button",{name:"The book club"}));
  expect(onNav).toHaveBeenCalledWith("bookclub","exact");
  const open = () => fireEvent.click(screen.getAllByRole("button",{name:"Find a buddy"})[0]);
  open();
  const sheet = within(screen.getByRole("dialog",{name:"Reading buddies"}));
  expect(await sheet.findByRole("alert")).toHaveTextContent("couldn’t load");
  fireEvent.click(sheet.getByRole("button",{name:"Try again"}));
  expect(await sheet.findByText("Welcome")).toBeVisible();
  expect(sheet.queryByText(/Other book|Blocked note|MUTED word/)).toBeNull();
  expect(sheet.getByRole("slider")).toHaveValue("0");
  fireEvent.change(sheet.getByRole("slider"),{target:{value:45}});
  expect(readProgress(book_key,"alice")).toBe(45);
  expect(readProgress(book_key,"bob")).toBe(0);
  fireEvent.click(sheet.getByRole("button",{name:"Report"}));
  fireEvent.click(await sheet.findByRole("button",{name:"Retry report"}));
  expect(await sheet.findByText(/Your report was saved/)).toBeVisible();
  expect(sheet.queryByText("Welcome")).toBeNull();
  fireEvent.click(sheet.getByRole("button",{name:"Close"}));
  open();
  expect(await screen.findByText(/No buddy notes yet/)).toBeVisible();
  expect(screen.queryByText("Welcome")).toBeNull();
});
it("waits for actual add acknowledgement before closing and preserves the exact draft on failure",async()=>{
  let reject; const gate=new Promise((_resolve,r)=>{reject=r;}); const add=vi.fn().mockReturnValueOnce(gate).mockResolvedValue(true),close=vi.fn();
  render(<AddBookSheet userId="alice" onAdded={add} onClose={close}/>);
  fireEvent.change(screen.getByPlaceholderText("Title"),{target:{value:"My chosen book"}});
  fireEvent.change(screen.getByPlaceholderText("Author (optional)"),{target:{value:"An Author"}});
  fireEvent.click(screen.getByRole("button",{name:"Set aside"}));
  fireEvent.click(screen.getByRole("button",{name:"Add to my shelf"}));
  expect(close).not.toHaveBeenCalled(); expect(screen.getByRole("button",{name:"Adding…"})).toBeDisabled();
  reject(new Error("offline")); await screen.findByRole("alert");
  expect(screen.getByPlaceholderText("Title")).toHaveValue("My chosen book"); expect(screen.getByRole("button",{name:"Set aside"})).toHaveAttribute("aria-pressed","true");
  fireEvent.click(screen.getByRole("button",{name:"Add to my shelf"})); await waitFor(()=>expect(close).toHaveBeenCalledTimes(1));
  expect(add).toHaveBeenLastCalledWith({title:"My chosen book",author:"An Author",status:"set_aside"});
});
it("keeps the sheet open when its parent reports an unconfirmed change",async()=>{
  const close=vi.fn(); render(<AddBookSheet onAdded={vi.fn().mockResolvedValue(false)} onClose={close}/>);
  fireEvent.click(screen.getByRole("button",{name:/Little Women/})); await screen.findByRole("alert"); expect(close).not.toHaveBeenCalled();
});
it("requests the exact owner’s checkpoint and drops a stale cohort on account change", async () => {
  const pick = { title: "Persuasion", pick_key: "pick", gutenberg_id: "105" };
  club.pick.mockResolvedValue(pick);
  club.reached.mockImplementation((key, userId) => userId === "alice" ? 3 : 1);
  let finish;
  club.cohort.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValue(5);
  const library = id => <MemoryRouter><LibraryTogether user={{ id }} /></MemoryRouter>;
  const { rerender } = render(library("alice"));
  await waitFor(() => expect(club.cohort).toHaveBeenCalledWith("105", 3));
  rerender(library("bob"));
  await waitFor(() => expect(club.cohort).toHaveBeenCalledWith("105", 1));
  expect(await screen.findByText("5 of us are reading along.")).toBeVisible();
  await act(async () => finish(99));
  expect(screen.queryByText("99 of us are reading along.")).toBeNull();
  expect(club.owner).toHaveBeenCalledWith("bob");
});
