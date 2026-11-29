// What a Thread keeps coming back to (Body-drives plan C1, approved by Guy,
// November 25): its fullness can only point at something if that something
// has a name. World finds where the Thread's recent exchanges cluster by
// meaning; the Thread names that ground itself, in a few plain words, from
// its own words there, never from an interest's label (an interest called
// "books, libraries and discovery" was the method's form for one Thread).
// The name reaches the Body's words, so "you have had enough of this" says
// of what.
import { promptRequest } from "./cognition-prompts.mjs";
import { recentExchanges } from "./engagement.mjs";
import { closeness, encodeMeaning, unit } from "./meaning-vectors.mjs";
import { assertExactKeys, assertPlainObject, canonicalJson, sha256 } from "./persistence-common.mjs";

// Two exchanges go over the same ground when they are as close as the
// closest quarter of exchanges on staging (bge-m3, Nov 23: p50 0.67, p90
// 0.78), tighter than World's "ground you have covered" (0.65), so a shared
// manner of talking is less often taken for a shared subject (review, Nov 25).
const SAME_GROUND=0.72;
// A ground is a centre and at least two exchanges near it.
const AT_LEAST=2;
// Named again when where it clusters has moved, or after three days.
const SAME_NAME=0.85;
const RENAME_MS=3*86_400_000;
const WORDS=5,WORDS_CHARS=600;

// Where this Thread's recent exchanges cluster by meaning: the exchange with
// the most others near it, and those others. Null when nothing repeats.
export function repeatedGround({experienceStore,threadId,at}){
  if(typeof experienceStore?.exchangeMeanings!=="function")return null;
  const exchanges=recentExchanges({experienceStore,threadId,at});
  const meanings=experienceStore.exchangeMeanings(exchanges.map(item=>item.ref));
  const measured=exchanges.filter(item=>meanings.has(item.ref))
    .map(item=>({...item,vector:meanings.get(item.ref).vector}));
  let centre=null;
  for(const item of measured){
    const near=measured.filter(other=>other!==item&&closeness(item.vector,other.vector)>=SAME_GROUND);
    if(near.length>=AT_LEAST&&(centre===null||near.length>centre.near.length))centre={item,near};
  }
  if(centre===null)return null;
  const cluster=[centre.item,...centre.near];
  const sum=cluster[0].vector.map((_,i)=>cluster.reduce((total,item)=>total+item.vector[i],0));
  const closenessOf=centre.near.reduce((total,item)=>total+closeness(centre.item.vector,item.vector),0)/centre.near.length;
  return Object.freeze({centreRef:centre.item.ref,vector:unit(sum),closeness:Math.round(closenessOf*1000)/1000,
    texts:Object.freeze(cluster.slice(0,WORDS).map(item=>item.text.slice(0,WORDS_CHARS)))});
}

const NAME_SCHEMA=Object.freeze({type:"object",additionalProperties:false,required:["ground"],
  properties:{ground:{anyOf:[{type:"string",minLength:1,maxLength:120},{type:"null"}]}}});

// Keeps the name current: when the ground has moved or the name is old, the
// Thread names it again. Never fails the caller; a ground it does not name
// is left unnamed.
export function createRepeatedGroundNaming({experienceStore,modelAdapter,log=null}){
  const able=typeof experienceStore?.recordRepeatedGround==="function"&&typeof modelAdapter?.invoke==="function";
  return Object.freeze({
    async refresh({threadId,at}){
      if(!able)return null;
      try{
        const ground=repeatedGround({experienceStore,threadId,at});
        // Its exchanges no longer cluster: whatever it named is behind it.
        if(ground===null){experienceStore.forgetRepeatedGround?.(threadId);return null;}
        const named=experienceStore.getRepeatedGround(threadId);
        if(named!==null&&closeness(named.vector,ground.vector)>=SAME_NAME
          &&Date.parse(at)-Date.parse(named.at)<RENAME_MS)return named;
        const input={ownWords:ground.texts};
        const result=await modelAdapter.invoke({...promptRequest("experience.repeated-ground",{threadId}),
          input,responseSchema:NAME_SCHEMA,
          clientRequestId:`repeated-ground_${sha256(canonicalJson({threadId,input}))}`});
        assertPlainObject("repeated ground output",result.output);
        assertExactKeys("repeated ground output",result.output,["ground"]);
        const name=typeof result.output.ground==="string"
          ?result.output.ground.trim().replace(/^["“'‘]|["”'’.]$/gu,"").slice(0,120):"";
        if(!name){experienceStore.forgetRepeatedGround?.(threadId);return null;}
        experienceStore.recordRepeatedGround({threadId,at,centreRef:ground.centreRef,
          vector:encodeMeaning(ground.vector),name});
        // What it was named from, never the words: how many exchanges, how close.
        log?.(JSON.stringify({event:"repeated-ground",threadId,outcome:"named",exchanges:ground.texts.length,
          closeness:ground.closeness}));
        return experienceStore.getRepeatedGround(threadId);
      }catch(error){
        log?.(JSON.stringify({event:"repeated-ground",threadId,outcome:"failed",
          error:String(error?.message??error).slice(0,200)}));
        return null;
      }
    },
  });
}

// The name, while it is current: each reflection looks again at where the
// Thread's exchanges cluster, and renames it when that has moved or forgets
// it when they no longer cluster, so the Body never tells it it has had
// enough of what it has left for longer than until its next reflection
// (reviews, Nov 25 and 26). Reading it is one row, never the exchanges again.
export function namedGround({experienceStore,threadId,at}){
  const named=experienceStore?.getRepeatedGround?.(threadId)??null;
  if(named===null||Date.parse(at)<Date.parse(named.at)||Date.parse(at)-Date.parse(named.at)>RENAME_MS)return null;
  return Object.freeze({name:named.name,vector:named.vector});
}
export const repeatedGroundName=(options)=>namedGround(options)?.name??null;
