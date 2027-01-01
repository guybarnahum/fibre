import assert from "node:assert/strict";
import test from "node:test";
import { auditCapturedRun, extractWorldFailures, formatChainAuditLines } from "./world-run-readout.mjs";

const bareHex = (n) => `${String(n).padStart(40, "a")}`;

test("world:readout chain audit measures opaque IDs on standInsFor(input).input and flags dead ceilings, warm flooding, collapse, and zero-lift coupling", () => {
  const captures = [];
  const modelCalls = [];
  for (let i = 0; i < 24; i += 1) {
    modelCalls.push({
      event: "model-call",
      prompt: "social.live-turn@13",
      inputTokens: 3200,
      cachedInputTokens: 1200,
    });
    const tired = i < 18;
    const action = tired ? (i % 5 === 0 ? "SILENT" : "SAY: Yes, that seems right.") : (i % 2 === 0 ? "SILENT" : "SAY: Let us check.");
    captures.push({
      event: "model-capture",
      prompt: "social.live-turn@13",
      capture: {
        input: {
          developedSelfEvidence: "x".repeat(2600),
          liveInteraction: {
            body: [
              ...(tired ? ["Talking has begun to tire you a little."] : []),
              "Life out in the world has lit you up lately.",
              "Something has lifted you; you want to tell someone about it.",
              "You feel at ease with your place among these people.",
              "People value you more than you expected.",
              "Things have been going well for you lately.",
              "Getting deeper into something you know is deeply satisfying right now.",
            ],
          },
        },
        output: { text: `nothing_new credited ${action}` },
      },
    });
    captures.push({
      event: "model-capture",
      prompt: "contact.decision@4",
      capture: {
        input: {
          // Standard prefix_hex IDs are translated by standInsFor; bare unprefixed hex leaks through and must flag.
          translatedRef: `story_${bareHex(i)}`,
          leakedBareHex: [bareHex(i + 1), bareHex(i + 2), bareHex(i + 3)],
        },
        output: { act: "wait" },
      },
    });
    captures.push({
      event: "model-capture",
      prompt: "body.interoception@2",
      capture: {
        input: {
          interoception: {
            drives: [
              { family: "social_energy", targetRef: "self:social-energy", pressure: 0.25, attained: false },
              { family: "standing", targetRef: "self:standing", pressure: 0.0, attained: true },
            ],
          },
          // ASKED_IN_FULL by design (ba0f7b4): full hex refs on body.interoception must not emit a RED Bloated alert.
          fullRefs: [`story_${bareHex(i)}`, `mem_${bareHex(i + 1)}`, `evt_${bareHex(i + 2)}`],
        },
        output: { states: [] },
      },
    });
    captures.push({
      event: "model-capture",
      prompt: "encounter.glance@8",
      capture: {
        input: { glance: [{ kind: "person", name: "Yared" }], body: [] },
        output: { focus: 0 },
      },
    });
  }

  const livedExperiences = Array.from({ length: 12 }, (_, i) => ({
    occurredAt: `2026-12-22T${String(9 + Math.floor(i / 2)).padStart(2, "0")}:00:00.000Z`,
    feltIntensity: 0.12,
  }));
  const audit = auditCapturedRun(captures, { modelCalls, livedExperiences });
  const classes = new Set(audit.findings.map((f) => `${f.link}:${f.classification}`));
  assert.ok(classes.has("Stimulus:Starved"), "must flag flat low-intensity stimulus starvation");
  assert.ok(classes.has("Body range:Inert"), "must flag dead social_energy ceiling");
  assert.ok(classes.has("Interoception:Flooded"), "must flag >5 Body lines flooding");
  assert.ok(classes.has("Interoception:Contradiction"), "must flag positive lift firing while felt intensity is flat");
  assert.ok(classes.has("Prompt S/N:Bloated"), "must flag un-substituted bare hex and self-evidence bloat");
  assert.ok(
    !audit.findings.some((f) => f.link === "Prompt S/N" && f.message.includes("body.interoception")),
    "ASKED_IN_FULL jobs must not emit false-positive RED opaque-ID alerts",
  );
  assert.ok(audit.promptJobs.find((j) => j.job === "body.interoception")?.askedInFull === true);
  assert.ok(classes.has("Decisions:Collapsed"), "must flag 0% held_ground and 0% null glance");
  assert.ok(classes.has("Felt->Action:Context-only"), "must flag tiredness failing to raise silence");
  assert.match(formatChainAuditLines(audit).join("\n"), /^Chain audit:/u);
});

test("world:readout chain audit emits zero RED weak links when stand-ins clear prefixed hex IDs, drives reach high band, and tiredness lifts silence", () => {
  const captures = [];
  for (let i = 0; i < 24; i += 1) {
    const tired = i < 16;
    const silent = tired ? i % 4 !== 0 : i % 6 === 0;
    const regard = i % 5 === 0 ? "held_ground" : "ordinary";
    const novelty = i % 2 === 0 ? "new" : "some_new";
    captures.push({
      event: "model-capture",
      prompt: "social.live-turn@14",
      capture: {
        input: {
          threadId: `thr_${bareHex(i)}`,
          self: "Concise identity note.",
          scene: "Busy cafe conversation.",
          liveInteraction: {
            body: tired
              ? ["You are worn out by talk.", "Time alone would restore you."]
              : ["You are curious about what they know."],
          },
        },
        output: { text: `${novelty} ${regard} ${silent ? "SILENT" : "SAY: I see it differently."}` },
      },
    });
    captures.push({
      event: "model-capture",
      prompt: "body.interoception@2",
      capture: {
        input: {
          refs: [`story_${bareHex(i)}`, `mem_${bareHex(i + 1)}`, `venue_${bareHex(i + 2)}`],
          interoception: {
            drives: [
              { family: "social_energy", targetRef: "self:social-energy", pressure: tired ? 0.78 : 0.12, attained: false },
            ],
          },
        },
        output: { states: [] },
      },
    });
    captures.push({
      event: "model-capture",
      prompt: "encounter.glance@8",
      capture: {
        input: { glance: [{ kind: "book", title: `Article ${i}` }], body: [] },
        output: { focus: i % 4 === 0 ? null : 0 },
      },
    });
  }

  const audit = auditCapturedRun(captures);
  assert.equal(audit.redCount, 0, `expected zero RED findings, got: ${JSON.stringify(audit.findings)}`);
  assert.ok(audit.coupling[0].liftPp > 30, "tiredness must show positive silence lift");
});

test("world:readout chain audit (Article XIV): moving familiar nothing_new talks are neither Starved nor a Contradiction", () => {
  const captures = [];
  for (let i = 0; i < 24; i += 1) {
    const tired = i < 16;
    const silent = tired ? i % 4 !== 0 : i % 6 === 0;
    const regard = i % 4 === 0 ? "held_ground" : "credited";
    captures.push({
      event: "model-capture",
      prompt: "social.live-turn@19",
      capture: {
        input: {
          threadId: `thr_${bareHex(i)}`,
          self: "Concise identity note.",
          scene: "Familiar talk at a neighbour's café.",
          liveInteraction: {
            body: tired
              ? ["You are worn out by talk.", "Something has lifted you; you want to tell someone about it."]
              : ["Something has lifted you; you want to tell someone about it."],
          },
        },
        output: { text: `nothing_new ${regard} ${silent ? "SILENT" : "SAY: That stays with me."}` },
      },
    });
  }
  const movingExperiences = Array.from({ length: 10 }, (_, i) => ({
    occurredAt: `2026-12-22T${String(10 + i).padStart(2, "0")}:00:00.000Z`,
    feltIntensity: i % 2 === 0 ? 0.68 : 0.45,
  }));

  const audit = auditCapturedRun(captures, { livedExperiences: movingExperiences });
  assert.equal(audit.livedCatch.meanIntensity, 0.57);
  assert.equal(audit.livedCatch.movedPct, 100);
  assert.equal(audit.findings.some((f) => f.classification === "Starved"), false,
    "moving familiar talks must not be flagged Starved solely for nothing_new");
  assert.equal(audit.findings.some((f) => f.classification === "Contradiction"), false,
    "positive lift during moving familiar talks must not be flagged Contradiction");
  assert.match(formatChainAuditLines(audit)[0], /mean felt 0\.57 \(100% >= 0\.35\)/u);
});

test("world:readout parses 3-word social.live-turn v21+ headers (reading regard moment ACTION) for held_ground, PROPOSE, AGREE, and moments", () => {
  const captures = [];
  for (let i = 0; i < 20; i += 1) {
    const line = i === 0
      ? "some_new held_ground moved PROPOSE: Let us meet at Tomoca tomorrow at ten."
      : i === 1
        ? "some_new credited comforted AGREE: Ten at Tomoca works well."
        : "nothing_new ordinary none SAY: That makes sense.";
    captures.push({
      event: "model-capture",
      prompt: "social.live-turn@22",
      capture: {
        input: { liveInteraction: { body: ["Time with them has lately been good for you."] } },
        output: { text: line },
      },
    });
  }
  const audit = auditCapturedRun(captures);
  assert.equal(audit.liveActions.PROPOSE, 1, "3-word v21+ PROPOSE header must be parsed");
  assert.equal(audit.liveActions.AGREE, 1, "3-word v21+ AGREE header must be parsed");
  assert.equal(audit.liveMoments.moved, 1);
  assert.equal(audit.liveMoments.comforted, 1);
  assert.ok(
    !audit.findings.some((f) => f.link === "Decisions" && f.classification === "Collapsed"),
    "1/20 (5%) held_ground on 3-word header must clear the collapsed-decisions gate",
  );

  // Also verify message proposals & agreements are counted alongside live-talk PROPOSE/AGREE (split live/message).
  const msgCaptures = [
    ...Array.from({ length: 20 }, () => ({
      event: "model-capture",
      prompt: "social.live-turn@25",
      capture: {
        input: { liveInteraction: { body: ["Time with them has lately been good for you."] } },
        output: { text: "nothing_new ordinary none SAY: Good to see you." },
      },
    })),
    { event: "model-capture", prompt: "contact.message@4", capture: { input: {}, output: { messageText: "Meet at Unity Park?", meetingIntent: "propose" } } },
    { event: "model-capture", prompt: "contact.message@4", capture: { input: {}, output: { messageText: "Yes, Sunday at 11.", meetingIntent: "agree" } } },
  ];
  const msgAudit = auditCapturedRun(msgCaptures);
  assert.equal(msgAudit.messageProposals, 1);
  assert.equal(msgAudit.messageAgreements, 1);
  const decFinding = msgAudit.findings.find((f) => f.link === "Decisions");
  assert.match(decFinding?.message ?? "", /PROPOSE=1 \(live=0, message=1\) AGREE=1 \(live=0, message=1\)/u);
});

test("auditCapturedRun surfaces World failures, blocked boundaries, and -0 field paths", () => {
  const events = [
    JSON.stringify({ event: "lived-boundary-failed", threadId: "thr_a", attempts: 3, blocked: true, message: "personal plan interoception.drives[2].progressError must be a finite number (got -0)" }),
    JSON.stringify({ event: "world-reconciliation-failed", kind: "world_social_opportunity", message: "Interior Cognition concern.externalContext.interoception.drives[3].progressError must be a finite number (got -0)" }),
    JSON.stringify({ event: "model-call", prompt: "social.live-turn@25" }),
  ];
  const worldFailures = extractWorldFailures(events);
  assert.equal(worldFailures.length, 2);

  const audit = auditCapturedRun([
    {
      event: "model-capture",
      prompt: "lived.flight-plan@1",
      capture: { input: { interoception: { drives: [{ progressError: -0 }] } }, output: {} },
    },
  ], { worldFailures });
  const finding = audit.findings.find((f) => f.link === "World failures");
  assert.ok(finding, "must emit a RED World failures finding");
  assert.equal(finding.severity, "RED");
  assert.match(finding.message, /1 reconciliation, 1 boundary \(1 blocked\)/u);
  assert.match(finding.message, /lived\.flight-plan\.interoception\.drives\[0\]\.progressError/u);
  assert.match(finding.message, /personal plan interoception\.drives\[2\]\.progressError/u);
});
