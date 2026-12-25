import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import useLifestyleContinuation from './useLifestyleContinuation';
import { readerKey } from '@/components/lifestyle/readerStorage';
const edition = (id,title=id) => ({id,title,status:'PUBLISHED',content_type:id.startsWith('fiction')?'FICTION':'ARTICLE',lede:'First paragraph',chapters_json:Array.from({length:4},()=>({body:'Chapter text'}))});
const api=vi.hoisted(()=>({filter:vi.fn(),places:vi.fn(),me:vi.fn()}));
vi.mock('@/api/base44Client',()=>({base44:{auth:{me:api.me},entities:{LifestyleItems:{filter:api.filter},LifestyleReadingPlace:{filter:api.places}}}}));
function store(values={}) { return Object.assign(Object.create({getItem(key){return this[key] ?? null;},setItem(key,value){this[key]=String(value);}}),values); }
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
beforeEach(()=>{vi.resetAllMocks();vi.stubGlobal('localStorage',store());api.filter.mockResolvedValue([]);api.places.mockResolvedValue([]);api.me.mockResolvedValue({id:'owner'});});
afterEach(()=>vi.unstubAllGlobals());
it('keeps three actually recent classics ahead of a valid place with a nonfinite timestamp',async()=>{
  localStorage.setItem(readerKey('owner','37106'),'{"chapterIndex":1,"pageInChapter":2,"ts":1e400}');
  for(const [id,ts] of [['1342',30],['514',20],['105',10]])localStorage.setItem(readerKey("owner",id),JSON.stringify({chapterIndex:0,ts}));
  const {result}=renderHook(()=>useLifestyleContinuation({enabled:true,ownerId:'owner',active:true,routePathname:'/Lifestyle',catalogue:[]}));
  await waitFor(()=>expect(result.current.items.map(row=>row.pos.bookId)).toEqual(['1342','514','105']));
  expect(api.filter).not.toHaveBeenCalled();
  delete localStorage[readerKey("owner","105")];
  await act(()=>result.current.refresh());
  expect(result.current.items[2]).toMatchObject({pos:{bookId:'37106',chapterIndex:1,pageInChapter:2,ts:0}});
});
it('enriches local classics on late metadata without refetching, fetching text, or changing the three-item limit',async()=>{
  for(const [id,ts] of [['1342',10],['37106',9],['514',8],['105',7]])localStorage.setItem(readerKey("owner",id),JSON.stringify({chapterIndex:0,ts}));
  const {result,rerender}=renderHook(props=>useLifestyleContinuation(props),{initialProps:{enabled:true,ownerId:'owner',active:true,routePathname:'/Lifestyle',catalogue:[]}});
  await waitFor(()=>expect(result.current.items).toHaveLength(3));
  expect(result.current.items[0].item.title).toBe('Project Gutenberg book 1342');
  rerender({enabled:true,ownerId:'owner',active:true,routePathname:'/Lifestyle',catalogue:[{_gutenbergId:1342,title:'Pride and Prejudice'}]});
  expect(result.current.items[0].item.title).toBe('Pride and Prejudice');
  expect(api.filter).not.toHaveBeenCalled();
});
it('returns to the same mounted route with fresh positions, retaining exact fiction/article resolution without catalogue-triggered queries',async()=>{
  localStorage.setItem(readerKey('owner','fiction_source_1'),JSON.stringify({chapterIndex:2,ts:9}));
  localStorage.setItem('fw_article_pos_v2_owner__article_source_1',JSON.stringify({scrollY:320,ts:8}));
  api.filter.mockImplementation(async({id})=>id.$in.map(value=>edition(value)));
  const props={enabled:true,ownerId:'owner',active:true,routePathname:'/Lifestyle',catalogue:[]};
  const {result,rerender}=renderHook(p=>useLifestyleContinuation(p),{initialProps:props});
  await waitFor(()=>expect(result.current.items).toHaveLength(2));
  expect(api.filter).toHaveBeenCalledTimes(1);
  rerender({...props,catalogue:[{_gutenbergId:514,title:'Little Women'}]});
  expect(api.filter).toHaveBeenCalledTimes(1);
  rerender({...props,active:false,routePathname:'/BookReader'});
  localStorage.setItem(readerKey('owner','1342'),JSON.stringify({chapterIndex:1,paragraphIndex:3,ts:10}));
  rerender(props);
  await waitFor(()=>expect(result.current.items[0].item._gutenbergId).toBe('1342'));
  await waitFor(()=>expect(api.filter).toHaveBeenCalledTimes(2));
  expect(api.filter.mock.calls.every(([filter])=>filter.id.$in.every(id=>!/^\d+$/.test(id)))).toBe(true);
});
it('reads up to 24 exact sources once and drops private, mismatched, expired or incomplete material',async()=>{
  for(let index=0;index<36;index++){
    localStorage.setItem(`fw_article_pos_v2_owner__article_source_${index}`,JSON.stringify({scrollY:320,ts:40-index}));
  }
  api.filter.mockImplementation(async({id})=>id.$in.map((value,index)=>({
    ...edition(value),
    ...[{user_id:'other'},{tags:['user:other']},{provider:'FEMWELL_FICTION_PERSONAL'},{status:'DRAFT'},
      {media_type:'VIDEO'},{provider:'FEMWELL_EDITORIAL'},{lede:''},{content_type:'NEWS'}][index],
  })));
  const props={enabled:true,ownerId:'owner',active:true,routePathname:'/Lifestyle',catalogue:[]};
  const {result}=renderHook(()=>useLifestyleContinuation(props));
  await waitFor(()=>expect(result.current.items.map(row=>row.item.id)).toEqual(['article_source_8','article_source_9','article_source_10']));
  expect(api.filter).toHaveBeenCalledTimes(1);
  expect(api.filter.mock.calls[0][0].id.$in).toHaveLength(24);
  expect(api.me.mock.calls).toEqual([[{fresh:true}],[{fresh:true}]]);
});
it('never returns a previous owner’s saved place after a delayed source lookup',async()=>{
  localStorage.setItem(readerKey('owner','1342'),JSON.stringify({chapterIndex:0,ts:10}));
  localStorage.setItem('fw_reader_pos_514',JSON.stringify({chapterIndex:0,ts:50}));
  localStorage.setItem('fw_article_pos_v2_owner__article_source_1',JSON.stringify({scrollY:300,ts:30}));
  const lookup=deferred();
  api.filter.mockReturnValueOnce(lookup.promise);
  const props={enabled:true,ownerId:'owner',active:true,routePathname:'/Lifestyle',catalogue:[]};
  const {result,rerender}=renderHook(p=>useLifestyleContinuation(p),{initialProps:props});
  await waitFor(()=>expect(api.filter).toHaveBeenCalledTimes(1));
  api.me.mockResolvedValue({id:'other'});
  await act(async()=>{lookup.resolve([edition('article_source_1')]);await lookup.promise;});
  expect(result.current.items).toHaveLength(0);
  rerender({...props,ownerId:'other'});
  await waitFor(()=>expect(api.places).toHaveBeenCalledTimes(2));
  expect(result.current.items).toHaveLength(0);
});
it('never assigns another account old article marks without an explicit recovery tap',async()=>{
  localStorage.setItem('fw_article_pos_old_article_source_1',JSON.stringify({scrollY:320,ts:8}));
  api.filter.mockResolvedValue([edition('old_article_source_1','Old page')]);
  const {result}=renderHook(()=>useLifestyleContinuation({enabled:true,ownerId:'owner',active:true,routePathname:'/Lifestyle',catalogue:[]}));
  await waitFor(()=>expect(result.current.legacyRecovery).toBe(true));
  expect(result.current.items).toHaveLength(0);
  await act(()=>result.current.recoverLegacy());
  await waitFor(()=>expect(result.current.items[0]?.item.title).toBe('Old page'));
  expect(localStorage.getItem('fw_article_pos_old_article_source_1')).toBeTruthy();
  expect(localStorage.getItem('fw_article_pos_v2_owner__old_article_source_1')).toBeTruthy();
  api.me.mockResolvedValue({id:'someone-else'});
  await act(()=>result.current.refresh());
  expect(result.current.items).toHaveLength(0);
});
it('rejects a superseded or unmounted lookup and distinguishes failed reads from successful absence',async()=>{
  localStorage.setItem(readerKey('owner','fiction_source_1'),JSON.stringify({chapterIndex:2,ts:9}));
  api.filter.mockResolvedValue([edition('fiction_source_1','Original book')]);
  const props={enabled:true,ownerId:'owner',active:true,routePathname:'/Lifestyle',catalogue:[]};
  const {result,rerender,unmount}=renderHook(p=>useLifestyleContinuation(p),{initialProps:props});
  await waitFor(()=>expect(result.current.items[0]?.item.title).toBe('Original book'));
  api.filter.mockRejectedValueOnce(new Error('Offline'));
  await act(()=>result.current.refresh());
  expect(result.current.items[0].item.title).toBe('Original book');
  const stale=deferred();api.filter.mockReturnValueOnce(stale.promise);
  let pending;act(()=>{pending=result.current.refresh();});
  await waitFor(()=>expect(api.filter).toHaveBeenCalledTimes(3));
  rerender({...props,active:false,routePathname:'/BookReader'});
  api.filter.mockResolvedValue([]);rerender(props);
  await waitFor(()=>expect(result.current.items).toHaveLength(0));
  await act(async()=>{stale.resolve([{id:'fiction_source_1',title:'Late obsolete book'}]);await pending;});
  expect(result.current.items).toHaveLength(0);
  const final=deferred();api.filter.mockReturnValueOnce(final.promise);act(()=>{pending=result.current.refresh();});unmount();
  await act(async()=>{final.resolve([{id:'fiction_source_1',title:'After exit'}]);await pending;});
});
it('removes an absent old fiction immediately while a different current source is still loading',async()=>{
  localStorage.setItem(readerKey('owner','fiction_source_1'),JSON.stringify({chapterIndex:2,ts:9}));
  api.filter.mockResolvedValue([edition('fiction_source_1','Previous device source')]);
  const props={enabled:true,ownerId:'owner',active:true,routePathname:'/Lifestyle',catalogue:[]};
  const {result}=renderHook(p=>useLifestyleContinuation(p),{initialProps:props});
  await waitFor(()=>expect(result.current.items).toHaveLength(1));
  delete localStorage[readerKey("owner","fiction_source_1")];
  localStorage.setItem(readerKey('owner','fiction_source_2'),JSON.stringify({chapterIndex:3,ts:10}));
  const next=deferred();api.filter.mockReturnValueOnce(next.promise);let pending;
  act(()=>{pending=result.current.refresh();});
  await waitFor(()=>expect(result.current.items).toHaveLength(0));
  await act(async()=>{next.resolve([edition('fiction_source_2','Current device source')]);await pending;});
  expect(result.current.items[0]).toMatchObject({item:{id:'fiction_source_2'},pos:{chapterIndex:3}});
});
