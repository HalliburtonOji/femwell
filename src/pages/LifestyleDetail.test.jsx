import React from 'react';
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {beforeEach, afterEach, describe, it, expect, vi} from 'vitest';
import {MemoryRouter, useLocation, useNavigate} from 'react-router-dom';
import LifestyleDetail from './LifestyleDetail';
import { AccountResumeOwner } from '@/components/common/AccountResume';
import {continuePositions} from '@/components/lifestyle-elite/finishLifestyle';

const api=vi.hoisted(()=>({items:vi.fn(),expand:vi.fn(),me:vi.fn(),profiles:vi.fn(),update:vi.fn(),create:vi.fn(),physical:vi.fn(),remove:vi.fn()}));
vi.mock('@/api/base44Client',()=>({base44:{auth:{me:api.me},functions:{invoke:api.expand},entities:{LifestyleItems:{filter:api.items},UserProfile:{filter:api.profiles,update:api.update,create:api.create},SavedItems:{filter:api.physical,delete:api.remove}}}}));
vi.mock('@/components/common/ContentActionBar',()=>({default:()=> <div>Journal, Community and Jess tools</div>}));
vi.mock('@/components/share/ShareButton',()=>({default:()=> <button>Share this read</button>}));
const article={id:'article',title:'A proper reading',provider:'FEMWELL_AI',status:'PUBLISHED',category:'Culture',lede:`First paragraph. ${'Actual source words. '.repeat(20)}\n\n## A heading\nThe second paragraph stays separate.\n\nThird paragraph &amp; its full ending.`};
const reviewedEdition = {
  ...article, provider: "FEMWELL_EDITORIAL", source_id: "culture-archive", editor_name: "Editor",
  rights_basis: "Original prose", published_at: "2025-01-01", editorial_reviewed_at: "2025-01-01",
  rights_confirmed_at: "2025-01-01", tags: ["News"], editorial_source_checked_at: "2025-01-01",
};
const open=()=>render(<MemoryRouter initialEntries={['/LifestyleDetail?id=article']}><LifestyleDetail/></MemoryRouter>);
beforeEach(()=>{window.history.replaceState({},'', '/LifestyleDetail?id=article');localStorage.clear();api.items.mockImplementation(async q=>q.id ? [article] : []);api.expand.mockResolvedValue({data:{body:article.lede}});vi.spyOn(window,'scrollTo').mockImplementation(()=>{});Object.defineProperty(window,'scrollY',{configurable:true,value:0});});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
beforeEach(()=>{vi.clearAllMocks();api.me.mockResolvedValue({id:'reader'});api.profiles.mockResolvedValue([]);api.physical.mockResolvedValue([]);api.update.mockImplementation(async(id,fields)=>({id,user_id:'reader',...fields}));api.create.mockImplementation(async fields=>({id:'new-profile',...fields}));api.remove.mockResolvedValue({});});

const owned=(extra={})=>({id:'profile',user_id:'reader',saved_item_ids:[],liked_item_ids:[],...extra});
const keep={id:'keep',user_id:'reader',item_type:'LIFESTYLE',item_id:'article'};
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
function savedEvents(){const events=[];const listen=event=>events.push(event.detail);window.addEventListener('fw_sky_lesson_saved',listen);return {events,stop:()=>window.removeEventListener('fw_sky_lesson_saved',listen)};}
async function ready(label='Keep this find'){await screen.findByRole('heading',{name:article.title});await waitFor(()=>expect(screen.getByRole('button',{name:label})).toBeEnabled());}

describe('owned keeps and likes authority',()=>{
  it.each([
    ['profiles', [owned({ confirmed: false })]],
    ['physical', Object.assign([], { status: 'partial' })],
    ['profiles', [owned({ saved_item_ids: Object.assign([], { partialFailure: true }) })]],
  ])('blocks a keep on an explicitly incomplete %s read', async (source, rows) => {
    api[source].mockResolvedValue(rows);
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t load');
    expect(screen.getByRole('button', { name: 'Keep this find' })).toBeDisabled();
    expect(api.update).not.toHaveBeenCalled();
    expect(api.create).not.toHaveBeenCalled();
  });

  it.each([{ saved: false }, { confirmed: false }, { status: 'failed' }])('withholds keep events on a flagged write %o', async flags => {
    const channel = savedEvents();
    api.profiles.mockResolvedValue([owned()]);
    api.update.mockResolvedValueOnce(owned({ saved_item_ids: ['article'], ...flags }));
    open();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Keep this find' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t confirm');
    expect(channel.events).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Retry keeps and likes' }));
    await ready('Remove from keeps');
    expect(channel.events).toHaveLength(1);
    channel.stop();
  });

  it('withholds a sparse write when its exact readback is unconfirmed', async () => {
    api.profiles.mockResolvedValue([owned()]);
    api.update.mockImplementationOnce(async () => {
      api.profiles.mockResolvedValue([owned({ saved_item_ids: ['article'], confirmed: false })]);
      return { id: 'profile' };
    });
    open();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Keep this find' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t confirm');
    expect(screen.queryByRole('button', { name: 'Remove from keeps' })).toBeNull();
  });

  it('labels a generated published reading as an unchecked archive without hiding its full ending or keep',async()=>{
    api.items.mockImplementation(async q=>q.id?[{...article,source_name:'FemWell Editorial',author_name:'FemWell Editorial'}]:[]);
    open();await ready();
    expect(screen.getByText('Generated archive · editorial check pending')).toBeVisible();
    expect(screen.getByText('Third paragraph & its full ending.')).toBeVisible();
    expect(screen.getByRole('button',{name:'Keep this find'})).toBeEnabled();
  });
  it('publishes only the acknowledged complete keep array and identity to existing mounted consumers',async()=>{
    const channel=savedEvents();api.profiles.mockResolvedValue([owned({saved_item_ids:['older'],private_note:'never publish this'})]);
    const pending=deferred();api.update.mockReturnValue(pending.promise);open();await ready();fireEvent.click(screen.getByRole('button',{name:'Keep this find'}));await waitFor(()=>expect(api.update).toHaveBeenCalledTimes(1));expect(channel.events).toEqual([]);
    await act(async()=>pending.resolve(owned({saved_item_ids:['older','article'],private_note:'never publish this'})));
    expect(channel.events).toEqual([{ownerId:'reader',itemId:'article',profile:{id:'profile',user_id:'reader',saved_item_ids:['older','article']},removedSavedRecordIds:[]}]);channel.stop();
  });
  it('publishes confirmed new-profile identity only after exact partial-ack readback',async()=>{
    const channel=savedEvents();api.create.mockResolvedValue({id:'new-profile'});api.profiles.mockImplementation(async q=>q.id ? [owned({id:'new-profile',saved_item_ids:['article']})] : []);open();await ready();fireEvent.click(screen.getByRole('button',{name:'Keep this find'}));await waitFor(()=>expect(channel.events).toHaveLength(1));expect(channel.events[0].profile).toEqual({id:'new-profile',user_id:'reader',saved_item_ids:['article']});channel.stop();
  });
  it('publishes actual removed physical IDs with confirmed no-profile absence',async()=>{
    const channel=savedEvents();api.physical.mockResolvedValue([keep,{...keep,id:'duplicate'}]);api.remove.mockImplementation(async()=>{api.physical.mockResolvedValue([]);return {};});open();await ready('Remove from keeps');fireEvent.click(screen.getByRole('button',{name:'Remove from keeps'}));await waitFor(()=>expect(channel.events).toHaveLength(1));expect(channel.events[0]).toEqual({ownerId:'reader',itemId:'article',profile:{id:null,user_id:'reader',saved_item_ids:[]},removedSavedRecordIds:['keep','duplicate']});expect(api.create).not.toHaveBeenCalled();channel.stop();
  });
  it('does not publish a keep event for a successful like or failed keep',async()=>{
    const channel=savedEvents();api.profiles.mockResolvedValue([owned()]);open();await ready();fireEvent.click(screen.getByRole('button',{name:'Like this find'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Unlike this find'})).toBeEnabled());expect(channel.events).toEqual([]);api.update.mockRejectedValueOnce(new Error('offline'));fireEvent.click(screen.getByRole('button',{name:'Keep this find'}));await screen.findByRole('alert');expect(channel.events).toEqual([]);channel.stop();
  });
  it('does not publish a late write acknowledgement after the reader unmounts',async()=>{
    const channel=savedEvents();api.profiles.mockResolvedValue([owned()]);const pending=deferred();api.update.mockReturnValue(pending.promise);const view=open();await ready();fireEvent.click(screen.getByRole('button',{name:'Keep this find'}));await waitFor(()=>expect(api.update).toHaveBeenCalledTimes(1));view.unmount();await act(async()=>pending.resolve(owned({saved_item_ids:['article']})));expect(channel.events).toEqual([]);channel.stop();
  });
  it('does not publish successful partial deletion until the complete retry is acknowledged',async()=>{
    const channel=savedEvents();api.profiles.mockResolvedValue([owned({saved_item_ids:['article','older']})]);api.physical.mockResolvedValue([keep]);api.remove.mockImplementation(async()=>{api.physical.mockResolvedValue([]);return {};});api.update.mockRejectedValueOnce(new Error('offline'));open();await ready('Remove from keeps');fireEvent.click(screen.getByRole('button',{name:'Remove from keeps'}));await screen.findByRole('alert');expect(channel.events).toEqual([]);fireEvent.click(screen.getByRole('button',{name:'Retry keeps and likes'}));await waitFor(()=>expect(channel.events).toHaveLength(1));expect(channel.events[0].profile.saved_item_ids).toEqual(['older']);expect(channel.events[0].removedSavedRecordIds).toEqual(['keep']);channel.stop();
  });
  it.each(['profiles','physical'])('does not block prose or guess absence after failed %s read; retry is independent',async kind=>{
    api[kind].mockRejectedValue(new Error('offline'));open();await screen.findByRole('heading',{name:article.title});
    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t load');expect(screen.getByRole('button',{name:'Keep this find'})).toBeDisabled();
    expect(api.create).not.toHaveBeenCalled();api[kind].mockResolvedValue([]);fireEvent.click(screen.getByRole('button',{name:'Retry keeps and likes'}));await ready();
    expect(api.items).toHaveBeenCalledTimes(2);expect(api.expand).not.toHaveBeenCalled();
  });
  it.each([['profiles',null],['profiles',[owned({saved_item_ids:'invalid'})]],['profiles',[{...owned(),user_id:'other'}]],['physical',{}],['physical',[{...keep,item_id:'another'}]]])('rejects malformed/foreign authority %s %#',async(kind,value)=>{
    api[kind].mockResolvedValue(value);open();await screen.findByRole('heading',{name:article.title});await screen.findByRole('alert');expect(api.create).not.toHaveBeenCalled();expect(screen.getByRole('button',{name:'Like this find'})).toBeDisabled();
  });
  it.each([{ confirmed: false }, { saved: false }])("withholds an explicitly failed editorial receipt %o", async flags => {
    api.items.mockResolvedValue([{ ...reviewedEdition, ...flags }]);
    open();
    await screen.findByRole("alert");
    expect(screen.queryByText("Third paragraph & its full ending.")).toBeNull();
    expect(api.expand).not.toHaveBeenCalled();
  });

  it("rejects another account’s article even if the live account changes while the source is loading", async () => {
    api.me.mockResolvedValue({ id: "other" });
    api.items.mockResolvedValue([{ ...reviewedEdition, user_id: "other" }]);
    render(<AccountResumeOwner.Provider value="reader">
      <MemoryRouter initialEntries={["/LifestyleDetail?id=article"]}><LifestyleDetail /></MemoryRouter>
    </AccountResumeOwner.Provider>);
    await screen.findByText("That article isn't here.");
    expect(screen.queryByText("Third paragraph & its full ending.")).toBeNull();
    expect(api.profiles).not.toHaveBeenCalled();
    expect(api.physical).not.toHaveBeenCalled();
  });

  it("opens an owned article only under the same verified shell account", async () => {
    api.items.mockResolvedValue([{ ...reviewedEdition, user_id: "reader" }]);
    render(<AccountResumeOwner.Provider value="reader">
      <MemoryRouter initialEntries={["/LifestyleDetail?id=article"]}><LifestyleDetail /></MemoryRouter>
    </AccountResumeOwner.Provider>);
    await ready();
    expect(screen.getByText("Third paragraph & its full ending.")).toBeVisible();
  });

  it.each(["editorial_reviewed_at", "rights_confirmed_at"])("withholds a direct editorial read without %s", async field => {
    api.items.mockResolvedValue([{ ...reviewedEdition, [field]: null }]);
    open();
    await screen.findByText("That article isn't here.");
    expect(screen.queryByText("Third paragraph & its full ending.")).toBeNull();
    expect(api.expand).not.toHaveBeenCalled();
  });

  it("keeps a reviewed archive edition readable but excludes an unreviewed neighbour", async () => {
    api.items.mockImplementation(async query => query.id ? [reviewedEdition] : [
      { ...reviewedEdition, id: "draft", title: "Unreleased editorial", editorial_reviewed_at: null },
      { ...reviewedEdition, id: "other", title: "Reviewed editorial" },
      { ...article, id: "archived", title: "Older published read" },
    ]);
    open();
    await screen.findByRole("link", { name: /Reviewed editorial/ });
    expect(screen.queryByRole("link", { name: /Unreleased editorial/ })).toBeNull();
    expect(screen.getByText("Third paragraph & its full ending.")).toBeVisible();
  });
  it('keeps controls pending while physical authority is unresolved but shows all prose',async()=>{
    const pending=deferred();api.physical.mockReturnValue(pending.promise);open();await screen.findByRole('heading',{name:article.title});expect(screen.getByRole('button',{name:'Keep this find'})).toBeDisabled();
    expect(screen.getByText('Third paragraph & its full ending.')).toBeVisible();await act(async()=>pending.resolve([keep]));await ready('Remove from keeps');
  });
  it('keeps controls pending during profile lookup without blocking the full article',async()=>{
    const pending=deferred();api.profiles.mockReturnValue(pending.promise);open();await screen.findByRole('heading',{name:article.title});expect(screen.getByRole('button',{name:'Like this find'})).toBeDisabled();expect(screen.getByText('Third paragraph & its full ending.')).toBeVisible();await act(async()=>pending.resolve([owned()]));await ready();
  });
  it('rejects a fresh physical read failure before mutating either authority',async()=>{
    api.profiles.mockResolvedValue([owned()]);open();await ready();api.physical.mockRejectedValueOnce(new Error('offline'));fireEvent.click(screen.getByRole('button',{name:'Keep this find'}));await screen.findByRole('alert');expect(api.update).not.toHaveBeenCalled();expect(api.create).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'Retry keeps and likes'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Remove from keeps'})).toBeEnabled());
  });
  it.each([['Keep this find','saved_item_ids'],['Like this find','liked_item_ids']])('fresh failed profile lookup on %s cannot create and retry preserves latest complete array',async(label,field)=>{
    api.profiles.mockResolvedValue([owned()]);open();await ready();api.profiles.mockRejectedValueOnce(new Error('offline'));fireEvent.click(screen.getByRole('button',{name:label}));await screen.findByRole('alert');
    expect(api.create).not.toHaveBeenCalled();expect(api.update).not.toHaveBeenCalled();api.profiles.mockResolvedValue([owned({[field]:['elsewhere','older']})]);fireEvent.click(screen.getByRole('button',{name:'Retry keeps and likes'}));
    await waitFor(()=>expect(api.update).toHaveBeenCalledWith('profile',{[field]:['elsewhere','older','article']}));expect(api.create).not.toHaveBeenCalled();
  });
  it('creates only after successful empty authority and confirms exact returned fields',async()=>{
    open();await ready();fireEvent.click(screen.getByRole('button',{name:'Keep this find'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Remove from keeps'})).toBeEnabled());expect(api.create).toHaveBeenCalledTimes(1);
  });
  it('prevents removal after account changes before the action',async()=>{
    api.physical.mockImplementation(async q=>[{...keep,user_id:q.user_id,id:q.user_id==='reader' ? 'keep' : 'other-owner-keep'}]);open();await ready('Remove from keeps');api.me.mockResolvedValue({id:'other'});fireEvent.click(screen.getByRole('button',{name:'Remove from keeps'}));await screen.findByRole('alert');expect(api.remove).not.toHaveBeenCalled();expect(api.update).not.toHaveBeenCalled();expect(api.create).not.toHaveBeenCalled();
  });
  it('prevents removal after account changes during authority reads',async()=>{
    api.physical.mockResolvedValue([keep]);open();await ready('Remove from keeps');const pending=deferred();api.profiles.mockReturnValue(pending.promise);fireEvent.click(screen.getByRole('button',{name:'Remove from keeps'}));await act(async()=>{});api.me.mockResolvedValue({id:'other'});await act(async()=>pending.resolve([owned()]));await screen.findByRole('alert');expect(api.remove).not.toHaveBeenCalled();expect(api.update).not.toHaveBeenCalled();
  });
  it('retains removal intent after physical deletion and failed profile update',async()=>{
    api.profiles.mockResolvedValue([owned({saved_item_ids:['article','other-keep']})]);api.physical.mockResolvedValue([keep]);api.remove.mockImplementation(async()=>{api.physical.mockResolvedValue([]);return {};});api.update.mockRejectedValueOnce(new Error('offline'));
    open();await ready('Remove from keeps');fireEvent.click(screen.getByRole('button',{name:'Remove from keeps'}));await screen.findByRole('alert');expect(api.create).not.toHaveBeenCalled();expect(screen.getByRole('button',{name:'Remove from keeps'})).toBeEnabled();
    fireEvent.click(screen.getByRole('button',{name:'Retry keeps and likes'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Keep this find'})).toBeEnabled());expect(api.remove).toHaveBeenCalledTimes(1);expect(api.update).toHaveBeenLastCalledWith('profile',{saved_item_ids:['other-keep']});
  });
  it('removes a physical-only keep without creating an empty profile',async()=>{
    api.physical.mockResolvedValue([keep]);api.remove.mockImplementation(async()=>{api.physical.mockResolvedValue([]);return {};});open();await ready('Remove from keeps');fireEvent.click(screen.getByRole('button',{name:'Remove from keeps'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Keep this find'})).toBeEnabled());expect(api.create).not.toHaveBeenCalled();
  });
  it('retains unremoved duplicate physical rows for retry, never writes profile after failed deletion',async()=>{
    api.profiles.mockResolvedValue([owned({saved_item_ids:['article','other']})]);let rows=[keep,{...keep,id:'second'}];api.physical.mockImplementation(async()=>rows);api.remove.mockImplementation(async id=>{if(id==='second')throw new Error('offline');rows=rows.filter(row=>row.id!==id);});open();await ready('Remove from keeps');fireEvent.click(screen.getByRole('button',{name:'Remove from keeps'}));await screen.findByRole('alert');expect(api.update).not.toHaveBeenCalled();api.remove.mockImplementation(async id=>{rows=rows.filter(row=>row.id!==id);});fireEvent.click(screen.getByRole('button',{name:'Retry keeps and likes'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Keep this find'})).toBeEnabled());expect(api.remove.mock.calls.map(args=>args[0])).toEqual(['keep','second','second']);
  });
  it('coalesces repeated taps and stops after unmount during authority lookup',async()=>{
    api.profiles.mockResolvedValue([owned()]);const view=open();await ready();const pending=deferred();api.profiles.mockReturnValue(pending.promise);fireEvent.click(screen.getByRole('button',{name:'Keep this find'}));fireEvent.click(screen.getByRole('button',{name:'Keep this find'}));await act(async()=>{});expect(api.profiles).toHaveBeenCalledTimes(2);view.unmount();await act(async()=>pending.resolve([owned()]));expect(api.update).not.toHaveBeenCalled();expect(api.create).not.toHaveBeenCalled();
  });
  it.each([{id:'wrong',user_id:'reader',saved_item_ids:['article']},{id:'profile',user_id:'other',saved_item_ids:['article']},{id:'profile',user_id:'reader',saved_item_ids:[]}])('does not accept mismatched acknowledgement %j',async ack=>{
    api.profiles.mockResolvedValue([owned()]);api.update.mockResolvedValue(ack);open();await ready();fireEvent.click(screen.getByRole('button',{name:'Keep this find'}));await screen.findByRole('alert');expect(screen.getByRole('button',{name:'Keep this find'})).toBeEnabled();
  });
  it("does not accept a mixed-owner readback after an incomplete write", async () => {
    const target = owned({ saved_item_ids: ["article"] });
    api.profiles.mockImplementation(async query => query.id ? [target, { ...target, user_id: "other" }] : [owned()]);
    api.update.mockResolvedValue({ id: "profile" });
    open();
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Keep this find" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("confirm");
    expect(screen.getByRole("button", { name: "Keep this find" })).toBeEnabled();
  });
  it("stops before the profile update when a physical removal explicitly fails", async () => {
    api.profiles.mockResolvedValue([owned({ saved_item_ids: ["article"] })]);
    api.physical.mockResolvedValue([keep]);
    api.remove.mockResolvedValue({ failed: true });
    open();
    await ready("Remove from keeps");
    fireEvent.click(screen.getByRole("button", { name: "Remove from keeps" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("confirm");
    expect(api.update).not.toHaveBeenCalled();
  });
  it('accepts partial acknowledgement only after exact owned read-back',async()=>{
    api.profiles.mockImplementation(async q=>q.id ? [owned({saved_item_ids:['article']})] : [owned()]);api.update.mockResolvedValue({id:'profile'});open();await ready();fireEvent.click(screen.getByRole('button',{name:'Keep this find'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Remove from keeps'})).toBeEnabled());expect(api.profiles).toHaveBeenCalledWith({user_id:'reader',id:'profile'});
  });
  it('selects the canonical owned profile beyond the first page and preserves its complete array',async()=>{
    const first=Array.from({length:100},(_,i)=>owned({id:`empty-${i}`}));const rich=owned({id:'canonical',last_period_start_date:'2026-10-01',saved_item_ids:['older','another-device']});
    api.profiles.mockImplementation(async(_q,_order,_limit,skip)=>skip===100 ? [rich] : first);open();await ready();fireEvent.click(screen.getByRole('button',{name:'Keep this find'}));await waitFor(()=>expect(screen.getByRole('button',{name:'Remove from keeps'})).toBeEnabled());expect(api.update).toHaveBeenCalledWith('canonical',{saved_item_ids:['older','another-device','article']});expect(api.create).not.toHaveBeenCalled();
  });
  it('withholds success when the owner changes while the write acknowledgement is pending',async()=>{
    const channel=savedEvents();api.profiles.mockResolvedValue([owned()]);const pending=deferred();api.update.mockReturnValue(pending.promise);open();await ready();fireEvent.click(screen.getByRole('button',{name:'Keep this find'}));await waitFor(()=>expect(api.update).toHaveBeenCalledTimes(1));api.me.mockResolvedValue({id:'other'});await act(async()=>pending.resolve(owned({saved_item_ids:['article']})));await screen.findByRole('alert');expect(screen.getByRole('button',{name:'Keep this find'})).toBeDisabled();expect(channel.events).toEqual([]);channel.stop();
    api.profiles.mockResolvedValue([{...owned(),user_id:'other'}]);
    fireEvent.click(screen.getByRole('button',{name:'Try account again'}));
    await ready();
    expect(api.update).toHaveBeenCalledTimes(1);
  });
  it('blocks profile write when owner changes after a physical deletion',async()=>{
    api.physical.mockResolvedValue([keep]);api.profiles.mockResolvedValue([owned({saved_item_ids:['article']})]);api.remove.mockImplementation(async()=>{api.me.mockResolvedValue({id:'other'});return {};});open();await ready('Remove from keeps');fireEvent.click(screen.getByRole('button',{name:'Remove from keeps'}));await screen.findByRole('alert');expect(api.update).not.toHaveBeenCalled();
  });
  it('ignores late item completion after navigation and leaves the new item usable',async()=>{
    const channel=savedEvents();
    function Harness(){const navigate=useNavigate();return <><button onClick={()=>navigate('/LifestyleDetail?id=next')}>Next source</button><LifestyleDetail/></>;}
    api.items.mockImplementation(async q=>q.id ? [{...article,id:q.id}] : []);api.profiles.mockResolvedValue([owned()]);const pending=deferred();api.update.mockReturnValueOnce(pending.promise);
    render(<MemoryRouter initialEntries={['/LifestyleDetail?id=article']}><Harness/></MemoryRouter>);await ready();fireEvent.click(screen.getByRole('button',{name:'Keep this find'}));await waitFor(()=>expect(api.update).toHaveBeenCalledTimes(1));fireEvent.click(screen.getByRole('button',{name:'Next source'}));await ready();await act(async()=>pending.resolve(owned({saved_item_ids:['article']})));expect(screen.getByRole('button',{name:'Keep this find'})).toBeEnabled();expect(screen.queryByRole('alert')).not.toBeInTheDocument();expect(channel.events).toEqual([]);channel.stop();
  });
});

describe('complete article and last-place recovery',()=>{
  it("keeps the stored short opening visible and generates only on a deliberate tap", async () => {
    const opening = "An opening already saved.";
    api.items.mockImplementation(async q => q.id ? [{ ...article, lede: opening }] : []);
    api.profiles.mockResolvedValue([owned({ consent_ai_processing: true })]);
    api.expand.mockRejectedValueOnce(new Error("offline"));
    open();
    await ready();
    expect(api.expand).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Generate full reading" }));
    const retry = await screen.findByRole("button", { name: "Retry full reading" });
    expect(document.querySelector(".fw-body-p")).toHaveTextContent(opening);
    fireEvent.click(retry);
    await screen.findByText("Third paragraph & its full ending.");
    expect(api.expand).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "Generate full reading" })).toBeNull();
  });
  it("keeps the short reading available and never generates additional text without AI consent", async () => {
    api.items.mockImplementation(async query => query.id ? [{ ...article, lede: "An opening line." }] : []);
    api.profiles.mockResolvedValue([owned({ consent_ai_processing: false })]);
    open();
    const generate = await screen.findByRole("button", { name: "Generate full reading" });
    await waitFor(() => expect(generate).toBeEnabled());
    fireEvent.click(generate);
    expect(await screen.findByText(/Enable AI insights/)).toBeVisible();
    expect(document.querySelector(".fw-body-p")).toHaveTextContent("An opening line.");
    expect(api.expand).not.toHaveBeenCalled();
  });
  it("loads only a trusted video after a tap and ignores unrelated error messages", async () => {
    api.items.mockImplementation(async q => q.id ? [{
      ...article, media_type: "VIDEO", provider: "YOUTUBE", video_id: "abcdefghijk",
      embed_url: "https://untrusted.example/embed/abcdefghijk", author_url: "javascript:alert(1)",
    }] : []);
    const { container } = open();
    const video = await screen.findByRole("button", { name: "Load video" });
    expect(container.querySelector("iframe")).toBeNull();
    expect(screen.queryByRole("link", { name: "Channel" })).toBeNull();
    fireEvent.click(video);
    const frame = container.querySelector("iframe");
    expect(frame.src).toMatch(/^https:\/\/www.youtube-nocookie.com\/embed\/abcdefghijk\?/);
    const data = { event: "onError", info: 153 };
    const origin = "https://www.youtube-nocookie.com";
    act(() => window.dispatchEvent(new MessageEvent("message", { data, origin })));
    expect(frame).toBeInTheDocument();
    act(() => window.dispatchEvent(new MessageEvent("message", { data, origin, source: frame.contentWindow })));
    expect(screen.getByRole("link", { name: "Watch at source" })).toHaveAttribute("href", "https://www.youtube.com/watch?v=abcdefghijk");
  });
  it.each([
    { status: "HIDDEN" },
    { status: "NEEDS_REVIEW" },
    { provider: "FEMWELL_FICTION_PERSONAL", tags: ["user:other"] },
  ])("does not show restricted source data %j", async fields => {
    api.items.mockResolvedValue([{ ...article, ...fields }]);
    open();
    await screen.findByText("That article isn't here.");
    expect(screen.queryByRole("heading", { name: article.title })).toBeNull();
    expect(api.profiles).not.toHaveBeenCalled();
    expect(api.expand).not.toHaveBeenCalled();
  });
  it("rejects a mismatched item response and retries without writing any account data", async () => {
    api.items.mockResolvedValueOnce([{ ...article, id: "different" }]);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Retry article" }));
    await ready();
    expect(api.create).not.toHaveBeenCalled();
  });
  it("hands off a fiction edition to its reader with the original return context", async () => {
    api.items.mockResolvedValue([{ ...article, content_type: "FICTION", chapters_json: [{ body: "Full prose." }] }]);
    window.history.replaceState({ idx: 1 }, "", "/LifestyleDetail?id=article&via=saved&saved_tab=CONTENT");
    function Route() {
      const location = useLocation();
      return location.pathname === "/LifestyleDetail" ? <LifestyleDetail /> : <p>{location.pathname + location.search}</p>;
    }
    render(<MemoryRouter initialEntries={["/LifestyleDetail?id=article&via=saved&saved_tab=CONTENT"]}><Route /></MemoryRouter>);
    expect(await screen.findByText("/FictionReader?id=article&via=saved&saved_tab=CONTENT&return_section=read")).toBeVisible();
    expect(api.expand).not.toHaveBeenCalled();
  });
  it("keeps the reading visible while a delayed profile changes accounts and rejects stale keeps", async () => {
    const pending = deferred();
    api.profiles.mockReturnValue(pending.promise);
    open();
    await screen.findByRole("heading", { name: article.title });
    await waitFor(() => expect(api.profiles).toHaveBeenCalled());
    api.me.mockResolvedValue({ id: "other" });
    await act(async () => pending.resolve([owned({ saved_item_ids: ["article"] })]));
    await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: "Keep this find" })).toBeDisabled();
    expect(api.me).toHaveBeenCalledWith({ fresh: true });
  });
  it("offers a way out while the source is still pending", async () => {
    const pending = deferred();
    api.items.mockReturnValue(pending.promise);
    function Path() {
      const location = useLocation();
      return <output data-testid="path">{location.pathname + location.search}</output>;
    }
    render(<MemoryRouter initialEntries={["/LifestyleDetail?id=article&from=today"]}><Path/><LifestyleDetail/></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    await waitFor(() => expect(screen.getByTestId("path")).toHaveTextContent("/Today"));
  });
  it.each(["editorial_reviewed_at", "rights_confirmed_at"])("withholds a direct editorial read without %s", async field => {
    api.items.mockResolvedValue([{ ...reviewedEdition, [field]: null }]);
    open();
    await screen.findByText("That article isn't here.");
    expect(screen.queryByText("Third paragraph & its full ending.")).toBeNull();
    expect(api.expand).not.toHaveBeenCalled();
  });

  it("keeps a reviewed archive edition readable but excludes an unreviewed neighbour", async () => {
    api.items.mockImplementation(async query => query.id ? [reviewedEdition] : [
      { ...reviewedEdition, id: "draft", title: "Unreleased editorial", editorial_reviewed_at: null },
      { ...reviewedEdition, id: "other", title: "Reviewed editorial" },
      { ...article, id: "archived", title: "Older published read" },
    ]);
    open();
    await screen.findByRole("link", { name: /Reviewed editorial/ });
    expect(screen.queryByRole("link", { name: /Unreleased editorial/ })).toBeNull();
    expect(screen.getByText("Third paragraph & its full ending.")).toBeVisible();
  });
  it('asks for published neighbours and drops non-published rows even if a response includes them',async()=>{
    api.items.mockImplementation(async q=>q.id ? [article] : [
      {...article,id:'review',title:'Unreviewed neighbour',status:'NEEDS_REVIEW'},
      {...article,id:'hidden',title:'Hidden neighbour',status:'HIDDEN'},
      {...article,id:'next',title:'Next published read'},
      {...article,id:'other',title:'Another published read'},
    ]);
    open();await screen.findByRole('link',{name:/Next published read/i});
    expect(api.items).toHaveBeenCalledWith({category:'Culture',status:'PUBLISHED'},'-created_date',7);
    expect(screen.queryByRole('link',{name:/Unreviewed neighbour/i})).not.toBeInTheDocument();
    expect(screen.queryByRole('link',{name:/Hidden neighbour/i})).not.toBeInTheDocument();
  });
  it('opens a blocked video with a real, keyboard-operable source link',async()=>{
    api.items.mockImplementation(async q=>q.id ? [{...article,provider:'YOUTUBE',media_type:'VIDEO',video_id:'dQw4w9WgXcQ',content_url:'https://www.youtube.com/watch?v=dQw4w9WgXcQ',is_embeddable:false}] : []);
    open();const link=await screen.findByRole('link',{name:'Watch at source'});
    expect(link).toHaveAttribute('href','https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(link).toHaveAttribute('target','_blank');
  });
  it('does not offer the published article as its own external source',async()=>{
    api.items.mockImplementation(async q=>q.id ? [{...reviewedEdition,content_url:'https://femwells.com/LifestyleDetail?id=article',source_links:[{label:'Research',url:'https://research.example/paper'}]}] : []);
    open();await ready();
    expect(screen.queryByRole('link',{name:'Read at source'})).not.toBeInTheDocument();
    expect(screen.getByRole('link',{name:'Research'})).toHaveAttribute('href','https://research.example/paper');
  });
  it('does not offer a dead or unsafe blocked-video tap',async()=>{
    api.items.mockImplementation(async q=>q.id ? [{...article,provider:'YOUTUBE',media_type:'VIDEO',video_id:'invalid',content_url:'javascript:alert(1)',is_embeddable:false}] : []);
    open();await screen.findByText('Video unavailable here. The reading is still below.');
    expect(screen.queryByRole('link',{name:'Watch at source'})).not.toBeInTheDocument();
  });
  it('uses a safe native publisher link for an external article',async()=>{
    api.items.mockImplementation(async q=>q.id ? [{...article,provider:'RSS',content_url:'https://publisher.example.test/whole-story'}] : []);
    open();const link=await screen.findByRole('link',{name:'Read at source'});
    expect(link).toHaveAttribute('href','https://publisher.example.test/whole-story');
    expect(link).toHaveAttribute('target','_blank');
  });
  it('opens a saved podcast with its playable episode, full transcript and publisher exit without article expansion',async()=>{
    const podcast={id:'kept-audio',title:'The real episode',provider:'FEMWELL_AI',content_type:'PODCAST',category:'Culture',audio_url:'https://media.example.test/episode.mp3',episode_url:'https://publisher.example.test/episode',transcript:'The complete spoken words, in their own order.',summary:'A short introduction.',source_name:'The publisher'};
    api.items.mockImplementation(async q=>q.id ? [podcast] : []);
    render(<MemoryRouter initialEntries={['/LifestyleDetail?id=kept-audio&appearance=calm&from=lifestyle-main&return_section=yours']}><LifestyleDetail/></MemoryRouter>);
    await screen.findByRole('heading',{name:'The real episode'});
    expect(screen.getByRole('button',{name:'Play'})).toBeVisible();
    expect(screen.getByRole('link',{name:'Open original episode'})).toHaveAttribute('href',podcast.episode_url);
    fireEvent.click(screen.getByRole('button',{name:'Read it instead'}));
    expect(screen.getByText(podcast.transcript)).toBeVisible();
    expect(api.expand).not.toHaveBeenCalled();
  });
  it("returns a legacy episode and the related article to Listen", async () => {
    const podcast = { ...article, id: "episode", media_type: "PODCAST", title: "A real episode",
      audio_url: "https://media.example.test/episode.mp3" };
    const next = { ...article, id: "next", title: "Next read" };
    api.items.mockImplementation(async query => query.id ? [query.id === podcast.id ? podcast : next] : [next, { ...article, id: "other" }]);
    function Path() {
      const location = useLocation();
      return <output data-testid="path">{location.pathname + location.search}</output>;
    }
    render(<MemoryRouter initialEntries={["/LifestyleDetail?id=episode"]}><Path /><LifestyleDetail /></MemoryRouter>);
    const related = await screen.findByRole("link", { name: /Next read/i });
    expect(related).toHaveAttribute("href", "/LifestyleDetail?id=next&appearance=calm&from=lifestyle-main&return_section=listen");
    fireEvent.click(related);
    await screen.findByRole("heading", { name: "Next read" });
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getByTestId("path")).toHaveTextContent("/Lifestyle?section=listen"));
  });
  it('uses the clean reading room for direct article links with no appearance flag',async()=>{
    const {container}=open();await screen.findByRole('heading',{name:article.title});
    expect(container.querySelector('.fw-calm-article')).toBeInTheDocument();
    expect(container.querySelector('.fw-reader-card')).toHaveStyle({backgroundColor:'#fff'});
  });
  it('returns a direct main Yours source to Yours and retains that origin in related reads',async()=>{
    api.items.mockImplementation(async q=>q.id ? [article] : [{...article,id:'next',title:'Next read'},{...article,id:'other',title:'Another read'}]);
    function Path(){const location=useLocation();return <output data-testid="path">{location.pathname+location.search}</output>;}
    render(<MemoryRouter initialEntries={['/LifestyleDetail?id=article&appearance=calm&from=lifestyle-main&return_section=yours']}><Path/><LifestyleDetail/></MemoryRouter>);
    await screen.findByRole('heading',{name:article.title});
    const related=await screen.findByRole('link',{name:/Next read/i});
    expect(related.getAttribute('href')).toBe('/LifestyleDetail?id=next&appearance=calm&from=lifestyle-main&return_section=yours');
    fireEvent.click(screen.getByRole('button',{name:'Back'}));
    await waitFor(()=>expect(screen.getByTestId('path')).toHaveTextContent('/Lifestyle?section=yours'));
  });
  it('returns to the selected Ideas room and topic even after a related read',async()=>{
    api.items.mockImplementation(async q=>q.id ? [{...article,id:q.id}] : [{...article,id:'next',title:'Next read'},{...article,id:'other',title:'Another read'}]);
    function Path(){const location=useLocation();return <output data-testid="path">{location.pathname+location.search}</output>;}
    const origin='from=ideas-good&room=Delight&topic=surprise';
    render(<MemoryRouter initialEntries={['/LifestyleDetail?id=article&'+origin]}><Path/><LifestyleDetail/></MemoryRouter>);
    const related=await screen.findByRole('link',{name:/Next read/i});
    expect(related).toHaveAttribute('href','/LifestyleDetail?id=next&appearance=calm&'+origin);
    fireEvent.click(related);
    await waitFor(()=>expect(screen.getByTestId('path')).toHaveTextContent('id=next'));
    fireEvent.click(await screen.findByRole('button',{name:'Back'}));
    await waitFor(()=>expect(screen.getByTestId('path')).toHaveTextContent('/CalmLifestyleDemo?section=good&room=Delight&topic=surprise'));
  });
  it('returns a Today episode and its related read to Today',async()=>{
    api.items.mockImplementation(async q=>q.id ? [{...article,id:q.id,title:q.id==='next'?'Next read':article.title}] : [{...article,id:'next',title:'Next read'},{...article,id:'other',title:'Another read'}]);
    function Path(){const location=useLocation();return <output data-testid="path">{location.pathname+location.search}</output>;}
    render(<MemoryRouter initialEntries={['/LifestyleDetail?id=article&from=today']}><Path/><LifestyleDetail/></MemoryRouter>);
    await screen.findByRole('heading',{name:article.title});
    const related=await screen.findByRole('link',{name:/Next read/i});
    expect(related).toHaveAttribute('href','/LifestyleDetail?id=next&appearance=calm&from=today');
    fireEvent.click(screen.getByRole('button',{name:'Back'}));
    await waitFor(()=>expect(screen.getByTestId('path')).toHaveTextContent('/Today'));
  });
  it("pops to the original Saved entry across related reads without duplicating it", async () => {
    api.items.mockImplementation(async q => q.id ? [{ ...article, id: q.id, title: q.id === "next" ? "Next read" : article.title }]
      : [{ ...article, id: "next", title: "Next read" }, { ...article, id: "other", title: "Another read" }]);
    function History() {
      const location = useLocation();
      const navigate = useNavigate();
      return <><output data-testid="path">{location.pathname + location.search}</output>
        <button onClick={() => navigate(-1)}>Browser back</button>
        {location.pathname === "/LifestyleDetail" && <LifestyleDetail />}</>;
    }
    const saved = "/Saved?tab=LIFESTYLE&from=lifestyle-main";
    const source = {
      pathname: "/LifestyleDetail",
      search: "?id=article&appearance=calm&from=lifestyle-main&via=saved&saved_tab=LIFESTYLE",
      state: { lifestyleSource: "/Saved" },
    };
    render(<MemoryRouter initialEntries={["/Lifestyle?section=yours", saved, source]}><History /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("link", { name: /Next read/i }));
    await screen.findByRole("heading", { name: "Next read" });
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.getByTestId("path")).toHaveTextContent(saved));
    fireEvent.click(screen.getByRole("button", { name: "Browser back" }));
    expect(screen.getByTestId("path")).toHaveTextContent("/Lifestyle?section=yours");
  });
  it('returns a Saved article and related read to the exact Saved tab',async()=>{
    api.items.mockImplementation(async q=>q.id ? [{...article,id:q.id,title:q.id==='next'?'Next read':article.title}] : [{...article,id:'next',title:'Next read'},{...article,id:'other',title:'Another read'}]);
    function Path(){const location=useLocation();return <output data-testid="path">{location.pathname+location.search}</output>;}
    render(<MemoryRouter initialEntries={['/LifestyleDetail?id=article&appearance=calm&from=lifestyle-main&via=saved&saved_tab=LIFESTYLE']}><Path/><LifestyleDetail/></MemoryRouter>);
    await screen.findByRole('heading',{name:article.title});
    const related=await screen.findByRole('link',{name:/Next read/i});
    expect(related.getAttribute('href')).toBe('/LifestyleDetail?id=next&appearance=calm&from=lifestyle-main&via=saved&saved_tab=LIFESTYLE');
    fireEvent.click(related);
    await screen.findByRole('heading',{name:'Next read'});
    fireEvent.click(screen.getByRole('button',{name:'Back'}));
    await waitFor(()=>expect(screen.getByTestId('path')).toHaveTextContent('/Saved?tab=LIFESTYLE&appearance=calm&from=lifestyle-main'));
  });
  it.each([
    ["from=watch-listen&mode=listen&length=mid&limit=12&item=pod-7&via=saved&saved_tab=LIFESTYLE&next=evil",
      "/Saved?tab=LIFESTYLE&appearance=calm&from=watch-listen&mode=listen&length=mid&limit=12&item=pod-7"],
    ["from=watch-listen&mode=listen&length=mid&limit=12&item=pod-7", "/WatchListen?mode=listen&length=mid&limit=12&item=pod-7"],
    ["from=lifestyle-ideas&via=saved&saved_tab=CONTENT", "/Saved?tab=CONTENT&appearance=calm&from=lifestyle-ideas"],
    ["via=saved&saved_tab=LIFESTYLE", "/Saved?tab=LIFESTYLE&appearance=calm&from=saved"],
  ])("returns directly to the selected source for %s", async (query, expected) => {
    function Path(){const location=useLocation();return <output data-testid="path">{location.pathname+location.search}</output>;}
    render(<MemoryRouter initialEntries={["/LifestyleDetail?id=article&"+query]}><Path/><LifestyleDetail/></MemoryRouter>);
    await screen.findByRole('heading',{name:article.title});
    fireEvent.click(screen.getByRole('button',{name:'Back'}));
    await waitFor(()=>expect(screen.getByTestId('path')).toHaveTextContent(expected));
  });
  it('ignores an unrecognised Saved tab on a main Read article',async()=>{
    function Path(){const location=useLocation();return <output data-testid="path">{location.pathname+location.search}</output>;}
    render(<MemoryRouter initialEntries={['/LifestyleDetail?id=article&appearance=calm&from=lifestyle-main&via=saved&saved_tab=UNKNOWN']}><Path/><LifestyleDetail/></MemoryRouter>);
    await screen.findByRole('heading',{name:article.title});
    fireEvent.click(screen.getByRole('button',{name:'Back'}));
    await waitFor(()=>expect(screen.getByTestId('path')).toHaveTextContent('/Lifestyle?section=read'));
  });
  it('returns an explicit main Read source to Read even with unrelated browser history',async()=>{
    function Path(){const location=useLocation();return <output data-testid="path">{location.pathname+location.search}</output>;}
    render(<MemoryRouter initialEntries={['/Unrelated','/LifestyleDetail?id=article&appearance=calm&from=lifestyle-main']} initialIndex={1}><Path/><LifestyleDetail/></MemoryRouter>);
    await screen.findByRole('heading',{name:article.title});
    fireEvent.click(screen.getByRole('button',{name:'Back'}));
    await waitFor(()=>expect(screen.getByTestId('path')).toHaveTextContent('/Lifestyle?section=read'));
  });
  it('shows all available external source prose when its summary is only a teaser',async()=>{
    api.items.mockImplementation(async q=>q.id ? [{...article,provider:'PARTNER',summary:'A short teaser.',lede:'The whole opening.\n\nThe complete ending stays here.'}] : []);
    const {container}=open();await screen.findByRole('heading',{name:article.title});
    expect(container.querySelectorAll('.fw-body-p')[0]).toHaveTextContent('The whole opening.');
    expect(container.querySelectorAll('.fw-body-p')[1]).toHaveTextContent('The complete ending stays here.');
    expect(api.expand).not.toHaveBeenCalled();
  });
  it('keeps main Lifestyle as the return origin through related reads',async()=>{
    api.items.mockImplementation(async q=>q.id ? [article] : [{...article,id:'next',title:'Next read'},{...article,id:'other',title:'Another read'}]);
    render(<MemoryRouter initialEntries={['/LifestyleDetail?id=article&appearance=calm&from=lifestyle-main']}><LifestyleDetail/></MemoryRouter>);
    const link=await screen.findByRole('link',{name:/Next read/i});
    expect(link.getAttribute('href')).toBe('/LifestyleDetail?id=next&appearance=calm&from=lifestyle-main');
  });
  it('preserves full paragraphs and a heading on its own line',async()=>{
    const {container}=open();await screen.findByRole('heading',{name:article.title});
    expect(container.querySelectorAll('.fw-body-p')).toHaveLength(3);
    expect(screen.getByRole('heading',{name:'A heading'})).toBeVisible();
    expect(container.querySelectorAll('.fw-body-p')[1]).toHaveTextContent('The second paragraph stays separate.');
    expect(container.querySelectorAll('.fw-body-p')[2]).toHaveTextContent('Third paragraph & its full ending.');
    expect(screen.getByText('Journal, Community and Jess tools')).toBeVisible();
  });
  it('preserves HTML paragraphs, a heading and list text without rendering executable markup',async()=>{
    api.items.mockImplementation(async q=>q.id ? [{...article,lede:`<p>First paragraph ${'whole source '.repeat(26)}</p><h2>Real heading</h2><p>Second &amp; final words.</p><ul><li>One useful point.</li><li>Another useful point.</li></ul><script>throw new Error('bad')</script>`}] : []);
    const {container}=open();await screen.findByRole('heading',{name:'Real heading'});
    expect(container.querySelectorAll('.fw-body-p')).toHaveLength(4);
    expect(container).toHaveTextContent('Second & final words.');expect(container).toHaveTextContent('One useful point.');expect(container).toHaveTextContent('Another useful point.');
    expect(container.textContent).not.toContain("throw new Error('bad')");expect(container.querySelector('script')).toBeNull();
  });
  it('keeps encoded markup literal rather than executing it',async()=>{
    api.items.mockImplementation(async q=>q.id ? [{...article,lede:`${'Source words '.repeat(27)}\n\n&lt;img src=x onerror=alert(1)&gt;`}] : []);
    const {container}=open();await screen.findByRole('heading',{name:article.title});
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');expect(container.querySelector('img[src="x"]')).toBeNull();
  });
  it("offers a neutral retry when a media detail fails before the type is known", async () => {
    api.items.mockRejectedValueOnce(new Error("offline"));
    render(<MemoryRouter initialEntries={["/LifestyleDetail?id=article&from=watch-listen&mode=listen"]}><LifestyleDetail /></MemoryRouter>);
    expect(await screen.findByRole("alert")).toHaveTextContent("This item didn’t load");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: article.title })).toBeVisible();
  });
  it('offers same-source retry after a rejected read rather than calling the source removed',async()=>{
    api.items.mockRejectedValueOnce(new Error('offline'));open();
    fireEvent.click(await screen.findByRole('button',{name:'Retry article'}));
    expect(await screen.findByRole('heading',{name:article.title})).toBeVisible();
    expect(screen.queryByText("That article isn't here.")).not.toBeInTheDocument();
  });
  it('keeps confirmed absence distinct from a failed or malformed source read',async()=>{
    api.items.mockResolvedValue([]);open();expect(await screen.findByText("That article isn't here.")).toBeVisible();
    expect(screen.queryByRole('button',{name:'Retry article'})).not.toBeInTheDocument();
  });
  it("tracks a long reading with bounded geometry reads across forward and backward scrolling", async () => {
    const lede = Array.from({ length: 128 }, (_, i) => `Paragraph ${i} has its own ending.`).join("\n\n");
    api.items.mockImplementation(async q => q.id ? [{ ...article, lede }] : []);
    const view = open();
    await screen.findByRole("heading", { name: article.title });
    await act(async () => new Promise(window.requestAnimationFrame));
    await new Promise(resolve => setTimeout(resolve, 400));
    const paragraphs = view.container.querySelectorAll("[data-fw-reading-paragraph]");
    expect(paragraphs).toHaveLength(128);
    const measure = vi.fn();
    paragraphs.forEach((paragraph, index) => {
      vi.spyOn(paragraph, "getBoundingClientRect").mockImplementation(() => {
        measure();
        return { top: index * 100 - window.scrollY };
      });
    });
    for (const scrollY of [7100, 3000]) {
      Object.defineProperty(window, "scrollY", { configurable: true, value: scrollY });
      fireEvent.scroll(window);
    }
    expect(measure.mock.calls.length).toBeLessThanOrEqual(16);
    view.unmount();
    await waitFor(() => expect(JSON.parse(localStorage.getItem("fw_article_pos_v2_reader__article")))
      .toMatchObject({ paragraphIndex: 31, scrollY: 3000 }));
  });
  it('flushes the last observed scroll before a route exit inside the debounce',async()=>{
    const view=open();await screen.findByRole('heading',{name:article.title});await act(async()=>new Promise(window.requestAnimationFrame));
    // The hook ignores its own initial restore scroll for 350 ms.
    await new Promise(resolve=>setTimeout(resolve,400));vi.useFakeTimers();
    Object.defineProperty(window,'scrollY',{configurable:true,value:690});fireEvent.scroll(window);
    // Router destination resetting scroll must not be read by the delayed writer.
    Object.defineProperty(window,'scrollY',{configurable:true,value:0});view.unmount();
    await act(async()=>{ await Promise.resolve(); await Promise.resolve(); });
    const saved=JSON.parse(localStorage.getItem('fw_article_pos_v2_reader__article'));
    expect(saved.scrollY).toBe(690);expect(saved.ts).toBeGreaterThan(0);
    expect(continuePositions(localStorage,{ownerId:'reader',includeLegacyArticle:false})[0]).toMatchObject({bookId:'article',kind:'article',scrollY:690});
  });
  it('opens and restores the full source while optional related reads are still pending',async()=>{
    let finishRelated;
    const related=new Promise(resolve=>{finishRelated=resolve;});
    api.items.mockImplementation(async q=>q.id ? [article] : related);
    localStorage.setItem('fw_article_pos_v2_reader__article',JSON.stringify({scrollY:833,ts:10}));
    open();await act(async()=>{});await act(async()=>new Promise(window.requestAnimationFrame));
    expect(await screen.findByRole('heading',{name:article.title})).toBeVisible();
    expect(screen.getByText('Third paragraph & its full ending.')).toBeVisible();
    await act(async()=>new Promise(window.requestAnimationFrame));
    expect(window.scrollTo).toHaveBeenCalledWith(0,833);
    await act(async()=>finishRelated([]));
  });
  it('opens the public source when viewer identity is unavailable and leaves owned controls locked',async()=>{
    api.me.mockRejectedValue(new Error('identity offline'));open();
    expect(await screen.findByRole('heading',{name:article.title})).toBeVisible();
    expect(screen.getByText('Third paragraph & its full ending.')).toBeVisible();
    expect(screen.getByRole('button',{name:'Keep this find'})).toBeDisabled();
    expect(await screen.findByRole('button',{name:'Try account again'})).toBeVisible();
    api.me.mockResolvedValue({id:'reader'});fireEvent.click(screen.getByRole('button',{name:'Try account again'}));await ready();
    expect(api.items).toHaveBeenCalledTimes(2);
    expect(api.create).not.toHaveBeenCalled();
  });
  it('preserves legacy numeric places and sorts new article places by actual recency',()=>{
    localStorage.setItem('fw_article_pos_legacy','120');
    localStorage.setItem('fw_reader_pos_book',JSON.stringify({ts:1000,page:2}));
    localStorage.setItem('fw_article_pos_recent',JSON.stringify({scrollY:230,ts:2000}));
    expect(continuePositions(localStorage).map(p=>p.bookId)).toEqual(['recent','book','legacy']);
  });
});
