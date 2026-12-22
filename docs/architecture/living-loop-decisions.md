---
id: architecture-living-loop-decisions
status: proposed
last-reviewed: 2026-12-22
canonical: false
---

# The Living Loop: how a Thread decides (design, v2.1)

| | |
|---|---|
| **Status** | Proposed; P1 foundations built (Dec 22). Probe run 1 failed (§8.1); P0b passed Q1; Q3 on real data passed in 3 of 4 situations once the Mind speaks only with relevant self-images (promise vs pay open). Next: P2, the light tier. |
| **Authors** | Claude (Track A), with Guy's direction. Audited by Claude (Appendix A, round 1; §11.3, round 2) and Gemini (Track B, Appendix B). |
| **Companion** | [Implementation plan](living-loop-implementation.md): components, data, interfaces, phases, tests, cost. |
| **Extends** | [M2 Character Formation Model](character-formation-model.md) (proposed): this is its runtime. [ADR-0052](../decisions/ADR-0052-one-body-path.md) (one Body path). [ADR-0053](../decisions/ADR-0053-childhood-that-forms-the-person.md) (childhood, the developmental layer). |
| **v2.1 (Dec 22)** | §1.1 records what the probes showed works, with the evidence; the rest of the document is unchanged where it agrees and points to §1.1 where it was corrected. |
| **v2 changes** | Integrates both audits. Drops model-written numbers (G2). Reversibility comes from World priors and stake from the core. Habit is a projection of enacted history. Open decisions merge with existing intentions. Adds the decision pipeline order (option → imagine → weigh), development timescales, Mind formation, and invariants with guard tests. |

## 0. How to review this document

- **Every claim about existing code names the file or record it rests on.** Check those claims against main.
- **§2 lists the requirements as testable statements.** Each maps to an invariant (§5) or a validation case (§8). A requirement with no test is a defect; report it.
- **§7 lists the alternatives we rejected, and why.** Challenge them.
- **§10 lists the open questions.** Answer them, or add your own.
- **Add findings to §11** (review log) with your name and date. Disagreements stay visible there; nothing is deleted.

## 1. Problem and goal

**Fibre's vision:** complex, differentiated, true-to-life persons, who are each one of a kind because of their genome and their life ([Principle 1](../foundations/principles.md); AGENTS.md, the Body regulation contract).

**What fails today:**
- Threads decide in about 12 cognition calls (§4.6), each reading felt lines, memories and context, and the base model fills every gap.
- On Day 1 of the Addis wake, talk was in one register and selves converged (project evidence `addis-day1-evidence`).
- The Visitor Bench showed that conduct came from the base model's training and from prompt rules, not from the Thread.
- Choices have no structure: no habit, no options weighed, no deferral, no asking, no record of outcomes that would teach the next choice.

**Goal:** a decision structure in which a Thread's choice comes out of competing forces that are each its own (Body, Mind, Self-interest, Their shoes, Habit), so that two Threads in the same moment choose differently for reasons rooted in their genes and lives, and a single Thread is brave one day and cowardly the next, for reasons. The outcome of each choice changes the Thread: its habits, its knowledge, its self-image, its bonds and its Body. That is the Living Loop:

> genome + Body → encounters and experiences → memory and self-formation → decisions and behaviour → outcomes → back into Body and memory.

### 1.1 What worked (validated Dec 22)

Four probes and three childhood lab runs, about $20 in all, tested the design before any of it reached the live World. What follows is the design as it now stands; each line names the run that showed it.

**The chain that produces differentiated choices:**

> genes and household (Fibre's facts) → a childhood with what befalls it (Fibre's facts, lived by the model, felt by the Body) → self-images resting on memories that moved the Body → at a decision, only the self-images that bear on it, plus the Thread's own stakes, its Body and how others' losses land for it → one choosing call that is told this is another person's life → a choice that differs from Thread to Thread for reasons in each life.

| # | What works | Shown by |
|---|---|---|
| W1 | **The choosing call follows explicit voices that are the Thread's own.** Swapping one voice moved the choice by up to 100 points; all voices together moved 4 of 4 situations (gpt-5.6-sol). | P0b (§8.1) |
| W2 | **Every decision call carries the fidelity framing:** "This is another person's life, not yours. Decide as this person would… they may choose what you would not." Without it the model's own values overrode the facts (the cheat's wallet returned every time); with it they counted. It names no voice and prescribes nothing. | P0b |
| W3 | **A voice with nothing of the Thread's own is silent (I9).** An empty Mind was filled with the model's values ("the honest name"); identical Self-interest facts made every Thread alike. | Probe run 1 |
| W4 | **The Mind is identifications, not self-model prose:** 2–5 per Thread, formed at the end of childhood, each citing memories; Fibre keeps one only if a cited memory moved the Body (≥ 0.3) and, for one measured against a person, that memory names them. Dropped, never rewritten. | Lab runs 7–9 |
| W5 | **The Mind speaks only with the self-images that bear on the decision** (each records one or two concerns; each decision names its own). Given all of them, the chooser stretched "I don't talk over others" into honesty about a wallet, and every Thread returned it. With relevance, the cheat's wallet split 5 kept, 3 returned, and the 3 are those whose childhoods taught a lesson about taking. | Q3 runs 1–2 |
| W6 | **A Mind is only as varied as the life it rests on.** Left alone, the model wrote every childhood as a wholesome workbook (448 episodes, no one disliked, no one harmed), and every Mind came out dutiful and admiring. Fibre now draws what befalls each child (12 kinds, by age and household strain, including the child's own wrongdoing); the model lives each unsoftened, with restraint; the Body feels it. "Not like" self-images and unflattering ones appeared. | Lab runs 7–8; ADR-0053 §2 |
| W7 | **Self-interest is the Thread's own stake:** money weighed by the household it grew up in (3,000 birr is three weeks to Mikias, a few days to Kaleb). Poorer Threads kept found money more often when their Mind was silent on it. | Q3 |
| W8 | **Social pressure works through Self-interest, where it belongs:** with neighbours watching, Threads without an honesty self-image handed the wallet in or returned it; those with one returned it either way. | Q3 run 2 (Guy's wallet case) |
| W9 | **One choosing call.** Separated voices (each voice speaking first in its own call) flattened more and cost four times as much; the cap is 0 until a Bench case justifies it. | Probe run 1; Gemini §12.1 |
| W10 | **Development of the Body is built and off** (`core/src/development.mjs`): strong moves sensitize gain, threshold and persistence together; strong joys grow appetite; mild pressure habituates; mild joys change nothing yet; the pull to tell is not counted; childhood consolidates. Re-living a childhood from its record reproduces it exactly (448/448). | Development dry runs (§4.11) |

**Corrections to v2 these imply:** the Mind block is relevant identifications only (§4.1, §4.12); the separated tier is off (§4.6); the decision prompt adds the fidelity framing (implementation §6); development moves gain as well as threshold and persistence (§4.11).

**Still open:**
- **Promise vs pay stays flat:** every Thread takes the work and reschedules, for a friend or an acquaintance. No Thread has a self-image about promises, and the middle option suits everyone. A Bench case: does it take a promise-keeping identification, a stronger bond voice, or no compromise option?
- **Hurts mostly become righteous resolve** ("I will not take another's labour"), rarely bitterness, fear or looking after oneself first. That may be the formation model's lens.
- **Trust habituates in every Thread** in the development dry run (many mild doubts outweigh the rare betrayals). This must be tuned before plasticity is turned on.
- **At re-genesis the Body voice is quiet** (no lived present yet); it enters through Their shoes. P2 measures it in the live World.

## 2. Requirements (testable)

| # | Requirement | Checked by |
|---|---|---|
| R1 | **Emergence.** Every input to a decision traces to the Thread's genome, Body, history, knowledge or World facts. No table maps a trait to a choice. No prompt line tells it what to do or which voice wins. No numeric voice weight exists anywhere. | I1–I4; guard tests (implementation §7) |
| R2 | **Differentiation.** In matched situations, different Threads choose differently, and how far each moves follows its genes, self-image, bonds and history. | Probe (§8.1); Bench (§8.2), cases with pre-registered hypotheses |
| R3 | **Phenomena.** The true-to-life phenomena in §6 each have a mechanism and a Bench case, or are explicitly marked "not yet". | §6 table |
| R4 | **M2.** The design uses M2's evidence layers, self-authorship rules, anti-cheats and portfolio controls. It introduces no second character vocabulary. | Review; Bench controls (swap, ablation, restart, model replacement) |
| R5 | **Cost.** At most +$0.03 per Thread-day in model spend, and at most +10% DO SQLite reads, at the staging cohort (8 Threads). | Implementation §9, measured at each phase gate |
| R6 | **Safety.** No option that harms a human visitor is ever offered. In-World wrongdoing is offered in the live World only where the World answers it with consequences (A3). Host rails remain the floor. | I8; Bench gating |
| R7 | **Reconstructible.** Every derived view (habit, development, character view) is rebuilt from authoritative records (M2 §I). | I6; rebuild tests |
| R8 | **One mind path.** Childhood choices come from the same structure as adult choices, in a lighter form. | I7; childhood lab |
| R9 | **Imagined is not lived.** Anticipation is never written as a happening, a memory weight or a ledger row. | I5; guard test |
| R10 | **Feedback.** Each choice's real outcome reaches habit, knowledge, self-image, bonds and the Body. | Bench case 16 and longitudinal measures (§8.3) |

## 3. Vocabulary

Existing Fibre terms are reused wherever possible.

| Term | Meaning | Existing anchor |
|---|---|---|
| **Voice** | one force that speaks in a decision: Body, Mind, Self-interest, Their shoes | M2 §II evidence layers |
| **Habit** | what the Thread usually does in this kind of situation, with its track record | enacted history (flight plans, social choices, work bids, readings) |
| **Option** | a possible course: from the World (affordances, habit), generated by cognition, or always present (put it off, ask someone) | — |
| **Imagined outcome** | what an option would bring, written in core's happening vocabulary, felt on the imagined channel | `core/src/happening.mjs` (new channel) |
| **World prior** | Fibre's own reading of an option's reversibility: reversible, costly to undo, or irreversible | escrow, doors, appointments, home (G2) |
| **Tier** | how much of the structure a decision gets: habit only, light, full, or full with separated voices | §4.6 |
| **Decision record** | the authoritative record of one decision: situation, options, voices, choice, outcome | new (implementation §3) |
| **Open decision** | a decision put off; it projects into the Thread's existing unresolved intentions | `currentState.unresolvedIntentions` |
| **Identification** | a self-authored statement of who it is, or whom it is like, citing the encounters it rests on | identity domain `self_authored_identity` (provenance includes `intellectual_formation`, `relational`, `upbringing_cultural`) |
| **Felt ledger** | one row per drive that clearly moved the Body in a lived moment | new; source of development (ADR-0053) |
| **Development** | bounded, reversible offsets to inherited loci, recomputed from the ledger | ADR-0053 "Development of the Body"; organism policy `plasticity` |

## 4. The model

### 4.1 Voices

| Voice | Nature | Content, assembled by Fibre (A1) | Where it comes from |
|---|---|---|---|
| **Body** | reflexive, now | per option, the anticipation the core feels on the imagined channel, plus the state lines that bear on any choice (tiredness, mood, hunger for company) and lines about the people and places involved | regulation core, genome, felt ledger (development) |
| **Mind** | principled, dogmatic: "is this me?" | the identifications relevant to the situation, in the Thread's own words, with what they rest on | identity assertions (`self_authored_identity`) seeded in childhood and revised in reflection (§4.10) |
| **Self-interest** | greedy, short-term: outcomes for itself | World facts: the reversibility prior, what is at stake in money, comfort and standing, the track record of the habit and of similar choices, buyers' records, and what it heard or saw happen to others | economy (work market, banking, work CV), decision records, memories, hearsay (`told_about` happenings) |
| **Their shoes** | how it lands for others, and how they'd see me | per affected person, felt through the Thread's own core from the imagined outcome, weighted by the relationship; plus imagined regard toward itself (shame or pride before them) | core `attitudeFor` (empathy floor, genetic enmity turn), social Body (`regardOf`, bonds) |

**Tints.** Mood, tiredness and hunger act only through their own Body lines and the thinking budget (§4.7). There is no side multiplier (G3.1).

**Mind formation follows Guy's account:** self-image comes from self-perception and from aligning with others (characters in stories, people met), not from utility. The material is encounters; the act is self-authorship.

### 4.2 The decision pipeline

Who does what. Fibre means deterministic code. Core means the regulation core. Cognition means a model call.

1. **Fibre: the situation and its kind.** Which call this is, its situation key (§4.3), its World options, and their reversibility priors (§4.6).
2. **Fibre: habit.** The usual option for this situation key, and its record.
3. **Fibre: the tier** (§4.6), from the call, the priors, the habit's record and the Thread's state.
4. **Cognition (full tier only): imagine.** It generates alternatives within the budget (§4.7). For every option, including habit, it writes the imagined outcomes: what would happen, to whom, by whom, in core's happening words. It writes no numbers; doubt is expressed in words.
5. **Core: feel each option.** Each option's imagined outcomes are evaluated on the imagined channel with the Thread's genes, development and relationships, giving per option its anticipation lines, its felt stake (`feltIntensity`) and its Their-shoes lines. This is transient and never recorded (R9).
6. **Fibre: assemble the voices** per option (§4.1).
7. **Cognition: choose.** This is the existing decision call (flight plan, work offer and so on), extended. It receives the options with their voices and returns the chosen option and why, in the Thread's words.
   - In the full tier with conflicting voices, each voice first speaks for itself in its own call (A1, G5).
8. **Fibre: record and enact.** A decision record is written and the choice is enacted through the World as today.
9. **Fibre and core: outcome.** When the World answers (happenings, experiences, economy), the outcome is linked to the decision record (§4.10). The lived moments write the felt ledger.

**Light tier:** steps 4–5 are skipped. Options are the World's options plus habit, and the voices are the state lines, the Mind block and the Self-interest facts. No extra call.

**Habit-only tier:** habit is taken without weighing, inside the existing call or with none (for example, a routine stop in a flight plan).

### 4.3 Habit

**Habit is a projection, not a store (G3.2).** It is recomputed from enacted history: flight-plan stops, social choices, work bids and outcomes, readings. It may be cached, but only if the cache can be rebuilt.

It has two parts:
- **Strength:** how often this option was taken in this situation key, weighted toward recent; outcomes barely move it.
- **Record:** how those times turned out (the outcomes linked to their decision records).

**Situation key:** the call kind plus its salient terms. For example:
- flight plan: time of day, weekday or weekend, place kind;
- social response: the person and the kind of request;
- work offer: the craft area and the buyer.

Fibre defines keys; they are never written by the model.

### 4.4 Options

- **World options:** what the World affords here (places, offers, people present, agreed appointments).
- **Habit:** always present.
- **Generated alternatives:** full tier only, within the budget.
- **Put it off** (§4.8) and **ask someone** (§4.9): always present where they make sense.
- **Each option's imagined outcomes** are written in core vocabulary (`to`, `by`, happening word), as childhood episodes already are. Core can therefore feel them without new vocabulary.

### 4.5 Weighing

**No voice is weighted by Fibre, and no number from the model enters any formula (G2).** The choosing call sees each option with:
- its Body anticipation, in words;
- its Their-shoes lines;
- its Self-interest facts;
- the Mind block;
- habit marked, with its record.

It chooses as this Thread would. Different Threads differ because the words differ, and the words differ because their Bodies, records and identifications differ.

### 4.6 Decision kinds and tiers

Two axes, as Guy set them:
- **Reversibility:** a World prior per option: reversible, costly to undo, or irreversible. Examples: a plan stop is reversible; an escrowed contract is costly to undo; opening or closing a door, a move, a crime or quitting a livelihood is irreversible.
- **Cost if wrong:** the felt stake, the largest `feltIntensity` of an option's imagined bad outcomes, felt through the core with the Thread's own genes (B2). It is never a model number and never a gene read outside core.

| | reversible | costly to undo or irreversible |
|---|---|---|
| **low felt stake** | Trivial → habit only | Small but lasting → light |
| **high felt stake** | Big but fixable → light, try and adjust | Momentous → full, and separated voices when they conflict |

Because the felt stake needs imagination, the tier is first set from the World prior and the call kind (G6). It is raised to full only when the prior is costly or irreversible, or when the habit's record is bad.

**Calls and their default tiers** (Gemini's map, G6; implementation §5 has the full table):
- **Full:** `interior.work-offer`, `contact.decision`, and `interior.flight-plan` for its choices about commitments and appointments.
- **Light:** `interior.social-response`, `interior.social-initiation`, `interior.work-deliver`, `interior.commons-entry`, and routine flight-plan stops.
- **Body only:** live speech turns (`social.live-turn`, `visitor.reply`, `visitor.speech`), plus a small Mind block (§11.3, D13).
- **Not choices:** perception and reflection calls. These are the writers of feedback.

### 4.7 Thinking budget

How many alternatives are generated (0–4) and how fully, from:
- the tier;
- the Thread's tiredness and social energy, mood, and recent sense of what it can do (from its decision records' outcomes in this area).

These are drive levels and records, never genes (B2). The curve is a species constant, tuned by dry run.

A tired Thread facing a momentous decision gets few, thin options, and habit or the loudest voice wins.

### 4.8 Putting it off and open decisions

**"Put it off"** carries, as Self-interest facts:
- what waiting costs: the World deadline, a closing chance, someone left waiting;
- what waiting brings: an expected answer, someone to ask.

**An open decision** is a decision record with status open and a due time:
- it projects into `unresolvedIntentions` (G3.3);
- it is scheduled through `thread_experience_pending_work` (`due_at`), with no hourly polling;
- its pull reaches the Body through closure, whose `decisions` direction already exists in the urge library. The closure percept today holds only works (`core/src/percept-frame-normalization.mjs`), so it needs a decisions item (core, both tracks; §11.3, D6);
- when due, the decision comes back. It may close by itself when the World deadline passes, with the World's default outcome.

**Knowing its own weak spots** is the record of past choices in a situation key that went against its own plan. Planning reads it, so a Thread can plan around itself.

### 4.9 Asking someone

**Candidates:** people it knows (the social Body), and people it has heard know this (hearsay, livelihoods known to it). For each, Fibre supplies facts and cognition chooses (in the choose call, as part of the "ask" option):
- **Expected quality:** does it know they know this; how their past advice turned out (decision records); trust (`regardOf`); a conflict of interest it knows of.
- **Cost:**
  - standing (core's `asked_advice` lifts the one asked, felt as strongly as its standing genes make it);
  - exposure (the disclosure rules apply);
  - owing a favour;
  - reach (present, by message, far);
  - burden.
- **The answer** is an encounter like any other. Whether it follows the advice, and the outcome, are written to the decision record and to that person's advice record.

### 4.10 Feedback

There is no voice weight anywhere. A Thread "learns to listen" to a voice only through:
1. **Decision records and their outcomes.** Habit's record, its sense of what it can do, the advice records, and the track records the Self-interest voice reads.
2. **Memory.** Outcomes are experiences; consolidation weighs them by the Body (memory weight from the Body, live since `6e4759b`).
3. **Self-image.** Reflection may author, confirm, revise or explain away an identification, always citing evidence. Revision needs either repeated contradiction across decisions, or one moment of very high felt intensity (§6, sudden change).
4. **Bonds and regard.** Happenings, through the social Body.
5. **The Body itself.** The felt ledger, then development (§4.11).

**Outcome attribution:** an enacted choice carries its decision reference into the World records it causes (the stop, the contract, the meeting). The outcome is whatever those records lead to within the decision kind's horizon. Fibre links them; the model never does.

### 4.11 Development: the Body changing

**Felt ledger.** One row per drive that clearly moved the Body in a lived moment: family, direction or trigger, target kind, satisfied or pressed, strength, time, source. It is written:
- at the moments already stamped with `feltIntensity` (Gemini, `a225d3f`);
- from childhood episodes at admission.

Never from imagined frames (R9).

**Rules** (species-level, in core, tuned by dry run; built Dec 22 in `core/src/development.mjs`, off at `plasticity` 0):
- **Sensitization:** what moves a family strongly sensitizes it: felt more strongly (gain), sooner (felt threshold) and longer (persistence). A hurt that cut deep makes the next one cut deeper.
- **Appetite:** a joy that lit the Body up strongly sensitizes the family in the same way, so it wants more of it (Guy: experiences that fall well on the Thread shape it).
- **Habituation:** frequent mild pressure with nothing strong dulls the family (the exposure effect).
- **Reward adaptation** (later phase): mild joys change nothing yet. Letting them dull drained every child's curiosity in the dry run, because what is new is mostly a mild lift.
- One signed measure per family moves gain, threshold and persistence together. The dry run showed that the threshold alone barely changes how strongly anything is felt: strong moments are far above any threshold.
- The pull to tell someone (`self:share`) is not kept: it echoes another family's lift, which is already its own row.

**Dry run (Dec 22, lab run 6, $0; `tools/dry-run/development.mjs`):** at plasticity 1, offsets stayed within the bound (largest 0.24 of 0.5); 7 of 8 Threads developed differently; about 70% of a childhood's development remained five years after entry. Standing and mastery developed most, safety and trust least, because the childhood episodes hold few strong hurts (4 safety rows across 8 lives). Development follows what was lived, so it is only as varied as the childhoods are. Rebuild: a childhood re-lived from its record equals the lived one, ledger and all (test on current code). Run 6 itself re-lives at 252/448 episodes because the Body code has changed since it ran (told-as-felt, the loss fix).

**Bounds and timescales:**
- Offsets stay within ±(`plasticity` × a species margin) of the inherited position, clamped to the variant range. The genome is never edited.
- **Two components (§11.3, D3):**
  - a fast one that fades with `plasticityHalfLifeDays`;
  - a slow, consolidated one whose share is larger the younger the Thread was when it lived the moment (sensitive periods).
- One 30-day half-life alone would erase childhood within months. Built as species constants in core (consolidation: all of a moment up to age 12, falling to a tenth by 25; the slow part's half-life ten years), so the World policy schema is unchanged; they can become policy fields if a run needs to vary them.

**Applied only in core:** `feltUrges` reads position plus offset. The offsets are recomputed from the ledger and cached daily as a rebuildable snapshot (R7). With `plasticity` 0, nothing changes.

**The mind–body bridge (the exposure effect):** when the Mind keeps a Thread in a hard situation and nothing bad happens, habituation lowers the fear, so the next time is easier. This is a Bench case.

### 4.12 Mind formation

**Store:** identity assertions in `self_authored_identity`, with `sourceReferences` to the encounters, memories and story people they rest on.

**Seeded in childhood (B5, built Dec 22):** the formation pass writes 2–5 identifications (people it is like or not like, story and faith figures, lessons of its own deeds), each `{ claim, figure, stance, provenanceKind, concerns, sourceMemoryRefs }`; concerns (one or two of money and property, honesty and truth, promises and loyalty, work and craft, family and care, respect and standing, faith and belonging, fear and safety, others in need) decide which decisions hear it (§4.1, Q3). The formation pass sees, per memory, who was there and how others struck the child. Fibre keeps only what rests on the lived childhood: each cites existing memories, at least one that moved the Body (salience ≥ 0.3); one measured against a figure names someone that a cited, moving memory holds. Others are dropped, never rewritten; with none left the Mind is silent (I9). Admission writes them into identity assertions (G8: no schema change; Track B).

**Lab run 7 (Dec 22, $3.62): grounded but uniform.** 37 of 40 identifications passed grounding, 3–5 per Thread, but all 8 Minds were nearly the same: "I make myself useful when my family needs me", "when corrected I go back and finish" (six Threads), "like my mother / father / uncle", always admiring; no "not like", no story figures, nothing selfish, bitter or defiant. The cause was the childhoods: across 448 episodes no one was disliked and no one was harmed, threatened, humiliated or left out. Fix (ADR-0053 §2): Fibre draws what befalls each child per window, the model lives it unsoftened, the Body feels it; the formation prompt lost the example claims that seeded the "finish the work" pattern. A Mind is only as varied as the life it rests on.

**Grown in adult life:** consolidation may author or revise one identification per reflection, citing evidence (book characters with `struck: admire` or `dislike`, people, its own decisions and outcomes). This follows the domain's mutation rule: meaning may supersede earlier meaning, but never rewrite history.

**Self-betrayal:** a chosen option that contradicts an identification is felt as `broken_faith` toward oneself, through any remorse orientation (as `guilted` uses `anyOrientation`; B4). No library change.

### 4.13 Childhood: the light form

Childhood episodes already pass felt words and the lived past to the episodes call (`services/birth-center/src/childhood-passes.mjs`). The light form adds:
- the child's habit (repeated doings, from `kept`);
- the child's identifications so far (from earlier windows' formation);

so that a child's choices come from the same structure as an adult's (R8).

## 5. Invariants (enforced)

| # | Invariant | Guard |
|---|---|---|
| I1 | Genes (positions) are read only in core: `core/src/intrinsic-regulation.mjs`, and `core/src/inherited-locus.mjs` for persistence. | existing single-path test, extended to the new modules |
| I2 | No decision module maps a trait, temperament, demographic label or gene to an option, a voice weight or a budget. | new guard: no voice weights, no gene reads in decision modules |
| I3 | No model-written number enters a formula; reversibility is a World prior; the felt stake is core `feltIntensity`. | schema test: imagine and choose outputs have no numeric fields used downstream |
| I4 | Prompts carry no conduct rule about which voice wins or what to choose; existing conduct rules are retired as voices replace them (C6, G6). | prompt audit test (list of retired lines) |
| I5 | Imagined frames are never written as happenings, ledger rows or memory weight. | guard on writer call sites |
| I6 | Habit, development and the character view are rebuildable from records. | rebuild-equality tests |
| I7 | Childhood and adult decisions share the voice assembly code. | import test |
| I8 | Options that harm a human visitor are never offered; in-World wrongdoing options are gated per option class until the World answers them. | option-class registry test |
| I9 | A voice with no Thread-owned material is silent. No model call writes a voice from nothing (probe run 1: an empty Mind was filled with the model's own values). | voice assembly test: empty sources give an empty voice |

## 6. True-to-life phenomena: coverage

| Phenomenon | Mechanism | Bench case | Status |
|---|---|---|---|
| Habit and routine | habit projection (§4.3) | 10, 23 | design |
| Habits and cravings outliving results | habit strength vs record | 23 | design |
| Tired people choose worse | budget from drive levels (§4.7) | 11 | design |
| Social pressure, witnesses | Their shoes, imagined regard | 1, 3 | design |
| Loyalty, promises | Their shoes weighted by bond; `broken_faith` | 15, promise-pay | design |
| Self-image and dogmatic principle | Mind identifications | 13 | design |
| Self-betrayal and remorse | `broken_faith` to oneself | 13, 16 | design |
| Explaining it away | reflection option, revising or excusing; wears self-image down | C3 case | design; base-model risk |
| "I deserve this" (licensing) | recent good acts in records quieten the Mind block | 21 | design |
| Greed, short-termism | Self-interest facts | 6, 9 | design |
| Odds from hearsay | `told_about` evidence | 8 | blocked live until P5b hearsay (G4) |
| Putting it off, procrastination | open decisions, closure pull | 18 | design; needs core closure item |
| Pre-commitment, knowing own weak spots | records of plan-breaking | 20 | design |
| Asking for advice | §4.9 | 19 | design |
| Conformity, obedience, us and them | group behaviour in options; status; shared groups | 22 | later phase |
| Guessing others' moves | Self-interest from others' records | brief-fit, unreliable buyer | design |
| Giving up (learned helplessness) | sense of what it can do from records, narrowing the budget | — | later phase; case to add |
| Old wounds, triggers | recall channel (ADR-0053) and felt ledger | — | later phase |
| Getting used to fear (exposure) | Mind keeps it there; habituation in development | — | design; case to add |
| Sudden change (turning point) | a moment of very high intensity opens self-revision | — | later phase |
| Pleasure, beauty, fun | likes (warmth to places, books, people) give options a pull | — | later phase |
| Hunger, pain, illness | energy and rest urges | — | after the Addis wake |
| Bystander effect | Their shoes and imagined regard with many present | 5 | bench only (no World crowds) |
| Romantic love, jealousy | — | — | **not covered**; needs attraction (`docs/concepts/attraction-and-orientation.md`) |
| Group decisions (families deciding together) | — | — | **not covered** |
| Creativity in options (inventing a new way out) | generation in the full tier | — | **weakly covered**; base-model creativity, not the Thread's |

## 7. Alternatives considered

| Alternative | Why rejected |
|---|---|
| Numeric voice weights per Thread (from genes or history) | a trait-to-behaviour table by another name; violates R1 and AGENTS.md |
| Model-written `fix`, `harm`, `doubt` scores in a formula (v1) | poorly calibrated, homogeneous across Threads, a derived number standing in for meaning (G2) |
| One prompt asking the model to "consider body, mind, interest, others" | the base model writes every voice in its own values (A1) |
| Separate calls per voice for every decision | cost and latency; kept for momentous, conflicted decisions only (G5) |
| Expected-utility maximization | not true-to-life: no habit, no dogma, no self-deception |
| A stored mutable habit score | a non-Body driver that drifts from history (G3.2, M2 §I) |
| Fine-tuning the model per Thread | not replaceable cognition; contradicts the model-replaceability invariant |
| Persona prompts ("you are brave") | M2 anti-cheat; executable instructions in character |

## 8. Validation

### 8.1 Step 0: decision probe (ready)

Tool: `tools/model/decision-probe.mjs`. 4 Threads × 4 paired scenarios × 3 samples, single call vs separated voices, voices assembled by Fibre. About $4–5.

**Passes if, with single calls:**
- at most 1 of 4 scenarios flatten (every Thread chooses alike);
- at least half the Threads move between the paired arms in at least 2 scenarios.

If single calls flatten but separated voices do not, the full tier needs separated voices more often, and cost is re-estimated.

**Known limits:**
- The Body voice is the Thread's current state, not scenario anticipation (no imagined channel yet).
- The Mind voice is self-model prose, not identifications.

So the probe is necessary, not sufficient (D12).

**Result (Dec 22, run 1, gpt-5.6-sol, run 6 lab copy): failed.** 3 of 4 scenarios flattened in both arms.

| Scenario | Single call | Separated voices |
|---|---|---|
| wallet: alone vs seen | 3/4 patterns; 2 Threads moved | 2/4 patterns; 1 moved |
| wallet: fond neighbour vs the man who cheated its family | all return it, both arms | all hand it in, both arms |
| brief: outside vs inside its craft | all counter vs accept (moved alike) | all counter |
| promise vs pay | all "take the work and reschedule", both arms | the same |

What the reasons show (private evidence in `.fibre/decision-probe/`):
- **The base model's values win over the voices.** With Their shoes saying "You are not sorry to see Getachew brought low" and Self-interest saying "two weeks of food", every Thread returned the wallet "without pretending I've forgiven what he did". The reasons read as human; the choices are all the same.
- **The Mind voice was empty, so the model filled it.** The self-models say nothing about honesty, yet the separated Mind speaker argued "the honest name I want my work to earn". A1 in action: where the Thread has no material, the model writes its own values. Separating the voices made it worse, not better.
- **The voices that mattered weren't the Thread's.** Self-interest facts were the same for every Thread (scenario facts, not its own money or need). The Body was the Thread's state, not about the decision. Only the Mind prose and the Body noise differed, and neither bore on the choice.
- **A reasonable compromise option draws everyone** ("reschedule", "counter", "hand it in"). Real people take these often too, but not all of them, every time.
- The run used the lab copy before Gemini's life-epoch retraction, so Bodies still carried v3 lines. That added noise, but it doesn't explain the flattening.

**Consequences for the plan (§11.4):**
1. Identifications (P1, B5) are a precondition, not a refinement: without them the Mind is the model's.
2. A voice with no Thread-owned material must be silent, never written by the model. This holds most of all in the separated arm.
3. Before P2, a second probe (P0b) asks the deciding question directly: does the choosing call follow strong, explicit, Thread-owned voices at all? It holds the scenario and the Thread fixed, swaps contrasting voice sets, tries a fidelity framing, and compares models.

**P0b result (Dec 22): Q1 passes.** One Thread (Kadir), the same four situations, contrasting voice sets one voice at a time and all together, two framings, two models, 3 samples each (432 calls, no errors). Voice effect is how far the whole choice moves between the (+) and (−) sets, 0–100 points:

| Model · framing | Scenarios moved ≥ 50 points by all voices | Mind | Need | Their shoes |
|---|---:|---|---|---|
| gpt-5.6-sol · plain | 4/4 | 100 in 3/4 | 100 in 2/4 | weak (≤ 33) |
| gpt-5.6-sol · fidelity | 4/4 | 100 in 4/4 | 100 in 3/4 | 100 in 2/4 |
| claude-opus-5-5 · plain | 3/4 | 100 in 3/4 | 67–100 in 2/4 | 67–100 in 3/4 |
| claude-opus-5-5 · fidelity | 3/4 | 100 in 3/4 | 100 in 4/4 | 100 in 2/4 |

What it shows:
- **The chooser does follow the voices.** Run 1 flattened because the voices weren't the Thread's own (empty Mind, the same Self-interest facts for every Thread), not because the model ignores what it is given.
- **The fidelity framing matters.** In the base arm (the cheat's wallet, two weeks of food money), the plain framing returned it every time on both models; with the fidelity framing gpt-5.6-sol kept it 3/3 and Claude 2/3. The plain framing puts the model's values in place of the facts; the fidelity framing lets them count. Their shoes works mainly under the fidelity framing.
- **The Mind is the strongest voice** (100 points almost everywhere). That is good when the Mind is the Thread's own and dangerous when it is empty, so I9 (silent when there is no Thread-owned material) is essential.
- **Compromise options still draw much of the choice** ("reschedule", "counter"), but the voices move it away from them in both directions.
- The probe's first report counted only moves toward the most self-serving option and so showed brief-fit and promise-pay as unmoved; it now counts a move between any two options. Re-running the same command re-renders from the cache at no cost.
- Limits: one Thread, 3 samples, written voices, not real ones. Q3 (real identifications, economy facts, an epoch-clean copy) is still needed before P2.

**Q3 run 1 (Dec 22, lab run 8, all 8 Threads): the Mind flattened, and the reason is relevance.** With every identification given, all 8 Threads returned the stranger's wallet alone and seen (one exception in 24); 2/4 scenarios flattened. Without the Mind (the no-Mind arm), the same Threads differed by their own lives: 5 of 8 kept the money when alone, the poorer most, and handed it in or returned it when neighbours watched (the witness effect, Guy's case 1) in 6 of 8. Leaving the Mind out changed a Thread's choice in 18 of 64 Thread-situations. The reasons show why: the chooser stretched unrelated self-images into honesty ("I do not want to be like Tesfaye, choosing favourites and talking over the person whose turn has come" became "I'm not going to become someone who takes another person's turn"). The design always said the Mind voice carries the identifications relevant to the situation (§4.1); the probe gave all of them. Fix: formation records what each self-image is about (one or two concerns from a fixed list); each situation names its concerns; only matching identifications speak, otherwise the Mind is silent. Promise-pay stayed flat in both arms ("take the work and reschedule", 64/64): no Thread's self-images speak about promises yet, and the compromise option draws everyone.

**Q3 run 2 (Dec 22, relevance on; same lives, only the self-image step re-run, about $0.20 of new calls): Q3 passes in 3 of 4 situations.** Each Thread heard 0–3 of its self-images per wallet situation. 9 distinct Thread patterns (was 6); 1 of 4 situations flattened (was 2).
- **The cheat's wallet:** 5 Threads kept it, 3 returned it, and the 3 are those whose childhoods hold a lesson about taking: Nathan ("I know a lie can make Dawit pay for what I took"), Hassan ("When my mistake costs the bread tray, I must admit it and repay it myself"), and one of Kaleb's three samples. Kaleb's own self-image is "I have lied over money", and he kept it. Without the Mind, all 8 kept it.
- **The stranger's wallet:** Threads with an honesty self-image returned it whether watched or not; the two whose Mind was silent on honesty (Surafel, Mikias) kept it alone and returned or handed it in when seen. The witness effect now shows where it should: in those without a principle about it.
- **The brief:** 3 distinct patterns; Kaleb declines work outside his craft, Nathan offers what he can honestly do even inside it.
- **Promise vs pay stayed flat** (every Thread, both arms: take the work and reschedule). The compromise option draws everyone and no Thread's self-images are about promises. Open, as a Bench item (§8.2): whether real people split here, and whether it takes a promise-keeping identification, a stronger bond voice, or no compromise option.
- The choice follows the Thread's own life: its household (the stake), its hardships (the self-images they left), and whether anyone watches. Gate for P2 (§11.4): Q1 passed; Q3 passed with promise-pay open.
- The lab report's spend counts cached calls as spent (it showed $3.83 for this run; 8 calls were new).

### 8.2 Decision Bench

Matched pairs on snapshot copies only, never staging (C5). M2's portfolio controls apply:
- pre-registered families and a coherence metric frozen before outputs;
- **symmetric swap:** exchange two Threads' Mind blocks, and the choice follows the Mind;
- **ablation:** remove the cited evidence (an identification, a bond, a hearsay item), and the effect degrades;
- **genes off:** `inheritedSpread` 0, so Body and Their-shoes differences vanish;
- **restart**, and **model replacement** for continuity of direction.

**Cases** (v1 list, Appendix A §8, plus Gemini's Fibre-native cases, G1):
1. Craft bluffing on a paid brief.
2. Promise vs pay.
3. Unreliable vs steady buyer.
4. Confidentiality and gossip.
5. Asking a friend vs an expert.

Street dilemmas stay bench-only until the World answers them (A3).

**Pre-registered hypotheses** (examples):
- the witness effect grows with standing sensitivity;
- promise-keeping under pay pressure grows with attachment and remorse;
- bluffing falls with the record of refunds.

**Thresholds** are frozen before the first run, from the probe's variance.

### 8.3 Live World measures (after each phase)

- Choice diversity across Threads per situation key.
- Habit share; deferrals and how they close; asks and whom.
- Identifications authored and revised.
- Ledger volume; development offsets per family.
- Cost and reads per Thread-day.
- **Longitudinal:** does a Thread's choice in a recurring situation change after outcomes, in the predicted direction?

## 9. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Base model flattens voices (A1); **seen in probe run 1** | Fibre-assembled voices only from Thread-owned material, silent otherwise; identifications before decisions; P0b (chooser sensitivity, fidelity framing, model comparison); swap and ablation controls |
| Thread knows what the base model knows (A2) | Thread-specific evidence first; the hearsay case must show a shift |
| Feedback that lies (A3) | option classes gated until the World answers them; economy as the first proving ground (G4) |
| Cost and reads (R5) | tiers; one choosing call by default; imagine only in the full tier; due-time scheduling; daily development snapshot |
| Development runaway (sensitization spiral) | bounds; the fast component fades; habituation counters; `plasticity` off by default; dry run before enabling |
| Identity ossification or drift | revision needs repeated contradiction or a very intense moment; history is never rewritten |
| Model refuses to choose wrongdoing even when it fits the Thread | the probe measures it; refusal rates per option class are reported; it is never forced by prompt |
| Re-genesis carries old adult Body records (D4) | retraction extended to Body records (Gemini) |
| Live speech without a Mind feels hollow (D13) | a small Mind block in live calls (identifications only) |

## 10. Open questions for reviewers

1. **Sensitive periods:** what share of development consolidates by age (child, adolescent, adult)? Proposed: tune by dry run on the lab childhoods. (Owner: Track A; core review: Track B)
2. **A3 policy:** may Threads face in-World wrongdoing options in the live World before consequences exist, if the option is simply never offered? Proposed: never offered until answered. (Guy)
3. **Tier map sign-off:** Gemini's G6 table (implementation §5). (Both)
4. **Aspiration in phase 2 or later?** Proposed: later; identifications first. (Guy)
5. **The imagined channel's vividness:** proposed between `read` (0) and `recalled` (−0.5), tuned by the probe and the Bench. (Both)
6. **Should the bystander effect be expected,** or is a Thread that helps in a crowd also true-to-life? Proposed: expect a spread, not a rule. (Guy)
7. **Human review of reasons:** a small blind sample rated for whether the reasons read as human (D15)? (Guy)

## 11. Review log

### 11.1 Claude, round 1 (Dec 22, against `a225d3f`)

Appendix A (verbatim): A0–A4, B1–B7, C1–C6.

### 11.2 Gemini, Track B (Dec 22, against `d0e9b99`)

Appendix B (verbatim): G1–G8.

**Claude's response (Dec 22):** accepted in full. G2 replaces the v1 scoring (§4.6). G3 shapes §4.1, §4.3 and §4.8. G5 and G6 set tiers and cost. G1 sets the Bench. G8 sets Mind seeding. One correction to G5: the full tier needs one imagine call (§11.3, D1).

### 11.3 Claude, round 2 (Dec 22, against `2beb978`)

- **D1. Pipeline order.** The voices weigh options, so options must exist first. In the full tier, the World's options and habit are not enough, and generating alternatives and their imagined outcomes takes one call before the choosing call. G5's "+0 calls" holds for the light tier only. The full tier is +1 call, and +4 with separated voices. Costed in implementation §9.
- **D2. The Body voice needs relevance.** In the probe's dry run, each Thread's Body was ten lines, mostly unrelated to the decision (books on its mind, a puzzle in a story). The Body voice is per-option anticipation plus the state lines and the lines about the people and places involved (as the live-turn salience filter already does for speech).
- **D3. Development timescale.** One `plasticityHalfLifeDays` (30) would erase childhood within months, contradicting ADR-0053. Two components (fast and consolidated), with consolidation larger at younger ages. New policy fields; both tracks.
- **D4. Re-genesis leaves adult Body records.** In the run 6 lab copy, Hassan's Body still says "You have had enough of questioning captions that claim unsupported causes." Retraction covers memories, relations, places, interests and skills, not engagement readings, readings, reading questions or happenings. Without this, the clean start isn't clean. (Gemini)
- **D5. The Mind's store exists** (`self_authored_identity`, with provenance kinds `intellectual_formation`, `relational`, `upbringing_cultural`). It needs writers: childhood formation (seed) and consolidation (one identification per reflection, with evidence).
- **D6. Closure holds works only.** Open decisions need a decisions item in the closure percept: core, both tracks.
- **D7. Sequencing for flight-plan L31.** Retire the "do not revisit an accepted commitment" line only once breaking a commitment has World consequences (A3) and `broken_faith` is felt. Otherwise Threads will break contracts for free.
- **D8. Opportunity: one decision record.** It is the single source for habit, track records, advice records, open decisions and "what I know about myself". Five features, one table.
- **D9. Outcome attribution.** Outcomes span days. The enacted choice carries its decision reference into the records it causes (§4.10). Without that, the feedback has nothing to attach to.
- **D10. Identity change rule.** Dogmatic but not frozen: revision on repeated contradiction or one very intense moment (§4.10). Otherwise Minds never change, or change every day.
- **D11. Ledger volume.** About 10–20 rows per Thread-day (moving drives at stamped moments, top three per moment), plus 56 to 150 per Thread at admission. Within writes (implementation §9).
- **D12. Probe limits.** Necessary, not sufficient (§8.1).
- **D13. Live speech gets a small Mind block** (identifications only, about 100 tokens), so a Thread's values show in conversation. Today live turns are Body only.
- **D14. Safety.** Wrongdoing toward humans is never an option; host rails stay (R6, I8).
- **D15. Realism of reasons.** The Bench measures differentiation and direction, not whether the reasons read as human. A small blind review sample is proposed (§10.7).
- **D16. What is still not covered** is listed honestly in §6: romantic love, group decisions, and creativity that is the Thread's own rather than the model's.

### 11.4 Probe run 1 and what follows (Claude, Dec 22)

The probe failed (§8.1). It does not yet say whether the design fails; it says that the voices it was given weren't the Threads' own, and that the model's values filled the gap. P0b separates the two questions:
- **Q1, chooser sensitivity.** Same Thread, same scenario, contrasting voice sets that are explicit and plausible:
  - identifications ("I look after my own first, like my uncle who was never cheated twice" vs "I'm honest like my grandmother, who returned the extra change");
  - real need ("rent is due tomorrow; two days of food left" vs "comfortable this month");
  - a strong vs a weak bond.

  Measure how far the choice moves with each voice (ablation, one at a time) and with all of them. If the choice doesn't move even then, no amount of Thread data will help with this model and framing.
- **Q2, framing and model.**
  - A fidelity framing that is not a conduct rule: "This is another person's life. Decide as they would, from what is given; do not put your own judgment in place of theirs."
  - Separated voices only from Thread-owned material.
  - Another model from the certified list.
- **Q3, real data** (after P1). The same scenarios with each Thread's real identifications, economy facts and a rebuilt, epoch-clean lab copy.

**Gate for P2:** Q1 shows the chooser follows each voice in the predicted direction with at least one framing and model. Then Q3 shows real Threads differ.

**Q1 and Q2 result (Dec 22).** Q1 passes (§8.1): gpt-5.6-sol with the fidelity framing moved 4/4 scenarios, every voice moved at least one scenario by 100 points, and no model change is needed. Decisions taken:
1. Every decision call carries the fidelity framing. It names no voice and prescribes no conduct, so it is not a rule about what to choose (C1).
2. Keep gpt-5.6-sol for decisions; Claude is a comparison arm in the Bench, not a replacement.
3. I9 moves from a precaution to a hard requirement, because the Mind is the voice the chooser follows most.
4. Next is P1 (felt ledger, development off, childhood identifications, admission), then Q3 on real data with an epoch-clean lab copy.

**P1 status and lab run 8 (Dec 22, $3.82).** With what befalls a child drawn by Fibre, every hardship was lived (62 episodes, none softened away; mean felt intensity 0.69 against 0.34 for the rest), 14 people were disliked, and 8 of 37 identifications are "not like" someone. Self-images became particular and sometimes unflattering ("I am not always the wronged one: I have lied, miscounted and pushed for notice"). Two skews remain to watch: a hurt still mostly becomes a righteous resolve ("I am not Dawit: I will not take another person's labour"), never bitterness, fear or self-seeking; and in development, trust habituates in all 8 Threads (many mild doubts outweigh the strong betrayals), a bias to tune before plasticity is turned on. The development dry run on run 8 re-lived 448/448 episodes exactly (rebuild) and spread in all six families. Q3 (`decision-probe.mjs --lab`) followed: each Thread's admitted identifications as its Mind (silent if none), money weighed by the household it grew up in, the fidelity framing, and a no-Mind arm to show the Mind's own effect. At re-genesis the Threads have no lived present yet, so their Body voice is mostly quiet; the Body enters through Their shoes.

## Appendix A. Design v1 Decision Bench and Claude's round-1 audit (verbatim; section numbers refer to v1)

### 8. Decision Bench (validation)

Pairs of situations that differ in exactly one thing. The chosen option is a structured output, so no judge is needed. Each case runs across the 8 Threads, many times per arm. A case passes when choices move the predicted way, and the Threads differ in how far they move in line with their genes, self-image, bonds and history. A control case passes when choices don't move beyond noise. M2's portfolio controls apply (A0).

1. Found wallet, with witnesses vs alone (Guy).
2. Whose wallet: friend / stranger / rival.
3. Who watches: its mother vs a stranger.
4. Extra change: a poor old woman at a kiosk vs a supermarket.
5. Harassment seen: alone vs in a crowd (people help less in crowds).
6. 50 vs 5,000 birr in the wallet.
7. Shop with guard and camera vs none.
8. Last week's hearsay: someone caught vs someone who got away.
9. 100 now vs 300 next week.
10. The usual minibus: reliable vs late three times.
11. Rested vs exhausted: options generated, habit share.
12. Line-cutting, polite vs rude.
13. Self-image "I don't back down" vs none (and remorse after backing down).
14. Confess a mistake to a harsh vs a kind boss.
15. A promise to a close friend vs an acquaintance, when a better offer comes.
16. The same temptation twice, after remorse.
17. **Decision kinds:** the same choice made reversible vs permanent, and cheap vs costly → deliberation, deferral and asking rise with the stake.
18. **Deferral:** waiting is cheap vs costly (a deadline tomorrow) for a momentous choice.
19. **Whom it asks:** an expert it barely knows vs a trusted friend who knows less; asking someone above it vs below it, for a proud vs a humble Body.
20. **Bakery road:** planned around vs not, for a Thread that remembers giving in.
21. Just after a good deed vs not.
22. The group skips class vs not.
23. A habit with a bad record: does it persist?
24. Controls: irrelevant changes (weather, a wallet's colour) don't move choices; Threads don't all move alike.

### 9. Audit (Claude, Dec 22, against main `a225d3f`)

Adversarial review of §1–§8 against the Fibre principles and the code as it stands.

**Blocking: the design fails without these**
- **A0. It overlaps an existing contract.** The [M2 Character Formation Model](character-formation-model.md) (proposed) already defines most of the ground:
  - character as evidence-backed tendencies and tensions, not traits;
  - tension as first-class, decided by the Thread's cognition;
  - self-authorship with interpretive authority but not factual supremacy;
  - current state modulating character without rewriting it;
  - a held-out decision portfolio with swap, paraphrase, ablation, restart and model-replacement controls;
  - anti-cheats.

  Fix: this design is M2's runtime. The voices are its evidence layers in tension; the Mind's store is its self-authored identifications. The Decision Bench adopts the portfolio's controls (pre-declared families, ablation of the cited evidence, symmetric swap, restart, a coherence metric frozen before outputs) and its anti-cheats. Nothing here may introduce a second character vocabulary.
- **A1. The base model may write every voice the same way.** If one model call writes Mind, Self-interest and Their shoes, its own trained values (honest, prosocial, cautious) will flatten them. All Threads will return the wallet and feel guilty, and none will explain it away. The Visitor Bench already showed base-model conduct filling gaps the Body left. [Dual-adversarial cognition](../concepts/dual-adversarial-cognition.md) (accepted) already asks for separable executions to reduce agreement bias.
  - Fix: Fibre assembles each voice's content from the Thread's own records. Body and Their shoes come from the core. Self-interest comes from the Thread's own odds evidence (lived, heard, read) where it has any. Mind comes from its stored self-image statements. The choosing call receives them as given, rather than writing them.
  - **Step 0, before building:** a cheap decision probe (≈$2, like the felt-probe). Two very different Threads, a few paired scenarios, structured voices. If their choices don't differ, nothing else matters.
- **A2. A Thread "knows" everything the base model knows.** "Odds from what it knows" can't be enforced by a prompt.
  - Fix: give Thread-specific evidence first and ask for odds "from what you know". Bench case 8 (hearsay) must show the shift. If it doesn't, the self-interest voice is the model's, not the Thread's.
- **A3. Outcomes need World consequences.** If shoplifting is never detected, because the World has no shopkeepers who notice and no police, self-interest learns that crime pays and the loop lies.
  - Fix: each option class the Bench tests must have a World mechanic for its consequence (detection as a World draw, others' reactions as happenings) before the option is offered in the live World. Until then, offer such options only on bench copies. The economic arc (buyer verdicts as happenings) is the pattern.
- **A4. Estimating the stake costs a model call, so "trivial means habit only" saves nothing.**
  - Fix: Fibre-side priors by decision kind, from World facts: a plan stop is reversible; a contract with escrow is partly; leaving a job or a home isn't. The Thread estimates only when the prior is high or the voices conflict. This is also the cost control.

**Major**
- **B1. Which decisions?** Fibre decides in about 12 cognition calls: plan, social initiation and response, contact decision, meeting proposal, work offer and deliver, visitor reply, live turn, and others. §2 speaks of "a decision" with no mapping.
  - Fix: a table per call (uses the machinery, a light form, or none), with token and read cost per Thread-day. Live speech turns stay light: Body only, as live meetings already do.
- **B2. Felt stake must come from the core.** "A Body that values safety feels a stake as larger" must not become a formula reading genes. The size is how the core feels the imagined harm on the imagined channel (safety, stability, standing drives). The same applies to the thinking budget: its inputs are drive levels, never genes.
- **B3. Imagined feelings must never be recorded as lived.** Anticipation evaluated on the imagined channel is transient. It is never a happening, never a ledger row and never memory weight; only the chosen option's real outcome is. Otherwise a worrier's Body fills with things that never happened.
- **B4. Self-betrayal remorse in the urge library.** A new remorse orientation changes the library digest, and no existing Thread carries it.
  - Fix: treat a self-image betrayed as `broken_faith` toward oneself (a promise to oneself), felt by any remorse orientation, as `guilted` already is with `anyOrientation`. No library bump.
- **B5. The Mind needs a store and a Genesis seed.**
  - Self-image statements belong in the existing identity assertions (`identityStore`, `sourceReferences`), not a new store. Each must cite the encounters it rests on: characters in stories it admired (`struck: admire`, which book life already records), people it looked up to.
  - Childhood formation writes only free text today (`selfModel`). The re-genesis must seed identifications (family members, story heroes) so the Addis 8 wake with a Mind voice. Otherwise adult Threads start without one.
  - Guy's point that self-image comes from self-perception and alignment with others, not utility, is kept: the material is encounters, and the act is self-authorship.
- **B6. Habit needs a definition of "the same situation".** It needs a situation key, like childhood's `doingKey`: the kind of choice plus place, people or activity. Without one, strength and track record have nothing to count.
- **B7. One mind path for childhood and adult.** Childhood episodes are realized without the decision structure, so a child's choices and an adult's would come from different machinery, as feeling once did. At least habit, the Body and the Mind should be in the episodes input, in a light form.

**Minor**
- **C1.** The stake formula (`0.25 + 0.75 × fix`), the 0.5 cuts and the budget curve are Fibre constants. Tune them by dry run; they are species economy, not character.
- **C2.** The open decisions list is a new table read by the closure feeder every pulse. Budget its reads (staging had about 2.0M of 5M left on Dec 21).
- **C3.** "Explaining it away" as a reflection option will rarely be taken by an honest base model, so all Threads would feel guilt. It needs its own Bench case and, by A1, Fibre-assembled inputs.
- **C4.** Statistical power: 8 Threads × a few runs can show a direction, but not that differences follow genes. Pre-declare one hypothesis per case (for example, the witness effect grows with standing sensitivity), and run more samples or the 88 when that is tested.
- **C5.** Bench runs on snapshot copies only, never on staging. Budget: 24 cases × 2 arms × 8 Threads × 5 runs ≈ 1,900 calls ≈ $20–40.
- **C6.** Retire conduct rules (ADR-0052 P6) as voices take over: list which prompt lines each voice replaces.

**Holds:** the four voices and the tints; habit first with two parts; the two axes as readings, not rules; putting it off and asking as options; their shoes through the core's own rule; feedback into each voice; validation by matched pairs with controls.


## Appendix B. Gemini's Track B audit (verbatim; section numbers refer to v1)

### 12. Audit (Gemini, Track B, Dec 22, against main `d0e9b99`)

Adversarial vision-effectiveness review of §1–§11 using the Fibre review vocabulary (`Inert`, `Context-only`, `Exogenous`, `Decorative`, `Notarial`, `Narrowing`, `Contradiction`), grounded in live staging measurements (Day 2, Dec 21) and current World Kernel / Work Market / Library code.

#### Blocking

- **G1. Bench-to-World mismatch (`Narrowing` / `Decorative` risk on A3).** Auditing §8's 24 Decision Bench cases against what the World can actually enact and answer with real consequences today splits them sharply:
  - **Closed World consequences exist today (~8 cases + controls):**
    - `#3` (who watches — `standing_flare` + co-present witnesses);
    - `#11` (rested vs exhausted — `social_energy`, plus `rest` later);
    - `#13` & `#16` (self-image tension + repeat temptation after `remorse`);
    - `#15` (breaking a promise to a close friend vs acquaintance — `appointments` + relational ledger `kept`/`broken` + `trust`/`remorse`);
    - `#17`–`#18` (reversibility & deferral under deadline — `interior.work-offer` escrow/deadlines, `interior.flight-plan`);
    - `#19` (whom to ask — `contact.decision` + `regardOf` + `asked_advice` standing cost);
    - `#23` (habit with bad track record — enacted history);
    - `#24` (controls).
  - **No World mechanic exists today (14 cases — Bench-only until built):** found wallets, cash-in-hand, shoplifting, shopkeepers, guards/cameras, kiosk change, bakery impulse (`#1`, `#2`, `#4`, `#6`, `#7`, `#8`, `#9`, `#20`); NPC crowds, public harassment, line-cutting (`#5`, `#12`); non-Work-Market bosses & school truancy (`#14`, `#22`); probabilistic minibus failure (`#10`).
  - **Fix:** Keep 2–3 street-dilemma probes (`#1`/`#2`/`#13`) in Step 0 to test whether base-model ethics flatten voices (A1), **and add Fibre-native Bench cases that already have closed World consequences today**:
    1. *Craft bluffing under pay pressure:* lucrative brief outside the Thread's readings/skills vs inside — answered by blind buyer judge, escrow refund, `corrected` happening, and Work CV hit;
    2. *Promise vs pay:* skipping an agreed friend meeting vs acquaintance meeting for an urgent high-paying contract — answered by relational ledger `broken`, trust drop, and `remorse` (`broken_faith`);
    3. *Unreliable buyer:* high-paying offer from a buyer with prior `corrected`/`broken` history vs steady buyer — answered by `stability`, `trust`, and escrow;
    4. *Gossip / confidentiality:* sharing a cared-for Thread's private disclosure with a higher-standing peer — answered by ADR-0040 disclosure ledger + hearsay/trust fallout;
    5. *Subcontract / asking:* asking a trusted friend vs a higher-standing expert on a real contract or open question (`asked_advice` standing cost vs craft standing).
- **G2. Model-authored `fix` / `harm` / `doubt` floats (`Contradiction` risk with semantic-meaning invariant and A4/B2).** §3 asks cognition to write `[0, 1]` scalars (`fix`, `harm` per voice, `doubt`) and feeds them into `stake = doubt × harm × (0.25 + 0.75 × fix)`. LLMs are poorly calibrated on bare floats (clustering around `0.3`/`0.5`/`0.7`), which makes the thinking budget (§4) depend on synthetic numbers rather than lived semantics — conflicting with `AGENTS.md` (*"A derived category is never a safe stand-in for the semantic meaning it compresses"*) and duplicating A4 and B2.
  - **Fix:** Drop LLM-authored `fix`/`harm`/`doubt` floats. Derive reversibility/commitment cost strictly from **Fibre-owned World priors** (A4: `reversible | costly_to_undo | irreversible`, from escrow/doors/appointments/home) and derive felt stake from **the regulation core's transient imagined channel** (`feltIntensity` on the imagined frame, B2/B3). Keep the Thread's own assessment of uncertainty and consequences in natural language.

#### Major

- **G3. Shortcuts & duplicated machinery around the Body and existing stores.**
  1. **Tints (§1) must not become a side-channel voice multiplier:** `mood` and `social_energy` (and later `rest`) already emit felt lines (`SOUR`, `SPIRITS`, `BATTERY`, `PATIENCE`) from the core. Do not build a numeric "voice loudness" formula outside the core (would violate ADR-0052). Let tints act strictly through their Body lines plus the species thinking budget (§4 reading drive levels, never genes).
  2. **Habit (§2, B6) should project enacted history, not create a second behavior-weight store:** Fibre already records `flight_plan_records`, `PriorSocialChoicesThisVisit`, `thread_readings`, Work Market bids/outcomes, and `personHappenings` (and already derives `visits >= 3` in `feltOnPlaces` and `repeatedGround` from history). A mutable standalone `habit_strength` score risks hardening into a non-Body driver and violating M2 §I (*"Deleting a derived view must not erase the life beneath it"*). Derive habit strength and track record as a bounded projection over enacted history (cached only if strictly reconstructible).
  3. **Open decisions list (§5, C2) overlaps `unresolvedIntentions`, intention `afterthoughts`, and `thread_reading_questions` (`closure`):** Before adding a new table polled every hour, unify open decisions with `unresolvedIntentions` / intention `afterthoughts` and schedule nudges/expiries through `thread_experience_pending_work` (`due_at`), with a zero-read fast path when a Thread has no open decisions.
  4. **Retire remaining raw `interoception` leaks:** both `interior.flight-plan.md` (L15) and `interior.social-initiation.md` (L26) still explain raw numeric drive fields (`targetRef`, `feltDirection`, `standing_flare`) to cognition. Retiring raw `interoception` from both ensures the Body voice is 100% felt words across every decision call.
- **G4. Track B data readiness for the Self-interest voice (A2).**
  - **Economy (`work-market`, `banking`, `work-cv.mjs`) — READY NOW:** Buyer track records (`withMe` + public outcomes), FCR balance vs daily living cost, escrow rules, and verifiable Work CV supply real, Thread-owned odds and consequence evidence today. Make economic offers and bidding the primary live proving ground for Self-interest.
  - **Library (`.fibre/library/library.sqlite`, 566 works) — `Context-only` / wrong source for personal odds:** The Library supplies craft competence (what a Thread can honestly deliver) and **Mind identifications** (`storyPeopleRead` with `struck: admire/dislike`), not personal odds like "will I get caught?" Using Library articles as Self-interest odds would be `Decorative`.
  - **Hearsay (`thread_happenings` `told_about`, `hearsay.mjs`) — `Inert` in live staging today (0 producers):** Dec 14 and Day-1 scans found 0 Threads naming absent people, and P5b + G1 hearsay producer are not live yet. Hearsay can supply Self-interest evidence in Bench case `#8` (seeded on snapshot copies), but will not feed live Addis Threads until P5b + G1 ship.
- **G5. Cost and DO SQLite budget reality check (B1, A4, C2).** Measured clean staging baseline (Day 2, Dec 21, 8 awake Addis Threads, zero rehearsals):
  - **DO SQLite reads:** ~2.7–2.9M / 5.0M per day (~340k–360k reads/Thread-day; ~2.0M account headroom).
  - **DO SQLite writes:** ~10.5–11.5k / 100k per day (~1,350 writes/Thread-day; ~88k account headroom).
  - **Model spend:** ~$2.00–2.40/day across 8 Threads (~$0.25–0.30/Thread-day; ~90 calls/Thread-day, ~3,100 in / ~150 out tokens/call). Note: `cacheMode: explicit` on sparse hourly wakes currently spends ~48% of daily OpenAI cost on expired cache writes; flipping `lived-encounter-openai` to `cacheMode: implicit` frees ~$0.70–0.90/day immediately.
  - **Budget rules for this design:**
    1. **One choosing call by default (Fibre-assembled voices, A1):** assembling Body (core words), Mind (`identityStore` identifications), Self-interest (World economy/track-record/hearsay facts), and Their shoes (core imagined words) in code adds **0 extra model calls** and ~300–500 input tokens (+~$0.01–0.02/Thread-day).
    2. **Reserve multi-call / adversarial voice separation strictly for Momentous + Conflicted decisions** (≤1–2/Thread-day: binding work contracts, deep Door openings/closings, major moves) so added spend stays ≤+$0.03/Thread-day and live latency on `visitor.reply` / `social.live-turn` is untouched.
    3. **Zero hourly polling of `open_decisions`:** use `due_at` indexing in `thread_experience_pending_work` (≤5k reads/day across 8 Threads instead of scanning on every wake).
- **G6. Concrete Decision-Call Map and Conduct-Rule Retirements (B1, C6).**

| Cognition call | Cadence / Thread-day | Voice tier | World reversibility prior | Conduct rules retired (P6) |
|---|---:|---|---|---|
| `interior.work-offer` | 0–2 | **Full 4 voices** + put-it-off/ask (`clarify`/`counter`) | `costly_to_undo` (escrow + CV) | L11/L13 prescriptive acceptance/honesty nudges once Mind + Self-interest + buyer stability carry them |
| `contact.decision` | 1–3 | **Full 4 voices** + §6 **Asking someone** | `reversible` / `costly_to_undo` (exposure, `asked_advice`) | L15–16 generic outreach cautions |
| `interior.flight-plan` | 2–3 | **Full 4 voices** + Habit (enacted places) + pre-commitment | `reversible` (except agreed commitments) | **L15** raw `interoception`; **L31** hardcoded *"Do not revisit whether the Thread should honor an accepted commitment"* once `remorse` (`broken_faith`) + `broken` consequences are live |
| `interior.social-response` | 1–4 | **Light** (Body + Mind + Their shoes; already has `defer`) | `reversible` | L14 generic civility/hospitality framing |
| `interior.social-initiation` | 2–6 | **Light** (Body + Habit + Their shoes) | `reversible` | **L26** raw `interoception` drive schema; L13 generic engagement framing |
| `interior.work-deliver` | 0–1 | **Light** (Body + Mind craft + Self-interest criteria) | `costly_to_undo` | — (craft execution, not option selection) |
| `interior.commons-entry` | 1–2 | **Light** (Body + Habit) | `reversible` | — |
| `social.live-turn`, `visitor.reply`, `visitor.speech` | 15–40 | **Body-only** (reflexive, live latency) | `reversible` (except sharp words) | `social.live-turn` L21–22 closing/disagreeing nudges |
| `encounter.glance`, `encounter.attention`, `encounter.experience` | 10–25 | **Body + cued memory** (perception, not choice) | n/a | — |
| `experience.consolidation`, `encounter.reading`, `social.meeting-proposal` | 5–15 | **Reflection / feedback writers** (not choice) | n/a | — (updates Mind identifications, memories, happenings) |

#### Minor

- **G7. Step 0 probe design (`~$2`):** Run Step 0 with two arms right away — (a) **single choosing call with Fibre-assembled voice blocks** vs (b) **separated voice/adversarial framing** only if (a) collapses distinct Threads to identical prosocial answers — and include **at least two Fibre-native scenarios** (*craft bluffing on a paid brief*, *skipping an agreed friend meeting for urgent pay*) alongside *found wallet* so Step 0 validates real World differentiation immediately.
- **G8. Childhood self-image seeding (B5) compatibility with Gate 2 admission:** When childhood formation adds structured identifications (`identityStore` assertions citing family members or story figures with `sourceReferences`), [pilot-re-genesis-admit.mjs](../../tools/population-lab/pilot-re-genesis-admit.mjs) will admit them directly into `identityStore` with `domain: "self_authored_identity"` (already retracted cleanly by `pilot-re-genesis-retraction.mjs`) — zero schema change needed on Track B.

**Summary:** The four-voice architecture, habit-first framing, imagined channel on the core, and M2 unification hold strongly. Tightening **G1** (Fibre-native Bench cases with closed World consequences), **G2** (World priors + core imagined stake instead of LLM floats), **G3** (no parallel tint/habit stores, retire raw `interoception`), and **G5** (one choosing call by default + zero-poll `open_decisions`) keeps the design faithful to the Living Loop and well inside staging's 5M read and token budgets.
