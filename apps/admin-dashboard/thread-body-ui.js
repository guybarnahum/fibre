// The Body panel in the Thread Observatory (body levels): the social Body,
// knowing/learning drives, recorded ambience, decision-time snapshots,
// felt words, and the genes that shape it. Loaded only when an operator asks for it.
import {
  AMBIENCE_STATES,
  BODY_STATES,
  LEARNING_STATES,
  PERSON_STATES,
  ambienceRows,
  decisionMomentRows,
  eventTicks,
  geneticsRows,
  presentStates,
  sparkPoints,
} from "./thread-body-model.mjs";
import { knownThreadLabel } from "./thread-label-cache.js";
import { shortHandle } from "./ref-display.mjs";

const SVG="http://www.w3.org/2000/svg";
const WIDTH=220,HEIGHT=40;

function el(tag,className=null,text=null){
  const node=document.createElement(tag);
  if(className)node.className=className;
  if(text!==null)node.textContent=text;
  return node;
}
function svg(tag,attributes={}){
  const node=document.createElementNS(SVG,tag);
  for(const [name,value] of Object.entries(attributes))node.setAttribute(name,String(value));
  return node;
}
const fixed=(value)=>value===null||value===undefined?"—":Number(value).toFixed(2);
const hour=(at)=>{
  const ms=Date.parse(at??"");
  return Number.isFinite(ms)?new Date(ms).toISOString().slice(11,16):"—";
};

function spark(values,{range,ticks=[],from,to,baseline=null}){
  const box=svg("svg",{viewBox:`0 0 ${WIDTH} ${HEIGHT}`,width:WIDTH,height:HEIGHT,class:"thread-body-spark",role:"img"});
  if(range[0]<0)box.append(svg("line",{x1:0,x2:WIDTH,y1:HEIGHT/2,y2:HEIGHT/2,class:"thread-body-zero"}));
  for(const tick of eventTicks(ticks,{from,to,width:WIDTH})){
    const mark=svg("line",{x1:tick.x,x2:tick.x,y1:HEIGHT-6,y2:HEIGHT,class:"thread-body-tick"});
    const title=svg("title");
    const label=[tick.event.kind,tick.event.reading,tick.event.act,tick.event.by,tick.event.learning,
      ...(Array.isArray(tick.event.subjects)?tick.event.subjects.slice(0,2):[])].filter(Boolean).join(" ");
    title.textContent=`${hour(tick.event.at??tick.event.observedAt)} ${label}${tick.event.note?` — ${tick.event.note}`:""}`;
    mark.append(title);
    box.append(mark);
  }
  if(baseline!==null)box.append(svg("polyline",{points:sparkPoints(baseline,{range,width:WIDTH,height:HEIGHT}),
    class:"thread-body-base"}));
  box.append(svg("polyline",{points:sparkPoints(values,{range,width:WIDTH,height:HEIGHT}),class:"thread-body-line"}));
  return box;
}

function stateGrid(states,body,{from,to}){
  const grid=el("div","thread-body-grid");
  for(const state of states){
    const values=body.series.map(point=>point[state.key]);
    const card=el("div","thread-body-card");
    card.title=state.note??"";
    card.append(el("span","thread-person-label",state.label),el("strong",null,fixed(values.at(-1))),
      spark(values,{range:state.range,ticks:body.events?.[state.events]??[],from,to,
        baseline:state.baselineKey?body.series.map(point=>point[state.baselineKey]??null):null}));
    grid.append(card);
  }
  return grid;
}

function renderBody(body){
  const view=el("div","thread-body");
  const series=Array.isArray(body.series)?body.series:[];
  const from=series[0]?.at,to=series.at(-1)?.at;
  if(body.felt?.length){
    const felt=el("ul","thread-body-felt");
    for(const line of body.felt)felt.append(el("li",null,line));
    view.append(el("h4",null,"What it reads of its Body now"),felt);
  }
  view.append(el("h4",null,`Social Body · last ${body.window.hours} hours`),stateGrid(BODY_STATES,body,{from,to}));

  const learningStates=presentStates(LEARNING_STATES,series);
  if(learningStates.length){
    const latest=series.at(-1);
    const flags=[latest?.liftFelt?"lift felt now":null,latest?.shareFelt?"pull to share felt now":null].filter(Boolean);
    const heading=`Knowing & learning (ADR-0041)${flags.length?` · ${flags.join(" · ")}`:""}`;
    view.append(el("h4",null,heading),stateGrid(learningStates,body,{from,to}));
    if(body.events?.learning?.length){
      const list=el("ul","thread-body-events");
      for(const item of body.events.learning.slice(0,8)){
        const subjects=Array.isArray(item.subjects)&&item.subjects.length?` · ${item.subjects.join(", ")}`:"";
        list.append(el("li",null,`${hour(item.at)} UTC · ${item.learning??"learning"}${subjects}`));
      }
      view.append(list);
    }
  }

  const ambienceStates=presentStates(AMBIENCE_STATES,series);
  const ambience=ambienceRows(body.events?.ambience);
  if(ambienceStates.length||ambience.length){
    view.append(el("h4",null,"Room ambience & sensory load"));
    if(ambienceStates.length)view.append(stateGrid(ambienceStates,body,{from,to}));
    if(ambience.length){
      const chips=el("div","thread-body-ambience");
      for(const row of ambience.slice(-10).reverse()){
        const chip=el("div","thread-body-ambience-item");
        const placeLabel=/^(wpl_|per:plce_)/u.test(row.place)?shortHandle(row.place):row.place;
        const placeEl=el("strong",null,placeLabel);
        placeEl.title=row.place;
        chip.append(el("span","thread-body-time",`${hour(row.at)} UTC`),placeEl,el("span",null,row.summary));
        chips.append(chip);
      }
      view.append(chips);
    }
  }

  const decisions=decisionMomentRows(body.atMoments,body.people);
  if(decisions.length){
    const details=el("details","thread-data-section");
    details.append(el("summary",null,`Pre-decision Body snapshots (${decisions.length} moments · 1s before choice)`));
    const wrap=el("div","table-wrap");
    const table=el("table","thread-body-genes");
    const head=el("tr");
    head.append(...["Time (UTC)","Mood","Frust.","Battery","Weary","Novelty","Sensory","Notable feeling"].map(name=>el("th",null,name)));
    table.append(head);
    for(const row of decisions.slice(-20).reverse()){
      const tr=el("tr");
      const notable=[...row.feltFlags,...row.topPeople].join(" · ")||"—";
      tr.append(el("td",null,hour(row.at)),el("td",null,fixed(row.mood)),el("td",null,fixed(row.frustration)),
        el("td",null,fixed(row.battery)),el("td",null,fixed(row.weariness)),el("td",null,fixed(row.novelty)),
        el("td",null,fixed(row.sensoryLoad)),el("td",null,notable));
      table.append(tr);
    }
    wrap.append(table);
    details.append(wrap);
    view.append(details);
  }

  if(body.people?.length){
    const wrap=el("div","table-wrap thread-body-people-wrap");
    const table=el("table","thread-body-people");
    const head=el("tr");
    head.append(el("th",null,"Person"),...PERSON_STATES.map(state=>{
      const cell=el("th",null,state.label);cell.title=state.note??"";return cell;}));
    table.append(head);
    for(const person of body.people){
      const row=el("tr");
      const nameCell=el("td");
      const label=person.name??knownThreadLabel(person.threadId)?.name??shortHandle(person.threadId);
      const link=el("a","thread-link",label);
      link.href=`/thread/${encodeURIComponent(person.threadId)}`;
      link.title=`Open ${label} (${person.threadId})`;
      nameCell.append(link);
      row.append(nameCell);
      for(const state of PERSON_STATES){
        const values=series.map(point=>point.people?.[person.threadId]?.[state.key]??null);
        const cell=el("td");
        cell.append(el("strong",null,fixed(values.at(-1))),
          spark(values,{range:state.range,from,to,
            ticks:state.events==="recalled"
              ?(body.events?.recalled??[]).filter(event=>event.people.includes(person.threadId))
              :(body.events?.regard??[]).filter(event=>event.person===person.threadId),
            baseline:state.baselineKey?series.map(point=>point.people?.[person.threadId]?.[state.baselineKey]??null):null}));
        row.append(cell);
      }
      table.append(row);
    }
    wrap.append(table);
    view.append(el("h4",null,"Toward the people it lived most with, and those it misses"),wrap);
  }
  const genes=el("details","thread-data-section");
  const rows=geneticsRows(body.genetics);
  genes.append(el("summary",null,`Inherited urges (${rows.length})`));
  const table=el("table","thread-body-genes");
  const head=el("tr");
  head.append(...["Family","Direction","Gain","Threshold","Persistence","Self-regard","Stubbornness"].map(name=>el("th",null,name)));
  table.append(head);
  for(const row of rows){
    const line=el("tr");
    line.append(el("td",null,row.family),el("td",null,row.orientation),
      ...["gain","feltThreshold","persistence","selfRegard","stubbornness"].map(name=>el("td",null,
        row.positions[name]===undefined?"":fixed(row.positions[name]))));
    table.append(line);
  }
  genes.append(table);
  view.append(genes);
  return view;
}

// The section, with the Body read only on request.
export function bodySection(threadId){
  const wrap=el("section","thread-person-section");
  const head=el("div","thread-person-section-head");
  head.append(el("h3",null,"Body"),el("span",null,"On demand · the last day"));
  const button=el("button","secondary","Show the Body");
  button.type="button";
  const out=el("div");
  button.addEventListener("click",async()=>{
    button.disabled=true;
    out.replaceChildren(el("p","thread-loading","Reading the Body…"));
    try{
      const response=await fetch(`/api/threads/${encodeURIComponent(threadId)}/observatory?view=body`,
        {headers:{Accept:"application/json"},cache:"no-store"});
      const payload=await response.json().catch(()=>null);
      if(!response.ok||!payload?.observatory?.body)throw new Error(payload?.error?.code??`HTTP ${response.status}`);
      out.replaceChildren(renderBody(payload.observatory.body));
      button.textContent="Read again";
    }catch(error){
      out.replaceChildren(el("p","thread-empty-note",`The Body could not be read: ${error.message}`));
    }finally{button.disabled=false;}
  });
  wrap.append(head,button,out);
  return wrap;
}
