import assert from "node:assert/strict";
import test from "node:test";
import { auditCapturedRun, formatChainAuditLines } from "./world-run-readout.mjs";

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
              "Discovering something new has lit you up.",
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
        input: { glance: [{ kind: "person", name: "Hassan" }], body: [] },
        output: { focus: 0 },
      },
    });
  }

  const audit = auditCapturedRun(captures, { modelCalls });
  const classes = new Set(audit.findings.map((f) => `${f.link}:${f.classification}`));
  assert.ok(classes.has("Stimulus:Starved"), "must flag nothing_new stimulus starvation");
  assert.ok(classes.has("Body range:Inert"), "must flag dead social_energy ceiling");
  assert.ok(classes.has("Interoception:Flooded"), "must flag >5 Body lines flooding");
  assert.ok(classes.has("Interoception:Contradiction"), "must flag positive novelty firing on nothing_new");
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
