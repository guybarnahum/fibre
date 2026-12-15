import assert from "node:assert/strict";
import test from "node:test";
import {
  readWorldSchemaStatus,worldSchemaStatusError,
  deferAlarmForSchemaInstall,resumeAlarmAfterSchemaInstall,
  installWorldSchemaForRevision,
} from "../schema-lifecycle.mjs";

test("schema installation never strands a World alarm",async()=>{
  const now=Date.parse("2026-10-26T17:00:00.000Z");
  let alarm=null;
  const storage={
    async getAlarm(){return alarm;},
    async setAlarm(at){alarm=at;},
  };
  const missing=readWorldSchemaStatus(()=>null,"revision");
  assert.equal(missing.ready,false,"missing schema was mistaken for installed");
  await deferAlarmForSchemaInstall(storage,now);
  assert.equal(alarm,now+30_000,
    "an alarm before installation left the World unscheduled");

  // An alarm consumed during installation must be made due immediately.
  alarm=null;
  const installed=readWorldSchemaStatus(()=>"revision","revision");
  assert.equal(installed.ready,true,"installed World was not recognized");
  await resumeAlarmAfterSchemaInstall(storage,now);
  assert.equal(alarm,now,"installation did not wake a stranded World");

  alarm=now-61_000;
  await resumeAlarmAfterSchemaInstall(storage,now);
  assert.equal(alarm,now,"installation retained a stale alarm");

  alarm=now+30_000;
  await resumeAlarmAfterSchemaInstall(storage,now);
  assert.equal(alarm,now+30_000,"installation disturbed a pending alarm");
});

test("World schema unavailability preserves Cloudflare quota diagnosis",()=>{
  const expected="revision";
  const quota=readWorldSchemaStatus(()=>{
    throw new Error("Exceeded allowed rows read in Durable Objects free tier.");
  },expected);
  assert.equal(quota.ready,false);
  assert.equal(quota.unavailable?.code,"DURABLE_OBJECT_ROWS_READ_LIMIT",
    "schema stamp outage was misclassified as missing schema");
  assert.equal(worldSchemaStatusError(quota).code,"DURABLE_OBJECT_ROWS_READ_LIMIT",
    "World request hid the storage quota failure");

  const mismatched=readWorldSchemaStatus(()=>({
    installedGitSha:"previous-revision",installedSchemaDigest:"old-schema",
  }),expected);
  assert.equal(mismatched.ready,false);
  assert.equal(mismatched.installedGitSha,"previous-revision");
  assert.equal(worldSchemaStatusError(mismatched).code,"WORLD_SCHEMA_NOT_INSTALLED",
    "schema revision mismatch was not distinguished from unavailable storage");
});

test("World schema install refuses stale code and skips unchanged definitions",()=>{
  const target="b".repeat(40),previous="a".repeat(40);
  const digest="d".repeat(64),nextDigest="e".repeat(64);
  let stamp=null,opens=0,installs=0,resets=0;
  const migrate=({deploymentGitSha,expectedGitSha=target,schemaDigest=digest})=>
    installWorldSchemaForRevision({
      expectedGitSha,deploymentGitSha,expectedSchemaDigest:schemaDigest,
      readInstalledSchemaDigest:()=>{opens++;return stamp;},
      install:()=>{installs++;stamp=schemaDigest;},
      onSuperseded:expected=>{assert.equal(expected,target);resets++;},
    });

  const blocked=migrate({deploymentGitSha:previous});
  assert.deepEqual(blocked,{status:409,body:{
    ok:false,code:"WORLD_REVISION_NOT_SERVING",deploymentGitSha:previous,
  }},"stale code installed a World schema");
  assert.equal(opens,0,"revision refusal opened World storage");
  assert.equal(installs,0,"revision refusal ran schema installation");
  assert.equal(resets,1);

  const installed=migrate({deploymentGitSha:target});
  assert.equal(installed.status,200);
  assert.equal(installed.body.installed,true);
  assert.equal(installs,1);
  assert.equal(stamp,digest);
  assert.equal(opens,1);

  const differentCode=migrate({
    deploymentGitSha:"c".repeat(40),expectedGitSha:"c".repeat(40),
  });
  assert.equal(differentCode.body.already,true,
    "code-only revision caused a full schema install");
  assert.equal(installs,1,"unchanged World schema was reinstalled");

  const changed=migrate({deploymentGitSha:target,schemaDigest:nextDigest});
  assert.equal(changed.body.installed,true,"changed schema was skipped");
  assert.equal(installs,2);
  assert.equal(stamp,nextDigest);
});
