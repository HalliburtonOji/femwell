import React, { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Saved, { mergeSavedCollections, savedReturnRoute } from "./Saved";
import SavedItemCard, { calmSavedDestination } from "@/components/saved/SavedItemCard";

const mock=vi.hoisted(()=>({owner:"owner",me:vi.fn(),saved:vi.fn(),exact:vi.fn(),profiles:vi.fn(),lifestyle:vi.fn(),remove:vi.fn(),update:vi.fn()}));
vi.mock("@/lib/AuthContext",()=>({useAuth:()=>({user:{id:mock.owner}})}));
vi.mock("@/api/base44Client",()=>({base44:{auth:{me:mock.me},entities:{SavedItems:{filter:(query,...args)=>query?.id?mock.exact(query,...args):mock.saved(query,...args),delete:mock.remove},UserProfile:{filter:mock.profiles,update:mock.update},LifestyleItems:{filter:mock.lifestyle}}}}));
const row=(id="record",itemId="find")=>({id,user_id:"owner",item_type:"LIFESTYLE",item_id:itemId,title:"An actual keep",meta_json:JSON.stringify({route:`/LifestyleDetail?id=${itemId}`})});
const profile={id:"profile",user_id:"owner",saved_item_ids:["find"]};
beforeEach(()=>{vi.resetAllMocks();mock.owner="owner";window.history.replaceState({},"","/Saved?tab=LIFESTYLE");mock.me.mockResolvedValue({id:"owner"});mock.saved.mockResolvedValue([]);mock.exact.mockResolvedValue([]);mock.profiles.mockResolvedValue([]);mock.lifestyle.mockImplementation(async({id})=>(id?.$in || [id]).map(id=>({id,title:`Find ${id}`,content_type:"ARTICLE"})));mock.remove.mockResolvedValue();mock.update.mockImplementation(async(id,data)=>({id,user_id:"owner",...data}));});

describe("Saved identity and truthful exact returns",()=>{
  it.each(["delete", "readback"])("requires an exact retry after a flagged %s", async stage => {
    mock.saved.mockResolvedValueOnce([row()]).mockRejectedValue(new Error("offline"));
    if (stage === "delete") mock.remove.mockResolvedValueOnce({ confirmed: false });
    else mock.exact.mockResolvedValueOnce(Object.assign([], { partial: true }));
    render(<Saved />);
    const button = () => screen.findByRole("button", { name: "Remove An actual keep" });
    fireEvent.click(await button());
    await screen.findByText("That save couldn’t be removed completely. Try again.");
    fireEvent.click(await button());
    await waitFor(() => expect(screen.queryByRole("heading", { name: "An actual keep" })).toBeNull());
    expect(mock.remove).toHaveBeenCalledTimes(1);
  });

  it("keeps the profile save visible after an explicitly failed removal", async () => {
    mock.profiles.mockResolvedValue([profile]);
    mock.update.mockResolvedValueOnce({ ...profile, saved_item_ids: [], saved: false });
    render(<Saved />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Find find" }));
    await screen.findByText("That save couldn’t be removed completely. Try again.");
    expect(await screen.findByRole("heading", { name: "Find find" })).toBeVisible();
  });

  it("focuses the next save on removal and the active category when the last row disappears", async () => {
    mock.saved.mockResolvedValue([row("first", "one"), { ...row("second", "two"), title: "Second keep" }]);
    render(<Saved />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove An actual keep" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Remove Second keep" })).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: "Remove Second keep" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Lifestyle" })).toHaveFocus());
  });
  it.each([{ is_private: true }, { hidden: true }, { visibility: "private" }])(
    "withholds private or hidden sources without proof of ownership", async flags => {
      mock.saved.mockResolvedValue([row()]);
      mock.lifestyle.mockResolvedValue([{ id: "find", title: "Private catalogue title", status: "PUBLISHED", ...flags }]);
      render(<MemoryRouter initialEntries={["/Saved?tab=LIFESTYLE"]}><Saved /></MemoryRouter>);
      expect(await screen.findByRole("alert")).toHaveTextContent("This find couldn’t load.");
      expect(screen.queryByText("Private catalogue title")).toBeNull();
      expect(screen.queryByRole("link", { name: /Open/ })).toBeNull();
    });
  it("withdraws cached source details after a private source changes ownership", async () => {
    mock.profiles.mockResolvedValue([profile]);
    render(<Saved />);
    await screen.findByText("Find find");
    mock.lifestyle.mockResolvedValue([{ id: "find", title: "Old private source", user_id: "other" }]);
    act(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    expect(await screen.findByRole("alert")).toHaveTextContent("This find couldn’t load.");
    expect(screen.queryByText("Old private source")).toBeNull();
    expect(screen.queryByText("Find find")).toBeNull();
  });
  it("clears the mounted shelf immediately when the authenticated owner changes", async () => {
    mock.saved.mockResolvedValue([row()]);
    const view = () => <MemoryRouter initialEntries={["/Saved?tab=LIFESTYLE"]}><Saved /></MemoryRouter>;
    const page = render(view());
    await screen.findByRole("heading", { name: "An actual keep" });
    mock.owner = "other";
    mock.me.mockResolvedValue({ id: "other" });
    mock.saved.mockResolvedValue([]);
    page.rerender(view());
    expect(screen.queryByText("An actual keep")).toBeNull();
    expect(await screen.findByText("Nothing saved here yet")).toBeVisible();
  });
  it("does not use stale ownership or unsafe links for kept items", async () => {
    mock.saved.mockResolvedValue([row()]);
    mock.lifestyle.mockResolvedValue([{ id: "find", title: "Other user’s private source", user_id: "other" }]);
    render(<Saved />);
    expect(await screen.findByRole("alert")).toHaveTextContent("This find couldn’t load.");
    expect(screen.queryByText("Other user’s private source")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(savedReturnRoute({ ...row(), item_type: "EVENT", meta_json: JSON.stringify({ url: "http://example.com" }) })).toBeNull();
    expect(savedReturnRoute({ ...row(), item_type: "CONTENT", meta_json: JSON.stringify({ route: "/ContentPlayer?id=another" }) })).toBeNull();
  });
  it.each([
    [{ url: "https://example.com/ticket" }, "https://example.com/ticket"],
    [{ route: "/Events?event=event%2Fone", url: "https://example.com/ticket" }, "/Events?event=event%2Fone"],
    [{ url: "/Events" }, "/Events"],
    [{ route: "/Events?event=another" }, null],
    [{ route: "/Events?event=event%2Fone&event=another" }, null],
    [{ url: "javascript:alert(1)" }, null],
  ])("preserves the correct event destination for %j", (meta, expected) => {
    expect(savedReturnRoute({ ...row("saved-event", "event/one"), item_type: "EVENT", meta_json: JSON.stringify(meta) })).toBe(expected);
  });

  it("returns to the exact saved event link and selected tab", async () => {
    const event = {
      ...row("saved-event", "event-one"), item_type: "EVENT", title: "Book club",
      meta_json: JSON.stringify({ route: "/Events?event=event-one" }),
    };
    mock.saved.mockResolvedValue([event]);
    function Journey() {
      const location = useLocation();
      const navigate = useNavigate();
      return location.pathname === "/Saved" ? <Saved /> : <button onClick={() => navigate(-1)}>Back</button>;
    }
    const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    try {
      render(<MemoryRouter initialEntries={["/Saved?tab=EVENT"]}><Journey /></MemoryRouter>);
      fireEvent.click(await screen.findByRole("link", { name: "Open event Book club" }));
      fireEvent.click(await screen.findByRole("button", { name: "Back" }));
      expect(await screen.findByRole("link", { name: "Open event Book club" })).toHaveFocus();
      expect(screen.getByRole("button", { name: "Events" })).toHaveAttribute("aria-pressed", "true");
      expect(scroll).toHaveBeenCalledWith(0, 0);
    } finally {
      scroll.mockRestore();
    }
  });
  it("returns a direct Saved link to the validated directory selection", async () => {
    function Journey() {
      const location = useLocation();
      return location.pathname === "/Saved" ? <Saved /> : <output>{location.pathname + location.search}</output>;
    }
    render(<MemoryRouter initialEntries={["/Saved?tab=LIFESTYLE&from=watch-listen&mode=listen&length=mid&limit=12&item=pod-7&next=evil"]}>
      <Journey />
    </MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Back to Listen & watch" }));
    expect(screen.getByText("/WatchListen?mode=listen&length=mid&limit=12&item=pod-7")).toBeVisible();
  });
  it("preserves the exact directory selection on a copied Saved episode link", async () => {
    mock.profiles.mockResolvedValue([profile]);
    mock.lifestyle.mockResolvedValue([{ id: "find", title: "An earlier episode", media_type: "PODCAST", status: "PUBLISHED" }]);
    render(<MemoryRouter initialEntries={["/Saved?tab=LIFESTYLE&from=watch-listen&mode=listen&length=mid&limit=12&item=pod-7&next=evil"]}>
      <Saved />
    </MemoryRouter>);
    const link = await screen.findByRole("link", { name: "Open An earlier episode" });
    const url = new URL(link.getAttribute("href"), window.location.origin);
    expect(Object.fromEntries(url.searchParams)).toEqual({ id: "find", appearance: "calm", via: "saved",
      saved_tab: "LIFESTYLE", from: "watch-listen", mode: "listen", length: "mid", limit: "12", item: "pod-7" });
  });
  it("uses the route tab and keeps the exact saved source for a legacy direct link", async () => {
    mock.profiles.mockResolvedValue([profile]);
    function Location() { return <output aria-label="Location">{useLocation().search}</output>; }
    render(<MemoryRouter initialEntries={["/Saved?tab=CONTENT"]}><Saved/><Location/></MemoryRouter>);
    expect(await screen.findByText("Nothing saved here yet")).toBeVisible();
    fireEvent.click(screen.getByRole("button", {name:"Lifestyle"}));
    expect(screen.getByLabelText("Location")).toHaveTextContent("?tab=LIFESTYLE");
    expect(screen.getByRole("button", {name:"Lifestyle"})).toHaveAttribute("aria-pressed","true");
    expect(await screen.findByRole("link", {name:"Open Find find"})).toHaveAttribute(
      "href", "/LifestyleDetail?id=find&appearance=calm&via=saved&saved_tab=LIFESTYLE");
    expect(mock.saved).toHaveBeenCalledTimes(1);
  });
  it("keeps the Ideas origin and exact selected tab through a saved reader", async () => {
    mock.profiles.mockResolvedValue([profile]);
    render(<MemoryRouter initialEntries={["/Saved?tab=LIFESTYLE&appearance=calm"]}><Saved/></MemoryRouter>);
    expect(await screen.findByRole("link", {name:"Open Find find"})).toHaveAttribute(
      "href", "/LifestyleDetail?id=find&appearance=calm&from=lifestyle-ideas&via=saved&saved_tab=LIFESTYLE");
    expect(screen.getByRole("button", {name:"Back to Yours"})).toBeVisible();
  });
  it("reconciles both stores once while retaining every physical record for removal",()=>{
    const records=[row("first"),row("second"),{...row("other-type"),item_type:"CONTENT"}];
    const merged=mergeSavedCollections(records,profile,new Map([["find",{item:{id:"find",title:"The exact article",summary:"<p>Real text.</p>"}}]]));
    expect(merged).toHaveLength(2);
    const keep=merged.find(item=>item.item_type==="LIFESTYLE");
    expect(keep._savedRecords.map(item=>item.id)).toEqual(["first","second"]);expect(keep._profileId).toBe("profile");
    expect(keep._savedRecords[0].meta_json).toBe(records[0].meta_json);
    expect(keep.title).toBe("The exact article");expect(keep.preview_text).toBe("Real text.");expect(keep._href).toBe("/LifestyleDetail?id=find");
  });
  it.each(["record","profile"])("keeps a deleted %s-origin find visible without a stale destination",origin=>{
    const merged=mergeSavedCollections(origin==="record" ? [row()] : [],origin==="profile" ? profile : null,new Map([["find",{item:null}]]));
    expect(merged).toHaveLength(1);expect(merged[0]._href).toBeNull();expect(merged[0]._unavailable).toBe("This find is no longer available.");
    expect(JSON.parse(merged[0].meta_json).route).toBeNull();
  });
  it.each(["record","profile"])("distinguishes a failed %s-origin read from a deleted item",origin=>{
    const merged=mergeSavedCollections(origin==="record" ? [row()] : [],origin==="profile" ? profile : null,new Map([["find",{error:true}]]));
    expect(merged[0]._href).toBeNull();expect(merged[0]._unavailable).toBe("This find couldn’t load.");
  });
  it.each(["/LivingLifestyleDemo","/LivingAtelierDemo","/LivingReadingRoomDemo","/SkyWorldsDemo","/FocusedLifestyleDemo","/CalmLifestyleDemo"])("returns the precise saved edition through allowed %s",route=>{
    const saved={...row(),meta_json:JSON.stringify({kind:"sky-lesson",lessonId:"earthshine",lessonVersion:1,route:`${route}?direction=petal-press&lesson=old`})};
    expect(savedReturnRoute(saved)).toBe(`${route}?direction=petal-press&section=sky&lesson=earthshine&lessonVersion=1#daily-sky-lesson`);
  });
  it.each(["https://evil.example/SkyWorldsDemo?direction=petal-press","//evil.example/SkyWorldsDemo","/unknown","javascript:alert(1)"])("rejects unsafe or unrecognised saved Sky destination %s",route=>{
    expect(savedReturnRoute({...row(),meta_json:JSON.stringify({kind:"sky-lesson",lessonId:"earthshine",lessonVersion:1,route})})).toBeNull();
  });
  it("does not substitute today's lesson when a saved edition is unavailable",()=>{
    expect(savedReturnRoute({...row(),meta_json:JSON.stringify({kind:"sky-lesson",lessonId:"earthshine",lessonVersion:9,route:"/SkyWorldsDemo?direction=press"})})).toBe('/SkyWorldsDemo?direction=press&section=sky&lesson=earthshine&lessonVersion=9#daily-sky-lesson');
  });
  it("keeps a public catalogue lesson's exact edition when a legacy profile also references it",()=>{
    const lesson={...row("sky-save","sky-lesson:earthshine:v1"),meta_json:JSON.stringify({kind:"sky-lesson",lessonId:"earthshine",lessonVersion:1,route:"/SkyWorldsDemo?direction=petal-press"})};
    const keeps=mergeSavedCollections([lesson],{...profile,saved_item_ids:[lesson.item_id]},new Map([[lesson.item_id,{error:true}]]));
    expect(keeps).toHaveLength(1);expect(keeps[0]._href).toBe("/SkyWorldsDemo?direction=petal-press&section=sky&lesson=earthshine&lessonVersion=1#daily-sky-lesson");
    expect(keeps[0]._unavailable).toBeFalsy();expect(keeps[0]._savedRecords[0]).toEqual(lesson);
  });
  it("opens the exact resolved fiction rather than its category or stale metadata URL",()=>{
    expect(savedReturnRoute(row(),{id:"story / 2",content_type:"FICTION"})).toBe("/FictionReader?id=story%20%2F%202");
  });
  it.each(['bulletin-group-chat','earthshine'])('opens the exact calm %s keep from the actual full Saved page without a Lifestyle entity lookup',async id=>{
    const saved={...row('sky-save',`sky-lesson:${id}:v1`),title:'Exact Sky keep',meta_json:JSON.stringify({kind:'sky-lesson',lessonId:id,lessonVersion:1,route:`/CalmLifestyleDemo?direction=petal-press&section=sky&lesson=${id}&lessonVersion=1#daily-sky-lesson`})};
    mock.saved.mockResolvedValue([saved]);render(<Saved/>);await screen.findByRole('heading',{name:'Exact Sky keep'});
    expect(screen.getByRole('link',{name:'Open Exact Sky keep',exact:true})).toHaveAttribute('href',`/CalmLifestyleDemo?direction=petal-press&section=sky&lesson=${id}&lessonVersion=1#daily-sky-lesson`);
    expect(mock.lifestyle).not.toHaveBeenCalled();
  });
});

describe("Saved collection loading and removal read-back",()=>{
  it("withholds old saves when the account changes during an exact source read", async () => {
    mock.saved.mockResolvedValue([row()]);
    mock.lifestyle.mockImplementation(async () => {
      mock.me.mockResolvedValue({ id: "new-owner" });
      return [{ id: "find", title: "Private record" }];
    });
    render(<Saved />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Your saves couldn’t open");
    expect(screen.queryByText("An actual keep")).toBeNull();
    expect(mock.me).toHaveBeenLastCalledWith({ fresh: true });
  });

  it("offers retry for a mismatched exact source rather than claiming deletion", async () => {
    mock.saved.mockResolvedValue([row()]);
    mock.lifestyle.mockResolvedValue([{ id: "another", title: "Wrong item" }]);
    render(<Saved />);
    expect(await screen.findByRole("alert")).toHaveTextContent("This find couldn’t load.");
    expect(screen.queryByRole("link")).toBeNull();
  });
  it("does not remove the previous account's keep after an account switch without a page reload",async()=>{
    mock.saved.mockResolvedValue([row()]);render(<Saved/>);
    await screen.findByRole("heading",{name:"An actual keep"});
    mock.me.mockResolvedValue({id:"other"});
    fireEvent.click(screen.getByRole("button",{name:"Remove An actual keep"}));
    await act(async()=>{});
    expect(mock.remove).not.toHaveBeenCalled();expect(mock.update).not.toHaveBeenCalled();
  });
  it("stops a duplicate-removal batch when the account changes after one deletion",async()=>{
    mock.saved.mockResolvedValue([row("first"),row("second")]);mock.profiles.mockResolvedValue([profile]);
    mock.remove.mockImplementation(async id=>{if(id==="first")mock.me.mockResolvedValue({id:"other"});});
    render(<Saved/>);await screen.findByRole("heading",{name:"Find find"});
    fireEvent.click(screen.getByRole("button",{name:"Remove Find find"}));
    await waitFor(()=>expect(mock.remove).toHaveBeenCalledTimes(1));
    expect(mock.remove).toHaveBeenCalledWith("first");expect(mock.update).not.toHaveBeenCalled();
  });
  it("keeps a save visible when delete resolves but its exact row still exists",async()=>{
    mock.saved.mockResolvedValue([row()]);mock.exact.mockResolvedValue([row()]);render(<Saved/>);
    await screen.findByRole("heading",{name:"An actual keep"});
    fireEvent.click(screen.getByRole("button",{name:"Remove An actual keep"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t be removed completely");
    expect(screen.getByRole("heading",{name:"An actual keep"})).toBeVisible();
    expect(mock.exact).toHaveBeenCalledWith({id:"record",user_id:"owner"},undefined,1);
  });
  it("carries a deleted physical ID through a failed exact read and profile-only retry",async()=>{
    let rows=[row()];
    let currentProfile={...profile};
    const events=[];
    const onAck=event=>events.push(event.detail);
    window.addEventListener("fw_sky_lesson_saved",onAck);
    try {
      mock.saved.mockImplementation(async()=>rows);
      mock.profiles.mockImplementation(async()=>[currentProfile]);
      mock.exact.mockRejectedValueOnce(new Error("read unavailable")).mockResolvedValue([]);
      mock.remove.mockImplementation(async()=>{rows=[];});
      mock.update.mockImplementation(async(id,data)=>{currentProfile={...currentProfile,...data};return currentProfile;});
      render(<Saved/>);
      fireEvent.click(await screen.findByRole("button",{name:"Remove Find find"}));
      expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t be removed completely");
      expect(screen.getByRole("heading",{name:"Find find"})).toBeVisible();
      expect(events).toHaveLength(0);
      fireEvent.click(screen.getByRole("button",{name:"Remove Find find"}));
      await waitFor(()=>expect(events).toHaveLength(1));
      expect(mock.remove).toHaveBeenCalledTimes(1);
      expect(mock.update).toHaveBeenCalledWith("profile",{saved_item_ids:[]});
      expect(events[0].removedSavedRecordIds).toEqual(["record"]);
    } finally { window.removeEventListener("fw_sky_lesson_saved",onAck); }
  });
  it("excludes foreign saves and profile keeps from the owner library",async()=>{
    mock.saved.mockResolvedValue([row(),{...row("foreign","other-find"),user_id:"other",title:"Another owner's save"}]);
    mock.profiles.mockResolvedValue([{...profile,user_id:"other",saved_item_ids:["private-profile-find"]}]);render(<Saved/>);
    await screen.findByRole("heading",{name:"An actual keep"});expect(screen.queryByText("Another owner's save")).not.toBeInTheDocument();
    expect(mock.lifestyle).not.toHaveBeenCalledWith({id:"private-profile-find"},undefined,1);
  });
  it("loads saves past the first page and exact profile-only keeps outside any Lifestyle feed",async()=>{
    const first=Array.from({length:150},(_,i)=>row(`record-${i}`,`find-${i}`));
    mock.saved.mockImplementation(async(criteria,order,limit,skip)=>skip===0 ? first : [{...row("late-record","late-find"),title:"An older kept find"}]);
    mock.profiles.mockResolvedValue([{...profile,saved_item_ids:["find-0","outside-feed"]}]);
    render(<Saved/>);
    expect(await screen.findByRole("heading",{name:"An older kept find"})).toBeVisible();
    expect(screen.getByRole("heading",{name:"Find outside-feed"})).toBeVisible();
    expect(mock.saved).toHaveBeenCalledWith({user_id:"owner"},"-created_at",150,150);
    expect(mock.lifestyle.mock.calls.some(([query]) => query.id?.$in?.includes("outside-feed"))).toBe(true);
    expect(mock.lifestyle.mock.calls.length).toBeLessThanOrEqual(7);
    expect(screen.getAllByRole("heading",{name:"Find find-0"})).toHaveLength(1);
  });
  it("reports a collection read failure without labelling it an empty library, then retries",async()=>{
    mock.saved.mockRejectedValueOnce(new Error("offline"));render(<Saved/>);
    expect(await screen.findByRole("alert")).toHaveTextContent("Some saves couldn’t load.");
    expect(screen.queryByText("Nothing saved here yet")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Try again"}));
    expect(await screen.findByText("Nothing saved here yet")).toBeVisible();expect(mock.saved).toHaveBeenCalledTimes(2);
  });
  it("retains only the remotely surviving duplicate after a partially failed removal",async()=>{
    let records=[row("first"),row("second")];mock.saved.mockImplementation(async()=>records);
    mock.exact.mockImplementation(async({id})=>records.filter(record=>record.id===id));
    mock.remove.mockImplementation(async id=>{if(id==="second") throw new Error("offline");records=records.filter(item=>item.id!==id);});
    render(<Saved/>);fireEvent.click(await screen.findByRole("button",{name:"Remove An actual keep"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t be removed completely");
    expect(screen.getByRole("heading",{name:"An actual keep"})).toBeVisible();
    mock.remove.mockResolvedValue();fireEvent.click(screen.getByRole("button",{name:"Remove An actual keep"}));
    await waitFor(()=>expect(screen.queryByRole("heading",{name:"An actual keep"})).not.toBeInTheDocument());
    expect(mock.remove.mock.calls.map(([id])=>id)).toEqual(["first","second","second"]);
  });
  it("refuses a foreign profile returned during removal and keeps an honest retry state",async()=>{
    let records=[row()];mock.saved.mockImplementation(async()=>records);mock.remove.mockImplementation(async()=>{records=[];});
    mock.profiles.mockResolvedValueOnce([profile]).mockResolvedValueOnce([{...profile,user_id:"other"}]).mockResolvedValue([profile]);
    render(<Saved/>);fireEvent.click(await screen.findByRole("button",{name:"Remove Find find"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t be removed completely");
    expect(mock.update).not.toHaveBeenCalled();expect(mock.remove).toHaveBeenCalledExactlyOnceWith("record");
    expect(screen.getByRole("heading",{name:"Find find"})).toBeVisible();
  });
});

describe("Saved card dates and pending removal",()=>{
  it("keeps exact saved editions while their Ideas route uses clean room materials",()=>{
    expect(calmSavedDestination("/LifestyleDetail?id=story-1")).toBe("/LifestyleDetail?id=story-1&appearance=calm");
    expect(calmSavedDestination("/LifestyleDetail?id=story-1",{returnToMain:true,savedTab:"LIFESTYLE"})).toBe("/LifestyleDetail?id=story-1&appearance=calm&from=lifestyle-main&via=saved&saved_tab=LIFESTYLE");
    expect(calmSavedDestination("/FictionReader?id=story-1",{returnToMain:true})).toBe("/FictionReader?id=story-1&appearance=calm&from=lifestyle-main");
    expect(calmSavedDestination("/FictionReader?id=story-1",{returnToMain:true,savedTab:"LIFESTYLE"})).toBe("/FictionReader?id=story-1&appearance=calm&from=lifestyle-main&via=saved&saved_tab=LIFESTYLE");
    expect(calmSavedDestination("/ReaderMarginDemo?gutenberg_id=105",{returnToMain:true,savedTab:"LIFESTYLE"})).toBe("/BookReader?gutenberg_id=105&appearance=calm&from=lifestyle-main&via=saved&saved_tab=LIFESTYLE");
    expect(calmSavedDestination("/ReaderMarginDemo?gutenberg_id=105",{returnToMain:true})).toBe("/BookReader?gutenberg_id=105&appearance=calm&from=lifestyle-main");
    expect(calmSavedDestination("/ReaderMarginDemo?gutenberg_id=105",{returnToMain:true,originSection:"yours"})).toBe("/BookReader?gutenberg_id=105&appearance=calm&from=lifestyle-main&return_section=yours");
    expect(calmSavedDestination("/LivingLifestyleDemo?section=sky&lesson=earthshine&lessonVersion=1#daily-sky-lesson")).toBe("/CalmLifestyleDemo?section=sky&lesson=earthshine&lessonVersion=1&direction=petal-press#daily-sky-lesson");
    expect(calmSavedDestination("/LivingLifestyleDemo?section=sky&lesson=earthshine&lessonVersion=1#daily-sky-lesson",{returnToMain:true})).toBe("/Lifestyle?section=sky&lesson=earthshine&lessonVersion=1&direction=petal-press#daily-sky-lesson");
    expect(calmSavedDestination("https://example.com/source")).toBe("https://example.com/source");
  });
  it("shows a short kept preview while preserving its full original note",()=>{
    const note="The first small thought. "+"A much longer detail from the original source. ".repeat(8);
    render(<SavedItemCard calm item={{...row(),preview_text:note}} onRemove={vi.fn()}/>);
    const disclosure=screen.getByText('Read the full note').closest('details');
    expect(disclosure).not.toHaveAttribute('open');expect(disclosure.querySelector('p')).toHaveTextContent(note.trim());
    expect(screen.getByRole('link',{name:'Open An actual keep'})).toHaveAttribute('href','/LifestyleDetail?id=find&appearance=calm&via=saved&saved_tab=LIFESTYLE');
  });
  it("uses a valid legacy saved date and keeps the exact destination while removal is blocked",()=>{
    const onRemove=vi.fn();render(<SavedItemCard item={{...row(),created_date:"2026-10-06T12:00:00Z"}} onRemove={onRemove} disabled/>);
    expect(screen.getByText("Saved 06/10/2026")).toBeVisible();fireEvent.click(screen.getByRole("button",{name:"Remove An actual keep"}));expect(onRemove).not.toHaveBeenCalled();
    expect(screen.getByRole("link",{name:"Open",exact:true})).toHaveAttribute("href","/LifestyleDetail?id=find");
  });
  it("does not show an invented or invalid date when the stored date is malformed",()=>{
    render(<SavedItemCard item={{...row(),created_at:"not-a-date"}} onRemove={vi.fn()}/>);
    expect(screen.queryByText(/Saved |Invalid Date/)).not.toBeInTheDocument();expect(screen.getByRole("heading",{name:"An actual keep"})).toBeVisible();
  });
});

describe("Saved confirmed collection recovery", () => {
  const deferred = () => {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
  };
  const retry = () => fireEvent.click(screen.getAllByRole("button", { name: "Try again" })[0]);

  it("shows every confirmed first-page reference with an error when page two fails, then reconciles complete remaining/empty reads", async () => {
    const first = Array.from({ length: 150 }, (_, i) => ({ ...row(`save-${i}`, `find-${i}`), title: `Kept reference ${i}` }));
    mock.saved.mockImplementation(async (_query, _order, _limit, skip) => {
      if (skip === 0) return first;
      throw new Error("second page unavailable");
    });
    render(<Saved />);
    await screen.findByRole("heading", { name: "Kept reference 149" });
    expect(screen.getAllByRole("heading", { name: /Kept reference/ })).toHaveLength(150);
    expect(screen.getByRole("alert")).toHaveTextContent("Some saves couldn’t load.");
    expect(screen.queryByText("Nothing saved here yet")).toBeNull();
    mock.saved.mockResolvedValue([first[149]]);
    mock.profiles.mockRejectedValue(new Error("profile unavailable"));
    retry();
    await screen.findByRole("heading", { name: "Kept reference 149" });
    expect(screen.getAllByRole("heading", { name: /Kept reference/ })).toHaveLength(1);
    mock.saved.mockResolvedValue([]); mock.profiles.mockResolvedValue([]);
    retry();
    expect(await screen.findByText("Nothing saved here yet")).toBeVisible();
  });

  it("retains known rows, profile-only metadata and removal tools after failed refresh without claiming a failed source exists", async () => {
    mock.saved.mockResolvedValue([row("known", "known")]);
    mock.profiles.mockResolvedValue([{ ...profile, saved_item_ids: ["profile-only", "unresolved"] }]);
    mock.lifestyle.mockImplementation(async ({ id }) => {
      if (id === "unresolved") throw new Error("source unavailable");
      return [{ id, title: `Confirmed ${id}`, summary: "A confirmed full description", content_type: "ARTICLE" }];
    });
    render(<Saved />);
    await screen.findByRole("heading", { name: "Confirmed profile-only" });
    expect(screen.getByRole("heading", { name: "An actual keep" })).toBeVisible();
    mock.saved.mockRejectedValue(new Error("saved unavailable")); mock.profiles.mockRejectedValue(new Error("profile unavailable"));
    mock.lifestyle.mockRejectedValue(new Error("exact source unavailable"));
    retry();
    await screen.findByRole("heading", { name: "Confirmed profile-only" });
    expect(screen.getByRole("heading", { name: "An actual keep" })).toBeVisible();
    expect(screen.getByText("A confirmed full description")).toBeVisible();
    expect(screen.getAllByText("This find couldn’t load.")).toHaveLength(3);
    expect(screen.queryByText("This find is no longer available.")).toBeNull();
    expect(screen.queryByRole("link", { name: "Open", exact: true })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Remove this save" })).toHaveLength(3);
    mock.saved.mockResolvedValue([]); mock.profiles.mockResolvedValue([]);
    retry();
    expect(await screen.findByText("Nothing saved here yet")).toBeVisible();
  });

  it("keeps confirmed profile references when a profile response is malformed", async () => {
    mock.profiles.mockResolvedValue([{ ...profile, saved_item_ids: ["profile-only"] }]);
    mock.saved.mockRejectedValue(new Error("saves unavailable"));
    render(<Saved />);
    await screen.findByRole("heading", { name: "Find profile-only" });
    mock.profiles.mockResolvedValue(null);
    retry();
    await screen.findByRole("heading", { name: "Find profile-only" });
    expect(screen.getByRole("alert")).toHaveTextContent("Your Lifestyle keeps couldn’t load.");
  });

  it("clears prior owner rows and profile references before handling the new owner's failed reads", async () => {
    mock.saved.mockResolvedValue([row()]); mock.profiles.mockResolvedValue([profile]);
    mock.lifestyle.mockRejectedValue(new Error("source unavailable"));
    render(<Saved />); await screen.findByRole("heading", { name: "An actual keep" });
    mock.me.mockResolvedValue({ id: "next-owner" });
    mock.saved.mockRejectedValue(new Error("new owner scan failed")); mock.profiles.mockRejectedValue(new Error("new profile failed"));
    mock.lifestyle.mockClear(); retry();
    await screen.findByText("Some saves couldn’t load.");
    expect(screen.queryByRole("heading", { name: "An actual keep" })).toBeNull();
    expect(mock.lifestyle).not.toHaveBeenCalled();
  });

  it("never resurrects an acknowledged deleted duplicate when the partial-removal read-back fails", async () => {
    let secondRemaining = true;
    mock.exact.mockImplementation(async ({id}) => id === "second" && secondRemaining ? [row("second")] : []);
    mock.saved.mockResolvedValueOnce([row("first"), row("second")]).mockRejectedValue(new Error("read-back unavailable"));
    mock.remove.mockImplementation(async id => { if (id === "second") throw new Error("delete unavailable"); });
    render(<Saved />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove An actual keep" }));
    await screen.findByText("Some saves couldn’t load.");
    expect(screen.getByRole("heading", { name: "An actual keep" })).toBeVisible();
    expect(screen.getByText("That save couldn’t be removed completely. Try again.")).toBeVisible();
    mock.remove.mockImplementation(async () => { secondRemaining = false; });
    fireEvent.click(screen.getByRole("button", { name: "Remove An actual keep" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "An actual keep" })).toBeNull());
    expect(mock.remove.mock.calls.map(([id]) => id)).toEqual(["first", "second", "second"]);
  });

  it("does not restore a successfully removed profile-only save during a later failed refresh", async () => {
    mock.profiles.mockResolvedValue([{ ...profile, saved_item_ids: ["find", "unresolved"] }]);
    mock.lifestyle.mockImplementation(async ({ id }) => id === "unresolved" ? [] : [{ id, title: "Confirmed profile keep", content_type: "ARTICLE" }]);
    render(<Saved />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Confirmed profile keep" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Confirmed profile keep" })).toBeNull());
    mock.profiles.mockRejectedValue(new Error("refresh unavailable")); retry();
    await screen.findByText("Your Lifestyle keeps couldn’t load.");
    expect(screen.queryByRole("heading", { name: "Confirmed profile keep" })).toBeNull();
    expect(screen.getByRole("heading", { name: "A kept Lifestyle find" })).toBeVisible();
    expect(mock.update).toHaveBeenCalledExactlyOnceWith("profile", { saved_item_ids: ["unresolved"] });
  });

  it("ignores an old exact-source response after unmount instead of contaminating a new owner's archive", async () => {
    const source = deferred();
    mock.saved.mockResolvedValue([row()]); mock.lifestyle.mockReturnValueOnce(source.promise);
    const old = render(<Saved />);
    await waitFor(() => expect(mock.lifestyle).toHaveBeenCalled()); old.unmount();
    mock.me.mockResolvedValue({ id: "next-owner" }); mock.saved.mockResolvedValue([]);
    render(<Saved />); await screen.findByText("Nothing saved here yet");
    await act(async () => source.resolve([{ id: "find", title: "Old owner source" }]));
    expect(screen.queryByRole("heading", { name: "An actual keep" })).toBeNull();
    expect(screen.getByText("Nothing saved here yet")).toBeVisible();
  });

  it("ignores a superseded auth lookup in StrictMode", async () => {
    const previous = deferred(); mock.me.mockReturnValueOnce(previous.promise).mockResolvedValue({ id: "next-owner" });
    render(<StrictMode><Saved /></StrictMode>);
    await screen.findByText("Nothing saved here yet");
    await act(async () => previous.resolve({ id: "owner" }));
    expect(mock.saved).toHaveBeenCalledExactlyOnceWith({ user_id: "next-owner" }, "-created_at", 150, 0);
  });

  it("retains the complete mixed collection across tabs after a failed refresh", async () => {
    const types = [["ADVICE", "Advice"], ["CONTENT", "Sessions"], ["PROGRAM", "Programs"], ["JOURNAL", "Journal"], ["EVENT", "Events"]];
    const routes = { ADVICE: "/Assistant", CONTENT: "/ContentPlayer?id=CONTENT", PROGRAM: "/ProgramsHub?program_key=sample", JOURNAL: "/Journal", EVENT: "/Events?event=EVENT" };
    mock.saved.mockResolvedValue(types.map(([type]) => ({ ...row(type, type), item_type: type, title: `Kept ${type}`,
      meta_json: JSON.stringify({ route: routes[type] }) })));
    mock.profiles.mockRejectedValue(new Error("profile unavailable"));
    render(<Saved />); await screen.findByText("Your Lifestyle keeps couldn’t load.");
    mock.saved.mockRejectedValue(new Error("scan unavailable")); retry();
    await screen.findByText("Some saves couldn’t load.");
    for (const [type, label] of types) {
      fireEvent.click(screen.getByRole("button", { name: label, exact: true }));
      expect(screen.getByRole("heading", { name: `Kept ${type}` })).toBeVisible();
      expect(screen.getByRole("button", { name: `Remove Kept ${type}` })).toBeEnabled();
    }
  });

  it("does not continue duplicate deletions after the archive unmounts", async () => {
    const deletion = deferred();
    mock.saved.mockResolvedValue([row("first"), row("second")]); mock.remove.mockReturnValueOnce(deletion.promise);
    const view = render(<Saved />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove An actual keep" }));
    await waitFor(() => expect(mock.remove).toHaveBeenCalledExactlyOnceWith("first"));
    view.unmount();
    await act(async () => deletion.resolve());
    expect(mock.remove).toHaveBeenCalledExactlyOnceWith("first");
  });

  it("filters acknowledged deleted rows even out of a stale successful page followed by a failed page", async () => {
    const stale = [row("first"), row("second"), ...Array.from({ length: 148 }, (_, i) => ({ ...row(`other-${i}`, `other-${i}`), item_type: "JOURNAL" }))];
    let readBack = false;
    let secondRemaining = true;
    mock.exact.mockImplementation(async ({id}) => id === "second" && secondRemaining ? [row("second")] : []);
    mock.saved.mockImplementation(async (_query, _order, _limit, skip) => {
      if (!readBack) return [row("first"), row("second")];
      if (skip === 0) return stale;
      throw new Error("page two failed");
    });
    mock.remove.mockImplementation(async id => { if (id === "second") { readBack = true; throw new Error("delete failed"); } });
    render(<Saved />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove An actual keep" }));
    await screen.findByText("Some saves couldn’t load.");
    mock.remove.mockImplementation(async () => { secondRemaining = false; });
    fireEvent.click(screen.getByRole("button", { name: "Remove An actual keep" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "An actual keep" })).toBeNull());
    expect(mock.remove.mock.calls.map(([id]) => id)).toEqual(["first", "second", "second"]);
  });

  it("accepts a confirmed same-profile re-add on a fresh explicit retry without remounting", async () => {
    const currentProfile = { ...profile, saved_item_ids: ["find", "unresolved"] };
    mock.profiles.mockResolvedValue([currentProfile]);
    mock.lifestyle.mockImplementation(async ({ id }) => id === "unresolved" ? [] : [{ id, title: "Re-addable find", content_type: "ARTICLE" }]);
    render(<Saved />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Re-addable find" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Re-addable find" })).toBeNull());
    // Another surface added the same reference back to this same profile. The unrelated
    // unavailable reference exposes the existing retry path; this is the same mounted Saved.
    mock.profiles.mockResolvedValue([currentProfile]); retry();
    expect(await screen.findByRole("heading", { name: "Re-addable find" })).toBeVisible();
    expect(screen.getByRole("link", { name: /Open / })).toHaveAttribute("href", "/LifestyleDetail?id=find&appearance=calm&via=saved&saved_tab=LIFESTYLE");
    expect(mock.update).toHaveBeenCalledTimes(1);
  });

  it("keeps removal acknowledged after a profile refresh started from being revived by that older response", async () => {
    const currentProfile = { ...profile, saved_item_ids: ["find", "unresolved"] };
    const acknowledgement = deferred(), olderRead = deferred();
    mock.profiles.mockResolvedValueOnce([currentProfile]).mockResolvedValueOnce([currentProfile]).mockReturnValueOnce(olderRead.promise);
    mock.update.mockReturnValueOnce(acknowledgement.promise);
    mock.lifestyle.mockImplementation(async ({ id }) => id === "unresolved" ? [] : [{ id, title: "Removed find", content_type: "ARTICLE" }]);
    render(<Saved />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Removed find" }));
    await waitFor(() => expect(mock.update).toHaveBeenCalledTimes(1));
    retry();
    await waitFor(() => expect(mock.profiles).toHaveBeenCalledTimes(3));
    await act(async () => acknowledgement.resolve({ ...profile, saved_item_ids: ["unresolved"] }));
    await act(async () => olderRead.resolve([currentProfile]));
    await screen.findByRole("heading", { name: "A kept Lifestyle find" });
    expect(screen.queryByRole("heading", { name: "Removed find" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Open", exact: true })).toBeNull();
  });
});

describe("Saved confirmed removal events", () => {
  async function removalEvent(run) {
    const listener = vi.fn(); window.addEventListener("fw_sky_lesson_saved", listener);
    try { await run(listener); } finally { window.removeEventListener("fw_sky_lesson_saved", listener); }
  }
  it("publishes only the confirmed owner, profile keep IDs and every deleted physical duplicate", async () => {
    mock.saved.mockResolvedValue([row("first"), row("second")]);
    mock.profiles.mockResolvedValue([{ ...profile, saved_item_ids: ["find", "other"] }]);
    mock.update.mockResolvedValue({ ...profile, saved_item_ids: ["other"], private_notes: "Never broadcast" });
    await removalEvent(async listener => {
      render(<Saved />); fireEvent.click(await screen.findByRole("button", { name: "Remove Find find" }));
      await waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
      expect(listener.mock.calls[0][0].detail).toEqual({ ownerId: "owner", itemId: "find", profile: { id: "profile", user_id: "owner", saved_item_ids: ["other"] }, removedSavedRecordIds: ["first", "second"] });
      expect(mock.profiles).toHaveBeenCalledTimes(2);
    });
  });
  it("does not advertise a cached profile as fresh authority after physical-only removal", async () => {
    mock.saved.mockResolvedValue([row()]); mock.profiles.mockResolvedValue([{ ...profile, saved_item_ids: ["other"] }]);
    await removalEvent(async listener => {
      render(<Saved />); fireEvent.click(await screen.findByRole("button", { name: "Remove An actual keep" }));
      await waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
      expect(listener.mock.calls[0][0].detail).toEqual({ ownerId: "owner", itemId: "find", removedSavedRecordIds: ["record"] });
      expect(mock.update).not.toHaveBeenCalled();
    });
  });
  it.each([
    ["missing", {}], ["foreign", { ...profile, user_id: "other", saved_item_ids: [] }],
    ["wrong ID", { ...profile, id: "other-profile", saved_item_ids: [] }],
    ["wrong survivors", { ...profile, saved_item_ids: ["find"] }],
    ["malformed array", { ...profile, saved_item_ids: null }],
  ])("confirms a %s update response using an exact owned read-back before publishing", async (_name, response) => {
    mock.profiles.mockResolvedValueOnce([profile]).mockResolvedValueOnce([profile]).mockResolvedValueOnce([{ ...profile, saved_item_ids: [], private_notes: "Private" }]);
    mock.update.mockResolvedValue(response);
    await removalEvent(async listener => {
      render(<Saved />); fireEvent.click(await screen.findByRole("button", { name: "Remove Find find" }));
      await waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
      expect(mock.profiles).toHaveBeenLastCalledWith({ id: "profile", user_id: "owner" }, undefined, 1);
      expect(listener.mock.calls[0][0].detail).toEqual({ ownerId: "owner", itemId: "find", profile: { id: "profile", user_id: "owner", saved_item_ids: [] }, removedSavedRecordIds: [] });
    });
  });
  it.each([
    ["missing", []], ["foreign", [{ ...profile, user_id: "other", saved_item_ids: [] }]],
    ["wrong ID", [{ ...profile, id: "other-profile", saved_item_ids: [] }]],
    ["wrong survivors", [{ ...profile, saved_item_ids: ["find"] }]],
    ["malformed array", [{ ...profile, saved_item_ids: [null] }]],
  ])("rejects %s read-back, preserves retry and acknowledged physical deletion, then allows confirmed retry", async (_name, response) => {
    mock.saved.mockResolvedValue([row()]);
    mock.profiles.mockResolvedValueOnce([profile]).mockResolvedValueOnce([profile]).mockResolvedValueOnce(response).mockResolvedValue([profile]);
    mock.update.mockResolvedValueOnce({});
    await removalEvent(async listener => {
      render(<Saved />); fireEvent.click(await screen.findByRole("button", { name: "Remove Find find" }));
      await screen.findByText("That save couldn’t be removed completely. Try again.");
      await screen.findByRole("button", { name: "Remove Find find" });
      expect(listener).not.toHaveBeenCalled();
      expect(mock.remove).toHaveBeenCalledExactlyOnceWith("record");
      fireEvent.click(screen.getByRole("button", { name: "Remove Find find" }));
      await waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
      expect(mock.remove).toHaveBeenCalledTimes(1);
      expect(listener.mock.calls[0][0].detail.profile.saved_item_ids).toEqual([]);
      expect(listener.mock.calls[0][0].detail.removedSavedRecordIds).toEqual(["record"]);
      expect(screen.queryByRole("heading", { name: "Find find" })).toBeNull();
    });
  });
  it("does not overwrite a malformed current profile array or publish success", async () => {
    mock.profiles.mockResolvedValueOnce([profile]).mockResolvedValueOnce([{ ...profile, saved_item_ids: null }]).mockResolvedValue([profile]);
    await removalEvent(async listener => {
      render(<Saved />); fireEvent.click(await screen.findByRole("button", { name: "Remove Find find" }));
      await screen.findByText("That save couldn’t be removed completely. Try again.");
      expect(mock.update).not.toHaveBeenCalled(); expect(listener).not.toHaveBeenCalled();
      expect(await screen.findByRole("button", { name: "Remove Find find" })).toBeEnabled();
    });
  });
  it("keeps pending delete acknowledgements scoped to each logical save across partial retries", async () => {
    let currentProfile = { ...profile, saved_item_ids: ["find", "other"] };
    mock.saved.mockResolvedValue([row("first", "find"), row("second", "other")]);
    mock.profiles.mockImplementation(async () => [currentProfile]);
    mock.update.mockRejectedValueOnce(new Error("first profile update unavailable")).mockImplementation(async (id, data) => {
      currentProfile = { id, user_id: "owner", ...data }; return currentProfile;
    });
    await removalEvent(async listener => {
      render(<Saved />); fireEvent.click(await screen.findByRole("button", { name: "Remove Find find" }));
      await screen.findByText("That save couldn’t be removed completely. Try again.");
      fireEvent.click(await screen.findByRole("button", { name: "Remove Find other" }));
      await waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
      expect(listener.mock.calls[0][0].detail.removedSavedRecordIds).toEqual(["second"]);
      expect(listener.mock.calls[0][0].detail.profile.saved_item_ids).toEqual(["find"]);
      fireEvent.click(screen.getByRole("button", { name: "Remove Find find" }));
      await waitFor(() => expect(listener).toHaveBeenCalledTimes(2));
      expect(listener.mock.calls[1][0].detail.removedSavedRecordIds).toEqual(["first"]);
      expect(listener.mock.calls[1][0].detail.profile.saved_item_ids).toEqual([]);
      expect(mock.remove.mock.calls).toEqual([["first"], ["second"]]);
    });
  });
  it("publishes all physical duplicates acknowledged across a failed attempt and successful retry", async () => {
    let records = [row("first"), row("second")], failSecond = true;
    mock.saved.mockImplementation(async () => records);
    mock.exact.mockImplementation(async ({id}) => records.filter(record => record.id === id));
    mock.remove.mockImplementation(async id => {
      if (id === "second" && failSecond) { failSecond = false; throw new Error("second deletion unavailable"); }
      records = records.filter(entry => entry.id !== id);
    });
    await removalEvent(async listener => {
      render(<Saved />); fireEvent.click(await screen.findByRole("button", { name: "Remove An actual keep" }));
      await screen.findByText("That save couldn’t be removed completely. Try again.");
      expect(listener).not.toHaveBeenCalled();
      fireEvent.click(await screen.findByRole("button", { name: "Remove An actual keep" }));
      await waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
      expect(listener.mock.calls[0][0].detail).toEqual({ ownerId: "owner", itemId: "find", removedSavedRecordIds: ["first", "second"] });
      expect(mock.remove.mock.calls).toEqual([["first"], ["second"], ["second"]]);
    });
  });
  it("retains the keep and publishes nothing when exact acknowledgement read-back rejects", async () => {
    mock.profiles.mockResolvedValueOnce([profile]).mockResolvedValueOnce([profile]).mockRejectedValueOnce(new Error("read-back offline")).mockResolvedValue([profile]);
    mock.update.mockResolvedValue({});
    await removalEvent(async listener => {
      render(<Saved />); fireEvent.click(await screen.findByRole("button", { name: "Remove Find find" }));
      await screen.findByText("That save couldn’t be removed completely. Try again.");
      expect(await screen.findByRole("button", { name: "Remove Find find" })).toBeEnabled();
      expect(listener).not.toHaveBeenCalled();
    });
  });
  it("does not broadcast a late profile acknowledgement after unmount", async () => {
    let acknowledge;
    mock.profiles.mockResolvedValue([profile]);
    mock.update.mockReturnValue(new Promise(resolve => { acknowledge = resolve; }));
    await removalEvent(async listener => {
      const view = render(<Saved />); fireEvent.click(await screen.findByRole("button", { name: "Remove Find find" }));
      await waitFor(() => expect(mock.update).toHaveBeenCalledTimes(1)); view.unmount();
      await act(async () => acknowledge({ ...profile, saved_item_ids: [] }));
      expect(listener).not.toHaveBeenCalled(); expect(mock.profiles).toHaveBeenCalledTimes(2);
    });
  });
});
