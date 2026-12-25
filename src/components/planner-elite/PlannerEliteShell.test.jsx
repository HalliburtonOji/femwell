import React from "react";
import { MemoryRouter, Routes, Route, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import PlannerEliteShell, { plannerReturnLink, preserveBlockNotes, parsePlannerPhrase } from "./PlannerEliteShell";
import { createPlannerRow } from "./plannerDay";

const mock=vi.hoisted(()=>({me:vi.fn(),profiles:vi.fn(),admin:vi.fn(),invisible:vi.fn(),invisibleUpdate:vi.fn(),wearable:vi.fn(),checkin:vi.fn(),anchors:vi.fn(),anchorUpdate:vi.fn(),blocks:vi.fn(),create:vi.fn(),update:vi.fn(),remove:vi.fn(),empty:vi.fn()}));
vi.mock("@/api/base44Client",()=>({base44:{auth:{me:mock.me},entities:{UserProfile:{filter:mock.profiles},PlannerItems:{filter:mock.blocks,create:mock.create,update:mock.update,delete:mock.remove},HabitLogs:{filter:mock.anchors,update:mock.anchorUpdate},InvisibleTask:{filter:mock.invisible,update:mock.invisibleUpdate},LifeAdminItem:{filter:mock.admin},WearableSync:{filter:mock.wearable},DailyCheckins:{filter:mock.checkin}}}}));
vi.mock("@/components/planner/MonthlyCalendarCard",()=>({default:()=>null}));
vi.mock("@/components/planner/DayDetailSheet",()=>({default:()=>null}));
// These are artwork-only wrappers; retain the real planner controls and edit sheet.
vi.mock("@/components/brand/PageTop",()=>({FwFloraHero:({title})=><h1>{title}</h1>}));
vi.mock("@/components/brand/ClipboardSlider",()=>({Clipboard:({title,children})=><section aria-label={title}>{children}</section>,ClipboardSlider:({children})=><div>{children}</div>}));
vi.mock("@/components/brand/flora",async importOriginal=>({...await importOriginal(),Bouquet:()=>null,Pollinator:()=>null}));
const today=new Date().toLocaleDateString("sv-SE");
const block={date:today,id:"block",user_id:"owner",title:"Read Pride and Prejudice",time:"09:45",category:"reading",source:"books",ref:"gutenberg:1342",repeat:"weekly",notes:"t:task;d:30;reading note:chapter 4",is_completed:false};
beforeEach(()=>{vi.resetAllMocks();mock.me.mockResolvedValue({id:"owner"});mock.profiles.mockResolvedValue([]);mock.blocks.mockResolvedValue([block]);mock.empty.mockResolvedValue([]);mock.anchors.mockResolvedValue([]);mock.admin.mockResolvedValue([]);mock.invisible.mockResolvedValue([]);mock.wearable.mockResolvedValue([]);mock.checkin.mockResolvedValue([]);mock.update.mockImplementation(async(id,patch)=>{
  const [original]=await mock.blocks();
  const result={...original,...patch};
  mock.blocks.mockResolvedValue([result]);
  return result;
});mock.remove.mockResolvedValue();});

describe("Planner local day rollover", () => {
  const first = "2026-12-31";
  const next = "2027-01-01";
  const wake = () => {
    vi.setSystemTime(new Date(2027, 0, 1, 8));
    act(() => window.dispatchEvent(new Event("focus")));
  };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 31, 23, 50));
    mock.blocks.mockImplementation(async ({ date }) => [{ ...block, date, title: "Plan " + date }]);
  });
  afterEach(() => vi.useRealTimers());

  it("refreshes the unpinned day and daily tools once, without repeating account-wide lists", async () => {
    render(<PlannerEliteShell />);
    await screen.findAllByText("Plan " + first);
    wake();
    await screen.findAllByText("Plan " + next);
    expect(screen.queryByText("Plan " + first)).toBeNull();
    expect(mock.blocks).toHaveBeenCalledTimes(2);
    expect(mock.anchors).toHaveBeenLastCalledWith({ user_id: "owner", date: next }, "-created_date", 100, 0);
    expect(mock.checkin).toHaveBeenLastCalledWith({ user_id: "owner", date: next }, "-created_date", 2, 0);
    expect(mock.admin).toHaveBeenCalledOnce();
    expect(mock.invisible).toHaveBeenCalledOnce();
    act(() => window.dispatchEvent(new Event("focus")));
    expect(mock.blocks).toHaveBeenCalledTimes(2);
  });

  it("preserves an explicit selected date and week across midnight", async () => {
    render(<MemoryRouter initialEntries={["/Planner?date=" + first]}><PlannerEliteShell /></MemoryRouter>);
    await screen.findAllByText("Plan " + first);
    const date = screen.getByRole("button", { name: /31 Dec.*Today/ });
    const week = [...date.parentElement.children].map(button => button.textContent);
    wake();
    await waitFor(() => expect(date).toHaveAccessibleName(/31 Dec$/));
    expect(date).toHaveAttribute("aria-pressed", "true");
    expect([...date.parentElement.children].map(button => button.textContent)).toEqual(week);
    expect(screen.getAllByText("Plan " + first).length).toBeGreaterThan(0);
    expect(mock.blocks.mock.calls.filter(([query]) => query.date === first)).toHaveLength(1);
  });

  it("does not move an unfinished inline draft to a different day", async () => {
    render(<PlannerEliteShell />);
    await screen.findAllByText("Plan " + first);
    const input = screen.getByRole("textbox", { name: "Add to Today" });
    fireEvent.change(input, { target: { value: "A late thought" } });
    wake();
    expect(input).toHaveValue("A late thought");
    expect(input).toHaveAccessibleName(/31 Dec/);
    expect(screen.queryByText("Plan " + next)).toBeNull();
    fireEvent.change(input, { target: { value: "" } });
    await screen.findAllByText("Plan " + next);
  });
});

it("returns to Plan a day after closing the calendar, even when a tap did not focus its opener", async () => {
  render(<MemoryRouter initialEntries={["/Planner"]}><PlannerEliteShell /></MemoryRouter>);
  const opener = await screen.findByRole("button", { name: "Plan a day" });
  fireEvent.click(opener);
  const dialog = await screen.findByRole("dialog", { name: "Calendar" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Close calendar" }));
  await waitFor(() => expect(opener).toHaveFocus());
  fireEvent.click(opener);
  fireEvent.keyDown(await screen.findByRole("dialog", { name: "Calendar" }), { key: "Escape" });
  await waitFor(() => expect(opener).toHaveFocus());
});

it("opens the exact saved block on its day and returns to the original Lifestyle section", async () => {
  const date = "2027-01-10";
  const saved = { ...block, date, id: "selected" };
  mock.blocks.mockResolvedValue([{ ...saved, id: "another" }, saved]);
  render(<MemoryRouter initialEntries={["/Lifestyle?section=books", {pathname:"/Planner", search:"?date="+date+"&item=selected", state:{lifestylePlan:true}}]}>
    <Routes>
      <Route path="/Planner" element={<PlannerEliteShell />} />
      <Route path="/Lifestyle" element={<p>Back at Books</p>} />
    </Routes>
  </MemoryRouter>);
  await screen.findAllByText(block.title);
  await waitFor(()=>expect(document.activeElement?.dataset.plannerBlock).toBe("selected"),{timeout:5000});
  expect(mock.blocks).toHaveBeenCalledWith({user_id:"owner",date}, "-created_date", 200);
  fireEvent.click(screen.getByRole("button",{name:"Back to Lifestyle"}));
  expect(screen.getByText("Back at Books")).toBeVisible();
});

it("returns focus to the chosen source link among two same-title plans", async () => {
  const date = "2027-01-10";
  mock.blocks.mockImplementation(async query => query.date === date
    ? [{ ...block, date }, { ...block, id: "other", date }] : []);
  function Book() {
    const navigate = useNavigate();
    return <button onClick={() => navigate(-1)}>Reader back</button>;
  }
  render(<MemoryRouter initialEntries={["/Planner?date=" + date + "&item=block"]}>
    <Routes>
      <Route path="/Planner" element={<PlannerEliteShell />} />
      <Route path="/BookReader" element={<Book />} />
    </Routes>
  </MemoryRouter>);
  const links = await screen.findAllByRole("link", { name: /Open this book/ });
  fireEvent.click(links[1]);
  fireEvent.click(await screen.findByRole("button", { name: "Reader back" }));
  await waitFor(() => expect(document.activeElement?.dataset.plannerSource).toBe("other"), { timeout: 6000 });
});

it("does not focus a foreign or missing target with the same title", async () => {
  const date = "2027-01-10";
  mock.blocks.mockImplementation(async query => query.id ? [] : [{ ...block, date }, { ...block, date, id:"selected", user_id:"other" }]);
  render(<MemoryRouter initialEntries={["/Planner?date="+date+"&item=selected"]}><PlannerEliteShell /></MemoryRouter>);
  expect(await screen.findByText("We couldn’t find that plan on this day.")).toBeVisible();
  expect(document.activeElement?.dataset.plannerBlock).toBeUndefined();
  expect(document.querySelector('[data-planner-block="selected"]')).toBeNull();
});

it("looks up an off-page Planner item on the same owned day and focuses only that item", async () => {
  const date = "2027-01-10";
  const selected = { ...block, date, id: "selected", time: "22:15" };
  const page = Array.from({length:200}, (_, index) => ({ ...block, id:"earlier-"+index, date, source:undefined }));
  mock.blocks.mockImplementation(async query => query.id ? [selected] : page);
  render(<MemoryRouter initialEntries={["/Planner?date="+date+"&item=selected"]}><PlannerEliteShell /></MemoryRouter>);
  await waitFor(()=>expect(document.activeElement?.dataset.plannerBlock).toBe("selected"),{timeout:10000});
  expect(mock.blocks).toHaveBeenCalledWith({user_id:"owner",date,id:"selected"}, "-created_date", 2);
  expect(mock.blocks).toHaveBeenCalledTimes(2);
  expect(document.querySelector('[data-planner-block="earlier-199"]')).toBeInTheDocument();
});

it.each([{user_id:"other"}, {date:"2027-01-11"}, {id:"different"}])("rejects an off-page result from the wrong account, day or item", async mismatch => {
  const date = "2027-01-10";
  mock.blocks.mockImplementation(async query => query.id ? [{ ...block, date, id:"selected", ...mismatch }] : []);
  render(<MemoryRouter initialEntries={["/Planner?date="+date+"&item=selected"]}><PlannerEliteShell /></MemoryRouter>);
  expect(await screen.findByText("Your blocks couldn’t load.")).toBeVisible();
  expect(document.querySelector('[data-planner-block="selected"]')).toBeNull();
});

it("limits initial rendering on a busy day while keeping later pages reachable", async () => {
  const page = Array.from({ length: 200 }, (_, i) => ({ ...block, source: undefined, id: "busy-" + i }));
  const tail = { ...block, source: undefined, id: "added", time: "23:00", title: "Later appointment" };
  mock.blocks.mockImplementation(async (_, sort, limit, skip) => skip ? [tail] : page);
  render(<PlannerEliteShell />);
  const more = await screen.findByRole("button", { name: "Show more of this day" }, { timeout: 5000 });
  expect(document.querySelectorAll("[data-planner-block]")).toHaveLength(32);
  fireEvent.click(more);
  expect(document.querySelectorAll("[data-planner-block]")).toHaveLength(56);
  fireEvent.click(screen.getByRole("button", { name: "Load earlier blocks" }));
  await waitFor(() => expect(mock.blocks).toHaveBeenCalledWith({ user_id: "owner", date: today }, "-created_date", 200, 200));
  expect(await screen.findByText(/201 on the plan/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Load earlier blocks" })).toBeNull();
  expect(mock.blocks).toHaveBeenCalledTimes(2);
});

it("rejects partial schedule reads and recovers on retry", async () => {
  mock.blocks.mockResolvedValueOnce(Object.assign([block], { partial: true }));
  render(<PlannerEliteShell />);
  const alert = await screen.findByText(/Your blocks couldn’t load/);
  expect(document.querySelector("[data-planner-block]")).toBeNull();
  fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(document.querySelector('[data-planner-block="block"]')).toBeInTheDocument());
});

it("retries unavailable sign-in locally without discarding the destination", async () => {
  mock.me.mockRejectedValueOnce(new Error("offline"));
  render(<PlannerEliteShell />);
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(mock.blocks).not.toHaveBeenCalled();
  fireEvent.click(retry);
  await waitFor(() => expect(document.querySelector('[data-planner-block="block"]')).toBeInTheDocument());
});

it("runs the focus countdown locally, pauses it and restores the launcher on stop", async () => {
  render(<PlannerEliteShell />);
  const start = await screen.findByRole("button", { name: "Start a 25-min focus" });
  vi.useFakeTimers();
  try {
    start.focus();
    fireEvent.click(start);
    expect(screen.getByRole("timer")).toHaveTextContent("25:00");
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByRole("timer")).toHaveTextContent("24:58");
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    act(() => vi.advanceTimersByTime(7000));
    expect(screen.getByRole("timer")).toHaveTextContent("24:58");
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByRole("timer")).toHaveTextContent("24:57");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    act(() => vi.advanceTimersByTime(50));
    expect(screen.getByRole("button", { name: "Start a 25-min focus" })).toHaveFocus();
    expect(mock.create).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

describe("Planner precise source returns and note preservation",()=>{
  it("changes the encoded controls while retaining every unrelated note verbatim",()=>{
    expect(preserveBlockNotes("t:rest;d:30;reading note:chapter 4;user words;d:apple;custom:t:focus","task",60)).toBe("t:task;d:60;reading note:chapter 4;user words;d:apple;custom:t:focus");
    expect(preserveBlockNotes("A note with no controls","focus",45)).toBe("t:focus;d:45;A note with no controls");
  });
  it.each([
    [{source:"books",ref:"gutenberg:1342"},"/BookReader?gutenberg_id=1342"],
    [{source:"books",ref:"club:quiet-pages-2"},"/Community?view=bookclub&pick=quiet-pages-2"],
    [{source:"sky-lesson",ref:"sky-lesson:earthshine:v1"},"/Lifestyle?direction=petal-press&section=sky&lesson=earthshine&lessonVersion=1#daily-sky-lesson"],
    [{source:"sky",ref:"sky-lesson:earthshine:v9"},"/Lifestyle?direction=petal-press&section=sky&lesson=earthshine&lessonVersion=9#daily-sky-lesson"],
    [{source:"sky",ref:"sky-lesson:unknown:v1"},"/Lifestyle?direction=petal-press&section=sky&lesson=unknown&lessonVersion=1#daily-sky-lesson"],
  ])("opens the exact source recorded by %j",(item,href)=>{expect(plannerReturnLink(item)?.href).toBe(href);});
  it.each([{source:"books",ref:"gutenberg:0"},{source:"books",ref:"gutenberg:1342?x=1"},{source:"sky",ref:"sky-lesson:../unknown:v1"},{source:"sky",ref:"sky-lesson:unknown:v9000000"},{source:"unknown",ref:"sky-lesson:earthshine:v1"},{source:"books",ref:"https://evil.example"}])("does not invent a destination for %j",item=>{expect(plannerReturnLink(item)).toBeNull();});
});

describe("Planner secondary tools", () => {
  it.each([
    ["Book tickets at 10:45am", "10:45"],
    ["Walk at 12:15pm", "12:15"],
    ["Dog walk at 12am", "00:00"],
    ["Check in at 18:55", "18:55"],
    ["Pack a bag", null],
  ])("interprets the time in %s without losing minutes", (phrase, time) => {
    expect(parsePlannerPhrase(phrase)?.time).toBe(time);
  });

  it("keeps a dictated draft editable and saves only after a confirmed tap", async () => {
    let recognizer;
    class Speech {
      constructor() { recognizer = this; }
      start() {}
      abort() {}
    }
    vi.stubGlobal("SpeechRecognition", Speech);
    try {
      mock.create.mockImplementation(async payload => {
        const row = { ...payload, id: "voice" };
        mock.blocks.mockResolvedValue([row]);
        return row;
      });
      render(<PlannerEliteShell />);
      const opener = await screen.findByRole("button", { name: "Speak your plan" }, { timeout: 5000 });
      fireEvent.click(opener);
      const sheet = screen.getByRole("dialog", { name: "Speak your plan" });
      fireEvent.click(within(sheet).getByRole("button", { name: "Start dictation" }));
      act(() => {
        recognizer.onresult({ results: [[{ transcript: "Meet Helen at 4:45pm" }]] });
        recognizer.onend();
      });
      expect(within(sheet).getByText("Meet Helen · 16:45")).toBeVisible();
      expect(mock.create).not.toHaveBeenCalled();
      fireEvent.click(within(sheet).getByRole("button", { name: "Lay it into my day" }));
      await waitFor(() => expect(mock.create).toHaveBeenCalledWith(expect.objectContaining({
        date: today, time: "16:45", title: "Meet Helen", user_id: "owner",
      })));
      await waitFor(() => expect(opener).toHaveFocus());
    } finally {
      vi.unstubAllGlobals();
    }
  });


  it("keeps an unconfirmed handover visible and ignores other accounts", async () => {
    const row = { id: "inv1", user_id: "owner", title: "School books", handed: false };
    mock.invisible.mockResolvedValue([row, { ...row, user_id: "other", title: "Private task" }]);
    render(<PlannerEliteShell />);
    const handover = await screen.findByRole("button", { name: "Mark handed over" }, { timeout: 5000 });
    expect(screen.queryByText("Private task")).not.toBeInTheDocument();
    mock.invisible.mockResolvedValue([row]);
    mock.invisibleUpdate.mockResolvedValue({ id: "inv1" });
    fireEvent.click(handover);
    expect(await screen.findByText(/We couldn’t confirm/)).toBeVisible();
    expect(handover).toBeEnabled();
    expect(screen.queryByText("Marked as handed over")).not.toBeInTheDocument();
  });

  it("keeps all admin rows and retries an offline list without inventing an empty state", async () => {
    mock.admin.mockRejectedValueOnce(new Error("offline"));
    render(<PlannerEliteShell />);
    const fail = await screen.findByText(/Couldn’t load life admin/);
    expect(screen.queryByText("Add a renewal, form or errand.")).not.toBeInTheDocument();
    mock.admin.mockResolvedValue(Array.from({ length: 6 }, (_, i) => ({ id: "task" + i, user_id: "owner", title: "Admin " + i })));
    fireEvent.click(within(fail).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Admin 5")).toBeVisible();
  });

  it("uses the selected date’s check-in when a wearable only has readiness", async () => {
    mock.wearable.mockResolvedValue([{ date: today, user_id: "owner", id: "watch", readiness_score: 72 }]);
    mock.checkin.mockResolvedValue([{ date: today, user_id: "owner", id: "sleep", sleep_hours: 7.5 }]);
    render(<PlannerEliteShell />);
    expect(await screen.findByText("7.5h")).toBeVisible();
    expect(screen.getByText("Sleep · Check-in")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Next day" }));
    await waitFor(() => expect(screen.queryByText("7.5h")).not.toBeInTheDocument());
    expect(await screen.findByText(/No recovery data for this day/)).toBeVisible();
  });


  it("refreshes the selected day once after its owner’s offline check-in is confirmed", async () => {
    render(<PlannerEliteShell />);
    await screen.findByText(/No recovery data for this day/);
    const before = mock.checkin.mock.calls.length;
    mock.checkin.mockResolvedValue([{ date: today, user_id: "owner", id: "sleep", sleep_hours: 6.5 }]);
    const notify = (ownerId, entities) => window.dispatchEvent(new CustomEvent("femwell:offline-confirmed", {
      detail: { ownerId, entities },
    }));
    notify("other", ["DailyCheckins"]);
    notify("owner", ["SymptomLogs"]);
    notify("owner", ["DailyCheckins"]);
    notify("owner", ["DailyCheckins"]);
    expect(await screen.findByText("6.5h")).toBeVisible();
    expect(mock.checkin).toHaveBeenCalledTimes(before + 1);
  });

  it("keeps an unsaved intention editable and preserves its other notes on retry", async () => {
    const original = { ...block, notes: "intent;dom:self;keep this" };
    mock.blocks.mockResolvedValue([original]);
    mock.update.mockRejectedValueOnce(new Error("offline"));
    render(<PlannerEliteShell />);
    const opener = await screen.findByRole("button", { name: /Self.*Read Pride and Prejudice/ }, { timeout: 5000 });
    fireEvent.click(opener);
    const sheet = screen.getByRole("dialog", { name: "An intention" });
    const input = within(sheet).getByRole("textbox", { name: "The intention" });
    fireEvent.change(input, { target: { value: "Take a pause" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Rest" }));
    fireEvent.click(within(sheet).getByRole("button", { name: "Set this intention" }));
    expect(await within(sheet).findByRole("alert")).toHaveTextContent("couldn’t confirm");
    expect(input).toHaveValue("Take a pause");
    fireEvent.click(within(sheet).getByRole("button", { name: "Set this intention" }));
    expect(await screen.findByText("Take a pause")).toBeVisible();
    expect(mock.update).toHaveBeenLastCalledWith("block", expect.objectContaining({
      title: "Take a pause", notes: "intent;dom:rest;keep this",
    }));
  });

  it("does not celebrate an anchor toggle until the same owned log reads back", async () => {
    const log = { user_id: "owner", id: "log", date: today, habit_type: "anchor_move_5", completed: false };
    mock.anchors.mockResolvedValue([log]);
    mock.anchorUpdate.mockResolvedValue({ id: "log" });
    render(<PlannerEliteShell />);
    const control = (await screen.findAllByRole("button", { name: "Move 5 minutes" }, { timeout: 5000 }))[0];
    fireEvent.click(control);
    await waitFor(() => expect(mock.anchorUpdate).toHaveBeenCalledWith("log", expect.objectContaining({ completed: true })));
    await waitFor(() => expect(control).toBeEnabled());
    expect(control).toHaveAttribute("aria-pressed", "false");
    mock.anchorUpdate.mockImplementation(async () => mock.anchors.mockResolvedValue([{ ...log, completed: true }]));
    fireEvent.click(control);
    await waitFor(() => expect(control).toHaveAttribute("aria-pressed", "true"));
  });
});

describe("Planner actual edit and failure lifecycle",()=>{
  it("reconciles an ambiguous create without issuing a second POST",async()=>{
    const pending=new Map();
    const payload={...block,created_at:"2026-12-24T10:00:00.000Z"};
    mock.create.mockRejectedValueOnce(new Error("Connection lost"));
    await expect(createPlannerRow(payload,pending,()=>true)).rejects.toThrow("Connection lost");
    mock.blocks.mockResolvedValue([payload]);
    await expect(createPlannerRow({...payload,created_at:"2026-12-24T10:00:10.000Z"},pending,()=>true)).resolves.toEqual(payload);
    expect(mock.create).toHaveBeenCalledTimes(1);
  });
  it("updates both time fields for a legacy row when changing its hour",async()=>{
    mock.blocks.mockResolvedValue([{...block,start_time:"09:45"}]);
    render(<PlannerEliteShell/>);
    fireEvent.click(await screen.findByRole("button",{name:/Read Pride and Prejudice.*Task/},{timeout:5000}));
    fireEvent.change(screen.getByRole("combobox",{name:"When"}),{target:{value:"18"}});
    fireEvent.click(screen.getByRole("button",{name:"Save",exact:true}));
    await waitFor(()=>expect(mock.update).toHaveBeenCalledWith("block",expect.objectContaining({time:"18:00",start_time:"18:00"})));
  });
  it("reviews only the task chosen from an overloaded day and never deletes on opening",async()=>{
    mock.profiles.mockResolvedValue([{id:"profile",user_id:"owner",last_period_start_date:today}]);
    mock.blocks.mockResolvedValue(Array.from({length:7},(_,i)=>({...block,id:"block"+i,title:"Task "+i})));
    render(<PlannerEliteShell/>);
    fireEvent.click(await screen.findByRole("button",{name:"Ease this day's load"},{timeout:5000}));
    const chooser=screen.getByRole("dialog",{name:"Ease your load"});
    expect(within(chooser).getAllByRole("button",{name:/Task \d/})).toHaveLength(7);
    fireEvent.click(within(chooser).getByRole("button",{name:/Task 3/}));
    expect(screen.getByDisplayValue("Task 3")).toBeVisible();
    expect(mock.remove).not.toHaveBeenCalled();
    expect(mock.update).not.toHaveBeenCalled();
  });
  it("loads one owned day, covers 24 hours and avoids an invented cycle",async()=>{
    render(<PlannerEliteShell/>);
    await screen.findAllByText(/Read Pride and Prejudice/,{}, {timeout:5000});
    expect(mock.blocks).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Follicular · Day 1/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/Cycle not logged/).length).toBeGreaterThan(0);
    expect(document.querySelector('[data-planner-hour="0"]')).toBeInTheDocument();
    expect(document.querySelector('[data-planner-hour="23"]')).toBeInTheDocument();
    expect(document.querySelectorAll("[data-planner-hour]")).toHaveLength(23);
  });
  it("keeps an edit open if the response is successful but the saved block is unchanged",async()=>{
    mock.update.mockResolvedValue({id:"block"});
    render(<PlannerEliteShell/>);
    fireEvent.click(await screen.findByRole("button",{name:/Read Pride and Prejudice.*Task/}));
    fireEvent.change(await screen.findByDisplayValue(block.title),{target:{value:"New title"}});
    fireEvent.click(screen.getByRole("button",{name:"Save",exact:true}));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your draft is still here.");
    expect(screen.getByDisplayValue("New title")).toBeVisible();
  });
  it.each([5,7])("opens and saves an exact joy at its stored %i minutes and precise time",async minutes=>{
    const joy={...block,title:"Let the kettle win",time:"19:10",source:"lifestyle",ref:"joy:quiet-kettle",notes:`d:${minutes};A small pause`,category:"wellbeing"};
    mock.blocks.mockResolvedValue([joy]);render(<PlannerEliteShell/>);
    const source=await screen.findByRole("link",{name:"Open this small joy: Let the kettle win"});
    expect(source).toHaveAttribute("href","/Lifestyle?direction=petal-press&section=good&joy=quiet-kettle");
    await waitFor(()=>expect(screen.queryAllByText("Opening this day…")).toHaveLength(0));
    fireEvent.click(await screen.findByRole("button",{name:/Let the kettle win.*Task/}));
    const title=await screen.findByDisplayValue(joy.title);const fieldset=title.closest("fieldset");
    const selects=within(fieldset).getAllByRole("combobox");
    expect(selects[0]).toHaveValue("19");expect(selects[0]).toHaveDisplayValue("7:10pm");
    expect(selects[1]).toHaveValue(String(minutes));expect(within(selects[1]).getByRole("option",{name:`${minutes} min`,exact:true})).toHaveValue(String(minutes));
    expect(screen.getByRole("link",{name:"Open this small joy",exact:true})).toHaveAttribute("href","/Lifestyle?direction=petal-press&section=good&joy=quiet-kettle");
    fireEvent.change(title,{target:{value:"Tea, then the world"}});fireEvent.click(screen.getByRole("button",{name:"Save",exact:true}));
    await waitFor(()=>expect(mock.update).toHaveBeenCalledWith("block",expect.objectContaining({title:"Tea, then the world",time:"19:10",notes:`t:task;d:${minutes};A small pause`,source:"lifestyle",ref:"joy:quiet-kettle",category:"wellbeing",repeat:"weekly",is_completed:false})));
    await waitFor(()=>expect(screen.queryByDisplayValue("Tea, then the world")).not.toBeInTheDocument());
    expect(screen.getByRole("link",{name:"Open this small joy: Tea, then the world"})).toHaveAttribute("href","/Lifestyle?direction=petal-press&section=good&joy=quiet-kettle");
  },15000);
  it("retains a failed edit draft and retries without losing precise time, notes or source metadata", async () => {
    mock.update.mockRejectedValueOnce(new Error("offline"));
    const { container } = render(<PlannerEliteShell />);
    await screen.findAllByText(block.title, {}, { timeout: 5000 });
    const editor = [...container.querySelectorAll("button")]
      .find(button => button.textContent.includes(block.title) && button.textContent.includes("Task"));
    expect(editor).toBeDefined();
    fireEvent.click(editor);
    const sheet = screen.getByRole("dialog", { name: "Edit" });
    const title = within(sheet).getByDisplayValue(block.title);
    fireEvent.change(title, { target: { value: "One more chapter, please" } });
    fireEvent.change(within(sheet).getByRole("combobox", { name: "How long" }), { target: { value: "60" } });
    const save = within(sheet).getByRole("button", { name: "Save", exact: true });
    await act(async () => { fireEvent.click(save); });
    expect(within(sheet).getByRole("alert")).toHaveTextContent("Your draft is still here.");
    expect(title).toHaveValue("One more chapter, please");
    const expected = expect.objectContaining({
      title: "One more chapter, please", time: "09:45", notes: "t:task;d:60;reading note:chapter 4",
      source: "books", ref: "gutenberg:1342", category: "reading", repeat: "weekly", is_completed: false,
    });
    expect(mock.update).toHaveBeenLastCalledWith("block", expected);

    let finish;
    const acknowledgment = new Promise(resolve => { finish = resolve; });
    mock.update.mockReturnValueOnce(acknowledgment);
    await act(async () => { fireEvent.click(save); });
    expect(title).toBeDisabled();
    expect(save).toBeDisabled();
    expect(save).toHaveTextContent("Saving…");
    expect(within(sheet).getByRole("link", { name: "Open this book", exact: true })).toHaveAttribute("aria-disabled", "true");
    expect(mock.update).toHaveBeenCalledTimes(2);
    const saved = { ...block, ...mock.update.mock.calls.at(-1)[1] };
    mock.blocks.mockResolvedValue([saved]);
    await act(async () => { finish(saved); });
    expect(sheet).not.toBeInTheDocument();
    expect(mock.update).toHaveBeenLastCalledWith("block", expected);
    expect(editor).toHaveTextContent(saved.title);
    expect(container.querySelector('a[href="/BookReader?gutenberg_id=1342"]')).toHaveAccessibleName(
      "Open this book: One more chapter, please",
    );
  }, 15000);
  it("keeps a block and its exact source available after removal fails",async()=>{
    mock.remove.mockRejectedValue(new Error("offline"));render(<PlannerEliteShell/>);
    await screen.findByRole("button",{name:/Read Pride and Prejudice.*Task/});
    await waitFor(()=>expect(screen.queryAllByText("Opening this day…")).toHaveLength(0));
    fireEvent.click(screen.getByRole("button",{name:/Read Pride and Prejudice.*Task/}));
    await screen.findByDisplayValue(block.title);fireEvent.click(screen.getByRole("button",{name:"Remove",exact:true}));
    expect(await screen.findByRole("alert")).toHaveTextContent("That block couldn’t be removed.");expect(screen.getByDisplayValue(block.title)).toBeVisible();
    expect(screen.getByRole("link",{name:"Open this book",exact:true})).toHaveAttribute("href","/BookReader?gutenberg_id=1342");
  });
  it("does not show another owner's returned block",async()=>{
    mock.blocks.mockResolvedValue([block,{...block,id:"foreign",user_id:"other",title:"A foreign private block"}]);render(<PlannerEliteShell/>);
    await screen.findAllByRole("button",{name:/Read Pride and Prejudice/});expect(screen.queryByText("A foreign private block")).not.toBeInTheDocument();
  });
  it("reports a failed agenda read without pretending the day is empty, and retries",async()=>{
    mock.blocks.mockRejectedValue(new Error("offline"));render(<PlannerEliteShell/>);
    const alert=await screen.findByText(/Your blocks couldn’t load/);
    expect(screen.queryByText(/Nothing planned yet/)).not.toBeInTheDocument();
    mock.blocks.mockResolvedValue([block]);fireEvent.click(within(alert).getByRole("button",{name:"Try again"}));
    await screen.findAllByRole("button",{name:/Read Pride and Prejudice/});expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
