// Role in Fibre: Runs scene glances when a Thread arrives at a place,
// surfacing co-present people and library/venue holdings (ADR-0035).
import {feltIntensity} from "#core/src/felt-intensity.mjs";
import {feltLedgerRows} from "#core/src/development.mjs";

function recordFeltLedger(experienceStore,threadId,frame,{at,sourceRef,concerned=new Set()}){
  if(frame===null||typeof experienceStore.appendFeltLedgerRows!=="function")return;
  const rows=feltLedgerRows(frame,{at,channel:"lived",sourceRef,concerned});
  if(rows.length>0)experienceStore.appendFeltLedgerRows(threadId,rows,{recordedAt:at});
}
import {admitEncounterAttention,recognitionFor} from "./lived-encounter-attention.mjs";
import {resurfaceCuedMemories} from "./memory-availability.mjs";
import {admitGlance,appraiseGlance,bookInHand,knownBooks,ownBooksFelt,booksWithinReach,glanceItems,keepBookText,
  keepOneMoreBook,readHolding}
  from "./scene-glance.mjs";
import { shelvesOf } from "./venue-shelves.mjs";
import {createEncounterVisualization} from "./lived-encounter-visualization.mjs";
import {assertIsoTimestamp} from "./persistence-common.mjs";
import {observablePerson} from "./world-observable-person.mjs";
import {bodyTowardPeople,createBodyReadCache,livedRegulationForLivedHistory} from "./lived-now-regulation.mjs";
import {feltInReading,feltOnBooks,feltSocialBody,feltTowardPeople,fullOfItsGround} from "./interoceptive-cognition.mjs";
import {createExchangeMeaning} from "./exchange-meaning.mjs";
import {namedGround} from "./repeated-ground.mjs";
import {closeness} from "./meaning-vectors.mjs";
import {hereOf} from "./place-presence.mjs";

// Which books on offer are more of the ground this Thread keeps coming back
// to, and which are something other, by meaning: a book near that ground (at
// least MORE_OF) is more of it, one far from it (under OTHER_THAN) is other,
// and one between is left as it is. Absolute, so a table of books all far
// from that ground is never split into "more" and "other" (review, Nov 26).
// First guesses: each glance logs how close its books came, never their
// titles, so staging can set them. Only when that fullness is felt; nothing
// without meaning.
const MORE_OF=0.55,OTHER_THAN=0.45;
export async function booksFelt({frame,items,threadId,at,experienceStore,meaning,log=null}){
  const books=items.filter(item=>item.kind==="book");
  const ground=namedGround({experienceStore,threadId,at});
  if(books.length===0||ground===null||!fullOfItsGround(frame))return new Map();
  try{
    const vectors=await meaning.measure(books.map(item=>({ref:`book:${item.ref}`,at,
      text:`${item.title} by ${item.by}: ${(item.about??[]).join("; ")}`})));
    const near=books.filter(item=>vectors.has(`book:${item.ref}`))
      .map(item=>({ref:item.ref,close:closeness(vectors.get(`book:${item.ref}`),ground.vector)}));
    log?.(JSON.stringify({event:"books-felt",threadId,closeness:near.map(item=>Math.round(item.close*1000)/1000)}));
    return feltOnBooks(frame,{nearer:new Set(near.filter(item=>item.close>=MORE_OF).map(item=>item.ref)),
      other:new Set(near.filter(item=>item.close<OTHER_THAN).map(item=>item.ref))});
  }catch(error){
    log?.(JSON.stringify({event:"books-felt-unmeasured",threadId,message:String(error?.message??error).slice(0,160)}));
    return new Map();
  }
}

const FRESH_ATTENTION_MS=60*60_000;

// World-enacted arrival is objective history. This bounded work only joins
// historical co-presence to that action, then permits personal attention.
// The witness set was captured from the venue index at the enacted moment;
// delayed reconciliation never chooses people from a later scene.
export function createWorldArrivalPerception({
  experienceStore,livedNowStore,worldReader,semanticStateStore,memoryStore,
  modelAdapter,onExperienceQueued=null,now=()=>new Date().toISOString(),
  embodimentStore=null,catalogue=null,embedder=null,log=null,
}={}){
  // What each book on offer is about, by meaning, to say which are more of
  // the ground the Thread keeps coming back to (C3).
  const meaning=createExchangeMeaning({embedder,experienceStore});
  return Object.freeze({
    async runOnce(){
      const at=now();
      assertIsoTimestamp("arrival perception time",at);
      const due=experienceStore.listDueArrivalPerceptions({at});
      let failed=0,noticed=0;
      const results=[];
      for(const obligation of due){
        try{
          const arrival=livedNowStore.getSituation(obligation.situationId,{required:false});
          const place=arrival?.location?.kind==="place"
            ?livedNowStore.getWorldPlace(
              arrival.threadId,arrival.location.placeRef,{required:false},
            ):null;
          const arrivalHere=arrival?.location?.kind==="place"
            ?hereOf(livedNowStore,arrival.threadId,arrival.location.placeRef):null;
          const arrivalInside=arrivalHere===null?false
            :arrivalHere.kind!=="private"
              ||typeof livedNowStore.isInsidePrivatePlace!=="function"
              ||livedNowStore.isInsidePrivatePlace({
                placeRef:arrivalHere.hereRef,ownerThreadId:arrivalHere.ownerThreadId,
                threadId:arrival.threadId,at:obligation.dueAt,
              });
          const eligible=arrival?.provenance==="world_enacted"
            &&arrival?.establishedAt===obligation.dueAt
            &&arrivalInside
            &&arrivalHere?.hereRef===obligation.venueRef;
          const witnesses=eligible?obligation.witnesses.flatMap(candidate=>{
            // A resting life is not co-present anywhere.
            if(livedNowStore.threadLifeRests(candidate.threadId))return [];
            // A scheduled witness is only a hint. Later enacted history may
            // show a departure at precisely the arrival time.
            const situation=livedNowStore.getSituationAt(
              candidate.threadId,obligation.dueAt,
            );
            if(situation?.threadId!==candidate.threadId
              ||situation.location?.kind!=="place"
              ||situation.wakefulness==="asleep"){
              return [];
            }
            const witnessHere=hereOf(livedNowStore,candidate.threadId,situation.location.placeRef);
            if(witnessHere?.hereRef!==obligation.venueRef)return [];
            if(witnessHere.kind==="private"
              &&typeof livedNowStore.isInsidePrivatePlace==="function"
              &&!livedNowStore.isInsidePrivatePlace({
                placeRef:witnessHere.hereRef,ownerThreadId:witnessHere.ownerThreadId,
                threadId:candidate.threadId,at:obligation.dueAt,
              }))return [];
            return [situation];
          }):[];
          let encounterRef=null,glanced=false;
          const venueName=!eligible?null:typeof place?.physicalVenue?.displayName==="string"
            &&place.physicalVenue.displayName.trim()
            ?place.physicalVenue.displayName.trim()
            :arrivalHere?.displayName?.trim()??place?.displayName?.trim()??null;
          if(eligible&&!venueName)throw new TypeError("admitted arrival venue has no name");
          // A delayed process must not author retroactive psychological
          // attention using present-day private state. Its objective World
          // story remains inspectable, with attention not_appraised.
          const fresh=Date.parse(at)-Date.parse(obligation.dueAt)<=FRESH_ATTENTION_MS;
          // Books within reach are there whether or not anyone else is: the
          // week's display, the shelf this walk passes, the returns cart.
          const shelves=eligible&&fresh?shelvesOf(place,{log}):[];
          const reach=shelves.length>0
            ?await booksWithinReach({venueRef:obligation.venueRef,threadId:arrival.threadId,catalogue,experienceStore,at,shelves})
            :null;
          const holdings=reach===null?[]:[...reach.display,...(reach.shelf?.holdings??[]),...reach.returns,
            ...reach.modern.flatMap(corner=>corner.holdings)];
          const describe=situation=>{
            const identity=worldReader.getThread(situation.threadId,{
              required:false,
            })?.identity;
            const words=observablePerson({
              threadId:situation.threadId,situation,embodimentStore,
              name:identity?.name??null,birthDate:identity?.birthDate??null,
              sex:identity?.sex??null,
              at:obligation.dueAt,
            }).observableDescription;
            return words[0].toUpperCase()+words.slice(1);
          };
          // What anyone can see of a person here: a book in hand, or what they
          // are doing.
          const presence=situation=>{
            const book=bookInHand({experienceStore,threadId:situation.threadId,
              venueRef:obligation.venueRef,at:obligation.dueAt});
            return book!==null?`${describe(situation)} is reading "${book.title}" by ${book.by}.`
              :situation.outwardActivity?`${describe(situation)} is ${situation.outwardActivity}.`
              :`${describe(situation)} is present at the venue.`;
          };
          let encounter=null;
          if(witnesses.length>0){
            const story={storyVersion:"encounter-story-v0.1",
              beats:[
                {actorThreadId:arrival.threadId,kind:"action",
                  text:`${describe(arrival)} arrives at ${venueName}.`},
                ...witnesses.map(situation=>({
                  actorThreadId:situation.threadId,kind:"occurrence",
                  text:presence(situation),
                })),
              ]};
            encounter=experienceStore.recordEncounterStory({
              occurredAt:obligation.dueAt,
              threadPresence:[
                {threadId:arrival.threadId,situationId:arrival.situationId},
                ...witnesses.map(s=>({threadId:s.threadId,situationId:s.situationId})),
              ].sort((a,b)=>a.threadId.localeCompare(b.threadId)),
              story,
              visualization:createEncounterVisualization({
                occurredAt:obligation.dueAt,story,
                scene:`At ${place?.physicalVenue?.displayName??venueName??"an admitted shared place"}.`,
                sourceReferences:[arrival.situationId,obligation.venueRef],
                depictedThreadRefs:[],
              }),
            });
            encounterRef=encounter.encounterId;
            if(fresh){
              for(const situation of witnesses){
                const thread=worldReader.getThread(situation.threadId,{required:false});
                if(thread===null||thread.status==="retired")continue;
                const prior=experienceStore.getThreadEncounterAttention(
                  situation.threadId,encounter.encounterId,
                );
                const witnessFrame=prior===null&&typeof livedNowStore.listRecentSituations==="function"
                  ?livedRegulationForLivedHistory({
                    thread,livedNowStore,currentSituation:situation,experienceStore,memoryStore,
                    perceivedPeople:[{threadId:arrival.threadId,present:true,evidenceRef:arrival.situationId}],
                    asOf:obligation.dueAt,
                  }):null;
                const witnessConcerned=new Set([arrival.threadId]);
                const attention=await admitEncounterAttention({
                  thread,situation,encounterStory:encounter,selfRole:"witness",
                  semanticStates:prior===null
                    ?semanticStateStore.listCurrentState(situation.threadId):[],
                  memories:prior===null
                    ?memoryStore.listCurrentMemories(situation.threadId,{inMind:"background",
                      limit:6,newestFirst:true,
                    }).filter(m=>Date.parse(m.asOf)<=Date.parse(obligation.dueAt)):[],
                  body:witnessFrame===null?[]:feltSocialBody(witnessFrame),
                  feltIntensity:witnessFrame===null?null:feltIntensity(witnessFrame,{concerned:witnessConcerned}),
                  experienceStore,modelAdapter,onExperienceQueued,worldReader,
                });
                if(attention.outcome==="noticed"){
                  if(prior===null){
                    recordFeltLedger(experienceStore,situation.threadId,witnessFrame,{
                      at:attention.experience?.occurredAt??obligation.dueAt,
                      sourceRef:attention.experience?.experienceId??encounter.encounterId,
                      concerned:witnessConcerned,
                    });
                  }
                  noticed++;
                  // Existing personal experience, not co-presence itself,
                  // earns a distinct, one-shot voluntary social chance.
                  // A repeated attention replay cannot duplicate it.
                  // A resting arriver cannot be addressed.
                  if(!livedNowStore.threadLifeRests(arrival.threadId)){
                    experienceStore.enqueueObservedSocialOpportunity({
                      encounterRef:encounter.encounterId,
                      threadId:situation.threadId,situationId:situation.situationId,
                      counterpartyThreadId:arrival.threadId,
                      venueRef:obligation.venueRef,dueAt:obligation.dueAt,
                    });
                  }
                }
              }
            }
          }
          // The arriver takes in the place in one glance: the people present
          // and the books within reach, in the order its eye falls on them.
          const arrivingThread=fresh&&(witnesses.length>0||holdings.length>0)
            ?worldReader.getThread(arrival.threadId,{required:false}):null;
          if(arrivingThread!==null&&arrivingThread.status!=="retired"
            &&!livedNowStore.threadLifeRests(arrival.threadId)
            &&experienceStore.getThreadGlance(arrival.threadId,arrival.situationId)===null){
            const knownAs=recognitionFor({thread:arrivingThread,worldReader,experienceStore,
              at:obligation.dueAt});
            const readCache=createBodyReadCache();
            // How its Body takes each person present: how far it is at ease
            // with them, and curiosity toward anyone hardly known.
            const curious=feltTowardPeople(bodyTowardPeople({thread:arrivingThread,experienceStore,
              asOf:obligation.dueAt,people:witnesses.map(situation=>({threadId:situation.threadId,
                evidenceRef:situation.situationId})),readCache}));
            // The Body at the moment of choosing: weariness of the same and
            // what it would welcome instead, company wanted (W1), and the
            // books it feels drawn back to (ADR-0044). Felt, not an order.
            const frame=livedRegulationForLivedHistory({thread:arrivingThread,livedNowStore,
              currentSituation:arrival,experienceStore,asOf:obligation.dueAt,readCache});
            const items=knownBooks({experienceStore,threadId:arrival.threadId,items:glanceItems({venueRef:obligation.venueRef,at:obligation.dueAt,
              holdings:reach?.display??[],shelf:reach?.shelf??null,returns:reach?.returns??[],modern:reach?.modern??[],
              ownBooks:ownBooksFelt({experienceStore,threadId:arrival.threadId,frame,at:obligation.dueAt}),
              people:witnesses.map(situation=>{
                const known=knownAs(situation.threadId);
                const felt=curious.get(situation.threadId)?.join(" ");
                return {kind:"person",ref:situation.threadId,text:presence(situation),
                  ...(known?{knownAs:known}:{}),...(felt?{felt}:{})};
              })})});
            // Returning to a place can bring faded memories lived there (or in
            // that neighbourhood) one step back before the Thread takes in the room.
            resurfaceCuedMemories({
              threadId:arrival.threadId,memoryStore,experienceStore,
              cuePlaceRefs:[arrival.location?.placeRef,obligation.venueRef].filter(Boolean),
              cuePlaceNames:venueName?[venueName]:[],
              cueRef:arrival.situationId,at:obligation.dueAt,
            });
            const semanticStates=semanticStateStore.listCurrentState(arrival.threadId);
            const memories=memoryStore.listCurrentMemories(arrival.threadId,{inMind:"background",
              limit:6,newestFirst:true,
            }).filter(m=>Date.parse(m.asOf)<=Date.parse(obligation.dueAt));
            const body=feltSocialBody(frame);
            const onBooks=await booksFelt({frame,items,threadId:arrival.threadId,at:obligation.dueAt,
              experienceStore,meaning,log});
            const shown=items.map(item=>onBooks.has(item.ref)?{...item,felt:onBooks.get(item.ref)}:item);
            const appraisal=await appraiseGlance({thread:arrivingThread,situation:arrival,venueName,items:shown,
              semanticStates,memories,body,modelAdapter});
            const glanceConcerned=new Set([
              ...witnesses.map(situation=>situation.threadId),
              ...(arrival.location?.placeRef?[arrival.location.placeRef]:[]),
            ]);
            const glanceRecord=await admitGlance({thread:arrivingThread,situation:arrival,arrivalStory:encounter,items,appraisal,
              describeSelf:describe(arrival),experienceStore,onExperienceQueued,
              feltIntensity:frame===null?null:feltIntensity(frame,{concerned:glanceConcerned})});
            recordFeltLedger(experienceStore,arrival.threadId,frame,{
              at:arrival.establishedAt??obligation.dueAt,
              sourceRef:glanceRecord?.focusEncounterRef??glanceRecord?.glanceId??arrival.situationId,
              concerned:glanceConcerned,
            });
            // Having taken a book down, it opens it and reads.
            const taken=appraisal.focus===null?null:items[appraisal.focus];
            // The library keeps its own copy first when it can, so the pages
            // are there even when the catalogue is not.
            const takenHolding=taken?.kind==="book"?experienceStore.getVenueHolding(taken.ref):null;
            if(takenHolding!==null)await keepBookText({catalogue,experienceStore,holding:takenHolding,at});
            let readingMemories=memories;
            if(taken?.kind==="book"){
              const cueSubjects=[
                taken.title,takenHolding?.work?.title,takenHolding?.work?.about,
                ...(takenHolding?.work?.subjects??[]),...(takenHolding?.work?.topics??[]),
              ].filter(s=>typeof s==="string"&&s.trim());
              const bookCue=resurfaceCuedMemories({
                threadId:arrival.threadId,memoryStore,experienceStore,
                cueSubjects,cueRef:taken.ref,at:obligation.dueAt,
              });
              if(bookCue.resurfaced>0){
                readingMemories=memoryStore.listCurrentMemories(arrival.threadId,{inMind:"background",
                  limit:6,newestFirst:true,
                }).filter(m=>Date.parse(m.asOf)<=Date.parse(obligation.dueAt));
              }
            }
            // A reading that fails is lost, never retried as a different
            // moment; the arrival itself still completes.
            if(taken?.kind==="book")await readHolding({thread:arrivingThread,situation:arrival,holdingRef:taken.ref,
              describeSelf:describe(arrival),catalogue,experienceStore,semanticStates,memories:readingMemories,modelAdapter,
              // The fullness goes with a book only when it was felt as more of it.
              onExperienceQueued,body,felt:onBooks.get(taken.ref)?.startsWith("More of")?feltInReading(frame):null,
              intensityAfter:typeof livedNowStore.listRecentSituations==="function"
                ?({sourceRef=arrival.situationId,at:sittingAt=obligation.dueAt}={})=>{
                  const postAsOf=new Date(Date.parse(sittingAt)+1).toISOString();
                  const postFrame=livedRegulationForLivedHistory({thread:arrivingThread,livedNowStore,
                    currentSituation:arrival,experienceStore,memoryStore,asOf:postAsOf});
                  if(postFrame===null)return null;
                  recordFeltLedger(experienceStore,arrival.threadId,postFrame,{at:sittingAt,sourceRef});
                  return feltIntensity(postFrame);
                }:null}).catch(error=>console.warn(JSON.stringify({event:"book-reading-failed",
                holdingRef:taken.ref,message:String(error?.message??error).slice(0,160)})));
            glanced=true;
            if(appraisal.focus!==null)noticed++;
            // And one more book within reach, so the library comes to hold its own.
            await keepOneMoreBook({catalogue,experienceStore,holdings,at});
          }
          experienceStore.completeArrivalPerception({
            situationId:obligation.situationId,encounterRef,at,
          });
          results.push({situationId:obligation.situationId,
            outcome:encounterRef!==null?"recorded":glanced?"glanced":"not_observable",
            encounterId:encounterRef});
        }catch(error){
          failed++;
          results.push({situationId:obligation.situationId,outcome:"failed",
            message:String(error?.message??error).slice(0,180)});
        }
      }
      const nextDueAt=experienceStore.nextArrivalPerceptionAt();
      return Object.freeze({
        attempted:due.length,failed,noticed,nextDueAt,
        hasDue:nextDueAt!==null&&Date.parse(nextDueAt)<=Date.parse(at),
        results:Object.freeze(results),
      });
    },
  });
}
