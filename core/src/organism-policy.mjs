// Role in Fibre: Species-level organism policy governing which urge families
// are enabled, their active baselines, and missing-floor weighting (ADR-0038).
import {createHash} from "node:crypto";
import {URGE_FAMILIES,URGE_FAMILY_BY_NAME,SPECIES_STANDARD_ORIENTATION} from "./inherited-urges.mjs";

export const DEFAULT_ORGANISM_POLICY=Object.freeze({
  version:"1",inheritedSpread:1,plasticity:0,plasticityHalfLifeDays:30,
  enabledFamilies:Object.freeze(["social_contact","exploration","presence","social_energy","trust","attachment_proximity","standing","standing_flare","mastery_itch","mood","safety_threat","closure"]),
  characterFormation:Object.freeze({enabled:true,minSalientResponses:2}),
});

export function normalizeOrganismPolicy(value){
  const raw=typeof value==="string"?JSON.parse(value):value;
  if(!raw||typeof raw!=="object"||Array.isArray(raw))throw new TypeError("organism policy must be an object");
  // How much of missing someone a bond keeps after long apart (Dec 8): an
  // optional species weight, 1 when absent; 0 lets every bond ease to nothing.
  // theirShoesAttitude (ADR-0052 P2/P5): optional boolean enabling the empathy
  // floor and genetic enmity turn point on vicarious others; off until P5.
  // satisfactionByGain (ADR-0053, proposed Dec 21): optional boolean; when on,
  // what satisfies an urge is felt as strongly as its inherited gain makes it
  // (a Body that seeks the new is lit up more by it), as a pressure already is.
  // On in the World from Dec 21 (Guy: "fix your observations"), shown by the
  // dry run (tools/dry-run/childhood-body.mjs) and lab run 5.
  // livingLoopDecisions (Living Loop P2, Dec 22): optional boolean; when on,
  // a Thread's decisions hear its own voices (its relevant self-images, its
  // habit) and are recorded (world-kernel decision-light-tier.mjs). Off until
  // the World is ready for it; how this species decides, not what it feels.
  const expected=["version","inheritedSpread","plasticity","plasticityHalfLifeDays","enabledFamilies","characterFormation",
    ...(raw.missingKeeps===undefined?[]:["missingKeeps"]),
    ...(raw.theirShoesAttitude===undefined?[]:["theirShoesAttitude"]),
    ...(raw.satisfactionByGain===undefined?[]:["satisfactionByGain"]),
    ...(raw.livingLoopDecisions===undefined?[]:["livingLoopDecisions"])];
  if(Object.keys(raw).sort().join("|")!==expected.sort().join("|"))throw new TypeError("organism policy fields invalid");
  if(raw.version!=="1")throw new TypeError("organism policy version unsupported");
  const bounded=(name,n,min,max)=>{if(typeof n!=="number"||!Number.isFinite(n)||n<min||n>max)throw new TypeError(name+" out of bounds");return n};
  bounded("inheritedSpread",raw.inheritedSpread,0,1);
  bounded("plasticity",raw.plasticity,0,1);
  bounded("plasticityHalfLifeDays",raw.plasticityHalfLifeDays,1,365);
  if(raw.missingKeeps!==undefined)bounded("missingKeeps",raw.missingKeeps,0,1);
  if(raw.theirShoesAttitude!==undefined&&typeof raw.theirShoesAttitude!=="boolean")
    throw new TypeError("theirShoesAttitude must be boolean");
  if(raw.satisfactionByGain!==undefined&&typeof raw.satisfactionByGain!=="boolean")
    throw new TypeError("satisfactionByGain must be boolean");
  if(raw.livingLoopDecisions!==undefined&&typeof raw.livingLoopDecisions!=="boolean")
    throw new TypeError("livingLoopDecisions must be boolean");
  if(!Array.isArray(raw.enabledFamilies)||new Set(raw.enabledFamilies).size!==raw.enabledFamilies.length
    ||raw.enabledFamilies.some(family=>!URGE_FAMILY_BY_NAME.has(family)))
    throw new TypeError("organism policy enabledFamilies invalid");
  const character=raw.characterFormation;
  if(!character||typeof character!=="object"||Object.keys(character).sort().join("|")!=="enabled|minSalientResponses"
    ||typeof character.enabled!=="boolean"
    ||!Number.isSafeInteger(character.minSalientResponses)||character.minSalientResponses<1||character.minSalientResponses>100)
    throw new TypeError("organism policy characterFormation invalid");
  return Object.freeze({
    version:raw.version,
    inheritedSpread:raw.inheritedSpread,
    plasticity:raw.plasticity,
    plasticityHalfLifeDays:raw.plasticityHalfLifeDays,
    enabledFamilies:Object.freeze([...raw.enabledFamilies]),
    characterFormation:Object.freeze({...character}),
    ...(raw.missingKeeps===undefined?{}:{missingKeeps:raw.missingKeeps}),
    ...(raw.theirShoesAttitude===undefined?{}:{theirShoesAttitude:raw.theirShoesAttitude}),
    ...(raw.satisfactionByGain===undefined?{}:{satisfactionByGain:raw.satisfactionByGain}),
    ...(raw.livingLoopDecisions===undefined?{}:{livingLoopDecisions:raw.livingLoopDecisions}),
  });
}

export function organismPolicyDigest(policy){
  return "sha256:"+createHash("sha256").update(JSON.stringify(normalizeOrganismPolicy(policy))).digest("hex");
}

export function speciesOrientation(family){
  if(!URGE_FAMILY_BY_NAME.has(family))throw new TypeError("unknown urge family");
  return SPECIES_STANDARD_ORIENTATION[family];
}

// There is no inherited change to the historical genome: this only controls
// the contemporary Body's projection of that immutable legacy baseline.
export function legacySensitivity(s,inheritedSpread){
  if(!Number.isFinite(s)||s<0.85||s>1.15)throw new TypeError("legacy sensitivity out of envelope");
  return 1+(s-1)*inheritedSpread;
}
