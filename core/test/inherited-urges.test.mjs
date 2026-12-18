import test from "node:test";
import assert from "node:assert/strict";
import {URGE_FAMILIES,URGE_LIBRARIES,URGE_LIBRARY_V2_DIGEST,URGE_LIBRARY_VERSION,selectedUrgesForBirth,urgeVariantsFromGenome} from "../src/inherited-urges.mjs";
import {normalizeOrganismPolicy,DEFAULT_ORGANISM_POLICY} from "../src/organism-policy.mjs";
import {evaluateIntrinsicRegulation,THREAD_SPECIES_PROFILE} from "../src/intrinsic-regulation.mjs";
import {projectInteroception} from "#services/world-kernel/src/interoceptive-cognition.mjs";
import {assertAtomicGenomeLocus,buildDeNovoSymbolicGenome} from "#services/world-kernel/src/symbolic-genome-domain.mjs";

const policy=(changes={})=>({...DEFAULT_ORGANISM_POLICY,...changes});
const frame=(availability={})=>({
  asOf:"2026-10-28T12:00:00Z",
  evidenceRefs:["admitted_contact_interval"],
  contact:{observedUnmetHours:24,evidenceRefs:["admitted_contact_interval"]},
  urgeAvailability:availability,
});
const social=reg=>reg.drives.find(d=>d.family==="social_contact");

test("current authored urge library binds 20 family kinds, origin provenance and stable replay",()=>{
  assert.equal(URGE_FAMILIES.length,20);
  assert.ok(URGE_FAMILIES.every(f=>f.variants.length===10));
  const a=selectedUrgesForBirth("newborn-inherited-urges");
  assert.deepEqual(a,selectedUrgesForBirth("newborn-inherited-urges"),"birth must replay");
  assert.equal(a.values.length,20);
  const genome=buildDeNovoSymbolicGenome({
    threadId:"thr_inherited_urges_test",genesisId:"genesis_inherited_urges_test",
    values:a.values,originMaterial:a.originMaterial,createdAt:"2026-10-28T12:00:00Z",
  });
  assert.equal(urgeVariantsFromGenome(genome).length,20,"origin must bind all families");
  assert.ok(!JSON.stringify(genome).includes("orientationUnrelated"));
  const tampered=structuredClone(genome);
  tampered.loci[0].value="unrelated bodily urge";
  assert.throws(()=>urgeVariantsFromGenome(tampered),/frozen library/,"origin must bind the actual textual loci");
});

test("published libraries stay frozen; v4 only adds the social Body, v5 only status and conflict, v6 only stubbornness, v7 only mood, v8 only stability, and every locus is atomic",()=>{
  assert.equal(URGE_LIBRARY_VERSION,"8");
  assert.equal(URGE_LIBRARIES["7"].digest,
    "sha256:8e812f9aa38f52497dac48acb6150ef7eeb534af0e32a873ce3e432a3d85bfe4","historical v7 library changed");
  assert.deepEqual(URGE_LIBRARIES["8"].families.slice(0,19),URGE_LIBRARIES["7"].families,"v8 changed a v7 family");
  assert.deepEqual(URGE_LIBRARIES["8"].families.slice(19).map(f=>f.family),["stability"]);
  for(const variant of URGE_LIBRARIES["8"].families[19].variants){
    assert.doesNotThrow(()=>assertAtomicGenomeLocus(variant.text),`${variant.variantId} is not an atomic locus`);
  }
  assert.equal(URGE_LIBRARIES["6"].digest,
    "sha256:df9c5db80da0c53eaf00f87589a7b6b8c65b5fe2d37374fb47dc96576624d06f","historical v6 library changed");
  assert.deepEqual(URGE_LIBRARIES["7"].families.slice(0,18),URGE_LIBRARIES["6"].families,"v7 changed a v6 family");
  assert.deepEqual(URGE_LIBRARIES["7"].families.slice(18).map(f=>f.family),["mood"]);
  for(const variant of URGE_LIBRARIES["7"].families[18].variants){
    assert.doesNotThrow(()=>assertAtomicGenomeLocus(variant.text),`${variant.variantId} is not an atomic locus`);
  }
  assert.equal(URGE_LIBRARIES["5"].digest,
    "sha256:98fe294551cc68a7480753f046d8c8a007c595f3c19211990fef65d2ef524453","historical v5 library changed");
  const strip=(family)=>({...family,variants:family.variants.map(({positions:{stubbornness,...positions},...variant})=>
    ({...variant,positions}))});
  assert.deepEqual(URGE_LIBRARIES["6"].families.map(strip),URGE_LIBRARIES["5"].families.map(strip),
    "v6 changed more than adding stubbornness");
  assert.ok(URGE_LIBRARIES["6"].families.every(family=>family.variants.every(variant=>
    ("stubbornness" in variant.positions)===(family.family==="standing"))),"stubbornness outside standing, or missing on it");
  assert.equal(URGE_LIBRARIES["3"].digest,
    "sha256:7073678b3123757d8526e5ad01c31d5506c6fe7b66e41cfcc3ac50b7e2ef5cab","historical v3 library changed");
  assert.equal(URGE_LIBRARIES["4"].digest,
    "sha256:3295cb326cb6094b957fb0e90c7bdd60dfebb1ccb8d9da6349e976c1b20467c9","historical v4 library changed");
  assert.deepEqual(URGE_LIBRARIES["4"].families.slice(0,13),URGE_LIBRARIES["3"].families,"v4 changed a v3 family");
  assert.deepEqual(URGE_LIBRARIES["4"].families.slice(13).map(f=>f.family),["social_energy","trust"]);
  assert.deepEqual(URGE_LIBRARIES["5"].families.slice(0,15),URGE_LIBRARIES["4"].families,"v5 changed a v4 family");
  assert.deepEqual(URGE_LIBRARIES["5"].families.slice(15).map(f=>f.family),["standing","provocation","remorse"]);
  for(const variant of URGE_LIBRARIES["5"].families.slice(13).flatMap(f=>f.variants)){
    assert.doesNotThrow(()=>assertAtomicGenomeLocus(variant.text),`${variant.variantId} is not an atomic locus`);
  }
  assert.equal(URGE_LIBRARY_V2_DIGEST,
    "sha256:3f1c2692580b305ee3c3f234a3e02cec820b0b9b33c731077b9864e56cb6e13e",
    "historical v2 library changed");
  const historical=URGE_LIBRARIES["2"].families;
  const current=URGE_LIBRARIES["3"].families;
  const changed=[];
  for(let i=0;i<current.length;i++){
    assert.deepEqual(current[i].orientations,historical[i].orientations,"family orientation changed");
    assert.equal(current[i].family,historical[i].family,"urge family changed");
    for(let j=0;j<current[i].variants.length;j++){
      const a=historical[i].variants[j],b=current[i].variants[j];
      assert.equal(a.variantId,b.variantId,"urge identity changed");
      assert.equal(a.orientation,b.orientation,"urge orientation changed");
      assert.deepEqual(a.positions,b.positions,"urge positions changed");
      if(a.text!==b.text)changed.push(a.variantId);
      assert.doesNotThrow(()=>assertAtomicGenomeLocus(b.text),
        `${b.variantId} is not an atomic locus`);
    }
  }
  assert.deepEqual(changed,["exploration_01"],"v3 changed more than one text");
  assert.ok(historical[1].variants[0].text.includes(";"),
    "historical v2 text was rewritten");
  assert.notEqual(URGE_LIBRARIES["3"].digest,URGE_LIBRARY_V2_DIGEST,
    "v3 reused the v2 digest");
});

test("directional orientation changes felt direction without suppressing pressure for absent targets",()=>{
  const f=URGE_FAMILIES.find(x=>x.family==="social_contact");
  const a=f.variants[1],b=f.variants[4];
  assert.deepEqual(a.positions,b.positions,"matched-position comparison was lost");
  const evaluate=(variant)=>social(evaluateIntrinsicRegulation({
    perceptFrame:frame({social_contact:{
      ambient_company:{state:"available",evidenceRefs:["witness_company"]},
      familiar_person:{state:"absent",evidenceRefs:["witness_separation"]},
    }}),
    urgeProjection:[{family:"social_contact",kind:"directional",
      orientation:variant.orientation,positions:variant.positions}],
    organismPolicy:policy(),
  }));
  const first=evaluate(a),second=evaluate(b);
  assert.equal(first.pressure,second.pressure,"orientation changed pressure without cause");
  assert.equal(first.felt,true);
  assert.equal(second.felt,true,"absent familiar target silenced longing");
  assert.equal(first.inheritedDirection,"ambient_company");
  assert.equal(second.inheritedDirection,"familiar_person");
  assert.equal(second.targetAvailability,"absent");
  const cue=projectInteroception(evaluateIntrinsicRegulation({
    perceptFrame:frame({social_contact:{familiar_person:{state:"absent",evidenceRefs:["witness_separation"]}}}),
    urgeProjection:[{family:"social_contact",kind:"directional",orientation:b.orientation,positions:b.positions}],
    organismPolicy:policy(),
  }));
  assert.equal(cue.drives[0].feltDirection,"familiar_person");
  assert.equal(cue.drives[0].targetAvailability,"absent");
  assert.equal("originMaterial" in cue.drives[0],false);
});

test("legacy genomes retain exact material and genome-off removes legacy and v2 variation",()=>{
  const legacy=buildDeNovoSymbolicGenome({
    threadId:"thr_legacy_urges_test",genesisId:"genesis_legacy_urges_test",
    values:["a legacy textual trait","another legacy textual trait"],createdAt:"2026-10-28T12:00:00Z",
  });
  const before=structuredClone(legacy);
  const defaultBody=evaluateIntrinsicRegulation({perceptFrame:frame(),organismPolicy:policy()});
  assert.equal(social(defaultBody).inheritedDirection,"undirected");
  assert.equal(social(defaultBody).felt,true);
  const baseline={regulatorSocialSensitivity:1.15};
  const disabled=policy({inheritedSpread:0});
  const legacyFrame=evaluateIntrinsicRegulation({
    perceptFrame:frame(),runtimeBaselines:baseline,organismPolicy:disabled,
  });
  const variant=URGE_FAMILIES[0].variants[5];
  const v2Frame=evaluateIntrinsicRegulation({
    perceptFrame:frame(),runtimeBaselines:baseline,organismPolicy:disabled,
    urgeProjection:[{family:"social_contact",kind:"directional",
      orientation:variant.orientation,positions:variant.positions}],
  });
  assert.deepEqual(v2Frame,legacyFrame,"genome-off must make all Threads mechanically equal");
  assert.equal(social(legacyFrame).inheritedDirection,"undirected");
  assert.deepEqual(legacy,before,"Body rewrote historical DNA");
});

test("triggered inheritance boosts only its matching trigger; other triggers remain species-level",()=>{
  const f=URGE_FAMILIES.find(x=>x.family==="standing_flare");
  const v=f.variants[2];
  const projection=[{family:f.family,kind:f.kind,orientation:v.orientation,positions:v.positions}];
  const p=policy({enabledFamilies:["standing_flare"]});
  const evaluate=(kind,genome=projection)=>evaluateIntrinsicRegulation({
    perceptFrame:{asOf:"2026-10-28T12:00:00Z",evidenceRefs:["social_event"],
      urgeTriggers:[{family:"standing_flare",kind,pressure:.4,evidenceRefs:["social_event"]}]},
    organismPolicy:p,urgeProjection:genome,
  }).drives[0];
  assert.ok(evaluate("public_correction").pressure>evaluate("public_correction",null).pressure,
    "inherited trigger failed to modify felt pressure");
  assert.deepEqual(evaluate("exclusion"),evaluate("exclusion",null),
    "a non-inherited trigger was silenced or changed");
  assert.equal(evaluate("exclusion").felt,true);
});

test("disabled and unevidenced families are silent, and organism policy is validated",()=>{
  const empty=evaluateIntrinsicRegulation({
    perceptFrame:{asOf:"2026-10-28T12:00:00Z",evidenceRefs:[]},
    organismPolicy:policy(),
  });
  assert.equal(empty.drives.length,0,"unknown condition became an urge");
  const disabled=evaluateIntrinsicRegulation({
    perceptFrame:frame(),organismPolicy:policy({enabledFamilies:[]}),
  });
  assert.equal(disabled.drives.length,0,"disabled family generated pressure");
  assert.throws(()=>normalizeOrganismPolicy(policy({inheritedSpread:4})),/out of bounds/);
});

test("inherited positions span the species range without orientation or duplicate-allele bias",()=>{
  const mean=(values)=>values.reduce((sum,value)=>sum+value,0)/values.length;
  const keys=["gain","feltThreshold","persistence"];
  const species=THREAD_SPECIES_PROFILE;
  for(const family of URGE_FAMILIES){
    const variants=family.variants;
    for(const key of keys){
      const values=variants.map(v=>v.positions[key]);
      assert.ok(Math.min(...values)<=-0.85&&Math.max(...values)>=0.85,
        `${family.family}: ${key} range`);
      assert.ok(Math.abs(mean(values))<=0.1+1e-9,
        `${family.family}: ${key} mean`);
    }
    for(const [orientation,group] of Object.entries(Object.groupBy(variants,v=>v.orientation))){
      const values=group.map(v=>v.positions.gain);
      assert.ok(values.some(v=>v<0)&&values.some(v=>v>0),
        `${family.family}/${orientation}: gain signs`);
      assert.ok(Math.abs(mean(values))<=0.25+1e-9,
        `${family.family}/${orientation}: gain mean`);
    }
    const pairs=variants.flatMap((left,i)=>variants.slice(i+1)
      .filter(right=>keys.every(k=>left.positions[k]===right.positions[k]))
      .map(right=>[left,right]));
    assert.equal(pairs.length,1,`${family.family}: matched triple count`);
    assert.notEqual(pairs[0][0].orientation,pairs[0][1].orientation,
      `${family.family}: matched direction`);
    assert.equal(new Set(variants.map(v=>keys.map(k=>v.positions[k]).join(","))).size,9,
      `${family.family}: duplicate triple`);
    assert.equal(variants.flatMap((left,i)=>variants.slice(i+1)
      .filter(right=>keys.every(k=>left.positions[k]===-right.positions[k]))).length,0,
      `${family.family}: mirror triples`);
    // An inherited lean in how a Body places itself, on standing only, and
    // never more confident or insecure for one way of wanting standing.
    if(variants.some(v=>"selfRegard" in v.positions)){
      assert.equal(family.family,"standing",`${family.family}: selfRegard outside standing`);
      const lean=variants.map(v=>v.positions.selfRegard);
      assert.ok(Math.min(...lean)<=-0.85&&Math.max(...lean)>=0.85&&Math.abs(mean(lean))<=0.1+1e-9,"standing: selfRegard spread");
      for(const group of Object.values(Object.groupBy(variants,v=>v.orientation)))
        assert.ok(Math.abs(mean(group.map(v=>v.positions.selfRegard)))<=0.25+1e-9,"standing: selfRegard leans by orientation");
    }
    // How far a Body lets the world revise its self-view, on standing only:
    // never more stubborn for one way of wanting standing, and unrelated to
    // how long a state is held or to how a Body places itself.
    if(variants.some(v=>"stubbornness" in v.positions)){
      const stubborn=variants.map(v=>v.positions.stubbornness);
      assert.ok(Math.min(...stubborn)<=-0.85&&Math.max(...stubborn)>=0.85&&Math.abs(mean(stubborn))<=0.1+1e-9,"standing: stubbornness spread");
      for(const group of Object.values(Object.groupBy(variants,v=>v.orientation)))
        assert.ok(Math.abs(mean(group.map(v=>v.positions.stubbornness)))<=0.25+1e-9,"standing: stubbornness leans by orientation");
      const correlation=(a,b)=>{const ma=mean(a),mb=mean(b);
        const cov=a.reduce((sum,x,i)=>sum+(x-ma)*(b[i]-mb),0);
        return cov/Math.sqrt(a.reduce((sum,x)=>sum+(x-ma)**2,0)*b.reduce((sum,y)=>sum+(y-mb)**2,0));};
      for(const position of ["persistence","selfRegard"])
        assert.ok(Math.abs(correlation(stubborn,variants.map(v=>v.positions[position])))<=0.2,
          `standing: stubbornness follows ${position}`);
    }
    const uniqueT=[...new Set(variants.map(v=>v.positions.feltThreshold))];
    const effectiveT=uniqueT.map(t=>Math.min(species.speciesFeltThresholdCeiling,
      species.speciesFeltThreshold*2**(-species.speciesFeltThresholdOctaves*t)));
    assert.equal(new Set(effectiveT).size,uniqueT.length,
      `${family.family}: threshold collision`);
  }
});

// Ambience (dry run Nov 29): a place presses a Body by the direction it
// inherited, through the one core path. A lively room presses a Body that
// turns toward quiet and leaves one that turns from light at ease; a calm
// place while earlier places drain is felt as settling; cold presses a Body
// that seeks warmth and not one that seeks cooling.
test("a place presses each Body by the direction it inherited, and calm settles a loaded one",()=>{
  const ambient=policy({enabledFamilies:[...DEFAULT_ORGANISM_POLICY.enabledFamilies,"sensory_load","thermal_comfort"]});
  const gene=(family,orientation)=>({family,kind:"directional",orientation,positions:{gain:0,feltThreshold:0,persistence:0}});
  const body=(sensory,thermal,environment,internal={})=>evaluateIntrinsicRegulation({organismPolicy:ambient,
    perceptFrame:{asOf:"2026-11-30T12:00:00Z",evidenceRefs:["sit_here"],environment,internal},
    urgeProjection:[gene("sensory_load",sensory),gene("thermal_comfort",thermal)]}).drives;
  const of=(drives,family)=>drives.find(d=>d.family===family);
  const lively={soundLoad:0.65,crowding:0.45,lightLevel:0.8,temperatureC:21};
  assert.ok(of(body("quiet","warmth",lively),"sensory_load").pressure>0,"a lively room did not press a Body that seeks quiet");
  assert.equal(of(body("dimness","warmth",lively),"sensory_load").pressure,0,"a lively room pressed a Body that turns from light");
  const calm={soundLoad:0.2,crowding:0,lightLevel:0.45,temperatureC:21};
  const settling=of(body("quiet","warmth",calm,{sensoryLoad:0.5}),"sensory_load");
  assert.ok(settling.attained&&settling.felt,"calm after a loud day was not felt as settling");
  assert.ok(!of(body("quiet","warmth",calm),"sensory_load").attained,"calm with nothing draining was felt as relief");
  const cold={...calm,temperatureC:8};
  assert.ok(of(body("quiet","warmth",cold),"thermal_comfort").pressure>0,"cold did not press a Body that seeks warmth");
  assert.equal(of(body("quiet","cooling",cold),"thermal_comfort").pressure,0,"cold pressed a Body that seeks cooling");
  assert.equal(evaluateIntrinsicRegulation({organismPolicy:policy(),perceptFrame:{asOf:"2026-11-30T12:00:00Z",evidenceRefs:["sit_here"],
    environment:lively},urgeProjection:[gene("sensory_load","quiet")]}).drives.some(d=>d.family==="sensory_load"),false,
    "a place was felt while the organism policy does not feel ambience");
});
