---
id: concept-development-memory
status: accepted
last-reviewed: 2026-11-07
canonical: true
---

# Development and memory

Experience changes a Thread through controlled, auditable processes.

A cognitive episode may produce observations, proposed memories, self-assessment, external evaluation, emotional appraisal, confidence updates, skill updates, reputation events, and changes to future strategy.

The LLM may propose these updates but does not directly rewrite identity. A development service compares evidence and repeated patterns before changing the current self-model.

Memory provenance distinguishes personally experienced events, parent-reported stories, inherited family narratives, cultural stories, generated upbringing memories, external evaluations, and later reinterpretations.

## History, memory, and meaning are different authorities

```text
history            = what Fibre has evidence happened
memory             = what the Thread retains autobiographically
remembered meaning = what an experience durably came to mean to this Thread
```

Historical events remain stable while their meaning may evolve. A Thread may later reinterpret an early failure without erasing what occurred.

Remembered meaning is not merely a compressed historical summary or an inference that cognition reconstructs on demand. It is constitutive Thread state with its own identity, provenance, chronology, revision lineage, corrigibility, and stable citation surface.

A temporary model may infer a plausible interpretation from history, but that inference does not become the Thread's autobiographical authority unless Fibre admits it through the appropriate memory/development process.

## Memory formation is constitutive, not detection

When Fibre invokes autobiographical memory formation, the cognition forms what the Thread retains from the admissible visible history at that moment. It is **not** being asked to detect or verify a memory that must already exist elsewhere.

Absence of prior memories is therefore normal and is not evidence that nothing can be retained. Prior memories are earlier Thread-owned autobiographical context when they exist; they are not a prerequisite proving that a new memory already exists.

`not_remembered` remains a first-class legal outcome. Fibre does not require every lived event to become memory, and a formation prompt must not force retention merely because an event is available in history.

This distinction is load-bearing for Genesis and later development: asking whether an episode *is already remembered* turns memory formation into an epistemic lookup problem, while Fibre's authority model requires a constitutive process that may admit a new autobiographical memory.

Human encounters receive no special retention privilege. Meeting a human, receiving a request, or participating in an important external event may create history, obligations, relationship consequences, or other world state without automatically creating autobiographical memory or durable remembered meaning.

## Retrospective lived continuity and memory

A Thread may be computationally dormant while Fibre-world time advances.

When World later retrospectively realizes an uncovered lived interval, Fibre must preserve the same authority order as real-time life:

```text
retrospectively admitted World event
  -> participant-specific experience
  -> optional private reflection
  -> retention appraisal
  -> autobiographical memory or not_remembered
  -> optional remembered meaning
```

Fibre must **not** create a plausible “virtual memory” merely because elapsed time exists.

The memory must cite admitted lived evidence from the retrospective interval. That history must itself preserve provenance showing that Fibre materialized it later rather than continuously observing/executing it at the lived timestamp.

Therefore these are distinct:

```text
retrospectively realized Fibre-world history
    != fabricated recollection

retrospective materialization time
    != lived/occurred time

generated circumstance
    != Thread-authored meaning
```

A Thread may thaw with newly admitted history and remember none of it. Another may retain one small event. A meeting in the elapsed interval may change a relationship without becoming autobiographical memory. All are valid.

Retrospective catch-up must not force growth, coherence or memorability merely to make the missing days interesting.

See [Continuous LivedNow and meetings](../architecture/lived-now-and-meetings.md) and [ADR-0023](../decisions/ADR-0023-retrospective-lived-continuity.md).

## Access to one's own past is channelled

A Thread's own history is not equivalent to perfect autobiographical recall. Fibre must preserve distinct epistemic channels rather than giving ordinary cognition an unbounded query over authoritative history and then calling the result memory.

At minimum, the architecture must distinguish:

```text
autobiographical memory
    Thread-owned recollection formed through the memory authority

bounded recent availability
    context-selection/retrieval over sufficiently recent lived material;
    policy-owned, inspectable, and allowed to decay without becoming memory

record consultation
    an explicit action that consults admissible historical records or another
    participant's account and produces evidence for present cognition
```

Dropping material from ordinary recent availability does not erase history, and Fibre does not canonize a fixed wall-clock horizon such as 72 hours for it.

### How readily a memory comes to mind (accepted by Guy, November 7, 2026)

Every retained memory also has an **availability** — how readily it comes to mind — kept as World policy beside the memory, never as part of it. The recollection, its meaning, its evidence and World history are untouched, and nothing is deleted.

- **Anchored memories do not fade:** those a current interest, stance or identity statement rests on; formative Genesis memories that carry durable meaning; and those whose moments moved its Body most (salience 0.8 or more). Letting an interest or stance go frees its memories to fade.
- **Use refreshes.** A memory the Thread's own cognition cites in a judgment comes back to mind.
- **Unused memories fade in steps:** `accessible → difficult → inaccessible`, one step per interval without use, the interval set by the memory's salience: `3 days × 2^(5 × salience)` (about 6 days at 0.2, 17 at 0.5, 34 at 0.7). Salience is how strongly the memory's moments moved the Body (core `feltIntensity`, the Living Loop), never the reflecting model's opinion; a moment the Thread found a lasting meaning in weighs at least 0.5, so it shapes the Thread and fades no faster than every 17 days.
- **Hard to recall** (`difficult`) memories stay available to deliberate judgment but not to background jobs (noticing, experiencing, contact, reflection's recent memories). **Out of reach** (`inaccessible`) memories reach neither, but remain in World history and the Observatory.
- **Resurfacing:** meeting the same person again raises a faded memory of them one step. Place and subject cues, and a Thread deliberately holding on to a memory, are deferred; so is an inherited tendency setting each Thread's pace.

The review runs before a Thread's delayed reflection, is deterministic and makes no model call.

Record consultation is **not recollection**. If a Thread consults Fibre records, correspondence, another participant's account, or other admissible evidence about the Thread's own past, the result may support a current Thread-authored belief about what happened. That belief must preserve provenance and uncertainty and must not be silently represented as autobiographical memory.

The exact persistence shape for a `belief_about_own_past` or equivalent authority is deferred to the epistemic-access milestone. The semantic boundary is accepted now:

```text
belief about own past != autobiographical memory != historical fact
```

This keeps `not_remembered` meaningful while leaving room for a Thread to investigate its own history.

## Later formation and resurfacing

Because memory formation is constitutive, a later memory formed from surviving admissible evidence is a memory **formed later**. It is not proof that the event had been autobiographically retained at the time.

Fibre should preserve provenance sufficient to distinguish at least these cases conceptually:

- **contemporaneous retention** — autobiographical retention formed at or near the lived event;
- **resurfacing** — a prior retained memory that had become low-accessibility or low-salience becomes available again;
- **later constitution** — autobiographical memory is formed later from admissible evidence and present context even though no retention was constituted earlier.

Resurfacing requires a prior retained memory to resurface. An earlier `not_remembered` outcome therefore cannot later be relabeled as if an old hidden memory had simply been recovered.

Whether and when later-constituted memory may ground durable remembered meaning about the original period remains a separate design question. Fibre must not answer it implicitly through presentation or retrieval code.

## Lived coherence has seams

A Thread's self-account is not required to explain its entire history cleanly. It may omit an event, misunderstand its importance, hold a flattering interpretation contradicted by evidence, remain uncertain, or fail to integrate an experience.

Fibre preserves historical evidence that the current autobiographical account does not accommodate. That gap is valuable personhood evidence rather than a consistency defect to sanitize away.

A generated or developed life is suspiciously authored when every historical event becomes formative, every memory supports the current self-story, or all remembered meanings fit together without residue or contradiction.

The governing vision canon is [`../foundations/interpretive-personhood.md`](../foundations/interpretive-personhood.md).
