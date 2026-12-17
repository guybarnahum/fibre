// Role in Fibre: World Kernel runtime module for world observable person (knownPersonName, personKnownToObserver, observablePerson).
// Supports authoritative World state, continuity, or operator inspection.
import { projectPublicEmbodimentVisualIdentity } from "./thread-presentation-embodiment-projection.mjs";
import { canonicalVisualAppearanceLayers } from "./canonical-visual-identity-from-physical-genome.mjs";
import { ageYearsAt } from "./visual-identity-reference-domain.mjs";
import { nameParts } from "./spoken-name.mjs";

// Only an already authorized public portrait may supply physical description.
// Canonical source attributes are context, never an inferred identity or motive.
function agePhrase(birthDate,at,sex){
  const years=ageYearsAt(birthDate,at);
  const adult=sex==="male"?"man":sex==="female"?"woman":"person";
  if(years===null)return "a "+adult;
  if(years<13)return sex==="male"?"a boy":sex==="female"?"a girl":"a child";
  if(years<20)return "a teenage "+(sex==="male"?"boy":sex==="female"?"girl":"person");
  if(years>=80)return "an older "+adult;
  const names=["twenties","thirties","forties","fifties","sixties","seventies"];
  const band=names[Math.floor(years/10)-2];
  return band?"a "+adult+" in "+(sex==="female"?"her":sex==="male"?"his":"their")+" "+band:"a "+adult;
}

function surfaceTrait(surface,key){
  const match=surface.match(new RegExp("(?:^|;\\s*)"+key+":\\s*([^;.\\n]+)","u"));
  return match?.[1]?.trim().toLowerCase()??null;
}

function visibleAppearance(layers,birthDate,at){
  const color=surfaceTrait(layers.surfaceDescription,"hairColor");
  const texture=surfaceTrait(layers.surfaceDescription,"hairTexture");
  const hairColors={
    "very light":"light-colored",blond:"blond",
    "light brown":"light brown",brown:"brown",
    "dark brown/black":"dark brown",
  };
  const hairTextures=new Set(["straight","wavy","curly","coily"]);
  const hair=[hairTextures.has(texture)?texture:null,hairColors[color]??null]
    .filter(Boolean).join(" ");
  const who=agePhrase(birthDate,at,layers.sex);
  return hair?who+" with "+hair+" hair":who;
}

// An available public portrait may inform what is visible, but its rendering
// specifications and inherited physical coordinates are never perception prose.
function publicAppearance(threadId,embodimentStore,birthDate,at,sex){
  const portraits=embodimentStore?.listCurrent?.(threadId)??[];
  for(const embodiment of portraits){
    const projection=projectPublicEmbodimentVisualIdentity(embodiment,{
      provenanceRef:embodiment.embodimentId,
    });
    if(projection===null)continue;
    const layers=canonicalVisualAppearanceLayers(projection.subjectDescription);
    if(layers!==null)return {
      description:visibleAppearance(layers,birthDate,at),structured:true,
    };
    // Legacy portrait prose is rendering input, not readable perception.
    // Use only identity facts; missing hair cues stay unknown.
    return {description:agePhrase(birthDate,at,sex),structured:true};
  }
  return null;
}

function observerNameKnowledge({
  observerThreadId,threadId,situatedLifeStore,experienceStore,at,
}={}){
  if(observerThreadId==null||observerThreadId===threadId)
    return {full:false,heard:null};
  const related=situatedLifeStore?.listCurrentLifeRelations?.(observerThreadId)
    ?.some(item=>item.relatedParty?.partyId===threadId
      &&(item.relatedParty.kind==="thread"
        ||item.relatedParty.kind===undefined))??false;
  if(related)return {full:true,heard:null};
  const heard=experienceStore?.heardSelfIntroductionName?.(
    observerThreadId,threadId,{before:at},
  )??null;
  if(heard!==null)return {full:false,heard};
  return {full:experienceStore?.hasMetEncounter?.(
    observerThreadId,threadId,{before:at},
  )??false,heard:null};
}

// The name an observer knows another Thread by: the full name through a life
// relation or an earlier meeting, the name it heard in an introduction, or none.
export function knownPersonName({name,...options}={}){
  if(typeof name!=="string"||name.trim()==="")return null;
  const knowledge=observerNameKnowledge(options);
  return knowledge.full?name:knowledge.heard;
}

export function personKnownToObserver(options={}){
  const knowledge=observerNameKnowledge(options);
  return knowledge.full||knowledge.heard!==null;
}

function redactUnknownName(description,name,heardName=null){
  if(typeof name!=="string"||name.trim()==="")return description;
  const allowed=new Set(nameParts(heardName??"")
    .map(token=>token.toLocaleLowerCase()));
  const parts=[name.trim(),...nameParts(name)
    .filter(part=>!allowed.has(part.toLocaleLowerCase()))]
    .filter(part=>part.length>1).sort((a,b)=>b.length-a.length);
  return [...new Set(parts)].reduce((text,part)=>{
    const escaped=part.replace(/[|\\{}()[\]^$+*?.-]/g,"\\$&");
    return text.replace(new RegExp(
      "(?<![\\p{L}\\p{N}])"+escaped+"(?![\\p{L}\\p{N}])","giu",
    ),part===name.trim()&&heardName!==null?heardName:"a person");
  },description);
}

function boundedDescription(text){
  const words=[];
  for(const word of text.trim().split(/\s+/u)){
    if([...words,word].join(" ").length>120)break;
    words.push(word);
  }
  return words.join(" ")||"a person";
}

// This is an observer-relative projection, not a new identity authority.
// Objective stories have no observer and must not disclose civil names.
export function observablePerson({
  threadId,situation,observerThreadId=null,name=null,birthDate=null,sex=null,
  embodimentStore=null,situatedLifeStore=null,experienceStore=null,
  at=situation.establishedAt,
}={}){
  const knowledge=observerNameKnowledge({
    observerThreadId,threadId,situatedLifeStore,experienceStore,at,
  });
  const known=knowledge.full;
  const heardName=knowledge.heard;
  const appearance=publicAppearance(threadId,embodimentStore,birthDate,at,sex);
  const description=appearance?.description??"a person";
  // Objective World Stories have no observer, hence no authority to reveal
  // names. For unfamiliar witnesses, redact any identity in portrait prose.
  return Object.freeze({
    name:typeof name!=="string"?null:known?name:heardName,
    observableDescription:boundedDescription(known||appearance?.structured
      ?description:redactUnknownName(description,name,heardName)),
  });
}
