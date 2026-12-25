import React from 'react';
import {beforeEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {queryClientInstance} from '@/lib/query-client';
import {goodLifePublishedCatalog} from '@/data/goodLifeCatalog';

const api=vi.hoisted(()=>({filter:vi.fn()}));
vi.mock('@/api/base44Client',()=>({base44:{entities:{LifestyleItems:{filter:api.filter}}}}));
vi.mock('./FocusedLifestyleSheet',()=>({
  default:({children,footer,title})=><div><h2>{title}</h2>{children}{footer}</div>,
  firstSentences:text=>text,
  FocusedText:({text})=><span>{text}</span>,
}));
import FocusedLifestyleRooms from './FocusedLifestyleRooms';

beforeEach(()=>{
  queryClientInstance.clear();
  vi.clearAllMocks();
  api.filter.mockResolvedValue([
    {id:'strength',title:'Strength with small weights',category:'Fitness',status:'PUBLISHED'},
    {id:'yoga',title:'Gentle yoga at home',category:'Fitness',status:'PUBLISHED'},
    {id:'walk',title:'A mood-lifting walk',category:'Fitness',status:'PUBLISHED'},
  ]);
});

it('shares the first page on Browse and keeps owned shell items scoped to their account',async()=>{
  const props={active:true, visualEdition:true, initialRoom:'Move', initialTopic:'strength',
    shellItems:[{id:'personal',user_id:'alice',title:'My strength guide',category:'Fitness'},
      {id:'foreign',user_id:'other',title:'Someone else’s strength guide',category:'Fitness'}],
    toCard:row=>row, isSaved:()=>false, onSave:vi.fn(), onClose:vi.fn()};
  const {rerender}=render(<FocusedLifestyleRooms {...props} user={{id:'alice'}}/>);
  expect(api.filter).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Browse the wider library'));
  expect(await screen.findByText('Strength with small weights')).toBeVisible();
  expect(screen.getByText('My strength guide')).toBeVisible();
  expect(screen.queryByText('Someone else’s strength guide')).toBeNull();
  await goodLifePublishedCatalog();
  expect(api.filter).toHaveBeenCalledExactlyOnceWith({status:'PUBLISHED'},'-engagement_score',500);
  rerender(<FocusedLifestyleRooms {...props} user={{id:'bob'}}/>);
  expect(screen.queryByText('My strength guide')).toBeNull();
  expect(screen.getByText('Strength with small weights')).toBeVisible();
});

it('retries a partial response in the same room and topic',async()=>{
  api.filter.mockResolvedValueOnce(Object.assign([], {partial:true}));
  render(<FocusedLifestyleRooms active visualEdition initialRoom="Move" initialTopic="strength" user={{id:'alice'}}
    shellItems={[]} toCard={row=>row} isSaved={()=>false} onSave={vi.fn()} onClose={vi.fn()}/>);
  fireEvent.click(screen.getByText('Browse the wider library'));
  fireEvent.click(await screen.findByRole('button',{name:'Try again'}));
  expect(await screen.findByText('Strength with small weights')).toBeVisible();
  expect(screen.getByLabelText('Room')).toHaveValue('Move');
  expect(screen.getByLabelText('How do you feel?')).toHaveValue('strength');
  expect(api.filter).toHaveBeenCalledTimes(2);
});

it('retains confirmed pieces and retries a duplicate page at the original offset',async()=>{
  const page=Array.from({length:500},(_,index)=>({id:String(index),title:'Strength training',category:'Fitness',hidden:index>0}));
  api.filter.mockResolvedValueOnce(page).mockResolvedValueOnce(page)
    .mockResolvedValueOnce([{id:'next',title:'Strength and power',category:'Fitness'}]);
  render(<FocusedLifestyleRooms active visualEdition initialRoom="Move" initialTopic="strength" user={{id:'alice'}}
    shellItems={[]} toCard={row=>row} isSaved={()=>false} onSave={vi.fn()} onClose={vi.fn()}/>);
  fireEvent.click(screen.getByText('Browse the wider library'));
  fireEvent.click(await screen.findByText('More published pieces'));
  fireEvent.click(screen.getByRole('button',{name:'Load more published pieces'}));
  const retry=await screen.findByRole('button',{name:'Try again'});
  expect(screen.getByText('Strength training')).toBeVisible();
  fireEvent.click(retry);
  expect(await screen.findByText('Strength and power')).toBeVisible();
  expect(api.filter.mock.calls.map(args=>args[3])).toEqual([undefined,500,500]);
  expect(screen.queryByText('More published pieces')).toBeNull();
  fireEvent.click(screen.getByText('Strength training'));
  fireEvent.click(screen.getByRole('button',{name:'Back to Move'}));
  expect(screen.getByText('Strength and power')).toBeVisible();
  expect(screen.getByRole('button',{name:/Strength training/})).toHaveFocus();
  expect(api.filter).toHaveBeenCalledTimes(3);
});

it('keeps a chosen room topic exact and restores the wider list only when All reads is chosen',async()=>{
  render(<FocusedLifestyleRooms active visualEdition user={{id:'alice'}} shellItems={[]} toCard={row=>row} isSaved={()=>false} onSave={vi.fn()} onClose={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText('Room'),{target:{value:'Move'}});
  expect(api.filter).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Browse the wider library'));
  await waitFor(()=>expect(api.filter).toHaveBeenCalledTimes(1));
  fireEvent.change(screen.getByLabelText('How do you feel?'),{target:{value:'strength'}});
  const list=screen.getByRole('list');
  expect(within(list).getByText('Strength with small weights')).toBeVisible();
  expect(within(list).queryByText('Gentle yoga at home')).not.toBeInTheDocument();
  expect(within(list).queryByText('A mood-lifting walk')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('How do you feel?'),{target:{value:'rest'}});
  expect(screen.queryByText('Gentle yoga at home')).not.toBeInTheDocument();
  expect(screen.queryByText('Strength with small weights')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('How do you feel?'),{target:{value:'all'}});
  expect(within(screen.getByRole('list')).getAllByRole('button')).toHaveLength(3);
});

it('keeps every old source in optional depth while giving only topic-fit Ideas drafts a direct read',async()=>{
  const onSave=vi.fn();
  api.filter.mockResolvedValue([
    {id:'money-old',title:'Budgeting with a friend',category:'Career & Money',status:'PUBLISHED'},
    {id:'strength',title:'Strength with small weights',category:'Fitness',status:'PUBLISHED'},
  ]);
  render(<FocusedLifestyleRooms active editorialPreview user={{id:'alice'}} shellItems={[]} toCard={row=>({...row,type:'article',_raw:row,saveable:!row.editorial_local,body:[row.lede].filter(Boolean)})} isSaved={()=>false} onSave={onSave} onClose={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText('Room'),{target:{value:'Money'}});
  expect(api.filter).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Browse unreviewed library'));
  await waitFor(()=>expect(api.filter).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('button',{name:/The payment you forgot about/})).toBeVisible();
  const older=screen.getByText(/Browse unreviewed library/).closest('details');
  expect(older.open).toBe(true);
  expect(await within(older).findByText('Budgeting with a friend')).toBeVisible();
  expect(within(older).queryByText('Strength with small weights')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/The payment you forgot about/}));
  expect(screen.getByRole('heading',{name:'The payment you forgot about'})).toBeVisible();
  expect(screen.getByText(/Stopping a Direct Debit at your bank/)).toBeVisible();
  expect(screen.getByText('Ideas original · published version available')).toBeVisible();
  expect(screen.getByRole('link',{name:'Open published version'})).toHaveAttribute('href','/LifestyleDetail?id=6aecc8647e43d87b9a6613ee&from=ideas-good&room=Money&topic=all');
  expect(screen.getByRole('link',{name:/MoneyHelper · regular payments and cancellation/})).toHaveAttribute('href','https://www.moneyhelper.org.uk/en/everyday-money/banking/direct-debits-and-standing-orders');
  expect(screen.queryByRole('button',{name:'Save'})).not.toBeInTheDocument();
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:/Back to Money/}));
  fireEvent.change(screen.getByLabelText('Room'),{target:{value:'Kindred'}});
  expect(screen.getByRole('button',{name:/The plans you actually want to keep/})).toBeVisible();
  expect(screen.getByRole('link',{name:'Open published version'})).toHaveAttribute('href','/LifestyleDetail?id=6ae4ce185898ccc64e34654b&from=ideas-good&room=Kindred&topic=friend');
  fireEvent.change(screen.getByLabelText('Room'),{target:{value:'Delight'}});
  expect(screen.queryByRole('button',{name:/Your day off is not a performance review/})).not.toBeInTheDocument();
  expect(screen.queryByRole('link',{name:'Open published version'})).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('What do you fancy?'),{target:{value:'surprise'}});
  expect(screen.getByRole('button',{name:/Your day off is not a performance review/})).toBeVisible();
  const href='/LifestyleDetail?id=6aecc863838ff7bd87937bc9&from=ideas-good&room=Delight&topic=surprise';
  expect(screen.getByRole('link',{name:'Open published version'})).toHaveAttribute('href',href);
  fireEvent.click(screen.getByRole('button',{name:/Your day off is not a performance review/}));
  expect(screen.getByRole('link',{name:'Open published version'})).toHaveAttribute('href',href);
  expect(screen.queryByText(/unreviewed/)).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Save'})).not.toBeInTheDocument();
});

const firstPieces = [
  ['Mirror','The outfit already in your wardrobe','The point isn\'t to dress for a mood'],
  ['Move','Ten minutes, your rules','an invitation, not a test'],
  ['Curious','Why stars twinkle and planets show off','Curiosity is allowed to stop'],
  ['Nest','One corner, five minutes','A place you can use tonight'],
  ['Tonight','The day can stop here','Tonight\'s chapter and your Sky'],
  ['Becoming','A small yes that sounds like yours','Thursdays and window seats'],
  ['Make','A five-minute paper garden','The making was the point'],
  ['Outside','The outdoors, from where you are','You do not need to grow anything'],
];

it.each(firstPieces)('opens and returns from the complete %s Ideas first piece without a false Save',async(room,title,ending)=>{
  const onSave=vi.fn();
  render(<FocusedLifestyleRooms active editorialPreview user={{id:'alice'}} shellItems={[]}
    toCard={row=>({...row,type:'article',_raw:row,saveable:!row.editorial_local,body:[row.lede].filter(Boolean)})}
    isSaved={()=>false} onSave={onSave} onClose={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText('Room'),{target:{value:room}});
  const first=screen.getByRole('button',{name:new RegExp(title)});
  expect(first).toBeVisible();
  fireEvent.click(first);
  expect(screen.getByRole('heading',{name:title})).toBeVisible();
  expect(screen.getByText(new RegExp(ending))).toBeVisible();
  expect(screen.getByText(/Ideas draft · Guide · unreviewed/)).toBeVisible();
  expect(screen.queryByRole('link',{name:'Open published version'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Save'})).not.toBeInTheDocument();
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:new RegExp(`Back to ${room}`)}));
  expect(screen.getByRole('button',{name:new RegExp(title)})).toBeVisible();
});

it('does not serve a first piece for the wrong selected topic',()=>{
  render(<FocusedLifestyleRooms active editorialPreview user={{id:'alice'}} shellItems={[]}
    toCard={row=>row} isSaved={()=>false} onSave={vi.fn()} onClose={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText('Room'),{target:{value:'Mirror'}});
  expect(screen.getByRole('button',{name:/The outfit already in your wardrobe/})).toBeVisible();
  fireEvent.change(screen.getByLabelText('What do you fancy?'),{target:{value:'soft'}});
  expect(screen.queryByRole('button',{name:/The outfit already in your wardrobe/})).not.toBeInTheDocument();
  expect(screen.getByRole('button',{name:/An outfit you can live in/})).toBeVisible();
});

it('keeps the old rotating idea action reachable from a specific topic without calling it topic-fit',()=>{
  render(<FocusedLifestyleRooms active visualEdition user={{id:'alice'}} shellItems={[]}
    toCard={row=>row} isSaved={()=>false} onSave={vi.fn()} onClose={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText('Room'),{target:{value:'Move'}});
  fireEvent.change(screen.getByLabelText('How do you feel?'),{target:{value:'rest'}});
  expect(screen.getByText(/Rest\. If moving sounds good later/)).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:/Surprise me/}));
  expect(screen.getByLabelText('How do you feel?')).toHaveValue('all');
  expect(screen.getByRole('button',{name:/Another idea/})).toBeVisible();
});

it.each([
  ['Mirror','soft','An outfit you can live in','Nobody else can feel your clothes for you'],
  ['Move','rest','No workout. No speech.','The room will be here another day'],
  ['Kindred','solitude','A date with your own company','You selected Just solitude'],
  ['Curious','arts','Stay with one work of art','not a quiz in expensive vocabulary'],
  ['Delight','music','Give one song the whole room','One song can simply be one song'],
  ['Nest','cooking','A supper from what you have','information, not a challenge'],
  ['Becoming','boundaries','A short no is a whole sentence','leave it here'],
])('opens the full alternate %s/%s Ideas edition and returns', (room,topic,title,ending)=>{
  render(<FocusedLifestyleRooms active editorialPreview user={{id:'alice'}} shellItems={[]}
    toCard={row=>({...row,type:'article',_raw:row,saveable:false,body:[row.lede]})}
    isSaved={()=>false} onSave={vi.fn()} onClose={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText('Room'),{target:{value:room}});
  fireEvent.change(screen.getByLabelText(room==='Move'?'How do you feel?':room==='Kindred'?'What’s your heart asking for?':'What do you fancy?'),{target:{value:topic}});
  fireEvent.click(screen.getByRole('button',{name:new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))}));
  expect(screen.getByText(new RegExp(ending))).toBeVisible();
  expect(screen.queryByRole('button',{name:'Save'})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:new RegExp(`Back to ${room}`)}));
  expect(screen.getByRole('button',{name:new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))})).toBeVisible();
});

it('changes the first action with the chosen topic while keeping older sources optional',()=>{
  render(<FocusedLifestyleRooms active visualEdition user={{id:'alice'}} shellItems={[]}
    toCard={row=>row} isSaved={()=>false} onSave={vi.fn()} onClose={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText('Room'),{target:{value:'Move'}});
  fireEvent.change(screen.getByLabelText('How do you feel?'),{target:{value:'rest'}});
  expect(screen.getByText('Rest. If moving sounds good later, the room will still be here.')).toBeVisible();
  expect(screen.queryByText(/Take the stairs like you mean it/)).not.toBeInTheDocument();
  expect(api.filter).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Room'),{target:{value:'Kindred'}});
  fireEvent.change(screen.getByLabelText('What’s your heart asking for?'),{target:{value:'solitude'}});
  expect(screen.getByText(/Keep this bit of time for yourself/)).toBeVisible();
  expect(screen.queryByText(/Send the friend you miss/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Room'),{target:{value:'Nest'}});
  fireEvent.change(screen.getByLabelText('What do you fancy?'),{target:{value:'cooking'}});
  expect(screen.getByText(/Check what is in the cupboard/)).toBeVisible();
  expect(screen.queryByText(/Clear the spot where you actually sit/)).not.toBeInTheDocument();
});
