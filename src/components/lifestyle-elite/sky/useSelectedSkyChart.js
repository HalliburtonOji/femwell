import { useEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { settingsAccount } from "@/components/profile/profileData";
import { requireAiConsent } from "@/utils/aiConsent";
import { withTimeout } from "@/utils/safeEntity";
import { newestOwnedReading } from "../finishLifestyle";

// Founder previews and exact historical links read what exists. Main preserves
// the original cached fallback when today's reading has not been produced.
const EMPTY = {user:null,astro:null,reading:null,userProfile:null,loading:true,refreshing:false,generatingReading:false,canRequestReading:false,error:"",chartLoadFailed:false,checkedDay:null,readingRequest:null};
const dayKey = () => new Date().toISOString().slice(0,10); // same key as the existing producer
const validReceipt = row => !!row && !row.error && !row.partial && !row.failed && row.ok !== false && row.success !== false;
async function skyAccount(owner) {
  const account = await settingsAccount(owner);
  if (!validReceipt(account)) throw new Error("Account unavailable");
  return account;
}
const validReadingDate = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0,10) === value;
export default function useSelectedSkyChart(providedProfile, requestedReadingId = null, generateMissing = false) {
  const exactReading = requestedReadingId !== null;
  const validRequest = !exactReading || /^[\w-]{1,160}$/.test(requestedReadingId);
  const [state,setState] = useState(EMPTY);
  const [revision,setRevision] = useState(0);
  const [newDay,setNewDay]=useState(null);
  const owner = useRef(null);
  const requested = useRef(null);
  const liveReading = useRef(null);
  const currentState = useRef(state);
  currentState.current = state;
  useEffect(()=>{
    let cancelled=false;
    const liveAtStart=liveReading.current;
    const previousOwner=owner.current;
    const request = requested.current;
    requested.current = null;
    if(previousOwner && revision>0 && state.readingRequest===requestedReadingId && (!providedProfile?.user_id || providedProfile.user_id===previousOwner))setState(previous=>({...previous,refreshing:true,error:""}));
    else {owner.current=null;setState({...EMPTY,readingRequest:requestedReadingId});}
    (async()=>{
      let user;
      try {user=await skyAccount();}
      catch {if(!cancelled)setState({...EMPTY,readingRequest:requestedReadingId,loading:false,error:"Sign in to open your personal sky."});return;}
      if(cancelled)return;
      const stillOwned = async () => {
        try {
          await skyAccount(user.id);
          return !cancelled && owner.current === user.id;
        } catch {
          if (!cancelled && owner.current === user.id) {
            owner.current = null;
            setState({...EMPTY,readingRequest:requestedReadingId,loading:false,error:"We couldn’t verify your account. Sign in to open your sky."});
          }
          return false;
        }
      };
      if(previousOwner && previousOwner!==user.id)setState({...EMPTY,readingRequest:requestedReadingId});
      owner.current=user.id;
      const checkedDay=dayKey();
      const [charts,readings,profiles]=await Promise.allSettled([
        base44.entities.AstroProfile.filter({user_id:user.id},"-created_date",1),
        !validRequest ? Promise.resolve([]) : base44.entities.HoroscopeReading.filter(exactReading ? {user_id:user.id,id:requestedReadingId} : {user_id:user.id,reading_date:checkedDay},"-created_date",1),
        providedProfile?.user_id===user.id ? Promise.resolve([providedProfile]) : base44.entities.UserProfile.filter({user_id:user.id},"-updated_at",1),
      ]);
      if (!await stillOwned()) return;
      const failedCollection = result => result.status !== "fulfilled" || !Array.isArray(result.value) ||
        !validReceipt(result.value) || result.value.some(row => !validReceipt(row));
      const firstOwn = result => failedCollection(result) ? null : result.value.find(row => row.user_id === user.id) || null;
      const chart = firstOwn(charts);
      const profile = firstOwn(profiles);
      const reading = firstOwn(readings);
      const ownReading = reading && typeof reading.id === "string" && reading.id.trim() &&
        (exactReading ? reading.id === requestedReadingId && validReadingDate(reading.reading_date) : reading.reading_date === checkedDay)
        ? reading : null;
      const failedReading = failedCollection(readings) || (readings.value.length > 0 && !ownReading);
      const failedChart = failedCollection(charts) || (charts.value.length > 0 && !chart?.id);
      const failedProfile = failedCollection(profiles) || (profiles.value.length > 0 && !profile);
      const realtime=liveReading.current!==liveAtStart && liveReading.current?.owner===user.id && liveReading.current?.day===checkedDay && !exactReading ? liveReading.current.reading : null;
      const settledReading=realtime ? newestOwnedReading(realtime,ownReading,user.id,true) : ownReading;
      const readingError = exactReading ? !validRequest ? "This saved reading link isn’t complete. Open today’s sky, or return to your plan." : failedCollection(readings) ? "That saved reading couldn’t load. Try again; today’s reading hasn’t replaced it." : !ownReading ? "That saved reading isn’t available in your account. Try again, or open today’s sky." : "" : "";
      const canRequestReading = generateMissing && !exactReading && !failedChart && !failedReading &&
        readings.value.length === 0 && !settledReading && charts.value.length === 1 && !!chart?.id && dayKey() === checkedDay;
      setState(previous => {
        const sameOwner = previous.user?.id === user.id;
        return {
          user, astro: failedChart && sameOwner ? previous.astro : chart,
          reading: settledReading || (failedReading && sameOwner && previous.readingRequest === requestedReadingId ? previous.reading : null),
          userProfile: failedProfile && sameOwner ? previous.userProfile : profile,
          loading: false, refreshing: false, generatingReading: false, canRequestReading, chartLoadFailed: failedChart,
          checkedDay, readingRequest: requestedReadingId,
          error: readingError || (failedReading || failedChart || failedProfile ? "Part of your sky didn't load. Your saved details haven't changed." : ""),
        };
      });
      setNewDay(!exactReading && dayKey()!==checkedDay ? dayKey() : null);
      if (canRequestReading && request?.owner === user.id && request.day === checkedDay) {
        setState(previous=>({...previous,generatingReading:true}));
        try {
          const current = () => !cancelled && owner.current === user.id && dayKey() === checkedDay &&
            !currentState.current.reading && !(liveReading.current?.owner === user.id && liveReading.current.day === checkedDay);
          await requireAiConsent(user.id, current);
          if (!current()) return;
          const response=await withTimeout(base44.functions.invoke("generateHoroscopeReading",{user_id:user.id}), 45000, "Sky reading");
          await requireAiConsent(user.id, () => !cancelled && owner.current === user.id);
          if (cancelled || owner.current !== user.id) return;
          const data = response?.data ?? response;
          if (!validReceipt(response) || !validReceipt(data)) throw new Error("Reading unavailable");
          const next=data?.reading;
          if(!validReceipt(next) || !next.id || next.user_id!==user.id || !validReadingDate(next.reading_date))throw new Error("Reading wasn't confirmed");
          if(next.reading_date!==checkedDay){if(next.reading_date===dayKey()){setNewDay(next.reading_date);return;}throw new Error("Reading wasn't confirmed");}
          setState(previous=>previous.user?.id===user.id && previous.readingRequest===null && previous.checkedDay===checkedDay ? {...previous,reading:newestOwnedReading(previous.reading,next,user.id,liveReading.current!==liveAtStart)} : previous);
        } catch (failure) {
          if (!await stillOwned()) return;
          const message = failure?.message === "AI insights are off"
            ? "Enable AI insights in Settings to request a reading. Your chart is here."
            : "Your reading couldn’t be made just yet. Your chart is here; try again.";
          setState(previous => previous.reading ? previous : {...previous,error:message});
        } finally {
          if(!cancelled && owner.current===user.id)setState(previous=>({...previous,generatingReading:false}));
        }
      }
    })();
    return ()=>{cancelled=true;};
  // Request identity, not state, owns this read; state changes never start another query.
  },[providedProfile?.user_id,revision,requestedReadingId,generateMissing]);
  useEffect(()=>{
    const check=()=>{const current=dayKey();setNewDay(!exactReading && state.checkedDay && current!==state.checkedDay ? current : null);};
    document.addEventListener("visibilitychange",check);window.addEventListener("pageshow",check);const timer=setInterval(check,60000);
    return()=>{document.removeEventListener("visibilitychange",check);window.removeEventListener("pageshow",check);clearInterval(timer);};
  },[state.checkedDay,exactReading]);
  useEffect(()=>{
    if(!state.user?.id || exactReading)return;
    const userId=state.user.id;
    const checkedDay=state.checkedDay;
    let active=true;
    const unsubscribe=base44.entities.HoroscopeReading.subscribe(event=>{
      const row=event.data;
      if (!validReceipt(row)) return;
      if(!active || owner.current!==userId || currentState.current.readingRequest!==null || currentState.current.checkedDay!==checkedDay || !["create","update"].includes(event.type) || row?.user_id!==userId || typeof row.id!=="string" || !row.id.trim() || !validReadingDate(row.reading_date))return;
      // A notification for our own pending generation must not bypass the
      // response's final permission check. The verified response owns display.
      if (currentState.current.generatingReading) return;
      if(row.reading_date===checkedDay){
        const live=liveReading.current?.owner===userId && liveReading.current?.day===checkedDay ? liveReading.current.reading : null;
        const latest=live ? newestOwnedReading(live,currentState.current.reading,userId,true) : currentState.current.reading;
        const accepted=newestOwnedReading(latest,row,userId);
        liveReading.current={owner:userId,day:checkedDay,reading:accepted};
        setState(previous=>previous.user?.id===userId && previous.readingRequest===null && previous.checkedDay===checkedDay ? {...previous,reading:newestOwnedReading(previous.reading,row,userId)} : previous);
      }
      else if(row.reading_date===dayKey())setNewDay(row.reading_date);
    });
    return()=>{active=false;if(typeof unsubscribe==="function")unsubscribe();};
  },[state.user?.id,state.checkedDay,exactReading]);
  const visible = state.readingRequest===requestedReadingId ? state : {...EMPTY,readingRequest:requestedReadingId};
  const requestReading = () => {
    if (!visible.canRequestReading || visible.reading || visible.refreshing || visible.generatingReading ||
        !visible.user?.id || requested.current || visible.checkedDay !== dayKey()) return;
    requested.current = { owner: visible.user.id, day: visible.checkedDay };
    setRevision(value=>value+1);
  };
  return {...visible,requestReading,exactReading,requestedReadingId,newDay:exactReading ? null : newDay,setAstro:astro=>setState(previous=>({...previous,astro})),refresh:()=>setRevision(value=>value+1)};
}
