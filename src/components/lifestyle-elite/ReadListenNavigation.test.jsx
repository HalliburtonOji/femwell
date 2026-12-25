import React from 'react';
import {beforeEach,describe,it,expect,vi} from 'vitest';
import {render,screen,fireEvent,within} from '@testing-library/react';
import {MemoryRouter,useLocation,useNavigate} from 'react-router-dom';
import { authoredJoyId } from './finishLifestyle';
import Lifestyle from '@/pages/LifestyleElite';
const api=vi.hoisted(()=>({rows:vi.fn(),empty:vi.fn()}));
vi.mock('@/api/base44Client',()=>({base44:{auth:{me:async()=>({id:'owner'})},functions:{invoke:async()=>({data:{items:[]}})},entities:new Proxy({},{get:(_,name)=>({filter:name==='LifestyleItems' ? api.rows : api.empty,subscribe:()=>()=>{}})})}}));
vi.mock('./SelectedLifestyleHeader',()=>({default:()=>null,SelectedRoomDetail:()=>null}));
function Destination(){const location=useLocation();return <output aria-label="Actual destination">{location.pathname}{location.search}</output>;}
beforeEach(()=>{api.empty.mockResolvedValue([]);api.rows.mockImplementation(async query=>(query.media_type && query.media_type !== 'ARTICLE') || (query.content_type && query.content_type !== 'ARTICLE') ? [] : [{id:'exact-read',title:'A complete source',summary:'The actual source hook.',lede:'Source words.',provider:'FEMWELL_AI',content_type:'ARTICLE',media_type:'ARTICLE',status:'PUBLISHED'}]);vi.spyOn(globalThis,'fetch').mockResolvedValue({ok:true,json:async()=>({results:[]})});window.history.replaceState({},'', '/Lifestyle?section=read');});
describe('read navigation within the existing app document',()=>{
  it('opens the exact article in the clean Lifestyle reader without changing its source identity',async()=>{
    render(<MemoryRouter initialEntries={['/Lifestyle?section=read']}><Lifestyle/><Destination/></MemoryRouter>);
    fireEvent.click(await screen.findByText('Browse older reads · 1'));
    await screen.findByRole('button',{name:/A complete source.*Read/}, {timeout:15000});
    fireEvent.click(screen.getByRole('button',{name:/A complete source.*Read/}));
    expect(await screen.findByRole('dialog',{name:'A complete source'})).toHaveTextContent('Source words.');
    expect(screen.getByLabelText('Actual destination')).toHaveTextContent('/Lifestyle?section=read');
  });
});

it('opens each exact planned joy on the same mounted route, including a repeated visit', async () => {
  const first = 'Ten minutes outside, no phone';
  const second = 'Dance to one song in the kitchen';
  const url = title => '/Lifestyle?section=good&joy=' + authoredJoyId('try', title);
  function Arrival() {
    const navigate = useNavigate();
    return <><button onClick={() => navigate(url(second))}>Next joy</button><Lifestyle /></>;
  }
  render(<MemoryRouter initialEntries={[url(first)]}><Arrival /></MemoryRouter>);
  const initial = await screen.findByRole('dialog', { name: first }, { timeout: 12000 });
  fireEvent.click(within(initial).getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByRole('button', { name: 'Next joy' }));
  const following = await screen.findByRole('dialog', { name: second });
  fireEvent.click(within(following).getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByRole('button', { name: 'Next joy' }));
  expect(await screen.findByRole('dialog', { name: second })).toBeVisible();
}, 18000);
