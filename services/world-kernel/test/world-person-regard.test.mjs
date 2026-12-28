import assert from "node:assert/strict";
import test from "node:test";
import { regardOfOther } from "../src/social-body.mjs";

const ME="thr_me";
const MOTHER="world_person:person_hh_mother01";
const AT="2026-12-24T18:00:00.000Z";
// The years of a childhood together and a few lately, as the World keeps them.
const store=({childhood=[],seen=[]})=>({
  listPerceivedRegard:()=>[],
  childhoodRegardOf:(_threadId,ref,{before})=>ref===MOTHER?childhood.filter(r=>r.asOf<before):[],
  listRecentOccurrenceStories:()=>seen.map((at,i)=>({encounterId:`enc_${i}`,occurredAt:at,story:{beats:[{kind:"occurrence",text:"x",featuring:[MOTHER]}]}})),
  heardEncounters:()=>[],
});
const regard=(act,by,asOf)=>({regardId:`r_${asOf}_${act}`,act,actorThreadId:by==="self"?ME:MOTHER,personThreadId:MOTHER,asOf,witnesses:0});
const LOCUS={orientation:null,selfRegard:0,persistence:0};
const days=(n)=>Array.from({length:n},(_,i)=>new Date(Date.parse("2026-12-01T18:00:00.000Z")+i*86_400_000).toISOString());

test("one of the World's people is held through the same regard as anyone met: known by time together, and what they showed it", () => {
  const warm=regardOfOther({experienceStore:store({seen:days(20),childhood:[regard("credited","them","2010-05-01T12:00:00.000Z"),regard("asked_advice","them","2015-05-01T12:00:00.000Z")]}),
    threadId:ME,other:MOTHER,at:AT,standingLocus:LOCUS});
  const cold=regardOfOther({experienceStore:store({seen:days(20),childhood:[regard("corrected","them","2010-05-01T12:00:00.000Z"),regard("overlooked","them","2015-05-01T12:00:00.000Z")]}),
    threadId:ME,other:MOTHER,at:AT,standingLocus:LOCUS});
  assert.ok(warm.knowing>0&&cold.knowing>0,"time together is knowing");
  assert.ok(warm.status!==undefined&&cold.status!==undefined,"standing is read as for anyone met");
  assert.ok(cold.treated>warm.treated,`warm ${warm.treated} cold ${cold.treated}: how they treated it places it differently`);
  assert.equal(regardOfOther({experienceStore:store({}),threadId:ME,other:MOTHER,at:AT}).knowing,0,"never met: no one");
});
