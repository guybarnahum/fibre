// Role in Fibre: Fast pre-flight dry-run and recorded-capture probe for the
// message-proposal -> inbox -> contact.decision -> contact.message -> agreement
// chain before paying for a full multi-day rehearsal.
//
// Two layers in one command:
//   1. $0 World-state replay (<1s): audits neighbourhood place qualification
//      (qualifiedPlaceName), replays recorded message receptions across the
//      run's real situation timeline to verify zero sleep/in_transit attention
//      calls and bounded re-offers, and checks earliestMeetingAt on every
//      recorded proposal.
//   2. Live recorded-capture replay (~15-30s): replays every contact.decision
//      capture from the run where pendingProposalFromThem was present through
//      the current contact.decision prompt (default 3 samples per capture), and
//      for any resulting `contact` toward the proposer chains into
//      contact.message + earliestMeetingAt checks. Reports counts and rates
//      only, never Thread words.
//
//   node --env-file-if-exists=.env tools/model/proposal-reply-probe.mjs --run <fast-forward dir> [--model provider:model] [--samples 3] [--world-only]
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";

import { reasoningIntegrationFor, selectReasoningIntegration } from "#infra/deployments/routing/integration-selection.mjs";
import { parseModelSpec } from "#infra/deployments/routing/model-certifications.mjs";
import { withStandIns } from "#integrations/ai/reasoning/stand-ins.mjs";
import { earliestMeetingAt, meetingContextFor, qualifiedPlaceName } from "#services/world-kernel/src/appointments.mjs";
import { promptFor } from "#services/world-kernel/src/cognition-prompts.mjs";
import { MEETING_INTENTS } from "#services/world-kernel/src/lived-contact-cognition.mjs";
import { openLivedExperienceInspectionStore } from "#services/world-kernel/src/lived-experience-store.mjs";
import { openLivedNowInspectionStore } from "#services/world-kernel/src/lived-now-store.mjs";
import { loadDeploymentManifest, resolveServiceDeployment } from "../deployment/deployment-manifest.mjs";
import { localWorldStateStorage } from "../shared/local-world-state.mjs";
import { createProgress } from "../shared/progress.mjs";
import { pool } from "./model-recorded-requests.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const ASSUMED_SET_RX = /\b(already (?:agreed|set|arranged|planned|scheduled)|meeting is (?:already )?set|we(?:'re| are) (?:already )?meeting|already have (?:a )?plan)\b/iu;
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function tableExists(db, name) {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name) !== undefined;
}

// Extract recorded contact.decision captures where at least one routable party
// carried pendingProposalFromThem (a read, unanswered proposal).
export function extractPendingProposalDecisions(eventLines = []) {
  const out = [];
  for (const line of eventLines) {
    if (!line.startsWith('{"event":"model-capture"') || !line.includes('"prompt":"contact.decision@')) continue;
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    const cap = typeof event.capture === "string" ? JSON.parse(event.capture) : (event.capture ?? {});
    const input = cap.input ?? {};
    const parties = Array.isArray(input.routableKnownParties) ? input.routableKnownParties : [];
    const proposers = parties.filter((party) => party?.pendingProposalFromThem);
    if (proposers.length === 0) continue;
    out.push({
      prompt: event.prompt ?? "contact.decision",
      at: input.currentSituation?.since ?? input.currentSituation?.establishedAt ?? event.at ?? null,
      threadId: input.thread?.threadId ?? null,
      threadName: input.thread?.name ?? input.thread?.threadId ?? "unknown",
      proposers: proposers.map((p) => ({
        partyId: p.partyId,
        displayName: p.displayName,
        pendingProposalFromThem: p.pendingProposalFromThem,
      })),
      originalOutput: cap.output ?? null,
      input,
    });
  }
  return out;
}

// $0 World-state check: audit neighbourhood place qualification, recorded
// proposals vs earliestMeetingAt, and recorded inbox reception re-offers.
export function auditRunWorldPhysics(sqlitePath, { from = null } = {}) {
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  const storage = { ...localWorldStateStorage(sqlitePath, { driverId: "sqlite-proposal-probe" }), schemaReady: true };
  const lived = openLivedNowInspectionStore(storage);
  const experience = openLivedExperienceInspectionStore(storage);
  try {
    const names = new Map(
      db.prepare("SELECT thread_id, state_json FROM threads").all()
        .map((row) => [row.thread_id, JSON.parse(row.state_json).identity?.name ?? row.thread_id]),
    );
    const shortName = (id) => String(names.get(id) ?? id).split(" ")[0];

    // 1. Neighbourhood place qualification check across all public places with parentRef.
    const placesAudit = { totalNeighbourhood: 0, qualified: 0, alreadyNamed: 0, unqualified: [] };
    if (tableExists(db, "world_public_places")) {
      const pubRows = db.prepare("SELECT place_ref FROM world_public_places").all();
      for (const { place_ref: ref } of pubRows) {
        const place = lived.getPublicPlace(ref);
        if (place?.mapPrecision !== "neighbourhood" || !place.parentRef) continue;
        placesAudit.totalNeighbourhood += 1;
        const qual = qualifiedPlaceName(lived, place);
        const parentName = lived.getPlaceDisplayName?.(place.parentRef) ?? null;
        if (qual !== place.displayName) placesAudit.qualified += 1;
        else if (parentName && place.displayName.toLowerCase().includes(parentName.toLowerCase())) placesAudit.alreadyNamed += 1;
        else placesAudit.unqualified.push({ ref, displayName: place.displayName, parentRef: place.parentRef, parentName });
      }
    }

    // 2. Recorded meeting proposals + earliestMeetingAt feasibility at notice time.
    const proposals = [];
    if (tableExists(db, "thread_meeting_proposals")) {
      const rows = db.prepare("SELECT * FROM thread_meeting_proposals ORDER BY proposed_at").all();
      for (const row of rows) {
        if (from && row.proposed_at < from) continue;
        const pub = lived.getPublicPlace(row.place_ref);
        const qualified = pub ? qualifiedPlaceName(lived, pub) : row.place_name;
        const checkAt = row.noticed_at ?? row.proposed_at;
        const earliest = earliestMeetingAt({
          livedNowStore: lived,
          threadIds: [row.partner_thread_id],
          at: checkAt,
        });
        const marginMin = Math.round((Date.parse(row.starts_at) - Date.parse(earliest)) / 60_000);
        // Count how many pre-notice not_noticed attention calls occurred while
        // awake at a place vs in transit vs asleep for this exact proposal.
        const preNotice = { awakeAtPlace: 0, inTransit: 0, asleep: 0 };
        if (
          tableExists(db, "thread_contact_messages")
          && tableExists(db, "thread_encounter_attention")
          && tableExists(db, "current_situation_records")
        ) {
          const msgRow = db.prepare("SELECT message_text FROM thread_contact_messages WHERE message_id = ?").get(row.message_id);
          const snippet = msgRow?.message_text ? String(msgRow.message_text).slice(0, 40) : null;
          if (snippet) {
            const untilAt = row.noticed_at ?? "9999-12-31T23:59:59.999Z";
            const attRows = db.prepare(`
              SELECT a.outcome, s.record_json
              FROM thread_encounter_attention a
              JOIN encounter_story_records e ON e.encounter_id = a.encounter_ref
              JOIN current_situation_records s ON s.situation_id = a.situation_id
              WHERE a.thread_id = ? AND a.occurred_at >= ? AND a.occurred_at <= ?
                AND a.outcome = 'not_noticed' AND e.story_json LIKE ?
            `).all(row.partner_thread_id, row.proposed_at, untilAt, `%${snippet}%`);
            for (const att of attRows) {
              const sit = JSON.parse(att.record_json);
              if (sit.wakefulness === "asleep") preNotice.asleep += 1;
              else if (sit.phase === "in_transit") preNotice.inTransit += 1;
              else preNotice.awakeAtPlace += 1;
            }
          }
        }
        proposals.push({
          proposalId: row.proposal_id,
          from: shortName(row.proposer_thread_id),
          to: shortName(row.partner_thread_id),
          proposerThreadId: row.proposer_thread_id,
          partnerThreadId: row.partner_thread_id,
          storedPlaceName: row.place_name,
          qualifiedPlaceName: qualified,
          proposedAt: row.proposed_at,
          noticedAt: row.noticed_at,
          startsAt: row.starts_at,
          agreedAt: row.agreed_at,
          earliestAtNotice: earliest,
          marginMin,
          keepableAtNotice: marginMin >= 0,
          preNotice,
        });
      }
    }

    // 3. Recorded inbox receptions: how many re-offers happened while asleep or in_transit?
    const inboxAudit = { total: 0, reofferedMessages: 0, totalReoffers: 0, transitNotNoticed: 0, asleepNotNoticed: 0 };
    if (tableExists(db, "thread_contact_receptions") && tableExists(db, "thread_contact_messages")) {
      const hasReoffer = db.prepare("PRAGMA table_info(thread_contact_receptions)").all().some((c) => c.name === "reoffered_count");
      const recs = db.prepare(`
        SELECT r.message_id, r.recipient_thread_id, m.sent_at,
          ${hasReoffer ? "r.reoffered_count" : "0 AS reoffered_count"}
        FROM thread_contact_receptions r
        JOIN thread_contact_messages m ON m.message_id = r.message_id
        WHERE (? IS NULL OR m.sent_at >= ?)
      `).all(from, from);
      for (const r of recs) {
        inboxAudit.total += 1;
        const n = Number(r.reoffered_count ?? 0);
        if (n > 0) {
          inboxAudit.reofferedMessages += 1;
          inboxAudit.totalReoffers += n;
        }
      }
      if (tableExists(db, "thread_encounter_attention") && tableExists(db, "current_situation_records")) {
        const atts = db.prepare(`
          SELECT a.outcome, s.record_json
          FROM thread_encounter_attention a
          JOIN encounter_story_records e ON e.encounter_id = a.encounter_ref
          JOIN current_situation_records s ON s.situation_id = a.situation_id
          WHERE (? IS NULL OR a.occurred_at >= ?)
            AND a.outcome = 'not_noticed'
            AND e.story_json LIKE '%private addressed message%'
        `).all(from, from);
        for (const a of atts) {
          const sit = JSON.parse(a.record_json);
          if (sit.wakefulness === "asleep") inboxAudit.asleepNotNoticed += 1;
          else if (sit.phase === "in_transit") inboxAudit.transitNotNoticed += 1;
        }
      }
    }

    return { placesAudit, proposals, inboxAudit };
  } finally {
    experience.close?.();
    lived.close?.();
    db.close();
  }
}

export function formatProbeReport({ runDir, worldAudit, replays = [], decisionVersion = null, messageVersion = null }) {
  const lines = [
    `Proposal Reply Pre-Flight Probe · ${runDir}`,
    "",
    "1. $0 World-State Physics Audit:",
    `  Neighbourhood qualification: ${worldAudit.placesAudit.qualified} qualified, ${worldAudit.placesAudit.alreadyNamed} already named, ${worldAudit.placesAudit.unqualified.length} unqualified (of ${worldAudit.placesAudit.totalNeighbourhood})`,
    `  Recorded inbox: ${worldAudit.inboxAudit.total} receptions, ${worldAudit.inboxAudit.reofferedMessages} re-offered (${worldAudit.inboxAudit.totalReoffers} total), ${worldAudit.inboxAudit.asleepNotNoticed} asleep & ${worldAudit.inboxAudit.transitNotNoticed} in_transit not_noticed attention calls`,
  ];
  if (worldAudit.placesAudit.unqualified.length > 0) {
    lines.push(`  WARN unqualified places: ${worldAudit.placesAudit.unqualified.slice(0, 4).map((p) => p.displayName).join(", ")}`);
  }
  if (worldAudit.proposals.length === 0) {
    lines.push("  Recorded proposals: none");
  } else {
    lines.push(`  Recorded proposals (${worldAudit.proposals.length}):`);
    for (const p of worldAudit.proposals) {
      const pre = p.preNotice
        ? ` · pre-notice not_noticed: awake_at_place=${p.preNotice.awakeAtPlace}, in_transit=${p.preNotice.inTransit}, asleep=${p.preNotice.asleep}`
        : "";
      lines.push(`    ${p.from}->${p.to}: "${p.storedPlaceName}" -> qualified "${p.qualifiedPlaceName}" · starts ${p.startsAt.slice(0, 16)}Z · noticed ${p.noticedAt ? p.noticedAt.slice(0, 16) + "Z" : "never"} · margin=${p.marginMin}m (${p.keepableAtNotice ? "keepable" : "too_soon"})${pre}`);
    }
  }

  if (replays.length > 0) {
    const pct = (n, of) => (of === 0 ? "0%" : `${Math.round((100 * n) / of)}%`);
    const tally = (items) => {
      const n = items.length;
      const errors = items.filter((r) => Boolean(r.error)).length;
      const valid = items.filter((r) => !r.error);
      const vn = valid.length;
      const agree = valid.filter((r) => r.toProposer && r.message?.meetingIntent === "agree").length;
      const agreeKeepable = valid.filter((r) => r.toProposer && r.message?.meetingIntent === "agree" && r.agreementKeepable).length;
      const proposeOther = valid.filter((r) => r.toProposer && r.message?.meetingIntent === "propose").length;
      const contactNone = valid.filter((r) => r.toProposer && r.message?.meetingIntent === "none").length;
      const contactOtherParty = valid.filter((r) => r.replayedDecision?.decision === "contact" && !r.toProposer).length;
      const goOver = valid.filter((r) => r.replayedDecision?.decision === "go_over").length;
      const keepPrivate = valid.filter((r) => r.replayedDecision?.decision === "keep_private").length;
      const assumedSet = valid.filter((r) => r.replayedDecision?.decision === "keep_private" && ASSUMED_SET_RX.test(r.replayedDecision?.reason ?? "")).length;
      return { n, vn, errors, agree, agreeKeepable, proposeOther, contactNone, contactOtherParty, goOver, keepPrivate, assumedSet };
    };
    const all = tally(replays);
    lines.push(
      "",
      `2. Live Recorded-Capture Replay (contact.decision v${decisionVersion ?? "?"}, contact.message v${messageVersion ?? "?"}; counts & rates only):`,
      `  Cohort (n=${all.vn}${all.errors ? `, errors=${all.errors}` : ""}):`
        + ` agree=${all.agree}/${all.vn} (${pct(all.agree, all.vn)}, keepable=${all.agreeKeepable})`
        + ` · propose-other=${all.proposeOther}/${all.vn} (${pct(all.proposeOther, all.vn)})`
        + ` · contact-none=${all.contactNone}/${all.vn} (${pct(all.contactNone, all.vn)})`
        + ` · keep_private=${all.keepPrivate}/${all.vn} (${pct(all.keepPrivate, all.vn)}, assumed-set=${all.assumedSet})`
        + (all.contactOtherParty + all.goOver > 0 ? ` · other=${all.contactOtherParty + all.goOver}` : ""),
    );
    const byPair = new Map();
    for (const r of replays) {
      const key = `${r.threadName}<-${r.proposerName}`;
      byPair.set(key, [...(byPair.get(key) ?? []), r]);
    }
    for (const [pair, group] of byPair.entries()) {
      const g = tally(group);
      lines.push(
        `    ${pair} (n=${g.vn}): agree=${g.agree} (${pct(g.agree, g.vn)}, keepable=${g.agreeKeepable})`
        + ` · propose-other=${g.proposeOther} (${pct(g.proposeOther, g.vn)})`
        + ` · contact-none=${g.contactNone} (${pct(g.contactNone, g.vn)})`
        + ` · keep_private=${g.keepPrivate} (${pct(g.keepPrivate, g.vn)}, assumed-set=${g.assumedSet})`,
      );
    }
  }
  return lines.join("\n");
}

function decisionSchema(parties) {
  const choices = [
    ...(parties.some((c) => c.canWrite !== false) ? ["contact"] : []),
    ...(parties.some((c) => typeof c.here === "string") ? ["go_over"] : []),
    "keep_private",
  ];
  return {
    type: "object",
    additionalProperties: false,
    required: ["decision", "recipientPartyId", "reason"],
    properties: {
      decision: { type: "string", enum: choices },
      recipientPartyId: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
      reason: { type: "string", minLength: 1, maxLength: 800 },
    },
  };
}

const MESSAGE_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["messageText", "meetingIntent"],
  properties: {
    messageText: { type: "string", minLength: 1, maxLength: 1200 },
    meetingIntent: { type: "string", enum: [...MEETING_INTENTS] },
  },
});

// Match each captured contact.decision to its exact recorded_at in
// thread_contact_attempt_stages so replayed contact.message calls receive the
// true civil time (not report.to). Falls back to currentSituation.since.
export function resolveDecisionTimestamps(sqlitePath, decisions) {
  if (decisions.length === 0) return decisions;
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    if (!tableExists(db, "thread_contact_attempts") || !tableExists(db, "thread_contact_attempt_stages")) {
      return decisions;
    }
    const rows = db.prepare(`
      SELECT a.thread_id, s.recorded_at, s.payload_json
      FROM thread_contact_attempts a
      JOIN thread_contact_attempt_stages s
        ON s.contact_attempt_id = a.contact_attempt_id AND s.stage = 'decision'
      ORDER BY s.recorded_at
    `).all().map((row) => {
      let payload = null;
      try { payload = JSON.parse(row.payload_json); } catch {}
      return { threadId: row.thread_id, recordedAt: row.recorded_at, reason: payload?.reason ?? null, used: false };
    });
    return decisions.map((item) => {
      const origReason = item.originalOutput?.reason ?? null;
      let match = origReason
        ? rows.find((r) => !r.used && r.threadId === item.threadId && r.reason === origReason)
        : null;
      if (!match && item.at) {
        match = rows.find((r) => !r.used && r.threadId === item.threadId && r.recordedAt >= item.at);
      }
      if (match) {
        match.used = true;
        return { ...item, at: match.recordedAt };
      }
      return item;
    });
  } finally {
    db.close();
  }
}

async function main(argv) {
  const arg = (name, fallback = null) => { const i = argv.indexOf(name); return i < 0 ? fallback : argv[i + 1]; };
  const hasFlag = (name) => argv.includes(name);
  const runArg = arg("--run");
  if (!runArg) throw new Error("usage: node --env-file-if-exists=.env tools/model/proposal-reply-probe.mjs --run <fast-forward dir> [--model provider:model] [--samples 3] [--world-only]");
  const runDir = resolve(runArg);
  const samples = Math.max(1, Number(arg("--samples", 3)));
  const worldOnly = hasFlag("--world-only");

  const report = JSON.parse(await readFile(join(runDir, "report.json"), "utf8"));
  const eventLines = (await readFile(join(runDir, "events.jsonl"), "utf8")).split("\n");
  const sqlitePath = join(runDir, "world.sqlite");
  const worldAudit = auditRunWorldPhysics(sqlitePath, { from: report.from ?? null });
  const pendingDecisions = resolveDecisionTimestamps(sqlitePath, extractPendingProposalDecisions(eventLines));

  if (worldOnly || pendingDecisions.length === 0) {
    console.log(formatProbeReport({ runDir: runArg, worldAudit }));
    if (!worldOnly && pendingDecisions.length === 0) {
      console.log("\nNo recorded contact.decision captures with pendingProposalFromThem found in this run.");
    }
    return;
  }

  const decisionPrompt = promptFor("contact.decision");
  const messagePrompt = promptFor("contact.message");
  const outDir = join(ROOT, ".fibre/proposal-probe");
  const cacheDir = join(outDir, "cache");
  await mkdir(cacheDir, { recursive: true });

  const manifest = await loadDeploymentManifest(join(ROOT, "infra/deployments/environments/cloudflare.yaml"));
  const base = resolveServiceDeployment(manifest, "world-kernel").integrations.encounter;
  const spec = parseModelSpec(arg("--model") ?? `${base.provider}:${base.config.model}`);
  const adapter = withStandIns(selectReasoningIntegration(reasoningIntegrationFor(spec.provider, spec.model,
    { ...(spec.provider === base.provider ? base.config : { maxOutputTokens: 8000 }), ...spec.settings }), { environment: process.env }));

  const storage = { ...localWorldStateStorage(sqlitePath, { driverId: "sqlite-proposal-probe-replay" }), schemaReady: true };
  const lived = openLivedNowInspectionStore(storage);
  const experience = openLivedExperienceInspectionStore(storage);

  const invokeCached = async ({ prompt, input, responseSchema, tag }) => {
    const key = { model: spec.label, id: prompt.id, version: prompt.version, text: prompt.text, input, tag };
    const file = join(cacheDir, `${tag}_${digest(key)}.json`);
    try { return JSON.parse(await readFile(file, "utf8")); } catch {}
    const res = await adapter.invoke({
      systemPrompt: prompt.text,
      promptRef: `${prompt.id}@${prompt.version}`,
      input,
      responseSchema,
      clientRequestId: `proposal-probe_${digest(key).slice(0, 24)}`,
    });
    await writeFile(file, JSON.stringify({ output: res.output }));
    return { output: res.output };
  };

  const progress = createProgress();
  const jobs = pendingDecisions.flatMap((item, idx) => Array.from({ length: samples }, (_, sample) => ({ item, idx, sample })));
  let completed = 0;

  try {
    const replays = await pool(jobs, 3, async ({ item, idx, sample }) => {
      const proposer = item.proposers[0];
      const threadShort = String(item.threadName).split(" ")[0];
      const proposerShort = String(proposer.displayName).split(" ")[0];
      progress.update(`Replaying decision ${completed + 1}/${jobs.length} · ${threadShort} (proposal from ${proposerShort})`);
      try {
        const decRes = await invokeCached({
          prompt: decisionPrompt,
          input: item.input,
          responseSchema: decisionSchema(item.input.routableKnownParties ?? []),
          tag: `dec_s${sample}_${idx}`,
        });
        const replayedDecision = decRes.output;
        const toProposer = replayedDecision.decision === "contact"
          && item.proposers.some((p) => p.partyId === replayedDecision.recipientPartyId);

        let message = null;
        let agreementKeepable = false;
        if (toProposer) {
          const target = item.input.routableKnownParties.find((p) => p.partyId === replayedDecision.recipientPartyId);
          const at = item.at ?? report.to;
          const whenAndWhere = meetingContextFor({
            livedNowStore: lived,
            experienceStore: experience,
            threadId: item.threadId,
            otherThreadId: target.partyId,
            at,
          });
          const msgInput = {
            thread: {
              threadId: item.input.thread.threadId,
              name: item.input.thread.name ?? null,
              selfDescription: item.input.thread.selfDescription ?? "",
              selfModel: item.input.thread.selfModel ?? "",
            },
            semanticStates: item.input.semanticStates ?? [],
            autobiographicalMemories: item.input.autobiographicalMemories ?? [],
            currentSituation: item.input.currentSituation ?? null,
            ...(Array.isArray(item.input.body) && item.input.body.length > 0 ? { body: item.input.body } : {}),
            ...(whenAndWhere ? { whenAndWhere } : {}),
            pendingProposalFromThem: target.pendingProposalFromThem,
            ...(Array.isArray(item.input.delayedPrivateResidue) ? { delayedPrivateResidue: item.input.delayedPrivateResidue } : {}),
            recipient: {
              partyId: target.partyId,
              recipientKind: target.recipientKind,
              displayName: target.displayName,
              relationKind: target.relationKind,
              relationshipFacts: target.relationshipFacts ?? [],
            },
            privateContactIntent: { reason: replayedDecision.reason },
          };
          const msgRes = await invokeCached({
            prompt: messagePrompt,
            input: msgInput,
            responseSchema: MESSAGE_SCHEMA,
            tag: `msg_s${sample}_${idx}`,
          });
          message = msgRes.output;
          const matchingProp = worldAudit.proposals.find(
            (p) => p.partnerThreadId === item.threadId && p.proposerThreadId === target.partyId,
          );
          if (matchingProp) {
            const earliest = earliestMeetingAt({
              livedNowStore: lived,
              threadIds: [item.threadId],
              at,
            });
            agreementKeepable = Date.parse(matchingProp.startsAt) >= Date.parse(earliest);
          }
        }
        completed += 1;
        progress.update(`Replayed ${completed}/${jobs.length} decisions`);
        return {
          threadName: threadShort,
          proposerName: proposerShort,
          placeName: proposer.pendingProposalFromThem.placeName,
          originalDecision: item.originalOutput?.decision ?? null,
          replayedDecision,
          toProposer,
          message,
          agreementKeepable,
        };
      } catch (error) {
        completed += 1;
        return {
          threadName: threadShort,
          proposerName: proposerShort,
          placeName: proposer.pendingProposalFromThem.placeName,
          originalDecision: item.originalOutput?.decision ?? null,
          replayedDecision: null,
          toProposer: false,
          message: null,
          agreementKeepable: false,
          error: String(error?.message ?? error),
        };
      }
    });
    progress.done();
    const text = formatProbeReport({
      runDir: runArg,
      worldAudit,
      replays,
      decisionVersion: decisionPrompt.version,
      messageVersion: messagePrompt.version,
    });
    console.log(text);
    const outFile = join(outDir, `probe-${Date.now()}.txt`);
    await writeFile(outFile, `${text}\n`);
    console.log(`\nSaved probe report: ${outFile.replace(`${ROOT}/`, "")}`);
  } finally {
    progress.done();
    experience.close?.();
    lived.close?.();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`proposal-reply-probe: ${error?.message ?? error}\n`);
    process.exitCode = 1;
  });
}
