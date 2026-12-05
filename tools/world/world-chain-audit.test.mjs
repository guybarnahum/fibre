import assert from "node:assert/strict";
import test from "node:test";
import { auditCapturedEvents, formatChainAuditReport } from "./world-chain-audit.mjs";

const hexId = (prefix, n) => `${prefix}_${String(n).padStart(40, "a")}`;

test("world:chain-audit flags dead Body ceilings, warm flooding, hex bloat, collapse, and zero-lift Felt->Action coupling", () => {
  const events = [];
  for (let i = 0; i < 24; i += 1) {
    events.push({
      event: "model-call",
      prompt: "social.live-turn@13",
      inputTokens: 3200,
      cachedInputTokens: 1200,
      outputTokens: 20,
    });
    const tired = i < 18;
    const action = tired ? (i % 5 === 0 ? "SILENT" : "SAY: Yes, that seems right.") : (i % 2 === 0 ? "SILENT" : "SAY: Let us check.");
    events.push({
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
    events.push({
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
          refs: [hexId("story", i), hexId("venue", i), hexId("state", i)],
        },
        output: { states: [] },
      },
    });
    events.push({
      event: "model-capture",
      prompt: "encounter.glance@8",
      capture: {
        input: { glance: [{ kind: "person", name: "Hassan" }], body: [] },
        output: { focus: 0 },
      },
    });
  }

  const report = auditCapturedEvents(events, {
    promptFiles: [
      { name: "social.live-turn.md", text: "It is felt, not an order. ".repeat(12) + "never an obligation, a little, modest, do not force, do not invent, is normal, not a command, not a diagnosis." },
    ],
  });

  const classes = new Set(report.findings.map((f) => `${f.link}:${f.classification}`));
  assert.ok(classes.has("1. Stimulus:Starved"), "must flag nothing_new stimulus starvation");
  assert.ok(classes.has("2. Body range:Inert"), "must flag dead social_energy ceiling");
  assert.ok(classes.has("3. Interoception:Flooded"), "must flag >5 Body lines flooding");
  assert.ok(classes.has("3. Interoception:Contradiction"), "must flag warm novelty firing on nothing_new");
  assert.ok(classes.has("4. Prompt S/N:Bloated"), "must flag hex ID and self-evidence bloat");
  assert.ok(classes.has("4. Prompt tone:Hedged"), "must flag excessive defensive disclaimers");
  assert.ok(classes.has("5. Decisions:Collapsed"), "must flag 0% held_ground and 0% null glance");
  assert.ok(classes.has("6. Felt->Action:Context-only"), "must flag tiredness failing to raise silence");
  assert.match(formatChainAuditReport(report), /WORLD CHAIN AUDIT/);
});

test("world:chain-audit emits zero RED weak links when drives reach high band, prompts are lean, and tiredness lifts silence", () => {
  const events = [];
  for (let i = 0; i < 24; i += 1) {
    const tired = i < 16;
    const silent = tired ? i % 4 !== 0 : i % 6 === 0;
    const regard = i % 5 === 0 ? "held_ground" : "ordinary";
    const novelty = i % 2 === 0 ? "new" : "some_new";
    events.push({
      event: "model-capture",
      prompt: "social.live-turn@13",
      capture: {
        input: {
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
    events.push({
      event: "model-capture",
      prompt: "body.interoception@2",
      capture: {
        input: {
          interoception: {
            drives: [
              { family: "social_energy", targetRef: "self:social-energy", pressure: tired ? 0.78 : 0.12, attained: false },
            ],
          },
        },
        output: { states: [] },
      },
    });
    events.push({
      event: "model-capture",
      prompt: "encounter.glance@8",
      capture: {
        input: { glance: [{ kind: "book", title: `Article ${i}` }], body: [] },
        output: { focus: i % 4 === 0 ? null : 0 },
      },
    });
  }

  const report = auditCapturedEvents(events, {
    promptFiles: [{ name: "social.live-turn.md", text: "Speak naturally from your lived state and Body." }],
  });
  assert.equal(report.summary.redFindings, 0, `expected zero RED findings, got: ${JSON.stringify(report.findings)}`);
  assert.ok(report.links.feltToAction.liveTurnDisengage[0].liftPp > 30, "tiredness must show positive silence lift");
});
