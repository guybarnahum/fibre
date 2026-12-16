import test from "node:test";
import assert from "node:assert/strict";

import { readAdminThreadPopulation, readAdminThreadPopulationThread } from "./thread-population.mjs";

test("World Registry defines admitted population while Activity remains observational", async () => {
  const activityLog = {
    prepare() {
      return {
        bind() {
          return {
            async all() {
              return { results:[
                { thread_id:"thr_a", last_activity_at:"2026-09-16T03:00:00.000Z" },
                { thread_id:"thr_candidate", last_activity_at:"2026-09-16T02:30:00.000Z" },
                { thread_id:"thr_b", last_activity_at:"2026-09-16T02:00:00.000Z" },
              ] };
            },
          };
        },
      };
    },
  };
  const registry = [
    {
      threadId:"thr_a",
      fibreIdentityNumber:"FIN-A",
      displayName:"A",
      sex:"female",
      status:"active",
      originOrientation:"original",
      birthDate:"2004-03-18",
      birthPlace:"Valparaíso, Chile",
      birthLocation:{
        displayName:"Valparaíso, Chile",
        country:"Chile",
        city:"Valparaíso",
        lat:-33.04724,
        long:-71.61269,
        source:"thread_identity",
      },
      culture:["Valparaíso formative context"],
      languages:["Spanish", "English"],
      raisedAs:{ culturalContext:"Chilean coastal household", languages:["Spanish"] },
      currentLocation:{
        kind:"place",
        current:true,
        establishedAt:"2026-09-25T18:00:00.000Z",
        placeRef:"wpl_valparaiso_library",
        displayName:"Valparaíso public library",
        locality:"Valparaíso",
        country:"Chile",
        lat:-33.04724,
        long:-71.61269,
        authority:"live_world_place",
      },
      runtime:{
        state:"active",
        sessionId:"run_active",
        leaseId:"lease_active",
        startedAt:"2026-09-25T20:00:00.000Z",
        expiresAt:"2099-01-01T00:00:00.000Z",
      },
      version:9,
      stateHash:"sha256:a",
      updatedAt:"2026-09-17T13:00:00Z",
      reconciliation:{ state:"pending", lastError:null, updatedAt:"2026-09-18T17:20:54.081Z" },
    },
    {
      threadId:"thr_b",
      fibreIdentityNumber:"FIN-B",
      displayName:"B",
      sex:"male",
      status:"active",
      originOrientation:"original",
      birthDate:null,
      birthPlace:null,
      culture:[],
      languages:["English"],
      raisedAs:null,
      currentLocation:null,
      operatorCurrentPlace:{
        kind:"place",current:true,placeRef:"per:home:1",
        specificPlace:"Family home",locality:"Tbilisi",country:"Georgia",
        countryCode:"GE",lat:41.69143,long:44.83412,mapPrecision:"city",
      },
      version:4,
      stateHash:"sha256:b",
      updatedAt:"2026-09-17T12:00:00Z",
    },
  ];

  const population = await readAdminThreadPopulation({
    activityLog,
    environment:"staging",
    readRegistry:async (limit) => {
      assert.equal(limit, 5000, "Threads map must request the complete bounded World Registry population");
      return registry;
    },
  });

  assert.deepEqual(population.threads.map((thread) => thread.threadId), ["thr_a", "thr_b"]);
  assert.deepEqual(population.stillborn.map((thread) => thread.threadId), ["thr_candidate"]);
  assert.equal(population.threads[0].admitted, true, "World Registry membership must define admitted Threads");
  assert.equal(population.threads[0].lastActivityAt, "2026-09-16T03:00:00.000Z", "Activity may annotate lived observation without becoming authority");
  assert.deepEqual(population.threads[0].identity.culture, ["Valparaíso formative context"]);
  assert.deepEqual(population.threads[0].identity.raisedAs, { culturalContext:"Chilean coastal household", languages:["Spanish"] });
  assert.deepEqual(population.threads[0].identity.languages, ["Spanish", "English"], "Spoken languages must remain current Thread state");
  assert.equal(population.threads[0].identity.birthLocation.city, "Valparaíso", "Admin population lost canonical mappable birthplace");
  assert.equal(population.threads[0].currentLocation.locality, "Valparaíso", "Admin population lost current World location");
  assert.equal(population.threads[0].currentLocation.current, true, "Admin population mislabeled enacted World location");
  assert.equal(population.threads[1].currentLocation,null,
    "a private home leaked into public/current World geography");
  assert.equal(population.threads[1].operatorCurrentPlace?.specificPlace,
    "Family home","God-view lost the current physical setting");
  assert.equal(population.threads[1].operatorCurrentPlace?.locality,
    "Tbilisi","God-view lost the current city");
  assert.equal(population.threads[0].runtime.state, "active", "Admin population lost live thaw state");
  const raisedLanguageAction = population.threads[0].findings.find((finding) => finding.code === "RAISED_LANGUAGES").identityAction;
  assert.equal(raisedLanguageAction.id, "change_raised_languages", "Admin must edit Raised languages, not Spoken languages");
  assert.equal(raisedLanguageAction.command, "raised_languages", "Raised-language actions must route to the Genesis correction command");
  assert.equal(population.threads[0].reconciliation.state, "pending", "World reconciliation state must remain actionable in Threads");
  assert.equal(population.threads[0].findings.find((finding) => finding.code === "NAME").identityAction.id, "change_name");
  assert.equal(population.threads[0].health, "healthy", "healthy identity actions must not degrade health");
  assert.equal(population.threads[1].findings.find((finding) => finding.code === "BIRTH_DATE_MISSING").identityAction.id, "set_birth_date");
  assert.equal(population.threads[1].findings.find((finding) => finding.code === "BIRTH_PLACE_MISSING").identityAction.id, "set_birth_place",
    "a legacy Thread without a birth city has no authoritative correction action");
  assert.equal(population.threads[1].health, "operator_decision_required", "missing canonical birth date must require explicit input");
  assert.equal(population.stillborn[0].admitted, false, "Stillborn Activity identifiers must remain explicitly unadmitted");
  assert.equal(population.stillborn[0].health, "unrecoverable");
  assert.equal(population.stillborn[0].identity, null, "Stillborn identifiers must not acquire projected personhood");
  assert.deepEqual(population.summary, {
    observed:3,
    total:2,
    activityOnly:1,
    female:1,
    male:1,
    unknownSex:0,
    healthy:1,
    attention:1,
    deadLetter:0,
    migrationsAvailable:0,
    stillborn:1,
  });
});

test("Thread population returns admitted people without blocking on missing LivedNow", async () => {
  const activityLog = {
    prepare() {
      return {
        bind() {
          return {
            async all() { return { results:[] }; },
          };
        },
      };
    },
  };
  const registry = [{
    threadId:"thr_live_map",
    fibreIdentityNumber:"FIN-LIVE",
    displayName:"Live",
    sex:"female",
    status:"active",
    originOrientation:"original",
    birthDate:"2004-03-18",
    birthPlace:"Tbilisi, Georgia",
    culture:[],
    languages:["Georgian"],
    raisedAs:{ languages:["Georgian"] },
    currentLocation:null,
    version:1,
    stateHash:"sha256:before",
    updatedAt:"2026-09-25T17:00:00.000Z",
  }];
  let reads = 0;

  const population = await readAdminThreadPopulation({
    activityLog,
    environment:"staging",
    readRegistry:async () => {
      reads += 1;
      return registry;
    },
  });

  assert.equal(reads, 1, "population read unexpectedly triggered World reconciliation");
  assert.deepEqual(population.threads.map(({ threadId }) => threadId), ["thr_live_map"]);
  assert.equal(population.threads[0].currentLocation, null, "missing LivedNow was silently invented");
});


test("recovered birth geography is exposed as one explicit World identity repair", async () => {
  const activityLog = {
    prepare() {
      return { bind() { return { async all() { return { results:[] }; } }; } };
    },
  };
  const recovered = {
    displayName:"San Francisco, California, United States",
    country:"United States",
    city:"San Francisco, California",
    lat:37.77493,
    long:-122.41942,
    source:"identity_geography_recovered",
  };
  const population = await readAdminThreadPopulation({
    activityLog,
    environment:"staging",
    readRegistry:async () => [{
      threadId:"thr_malformed_geo",
      fibreIdentityNumber:"FIN-GEO",
      displayName:"Emily Grace Nguyen",
      sex:"female",
      status:"frozen",
      originOrientation:"original",
      birthDate:"2004-03-18",
      birthPlace:"San Francisco Califronia,, USA",
      birthLocation:recovered,
      culture:[],
      languages:["English"],
      raisedAs:{ languages:["English"] },
      currentLocation:null,
      runtime:null,
      version:1,
      stateHash:"sha256:geo",
      updatedAt:"2026-09-25T22:00:00.000Z",
    }],
  });

  const thread = population.threads[0];
  const finding = thread.findings.find((entry) => entry.code === "BIRTH_GEOGRAPHY_RECOVERABLE");
  assert.equal(thread.health, "operator_decision_required", "malformed geography did not require operator confirmation");
  assert.equal(finding.identityAction.id, "repair_birth_geography", "repair action was not exposed");
  assert.deepEqual(finding.identityAction.input.fields, [{
    name:"countryCode",
    label:"Country code (ISO-2)",
    kind:"country_code",
    required:true,
    placeholder:"EG",
  }], "birth geography repair did not ask for a country code");
  assert.deepEqual(finding.identityAction.fixed.birthPlace, {
    displayName:recovered.displayName,
    country:recovered.country,
    city:recovered.city,
    lat:recovered.lat,
    long:recovered.long,
  }, "repair did not preserve the canonical recovered place");
});



test("Admin does not offer catalog repair for a complete verified Hilo birthplace", async()=>{
  const population=await readAdminThreadPopulation({
    activityLog:{prepare(){return{bind(){return{async all(){return{results:[]};}};}};}},
    environment:"staging",
    readRegistry:async()=>[{
      threadId:"thr_hilo",fibreIdentityNumber:"FIN-HILO",
      displayName:"Hilo Thread",sex:"female",status:"active",
      birthDate:"2004-08-20",birthPlace:"Hilo, United States",
      birthLocation:{
        displayName:"Hilo, United States",country:"United States",
        countryCode:"US",city:"Hilo",lat:19.72991,long:-155.09073,
        source:"thread_identity",
      },
      languages:["English"],raisedAs:{languages:["English"]},
    }],
  });
  const findings=population.threads[0].findings;
  assert.equal(findings.some(f=>f.code==="BIRTH_GEOGRAPHY_RECOVERABLE"),false);
  assert.equal(findings.find(f=>f.code==="BIRTH_PLACE")?.state,"healthy");
});

test("Birth Center stillborn disposition replaces generic Activity-only explanation", async () => {
  const activityLog = {
    prepare() {
      return {
        bind() {
          return {
            async all() {
              return { results:[{
                thread_id:"thr_stillborn_tokyo",
                last_activity_at:"2026-09-28T23:51:13.564Z",
              }] };
            },
          };
        },
      };
    },
  };

  const population = await readAdminThreadPopulation({
    activityLog,
    environment:"staging",
    readRegistry:async () => [],
    readStillborn:async () => [{
      requestId:"tokyo-japanese-20260928-01",
      genesisId:"genesis_tokyo_old",
      threadId:"thr_stillborn_tokyo",
      failureCode:"GENESIS_COMPILE_VALIDATION_ERROR",
      failureMessage:"Genesis birth place Tokyo, Japan is not mappable",
      settledAt:"2026-09-29T16:00:00.000Z",
      updatedAt:"2026-09-29T16:00:00.000Z",
    }],
  });

  assert.equal(population.stillborn.length,1,"authoritative stillborn was duplicated by Activity");
  assert.equal(population.stillborn[0].authority,"birth_center");
  assert.equal(population.stillborn[0].requestId,"tokyo-japanese-20260928-01");
  assert.equal(population.stillborn[0].failureCode,"GENESIS_COMPILE_VALIDATION_ERROR");
  assert.equal(population.stillborn[0].failureMessage,"Genesis birth place Tokyo, Japan is not mappable");
  assert.equal(population.stillborn[0].lastActivityAt,"2026-09-28T23:51:13.564Z");
});


test("stillborn enrichment failure cannot blank admitted Threads", async () => {
  const activityLog = {
    prepare() {
      return {
        bind() {
          return {
            async all() {
              return { results:[{
                thread_id:"thr_visible",
                last_activity_at:"2026-09-29T16:40:00.000Z",
              }] };
            },
          };
        },
      };
    },
  };

  const warnings = [];
  const population = await readAdminThreadPopulation({
    activityLog,
    environment:"staging",
    readRegistry:async () => [{
      threadId:"thr_visible",
      fibreIdentityNumber:"FIN-VISIBLE",
      displayName:"Visible Thread",
      sex:"female",
      status:"frozen",
      originOrientation:"original",
      birthDate:"2004-08-20",
      birthPlace:"Tokyo, Japan",
      birthLocation:{
        displayName:"Tokyo, Japan",
        country:"Japan",
        city:"Tokyo",
        lat:35.6895,
        long:139.69171,
        source:"thread_identity",
      },
      culture:[],
      languages:["Japanese"],
      raisedAs:{ languages:["Japanese"] },
      currentLocation:null,
      runtime:null,
      version:1,
      stateHash:"sha256:visible",
      updatedAt:"2026-09-29T16:40:00.000Z",
    }],
    readStillborn:async () => { throw new Error("Birth Center stillborn route unavailable"); },
    warn:(line) => warnings.push(JSON.parse(line)),
  });

  assert.deepEqual(
    population.threads.map((thread) => thread.threadId),
    ["thr_visible"],
    "optional stillborn enrichment failure blanked authoritative World population",
  );
  assert.equal(warnings.length, 1, "stillborn enrichment degradation must log a structured warning");
  assert.equal(warnings[0].event, "admin-thread-population-stillborn-read-failed");
  assert.match(warnings[0].message, /stillborn route unavailable/u);
});


test("targeted Thread refresh preserves the bulk population row semantics", async () => {
  const entry = {
    threadId:"thr_target",
    fibreIdentityNumber:"FIN-TARGET",
    displayName:"Target",
    sex:"female",
    status:"active",
    originOrientation:"original",
    birthDate:"2001-02-03",
    birthPlace:"Tbilisi, Georgia",
    birthLocation:{ displayName:"Tbilisi, Georgia", country:"Georgia", city:"Tbilisi", lat:41.7151, long:44.8271, source:"thread_identity" },
    culture:["Georgian"],
    languages:["Georgian","English"],
    raisedAs:{ culturalContext:"Tbilisi household", languages:["Georgian"] },
    currentLocation:{ kind:"place", current:true, displayName:"Tbilisi", locality:"Tbilisi", country:"Georgia", lat:41.7151, long:44.8271, authority:"live_world_place" },
    runtime:{ state:"active", startedAt:"2026-09-30T03:00:00.000Z", expiresAt:"2099-01-01T00:00:00.000Z" },
    version:3,
    stateHash:"sha256:target",
    updatedAt:"2026-09-30T03:00:00.000Z",
    reconciliation:{ state:"idle", lastError:null, updatedAt:"2026-09-30T03:00:00.000Z" },
  };
  const activityLog = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async all() {
              if (/thread_id = \?/u.test(sql)) {
                assert.equal(args[1], "thr_target");
                return { results:[{ last_activity_at:"2026-09-30T03:01:00.000Z" }] };
              }
              return { results:[{ thread_id:"thr_target", last_activity_at:"2026-09-30T03:01:00.000Z" }] };
            },
          };
        },
      };
    },
  };

  const targeted = await readAdminThreadPopulationThread({
    activityLog,
    environment:"staging",
    threadId:"thr_target",
    readRegistryEntry:async (threadId) => {
      assert.equal(threadId, "thr_target");
      return entry;
    },
  });
  const bulk = await readAdminThreadPopulation({
    activityLog,
    environment:"staging",
    readRegistry:async () => [entry],
  });

  assert.deepEqual(targeted, bulk.threads[0], "targeted refresh drifted from the authoritative population row");
});
