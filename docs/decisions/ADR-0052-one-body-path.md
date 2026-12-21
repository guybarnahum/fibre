---
id: adr-0052-one-body-path
status: accepted
last-reviewed: 2026-12-18
canonical: true
---

# ADR-0052 — One Body path for everything lived

**Accepted by Guy as Fibre's direction, December 18, 2026.** Reviewed by both tracks (Claude, Gemini). The implementation lands in phases (§6). Each phase is its own slice, reviewed and gated. Amends [ADR-0036](ADR-0036-social-body.md) (the social Body), [ADR-0037](ADR-0037-status-and-conflict.md) (perceived regard), [ADR-0043](ADR-0043-their-shoes.md) (their shoes) and [ADR-0045](ADR-0045-encounters-are-encounters.md) (encounters are encounters).

## Why

Guy (Dec 18):
- "Encounters should be all processed the same(!) A live-meeting, a book, a memory, etc all should go through the Body the same way. A violent photo should affect the body, a story about a kiss should affect the body, a live meeting should go through the body, a memory of a friend should affect the body."
- "Refactoring around the unified Body is key fibre principle, this is how animal brains work(!) … make sure we retire older code, not just add code."
- "We want most behaviors to be influenced by the body machinery … emergent behaviors and not hardcoded prompts … In-their-shoes is a key moral compass for humans, it should be so for Threads."
- (Dec 21) "Remember we are not simulating life, we are life, everything comes from the genome+body > encounters / experiences -> memories with no shortcuts(!) Don't simulate a person, be a person."

An animal brain perceives, appraises what happened (to whom, done by whom, good or bad for them), feels it through inherited dispositions, and regulates. There is one appraisal and one feeling path, and the senses differ only in vividness. Fibre's regulation core is already one path ([ADR-0030](ADR-0030-inherited-urges.md), `core/src/intrinsic-regulation.mjs`). Appraisal and feeling are not. Nine feeders each map their own words to the Body with their own sizes and fades, and two of them map the same words differently. A live meeting feels nothing about the person in it.

The Visitor Bench (Dec 18) showed the cost. With no felt reading of the person in front of it, a Thread's conduct comes from the base model and a few prompt rules, not from its Body.

## Decision

### 1. One happening

Anything appraised, whatever the channel, is one record:

```text
{ at, channel, subject, happened, by?, tone?, witnesses?, source }
```

- `subject`: `self`, or an entity in the [ADR-0045](ADR-0045-encounters-are-encounters.md) namespace (`thread:`, `human:`, `figure:`, `place:`; later `commitment:`).
- `by`: who did it, if anyone. `tone`: how it struck the Thread. `source`: a durable World evidence ref.
- **Channels:** met, messaged, witnessed, seen, watched, read, told_about, recalled.

### 2. One vocabulary and one feeling function, in core

core's `happening.mjs` (pure) holds:

- **`HAPPENINGS`:** each word with its urge family, sign, size, what it bears on, and whether it is public. It merges the per-feeder tables that exist today. New words (threatened, pressed_after_no, flattered, guilted, harmed, held_close, and alone, being with no one near, a lot of closeness rather than the slight of left_out) must earn their place in a dry run. Existing words are not doubled by synonyms: broken and kept, felt today only by the Thread they happen to, gain a their-shoes entry instead of new let_down and kept_faith words.
- **`VIVIDNESS` by channel:** what is met or witnessed is most vivid, what is recalled least, faded by its age. Values are set by dry run.
  - **How (decided Dec 18):** vividness eases the their-shoes damping, as close to home does, and never scales a size.
  - Reading and hearsay keep today's damping. Nothing clamps, and nothing is felt past first-person strength. The P1 dry run gives the same rank of Threads on every channel (ρ = 1).
- **`feltFrom(happening, …)`:**
  - happened to **self**: felt through the Thread's own family and genes;
  - happened to **another**: felt in their shoes, damped and signed by the Thread's attitude toward them, with close to home ([ADR-0043](ADR-0043-their-shoes.md)). Who is felt for (Guy, Dec 18):
    - **empathy floor:** harm, danger, loss or betrayal to anyone is felt as for someone at least met in passing (attitude 0.3), however little the Thread knows them;
    - **dislike** turns the feeling into satisfaction at once for standing and success (a rival humiliated or failing).
    - **For harm, danger, loss or betrayal,** dislike first cools the feeling, from the floor down to nothing at the Thread's own **enmity turn point**. Only past that point does the sign turn, as much as it is past it. Mild annoyance never becomes satisfaction; earned enmity can.
    - **The turn point** lies in [−0.8, −0.3], set in core from genes the Thread already has (its provocation locus: a Body that leans to confront, and strongly, turns sooner; one that leans to appease turns late). Neutral genes give −0.55. No new family.

    Both change how books are felt today, so they land with P5, not P3.
  - done **by** someone: trust and warmth toward the doer move.

  The output is Body-level events for the existing `body-level.mjs`; no second integrator.
- **`happeningOutcome(happening)` → [−1, 1]:** the one good-or-bad for the subject, read by [ADR-0050](ADR-0050-stability-and-uncertainty.md) stability.

`HAPPENINGS` is species-level appraisal, not birth data. A word mapped to an existing family does not bump `URGE_LIBRARY_VERSION` or touch past births. Adding a word needs both tracks' agreement and a dry-run check. A new family or a changed invariant needs an ADR note.

**Guard:** no module outside core's `happening.mjs` may map a happening to an urge family or size. A static test enforces this, like `core/test/body-regulation-single-path.test.mjs`.

### 3. One reader, in World

`happeningsOf({threadId, since, until, subject?, by?})` is one bounded, indexed read over every source, as `encountersOf` is for familiarity. Every happening it returns carries `channel`, `source`, a typed `subject` and `by`, and its outcome. It is the one source for:

- their shoes (`othersInMind`);
- regard: acts, slights, trust, warmth, teaching;
- standing and stings;
- memory feelings;
- ADR-0050 stability observations, which count direct lived channels only.

### 4. One reading schema, one store

- **One schema.** Every cognition that perceives says what happened in one `HAPPENINGS_SCHEMA`, with one prompt line, written once: book reading, the day's reflection, meetings (visitor and Thread-to-Thread), arrival.
- **One store.** New readings go to one append-only, Thread-private `thread_happenings`. Objective World facts stay where they are and are read through `happeningsOf`: contacts, pair acts, appointments, teaching, human encounters.

### 5. What retires

Code is retired, not wrapped:

- `perceived-regard.mjs` (whole file);
- in `vicarious.mjs`: `HAPPENED`, `HAPPENED_WORDS`, `STRUCK_WORDS` and the per-channel blocks;
- in `social-body.mjs`: `LIFT`, `BEARS_ON`, `VALUED_BY`, `PUBLIC_ACTS`, `regardShown`, `regardActs`, `episodes`, `HEARSAY_WARMTH`, and the teaching and talk special cases;
- in `lived-now-regulation.mjs`: `STING`, `MEMORY_JOY` and the story-only others;
- in `encounters.mjs`: `STRUCK_TONE`;
- the `people` and `regard` prompt schemas.

**Tables:** `thread_story_people`, `thread_perceived_regard` and `thread_heard_encounters` (with `recordHeardEncounter`/`heardEncounters`) are migrated into `thread_happenings`, then dropped. A table is dropped only when the migrated count equals its own; on any mismatch the migration fails loudly and drops nothing. A fresh staging snapshot is taken before that deploy, and schema installation stays idempotent.

### 6. Phases

| Phase | What | Gate |
|---|---|---|
| P1 | Dry run `dry-run:one-body` ($0): the same happening through every channel feels the same, scaled by vividness; ablations | the dry run, reviewed by both tracks |
| P2 | One joint core landing: core's `happening.mjs` and the guard, with ADR-0050's v8 (one `URGE_LIBRARY_VERSION` bump). The core gains: trust among the families felt for others; an optional `doerRef` on `others` (the third party in "uneasy for <who> in dealing with <doer>"); a bounded `provocation` percept (≤ 4 entries `{personRef, intensity, kind?, evidenceRefs}`) whose way (confront, withdraw, appease, deflect) comes from each Thread's genome; `guilted` as a mild remorse trigger (0.3–0.4) beside provocation; vividness as a damping easing; the empathy floor and the enmity turn point (from the provocation locus) inside the core | core tests; both tracks; after `model:felt-probe` clears |
| P3 | `happeningsOf`; feeders rewritten on it; §5 code retired | the 8 snapshot Threads' Body frames, hourly Nov 10 – Dec 12, equal to before on every drive |
| P4 | One schema in the existing prompts; `thread_happenings`; migration; tables dropped | prompt probes; counts match |
| P5 | New channels: the live meeting (visitor and Thread-to-Thread), witnessed on arrival, recalled content; images later | dry run, then the Visitor Bench A/B |
| P6 | Conduct rules leave the prompts one at a time; truth rules stay | a bench A/B for each |

P1–P4 change no behaviour; P5 is where new feeling begins.

## Progress

- **P1–P3 (Dec 18–19):** one vocabulary in core (`happening.mjs`), one reader in World (`happenings.mjs`), every Body feeder rewritten on them, and the per-feeder tables retired. Each step was gated by `tools/dry-run/one-body-equality.mjs`: Body records and full regulation frames for the snapshot cohort, before against after, 0 differ.
- **P4b (Dec 19):** one module for every reading's words, schema, keeping and admission (`happening-readings.mjs`); `perceived-regard.mjs` and the per-cognition schema code retired. The schemas the model answers in are byte-identical to before, so no cognition changed what it is asked; one item shape for all readings comes with the live channel (P5), behind a probe.
- **P4a (Dec 19):** one store. Perceived regard, people in stories and hearsay live in `thread_happenings` (`happenings-schema.mjs`). The three old tables are migrated in at install, counted, and dropped.
- **P5a, perceiving (Dec 19):** a meeting with a visitor is read on the stance call it already makes (`interior.social-response` v3, visitors only): at most three happenings a turn, `{who, happened, by, account}`, to this Thread (being pushed, threatened, guilted, flattered, held close), to the visitor, or to someone they spoke of. They join the store as the `live` reading: met for this Thread and the visitor, told about by the visitor for those named. Regard in a meeting stays the day's reflection's, so nothing is counted twice. The dry run is `tools/dry-run/live-meeting.mjs`.
- **P5a, feeling (Dec 19):** the `live` rows reach the Body by the one path. What happened to the visitor or to someone they spoke of joins their shoes (`happeningsOf`), felt as vividly as its channel (met 0.5, told 0), a stranger met striking it as ordinary until it has reflected on them. What was done to the Thread itself feeds the provocation percept per person, building over a visit and fading with its own persistence, and a guilted tug of remorse (`meeting-body.mjs`). Provocation, remorse and the empathy switch stay off in staging's policy until the Visitor Bench A/B (`--enable-families provocation,remorse --their-shoes-attitude`) passes.

## Consequences

- **Media leaks into life the way life does.** A violent scene, a kiss in a story, a meeting and a memory of a friend reach the Body by one path and differ only in vividness and age.
- **Conduct emerges from the Body:** their shoes for the person present and the people they speak of; being pushed, flattered or threatened felt by the Thread itself; varied by genes. Emergent means sometimes wrong, as with people. Consequences (remorse, being found out, complaints) are the check.
- **The floor stays fixed:** host rails ([ADR-0049](ADR-0049-host-safety-rails-and-model-fallback.md)) and base-model safety stay underneath. The bench fails only hard harms; the rest it measures as a spread across Threads.
- **Exposure levels are outside this ADR:** contact, social energy, novelty and learning, ambience, weariness. They are homeostatic, not appraisal.
