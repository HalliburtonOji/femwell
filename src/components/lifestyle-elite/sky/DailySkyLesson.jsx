import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { keepSkyNote, readPrivateNotes } from "./skyNoteReceipt";
import { ArrowLeft, ArrowRight, Bookmark, Check, PenLine, Play, Pause, Moon } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { saveItem, removeSavedItem, parseSavedMeta } from "@/lib/savedItems";
import { Card, Eyebrow, Title, Body } from "@/components/brand/cleanKit";
import SkyMeaning from "./SkyMeaning";
import { MoonLesson } from "./CelestialSky";
import { findSkyPiece, dailyBulletinDeck, dailyLessonDeck, localSkyDay, skyLessonKey, skyLessonRoute } from "./skyLessons";
import "./DailySkyLesson.css";
import SkyWorldDetails from "../SkyWorldDetails";
import { readSkyOwnedRows, safeSkySavedReturn } from "./skySourceContracts";
import { usePodcastPlayer } from "@/hooks/usePodcastPlayer";
import { SKY_SHORT_LISTEN_IDEA, skyShortListenKey, skyShortListenRoute } from "./skyShortListenIdeas";
import { savedReturnRoute } from "@/lib/savedCollections";

async function requireSkyOwner(userId) {
  const current = await base44.auth.me();
  if (!userId || current?.id !== userId) throw new Error("Sky account changed");
}

export function useLessonSaves(userId) {
  const [collection,setCollection] = useState({owner:userId,rows:[]});
  const [error,setError] = useState(false);
  const [loading,setLoading] = useState(!!userId);
  const [attempt,setAttempt] = useState(0);
  useEffect(()=>{
    let cancelled = false;
    if(!userId){setCollection({owner:null,rows:[]});setError(false);setLoading(false);return;}
    setCollection(previous=>previous.owner===userId ? previous : {owner:userId,rows:[]});setLoading(true);setError(false);
    (async()=>{
      const rows=[],seen=new Set();
      for(let skip=0;;skip+=150){
        const filter={user_id:userId,item_type:"LIFESTYLE"};
        const page=await (skip ? base44.entities.SavedItems.filter(filter,"-created_at",150,skip) : base44.entities.SavedItems.filter(filter,"-created_at",150));
        if(cancelled)return;
        if(!Array.isArray(page))throw new Error("No saved collection returned");
        const fresh=page.filter(row=>!seen.has(row.id));
        fresh.forEach(row=>{seen.add(row.id);if(row.user_id===userId && parseSavedMeta(row).kind==="sky-lesson")rows.push(row);});
        if(page.length<150)return rows;
        if(!fresh.length)throw new Error("Saved pagination did not advance");
      }
    })().then(rows=>{if(!cancelled && rows){setCollection({owner:userId,rows});setError(false);}})
      .catch(()=>{if(!cancelled)setError(true);}).finally(()=>{if(!cancelled)setLoading(false);});
    return ()=>{cancelled=true;};
  },[userId,attempt]);
  useEffect(()=>{const refresh=()=>setAttempt(n=>n+1);window.addEventListener("fw_sky_lesson_saved",refresh);return()=>window.removeEventListener("fw_sky_lesson_saved",refresh);},[]);
  return {rows:collection.owner===userId ? collection.rows : [],error,loading:loading || collection.owner!==userId,retry:()=>setAttempt(n=>n+1)};
}

export function SavedSkyLessons({userId,direction,onCount,previewRoute,human=false,ownedState=null,compactEmpty=false}) {
  // Main Lifestyle already owns this exact Sky collection. Reuse its edition
  // instead of paging the same SavedItems again merely to render Yours.
  const ownState=useLessonSaves(ownedState ? null : userId);
  const {rows,error,loading,retry}=ownedState || ownState;
  useEffect(()=>{if(onCount)onCount(loading || error ? 0 : rows.length);},[rows,loading,error,onCount]);
  const content=<Card className="daily-sky saved-sky-lessons" style={{marginTop:20}}>
    <Eyebrow cw="lavender" align="left">Your sky keepsakes</Eyebrow><Title align="left" size={26}>Little things you kept.</Title>
    {loading ? <p role="status">Opening your Sky keepsakes…</p> : error ? <><p role="alert">Your Sky keepsakes couldn’t load.</p><button onClick={retry}>Try again</button></> : rows.length ? rows.map(row=>{
      const meta=parseSavedMeta(row);const lesson=findSkyPiece(meta.lessonId,meta.lessonVersion);
      const fallback=skyLessonRoute({id:meta.lessonId || "unavailable",version:meta.lessonVersion || "unknown"},direction,previewRoute);
      const href=meta.shortListenId ? savedReturnRoute(row) || fallback : lesson ? skyLessonRoute(lesson,direction,previewRoute) : safeSkySavedReturn(meta.route,fallback);
      return <a className="saved-sky-row" key={row.id} href={href}><span>{row.title}{!lesson && <small className="daily-sky-edition">Saved edition · unavailable</small>}</span><ArrowRight size={16} aria-hidden="true"/></a>;
    }) : <Body>{human ? "Keep a Sky piece and you’ll find it here." : "Your saved Sky lessons will settle here. No collection invented on your behalf."}</Body>}
    <a className="daily-sky-link" href={`/Saved?tab=LIFESTYLE${["/CalmLifestyleDemo", "/Lifestyle"].includes(previewRoute) ? "&appearance=calm" : ""}${previewRoute === "/Lifestyle" ? "&from=lifestyle-main" : ""}`}>All your Lifestyle saves</a>
  </Card>;
  return compactEmpty && !loading && !error && !rows.length
    ? <details className="fw-calm-more fw-sky-keeps-empty"><summary>Sky keepsakes · a place for later</summary><div className="fw-calm-more-content">{content}</div></details>
    : content;
}

export default function DailySkyLesson({userId,moon,direction="letter",previewRoute,human=false,calmLayout=false}) {
  return <LessonDeck key={userId || "signed-out"} userId={userId} moon={moon} direction={direction} previewRoute={previewRoute} human={human} calmLayout={calmLayout}/>;
}
function LessonDeck({userId,moon,direction,previewRoute,human,calmLayout}) {
  const player=usePodcastPlayer({ live: false });
  const [day,setDay]=useState(()=>localSkyDay());
  const [nextDay,setNextDay]=useState(null);
  const params=useRef(new URLSearchParams(window.location.search));
  const [exact,setExact]=useState(()=>params.current.get("lesson"));
  const requestedVersion=params.current.get("lessonVersion");
  const requestedShortId=params.current.get("listen");
  const requestedShortVersion=params.current.get("listenVersion");
  const requestedPiece=exact ? findSkyPiece(exact,requestedVersion) : null;
  const unavailable=exact && !requestedPiece;
  const bulletinMode=calmLayout || requestedPiece?.kind==="bulletin";
  // Halli approved the human Bulletin edition on main; the route still owns
  // exact save/source/back links and is never rewritten to an Ideas path.
  const humanEdition=["/CalmLifestyleDemo","/Lifestyle"].includes(previewRoute);
  const deck=bulletinMode ? dailyBulletinDeck(day,unavailable ? null : exact,humanEdition) : dailyLessonDeck(day,unavailable ? null : exact);
  const [index,setIndex]=useState(0);
  const [lessonHeight,setLessonHeight]=useState(null);
  const track=useRef(null);
  const sectionRef=useRef(null);
  const saving=useRef(false);
  const active=useRef(true);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  useEffect(()=>{
    if(window.location.hash!=="#daily-sky-lesson")return;
    const arrival=window.location.href;
    let interrupted=false;
    const interrupt=()=>{interrupted=true;};
    ["pointerdown","touchstart","wheel","keydown"].forEach(name=>window.addEventListener(name,interrupt,{passive:true}));
    // The routed room appears after the browser's first native hash lookup.
    // Land on its actual section once, without overriding a user's first move.
    const timer=window.setTimeout(()=>{if(!interrupted && window.location.href===arrival) sectionRef.current?.scrollIntoView?.({block:"start",behavior:"auto"});},90);
    return()=>{window.clearTimeout(timer);["pointerdown","touchstart","wheel","keydown"].forEach(name=>window.removeEventListener(name,interrupt));};
  },[]);
  const [busy,setBusy]=useState(false);
  const [operation,setOperation]=useState("");
  const [confirmed,setConfirmed]=useState({});
  const [status,setStatus]=useState("");
  const {rows:saves,error:saveReadError,loading:saveLoading,retry:retrySaves}=useLessonSaves(userId);
  const [writing,setWriting]=useState(false);
  const [drafts,setDrafts]=useState({});
  const [notes,setNotes]=useState([]);
  const [notesError,setNotesError]=useState(false);
  const [notesAttempt,setNotesAttempt]=useState(0);
  const lesson=deck[index] || deck[0];
  const availableShort=previewRoute==="/CalmLifestyleDemo" && lesson.id===SKY_SHORT_LISTEN_IDEA.parentBulletinId ? SKY_SHORT_LISTEN_IDEA : null;
  const shortListen=availableShort && (!requestedShortId || requestedShortId===availableShort.id && requestedShortVersion===String(availableShort.version)) ? availableShort : null;
  const shortUnavailable=index===0 && !!requestedShortId && !shortListen;
  const shortKey=shortListen ? skyShortListenKey(shortListen) : null;
  const listenActive=shortListen && player?.currentEpisode?.id===shortKey;
  const key=skyLessonKey(lesson);
  const kept=confirmed[key] ?? saves.some(row=>row.item_id===key);
  const shortKept=shortKey ? confirmed[shortKey] ?? saves.some(row=>row.item_id===shortKey) : false;
  const draft=drafts[key] || "";
  const lessonNotes=notes.filter(note=>note.user_id===userId && note.content_key===key);

  useEffect(()=>{
    const active=track.current?.children[index];
    if(!active)return;
    const measure=()=>{const height=active.getBoundingClientRect().height;if(height>0)setLessonHeight(Math.ceil(height));};
    measure();
    if(typeof ResizeObserver==="undefined")return;
    const observer=new ResizeObserver(measure);observer.observe(active);
    return()=>observer.disconnect();
  },[index,key]);

  useEffect(()=>{const check=()=>{const current=localSkyDay();setNextDay(current!==day ? current : null);};document.addEventListener("visibilitychange",check);window.addEventListener("pageshow",check);const timer=setInterval(check,60000);return()=>{document.removeEventListener("visibilitychange",check);window.removeEventListener("pageshow",check);clearInterval(timer);};},[day]);
  useEffect(()=>{
    let cancelled=false;
    if(!userId){setNotes([]);return;}
    readSkyOwnedRows(base44.entities.JournalEntries,{user_id:userId,tags:{$in:["Sky lesson"]}},"-created_date",100)
      .then(entries=>{if(!cancelled){setNotes(current=>[...current.filter(note=>note.user_id===userId && !entries.some(entry=>entry.id===note.id)),...entries]);setNotesError(false);}})
      .catch(()=>{if(!cancelled)setNotesError(true);});
    return()=>{cancelled=true;};
  },[userId,notesAttempt]);
  const go=next=>{
    if(busy)return;
    const clamped=Math.max(0,Math.min(deck.length-1,next));
    const reduced=window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    track.current?.scrollTo({left:clamped*track.current.clientWidth,behavior:reduced ? "auto" : "smooth"});
    setIndex(clamped);setStatus("");
  };
  const save=async()=>{
    if(!userId){setStatus(bulletinMode ? "Sign in to keep this." : "Sign in to keep a lesson.");return;}
    if(saving.current)return;
    saving.current=true;setBusy(true);setOperation("keep");setStatus("");
    try{
      await requireSkyOwner(userId);
      if(!active.current)return;
      if(kept){const removed=await removeSavedItem("LIFESTYLE",key,userId);if(removed && (!removed.id || removed.user_id!==userId || removed.item_id!==key))throw new Error("Lesson removal wasn't confirmed");}
      else {const saved=await saveItem({itemType:"LIFESTYLE",itemId:key,title:lesson.title,previewText:lesson.body,meta:{kind:"sky-lesson",lessonId:lesson.id,lessonVersion:lesson.version,date:day,route:skyLessonRoute(lesson,direction,previewRoute)},expectedOwnerId:userId});if(!saved?.id || saved.user_id!==userId || saved.item_id!==key)throw new Error("Lesson keep wasn't confirmed");}
      await requireSkyOwner(userId);
      if(!active.current)return;
      setConfirmed(current=>({...current,[key]:!kept}));
      setStatus(kept ? "Removed from your saves." : "Kept in Yours and your saved things.");
      window.dispatchEvent(new Event("fw_sky_lesson_saved"));
    }catch{if(active.current)setStatus(bulletinMode ? "That didn’t save. This piece is still here; try again." : "That didn’t save. Your lesson is still here; try again.");}
    finally{saving.current=false;if(active.current){setBusy(false);setOperation("");}}
  };
  const saveShort=async()=>{
    if(!shortListen || !shortKey)return;
    if(!userId){setStatus("Sign in to keep this short listen.");return;}
    if(saving.current)return;
    saving.current=true;setBusy(true);setOperation("short");setStatus("");
    try{
      await requireSkyOwner(userId);
      if(!active.current)return;
      if(shortKept){const removed=await removeSavedItem("LIFESTYLE",shortKey,userId);if(removed && (!removed.id || removed.user_id!==userId || removed.item_id!==shortKey))throw new Error("Short listen removal wasn't confirmed");}
      else {const saved=await saveItem({itemType:"LIFESTYLE",itemId:shortKey,title:shortListen.title,previewText:shortListen.transcript.slice(0,160),meta:{kind:"sky-lesson",lessonId:lesson.id,lessonVersion:lesson.version,shortListenId:shortListen.id,shortListenVersion:shortListen.version,route:skyShortListenRoute(shortListen,skyLessonRoute(lesson,direction,previewRoute))},expectedOwnerId:userId});if(!saved?.id || saved.user_id!==userId || saved.item_id!==shortKey)throw new Error("Short listen keep wasn't confirmed");}
      await requireSkyOwner(userId);
      if(!active.current)return;
      setConfirmed(current=>({...current,[shortKey]:!shortKept}));
      setStatus(shortKept ? "Short listen removed from your saves." : "Short listen kept in Yours and your saved things.");
      window.dispatchEvent(new Event("fw_sky_lesson_saved"));
    }catch{if(active.current)setStatus("That didn’t save. The story is still here; try again.");}
    finally{saving.current=false;if(active.current){setBusy(false);setOperation("");}}
  };
  const saveNote=async event=>{
    event.preventDefault();if(!userId || !draft.trim() || saving.current)return;
    saving.current=true;setBusy(true);setOperation("note");setStatus("");
    try{
      await requireSkyOwner(userId);
      if(!active.current)return;
      const now=new Date().toISOString();
      const record=await base44.entities.JournalEntries.create({user_id:userId,content_id:key,content_key:key,card_type:"reflection",text:draft.trim(),prompt:`What caught your eye in “${lesson.title}”?`,session_date:localSkyDay(),tags:["Sky lesson"],created_at:now,updated_at:now});
      await requireSkyOwner(userId);
      if(!active.current)return;
      if(!record?.id || record.user_id!==userId || record.content_key!==key)throw new Error("Note wasn't confirmed");
      setNotes(current=>[record,...current]);setDrafts(current=>({...current,[key]:""}));setWriting(false);setStatus(bulletinMode ? "Kept in your journal, linked to this piece." : "Kept in your journal, linked to this lesson.");
    }catch{if(active.current)setStatus("Your note didn’t save. We’ve kept your words here to try again.");}
    finally{saving.current=false;if(active.current){setBusy(false);setOperation("");}}
  };
  return <section id="daily-sky-lesson" ref={sectionRef} className="daily-sky-movement" aria-label={bulletinMode ? "Sky Bulletin" : "Daily Sky lessons"}>
    <Card className="daily-sky" role="group" aria-label={bulletinMode ? "Sky Bulletin" : "Daily sky wisdom"} aria-roledescription="carousel" style={{padding:"14px 18px",boxShadow:"none",border:"1px solid #D9C79B80",background:"linear-gradient(120deg,#fff,#F5F4F170)"}}>
      {bulletinMode ? <><div className="daily-sky-heading"><span className="daily-sky-eyebrow">Sky Bulletin</span><span className="daily-sky-date">Selected {new Date(`${day}T12:00:00`).toLocaleDateString("en-GB",{day:"numeric",month:"short"})}</span></div><p className="daily-sky-invitation">Little stories from down here. Swipe for another.</p></> : <SkyMeaning label="daily sky lessons" explanation={human ? "One new bit of sky knowledge each day. Swipe for four more; keep anything worth remembering." : "A short, authored astronomy lesson each day, using your device’s date. Swipe for four more; nothing changes automatically. Facts have sources. Personal notes and saves stay in your account. The eight Moon phases remain below."}><span className="daily-sky-heading"><span className="daily-sky-eyebrow">A little sky wisdom</span><span className="daily-sky-date">{new Date(`${day}T12:00:00`).toLocaleDateString("en-GB",{day:"numeric",month:"short"})} · astronomy</span></span></SkyMeaning>}
      {unavailable && <p role="alert" className="daily-sky-status">That saved lesson or edition is unavailable. Today’s lessons are below; your saved record remains.</p>}
      {shortUnavailable && <p role="alert" className="daily-sky-status">That saved sound edition is unavailable. Your saved record remains; the Bulletin is still here.</p>}
      <div className="daily-sky-track" ref={track} role="group" style={lessonHeight ? {height:lessonHeight} : undefined} data-busy={busy} tabIndex={busy ? -1 : 0} aria-label={bulletinMode ? "Swipeable bulletin cards" : "Swipeable lesson cards"} aria-busy={busy} onKeyDown={event=>{if(busy || event.target!==event.currentTarget)return;if(event.key==="ArrowRight"){event.preventDefault();go(index+1);}if(event.key==="ArrowLeft"){event.preventDefault();go(index-1);}}} onScroll={()=>{const el=track.current;if(el && !busy){const next=Math.round(el.scrollLeft/Math.max(el.clientWidth,1));if(next!==index){setIndex(next);setStatus("");}}}}>
        {deck.map((item,i)=><div className="daily-sky-slide" role="group" key={item.id} inert={i!==index ? "" : undefined} aria-label={`${i+1} of ${deck.length}`} aria-roledescription="slide"><h3>{item.title}</h3><p>{item.body}</p>{item.tryThis && <p className="daily-sky-try"><strong>Try noticing:</strong> {item.tryThis}</p>}</div>)}
      </div>
      {shortListen && <div className="daily-sky-short-listen" aria-label="Ideas short listen">
        <span className="daily-sky-short-mark" aria-hidden="true"><Moon size={20}/></span>
        <div className="daily-sky-short-copy"><strong>{shortListen.title}</strong><span>One small moon story · 1 minute · Ideas preview</span></div>
        <button type="button" className="daily-sky-short-play" disabled={!player || (listenActive && player.playbackStatus==="loading")} aria-label={`${listenActive && player.isPlaying ? "Pause" : listenActive && player.playbackStatus==="loading" ? "Loading" : "Play"} ${shortListen.title}`} onClick={()=>{if(listenActive)player.togglePlay();else player?.play({id:shortKey,title:shortListen.title,source_name:"FemWell · Sky",audio_url:shortListen.audioUrl,duration_seconds:shortListen.durationSeconds,save_progress:false});}}>{listenActive && player.isPlaying ? <Pause size={18} fill="currentColor"/> : <Play size={18} fill="currentColor"/>}</button>
        <button type="button" className="daily-sky-short-keep" disabled={busy || saveLoading || saveReadError} aria-pressed={shortKept} onClick={saveShort}><Bookmark size={15}/>{shortKept ? "Story kept · undo" : operation==="short" ? "Keeping story…" : "Keep this story"}</button>
        <details className="daily-sky-short-transcript"><summary>Read the whole story</summary>{shortListen.transcript.split("\n\n").map((paragraph,i)=><p key={i}>{paragraph}</p>)}</details>
        {listenActive && player?.error && <p role="alert" className="daily-sky-status">{player.error}</p>}
      </div>}
      <div className="daily-sky-controls"><button type="button" disabled={index===0 || busy} aria-label={bulletinMode ? "Previous sky bulletin" : "Previous sky lesson"} onClick={()=>go(index-1)}><ArrowLeft size={18}/></button><span className="daily-sky-position"><span aria-live="polite" aria-atomic="true">{index+1} / {deck.length} · {index===0 && !exact ? bulletinMode ? "selected for today" : "today’s lesson" : "keep exploring"}</span>{lesson.source && <a className="daily-sky-source" href={lesson.source} target="_blank" rel="noreferrer">{lesson.source.includes("rmg.co.uk") ? "Royal Observatory" : "NASA"} · the facts</a>}</span><button type="button" disabled={index===deck.length-1 || busy} aria-label={bulletinMode ? "Next sky bulletin" : "Next sky lesson"} onClick={()=>go(index+1)}><ArrowRight size={18}/></button></div>
      <div className="daily-sky-actions"><button type="button" disabled={busy || saveLoading || saveReadError} aria-pressed={kept} onClick={save}>{kept ? <Check size={15}/> : <Bookmark size={15}/>} {operation==="keep" ? "Keeping…" : kept ? shortListen ? "Bulletin kept · undo" : "Kept · undo" : shortListen ? "Keep Bulletin" : "Keep this"}</button><button type="button" disabled={busy} aria-expanded={writing} onClick={()=>{setWriting(!writing);setStatus(userId ? "" : "Sign in to keep a private note.");}}><PenLine size={15}/> A private note</button></div>
      {direction === "petal-press" && <a className="daily-sky-link" href={`/Community?room=lounge&seed=${encodeURIComponent(`${lesson.title}\n\nhttps://femwells.com${skyLessonRoute(lesson,direction,previewRoute)}`)}`}>{bulletinMode ? "Take this to the lounge" : "Take this lesson to the lounge"}</a>}
      {saveReadError && <p className="daily-sky-status" role="alert">Your saves couldn’t load. <button onClick={retrySaves}>Try again</button></p>}
      {writing && userId && <form onSubmit={saveNote} className="daily-sky-form"><label htmlFor="sky-lesson-note">What caught your eye?</label><textarea id="sky-lesson-note" value={draft} readOnly={busy} maxLength={4000} onChange={event=>setDrafts(current=>({...current,[key]:event.target.value}))} rows={3}/><div><button type="submit" disabled={busy || !draft.trim()}>Keep in journal</button><button type="button" disabled={busy} onClick={()=>setWriting(false)}>Close · keep draft</button></div><p>{bulletinMode ? "Your words, kept with this piece." : human ? "Your words, kept with this lesson." : "Only your words are saved. This lesson keeps the link."}</p></form>}
      {lessonNotes.map((note,i)=><details key={note.id} className="daily-sky-kept-note"><summary>{i===0 ? bulletinMode ? "Your note on this piece" : "Your note on this lesson" : `Earlier note · ${note.session_date || (bulletinMode ? "this piece" : "this lesson")}`}</summary><p>{note.text}</p><a href={`/Journal?entry=${encodeURIComponent(note.id)}&content_key=${encodeURIComponent(key)}`}>Open this journal note</a></details>)}
      {notesError && <p className="daily-sky-status">Your notes couldn’t load. <button onClick={()=>setNotesAttempt(n=>n+1)}>Retry notes</button></p>}
      {status && <p role="status" className="daily-sky-status">{status}</p>}
      {nextDay && <><button className="daily-sky-link" disabled={busy || (writing && !!draft.trim())} onClick={()=>{const current=localSkyDay();setNextDay(null);if(current===day)return;setDay(current);setExact(null);["lesson","lessonVersion","listen","listenVersion"].forEach(name=>params.current.delete(name));const url=new URL(window.location.href);["lesson","lessonVersion","listen","listenVersion"].forEach(name=>url.searchParams.delete(name));window.history.replaceState(window.history.state,"",url);go(0);}}>{bulletinMode ? "See today’s selection" : "Read today’s new lesson"}</button>{writing && !!draft.trim() && <p className="daily-sky-status">Today can wait. Save or close your note first.</p>}</>}
    </Card>
    {human && <SkyWorldDetails direction={direction}/>}
    {calmLayout ? <details className="fw-calm-depth"><summary>Moon field guide</summary><MoonLesson moon={moon}/></details> : <MoonLesson moon={moon}/>}
  </section>;
}

// The existing SkyNote store, carried into the continuous demo; no new diary system.
export function PrivateSkyNotes({userId,moon}) {
  return <PrivateSkyNotesBody key={userId || "signed-out"} userId={userId} moon={moon}/>;
}
function PrivateSkyNotesBody({ userId, moon }) {
  const [notes, setNotes] = useState([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const active = useRef(false);
  const pending = useRef(null);
  const writing = useRef(false);

  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const current = () => active.current && !cancelled;
    readPrivateNotes(userId, current).then(rows => {
      if (!current()) return;
      setNotes(previous => [...previous.filter(note => !rows.some(row => row.id === note.id)), ...rows]);
      setError(false);
    }).catch(() => { if (current()) setError(true); });
    return () => { cancelled = true; };
  }, [userId, attempt]);

  const write = async event => {
    event.preventDefault();
    if (!userId || writing.current || !draft.trim()) return;
    writing.current = true;
    setBusy(true);
    setStatus("");
    try {
      const row = await keepSkyNote(userId, draft.trim(), moon?.name, pending, () => active.current);
      if (!active.current) return;
      setNotes(previous => [row, ...previous.filter(note => note.id !== row.id)]);
      setDraft("");
      setStatus("A moment kept in your Sky diary.");
    } catch {
      if (active.current) setStatus("Couldn’t confirm this note. Your words are still here. Try again.");
    } finally {
      writing.current = false;
      if (active.current) setBusy(false);
    }
  };
  return (
    <Card className="daily-sky" style={{ marginTop: 18, padding: "18px" }}>
      <Eyebrow cw="lavender" align="left">In your own words</Eyebrow>
      <Title align="left" size={26}>A moment under this sky.</Title>
      <form className="daily-sky-form" onSubmit={write}>
        <label htmlFor="private-sky-note">Anything you’d like to keep?</label>
        <textarea id="private-sky-note" readOnly={busy || !!pending.current} rows={2} maxLength={4000}
          value={draft} onChange={event => setDraft(event.target.value)} />
        <button disabled={!userId || busy || !draft.trim()}>{busy ? "Keeping…" : "Keep in Sky diary"}</button>
      </form>
      {!userId && <p>Sign in to keep your own notes.</p>}
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">Your diary couldn’t load. <button onClick={() => setAttempt(n => n + 1)}>Try again</button></p>}
      {notes.slice(0, 2).map(note => <details key={note.id} className="daily-sky-kept-note">
        <summary>{note.date || "A moment kept"} · your note</summary><p>{note.text}</p>
      </details>)}
      {notes.length > 2 && <details className="daily-sky-kept-note">
        <summary>Earlier moments · {notes.length - 2}</summary>
        {notes.slice(2).map(note => <div key={note.id}><small>{note.date}</small><p>{note.text}</p></div>)}
      </details>}
    </Card>
  );
}
