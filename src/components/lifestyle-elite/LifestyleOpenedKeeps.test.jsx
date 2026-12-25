import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
const api=vi.hoisted(()=>({filter:vi.fn(),me:vi.fn(),invoke:vi.fn(),subscribe:vi.fn(),update:vi.fn(),create:vi.fn(),delete:vi.fn()}));
vi.mock('@/api/base44Client',()=>({base44:{auth:{me:api.me},functions:{invoke:api.invoke},entities:new Proxy({},{get:(_,entity)=>({filter:(...args)=>api.filter(entity,...args),subscribe:api.subscribe,update:(...args)=>api.update(entity,...args),create:(...args)=>api.create(entity,...args),delete:(...args)=>api.delete(entity,...args)})})}}));
// Only decorative art and side-effecting Garden/cohort adapters are isolated.
// Actual shell, Books/Yours actions, route, parser and position writer run here.
vi.mock('@/components/lifestyle-elite/SelectedLifestyleHeader',()=>({default:({active})=><h1>{active.title}</h1>,SelectedRoomDetail:()=>null}));
vi.mock('@/components/community/readingActivity',()=>({readingDaySet:()=>new Set(),recordProgress:vi.fn(),recordPrediction:vi.fn(),recordClubReflection:vi.fn(),hasPredicted:()=>false,cohortReachedCount:async()=>null,predictionAggregate:async()=>[]}));
import Lifestyle from '@/pages/LifestyleElite';
import BookReader from '@/pages/BookReader';
import { PodcastPlayerProvider } from '@/components/lifestyle/listen/PodcastPlayerProvider';
function storage(){return Object.create({getItem(key){return this[key] ?? null;},setItem(key,value){this[key]=String(value);},removeItem(key){delete this[key];},get length(){return Object.keys(this).length;},key(index){return Object.keys(this)[index] ?? null;}});}
function KeptAlive(){const location=useLocation();const navigate=useNavigate();window.history.replaceState({},'',location.pathname+location.search);return <><div data-testid="kept-lifestyle" aria-hidden={location.pathname!=="/Lifestyle" ? true : undefined} style={{display:location.pathname==='/Lifestyle'?'block':'none'}}><Lifestyle/></div><Routes><Route path="/BookReader" element={<BookReader/>}/><Route path="/Lifestyle" element={null}/></Routes><output aria-label="Current route">{location.pathname}{location.search}</output><button onClick={()=>navigate(-1)}>Test browser back</button></>;}
beforeEach(()=>{
  vi.clearAllMocks();vi.stubGlobal('localStorage',storage());window.history.replaceState({},'', '/Lifestyle?section=books');
  api.me.mockResolvedValue({id:'owner'});api.filter.mockResolvedValue([]);api.subscribe.mockReturnValue(()=>{});
  api.invoke.mockImplementation(async(name)=>({data:name==='fetchGutenbergBook'?{title:'Pride and Prejudice',author:'Jane Austen',text:'CHAPTER I\nFirst actual paragraph.\n\nSecond actual paragraph.\n\nThird actual paragraph.\n\nCHAPTER II\nNext chapter in full.',source_url:'https://www.gutenberg.org/ebooks/1342'}:{items:[]}}));
  vi.spyOn(globalThis,'fetch').mockResolvedValue({ok:true,json:async()=>({results:[]})});
  vi.spyOn(window,'scrollTo').mockImplementation(()=>{});
  vi.spyOn(window,'matchMedia').mockReturnValue({matches:true,addListener(){},removeListener(){}});
  const rect=HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(){
    if(this.classList.contains('ds-reader-stage'))return {top:0,bottom:600,height:600};
    if(this.classList.contains('ds-reader-body'))return {top:100,bottom:600,height:500};
    if(this.classList.contains('ds-measure-p')){const i=[...this.parentElement.children].indexOf(this);return {top:i*300,bottom:(i+1)*300,height:300};}
    return rect.call(this);
  });
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
it('plays the timed Listen lead, saves that exact episode and returns to the same player', async () => {
  const episode = {
    id: 'timed-episode', title: 'The complete episode', source_name: 'A publisher',
    status: 'PUBLISHED', media_type: 'PODCAST', content_type: 'PODCAST',
    audio_url: 'https://example.test/timed.mp3', duration_seconds: 180,
  };
  const older = { ...episode, id: 'untimed-episode', title: 'Older source', duration_seconds: 0 };
  let profile = { id: 'profile', user_id: 'owner', saved_item_ids: ['existing'] };
  api.filter.mockImplementation(async (entity, query) => {
    if (entity === 'UserProfile') return [profile];
    if (entity === 'LifestyleItems' && (!query.media_type || query.media_type === 'PODCAST')) return [older, episode];
    return [];
  });
  api.update.mockImplementation(async (entity, id, data) => {
    if (entity === 'UserProfile' && id === profile.id) profile = { ...profile, ...data };
    return profile;
  });
  // Simulate only the browser's media transport. The provider, route,
  // episode adapter and ownership checks run through their normal paths.
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function () {
    Object.defineProperty(this, 'paused', { configurable: true, value: false });
    this.dispatchEvent(new Event('playing'));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function () {
    Object.defineProperty(this, 'paused', { configurable: true, value: true });
    this.dispatchEvent(new Event('pause'));
  });
  const view = render(<MemoryRouter initialEntries={['/Lifestyle?section=listen']}>
    <PodcastPlayerProvider><KeptAlive/></PodcastPlayerProvider>
  </MemoryRouter>);
  const audio = document.body.querySelector('audio');
  try {
    const main = screen.getByTestId('kept-lifestyle');
    const player = (await within(main).findByText(episode.title)).closest('.fw-calm-audio-row');
    fireEvent.click(within(player).getByRole('button', {name:'Play'}));
    expect(audio.src).toBe(episode.audio_url);
    await within(player).findByRole('button', {name:'Pause'});
    const notes = within(player).getByRole('button', {name:'Episode notes & tools'});
    fireEvent.click(notes);
    const dialog = await screen.findByRole('dialog', {name:episode.title});
    fireEvent.click(within(dialog).getByRole('button', {name:'Save'}));
    await within(dialog).findByRole('button', {name:'Saved'});
    expect(api.update).toHaveBeenCalledExactlyOnceWith('UserProfile', 'profile', {saved_item_ids:['existing', episode.id]});
    fireEvent.click(within(dialog).getByRole('button', {name:'Close'}));
    await waitFor(() => expect(screen.queryByRole('dialog', {name:episode.title})).not.toBeInTheDocument());
    expect(screen.getByLabelText('Current route')).toHaveTextContent('/Lifestyle?section=listen');
    expect(within(player).getByRole('button', {name:'Pause'})).toBeVisible();
    expect(play).toHaveBeenCalledTimes(1);
    fireEvent.click(notes);
    expect(within(await screen.findByRole('dialog', {name:episode.title})).getByRole('button', {name:'Saved'})).toBeVisible();
  } finally {
    view.unmount();
    audio?.remove();
  }
});

it('withholds the room if the owner changes during the first private read', async () => {
  api.filter.mockImplementation(async entity => {
    if (entity !== 'UserProfile') return [];
    api.me.mockResolvedValue({ id: 'new-owner' });
    return [{ id: 'private-profile', user_id: 'owner', display_name: 'Previous Reader' }];
  });
  const view = render(<MemoryRouter initialEntries={['/Lifestyle?section=books']}>
    <Lifestyle accountId="owner" />
  </MemoryRouter>);
  await waitFor(() => expect(api.filter.mock.calls.some(([entity]) => entity === 'UserProfile')).toBe(true));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Your account has changed'));
  expect(view.container.querySelector('#book-library')).toBeNull();
  expect(screen.queryByText('Previous Reader')).toBeNull();
});

it('restores the exact directory launcher after returning to the verified Listen room', async () => {
  function DirectoryJourney() {
    const location = useLocation();
    const navigate = useNavigate();
    const active = location.pathname === "/Lifestyle";
    return <>
      <div hidden={!active}><Lifestyle accountId="owner" routeActive={active} /></div>
      {!active && <button onClick={() => navigate(-1)}>Return from directory</button>}
    </>;
  }
  render(<MemoryRouter initialEntries={["/Lifestyle?section=listen"]}><DirectoryJourney /></MemoryRouter>);
  const button = await screen.findByRole("button", { name: "All listens & shows" }, { timeout: 5000 });
  fireEvent.click(button);
  fireEvent.click(screen.getByRole("button", { name: "Return from directory" }));
  await waitFor(() => expect(button).toHaveFocus(), { timeout: 5000 });
});

it('refreshes only the current account profile after a verified change while the room is hidden', async () => {
  let current = { id: "profile", user_id: "owner", display_name: "First" };
  api.filter.mockImplementation(async entity => entity === "UserProfile" ? [current] : []);
  const room = active => <MemoryRouter initialEntries={["/Lifestyle?section=read"]}>
    <Lifestyle routeActive={active} accountId="owner" />
  </MemoryRouter>;
  const view = render(room(true));
  await waitFor(() => expect(view.container).toHaveTextContent(/First.*reading/i), { timeout: 5000 });
  const reads = () => api.filter.mock.calls.filter(([entity]) => entity === "UserProfile").length;
  const initial = reads();
  view.rerender(room(false));
  current = { ...current, display_name: "Revised" };
  window.dispatchEvent(new CustomEvent("femwell:profile-updated", { detail: { ownerId: "other" } }));
  view.rerender(room(true));
  await waitFor(() => expect(view.container.querySelector("[data-section]")).not.toHaveAttribute("inert"));
  expect(reads()).toBe(initial);
  view.rerender(room(false));
  window.dispatchEvent(new CustomEvent("femwell:profile-updated", { detail: { ownerId: "owner" } }));
  view.rerender(room(true));
  await waitFor(() => expect(view.container).toHaveTextContent(/Revised.*reading/i), { timeout: 5000 });
  expect(reads()).toBe(initial + 1);
});

it('holds the cached room until the authenticated owner is confirmed on return', async () => {
  const room = active => <MemoryRouter initialEntries={['/Lifestyle?section=books']}>
    <Lifestyle routeActive={active} />
  </MemoryRouter>;
  const view = render(room(true));
  await waitFor(() => expect(view.container.querySelector('#book-library')).not.toBeNull(), { timeout: 5000 });
  const shelf = view.container.querySelector('#book-library');
  view.rerender(room(false));
  let resolveAccount;
  api.me.mockImplementationOnce(() => new Promise(resolve => { resolveAccount = resolve; }));
  view.rerender(room(true));
  await waitFor(() => expect(resolveAccount).toBeDefined());
  expect(shelf.closest('[inert]')).toHaveAttribute('aria-hidden', 'true');
  expect(shelf).not.toBeVisible();
  resolveAccount({ id: 'owner' });
  const board = shelf.closest('[inert]');
  await waitFor(() => expect(board).not.toHaveAttribute('inert'));
  expect(board).not.toHaveAttribute('aria-hidden');
  expect(board.style.visibility).toBe('');
  expect(view.container.querySelector('#book-library')).not.toBeNull();
  view.rerender(room(false));
  api.me.mockResolvedValue({ id: 'new-owner' });
  view.rerender(room(true));
  expect(await screen.findByRole('alert')).toHaveTextContent('Your account has changed');
  expect(view.container.querySelector('#book-library')).toBeNull();
});

async function openFictionDetails(){
 const fiction={id:'audit-fiction',title:'Actual fiction',summary:'Source opening.',body:'The entire actual fiction paragraph.',content_type:'FICTION',status:'PUBLISHED'};
 api.filter.mockImplementation(async(entity,query)=>entity==='UserProfile'? profileLookup() : entity==='LifestyleItems' && (!query.media_type || query.media_type==='FICTION') ? [fiction] : []);
 api.update.mockImplementation(async(entity,id,data)=>({id,user_id:'owner',...data}));api.create.mockImplementation(async(entity,data)=>({id:'created-profile',...data}));
 render(<MemoryRouter initialEntries={['/Lifestyle?section=books']}><KeptAlive/></MemoryRouter>);
 const main=screen.getByTestId('kept-lifestyle');await waitFor(()=>expect(main.querySelector('#book-library')).not.toBeNull());
 const fictionRow=within(main.querySelector('#book-library')).getByRole('button',{name:/Actual fiction/}).parentElement;
 fireEvent.click(within(fictionRow).getByRole('button',{name:'Details & tools ›'}));
 await screen.findAllByRole('button',{name:'Save',exact:true});
 return screen.getAllByRole('button',{name:'Save',exact:true})[0];
}
let profileLookup;
it('does not overwrite a newer existing keep through actual Books detail Save',async()=>{
 let fresh=false;profileLookup=()=>[{id:'profile',user_id:'owner',saved_item_ids:fresh?['earlier','newer']:['earlier']}];
 const save=await openFictionDetails();fresh=true;fireEvent.click(save);
 await waitFor(()=>expect(api.update).toHaveBeenCalled());
 expect(api.update.mock.calls.find(([entity])=>entity==='UserProfile')[2].saved_item_ids).toEqual(['earlier','newer','audit-fiction']);
});
it('does not create a duplicate profile after the initial lookup failed but a canonical profile exists',async()=>{
 let calls=0;profileLookup=()=>{if(++calls===1)throw Error('offline');return [{id:'canonical-profile',user_id:'owner',saved_item_ids:['existing']}];};
 const save=await openFictionDetails();fireEvent.click(save);
 await waitFor(()=>expect(api.create.mock.calls.length+api.update.mock.calls.length).toBeGreaterThan(0));
 expect(api.create).not.toHaveBeenCalled();
 expect(api.update).toHaveBeenCalledWith('UserProfile','canonical-profile',{saved_item_ids:['existing','audit-fiction']});
});
it('does not acknowledge a returned id with the wrong owner or saved array',async()=>{
 profileLookup=()=>[{id:'profile',user_id:'owner',saved_item_ids:['earlier']}];
 const save=await openFictionDetails();api.update.mockResolvedValue({id:'profile',user_id:'foreign',saved_item_ids:[]});fireEvent.click(save);
 await waitFor(()=>expect(api.update).toHaveBeenCalled());
 expect(screen.queryByText('Kept for later')).toBeNull();
 await waitFor(()=>expect(save).not.toBeDisabled());
 expect(save).toHaveAttribute('aria-pressed','false');
});

it('keeps a failed authority read retryable without creating or changing a profile',async()=>{
 let fail=false;profileLookup=()=>{if(fail)throw Error('offline');return [{id:'profile',user_id:'owner',saved_item_ids:['existing']}];};
 const save=await openFictionDetails();fail=true;fireEvent.click(save);
 await screen.findByText("Couldn't update your keeps — try again");
 expect(api.update).not.toHaveBeenCalled();expect(api.create).not.toHaveBeenCalled();
 await waitFor(()=>expect(save).not.toBeDisabled());fail=false;fireEvent.click(save);
 await screen.findByText('Kept for later');
 expect(api.update).toHaveBeenCalledExactlyOnceWith('UserProfile','profile',{saved_item_ids:['existing','audit-fiction']});
});

it('stops mutation when the account changes during the exact source authority read',async()=>{
 profileLookup=()=>[{id:'profile',user_id:'owner',saved_item_ids:['existing']}];
 const save=await openFictionDetails(), original=api.filter.getMockImplementation();
 api.filter.mockImplementation(async(entity,...args)=>{if(entity==='SavedItems' && args[0]?.item_id==='audit-fiction')api.me.mockResolvedValue({id:'other-owner'});return original(entity,...args);});
 fireEvent.click(save);await screen.findByText("Couldn't update your keeps — try again");
 expect(api.update).not.toHaveBeenCalled();expect(api.create).not.toHaveBeenCalled();expect(api.delete).not.toHaveBeenCalled();
 expect(save).toHaveAttribute('aria-pressed','false');
});

it('rejects a partial save even when the response repeats the expected fields',async()=>{
 profileLookup=()=>[{id:'profile',user_id:'owner',saved_item_ids:['earlier']}];
 const save=await openFictionDetails();
 api.update.mockResolvedValue({id:'profile',user_id:'owner',saved_item_ids:['earlier','audit-fiction'],partial:true});
 fireEvent.click(save);
 await screen.findByText("Couldn't update your keeps — try again");
 expect(save).toHaveAttribute('aria-pressed','false');
 expect(screen.queryByText('Kept for later')).toBeNull();
});

it('accepts a minimal write response only after its exact owned read-back',async()=>{
 let written=false;profileLookup=()=>[{id:'profile',user_id:'owner',saved_item_ids:written?['existing','audit-fiction']:['existing']}];
 const save=await openFictionDetails();
 api.update.mockImplementation(async()=>{written=true;return {id:'profile'};});
 fireEvent.click(save);await screen.findByText('Kept for later');
 expect(api.filter.mock.calls.some(([entity,query])=>entity==='UserProfile' && query.id==='profile' && query.user_id==='owner')).toBe(true);
 expect(save).toHaveAttribute('aria-pressed','true');
});

const physicalRows = () => ['owned-one','owned-two'].map(id => ({id,user_id:'owner',item_type:'ADVICE',item_id:'advice-one',title:'An actual kept advice',preview_text:'Actual words kept.',meta_json:JSON.stringify({route:'/Assistant'})}));
it('uses one physical-only Lifestyle read in Yours, Saved reads and the first-fold count', async()=>{
 const article={id:'kept-read',title:'The exact kept read',content_type:'ARTICLE',status:'PUBLISHED',lede:'A whole source worth returning to.'};
 const saved={id:'saved-record',user_id:'owner',item_type:'LIFESTYLE',item_id:article.id,title:article.title};
 api.filter.mockImplementation(async(entity,query)=>{
   if(entity==='UserProfile')return [{id:'profile',user_id:'owner',saved_item_ids:[]}];
   if(entity==='SavedItems')return [saved];
   if(entity==='LifestyleItems' && query?.id===article.id)return [article];
   return [];
 });
 render(<MemoryRouter initialEntries={['/Lifestyle?section=read']}><KeptAlive/></MemoryRouter>);
 const main=screen.getByTestId('kept-lifestyle');
 await waitFor(()=>expect(within(main).getByRole('button',{name:/Saved reads/})).toBeVisible());
 await waitFor(()=>expect(within(main).getByRole('button',{name:/Your reading.*1 saved to come back to/})).toBeVisible());
 fireEvent.click(within(main).getByRole('button',{name:'Saved reads'}));
 const chooser=await screen.findByRole('dialog',{name:'Saved reads'});
 expect(within(chooser).getByRole('button',{name:article.title})).toBeVisible();
 fireEvent.click(within(chooser).getByRole('button',{name:article.title}));
 await waitFor(()=>expect(screen.getByRole('dialog',{name:article.title})).toBeVisible());
 expect(api.filter.mock.calls.filter(([entity])=>entity==='SavedItems').length).toBeGreaterThan(0);
 expect(api.create).not.toHaveBeenCalled();expect(api.update).not.toHaveBeenCalled();
});
async function openPhysicalDetails(rows) {
 api.filter.mockImplementation(async(entity,query)=>entity==='UserProfile'?[{id:'profile',user_id:'owner',saved_item_ids:[]}]:entity==='SavedItems' && (!query.item_type || (query.item_type==='ADVICE' && query.item_id==='advice-one'))?rows():[]);
 render(<MemoryRouter initialEntries={['/Lifestyle?section=yours']}><KeptAlive/></MemoryRouter>);
 const main=screen.getByTestId('kept-lifestyle');
 fireEvent.click(await within(main).findByRole('button',{name:'Details & tools for An actual kept advice'},{timeout:10000}));
 return (await screen.findAllByRole('button',{name:'Saved',exact:true}))[0];
}
it('stops duplicate physical removal when auth changes after the first deletion',async()=>{
 const rows=physicalRows(), remove=await openPhysicalDetails(()=>rows);
 api.delete.mockImplementation(async()=>{api.me.mockResolvedValue({id:'other-owner'});return {success:true};});
 fireEvent.click(remove);await waitFor(()=>expect(api.delete).toHaveBeenCalled());await waitFor(()=>expect(remove).not.toBeDisabled());
 expect(api.delete.mock.calls.map(([,id])=>id)).toEqual(['owned-one']);expect(screen.queryByText('Removed from your keeps')).toBeNull();
});
it('keeps the removal pending when records still exist after a minimal response',async()=>{
 const rows=physicalRows(), remove=await openPhysicalDetails(()=>rows);
 api.delete.mockResolvedValue(undefined);fireEvent.click(remove);
 await screen.findByText('Couldn’t update your keeps — try again');
 expect(screen.queryByText('Removed from your keeps')).toBeNull();expect(remove).toHaveAttribute('aria-pressed','true');
});
it('retries only remaining duplicates and publishes all acknowledged removal receipts',async()=>{
 let rows=physicalRows(), fail=true;const remove=await openPhysicalDetails(()=>rows);
 const events=[];const onAck=event=>events.push(event.detail);window.addEventListener('fw_sky_lesson_saved',onAck);
 try {
  api.delete.mockImplementation(async(_entity,id)=>{if(id==='owned-two' && fail)throw Error('offline');rows=rows.filter(row=>row.id!==id);return {success:true};});
  fireEvent.click(remove);await screen.findByText('Couldn’t update your keeps — try again');await waitFor(()=>expect(remove).not.toBeDisabled());
  fail=false;fireEvent.click(remove);await screen.findByText('Removed from your keeps');
  expect(api.delete.mock.calls.map(([,id])=>id)).toEqual(['owned-one','owned-two','owned-two']);
  expect(events).toContainEqual({ownerId:'owner',itemId:'advice-one',removedSavedRecordIds:['owned-one','owned-two']});
  expect(screen.queryByRole('button',{name:'Saved',exact:true})).toBeNull();
  expect(screen.getByTestId('kept-lifestyle')).toBeVisible();
 } finally {window.removeEventListener('fw_sky_lesson_saved',onAck);}
});

