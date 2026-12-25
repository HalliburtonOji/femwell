import React from 'react';
import { act,render,screen,fireEvent,waitFor } from '@testing-library/react';
import { vi,it,expect,beforeEach } from 'vitest';
const api=vi.hoisted(()=>({me:vi.fn(),create:vi.fn(),filter:vi.fn()}));
vi.mock('@/api/base44Client',()=>({base44:{auth:{me:api.me},entities:{PlannerItems:{create:api.create,filter:api.filter}}}}));
import LifestylePlanSheet,{plannedRows} from './LifestylePlanSheet';
import {plannerItemToBlock} from '@/components/planner-v2/plannerItems';
import {lifestyleReturnLink} from '@/lib/lifestyleReturns';
beforeEach(()=>{
  vi.resetAllMocks();
  api.me.mockResolvedValue({id:'owner'});
  api.create.mockImplementation(async row=>({...row,id:'new-plan'}));
  api.filter.mockImplementation(async query=>{
    const saved = await api.create.mock.results.at(-1)?.value;
    return saved?.id === query.id ? [saved] : [];
  });
});
it('keeps provenance, actual minutes and chosen checkpoint spacing',()=>{
  const rows=plannedRows({source:'books',club:{title:'Book',pick_key:'edition',checkpoints:[{label:'First'},{label:'Second'}]}},'2026-10-06','18:30',15,7);
  expect(rows.map(r=>r.date)).toEqual(['2026-10-06','2026-10-13']);
  expect(rows[1]).toMatchObject({time:'18:30',ref:'club:edition',notes:'d:15;Book · Second',is_completed:false});
});
it('returns an Ideas book plan to the same clean reader edition after Planner read-back',()=>{
  const planned=plannedRows({source:'books',title:'Read Pride and Prejudice',ref:'gutenberg:1342',preview:true},'2026-10-15','19:00',15,7)[0];
  expect(planned.notes).toContain('view:calm');
  expect(lifestyleReturnLink(planned)).toEqual({href:'/ReaderMarginDemo?gutenberg_id=1342',label:'Open this book'});
  expect(lifestyleReturnLink({...planned,notes:'d:15;From Lifestyle'}).href).toBe('/BookReader?gutenberg_id=1342');
});
it('returns a main Lifestyle book plan to its canonical clean reader and main Books',()=>{
  const planned=plannedRows({source:'books',title:'Read Pride and Prejudice',ref:'gutenberg:1342',mainCalm:true},'2026-10-17','19:00',30,7)[0];
  expect(planned.notes).toBe('d:30;From Lifestyle;view:main-calm');
  expect(lifestyleReturnLink(planned)).toEqual({href:'/BookReader?gutenberg_id=1342&appearance=calm&from=lifestyle-main',label:'Open this book'});
});
it('keeps the opened plan modal, returns focus and restores page scroll when closed',async()=>{
  const opener=document.createElement('button');opener.textContent='Plan an hour';document.body.append(opener);opener.focus();
  const finish=vi.fn();const {unmount}=render(<LifestylePlanSheet ownerId="owner" request={{title:'Tea',ref:'joy:tea'}} onFinish={finish}/>);
  const dialog=screen.getByRole('dialog',{name:'Plan a time'});
  expect(dialog).toHaveAttribute('open');expect(screen.getByRole('heading',{name:'Plan a time'})).toHaveFocus();
  expect(document.body.style.overflow).toBe('hidden');
  fireEvent(dialog,new Event('cancel',{bubbles:false,cancelable:true}));expect(finish).toHaveBeenCalledWith(false);
  unmount();await waitFor(()=>expect(opener).toHaveFocus());
  expect(document.body.style.overflow).toBe('');opener.remove();
});
it('suspends a cached Lifestyle plan on route exit and reopens the same draft on return',()=>{
  const finish=vi.fn();const request={title:'Tea',ref:'joy:tea'};
  const {rerender,unmount}=render(<LifestylePlanSheet active ownerId="owner" request={request} onFinish={finish}/>);
  fireEvent.change(screen.getByLabelText('Time'),{target:{value:'18:45'}});
  const dialog=screen.getByRole('dialog',{name:'Plan a time'});
  expect(dialog).toHaveAttribute('open');expect(document.body.style.overflow).toBe('hidden');
  rerender(<LifestylePlanSheet active={false} ownerId="owner" request={request} onFinish={finish}/>);
  expect(dialog).not.toHaveAttribute('open');expect(document.body.style.overflow).toBe('');
  expect(screen.getByLabelText('Time')).toHaveValue('18:45');expect(finish).not.toHaveBeenCalled();
  rerender(<LifestylePlanSheet active ownerId="owner" request={request} onFinish={finish}/>);
  expect(dialog).toHaveAttribute('open');expect(screen.getByLabelText('Time')).toHaveValue('18:45');
  expect(screen.getByRole('heading',{name:'Plan a time'})).toHaveFocus();
  unmount();expect(document.body.style.overflow).toBe('');
});
it('keeps a failed chosen-time draft and never writes accepted checkpoint twice',async()=>{
  api.create.mockImplementationOnce(async row=>({...row,id:'one'})).mockRejectedValueOnce({status:422}).mockImplementationOnce(async row=>({...row,id:'two'}));
  render(<LifestylePlanSheet ownerId="owner" request={{source:'books',club:{title:'Book',pick_key:'edition',checkpoints:[{label:'First'},{label:'Second'}]}}} onFinish={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button',{name:'Save plan'}));
  await screen.findByRole('alert');
  expect(screen.getByLabelText('Time').value).toBe('19:00');
  fireEvent.click(screen.getByRole('button',{name:'Retry remaining plans'}));
  await screen.findByRole('heading',{name:'It’s in your planner'});
  expect(api.create).toHaveBeenCalledTimes(3);
});
it('refuses a late account switch rather than writing another owner’s plan',async()=>{
  api.me.mockResolvedValue({id:'someone-else'});
  render(<LifestylePlanSheet ownerId="owner" request={{title:'Tea',ref:'joy:tea'}} onFinish={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button',{name:'Save plan'}));
  await waitFor(()=>expect(screen.getByRole('alert')).toBeTruthy());
  expect(api.create).not.toHaveBeenCalled();
  expect(screen.queryByText('Tea')).toBeNull();
});
it('starts a clean draft when the selected source changes on the same account', async()=>{
  const sheet=ref=><LifestylePlanSheet ownerId="owner" request={{title:'Tea',ref}} onFinish={vi.fn()}/>;
  const {rerender}=render(sheet('joy:first'));
  fireEvent.click(screen.getByRole('button',{name:'Save plan'}));
  await screen.findByRole('link',{name:'Open planner'});
  rerender(sheet('joy:second'));
  expect(screen.queryByRole('link',{name:'Open planner'})).toBeNull();
  expect(screen.getByRole('button',{name:'Save plan'})).toBeEnabled();
});
it.each([5,15,30,60])('shows the chosen %i minutes after the real plan row reaches routed Planner',minutes=>{
  const row=plannedRows({source:'lifestyle',title:'Tea',ref:'joy:try-tea'},'2026-10-07','18:45',minutes,7)[0];
  expect(plannerItemToBlock(row).duration).toBe(minutes);
});
it('does not accept a returned record belonging to another owner',async()=>{
  api.create.mockResolvedValue({id:'foreign',user_id:'someone-else',source:'lifestyle',ref:'joy:tea'});
  render(<LifestylePlanSheet ownerId="owner" request={{title:'Tea',ref:'joy:tea'}} onFinish={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button',{name:'Save plan'}));
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByRole('heading',{name:'It’s in your planner'})).toBeNull();
});
it('does not accept an acknowledgement for a different planned source',async()=>{
  api.create.mockImplementation(async row=>({...row,id:'wrong-source',ref:'joy:different'}));
  render(<LifestylePlanSheet ownerId="owner" request={{title:'Tea',ref:'joy:tea'}} onFinish={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button',{name:'Save plan'}));
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByRole('heading',{name:'It’s in your planner'})).toBeNull();
});
it('rechecks an unconfirmed created id instead of creating a duplicate on Retry',async()=>{
  let payload;api.create.mockImplementation(async row=>{payload=row;return {id:'uncertain'};});
  api.filter.mockRejectedValueOnce(new Error('read-back offline')).mockImplementation(async()=>[{...payload,id:'uncertain'}]);
  render(<LifestylePlanSheet ownerId="owner" request={{title:'Tea',ref:'joy:tea'}} onFinish={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button',{name:'Save plan'}));
  await screen.findByRole('alert');expect(screen.getByLabelText('Time')).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Retry remaining plans'}));
  expect(await screen.findByRole('heading',{name:'It’s in your planner'})).toBeVisible();
  expect(api.create).toHaveBeenCalledTimes(1);expect(api.filter).toHaveBeenLastCalledWith({id:'uncertain',user_id:'owner'},undefined,2);
});
it.each(['partial', 'failed', 'changed'])('does not confirm an incomplete or altered plan on %s readback', async flag => {
  const request = { title: 'Tea', ref: 'joy:tea' };
  api.filter.mockImplementationOnce(async () => {
    const saved = await api.create.mock.results[0].value;
    if (flag === 'partial') return Object.assign([saved], { partial: true });
    if (flag === 'failed') return [{ ...saved, failed: true }];
    return [{ ...saved, repeat: 'weekly' }];
  });
  render(<LifestylePlanSheet ownerId="owner" request={request} onFinish={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Save plan' }));
  expect(await screen.findByRole('alert')).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Open planner' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry remaining plans' }));
  expect(await screen.findByRole('link', { name: 'Open planner' })).toBeVisible();
  expect(api.create).toHaveBeenCalledTimes(1);
});
it('does not confirm a read-back record with the wrong created id',async()=>{
  let payload;api.create.mockImplementation(async row=>{payload=row;return {id:'created-id'};});
  api.filter.mockImplementation(async()=>[{...payload,id:'different-id'}]);
  render(<LifestylePlanSheet ownerId="owner" request={{title:'Tea',ref:'joy:tea'}} onFinish={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button',{name:'Save plan'}));
  expect(await screen.findByRole('alert')).toBeTruthy();expect(screen.queryByRole('heading',{name:'It’s in your planner'})).toBeNull();
});
it('stops a checkpoint batch when the authenticated account changes after the first accepted row',async()=>{
  api.me.mockResolvedValueOnce({id:'owner'}).mockResolvedValue({id:'other'});
  render(<LifestylePlanSheet ownerId="owner" request={{source:'books',club:{title:'Book',pick_key:'edition',checkpoints:[{label:'First'},{label:'Second'}]}}} onFinish={vi.fn()}/>);
  fireEvent.click(screen.getByRole('button',{name:'Save plan'}));await screen.findByRole('alert');
  expect(api.create).toHaveBeenCalledTimes(1);expect(screen.queryByRole('heading',{name:'It’s in your planner'})).toBeNull();
});
it('locks all chosen-time fields while the real create acknowledgement is pending',async()=>{
  let finish;api.create.mockImplementation(row=>new Promise(resolve=>{finish=()=>resolve({...row,id:'ack'});}));
  render(<LifestylePlanSheet ownerId="owner" request={{title:'Tea',ref:'joy:tea'}} onFinish={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText('Time'),{target:{value:'18:45'}});fireEvent.click(screen.getByRole('button',{name:'Save plan'}));
  await waitFor(()=>expect(finish).toBeTypeOf('function'));expect(screen.getByLabelText('Time')).toBeDisabled();expect(screen.getByRole('button',{name:'Close planning'})).toBeDisabled();
  await act(async()=>finish());expect(await screen.findByRole('heading',{name:'It’s in your planner'})).toBeVisible();
});
it('reconciles an uncertain write by its original timestamp and links to the verified item', async()=>{
  let saved;
  api.create.mockImplementation(async row=>{
    saved = {...row, id:'saved+one'};
    throw new Error('Connection lost');
  });
  api.filter.mockImplementation(async query=>query.created_at === saved.created_at ? [saved] : []);
  render(<LifestylePlanSheet ownerId="owner" request={{title:'Tea',ref:'joy:tea'}} onFinish={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText('Day'),{target:{value:'2027-01-10'}});
  fireEvent.click(screen.getByRole('button',{name:'Save plan'}));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button',{name:'Retry remaining plans'}));
  expect(await screen.findByRole('link',{name:'Open planner'})).toHaveAttribute('href','/Planner?date=2027-01-10&item=saved%2Bone');
  expect(api.create).toHaveBeenCalledTimes(1);
  expect(api.me).toHaveBeenLastCalledWith({fresh:true});
});
it('stops the batch when a cached page closes during a write and resumes from the original acknowledgement', async()=>{
  let finish;
  const request={source:'books',club:{title:'Book',pick_key:'edition',checkpoints:[{label:'First'},{label:'Second'}]}};
  api.create.mockImplementationOnce(row=>new Promise(resolve=>{finish=()=>resolve({...row,id:'one'});}));
  const sheet=active=><LifestylePlanSheet ownerId="owner" request={request} active={active} onFinish={vi.fn()}/>;
  const {rerender}=render(sheet(true));
  fireEvent.click(screen.getByRole('button',{name:'Save plan'}));
  await waitFor(()=>expect(finish).toBeTypeOf('function'));
  rerender(sheet(false));
  await act(async()=>finish());
  expect(api.filter).not.toHaveBeenCalled();
  rerender(sheet(true));
  fireEvent.click(screen.getByRole('button',{name:'Retry remaining plans'}));
  expect(await screen.findByRole('link',{name:'Open planner'})).toHaveAttribute('href',expect.stringContaining('item=one'));
  expect(api.create).toHaveBeenCalledTimes(2);
});
