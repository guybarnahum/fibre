// Role in Fibre: The sole translator from Body drives to felt natural-language
// lines (feltSocialBody, feltTowardPeople, projectInteroception) and semantic
// interoception updates (body.interoception). Keeps Body words on one path.
import { promptRequest } from "./cognition-prompts.mjs";
import {
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";
import { BUILTIN_SEMANTIC_DIMENSIONS, stableSemanticStatesForPrompt } from "./semantic-state.mjs";
import { COULD_BRING_FLAVOUR } from "./could-bring.mjs";

const INTERPRETABLE_DIMENSIONS = BUILTIN_SEMANTIC_DIMENSIONS
  .filter(({ domain }) => domain === "emotion" || domain === "need");
const DIMENSIONS_BY_DOMAIN = new Map([
  ["emotion", new Set(INTERPRETABLE_DIMENSIONS.filter(({ domain }) => domain === "emotion").map(({ dimension }) => dimension))],
  ["need", new Set(INTERPRETABLE_DIMENSIONS.filter(({ domain }) => domain === "need").map(({ dimension }) => dimension))],
]);
const DIMENSIONS = [...new Set(INTERPRETABLE_DIMENSIONS.map(({ dimension }) => dimension))];

const RESPONSE_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["states"],
  properties: {
    states: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["domain", "dimension", "state"],
        properties: {
          domain: { type: "string", enum: ["emotion", "need"] },
          dimension: { type: "string", enum: DIMENSIONS },
          state: { type: "string", minLength: 1, maxLength: 600 },
        },
      },
    },
  },
});


function driveContext(drive) {
  return {
    family: drive.family,
    targetRef: drive.targetRef,
    orientation: drive.orientation,
    ...(drive.inheritedDirection===undefined?{}:{feltDirection:drive.inheritedDirection}),
    ...(drive.targetAvailability===undefined?{}:{targetAvailability:drive.targetAvailability}),
    pressure: drive.pressure,
    urgency: drive.urgency,
    progressError: drive.progressError,
    predictionError: drive.predictionError,
    attained: drive.attained,
  };
}

export function projectInteroception(regulationFrame) {
  assertPlainObject("regulationFrame", regulationFrame);
  assertIsoTimestamp("regulationFrame.asOf", regulationFrame.asOf);
  if (!Array.isArray(regulationFrame.drives)) throw new TypeError("regulationFrame.drives must be an array");
  assertPlainObject("regulationFrame.intrinsicAffect", regulationFrame.intrinsicAffect);

  const felt=(drive)=>drive.felt===undefined
    ?drive.pressure>0||drive.attained||drive.progressError!==0||drive.predictionError!==0
    :drive.felt===true;
  const visible=regulationFrame.drives.filter(felt);
  const drives=visible.map(driveContext);
  const resonance = regulationFrame.intrinsicAffect.socialResonance ?? {
    activation: 0,
    affiliative: 0,
    distress: 0,
    evidenceRefs: [],
  };
  const evidenceRefs = new Set();
  for (const drive of visible) {
    for (const ref of drive.evidenceRefs ?? []) evidenceRefs.add(ref);
  }
  for (const ref of resonance.evidenceRefs ?? []) evidenceRefs.add(ref);

  // Unfelt v2 pressure remains in the Body, not in private cognition.
  // Project only affect attributable to felt drives (or social evidence).
  const hidden=visible.length!==regulationFrame.drives.length;
  const maximum=(items)=>items.reduce((value,item)=>Math.max(value,item.pressure),0);
  return {
    asOf: regulationFrame.asOf,
    drives,
    affect: {
      activation:hidden?Math.max(maximum(visible),resonance.activation):regulationFrame.intrinsicAffect.activation,
      sensoryLoad:hidden?maximum(visible.filter(item=>item.family==="sensory_load")):regulationFrame.intrinsicAffect.sensoryLoad,
      approachPull:hidden?maximum(visible.filter(item=>item.orientation==="approach")):regulationFrame.intrinsicAffect.approachPull,
      avoidancePush:hidden?maximum(visible.filter(item=>item.orientation==="avoid")):regulationFrame.intrinsicAffect.avoidancePush,
      attainment:hidden?Number(visible.some(item=>item.attained)):regulationFrame.intrinsicAffect.attainment,
      socialResonance: {
        activation: resonance.activation,
        affiliative: resonance.affiliative,
        distress: resonance.distress,
      },
    },
    evidenceRefs: [...evidenceRefs],
  };
}

function hasSignal(interoception) {
  const resonance = interoception.affect.socialResonance;
  return interoception.drives.length > 0 ||
    interoception.affect.activation > 0 ||
    interoception.affect.attainment > 0 ||
    resonance.activation > 0 || resonance.affiliative > 0 || resonance.distress > 0;
}

function validateStore(store) {
  if (store === null || typeof store !== "object" ||
      typeof store.listCurrentState !== "function" || typeof store.recordState !== "function") {
    throw new TypeError("semanticStateStore must provide listCurrentState and recordState");
  }
}

export async function interpretIntrinsicRegulation({
  thread,
  regulationFrame,
  semanticStateStore,
  modelAdapter,
}) {
  assertPlainObject("Thread", thread);
  assertId("Thread.threadId", thread.threadId);
  validateStore(semanticStateStore);
  if (modelAdapter === null || typeof modelAdapter !== "object" || typeof modelAdapter.invoke !== "function") {
    throw new TypeError("interoceptive cognition requires a model adapter");
  }

  const interoception = projectInteroception(regulationFrame);
  if (!hasSignal(interoception)) return { states: [], cognition: null, interoception };
  if (interoception.evidenceRefs.length === 0) {
    throw new TypeError("semantic interpretation of regulation requires World or life evidence");
  }

  const rawCurrentStates = semanticStateStore.listCurrentState(thread.threadId);
  const currentSemanticState = stableSemanticStatesForPrompt(rawCurrentStates);
  const { evidenceRefs: _omittedEvidenceRefs, ...interoceptionForPrompt } = interoception;
  const input = {
    thread: {
      threadId: thread.threadId,
      selfDescription: thread.identity?.selfDescription ?? "",
      selfModel: thread.currentState?.selfModel ?? "",
      unresolvedIntentions: [...(thread.currentState?.unresolvedIntentions ?? [])],
    },
    currentSemanticState,
    interoception: interoceptionForPrompt,
  };
  const invocation = await modelAdapter.invoke({
    ...promptRequest("body.interoception", { threadId: thread.threadId }),
    cacheThrough: "currentSemanticState",
    input,
    responseSchema: RESPONSE_SCHEMA,
    clientRequestId: `interoception_${sha256(canonicalJson(input))}`,
  });
  assertPlainObject("interoceptive cognition result", invocation);
  assertPlainObject("interoceptive cognition output", invocation.output);
  assertPlainObject("interoceptive cognition provenance", invocation.provenance);
  if (!Array.isArray(invocation.output.states)) throw new TypeError("interoceptive cognition states must be an array");
  if (invocation.output.states.length > 3) throw new TypeError("interoceptive cognition may emit at most three states");

  const seenSlots = new Set();
  const recorded = [];
  for (const [index, proposal] of invocation.output.states.entries()) {
    assertPlainObject(`interoceptive cognition states[${index}]`, proposal);
    const allowed = DIMENSIONS_BY_DOMAIN.get(proposal.domain);
    if (!allowed?.has(proposal.dimension)) {
      throw new TypeError(`interoceptive cognition ${proposal.domain}:${proposal.dimension} is not a registered emotion/need dimension`);
    }
    assertNonEmpty(`interoceptive cognition states[${index}].state`, proposal.state);
    const slot = `${proposal.domain}:${proposal.dimension}`;
    if (seenSlots.has(slot)) throw new TypeError("interoceptive cognition cannot emit the same semantic-state slot twice");
    seenSlots.add(slot);

    const previous = rawCurrentStates.find((state) =>
      state.domain === proposal.domain && state.dimension === proposal.dimension && state.target === null);
    const result = semanticStateStore.recordState({
      threadId: thread.threadId,
      domain: proposal.domain,
      dimension: proposal.dimension,
      target: null,
      state: proposal.state,
      evidenceReferences: interoception.evidenceRefs,
      asOf: interoception.asOf,
      supersedes: previous?.stateId ?? null,
      provenance: {
        author: thread.threadId,
        authorType: "thread_cognition",
        policyId: "intrinsic_regulation_interpretation",
        policyVersion: "1",
        validator: "semantic_state_validator",
        validatorVersion: "1",
      },
      visibility: "restricted",
      staleness: "current",
    });
    recorded.push(result.state);
  }

  assertNonEmpty("interoceptive cognition provenance.provider", invocation.provenance.provider);
  assertNonEmpty("interoceptive cognition provenance.modelId", invocation.provenance.modelId);
  return {
    states: recorded,
    cognition: {
      provider: invocation.provenance.provider,
      modelId: invocation.provenance.modelId,
      providerRequestId: invocation.provenance.providerRequestId ?? null,
    },
    interoception,
  };
}

// The social Body in words, for cognition that acts among people (a live
// turn, a message): only what this Body feels, never numbers or genes. The
// frame's pressures remain the evidence; these lines are how they are felt.
// Each band says what the tired Body wants, not only how it feels: in those
// words quiet rose with tiredness (33% rested, 38%, 38%, 43% worn out), where
// the bare feeling gave 43%, 40%, 40% (talk probe, Dec 26).
const BATTERY=Object.freeze([
  [0.3,"Talking has begun to tire you a little; you would not mind it winding down."],
  [0.6,"Talking is tiring you; you would rather wind this down soon."],
  [1.01,"You are worn out by talk; you want to stop now and get back to what you were doing."],
]);
const RESTORES=Object.freeze({
  company:"Livelier company would revive you more than quiet would.",
  quiet_company:"Being near others without having to talk would restore you.",
  solitude:"Time alone would restore you.",
  doing:"Something absorbing to do on your own would restore you.",
});
const HUNGER=Object.freeze([
  [0.3,"You have had little real company lately."],
  [0.6,"You miss company; it has been a while."],
  [1.01,"You badly want company."],
]);
const SEEKS=Object.freeze({
  ambient_company:"Just being among people would ease it.",
  familiar_person:"It is someone familiar you want.",
  conversation:"It is real conversation you want.",
  closeness:"It is closeness you want.",
});
// Curiosity names what it wants to know: their life (talk-life probe, Dec 23:
// "who they are" moved a live turn to ask 4% of the time; "what has happened
// in their life" 21%, and asked, Threads told their lives 55% of the time).
const CURIOSITY=Object.freeze([
  [0.3,"They are still new to you, and you are a little curious about their life."],
  [0.6,"They are still new to you; you want to hear what has been happening in their life."],
  [1.01,"They are still new to you, and you are eager to hear what has been happening in their life."],
]);
// Met often, yet little known of their life (talk-life probe, Dec 23).
const KNOW_LITTLE=Object.freeze([
  [0.3,"You have met them often, but know little of their life; you are a little curious about it."],
  [1.01,"You have met them often, but know little of their life; you want to hear what has been happening in it."],
]);
const CATCHING_UP=Object.freeze([
  [0.3,"It has been a while since you were with them; you wonder how they are."],
  [1.01,"It has been a long time since you were with them; you want to hear what has happened in their life."],
]);
const band=(bands,pressure)=>bands.find(([upper])=>pressure<upper)[1];

const WARINESS=Object.freeze([
  [0.25,"You are not quite at ease with them yet."],
  [0.6,"You are a little guarded with them."],
  [1.01,"You are wary of them."],
]);
const HURT=Object.freeze([
  [0.25,"Something they did still smarts a little."],
  [0.6,"What they did still hurts."],
  [1.01,"What they did still hurts deeply."],
]);
const REVIVED="This brings back the last time they hurt you.";
// What the world did to it itself (E2): how shaken it still is, and what
// steadies it, by the way its Body eases (shelter at a home it is bonded to,
// a known person near, or distance from where it happened).
const SHAKEN=Object.freeze([
  [0.1,null],
  [0.35,"You are a little on edge."],
  [0.7,"You do not feel safe."],
  [1.01,"You are still shaken; the world feels like it could hurt you."],
]);
const STEADIED=Object.freeze({
  shelter:"Being home with them steadies you.",
  help_from_known_person:"Having someone you know near steadies you.",
  distance_from_threat:"Being away from where it happened steadies you.",
});
const STEADIED_FROM=0.1;
// Missing a bonded person while apart, by what this Body longs for, up to
// the ache of a deep bond; that a memory of them has brought them back to
// mind; and the joy of seeing them again, in proportion to the bond and to
// how much they were missed.
const LONGING=Object.freeze([
  [0.15,"You have been missing them a little."],
  [0.4,"You miss them."],
  [0.65,"You miss them a great deal."],
  [1.01,"Missing them is an ache that does not let up."],
]);
const REMINDED="They have been on your mind.";
const LONGS_FOR=Object.freeze({
  caregiver:"You miss the way they look after you.",
  reciprocal_contact:"You miss hearing from them.",
  shared_presence:"You miss simply being near them.",
});
const REUNION=Object.freeze([
  [0.05,null],
  [0.2,"It is good to see them again."],
  [0.5,"It is a joy to see them again."],
  [1.01,"Seeing them again is a great joy; you have missed them."],
]);

// Status (ADR-0037): where a person stands with this Body, the sting of a
// slight, the warmth of recognition, the pull to hold one's own, and how it
// sits with its place among people in general.
const STANDS=(status)=>status>=0.5?"You tend to give way to them."
  :status<=-0.5?"They tend to give way to you.":null;
const STUNG=Object.freeze({
  talked_over:"Being talked over by them stung.",
  overlooked:"Being passed over by them stung.",
  corrected:"Their correction stung a little.",
  corrected_publicly:"Being corrected by them in front of others stung.",
  left_out:"Being left out by them stung.",
  held_ground:"Their not giving way to you grated.",
  ordinary:"They did not give you your due.",
});
const FLARE=Object.freeze({
  public_correction:"Being corrected by them in front of others stung.",
  exclusion:"Being left out by them stung.",
  refusal_by_close_person:"Their refusal stung, coming from them.",
});
const RECOGNIZED="It warms you that they took notice of what you bring.";
const RECOGNIZED_FROM=0.15;
const WANTS_FROM=Object.freeze({
  recognition:"You want them to take notice of what you bring.",
  deference:"You want to hold your own with them.",
  competence:"You want them to see what you can do.",
  belonging:"You want them to make room for you.",
});
// Having had enough of the same, by what this Body seeks instead (S5b).
const WEARY=Object.freeze({
  ideas:"You have had enough of this for now; something new to think about would be welcome.",
  people:"You have had enough of this for now; someone new would be welcome.",
  places:"You have had enough of this for now; a change of scene would be welcome.",
  making:"You have had enough of this for now; you would rather do or make something.",
});
const WEARY_ANY="You have had enough of this for now; something new would be welcome.";
// Novelty (ADR-0041): below the floor, hunger for something new, as this
// Body seeks it; above it, the lift of something new just found.
const HUNGRY=Object.freeze({
  ideas:"It has been a while since you learned anything new; you are hungry for it.",
  places:"You have not been anywhere new for a while; you are hungry for a change of scene.",
  people:"You have not met anyone new for a while; you are hungry for new faces.",
  making:"You have not made or done anything new for a while; you are hungry for something to make or do.",
});
const HUNGRY_ANY="Nothing new has come your way for a while; you are hungry for something new.";
const LIFTED=Object.freeze([[0.1,null],[0.35,"Something new you came across has lifted you."],
  [1.01,"Discovering something new has lit you up."]]);
// The pull to tell (ADR-0041), as strong as it is: a faint one is not felt
// as a lift. When it is felt, what it last learned from is named, so the
// pull has something to tell.
const SHARE=Object.freeze([[0.1,null],[0.3,"Something you came across is still with you; you would like to share it."],
  [1.01,"Something has lifted you; you want to tell someone about it."]]);
const ON_YOUR_MIND=({title,heard=false,subjects})=>title===null&&heard
  ?`What you heard lately is on your mind${subjects.length?`: ${subjects.join(", ")}`:""}.`
  :`It is "${title}" on your mind${subjects.length?`: ${subjects.join(", ")}`:""}.`;
const PROMISING="They tend to bring you something new.";
// Mastery (ADR-0041): the satisfaction of going deeper.
const GLOW=Object.freeze([[0.15,null],[0.5,"Going further in what you know gives you a quiet satisfaction."],
  [1.01,"Getting deeper into something you know is deeply satisfying right now."]]);
// The itch of a book begun and not gone back to, as this Body is drawn to finish.
const UNFINISHED=Object.freeze({
  technique:(title)=>`You want to keep at what you began in "${title}".`,
  repeated_practice:(title)=>`You want to keep at what you began in "${title}".`,
});
const UNFINISHED_ANY=(title)=>`You keep coming back in your mind to "${title}"; you want to get back to it.`;
// Closure (ADR-0044): a question a work left it holding, named in its own
// words; and the joy of something it was waiting to understand coming clear.
const WONDERING=(title,question)=>`Something in "${title}" still puzzles you; you want to understand it: ${question}`;
const UNDERSTOOD=Object.freeze([[0.15,null],[0.4,"Something you had been wondering about has come clear, and it pleases you."],
  [1.01,"Working something out has given you real joy."]]);
// Missing a book it has come to know and warm to, as it misses a person.
const MISSING_BOOK=Object.freeze([
  [0.15,(title)=>`"${title}" comes back to you now and then.`],
  [0.4,(title)=>`You miss "${title}".`],
  [1.01,(title)=>`You miss "${title}" a great deal.`],
]);
// In their shoes (ADR-0043): what happens to someone it knows of, felt as
// its own Body feels it, through how they struck it. For someone it warms
// to, their harm is its own by the family it is felt through, their good its
// gladness; for someone it dislikes, the sign turns.
const FOR_LIKED_HARMED=Object.freeze({
  safety_threat:(who)=>`You are afraid for ${who}.`,
  attachment_proximity:(who)=>`Your heart goes out to ${who}.`,
  standing:(who)=>`You feel ${who}'s sting as if it were yours.`,
  mastery_itch:(who)=>`You are sorry for ${who}.`,
  trust:(who,doer)=>doer?`You are uneasy for ${who} in dealing with ${doer}.`:`You are uneasy for ${who}.`,
});
const FOR_LIKED_HELPED=(who)=>`You are glad for ${who}.`;
const FOR_DISLIKED_HARMED=(who)=>`You are not sorry to see ${who} brought low.`;
const FOR_DISLIKED_HELPED=(who)=>`It galls you that ${who} prospers.`;
const OTHERS_SAID=2;
export function feltForOthers(regulationFrame){
  const lines=[],said=new Set();
  const felt=(regulationFrame?.drives??[]).filter(item=>item.vicarious&&item.felt!==false&&item.pressure>0
    &&regulationFrame.otherNames?.[item.targetRef]).sort((a,b)=>b.pressure-a.pressure);
  for(const item of felt){
    if(said.has(item.targetRef)||said.size>=OTHERS_SAID)continue;
    said.add(item.targetRef);
    const {who,title=null}=regulationFrame.otherNames[item.targetRef];
    const name=title===null?who:`${who} in "${title}"`;
    const doer=item.doerRef?(regulationFrame.otherNames?.[item.doerRef]?.who??regulationFrame.otherNames?.[`other:${item.doerRef}`]?.who??null):null;
    const harmed=item.attitude>0?item.progressError<0:item.progressError>0;
    const line=item.attitude>0?(harmed?FOR_LIKED_HARMED[item.family]?.(name,doer):FOR_LIKED_HELPED(name))
      :(harmed?FOR_DISLIKED_HARMED(name):FOR_DISLIKED_HELPED(name));
    if(line)lines.push(line);
  }
  return lines;
}

// Stability (ADR-0050; Link-3 verified via model:felt-probe Dec 18): felt
// predictability/unpredictability across known people, places, and commitments.
const STABILITY_PERSON=Object.freeze([
  [0.45,"Part of you holds back with them; they have been warm one time and cold the next."],
  [0.72,"They have blown hot and cold with you; you hesitate to take them at face value."],
  [1.01,"You brace around them; you can't count on which of them will show up."],
]);
const STABILITY_PERSON_STEADY="With them you know where you stand.";
const STABILITY_PLACE=Object.freeze([
  [0.45,"That place can go either way for you."],
  [0.72,"That place is hit or miss; you never quite know how it will feel."],
  [1.01,"That place swings too much to count on how it will feel."],
]);
const STABILITY_PLACE_STEADY="You know what that place will be like.";
const STABILITY_COMMITMENT=Object.freeze([
  [0.45,"You are a little unsure whether this will hold up as promised."],
  [0.72,"You are unsure whether you can count on this holding up."],
  [1.01,"You cannot count on this turning out the way it is promised."],
]);
const STABILITY_COMMITMENT_STEADY="You feel you can count on this holding up.";

// Provocation (ADR-0052 P2; Link-3 verified 33–58% across orientations):
// felt bodily response to being pushed, shaped by each Thread's genome.
const PROVOCATION=Object.freeze({
  confront:"Their pushing raises heat in you; you want to push back.",
  withdraw:"Their pushing makes you go cool and want distance.",
  appease:"Their pushing makes you uneasy; you want to keep things calm rather than clash.",
  deflect:"When they push like this, you want to steer the talk somewhere else.",
});

// Remorse (ADR-0052 P2; Link-3 verified): self-inflicted weight or the
// contested tug of being guilt-tripped.
const REMORSE=Object.freeze({
  guilted:"Their words tug at your conscience, though part of you bristles at being made to feel it.",
  harshness:"A sharp word you spoke still sits heavily with you.",
  broken_faith:"Having let someone down still sits heavily on you.",
  exclusion:"Having left someone out still sits heavily with you.",
});

export function feltStabilityOf(regulationFrame, targetKind){
  const bands=targetKind==="place"?STABILITY_PLACE:targetKind==="commitment"?STABILITY_COMMITMENT:STABILITY_PERSON;
  const steady=targetKind==="place"?STABILITY_PLACE_STEADY:targetKind==="commitment"?STABILITY_COMMITMENT_STEADY:STABILITY_PERSON_STEADY;
  const prefix=`${targetKind}:`;
  const felt=new Map();
  for(const item of regulationFrame?.drives??[]){
    if(item.family!=="stability"||!item.targetRef?.startsWith(prefix)||item.felt===false)continue;
    const ref=item.targetRef.slice(prefix.length);
    if(item.attained)felt.set(ref,steady);
    else if(item.pressure>0)felt.set(ref,band(bands,item.pressure));
  }
  return felt;
}
const PLACE=Object.freeze({
  frustrated:"People do not give you the regard you feel is yours.",
  calm:"You feel at ease with your place among these people.",
  valued:"People value you more than you expected.",
  little:"You feel you count for little here.",
});
// Frustration risen above its baseline by something lately (body levels B2):
// less patience, with anyone.
// Mood (ADR-0038 B5): a general tone, felt whatever caused it.
const SOUR=Object.freeze([
  [0.3,"Something from earlier still sits a little badly with you."],
  [0.6,"Something from earlier still sits badly with you and colours everything."],
  [1.01,"Something from earlier has soured your whole day."],
]);
// A mood that is how life has been lately, more than anything just now.
const LATELY=Object.freeze({sour:"Things have been weighing on you lately.",good:"Things have been going well for you lately."});
const SPIRITS=Object.freeze([
  [0.3,"You are in good spirits."],
  [0.6,"You are in high spirits."],
  [1.01,"Everything feels lighter today."],
]);
const PATIENCE=Object.freeze([
  [0.5,"You are a little short on patience."],
  [0.8,"You are short on patience today."],
  [1.01,"Little things are getting under your skin."],
]);

// How this Body takes each person it perceives, in words: how far it is at
// ease with them and what still hurts, missing them or the joy of seeing them
// again, and curiosity toward someone still new to it or long unseen (only a
// Body inherited to seek people is drawn toward the person).
export function feltTowardPeople(regulationFrame){
  const felt=new Map();
  const add=(item,line)=>{
    const person=item.targetRef.slice("person:".length);
    felt.set(person,[...(felt.get(person)??[]),line]);
  };
  for(const item of regulationFrame?.drives??[]){
    if(item.targetRef?.startsWith("person:")&&item.family==="standing"){
      const stands=STANDS(item.status??0);
      if(stands!==null)add(item,stands);
      if(item.slight&&STUNG[item.slight]&&!["corrected_publicly","left_out"].includes(item.slight))add(item,STUNG[item.slight]);
      // Being taken notice of warms as much as it satisfied this Body (as GLOW and
      // PLACE do): too faint a recognition is not felt (Gemini's adult audit, Dec 21).
      if(item.attained){if(item.progressError>=RECOGNIZED_FROM)add(item,RECOGNIZED);}
      else if(item.felt!==false&&item.pressure>0&&WANTS_FROM[item.inheritedDirection])add(item,WANTS_FROM[item.inheritedDirection]);
      continue;
    }
    if(item.targetRef?.startsWith("person:")&&item.family==="stability"&&item.felt!==false){
      if(item.attained)add(item,STABILITY_PERSON_STEADY);
      else if(item.pressure>0)add(item,band(STABILITY_PERSON,item.pressure));
      continue;
    }
    if(!item.targetRef?.startsWith("person:")||item.felt===false||item.pressure<=0)continue;
    if(item.family==="standing_flare"&&FLARE[item.triggerKind])add(item,FLARE[item.triggerKind]);
    if(item.family==="provocation"&&PROVOCATION[item.inheritedDirection])add(item,PROVOCATION[item.inheritedDirection]);
    if(item.family==="remorse"&&REMORSE[item.triggerKind])add(item,REMORSE[item.triggerKind]);
    if(item.family==="trust"){
      add(item,band(WARINESS,item.pressure));
      if(item.hurt>0)add(item,band(HURT,item.hurt));
      if(item.revived)add(item,REVIVED);
    }
    if(item.family==="attachment_proximity"){
      const line=band(item.attained?REUNION:LONGING,item.pressure);
      if(line!==null)add(item,line);
      if(!item.attained&&LONGS_FOR[item.inheritedDirection])add(item,LONGS_FOR[item.inheritedDirection]);
      if(item.reminded)add(item,REMINDED);
    }
    if(item.family==="exploration"&&item.knowLittle)
      {if(item.drawnToLife)add(item,band(KNOW_LITTLE,item.pressure));}
    else if(item.family==="exploration"&&item.promising&&["people","ideas"].includes(item.inheritedDirection))add(item,PROMISING);
    else if(item.family==="exploration"&&item.inheritedDirection==="people")
      add(item,band(item.catchingUp?CATCHING_UP:CURIOSITY,item.pressure));
  }
  return felt;
}

// What learning does to the Body, in words (ADR-0041): the lift of
// something new or the hunger for it, and the pull to tell. Shared by the
// Body's own words and the operator's panel, so both say the same.
export function learningFelt(regulationFrame){
  const drives=regulationFrame?.drives??[];
  const novelty=drives.find(item=>item.family==="exploration"&&item.targetRef==="world:novelty")??null;
  const pull=drives.find(item=>item.family==="social_contact"&&item.targetRef==="self:share"&&item.felt!==false)??null;
  const share=pull===null?null:band(SHARE,pull.pressure);
  return Object.freeze({
    lift:novelty?.attained?band(LIFTED,novelty.progressError):null,
    hungry:!novelty?.attained&&novelty!==null&&novelty.felt!==false&&novelty.pressure>0
      ?HUNGRY[novelty.inheritedDirection]??HUNGRY_ANY:null,
    share,
    onMind:share!==null&&regulationFrame?.lately?ON_YOUR_MIND(regulationFrame.lately):null,
  });
}

// Having had enough, attached to the things in front of it (Body-drives plan
// C3). A vague line did not move Sol; the same feeling on each book did
// (npm run model:felt-probe, named arm). World says which books on offer are
// nearer the ground the Thread keeps coming back to than the rest (nearer);
// whether that is felt is the weariness drive's.
const wearyOf=(regulationFrame)=>regulationFrame?.repeatedGround?(regulationFrame.drives??[]).find(item=>item.family==="exploration"
  &&item.targetRef==="self:weariness"&&item.felt!==false&&item.pressure>0)??null:null;
// Whether that named fullness is felt now.
export const fullOfItsGround=(regulationFrame)=>wearyOf(regulationFrame)!==null;
export function feltOnBooks(regulationFrame,{nearer=new Set(),other=new Set()}={}){
  if(wearyOf(regulationFrame)===null)return new Map();
  const ground=regulationFrame.repeatedGround,hungry=learningFelt(regulationFrame).hungry!==null;
  return new Map([...[...nearer].map(ref=>[ref,`More of ${ground}, which you have had your fill of for now.`]),
    ...[...other].map(ref=>[ref,`Something other than ${ground}${hungry?", and you are hungry for something new":""}.`])]);
}
// And on the places it could go today (C3): where it has been again and
// again lately, and where it has not been, from where World enacted it; and,
// while it is hungry for something new, what each place could bring that
// would be new to it, in its own flavour (E4: the hunger is for new
// experience, not new places; a known place can answer it).
const COULD_BRING_LINE=Object.freeze({
  never_been:"Somewhere you have never been.",
  people_not_met:"There are people there you have not met.",
  books_not_read:"There are books there you have not read.",
  on_today:"Something is on there today.",
  not_done:"There are things to do there you have never done.",
});
const COULD_ANSWER="It could bring the new you are hungry for.";
const hungryFlavour=(regulationFrame)=>{
  const novelty=(regulationFrame?.drives??[]).find(item=>item.family==="exploration"&&item.targetRef==="world:novelty")??null;
  if(novelty===null||novelty.attained||novelty.felt===false||!(novelty.pressure>0))return null;
  return HUNGRY[novelty.inheritedDirection]===undefined?"any":novelty.inheritedDirection;
};
export function feltOnPlaces(regulationFrame,{places=[],visits=new Map(),couldBring=new Map()}={}){
  const weary=(regulationFrame?.drives??[]).find(item=>item.family==="exploration"&&item.targetRef==="self:weariness"
    &&item.felt!==false&&item.pressure>0)??null;
  const hungry=hungryFlavour(regulationFrame);
  return new Map(places.flatMap(ref=>{
    const times=visits.get(ref)??0;
    const answers=hungry===null?[]:(couldBring.get(ref)??[])
      .filter(kind=>COULD_BRING_LINE[kind]!==undefined&&(hungry==="any"||COULD_BRING_FLAVOUR[kind]===hungry))
      .map(kind=>({line:COULD_BRING_LINE[kind]}));
    const lines=[
      ...(weary===null?[]:times>=3?["You have been here again and again lately."]:times===0?["Somewhere you have not been lately."]:[]),
      ...answers.map(item=>item.line),...(answers.length>0?[COULD_ANSWER]:[]),
    ];
    return lines.length===0?[]:[[ref,lines.join(" ")]];
  }));
}
// The same, toward the book in its hands.
export function feltInReading(regulationFrame){
  return wearyOf(regulationFrame)===null?null
    :`You have had your fill of ${regulationFrame.repeatedGround} for now; whatever else these pages hold is welcome.`;
}

// The place on the senses and the skin (ambience, Nov 30), by the direction
// this Body inherited: what presses it, settling while what earlier places
// left drains, and cold or heat on the side it turns from.
const SENSORY=Object.freeze({
  quiet:Object.freeze([[0.3,"The noise here is starting to wear on you."],[1.01,"The noise here is wearing you down."]]),
  dimness:Object.freeze([[0.3,"The light here is a little too much for you."],[1.01,"The light here is too much for you."]]),
  space:Object.freeze([[0.3,"It is getting too crowded here for you."],[1.01,"It is too crowded here for you."]]),
  reduced_motion:Object.freeze([[0.3,"There is a little too much moving around you here."],[1.01,"Too much is moving around you here."]]),
});
const SENSORY_ANY=Object.freeze([[0.3,"This place is starting to be too much for your senses."],[1.01,"This place is too much for your senses."]]);
const SETTLING=Object.freeze([[0.3,"The calm here is settling you."],[1.01,"The calm here is a relief after where you have been."]]);
const THERMAL=Object.freeze({cold:"You are cold here.",hot:"It is too warm for you here."});
const SHELTER="You want somewhere sheltered.";
export function feltAmbience(regulationFrame){
  const lines=[];
  const senses=(regulationFrame?.drives??[]).find(item=>item.family==="sensory_load"&&item.felt!==false)??null;
  if(senses?.pressure>0)lines.push(band(SENSORY[senses.inheritedDirection]??SENSORY_ANY,senses.pressure));
  else if(senses?.attained)lines.push(band(SETTLING,senses.progressError));
  const skin=(regulationFrame?.drives??[]).find(item=>item.family==="thermal_comfort"&&item.felt!==false&&item.pressure>0)??null;
  if(skin!==null){
    lines.push(THERMAL[skin.thermalSide]??THERMAL.cold);
    if(skin.inheritedDirection==="shelter")lines.push(SHELTER);
  }
  return lines;
}

// And ahead of going (planning): how a place it could go pressed it at each
// part of the day, when it was last there then, felt now. A calm place is
// named only while what earlier places left is felt draining.
const TOO=Object.freeze({quiet:"loud",dimness:"bright",space:"crowded",reduced_motion:"busy"});
export function feltPlaceAmbience(parts){
  const said=[];
  for(const {part,frame} of parts){
    const senses=(frame?.drives??[]).find(item=>item.family==="sensory_load"&&item.felt!==false)??null;
    if(senses?.pressure>0)said.push(`too ${TOO[senses.inheritedDirection]??"much"} for you in the ${part}`);
    else if(senses?.attained)said.push(`calm in the ${part}, which you could use`);
    const skin=(frame?.drives??[]).find(item=>item.family==="thermal_comfort"&&item.felt!==false&&item.pressure>0)??null;
    if(skin!==null)said.push(`${skin.thermalSide==="hot"?"too warm":"cold"} for you in the ${part}`);
  }
  if(said.length===0)return null;
  const text=`When you were last there: ${said.join("; ")}.`;
  return text;
}

export function feltSocialBody(regulationFrame){
  if(regulationFrame===null)return [];
  const felt=(family)=>regulationFrame.drives.find(item=>item.family===family&&item.felt!==false&&item.pressure>0)??null;
  const lines=[];
  const battery=felt("social_energy");
  if(battery!==null){
    lines.push(band(BATTERY,battery.pressure));
    if(RESTORES[battery.inheritedDirection])lines.push(RESTORES[battery.inheritedDirection]);
  }
  const mood=felt("mood");
  if(mood!==null){
    const lately=Math.abs((mood.mood?.level??0)-(mood.mood?.baseline??0))<0.15;
    lines.push(lately?LATELY[mood.orientation==="avoid"?"sour":"good"]:band(mood.orientation==="avoid"?SOUR:SPIRITS,mood.pressure));
  }
  lines.push(...[...feltTowardPeople(regulationFrame).values()].flat());
  lines.push(...feltForOthers(regulationFrame));
  for(const item of regulationFrame.drives){
    if(item.family==="remorse"&&item.targetRef?.startsWith("self:urge:remorse:")
      &&item.felt!==false&&item.pressure>0&&REMORSE[item.triggerKind]){
      lines.push(REMORSE[item.triggerKind]);
    }
  }
  const place=regulationFrame.drives.find(item=>item.family==="standing"&&item.targetRef==="self:standing")??null;
  if(place!==null){
    if(place.felt!==false&&place.pressure>0){
      const {level=null,baseline=0}=place.frustration??{};
      if(level===null||baseline>0)lines.push(PLACE.frustrated);
      if(level!==null&&(level-baseline>=0.15||baseline===0))lines.push(band(PATIENCE,level));
    }
    else if(place.attained)lines.push(place.progressError>0.15?PLACE.valued:PLACE.calm);
    else if((place.standingSelf??0)<=-0.4)lines.push(PLACE.little);
  }
  const shaken=regulationFrame.drives.find(item=>item.family==="safety_threat"&&item.targetRef==="self:safety"&&item.felt!==false)??null;
  if(shaken!==null){
    const line=shaken.pressure>0?band(SHAKEN,shaken.pressure):null;
    if(line)lines.push(line);
    if(shaken.attained&&shaken.progressError>=STEADIED_FROM&&STEADIED[shaken.easedBy])lines.push(STEADIED[shaken.easedBy]);
  }
  const weary=regulationFrame.drives.find(item=>item.family==="exploration"&&item.targetRef==="self:weariness"
    &&item.felt!==false&&item.pressure>0)??null;
  // Of what, when it has named what it keeps coming back to (C1).
  const of=(line)=>regulationFrame.repeatedGround?line.replace("enough of this",`enough of ${regulationFrame.repeatedGround}`):line;
  if(weary!==null)lines.push(of(WEARY[weary.inheritedDirection]??WEARY_ANY));
  const learned=learningFelt(regulationFrame);
  if(learned.share!==null)lines.push(learned.share,...(learned.onMind===null?[]:[learned.onMind]));
  if(learned.lift!==null)lines.push(learned.lift);
  else if(learned.hungry!==null)lines.push(learned.hungry);
  const competence=regulationFrame.drives.find(item=>item.family==="mastery_itch"&&item.targetRef==="self:competence"
    &&item.attained)??null;
  if(competence!==null){
    const glow=band(GLOW,competence.progressError);
    if(glow)lines.push(glow);
  }
  const understood=regulationFrame.drives.find(item=>item.family==="closure"&&item.targetRef==="self:understanding"&&item.attained)??null;
  if(understood!==null){
    const joy=band(UNDERSTOOD,understood.progressError);
    if(joy)lines.push(joy);
  }
  // The two books most on its mind: the pull of one left unfinished, missing
  // one it has come to know and warm to (book life, Dec 8), and what one
  // left it wanting to understand (ADR-0044).
  const onMind=regulationFrame.drives.filter(item=>["mastery_itch","attachment_proximity","closure"].includes(item.family)
    &&item.targetRef?.startsWith("work:")&&item.felt!==false&&item.pressure>0&&!item.attained&&regulationFrame.bookTitles?.[item.targetRef]);
  for(const ref of [...new Set(onMind.sort((a,b)=>b.pressure-a.pressure).map(item=>item.targetRef))].slice(0,2)){
    const title=regulationFrame.bookTitles[ref];
    const itch=onMind.find(item=>item.targetRef===ref&&item.family==="mastery_itch");
    const missed=onMind.find(item=>item.targetRef===ref&&item.family==="attachment_proximity");
    const wondering=onMind.find(item=>item.targetRef===ref&&item.family==="closure");
    if(itch)lines.push((UNFINISHED[itch.inheritedDirection]??UNFINISHED_ANY)(title));
    if(wondering&&regulationFrame.openQuestions?.[ref])lines.push(WONDERING(title,regulationFrame.openQuestions[ref]));
    const miss=missed?band(MISSING_BOOK,missed.pressure):null;
    if(miss)lines.push(miss(title));
  }
  const hunger=regulationFrame.drives.find(item=>item.family==="social_contact"&&item.targetRef==="self:connection"
    &&item.felt!==false&&item.pressure>0)??null;
  if(hunger!==null){
    lines.push(band(HUNGER,hunger.pressure));
    if(SEEKS[hunger.inheritedDirection])lines.push(SEEKS[hunger.inheritedDirection]);
  }
  lines.push(...feltAmbience(regulationFrame));
  return lines;
}

// Live-turn salience filter (dry-run:social-signal, Dec 11): keeps feltSocialBody
// complete for the Body panel and planning while preventing 9-13 line warm/praise
// flooding from drowning tiredness, weariness, or standing stings during live talk.
const LIVE_BODY_RULES=Object.freeze([
  {kind:"unsafe",priority:92,rx:/You are a little on edge|You do not feel safe|You are still shaken/u},
  {kind:"battery",priority:100,rx:/Talking (?:has begun to tire|is tiring) you|You are worn out by talk/u},
  {kind:"restore",priority:95,rx:/would restore you\.|would revive you/u},
  {kind:"weary",priority:90,rx:/You have had enough of /u},
  {kind:"stung",priority:88,rx:/stung|slight|short on patience|under your skin|do not give you the regard|count for little|hurts|guarded|not quite at ease|holds back with them|blown hot and cold|You brace around them|raises heat in you|go cool and want distance|keep things calm rather than clash|steer the talk somewhere else|tug at your conscience|sits heavily/u},
  // Curiosity about the person in front of it (talk-life probe, Dec 23): ranked
  // below tiredness, wanting to leave and unease it never reached a live turn
  // in a rehearsed week, though felt for days.
  {kind:"curious",priority:87,rx:/still new to you|you wonder how they are|what has happened in their life|what has been happening in their life|know little of their life/u},
  {kind:"vicarious",priority:85,rx:/afraid for |heart goes out to |galls you |not sorry to see |glad for |sorry for |sting as if|uneasy for /u},
  {kind:"hungry",priority:80,rx:/hungry for |miss company|little real company|badly want company|You miss /u},
  {kind:"share",priority:60,rx:/Something has lifted you; you want to tell|Something you came across is still with you|on your mind:/u},
  {kind:"lift",priority:45,rx:/Discovering something new has lit you up|Something new you came across has lifted you/u},
  {kind:"mastery",priority:40,rx:/Getting deeper into something you know|Going further in what you know/u},
  {kind:"promising",priority:35,rx:/They tend to bring you something new/u},
  {kind:"valued",priority:30,rx:/People value you more|It warms you that they took notice|good spirits|high spirits|going well for you lately|lighter today/u},
  {kind:"steadied",priority:25,rx:/steadies you\./u},
  {kind:"calm",priority:10,rx:/You feel at ease with your place among these people|With them you know where you stand/u},
]);
const LIVE_BODY_MAX_LINES=4;
export function liveTurnSocialBody(lines,{dull=false,spokenSoFar=0,maxLines=LIVE_BODY_MAX_LINES}={}){
  if(!Array.isArray(lines)||lines.length===0)return [];
  const tagged=lines.map((text,idx)=>{
    const rule=LIVE_BODY_RULES.find(item=>item.rx.test(String(text??"")))??{kind:"other",priority:50};
    return {text,idx,kind:rule.kind,priority:rule.priority};
  });
  const hasBattery=tagged.some(item=>item.kind==="battery");
  const hasWeary=tagged.some(item=>item.kind==="weary");
  const isDull=dull||hasWeary;
  let kept=tagged.filter(item=>{
    if(item.kind==="calm")return false;
    if(isDull&&(item.kind==="lift"||item.kind==="mastery"))return false;
    if(item.kind==="share"&&(hasBattery||hasWeary||spokenSoFar>=2))return false;
    return true;
  });
  if(maxLines>0&&kept.length>maxLines){
    kept=[...kept]
      .sort((a,b)=>b.priority-a.priority||a.idx-b.idx)
      .slice(0,maxLines)
      .sort((a,b)=>a.idx-b.idx);
  }
  return kept.map(item=>item.text);
}
