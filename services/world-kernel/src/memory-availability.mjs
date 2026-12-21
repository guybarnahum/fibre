// Role in Fibre: Availability policy over autobiographical memory (The Living
// Loop). Governs gradual salience-based fading and real-world cue resurfacing
// (person, place, and craft/subject) without ever mutating or deleting memories.
//
// - Anchored memories do not fade: those a current interest, stance or
//   identity statement rests on, formative Genesis memories that carry
//   durable meaning, and those at or above ANCHOR_SALIENCE (0.8).
// - A memory the Thread's cognition cites is recalled and so refreshed.
// - Others fade a step at a time, accessible → difficult → inaccessible,
//   after an interval set by salience.
// - Meeting a person again, returning to a place, or picking up a subject/book
//   can bring a matching faded memory one step back toward awareness.
// See docs/concepts/development-and-memory.md (recent availability).

const LEVELS=Object.freeze(["accessible","difficult","inaccessible"]);
const STEP_BASE_MS=3*86_400_000;
const ANCHOR_SALIENCE=0.8;
const RECALL_REFRESH_MS=86_400_000;
const MAX_TEXT_RESURFACES=4;

const CUE_STOPWORDS=new Set([
  "ababa","about","addis","after","again","along","around","because","before","being",
  "between","book","books","cafe","center","centre","city","coffee","corner","could",
  "daily","during","ethiopia","ethiopian","every","first","from","garden","general",
  "great","group","guide","hall","have","here","history","home","house","into","just",
  "library","life","like","little","local","made","make","many","market","modern",
  "more","morning","most","museum","near","notes","other","over","park","part","people",
  "place","public","read","reading","room","same","shop","short","small","some",
  "someone","something","story","street","study","table","that","their","them","then",
  "there","these","they","thing","things","this","time","today","together","under",
  "very","visit","what","when","where","which","while","with","work","world","would",
  "years","your",
]);

export function fadeIntervalMs(salience){
  const value=Math.min(1,Math.max(0,Number.isFinite(salience)?salience:0));
  return STEP_BASE_MS*2**(5*value);
}

function normalizeCueText(text){
  return String(text??"")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}+/gu,"")
    .replace(/[^\p{L}\p{N}]+/gu," ")
    .trim();
}

function distinctiveTokens(text){
  const normalized=normalizeCueText(text);
  if(!normalized)return [];
  return [...new Set(normalized.split(" ").filter(token=>token.length>=4&&!CUE_STOPWORDS.has(token)))];
}

function escapeRegExp(value){
  return value.replace(/[.*+?^${}()|[\]\\]/gu,"\\$&");
}

function memoryHaystack(memory){
  const parts=[memory.rememberedContent,memory.rememberedMeaning,memory.gist].filter(Boolean);
  return normalizeCueText(parts.join(" "));
}

function compileTextCues({cuePlaceNames=[],cueSubjects=[]}){
  const matchers=[];
  for(const raw of cuePlaceNames){
    const tokens=distinctiveTokens(raw);
    if(tokens.length===0)continue;
    const phrase=tokens.join(" ");
    matchers.push({phrase,tokens,requiredHits:tokens.length});
  }
  for(const raw of cueSubjects){
    const tokens=distinctiveTokens(raw);
    if(tokens.length===0)continue;
    const phrase=tokens.join(" ");
    matchers.push({phrase,tokens,requiredHits:Math.min(2,tokens.length)});
  }
  return matchers;
}

function matchesTextCue(haystack,matchers){
  if(!haystack||matchers.length===0)return false;
  const words=new Set(haystack.split(" "));
  for(const matcher of matchers){
    if(matcher.tokens.length>1&&new RegExp(`(?:^| )${escapeRegExp(matcher.phrase)}(?: |$)`, "u").test(haystack)){
      return true;
    }
    let hits=0;
    for(const token of matcher.tokens){
      if(words.has(token))hits+=1;
      if(hits>=matcher.requiredHits)return true;
    }
  }
  return false;
}

function structuralCueRefs({threadId,experienceStore,cuePersonIds=[],cuePlaceRefs=[],cueRef=null,at}){
  if(cueRef===null||!experienceStore)return new Set();
  const refs=[];
  for(const personId of cuePersonIds){
    if(typeof personId!=="string"||!personId.trim())continue;
    const list=personId.startsWith("person_")
      ?(experienceStore.listHumanExperienceRefs?.(threadId,personId,{before:at,limit:64})??[])
      :(experienceStore.listSharedExperienceRefs?.(threadId,personId,{before:at,limit:64})??[]);
    refs.push(...list);
  }
  for(const placeRef of cuePlaceRefs){
    if(typeof placeRef!=="string"||!placeRef.trim())continue;
    const list=experienceStore.listPlaceExperienceRefs?.(threadId,placeRef,{before:at,limit:64})??[];
    refs.push(...list);
  }
  return new Set(refs);
}

function anchoredIds({memories,interests,semanticStates,identityAssertions}){
  const memoryIds=new Set(memories.map(memory=>memory.memoryId));
  const cited=new Set([
    ...interests.flatMap(interest=>[...(interest.evidenceRefs??[])]),
    ...semanticStates.filter(state=>state.domain==="relationship_attitude")
      .flatMap(state=>state.evidenceReferences??[]),
    ...identityAssertions.flatMap(assertion=>assertion.sourceReferences??[]),
  ]);
  return new Set(memories.filter(memory=>
    cited.has(memory.memoryId)
    ||(memory.eventRefs??[]).some(ref=>cited.has(ref))
    ||(memory.authorship?.kind==="fibre_genesis_authored"&&memory.meaningOutcome==="durable_meaning")
    ||(memory.salience??0)>=ANCHOR_SALIENCE,
  ).map(memory=>memory.memoryId).filter(id=>memoryIds.has(id)));
}

// Fast cue-only resurfacing when arriving at a place or taking up a book/subject:
// skips straight out with zero extra reads when the Thread has no faded memories.
export function resurfaceCuedMemories({
  threadId,
  memoryStore,
  experienceStore=null,
  cuePersonIds=[],
  cuePlaceRefs=[],
  cuePlaceNames=[],
  cueSubjects=[],
  cueRef=null,
  maxTextResurfaces=MAX_TEXT_RESURFACES,
  at,
}){
  if(cueRef===null||typeof memoryStore?.memoryAvailability!=="function"
    ||memoryStore.queryOnly?.()===true)return Object.freeze({resurfaced:0,memoryIds:Object.freeze([])});
  const levels=memoryStore.memoryAvailability(threadId);
  const fadedIds=new Set([...levels.entries()]
    .filter(([,held])=>LEVELS.indexOf(held?.level??"accessible")>0)
    .map(([memoryId])=>memoryId));
  if(fadedIds.size===0)return Object.freeze({resurfaced:0,memoryIds:Object.freeze([])});

  const structural=structuralCueRefs({threadId,experienceStore,cuePersonIds,cuePlaceRefs,cueRef,at});
  const textMatchers=compileTextCues({cuePlaceNames,cueSubjects});
  if(structural.size===0&&textMatchers.length===0)return Object.freeze({resurfaced:0,memoryIds:Object.freeze([])});

  const fadedMemories=memoryStore.listCurrentMemories(threadId)
    .filter(memory=>fadedIds.has(memory.memoryId))
    .sort((a,b)=>(b.salience??0)-(a.salience??0)||String(a.memoryId).localeCompare(String(b.memoryId)));
  const resurfacedIds=[];
  let textHits=0;
  for(const memory of fadedMemories){
    const held=levels.get(memory.memoryId);
    const level=LEVELS.indexOf(held?.level??"accessible");
    if(level<=0)continue;
    const byRef=(memory.eventRefs??[]).some(ref=>structural.has(ref));
    const byText=!byRef&&textHits<maxTextResurfaces&&matchesTextCue(memoryHaystack(memory),textMatchers);
    if(!byRef&&!byText)continue;
    if(byText)textHits+=1;
    memoryStore.setMemoryAvailability({
      threadId,memoryId:memory.memoryId,level:LEVELS[level-1],touchedAt:at,
      reason:"cue",cueRef,changedAt:at,
    });
    resurfacedIds.push(memory.memoryId);
  }
  return Object.freeze({resurfaced:resurfacedIds.length,memoryIds:Object.freeze(resurfacedIds)});
}

// One bounded, deterministic review of a Thread's memories; no model call.
// Writes only where a memory's availability actually changes.
export function reviewMemoryAvailability({
  threadId,
  memoryStore,
  experienceStore=null,
  semanticStateStore=null,
  identityStore=null,
  cuePersonIds=[],
  cuePlaceRefs=[],
  cuePlaceNames=[],
  cueSubjects=[],
  cueRef=null,
  maxTextResurfaces=MAX_TEXT_RESURFACES,
  at,
}){
  if(typeof memoryStore.memoryAvailability!=="function")return Object.freeze({faded:0,resurfaced:0});
  const instant=Date.parse(at);
  const memories=memoryStore.listCurrentMemories(threadId);
  const levels=memoryStore.memoryAvailability(threadId);
  const anchored=anchoredIds({
    memories,
    interests:experienceStore?.listCurrentInterests?.(threadId)??[],
    semanticStates:semanticStateStore?.listCurrentState?.(threadId)??[],
    identityAssertions:identityStore?.getCurrentIdentityView?.(threadId)?.assertions??[],
  });
  const structural=structuralCueRefs({threadId,experienceStore,cuePersonIds,cuePlaceRefs,cueRef,at});
  const textMatchers=cueRef===null?[]:compileTextCues({cuePlaceNames,cueSubjects});
  const textResurfacedIds=new Set();
  if(textMatchers.length>0){
    const candidates=memories
      .filter(memory=>!anchored.has(memory.memoryId)
        &&LEVELS.indexOf(levels.get(memory.memoryId)?.level??"accessible")>0
        &&!(memory.eventRefs??[]).some(ref=>structural.has(ref)))
      .sort((a,b)=>(b.salience??0)-(a.salience??0)||String(a.memoryId).localeCompare(String(b.memoryId)));
    for(const memory of candidates){
      if(textResurfacedIds.size>=maxTextResurfaces)break;
      if(matchesTextCue(memoryHaystack(memory),textMatchers))textResurfacedIds.add(memory.memoryId);
    }
  }
  let faded=0,resurfaced=0;
  for(const memory of memories){
    const held=levels.get(memory.memoryId)??null;
    const level=LEVELS.indexOf(held?.level??"accessible");
    const set=(index,reason,touchedAt)=>memoryStore.setMemoryAvailability({
      threadId,memoryId:memory.memoryId,level:LEVELS[index],touchedAt,reason,
      cueRef:reason==="cue"?cueRef:null,changedAt:at,
    });
    if(anchored.has(memory.memoryId)){
      if(level>0)set(0,"recalled",at);
      continue;
    }
    if(level>0&&((memory.eventRefs??[]).some(ref=>structural.has(ref))||textResurfacedIds.has(memory.memoryId))){
      set(level-1,"cue",at);resurfaced+=1;continue;
    }
    const since=Date.parse(held?.touchedAt??memory.asOf);
    const due=Math.min(2,Math.floor((instant-since)/fadeIntervalMs(memory.salience)));
    if(due>level){set(due,"faded",held?.touchedAt??memory.asOf);faded+=1;}
  }
  return Object.freeze({faded,resurfaced});
}

// A memory the Thread's own cognition cited in a judgment comes back to mind.
export function recallMemories({memoryStore,threadId,memoryIds,at}){
  if(typeof memoryStore?.memoryAvailability!=="function"||memoryIds.length===0
    ||memoryStore.queryOnly?.()===true)return;
  const levels=memoryStore.memoryAvailability(threadId);
  for(const memoryId of new Set(memoryIds)){
    const held=levels.get(memoryId);
    if(held!==undefined&&held.level==="accessible"
      &&Date.parse(at)-Date.parse(held.touchedAt)<RECALL_REFRESH_MS)continue;
    memoryStore.setMemoryAvailability({threadId,memoryId,level:"accessible",
      touchedAt:at,reason:"recalled",changedAt:at});
  }
}
