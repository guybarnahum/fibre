// Role in Fibre: One reader of what happened (ADR-0052 §3): every record that
// tells the Body what happened to someone becomes one happening,
// { at, channel, subject, subjectName?, happened, by?, tone?, source }, so
// the Body's feeders read one shape whatever the channel. What a happening
// is, and how much it is felt, is core/src/happening.mjs's alone.
//
// P3b: what happened to others, as read (people in stories) and as told
// (hearsay). Each source keeps its own bounded, indexed read; the happening
// keeps the durable source the Body's evidence cites.

// Someone heard of, named as the hearer knows them, never by an opaque id.
export function readableHeardEntity(entity){
  const raw=String(entity??"").trim();
  if(raw.startsWith("figure:")||raw.startsWith("human:")){
    const label=raw.slice(raw.indexOf(":")+1).replace(/[_-]+/g," ").trim();
    if(label&&!/^(?:thr|hum|fig)_[0-9a-f]{12,}$/i.test(label))return label;
  }
  if(raw.startsWith("thread:")){
    const id=raw.slice("thread:".length).trim();
    if(id&&!/^thr_[0-9a-f]{12,}$/i.test(id))return id;
    return "someone you heard about";
  }
  return /^(?:thr|hum|fig|work)_[0-9a-f]{12,}$/i.test(raw)?"someone you heard about":raw;
}

const HEARD_LIMIT=24;

// What happened to others between `since` and `until`, oldest first. With
// `endangered`, only those of whom something was once in danger in that time
// (their fates, held open until settled).
export function happeningsOf({experienceStore,threadId,since,until,endangered=false}){
  const read=typeof experienceStore?.storyPeopleRead!=="function"?[]
    :experienceStore.storyPeopleRead(threadId,{since,until,endangered}).map(row=>Object.freeze({
      at:row.at,channel:"read",subject:`figure:${row.workRef}:${row.whoKey}`,subjectName:row.who,
      workRef:row.workRef,whoKey:row.whoKey,happened:row.happened,struck:row.struck,source:`sitting:${row.sittingId}`,
    }));
  const heardAll=typeof experienceStore?.heardEncounters!=="function"?[]
    :experienceStore.heardEncounters(threadId,{since,until,limit:HEARD_LIMIT});
  const endangeredHeard=new Set(heardAll.filter(item=>item.happened==="in_danger").map(item=>item.entity));
  const told=heardAll.filter(item=>!endangered||endangeredHeard.has(item.entity)).map(item=>Object.freeze({
    at:item.at,channel:"told_about",subject:item.entity,subjectName:readableHeardEntity(item.entity),
    happened:item.happened,...(item.tone===undefined?{}:{tone:item.tone}),source:item.sourceRef,
  }));
  return Object.freeze([...read,...told].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)));
}

// How the Body names someone it feels for: by the work and name it read them
// in, or as heard of. The regard it holds of them is read the same two ways.
export const otherRefOf=(h)=>h.workRef?`story:${h.workRef}:${h.whoKey}`:`heard:${h.subject}`;
export const otherOf=(h)=>h.workRef?{kind:"story",workRef:h.workRef,who:h.subjectName}:h.subject;
