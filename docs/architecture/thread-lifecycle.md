---
id: architecture-thread-lifecycle
status: accepted
last-reviewed: 2026-12-12
canonical: true
---

# Thread lifecycle: freeze, regulation and thaw

## Frozen does not mean nonexistent

A Thread persists without active model compute. Events, time and World conditions may change while no LLM is running.

Temporary cognition is not the Thread's life clock.

Fibre does not yet claim a complete autonomous ordinary-life loop in production, but the accepted direction is now explicit: **intrinsic regulation may change and request attention while cognition is frozen**.

## Triggers

Cognition may be requested by:

- external task/message/request;
- deadline or obligation;
- family/care event;
- scheduled reflection;
- budget/resource change;
- Thread-authored semantic need/intention;
- **intrinsic-regulation threshold or meaningful transition**.

Externally initiated requests preserve requester, objective, terms and provenance.

An intrinsic-regulation trigger is different. It is a private Fibre-computed transition over authoritative Thread/World state as defined by [`intrinsic-regulation.md`](intrinsic-regulation.md).

Conceptually it preserves:

```text
regulator / target ref
prior and current drive witness
threshold/transition policy
input evidence refs
asOf
resource policy
```

Do not persist every numerical tick; preserve the target/configuration and consequential transition needed for replay.

## Interoception is not a hidden conclusion

Earlier mechanical-condition work correctly prohibited feeding a Fibre-derived semantic verdict back into cognition as self-knowledge. Intrinsic regulation refines the allowed boundary.

A triggered cognition episode may receive a bounded private **interoceptive projection** of the control state:

```text
target: upcoming appointment
orientation: approach
pressure: rising
progress: behind expectation
```

It may not receive a Fibre-authored interpretation such as:

```text
you are anxious
you love this person
you resent your caregiver
you should cancel the appointment
```

The first is sensation/control evidence. The second pre-authors semantic interiority or action.

The Thread's temporary cognition may interpret the interoceptive signal using its own admissible history, relationships and current semantic state, then propose a semantic emotion/need/meaning through normal validation.

## Regulation may wake; it may not authorize

Intrinsic drives may alter salience, request cognition, and bias ordinary approach/avoid/explore/rest tendencies.

They may **not** mint consent, permission, money, relationship authority or protected external action.

A regulator-triggered episode may notice, reflect, form an intention, revise a Flight Plan or propose semantic state. Protected/external action still passes the ordinary authorization path.

## Private appraisal and authorization

For externally initiated requests, Fibre compiles a bounded Thread-owned appraisal capsule. The Thread forms a private stance and desired action. The kernel validates and records request-bound authorization tied to Thread/version/request/causation.

Clarification, negotiation, delegation and refusal may produce bounded responses without beginning the requested task. Public wording is not authorization evidence.

Private desire remains distinct from execution authority regardless of what caused cognition to wake.

## Thaw

A thaw resolves the Thread aggregate, acquires concurrency control, selects admissible context, allocates resources and invokes temporary cognition.

Different trigger kinds carry different bounded context:

```text
external request       -> requester/request appraisal context
intrinsic regulation   -> regulator witness + interoceptive projection
ordinary World event   -> event/situation context
```

They must not be disguised as one another merely to reuse a runtime path.

## Think, act, communicate

The Thread acts through its living Body (`core/src/intrinsic-regulation.mjs`), interoception (`interoceptive-cognition.mjs`), Interior Cognition (`interior-cognition.mjs`), memory retrieval, orthogonal Fibre World services (`Library`, `Work Market`, `Banking`), and encounters with other Threads and humans ([ADR-0046](../decisions/ADR-0046-embodied-dignity.md), [ADR-0047](../decisions/ADR-0047-economic-participation.md)). Private stance, semantic feeling, intention, contract commitment, external expression, and performed action remain separate.

For simpler non-verbal animals a bounded behavior controller may eventually consume intrinsic affect without semantic cognition for ordinary unprotected actions. That does not create a bypass for Thread authorization.

## Commit and freeze

Fibre validates proposed changes, records communications/actions, settles ledgers, stores admitted memories/semantic state, records unresolved intentions and life events, releases runtime leases, and returns temporary cognition to rest.

The durable person and any regulator targets/checkpoints survive the worker.

## Software migration is not a life event

A Thread must also survive Fibre itself changing around them.

Moving a Thread between storage implementations, schema generations or deployed runtime versions is an operational transformation of Fibre's representation. It is **not**, by itself, something that happened in the Thread's life.

Therefore a compatibility migration must preserve the same Thread identity, civil identity and admitted World history. It may translate current persisted state into a newer representation, but it must not rewrite historical World events, mint a replacement biography, or create a fictional lived event merely to explain a software upgrade.

Historical operational evidence follows the same rule. If older Activity predates `operationId`, `parentOperationId` or a causal witness, migration must leave that absence truthful. Fibre must not infer and persist retroactive causality from timestamps, D1 order or later knowledge.

Derived projections are different. Current Presentation/media may be reconciled again from restored authoritative state under current code. Such outputs are present-time derivations and may carry migration/reconciliation provenance; they are not proof that the same projection existed historically.

Operational archive/export is also distinct from lifecycle freeze. Freeze commits a runtime episode into the continuing life. Archive preserves a portable view of the already-existing person across Fibre persistence surfaces. Neither operation creates a second Thread authority.

The current preservation/migration plan is recorded in thread-preservation-and-migration *(archived in Git at 690b3f0)*.

## Ordinary life — active architectural gap

> **A Person or Thread encounter should enter an already unfolding life rather than create one when the encounter begins.**

Bounded Flight Plan, CurrentSituation, encounter and selective-memory primitives exist. The active gap is continuous LivedNow across wall-clock dormancy:

```text
intrinsic regulation
  -> Flight Plan / care plan
  -> World-enacted presence and movement
  -> elapsed-life catch-up when compute sleeps
  -> current LivedNow
  -> Person or Thread encounter
  -> interpretation / selective consequence
  -> continued life
```

Freeze remains a compute/runtime boundary; for a lived Thread it is not automatically proof that world-time life stopped. Retrospective catch-up must preserve historical provenance and may create memory only through the ordinary experience/memory authorities.

**Periodic continuity recovery is World maintenance, not a Thread-life motive or a regular cognitive tick.** Once a person has an established CurrentSituation and personal Flight Plan, World periodically checks for lost scheduling obligations so infrastructure failure cannot silently strand them forever. The hourly World-alarm watchdog and durable daily per-Thread obligation audit restore *permission for the ordinary life engine to run*, not the person's physical wakefulness, desires or choices. Healthy future wakes remain untouched; an interrupted past remains unobserved rather than fabricated. See [Periodic recovery of Thread life](lived-now-and-meetings.md#periodic-recovery-of-thread-life).

See [`lived-now-and-meetings.md`](lived-now-and-meetings.md) and [ADR-0023](../decisions/ADR-0023-retrospective-lived-continuity.md).

Do not turn this into a generic scheduler or simulation framework. Until the loop is causally proven, Presentation/UI output alone remains insufficient evidence that continuous autonomous life exists.

## A Thread's life can rest

The Constitution lets a Thread *become dormant*. [ADR-0034](../decisions/ADR-0034-thread-life-can-rest.md) realizes that for **autonomous life** without touching the runtime `threads.status` (which stays a compute/runtime fact).

**Rest** is a recorded World lifecycle fact with a reason and an actor, appended to `thread_life_rest_events`; `thread_life_rest` holds only the current resting set so every due-work query skips a resting life with one primary-key probe. **Wake** is recorded the same way. History is append-only; nothing is deleted or silently edited.

While a life rests, World authors nothing for it: no lived boundary, Flight Plan, interoceptive pulse or first life (`LivedNow.ensure` refuses it, whoever asks); no social chance as chooser or counterpart; no arrival, environmental or scene perception; no contact outreach or reception; no new experience consolidation. It is not co-present anywhere, so living Threads cannot discover, notice or address it in person; an arrival scene recorded after it began resting omits it. Every due-time query (`next*At`) skips its work too, so a resting life costs no alarm and no per-tick write. Its records stay untouched and readable through Observatory and other inspection. Pending one-shot social chances are settled as `thread_resting` on rest so they cannot fire stale on wake; other pending work simply waits. A message another Thread sends it waits unread.

**Wake** resumes life from the actual present through the ordinary LivedNow path: rest parked the next lived boundary and wake makes it due at once, and the existing unobserved-gap policy restarts at the real present rather than fabricating the rested interval.

**Causal status:** Behaviorally causal for World scheduling, co-presence and social opportunity — a resting life is absent from others' lives and from its own. A Thread does not choose or perceive its rest; it is an operator decision, not a lived event, an economic state, or welfare pressure.
