// Role in Fibre: whom this Thread would like to see again as it plans its
// day (liking, D, Dec 30), and the public places it has itself seen them at.
// The want is its Body's (the want for company, felt toward someone time with
// whom has been good for it); the places are only what it observed, never
// where anyone is (privacy: no home, no unseen visit). Felt, never a schedule:
// the Mind decides whether to seek anyone out.
import { bodyTowardPeople } from "./lived-now-regulation.mjs";

const SEEN_DAYS=7,PEOPLE_PER_FRAME=4,PLACES_EACH=2,CANDIDATES=12;

// The Threads of this past week toward whom its want for company is felt now.
// Its warm candidates first (Gemini's read: those it shared moments or regard
// with, then those it spoke with, newest first), so a friend is never lost
// behind strangers seen in passing; else whoever it saw this week.
export function wantedPeople({thread,livedNowStore,experienceStore,currentSituation,at,readCache=null}){
  if(currentSituation===null||thread===null)return new Map();
  const since=new Date(Date.parse(at)-SEEN_DAYS*86_400_000).toISOString();
  const seen=typeof experienceStore?.listWarmCandidateThreads==="function"
    ?experienceStore.listWarmCandidateThreads(thread.threadId,{since,before:at,limit:CANDIDATES})
    :typeof experienceStore?.listSeenSince==="function"?experienceStore.listSeenSince(thread.threadId,{since}):[];
  const wanted=new Map();
  for(let i=0;i<seen.length;i+=PEOPLE_PER_FRAME){
    const frame=bodyTowardPeople({thread,people:seen.slice(i,i+PEOPLE_PER_FRAME).map(threadId=>({threadId,present:false,
      evidenceRef:currentSituation.situationId})),experienceStore,livedNowStore,asOf:at,currentSituation,readCache});
    for(const item of frame?.drives??[]){
      if(item.liked&&item.felt!==false&&item.pressure>0)wanted.set(item.targetRef.slice("person:".length),item.pressure);
    }
  }
  return wanted;
}

// For each public place, how many of those it would like to see it has itself seen there.
export function whereSeenAgain({experienceStore,threadId,wanted,at}){
  if(wanted.size===0||typeof experienceStore?.listObservedPublicPlacesOf!=="function")return new Map();
  const places=new Map();
  for(const seenAt of experienceStore.listObservedPublicPlacesOf(threadId,[...wanted.keys()],{before:at,limit:PLACES_EACH}).values()){
    for(const place of seenAt)places.set(place.placeRef,(places.get(place.placeRef)??0)+1);
  }
  return places;
}
