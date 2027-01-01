import { installedWorldStateStorage } from "./support/world-state-storage-fixture.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync,readFileSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openWorldStore } from "../src/persistence.mjs";
import { openLivedExperienceStore } from "../src/lived-experience-store.mjs";
import { openLivedNowStore } from "../src/lived-now-store.mjs";
import { normalizeCurrentSituation } from "../src/lived-now.mjs";
import { canonicalJson,sha256 } from "../src/persistence-common.mjs";
import { createEncounterVisualization } from "../src/lived-encounter-visualization.mjs";
import { openRelationshipInspectionStore } from "../src/relationship-inspection.mjs";
import {
  admitMeetingProposal,
  admitMessageMeetingAgreement,
  admitMessageMeetingProposal,
  appointmentsForPlanning,
  createAppointmentProcess,
  earliestMeetingAt,
  meetingContextFor,
  qualifiedPlaceName,
} from "../src/appointments.mjs";
import { expressLaterContact } from "../src/lived-contact-cognition.mjs";
import { createThreadContactPerception } from "../src/thread-contact-perception.mjs";

const seed=JSON.parse(readFileSync(
  new URL("../../../fixtures/threads/mina.thread.json",import.meta.url),"utf8",
));
const KADIR="thr_meet_kadir",HABIBA="thr_meet_habiba";
const AGREED_AT="2026-11-08T16:00:00.000Z";   // 09:00 in Phoenix
const PLAN_END="2026-11-09T04:00:00.000Z";
const TEN_TOMORROW="2026-11-09T17:00:00.000Z"; // 10:00 in Phoenix

function fixture(){
  const directory=mkdtempSync(join(tmpdir(),"fibre-appointments-"));
  const path=join(directory,"world.sqlite");
  const storage=installedWorldStateStorage(path);
  const world=openWorldStore(storage),lived=openLivedNowStore(storage);
  const experience=openLivedExperienceStore(storage);
  for(const [threadId,name] of [[KADIR,"Abel Ali"],[HABIBA,"Tigist Noor"]]){
    const thread=structuredClone(seed);
    thread.threadId=threadId;thread.identity.name=name;thread.provenance.lastEventId="evt_"+threadId;
    world.seedThread(thread);
  }
  const venue=(label,lat)=>lived.admitPublicPlace({
    venueIdentity:`fixture:${label}`,displayName:label,streetAddress:`${label} Street`,
    locality:"Tucson",country:"United States",countryCode:"US",lat,long:-110.97,
    timeZone:"America/Phoenix",evidenceRef:`https://example.org/${label}`,affordances:["Sitting"],
  });
  const library=venue("Library",32.22),cafe=venue("Corner Cafe",32.23),home=venue("Park",32.24);
  const db=new DatabaseSync(path,{enableForeignKeyConstraints:true});
  const enact=(threadId,at,place)=>{
    const situation=normalizeCurrentSituation({
      situationId:`sit_${threadId}_${at.replace(/[^0-9]/gu,"")}`,threadId,establishedAt:at,
      phase:"at_place",location:{kind:"place",placeRef:place.ref},mediatedContext:null,
      activity:"Being here.",wakefulness:"awake",reason:"Ordinary life.",participantRefs:[],
      evidenceRefs:["evt_"+threadId],sourcePlanRefs:["plan_"+threadId],
      resolution:{kind:"personal_plan",conflict:false,observedDivergence:false,
        governingPlanRef:"plan_"+threadId,constrainedPlanRef:null,summary:"Enacted."},
      provenance:"world_enacted",
    });
    const json=canonicalJson(situation);
    db.prepare(`INSERT INTO current_situation_records(situation_id,thread_id,established_at,record_json,record_digest)
      VALUES (?,?,?,?,?)`).run(situation.situationId,threadId,at,json,"sha256:"+sha256(json));
    return situation;
  };
  const planUntil=(threadId,horizonEnd)=>lived.recordPlan({
    planId:"plan_meet_"+threadId,kind:"personal",subjectThreadId:threadId,
    owner:{partyId:threadId,kind:"thread"},authoredAt:AGREED_AT,horizonStart:AGREED_AT,horizonEnd,
    stops:[{startAt:AGREED_AT,endAt:horizonEnd,physicalPlaceRef:library.ref,mediatedContext:null,
      activity:"Read.",purpose:"Read.",companionRefs:[],travelFromPrevious:null}],
    sourceReferences:[world.listEvents(threadId)[0].eventId,library.ref],
    cognition:{provider:"fixture",modelId:"fixture-plan",providerRequestId:null},
  });
  const conversation=(beats)=>{
    const story={storyVersion:"encounter-story-v0.1",beats};
    return experience.recordEncounterStory({occurredAt:AGREED_AT,story,
      threadPresence:[KADIR,HABIBA].map(threadId=>({threadId,situationId:`sit_${threadId}_library`})),
      visualization:createEncounterVisualization({occurredAt:AGREED_AT,story,scene:"At the library.",
        sourceReferences:[library.ref],depictedThreadRefs:[]})});
  };
  const close=()=>{db.close();experience.close();lived.close();world.close();
    rmSync(directory,{recursive:true,force:true});};
  return {storage,world,lived,experience,library,cafe,home,enact,planUntil,conversation,close};
}

const proposalModel=(asked,answer)=>({async invoke(request){
  asked.push(request.input);
  return {output:answer(request.input)};
}});

test("an agreed proposal becomes an appointment both will plan around; a declined one still teaches the place",async()=>{
  const f=fixture();
  try{
    f.enact(KADIR,AGREED_AT,f.library);f.enact(HABIBA,AGREED_AT,f.library);
    f.enact(KADIR,"2026-11-07T16:00:00.000Z",f.cafe);
    f.planUntil(KADIR,PLAN_END);f.planUntil(HABIBA,PLAN_END);
    const asked=[];
    const cafeAtTen=proposalModel(asked,input=>({
      placeRef:input.places.find(place=>place.name==="Corner Cafe").placeRef,localStart:"2026-11-09T10:00"}));
    const threads=[f.world.getThread(KADIR),f.world.getThread(HABIBA)];
    const admit=(story,modelAdapter)=>admitMeetingProposal({encounterStory:story,threads,
      livedNowStore:f.lived,experienceStore:f.experience,modelAdapter,at:AGREED_AT});

    const declined=await admit(f.conversation([
      {actorThreadId:KADIR,kind:"utterance",text:"Shall we meet at the Corner Cafe tomorrow at ten?",proposesMeeting:true},
      {actorThreadId:HABIBA,kind:"utterance",text:"I don't think I can."},
    ]),cafeAtTen);
    assert.equal(declined.outcome,"proposed","a declined proposal became an appointment");
    assert.ok(f.lived.listKnownPublicPlaces(HABIBA).some(place=>place.ref===f.cafe.ref),
      "being told where to meet did not teach the place");
    assert.ok(asked[0].places.some(place=>place.placeRef===f.cafe.ref),
      "the proposer could not name a place it has been to");

    const tooSoon=await admit(f.conversation([
      {actorThreadId:KADIR,kind:"utterance",text:"Meet me at the cafe in an hour?",proposesMeeting:true},
      {actorThreadId:HABIBA,kind:"utterance",text:"Yes, in an hour.",agreesToMeet:true},
    ]),proposalModel([],input=>({placeRef:input.places[0].placeRef,localStart:"2026-11-08T10:00"})));
    assert.equal(tooSoon.outcome,"unresolved","an appointment fell inside a plan already made");

    const agreed=await admit(f.conversation([
      {actorThreadId:KADIR,kind:"utterance",text:"Corner Cafe, tomorrow at ten?",proposesMeeting:true},
      {actorThreadId:HABIBA,kind:"utterance",text:"Yes, ten at the cafe.",agreesToMeet:true},
    ]),cafeAtTen);
    assert.equal(agreed.startsAt,TEN_TOMORROW,"the agreed local time was not kept as its instant");
    const planned=appointmentsForPlanning({experienceStore:f.experience,livedNowStore:f.lived,
      worldReader:f.world,threadId:HABIBA,from:PLAN_END,to:"2026-11-09T18:00:00.000Z"});
    assert.deepEqual(planned.map(item=>[item.placeRef,item.startsAt,item.proposedBy]),
      [[f.cafe.ref,TEN_TOMORROW,"them"]],"the appointment did not reach the partner's next plan");
    const inspection=openRelationshipInspectionStore(f.storage);
    try{
      assert.ok(inspection.inspect({since:AGREED_AT}).doors.some(door=>door.door==="time"),
        "agreeing did not open the time door");
    }finally{inspection.close();}
  }finally{f.close();}
});

test("whether each came is read from where they were; the one who waited experiences only the fact",async()=>{
  const f=fixture();
  try{
    const story=f.conversation([{actorThreadId:KADIR,kind:"utterance",text:"Tomorrow at ten?"}]);
    f.experience.recordAppointment({appointmentId:"apt_fixture",
      proposerThreadId:KADIR,partnerThreadId:HABIBA,placeRef:f.cafe.ref,venueRef:f.cafe.physicalVenue.ref,
      placeName:"Corner Cafe",startsAt:TEN_TOMORROW,agreedAt:AGREED_AT,encounterRef:story.encounterId});
    f.enact(KADIR,"2026-11-09T16:50:00.000Z",f.cafe);
    f.enact(HABIBA,"2026-11-09T15:00:00.000Z",f.home);
    let now=Date.parse("2026-11-09T17:20:00.000Z");
    const queued=[];
    const process=createAppointmentProcess({experienceStore:f.experience,livedNowStore:f.lived,
      worldReader:f.world,clock:()=>now,onExperienceQueued:item=>queued.push(item.threadId)});

    assert.equal((await process.runOnce()).completed,0,"an appointment was judged before its window closed");
    f.lived.scheduleNextLivedBoundary({threadId:HABIBA,situationId:`sit_${HABIBA}_20261109150000000`,
      dueAt:"2026-11-09T17:10:00.000Z"});
    now=Date.parse("2026-11-09T17:31:00.000Z");
    assert.equal((await process.runOnce()).completed,0,"a life not yet enacted through the window was judged");
    f.lived.settleLivedBoundary({threadId:HABIBA,situationId:`sit_${HABIBA}_20261109150000000`,
      dueAt:"2026-11-09T17:10:00.000Z"});

    const [settled]=(await process.runOnce()).results;
    assert.deepEqual([settled.outcome,settled.absent],["broken",[HABIBA]],
      "where each actually was did not decide the outcome");
    const [recorded]=f.experience.listAppointments(KADIR);
    assert.equal(recorded.outcome,"broken","the outcome was not recorded");
    assert.deepEqual(queued.sort(),[HABIBA,KADIR].sort(),"each party did not get its own experience to reflect on");
    assert.equal((await process.runOnce()).completed,0,"a settled appointment was judged again");
  }finally{f.close();}
});

test("in talk, a Thread knows its local day and time and the places it knows, with what is on there this week", async () => {
  const { meetingContextFor } = await import("../src/appointments.mjs");
  const at = "2026-12-24T07:00:00.000Z";
  const venue = (ref, name, programs) => ({ ref, displayName: name, physicalVenue: { ref: `v_${ref}` }, timeZone: "Africa/Addis_Ababa",
    ...(programs ? { discovery: { programs } } : {}) });
  const places = {
    wpl_cafe: venue("wpl_cafe", "the corner café"),
    wpl_church: venue("wpl_church", "the parish church", [{ days: [0], from: "06:00", to: "09:00", what: "Sunday liturgy" }]),
  };
  const livedNowStore = {
    currentLocationTimeZone: () => "Africa/Addis_Ababa",
    getCurrentSituation: () => ({ location: { kind: "transit" } }),
    listRecentSituations: () => [{ location: { placeRef: "wpl_cafe" } }],
    listKnownPublicPlaces: () => [{ ref: "wpl_church" }],
    getPublicPlace: (ref) => places[ref] ?? null,
  };
  const context = meetingContextFor({ livedNowStore, threadId: "thr_x", at });
  assert.match(context.localNow, /Thursday/u);
  assert.equal(context.placesYouKnow[0].place, "the parish church", "a place with something on comes first");
  assert.equal(context.placesYouKnow[0].onThere[0].what, "Sunday liturgy");
  assert.deepEqual(context.placesYouKnow[1], { place: "the corner café" });
  assert.equal(meetingContextFor({ livedNowStore: { ...livedNowStore, currentLocationTimeZone: () => null }, threadId: "thr_x", at }), null);
});

test("learnMentionedPublicPlaces learns only teller-known public venues with friend provenance, ignoring private/unknown/known and replaying idempotently", async () => {
  const { learnMentionedPublicPlaces } = await import("../src/appointments.mjs");
  const f = fixture();
  try {
    const market = f.lived.admitPublicPlace({
      venueIdentity: "fixture:addis:shiro-meda",
      displayName: "Shiro Meda Weaving Market",
      streetAddress: "Entoto Road",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.064,
      long: 38.758,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/shiro-meda",
      affordances: ["Browse woven cloth"],
    });
    const unseen = f.lived.admitPublicPlace({
      venueIdentity: "fixture:addis:unseen-park",
      displayName: "Unseen Park",
      streetAddress: "Park Lane",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.04,
      long: 38.76,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/unseen",
      affordances: ["Walk"],
    });
    // Kadir knows market and cafe (not unseen); Habiba already knows cafe.
    f.lived.learnPublicPlace(KADIR, market.ref);
    f.lived.learnPublicPlace(KADIR, f.cafe.ref);
    f.lived.learnPublicPlace(HABIBA, f.cafe.ref);

    const first = learnMentionedPublicPlaces({
      livedNowStore: f.lived,
      listenerThreadId: HABIBA,
      tellerThreadId: KADIR,
      placeRefs: [market.ref, f.cafe.ref, unseen.ref, f.home.ref, market.ref],
      at: AGREED_AT,
      sourceRef: "enc_talk_001",
    });
    assert.deepEqual(first, [market.ref],
      "only the teller-known public venue new to the listener is learned; private, unknown, and already-known places are ignored");

    const friendLearned = f.lived.listFriendLearnedPublicPlaces(HABIBA);
    assert.equal(friendLearned.length, 1);
    assert.equal(friendLearned[0].placeRef, market.ref);
    assert.equal(friendLearned[0].learnedFromThreadId, KADIR);
    assert.equal(friendLearned[0].sourceRef, "enc_talk_001");
    assert.equal(friendLearned[0].learnedAt, AGREED_AT);

    // Replaying the same sourceRef is a no-op and preserves original provenance.
    const replay = learnMentionedPublicPlaces({
      livedNowStore: f.lived,
      listenerThreadId: HABIBA,
      tellerThreadId: KADIR,
      placeRefs: [market.ref],
      at: "2026-11-08T13:00:00.000Z",
      sourceRef: "enc_talk_001",
    });
    assert.deepEqual(replay, [], "replaying learnMentionedPublicPlaces is idempotent");
    assert.equal(f.lived.listFriendLearnedPublicPlaces(HABIBA)[0].learnedAt, AGREED_AT);
  } finally {
    f.close();
  }
});

test("admitMeetingProposal resolves offered place keys and records friend-learned provenance on public venues", async () => {
  const f = fixture();
  try {
    f.enact(KADIR, "2026-11-08T17:00:00.000Z", f.cafe);
    f.enact(HABIBA, "2026-11-08T17:00:00.000Z", f.home);
    const story = f.conversation([
      { actorThreadId: KADIR, kind: "utterance", text: "Let's meet at Corner Cafe tomorrow at ten.", proposesMeeting: true },
      { actorThreadId: HABIBA, kind: "utterance", text: "Ten tomorrow works.", agreesToMeet: true },
    ]);
    const res = await admitMeetingProposal({
      encounterStory: story,
      threads: [f.world.getThread(KADIR), f.world.getThread(HABIBA)],
      livedNowStore: f.lived,
      experienceStore: f.experience,
      at: AGREED_AT,
      offeredPlaces: [{ key: "v1", placeRef: f.cafe.ref }],
      modelAdapter: {
        async invoke(req) {
          assert.ok(req.responseSchema.properties.placeRef.anyOf[0].enum.includes("v1"),
            "offered place key v1 must be allowed in proposal resolution schema");
          return { output: { placeRef: "v1", localStart: "2026-11-09T10:00" } };
        },
      },
    });
    assert.equal(res.outcome, "agreed");
    assert.equal(res.placeRef, f.cafe.ref);
    const learned = f.lived.listFriendLearnedPublicPlaces(HABIBA);
    assert.equal(learned.length, 1);
    assert.equal(learned[0].placeRef, f.cafe.ref);
    assert.equal(learned[0].learnedFromThreadId, KADIR);
    assert.equal(learned[0].sourceRef, story.encounterId);
  } finally {
    f.close();
  }
});

test("listObservedPublicPlacesOf returns only public venues where this Thread itself saw them, excluding homes and unobserved visits", () => {
  const f = fixture();
  try {
    const library = f.lived.admitPublicPlace({
      venueIdentity: "fixture:addis:library",
      displayName: "Public Reading Hall",
      streetAddress: "12 Main Rd",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.03,
      long: 38.75,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/library",
      affordances: ["Read"],
    });
    const secretPark = f.lived.admitPublicPlace({
      venueIdentity: "fixture:addis:park",
      displayName: "Quiet Park",
      streetAddress: "Park Rd",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.05,
      long: 38.76,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/park",
      affordances: ["Walk"],
    });

    const recordShared = (at, presence, text) => f.experience.recordEncounterStory({
      occurredAt: at,
      threadPresence: presence,
      story: { storyVersion: "encounter-story-v0.1", beats: [{ actorThreadId: null, kind: "occurrence", text }] },
      visualization: createEncounterVisualization({
        occurredAt: at,
        story: { storyVersion: "encounter-story-v0.1", beats: [{ actorThreadId: null, kind: "occurrence", text }] },
        scene: "Observed encounter.",
        sourceReferences: presence.map((p) => p.situationId),
        depictedThreadRefs: [],
      }),
    });

    // 1. Two separate stays where Kadir saw Habiba at library (counts as 2 visits).
    const kLib1 = f.enact(KADIR, "2026-11-08T09:00:00.000Z", library);
    const hLib1 = f.enact(HABIBA, "2026-11-08T09:00:00.000Z", library);
    recordShared("2026-11-08T09:10:00.000Z", [
      { threadId: KADIR, situationId: kLib1.situationId },
      { threadId: HABIBA, situationId: hLib1.situationId },
    ], "First meeting at reading hall.");

    const kLib2 = f.enact(KADIR, "2026-11-09T09:00:00.000Z", library);
    const hLib2 = f.enact(HABIBA, "2026-11-09T09:00:00.000Z", library);
    recordShared("2026-11-09T09:10:00.000Z", [
      { threadId: KADIR, situationId: kLib2.situationId },
      { threadId: HABIBA, situationId: hLib2.situationId },
    ], "Second meeting at reading hall.");

    // 2. One stay at cafe with THREE encounters -> still counts as 1 stay (ranked behind library's 2).
    const kCafe = f.enact(KADIR, "2026-11-09T11:00:00.000Z", f.cafe);
    const hCafe = f.enact(HABIBA, "2026-11-09T11:00:00.000Z", f.cafe);
    for (let i = 0; i < 3; i += 1) {
      recordShared(`2026-11-09T11:0${i + 1}:00.000Z`, [
        { threadId: KADIR, situationId: kCafe.situationId },
        { threadId: HABIBA, situationId: hCafe.situationId },
      ], `Cafe moment ${i}.`);
    }

    const privateHome = f.lived.resolvePlace({
      threadId: HABIBA,
      name: "Habiba's Family Rooms",
      city: "Addis Ababa",
      country: "Ethiopia",
      kind: "place",
    }).place;

    // 3. Shared encounter at private home -> must NEVER be returned.
    const kHome = f.enact(KADIR, "2026-11-09T14:00:00.000Z", privateHome);
    const hHome = f.enact(HABIBA, "2026-11-09T14:00:00.000Z", privateHome);
    recordShared("2026-11-09T14:05:00.000Z", [
      { threadId: KADIR, situationId: kHome.situationId },
      { threadId: HABIBA, situationId: hHome.situationId },
    ], "Shared moment at private home.");

    // 4. Habiba alone at secretPark (Kadir NOT present) -> must NEVER be leaked.
    const hPark = f.enact(HABIBA, "2026-11-09T16:00:00.000Z", secretPark);
    recordShared("2026-11-09T16:05:00.000Z", [
      { threadId: HABIBA, situationId: hPark.situationId },
    ], "Habiba walked alone at the park.");

    const observed = f.experience.listObservedPublicPlacesOf(KADIR, [HABIBA], {
      since: "2026-11-07T00:00:00.000Z",
      before: "2026-11-10T00:00:00.000Z",
      limit: 2,
    });
    assert.deepEqual(
      observed.get(HABIBA).map((p) => [p.placeRef, p.displayName, p.count]),
      [
        [library.ref, "Public Reading Hall", 2],
        [f.cafe.ref, "Corner Cafe", 1],
      ],
      "only observed public venues returned, ranked by distinct stays (never homes, never unobserved visits)",
    );

    // 5. Life-epoch clamping excludes pre-epoch observations.
    f.experience.recordLifeEpoch({
      threadId: KADIR,
      startedAt: "2026-11-09T10:00:00.000Z",
      reason: "pilot_re_genesis",
      recordedAt: "2026-11-09T10:00:00.000Z",
    });
    const postEpoch = f.experience.listObservedPublicPlacesOf(KADIR, [HABIBA], {
      since: "2026-11-07T00:00:00.000Z",
      before: "2026-11-10T00:00:00.000Z",
      limit: 2,
    });
    assert.deepEqual(
      postEpoch.get(HABIBA).map((p) => p.placeRef),
      [f.cafe.ref],
      "pre-epoch observations are hidden by the Thread's life epoch",
    );
  } finally {
    f.close();
  }
});

test("whenAndWhere exposes only this Thread's own currentPlanEndsAt in local time, never the partner's", () => {
  const f = fixture();
  try {
    f.enact(KADIR, AGREED_AT, f.cafe);
    f.enact(HABIBA, AGREED_AT, f.home);
    // Kadir's plan ends at 2026-11-09T04:00Z (Sunday 21:00 Phoenix); Habiba's ends 6 hours later.
    const ctx = meetingContextFor({
      livedNowStore: {
        ...f.lived,
        getCurrentSituation: (id) => f.lived.getCurrentSituation(id),
        listRecentSituations: (id, opts) => f.lived.listRecentSituations(id, opts),
        listKnownPublicPlaces: (id) => f.lived.listKnownPublicPlaces(id),
        getPublicPlace: (ref) => f.lived.getPublicPlace(ref),
        currentLocationTimeZone: (id) => f.lived.currentLocationTimeZone(id),
        latestPlan: (id) => ({
          horizonEnd: id === KADIR ? "2026-11-09T04:00:00.000Z" : "2026-11-09T10:00:00.000Z",
        }),
      },
      threadId: KADIR,
      at: AGREED_AT,
    });
    assert.ok(ctx !== null);
    assert.match(ctx.currentPlanEndsAt, /21:00/u, "currentPlanEndsAt must reflect Kadir's own plan end in local time");
    assert.equal(ctx.currentPlanEndsAt.includes("03:00"), false, "partner plan end must never leak into whenAndWhere");
  } finally {
    f.close();
  }
});

test("message meeting proposals stay hidden when ignored, turn into appointments when noticed and agreed, supersede on counter-proposal, expire, and treat unbacked agree as none", async () => {
  const f = fixture();
  try {
    f.enact(KADIR, AGREED_AT, f.cafe);
    f.enact(HABIBA, AGREED_AT, f.home);
    const proposer = f.world.getThread(KADIR);
    const partner = f.world.getThread(HABIBA);

    // 1. expressLaterContact treats agree with no pendingProposalFromThem as none without throwing.
    const unbackedAgree = await expressLaterContact({
      thread: partner,
      afterthoughts: [{ kind: "question", text: "Think of Kadir." }],
      candidate: { partyId: KADIR, recipientKind: "thread", displayName: "Kadir", relationKind: "social_contact", relationshipFacts: [] },
      privateDecision: { decision: "contact", recipientPartyId: KADIR, reason: "Reply warmly." },
      modelAdapter: {
        async invoke() {
          return { output: { messageText: "Yes, sounds good!", meetingIntent: "agree" }, provenance: { provider: "fixture", modelId: "test" } };
        },
      },
    });
    assert.equal(unbackedAgree.meetingIntent, "none", "agree with no pending proposal must normalize to none");

    // Direct admitMessageMeetingAgreement with nothing pending also returns none without throwing.
    const noneYet = admitMessageMeetingAgreement({
      messageId: "msg_unbacked_agree",
      proposerThreadId: KADIR,
      partnerThreadId: HABIBA,
      experienceStore: f.experience,
      at: AGREED_AT,
    });
    assert.equal(noneYet.outcome, "none");

    // 2. Unresolved proposal returns outcome=unresolved cleanly without recording a proposal.
    const unresolved = await admitMessageMeetingProposal({
      messageId: "msg_unresolved_1",
      messageText: "Maybe someday!",
      proposer,
      partner,
      livedNowStore: f.lived,
      experienceStore: f.experience,
      modelAdapter: {
        async invoke() {
          return { output: { placeRef: null, localStart: null }, provenance: { provider: "fixture", modelId: "test" } };
        },
      },
      at: AGREED_AT,
    });
    assert.equal(unresolved.outcome, "unresolved");

    // 3. Valid proposal from Kadir -> Habiba stays hidden AND teaches nothing until noticed!
    const proposed = await admitMessageMeetingProposal({
      messageId: "msg_kadir_prop_1",
      messageText: "Let's meet at Corner Cafe tomorrow at 10.",
      proposer,
      partner,
      livedNowStore: f.lived,
      experienceStore: f.experience,
      modelAdapter: {
        async invoke() {
          return { output: { placeRef: f.cafe.ref, localStart: "2026-11-09T10:00" }, provenance: { provider: "fixture", modelId: "test" } };
        },
      },
      at: AGREED_AT,
    });
    assert.equal(proposed.outcome, "proposed");
    assert.equal(proposed.placeRef, f.cafe.ref);
    assert.equal(proposed.startsAt, TEN_TOMORROW);
    assert.ok(!f.lived.listKnownPublicPlaces(HABIBA).some((p) => p.ref === f.cafe.ref),
      "sending a message proposal must not leak/teach the venue before the recipient notices it");

    // Before notice (or when createThreadContactPerception passes/ignores the message):
    // Habiba sees NO pending proposal and cannot agree.
    const habibaSit = f.lived.getCurrentSituation(HABIBA);
    const makePerception = (outcome, messageId, atIso) => createThreadContactPerception({
      contactStore: {
        listDueContactReceptions: () => [{
          messageId,
          senderThreadId: KADIR,
          recipientThreadId: HABIBA,
          messageText: "Let's meet at Corner Cafe tomorrow at 10.",
          situationId: habibaSit.situationId,
          perceivedAt: atIso,
          senderName: "Abel Ali",
        }],
        nextContactReceptionAt: () => null,
        claimContactReception: () => { throw new Error("already claimed"); },
        settleContactReception: () => {},
        failContactReception: () => false,
      },
      livedNow: { ensure: async () => habibaSit },
      livedNowStore: f.lived,
      worldReader: f.world,
      semanticStateStore: { listCurrentState: () => [] },
      memoryStore: { listCurrentMemories: () => [] },
      experienceStore: f.experience,
      modelAdapter: {
        async invoke() {
          return {
            output: outcome === "noticed"
              ? { outcome: "noticed", experienceText: "Abel suggested Corner Cafe tomorrow.", passedReason: null, safety: null, newToMe: "new", moment: null, happenings: [] }
              : { outcome: "passed", experienceText: null, passedReason: "Busy with chores.", safety: null, newToMe: null, moment: null, happenings: [] },
            provenance: { provider: "fixture", modelId: "perception" },
          };
        },
      },
      now: () => atIso,
    });
    // Ignored message leaves proposal unnoticed, invisible, and teaches nothing.
    await makePerception("passed", "msg_kadir_prop_1", "2026-11-08T16:10:00.000Z").runOnce();
    assert.ok(!f.lived.listKnownPublicPlaces(HABIBA).some((p) => p.ref === f.cafe.ref),
      "an ignored message must never teach the proposed venue");
    assert.deepEqual(
      f.experience.listNoticedOpenProposalsFrom({ partnerThreadId: HABIBA, proposerThreadId: KADIR, at: "2026-11-08T16:10:00.000Z" }),
      [],
      "an ignored or unnoticed message must never surface a meeting proposal",
    );
    assert.equal(
      admitMessageMeetingAgreement({
        messageId: "msg_habiba_too_early",
        proposerThreadId: KADIR,
        partnerThreadId: HABIBA,
        livedNowStore: f.lived,
        experienceStore: f.experience,
        at: "2026-11-08T16:10:00.000Z",
      }).outcome,
      "none",
    );

    // 4. Habiba notices Kadir's message via createThreadContactPerception -> learns venue with provenance, proposal surfaces; after starts_at it expires.
    await makePerception("noticed", "msg_kadir_prop_1", "2026-11-08T16:15:00.000Z").runOnce();
    const learnedRow = f.lived.listFriendLearnedPublicPlaces(HABIBA).find((row) => row.placeRef === f.cafe.ref);
    assert.equal(learnedRow?.learnedFromThreadId, KADIR, "noticing the message proposal must teach the venue with proposer provenance");
    assert.equal(learnedRow?.sourceRef, "msg_kadir_prop_1");
    assert.equal(learnedRow?.learnedAt, "2026-11-08T16:15:00.000Z");
    const open = f.experience.listNoticedOpenProposalsFrom({
      partnerThreadId: HABIBA,
      proposerThreadId: KADIR,
      at: "2026-11-08T16:20:00.000Z",
    });
    assert.equal(open.length, 1);
    assert.equal(open[0].placeName, "Corner Cafe");
    // Once starts_at passes, open proposal expires and is not surfaced.
    assert.deepEqual(
      f.experience.listNoticedOpenProposalsFrom({
        partnerThreadId: HABIBA,
        proposerThreadId: KADIR,
        at: TEN_TOMORROW,
      }),
      [],
      "expired proposals must not surface once starts_at passes",
    );

    // 5. Counter-proposal from Habiba -> Kadir supersedes Kadir's open proposal and records Habiba's!
    const laterTime = "2026-11-09T20:00:00.000Z"; // 13:00 Phoenix
    const counter = await admitMessageMeetingProposal({
      messageId: "msg_habiba_counter_1",
      messageText: "How about Corner Cafe at 1pm instead?",
      proposer: partner,
      partner: proposer,
      livedNowStore: f.lived,
      experienceStore: f.experience,
      modelAdapter: {
        async invoke() {
          return { output: { placeRef: f.cafe.ref, localStart: "2026-11-09T13:00" }, provenance: { provider: "fixture", modelId: "test" } };
        },
      },
      at: "2026-11-08T16:30:00.000Z",
    });
    assert.equal(counter.outcome, "proposed");
    assert.equal(counter.startsAt, laterTime);
    // Kadir's earlier proposal is now superseded!
    assert.deepEqual(
      f.experience.listNoticedOpenProposalsFrom({
        partnerThreadId: HABIBA,
        proposerThreadId: KADIR,
        at: "2026-11-08T16:35:00.000Z",
      }),
      [],
      "counter-proposal must supersede the earlier open proposal",
    );

    // 6. Kadir notices Habiba's counter-proposal; agreeing when Kadir's own current plan horizonEnd + MINIMUM_NOTICE_MS
    // has already passed startsAt returns too_soon (no unkeepable appointment, message stands).
    f.experience.markMeetingProposalNoticed({
      messageId: "msg_habiba_counter_1",
      noticedAt: "2026-11-08T16:40:00.000Z",
    });
    const recordKadirPlan = (planId, authoredAt, horizonEnd) => f.lived.recordPlan({
      planId,
      kind: "personal",
      subjectThreadId: KADIR,
      owner: { partyId: KADIR, kind: "thread" },
      authoredAt,
      horizonStart: authoredAt,
      horizonEnd,
      stops: [{
        startAt: authoredAt,
        endAt: horizonEnd,
        physicalPlaceRef: f.library.ref,
        mediatedContext: null,
        activity: "Read.",
        purpose: "Read.",
        companionRefs: [],
        travelFromPrevious: null,
      }],
      sourceReferences: [f.world.listEvents(KADIR)[0].eventId, f.library.ref],
      cognition: { provider: "fixture", modelId: "fixture-plan", providerRequestId: null },
    });
    recordKadirPlan("plan_kadir_past_start", "2026-11-08T16:42:00.000Z", "2026-11-09T19:40:00.000Z");
    const tooSoon = admitMessageMeetingAgreement({
      messageId: "msg_kadir_too_soon",
      proposerThreadId: HABIBA,
      partnerThreadId: KADIR,
      livedNowStore: f.lived,
      experienceStore: f.experience,
      at: "2026-11-08T16:43:00.000Z",
    });
    assert.equal(tooSoon.outcome, "too_soon", "agreement inside own current horizonEnd + PLAN_BOUNDARY_BUFFER_MS must not create an unkeepable appointment");
    assert.equal(f.experience.listAppointments(KADIR).length, 0);

    // Once Kadir's current plan ends with enough notice before laterTime, agreeing creates a real appointment!
    recordKadirPlan("plan_kadir_before_start", "2026-11-08T16:44:00.000Z", "2026-11-09T15:00:00.000Z");
    const agreed = admitMessageMeetingAgreement({
      messageId: "msg_kadir_agree_1",
      proposerThreadId: HABIBA,
      partnerThreadId: KADIR,
      livedNowStore: f.lived,
      experienceStore: f.experience,
      at: "2026-11-08T16:45:00.000Z",
    });
    assert.equal(agreed.outcome, "agreed");
    assert.equal(agreed.startsAt, laterTime);
    const appts = f.experience.listAppointments(KADIR);
    assert.equal(appts.length, 1);
    assert.equal(appts[0].proposerThreadId, HABIBA);
    assert.equal(appts[0].partnerThreadId, KADIR);
    assert.equal(appts[0].placeRef, f.cafe.ref);
    assert.equal(appts[0].startsAt, laterTime);

    // 7. whenAndWhere surfaces agreedMeetingsWithThem (upcoming only, with this person only).
    const ctxWithHabiba = meetingContextFor({
      livedNowStore: f.lived,
      experienceStore: f.experience,
      threadId: KADIR,
      otherThreadId: HABIBA,
      at: "2026-11-08T17:00:00.000Z",
    });
    assert.deepEqual(ctxWithHabiba.agreedMeetingsWithThem, [
      { place: "Corner Cafe", when: "Monday 2026-11-09 13:00" },
    ], "whenAndWhere must surface upcoming agreed meetings with this partner");
    const ctxWithOther = meetingContextFor({
      livedNowStore: f.lived,
      experienceStore: f.experience,
      threadId: KADIR,
      otherThreadId: "thr_unrelated",
      at: "2026-11-08T17:00:00.000Z",
    });
    assert.equal("agreedMeetingsWithThem" in ctxWithOther, false, "agreedMeetingsWithThem must omit meetings with other Threads");
  } finally {
    f.close();
  }
});

test("qualifiedPlaceName disambiguates neighbourhood places from parentRef, earliestMeetingAt admits 16:00 after 15:01 rollover, and drop reasons classify failures", async () => {
  const f = fixture();
  try {
    const tek = f.lived.admitPublicPlace({
      venueIdentity: "fixture:area:teklehaimanot",
      displayName: "Teklehaimanot",
      streetAddress: "Teklehaimanot, Lideta, Addis Ababa",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.02,
      long: 38.74,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/tek",
      affordances: ["Walking"],
    });
    const balcha = f.lived.admitPublicPlace({
      venueIdentity: "fixture:area:balcha",
      displayName: "Balcha",
      streetAddress: "Balcha, Lideta, Addis Ababa",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.01,
      long: 38.73,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/balcha",
      affordances: ["Walking"],
    });
    const roomsTek = f.lived.admitPublicPlace({
      venueIdentity: "fixture:rooms:tek",
      displayName: "the coffee and tea rooms",
      streetAddress: "Teklehaimanot, Lideta, Addis Ababa",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.02,
      long: 38.74,
      timeZone: "Africa/Addis_Ababa",
      mapPrecision: "neighbourhood",
      parentRef: tek.ref,
      evidenceRef: "https://example.org/rooms-tek",
      affordances: ["Coffee"],
    });
    const roomsBalcha = f.lived.admitPublicPlace({
      venueIdentity: "fixture:rooms:balcha",
      displayName: "the coffee and tea rooms",
      streetAddress: "Balcha, Lideta, Addis Ababa",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.01,
      long: 38.73,
      timeZone: "Africa/Addis_Ababa",
      mapPrecision: "neighbourhood",
      parentRef: balcha.ref,
      evidenceRef: "https://example.org/rooms-balcha",
      affordances: ["Coffee"],
    });
    const marketTek = f.lived.admitPublicPlace({
      venueIdentity: "fixture:market:tek",
      displayName: "Teklehaimanot market",
      streetAddress: "Teklehaimanot, Lideta, Addis Ababa",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 9.02,
      long: 38.74,
      timeZone: "Africa/Addis_Ababa",
      mapPrecision: "neighbourhood",
      parentRef: tek.ref,
      evidenceRef: "https://example.org/market-tek",
      affordances: ["Shop"],
    });

    assert.equal(qualifiedPlaceName(f.lived, roomsTek, [roomsTek, roomsBalcha]), "the coffee and tea rooms (Teklehaimanot)");
    assert.equal(qualifiedPlaceName(f.lived, roomsBalcha, [roomsTek, roomsBalcha]), "the coffee and tea rooms (Balcha)");
    assert.equal(qualifiedPlaceName(f.lived, marketTek, [marketTek]), "Teklehaimanot market", "already-qualified neighbourhood names must not duplicate parent");
    assert.equal(qualifiedPlaceName(f.lived, f.cafe, [f.cafe]), "Corner Cafe", "unique city venues stay unchanged");

    // Enact in Addis time zone; both plans roll over at 15:01 local (12:01Z).
    const nowAt = "2026-12-27T05:31:00.000Z"; // 08:31 Addis
    const planRollover = "2026-12-27T12:01:00.000Z"; // 15:01 Addis
    f.enact(KADIR, nowAt, roomsTek);
    f.enact(HABIBA, nowAt, roomsBalcha);
    f.lived.learnPublicPlace(KADIR, roomsTek.ref);
    f.lived.learnPublicPlace(KADIR, roomsBalcha.ref);
    for (const id of [KADIR, HABIBA]) {
      f.lived.recordPlan({
        planId: `plan_addis_${id}`,
        kind: "personal",
        subjectThreadId: id,
        owner: { partyId: id, kind: "thread" },
        authoredAt: nowAt,
        horizonStart: nowAt,
        horizonEnd: planRollover,
        stops: [{
          startAt: nowAt, endAt: planRollover, physicalPlaceRef: roomsTek.ref,
          mediatedContext: null, activity: "Work.", purpose: "Work.", companionRefs: [], travelFromPrevious: null,
        }],
        sourceReferences: [f.world.listEvents(id)[0].eventId, roomsTek.ref],
        cognition: { provider: "fixture", modelId: "fixture-plan", providerRequestId: null },
      });
    }

    // earliestMeetingAt is 15:01 + 30m = 15:31 Addis (12:31Z), so a 16:00 Addis (13:00Z) programme is admitted!
    assert.equal(
      earliestMeetingAt({ livedNowStore: f.lived, threadIds: [KADIR, HABIBA], at: nowAt }),
      "2026-12-27T12:31:00.000Z",
    );

    const ctx = meetingContextFor({ livedNowStore: f.lived, experienceStore: f.experience, threadId: KADIR, otherThreadId: HABIBA, at: nowAt });
    assert.ok(ctx.placesYouKnow.some((p) => p.place === "the coffee and tea rooms (Teklehaimanot)"));
    assert.ok(ctx.placesYouKnow.some((p) => p.place === "the coffee and tea rooms (Balcha)"));

    const proposer = f.world.getThread(KADIR);
    const partner = f.world.getThread(HABIBA);
    let seenNames = [];
    const admitted = await admitMessageMeetingProposal({
      messageId: "msg_football_1600",
      messageText: "Watch the football at the coffee and tea rooms (Teklehaimanot) at 4?",
      proposer,
      partner,
      livedNowStore: f.lived,
      experienceStore: f.experience,
      modelAdapter: {
        async invoke(req) {
          seenNames = req.input.places.map((p) => p.name);
          return { output: { placeRef: roomsTek.ref, localStart: "2026-12-27T16:00" }, provenance: { provider: "fixture", modelId: "test" } };
        },
      },
      at: nowAt,
    });
    assert.equal(admitted.outcome, "proposed", "16:00 Addis after 15:01 plan rollover must be admitted");
    assert.equal(admitted.placeName, "the coffee and tea rooms (Teklehaimanot)");
    assert.ok(seenNames.includes("the coffee and tea rooms (Teklehaimanot)") && seenNames.includes("the coffee and tea rooms (Balcha)"));

    // All 4 drop reasons classify cleanly.
    const dropCase = async (out) => admitMessageMeetingProposal({
      messageId: `msg_drop_${JSON.stringify(out).length}`,
      messageText: "Let's meet sometime.",
      proposer,
      partner,
      livedNowStore: f.lived,
      experienceStore: f.experience,
      modelAdapter: { async invoke() { return { output: out, provenance: { provider: "fixture", modelId: "test" } }; } },
      at: nowAt,
    });
    assert.equal((await dropCase({ placeRef: null, localStart: "2026-12-27T16:00" })).reason, "place_unknown");
    assert.equal((await dropCase({ placeRef: roomsTek.ref, localStart: null })).reason, "time_missing");
    assert.equal((await dropCase({ placeRef: roomsTek.ref, localStart: "2026-12-27T15:15" })).reason, "time_too_soon");
    assert.equal((await dropCase({ placeRef: roomsTek.ref, localStart: "2027-01-05T16:00" })).reason, "time_too_late");

    // Neighbourhood parent stored in `world_places` (kind: "place", not `world_public_places`) also qualifies!
    const sarisResolved = f.lived.resolvePlace({
      threadId: KADIR,
      name: "Saris Abo",
      city: "Addis Ababa",
      country: "Ethiopia",
      kind: "neighbourhood",
    });
    const sarisArea = sarisResolved.place ?? sarisResolved;
    const sarisCoffee = f.lived.admitPublicPlace({
      venueIdentity: "fixture:coffee-saris",
      displayName: "the coffee rooms",
      streetAddress: "Saris Abo",
      locality: "Addis Ababa",
      country: "Ethiopia",
      countryCode: "ET",
      lat: 8.95,
      long: 38.76,
      timeZone: "Africa/Addis_Ababa",
      evidenceRef: "https://example.org/coffee-saris",
      affordances: ["Coffee"],
      parentRef: sarisArea.ref,
      mapPrecision: "neighbourhood",
    });
    assert.equal(f.lived.getPublicPlace(sarisArea.ref), null, "neighbourhood area lives in world_places, not world_public_places");
    assert.equal(f.lived.getPlaceDisplayName(sarisArea.ref), "Saris Abo");
    assert.equal(qualifiedPlaceName(f.lived, sarisCoffee), "the coffee rooms (Saris Abo)");
  } finally {
    f.close();
  }
});
