// The Body panel's model (body levels): what each charted state is and how
// a day of it is drawn. Presentation only; the values are World's.

// The social Body as a whole, over the day.
export const BODY_STATES=Object.freeze([
  Object.freeze({key:"frustration",baselineKey:"frustrationBaseline",label:"Frustration",range:[0,1],events:"regard",
    note:"dashed: its baseline, the gap it will not reconcile; spikes from slights fade back to it"}),
  Object.freeze({key:"mood",baselineKey:"moodBaseline",label:"Mood",range:[-1,1],events:"regard",
    note:"dashed: how life has been going; a slight or a lift spills into it and fades back in hours"}),
  Object.freeze({key:"battery",label:"Spent by talk",range:[0,1],events:"exposures"}),
  Object.freeze({key:"weariness",baselineKey:"wearinessBaseline",label:"Weary of the same",range:[0,1],events:"readings",
    note:"dashed: habituation, how much its talk repeats itself by meaning; what was new to it moves it"}),
  Object.freeze({key:"self",label:"Where it holds it stands",range:[-1,1],events:"regard"}),
  Object.freeze({key:"gap",label:"Self-view against treatment",range:[-1,1],events:"regard",
    note:"below zero: it holds itself higher than it is treated (frustration)"}),
]);

// Knowing and learning drives (ADR-0041), shown whenever the series carries them.
export const LEARNING_STATES=Object.freeze([
  Object.freeze({key:"novelty",label:"Novelty",range:[0,1],events:"learning",
    note:"recent intake of genuinely unfamiliar material; ticks: recorded learning moments"}),
  Object.freeze({key:"competence",label:"Competence lift",range:[0,1],events:"learning",
    note:"deepening mastery in a domain; spikes fade as work settles"}),
  Object.freeze({key:"noveltyHunger",label:"Hunger for new",range:[0,1],events:"learning",
    note:"rising pull toward unfamiliar ground when days repeat themselves"}),
  Object.freeze({key:"share",label:"Pull to share",range:[0,1],events:"learning",
    note:"felt urge to tell or teach someone what it recently came to know"}),
]);

// Optional sensory/ambience states when exposed by the regulation core.
export const AMBIENCE_STATES=Object.freeze([
  Object.freeze({key:"sensoryLoad",label:"Sensory load",range:[0,1],events:"ambience",
    note:"accumulated press from sound, crowding, and light; fades with inherited persistence"}),
  Object.freeze({key:"settling",label:"Settling relief",range:[0,1],events:"ambience",
    note:"felt relief while an earlier sensory load drains in a quieter room"}),
]);

// Toward each of the people it lived most with, and those it misses.
export const PERSON_STATES=Object.freeze([
  Object.freeze({key:"longing",baselineKey:"longingBaseline",label:"Missing",range:[0,1],events:"recalled",
    note:"dashed: its baseline, rising over days apart to the bond; ticks: a memory of them came back to mind"}),
  Object.freeze({key:"warmth",label:"Warmth",range:[-1,1],
    note:"felt fondness or cool distance toward this person"}),
  Object.freeze({key:"trust",label:"Trust",range:[0,1]}),
  Object.freeze({key:"hurt",label:"Hurt",range:[0,1]}),
  Object.freeze({key:"knowing",label:"Knowing",range:[0,1]}),
  Object.freeze({key:"promise",label:"Promise",range:[0,1],
    note:"felt sense that this relation still has room to unfold"}),
  Object.freeze({key:"staleness",label:"Staleness",range:[0,1],
    note:"how repetitive recent exchanges with this person have felt"}),
  Object.freeze({key:"bond",label:"Bond",range:[0,1]}),
  Object.freeze({key:"held",label:"Held place",range:[-1,1],note:"above zero: it holds them above itself"}),
  Object.freeze({key:"treated",label:"Treated place",range:[-1,1],note:"where their treatment places them"}),
]);

const POSITIONS=Object.freeze(["gain","feltThreshold","persistence","selfRegard","stubbornness"]);

// States that actually have at least one numeric sample in the returned series.
export function presentStates(states,series=[]){
  return states.filter(state=>series.some(point=>typeof point?.[state.key]==="number"));
}

// Compact ambience rows normalized from World's recorded ambience events.
export function ambienceRows(events=[]){
  return (Array.isArray(events)?events:[]).map(item=>{
    const at=item?.at??item?.observedAt??item?.recordedAt??null;
    const place=item?.placeName??item?.venueName??item?.place??item?.placeRef??"Recorded place";
    const channels=["crowding","sound","light","warmth","temperature"]
      .map(key=>item?.[key]!==undefined&&item?.[key]!==null?`${key}: ${item[key]}`:null)
      .filter(Boolean);
    return Object.freeze({
      at,
      place:String(place),
      summary:item?.summary??item?.description??(channels.length?channels.join(" · "):"Ambience recorded"),
      channels:Object.freeze(channels),
    });
  }).filter(row=>row.at!==null||row.summary!=="");
}

// Pre-decision Body snapshots (computed 1 second before each actual choice).
export function decisionMomentRows(atMoments=[],people=[]){
  const names=new Map((Array.isArray(people)?people:[]).map(p=>[p.threadId,p.name??p.threadId]));
  return (Array.isArray(atMoments)?atMoments:[]).map(moment=>{
    const personEntries=Object.entries(moment?.people??{})
      .filter(([,vals])=>vals&&typeof vals.warmth==="number")
      .sort((a,b)=>Math.abs(b[1].warmth)-Math.abs(a[1].warmth))
      .slice(0,2)
      .map(([id,vals])=>`${names.get(id)??id} (warmth ${Number(vals.warmth).toFixed(2)}, hurt ${Number(vals.hurt??0).toFixed(2)})`);
    return Object.freeze({
      at:moment?.at??null,
      mood:moment?.mood??null,
      frustration:moment?.frustration??null,
      battery:moment?.battery??null,
      weariness:moment?.weariness??null,
      novelty:moment?.novelty??null,
      sensoryLoad:moment?.sensoryLoad??null,
      feltFlags:Object.freeze([
        moment?.liftFelt?"lift felt":null,
        moment?.shareFelt?"pull to share":null,
      ].filter(Boolean)),
      topPeople:Object.freeze(personEntries),
    });
  }).filter(row=>row.at!==null);
}

// Each inherited urge with its direction and every position it carries.
export function geneticsRows(urgeProjection=[]){
  return urgeProjection.map(locus=>Object.freeze({family:locus.family,kind:locus.kind,
    orientation:locus.orientation,
    positions:Object.freeze(Object.fromEntries(POSITIONS.filter(name=>typeof locus.positions?.[name]==="number")
      .map(name=>[name,locus.positions[name]])))}))
    .sort((a,b)=>a.family.localeCompare(b.family));
}

// A day of one state as a polyline in a width × height box; a moment
// without a value breaks nothing, it is simply left out.
export function sparkPoints(values,{range:[low,high],width,height}){
  const step=values.length>1?width/(values.length-1):0;
  return values.map((value,index)=>value===null||value===undefined?null
    :`${(index*step).toFixed(1)},${(height-(Math.min(high,Math.max(low,value))-low)/(high-low)*height).toFixed(1)}`)
    .filter(Boolean).join(" ");
}

// Where in the day each event fell, as an x in the same box.
export function eventTicks(events,{from,to,width}){
  const start=Date.parse(from),span=Date.parse(to)-start;
  if(!Number.isFinite(start)||!Number.isFinite(span)||span<=0)return [];
  return events.map(event=>{
    const stamp=Date.parse(event?.at??event?.observedAt??"");
    return {x:Math.round((stamp-start)/span*width*10)/10,event};
  }).filter(tick=>Number.isFinite(tick.x)&&tick.x>=0&&tick.x<=width);
}
