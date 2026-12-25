import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { X, CalendarDays } from 'lucide-react';
import { Link, useInRouterContext } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { isoDay } from '@/components/lifestyle/dailyStory';
import { confirmCreate } from '@/components/planner-elite/plannerDay';
import { settingsAccount } from '@/components/profile/profileData';
import { withTimeout } from '@/utils/safeEntity';

export function plannedRows(request, date, time, minutes, spacing) {
  const checkpoints = request.club?.checkpoints;
  const items = checkpoints ? checkpoints : [request];
  return items.map((item, index) => {
    const day = new Date(`${date}T12:00:00`); day.setDate(day.getDate() + index * Number(spacing));
    return { title:checkpoints ? `Book club · ${item.label}` : request.title,
      date:isoDay(day), time, source:request.source || 'lifestyle',
      ref:checkpoints ? `club:${request.club.pick_key}` : request.ref,
      category:checkpoints || request.source === 'books' ? 'personal' : 'wellbeing',
      notes:`d:${minutes};${checkpoints ? request.club.title : 'From Lifestyle'}${item.label ? ` · ${item.label}` : ''}${request.mainCalm ? ';view:main-calm' : request.preview ? ';view:calm' : ''}`,
      repeat:'once', is_completed:false };
  });
}

function failedPlan(value) {
  return value?.error || value?.failed || value?.partial || value?.ok === false || value?.success === false;
}

export function acknowledgesPlan(saved, row, ownerId) {
  return typeof saved?.id === 'string' && !!saved.id.trim() && saved.id.trim() === saved.id &&
    !failedPlan(saved) && saved.user_id === ownerId &&
    ['title', 'source', 'ref', 'date', 'time', 'notes', 'category', 'repeat', 'is_completed']
      .every(key => saved[key] === row[key]);
}

export default function LifestylePlanSheet({ active = true, ownerId, request, onFinish }) {
  const key = JSON.stringify([ownerId, request.source, request.ref, request.title, request.club, request.mainCalm, request.preview]);
  return <PlanDialog key={key} active={active} ownerId={ownerId} request={request} onFinish={onFinish}/>;
}

function PlanDialog({ active, ownerId, request, onFinish }) {
  const routed = useInRouterContext();
  const [date,setDate]=useState(()=>isoDay());
  const [time,setTime]=useState('19:00');
  const [minutes,setMinutes]=useState(15);
  const [spacing,setSpacing]=useState(7);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  const [complete,setComplete]=useState(false);
  const [changed,setChanged]=useState(false);
  const accepted=useRef(new Map());
  const submitted=useRef(new Map());
  const pendingRef=useRef(false);
  const dialog=useRef(null);
  const heading=useRef(null);
  const opener=useRef(null);
  const currentActive=useRef(active);
  const session = useRef(0);
  currentActive.current=active;
  useLayoutEffect(()=>{
    if(!active)return;
    session.current++;
    const element=dialog.current;
    if(!opener.current && document.activeElement && document.activeElement!==document.body)opener.current=document.activeElement;
    if(typeof element.showModal==='function') element.showModal();
    else element.setAttribute('open','');
    heading.current?.focus({preventScroll:true});
    const oldOverflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return ()=>{
      session.current++;
      if(element.open){if(typeof element.close==='function')element.close();else element.removeAttribute('open');}
      document.body.style.overflow=oldOverflow;
      if(currentActive.current)queueMicrotask(()=>{
        const target=opener.current?.isConnected ? opener.current : document.querySelector('.fw-ff-sections button[aria-pressed="true"]');
        target?.focus?.({preventScroll:true});
      });
    };
  },[active]);
  const rows=useMemo(()=>plannedRows(request,date,time,minutes,spacing),[request,date,time,minutes,spacing]);
  const submit=async event=>{
    event.preventDefault(); if(!active || pendingRef.current || !rows.length) return;
    const ticket = session.current;
    const checkSession = () => {
      if (ticket !== session.current) throw new Error('Plan closed');
    };
    pendingRef.current=true; setPending(true); setError('');
    try {
      if (!ownerId) throw new Error('Account unavailable');
      await settingsAccount(ownerId);
      for(const [index,row] of rows.entries()) {
        checkSession();
        if(accepted.current.has(index)) continue;
        const stamp = new Date().toISOString();
        const payload = { ...row, user_id: ownerId, created_at: stamp, updated_at: stamp };
        const actual = await confirmCreate('PlannerItems', payload, index, submitted.current, async id => {
          checkSession();
          const query = id ? { id, user_id: ownerId }
            : { user_id: ownerId, date: row.date, created_at: submitted.current.get(index).createdAt };
          const result = await withTimeout(base44.entities.PlannerItems.filter(query, undefined, 2), 5000, 'Planner');
          await settingsAccount(ownerId);
          checkSession();
          if (!Array.isArray(result) || failedPlan(result) || result.length !== 1 ||
              (id && result[0]?.id !== id)) throw new Error('Plan unavailable');
          return result;
        }, saved => acknowledgesPlan(saved, row, ownerId));
        accepted.current.set(index, actual.id);
      }
      checkSession();
      setComplete(true);
    } catch (failure) {
      if (failure?.message === 'Account changed') setChanged(true);
      setError(accepted.current.size ? `${accepted.current.size} of ${rows.length} confirmed. Retry checks the remaining plans.` : 'Couldn’t confirm your plan. Your chosen time is still here.');
    } finally { pendingRef.current=false; setPending(false); }
  };
  const destination = complete ? '/Planner?' + new URLSearchParams({ date, item: accepted.current.get(0) }) : '';
  const openPlanner = event => {
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0) onFinish(true, 'planner');
  };
  return <dialog ref={dialog} className="fw-lifestyle-plan fw-sheet-safe" aria-labelledby="lifestyle-plan-title"
    onCancel={event=>{event.preventDefault();if(active && !pendingRef.current)onFinish(complete);}}
    onKeyDown={event=>{
      if(event.key!=='Tab')return;
      const controls=[...event.currentTarget.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),[tabindex]')]
        .filter(node=>node.tabIndex>=0 && node.getClientRects().length && !node.closest('[inert]'));
      const first=controls[0],last=controls.at(-1);
      if(!first){event.preventDefault();heading.current?.focus();}
      else if(event.shiftKey && (document.activeElement===first || document.activeElement===heading.current)){event.preventDefault();last.focus();}
      else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first.focus();}
    }}>
      <button type="button" aria-label="Close planning" className="fw-plan-close" disabled={pending} onClick={()=>onFinish(complete)}><X size={20}/></button>
      <div className="fw-plan-eyebrow"><CalendarDays size={16}/> A little room in your day</div>
      <h2 ref={heading} tabIndex={-1} id="lifestyle-plan-title">{changed ? 'Account changed' : complete ? 'It’s in your planner' : 'Plan a time'}</h2>
      {!changed && <p>{request.club?.title || request.title}</p>}
      {changed ? <p role="alert">Close this plan and start again with your current account.</p> : complete ? <>
        <p>{rows.length===1 ? `${date} · ${time} · ${minutes} minutes` : `${rows.length} reading checkpoints, starting ${date} at ${time}.`}</p>
        <div className="fw-plan-actions">
          <button onClick={()=>onFinish(true)}>Back to Lifestyle</button>
          {routed ? <Link to={destination} state={{ lifestylePlan: true }} onClick={openPlanner}>Open planner</Link>
            : <a href={destination}>Open planner</a>}
        </div>
      </> : <form onSubmit={submit}>
        <fieldset disabled={pending || submitted.current.size>0 || accepted.current.size>0}>
          <label>Day<input type="date" required value={date} onChange={e=>setDate(e.target.value)}/></label>
          <label>Time<input type="time" required value={time} onChange={e=>setTime(e.target.value)}/></label>
          <label>Minutes<select value={minutes} onChange={e=>setMinutes(Number(e.target.value))}>{[5,15,30,60].map(n=><option key={n} value={n}>{n} minutes</option>)}</select></label>
          {request.club && <label>Space checkpoints<select value={spacing} onChange={e=>setSpacing(Number(e.target.value))}>{[7,10,14].map(n=><option key={n} value={n}>Every {n} days</option>)}</select></label>}
        </fieldset>
        {request.club && <ol className="fw-plan-checkpoints">{rows.map((row,i)=><li key={i}><span>{row.title}</span><time>{row.date} · {row.time}</time></li>)}</ol>}
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={pending || !rows.length}>{pending ? 'Saving…' : error ? 'Retry remaining plans' : 'Save plan'}</button>
      </form>}
  </dialog>;
}
