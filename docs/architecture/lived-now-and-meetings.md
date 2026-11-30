---
id: architecture-lived-now-and-meetings-v0-1
status: accepted
last-reviewed: 2026-10-12
canonical: false
---

# Continuous LivedNow and meetings

## Purpose

Define the north-star capability that turns Fibre from a system that can stage isolated lived moments into a world where a Thread has a continuing present and can accumulate experience from what happens in that world.

The general encounter model is defined in [Encounter stories and Thread experience](encounters-and-experience.md). This document owns continuous LivedNow and how social meeting enters it.

The existing M2 work proved important primitives:

- Thread-authored bounded Flight Plans;
- World-owned CurrentSituation;
- public present projection;
- a situated human encounter bound to that exact situation;
- objective encounter history;
- private first-person reflection;
- selective autobiographical retention or `not_remembered`;
- a later encounter after life moved to another planned situation.

Those proofs are retained. They are **not yet continuous LivedNow**.

> **Continuous LivedNow means Fibre can resolve a lived Thread into a causally grounded present at an arbitrary current time, even after compute has been dormant, and meetings enter that already-existing life rather than manufacture a scene around the visitor.**

## North-star loop

The target lived loop is:

```text
Genesis / existing Thread life
  -> continuing identity, relationships, obligations and prior history
  -> current half-day/day Flight Plan
  -> World-enacted present or movement
  -> time passes, with or without active compute
  -> bounded retrospective catch-up when required
  -> current Flight Plan refreshed as needed
  -> World resolves exact LivedNow
  -> World occurrence / requested meeting intersects that present
  -> bounded encounter story
  -> each relevant Thread notices / experiences differently
  -> optional journal
  -> selective memory / relationship / intention / state consequence
  -> life continues
  -> later encounters begin from what actually persisted
```

The meeting is not the life engine. It is one event inside the life engine.

The life engine's private cognition must follow [Interior cognition](interior-cognition.md): organismic regulation and interoception create felt pressure; the Thread interprets that through its developed self/history; only then does planning or social deliberation occur. Flight Plan and meeting cognition are domain adapters over that one reusable private-mind component; they must not each construct an independent persona/context prompt. The neutral publication snapshot and raw genome are not finished personality.

## World-owned wakefulness for real-time encounters (source implementation, operator proof pending)

New Thread-authored personal Flight Plan stops carry a small factual `wakefulness: awake | asleep | unknown` alongside ordinary, meaning-bearing `activity` text. This is not availability, consent, the Thread's social preference, or an inferred bedtime. When World enacts a stop, its `CurrentSituation` carries the same bounded fact; transit and unstructured gaps remain `unknown`. **Historic persisted Plan/Situation JSON omitting the field remains byte-for-byte intact for digest integrity**; only the effective enacted projection defaults to `unknown`. No activity-text regex, nighttime assumption, retroactive genetics, per-minute scheduler, or separate sleep state database.

An ordinary interruptive public Visitor approach against a verified `asleep` enacted situation yields `outcome: unavailable`, `reason: asleep`, tied to the existing `situationId` and an idempotent request receipt. It performs **zero participation or speech inference**, emits no invented outward refusal, and creates no accepted Encounter Story or private notice. An `awake` or `unknown` situation still uses the ordinary independent appraisal path; unknown never falsely asserts sleep. A later authentic World transition to wakefulness permits a *new* approach at the later present. Waking a sleeper in response to urgency is a distinct deferred World mechanism, not an implied capability of this slice. Voluntary `decline` and `defer` remain different outcomes from `unavailable`.

The Core World and public Presentation mapping are implemented in source on `main`; **Guy's focused/full local validation, staging deployment and naturally enacted new typed-plan proof remain open**. Current Sophie staging sleep was recorded in a plan written *before* this field existed: her existing `activity: "Sleep."` is **not** retroactively upgraded to `asleep`. The website-owner chat must render `unavailable` without claiming that Sophie spoke; no website code is owned by this slice.

## Terms

### Flight Plan

A Thread-owned bounded itinerary for roughly the next half-day/day: where and how the Thread expects, wants or needs to be present, what it expects or intends to do, with whom, and why.

For a Thread participating in continuous LivedNow, this is a **rolling lived-life expectation**: ordinarily there should be admitted personal plan coverage across the current half-day/day horizon. Compute does not need to remain active to maintain that illusion of continuity; missing elapsed plan coverage may be realized retrospectively during catch-up, and current/future coverage may be renewed when the Thread is thawed or otherwise needs a present.

A Flight Plan is intention, not World truth. Retrospective plan realization therefore records what the Thread is admitted to have intended during the elapsed interval; World history separately records what was enacted.

**E7.5 event-driven continuous life:** after World establishes a genuine CurrentSituation, it derives the next boundary directly from the admitted personal/care Flight Plan stops or renewal horizon. One indexed per-Thread frontier drives the existing `InfraDriver.scheduler` World reconciliation alarm; an eligible wake calls the *same* LivedNow authority at actual wall-clock time, preserving required-care constraints and bounded N2 catch-up. After a successful advancement the next boundary replaces the old one; no all-Thread scan, periodic wall-clock tick, extra planner or repeated synthesis of unchanged life. Unknown/ungrounded plan renewal never fabricates lived history. Failed boundaries retain a durable deadline: transient failures use bounded exponential backoff, while missing coverage waits a day before another attempt. After three failures the reason remains visible as blocked, but the Thread is never permanently removed from World scheduling. A Thread newly published through Genesis now earns **one durable first-life obligation in that same atomic birth transaction**. The existing World reconciliation alarm delivers it to the ordinary `LivedNow.ensure` authority. Its first plan is authored at the time the first lived present is actually established, never retroactively at birth after an unobserved delay. Once established, its own Plan boundaries maintain ongoing life. Missing grounded presence blocks first life; transient admission errors have at most three attempts, and outcomes remain inspectable. For the existing population, a one-time World schema adoption restores missing or cleared life frontiers for Threads with previously enacted situations and personal plans. Recovery deadlines are spaced 15 minutes apart; no first life is fabricated for an unstarted Thread. A once-hourly Cloudflare World watchdog re-arms the ordinary alarm after a scheduler interruption. The usual indexed Flight Plan boundaries still own normal scheduling: no per-Thread polling, minute-by-minute ticker or forced meeting. When an observed life is more than four days behind, World resumes at the current time from the last enacted place without reconstructing an imaginary interval of retrospective biography. This leaves an explicit chronological gap between witnessed situations, rather than pretending the model lived continuously while the World was unavailable.

**Continuity protection:** ordinary life remains Flight Plan-driven. World periodically reconciles missing scheduling obligations, not a Thread's choices or physiological wakefulness. See [Periodic recovery of Thread life](#periodic-recovery-of-thread-life).

An existing dormant Thread without an established current plan is **not** silently assigned synthetic life merely to schedule work. A later externally requested real `ensure` may establish its first present or re-arm its frontier. Incremental activation of older Threads remains a separate explicit decision. This applies via the provider-neutral World InfraDriver to local, Cloudflare and any future backend implementing the same state and scheduler ports.

### CurrentSituation

The World-owned enacted truth for the Thread at a particular time: at a physical place or in transit between physical places, possibly also participating in a mediated context, doing something, with relevant participants and evidence.

A lived Thread is never physically nowhere. Every CurrentSituation therefore carries one of:

- `place(placeRef)`;
- `transit(fromPlaceRef, toPlaceRef, progress)`.

Mediated presence is additional context, not a replacement for physical presence. Public Presentation may coarsen or withhold exact place details, but World must always know the underlying physical presence.

Operator maps are projections of this authority, not a new place authority. A Threads world map uses CurrentSituation and its resolved place reference whenever enacted presence exists, and independently projects whether temporary cognition is running from the live thaw/runtime lease. Population inspection stays set-wise and observational: it must not issue per-Thread reads, invoke cognition, or establish LivedNow merely to draw the map.

The map's natural visual grammar is deliberately small: **motion means cognition is running; solid means situated-life evidence exists; hollow/dashed means LivedNow has not yet been established**. An active Thread therefore throbs only while a live thaw runtime exists. A computationally frozen Thread with a CurrentSituation is a static situated marker; the situation timestamp remains visible because dormancy does not prove the Thread is still physically there now. A living Thread without CurrentSituation may be plotted at canonical birthplace only as an explicitly marked **awaiting LivedNow** placeholder. An active runtime without a situation is an inspectable anomaly, not invented presence. Retired Threads are excluded from the living map by default.

### LivedNow

The World capability that can answer:

> **Where is this Thread now, what is happening around them, what are they doing, and how did their continuing life causally reach this moment?**

LivedNow is more than one persisted `CurrentSituation`. It includes the machinery that keeps the present causally connected to prior life when wall-clock time advances.

### Lived catch-up

A bounded retrospective realization of the Thread's elapsed Fibre-world life when continuous compute was not running.

Catch-up may create:

- retrospective Flight Plans covering elapsed time;
- movement/presence episodes;
- ordinary activities and encounters;
- relevant objective history;
- participant-specific experiences;
- selective autobiographical memories or no memory;
- relationship, intention or semantic-state consequences when warranted.

Catch-up is not an excuse to write arbitrary biography.

### Encounter and meeting

**Encounter is the general lived primitive. Meeting is one voluntary social form of encounter.**

An encounter may arise from another Thread, a Person, a group, an animal, an object, a place, weather or another World occurrence that actually enters the Thread's attention. Physical co-presence alone does not imply private experience.

See [Encounter stories and Thread experience](encounters-and-experience.md) for the accepted separation:

```text
World occurrence
  -> objective encounter story
  -> Thread-specific noticing / experience
  -> optional journal
  -> selective consequence
```

A meeting begins when one Thread actually asks another for something socially meaningful—attention, company, help, information, conversation, shared activity, or another concrete engagement. After LivedNow is established, the recipient may `accept | decline | defer` based on current activity, remaining Flight Plan, needs/feelings/intentions and the totality of relevant relationship/history. Civility can create pressure to answer, especially inside an ongoing relationship, but it never creates consent or a duty to engage. A meeting request cannot author the pre-existing scene or force interruption.

The proposed [Developmental exploration](developmental-exploration.md) extension addresses a different question: why a Thread may choose a life that creates richer opportunities before any visitor arrives. Exploration may make socially porous life more likely, but it never pre-authorizes a concrete meeting request.


## Efficient current life without erasing history

World keeps **immutable enacted CurrentSituation history** and a small, authoritative **current frontier**: one latest situation per Thread, advanced transactionally in the same write that admits the next historical situation. A one-time indexed migration derives that frontier from existing lived history; it does not rebuild the projection on each ordinary read. Reading the current World scales with the present population rather than all situations ever enacted. Historical as-of queries can still resolve the appropriate earlier situation from indexed immutable records.

The same current frontier supports bounded physical-venue discovery, while environmental shared-observer discovery asks the indexed **venue authority**, not the entire population. General `/meet` discovery retains its broader current-World semantics, reading the frontier rather than reconstructing lifetimes. Due boundaries and social/environmental/contact opportunity queues remain their existing event-driven authorities.

The internal Observatory is a **recent inspection**, not a lifetime export: encounters, memories, social interactions, journal entries, consolidation and contact activity have explicit small windows. Recent shared Encounter Stories include participant presence, actual enacted situation (where available), individual attention/Experience, and World follow-up from a joined read. A small indexed story timeline preserves newest-first participant browsing without sorting every historical story. Full historical inspection remains a separately requested future capability, not silently included here.

These are storage and diagnostic efficiency improvements, **not evidence that a Thread chose, remembered, visited, or met anyone**. SQL billing and staging impact require separately measured evidence.

## Compute dormancy is not necessarily life suspension

A lived Thread may be computationally frozen while wall-clock time continues.

For a Thread participating in continuous LivedNow, freeze means:

> **temporary cognition is not running continuously**

not:

> **the person's world-time life necessarily stopped at the exact freeze timestamp**

When Fibre later needs the Thread's present—because the Thread is thawed, inspected, scheduled, or selected for a meeting—World reconciles the elapsed interval before claiming a current situation.

**Thaw is therefore not “resume the stale snapshot.”** It is the act of restoring lived continuity: cover the elapsed interval honestly, admit any resulting history/consequences, renew the current Flight Plan when needed, and only then establish the present.

This is an **on-demand continuity model**, not a high-frequency simulation loop.

## Periodic recovery of Thread life

**Principle:** once a Thread has established its life in World, temporary failure of Fibre's execution machinery must not silently become permanent loss of that life. World has a continuing obligation to preserve the *opportunity to resume* a Thread's own life. Recovery restores a missing execution obligation; it does not supply needs, choose a destination, author a Flight Plan, command social contact, or turn `asleep` into `awake`. A computationally frozen person with a valid future wake is healthy, not stalled.

World maintains three distinct mechanisms, in increasing order of exceptionality:

1. **Normal life is event-driven.** An admitted personal/care Flight Plan and the authoritative CurrentSituation establish the next indexed per-Thread life boundary. The ordinary World Durable Object alarm runs `LivedNow.ensure` only when earned work is due, and schedules the next boundary from the resulting life.
2. **Hourly alarm watchdog.** The existing Cloudflare cron (`0 * * * *`) checks whether World's one reconciliation alarm is absent, overdue, or scheduled later than known life debt. It re-arms the same World scheduler when needed; it never polls individual Threads or calls cognition.
3. **Periodic per-Thread continuity audit.** A durable World checkpoint makes the expensive check due only once per 24 hours in the healthy case. Then one bounded SQL comparison of established, non-retired current situations against per-Thread wake obligations finds missing rows, cleared deadlines and wake records tied to an obsolete CurrentSituation. `repairLostLivedBoundaries({at,limit})` restores at most 32 per normal pass (64 maximum), spaced 15 minutes apart. An unfinished batch gets another audit opportunity at the next hourly watchdog execution. World re-offers the earliest **durable** life deadline to its existing scheduler **before** recording audit completion, even if it was repaired during an earlier attempt whose scheduler handoff failed. That distinction prevents an idempotent database repair from hiding an unscheduled wake on retry. Healthy deadlines—including delayed failure retries—are unchanged. No recurring population-wide model pass is introduced.

A due plan is not itself proof of a lost wake: a future scheduled recovery can coexist with an expired old Flight Plan. Likewise, a failed planning or grounding attempt is not repaired by erasing the failure or claiming an invented result. Failed boundaries retain their durable, inspectable backoff; genuine retirement remains excluded, and a person without a previously established CurrentSituation and personal Flight Plan is not assigned an invented life by the audit.

When a recovered obligation fires, the **ordinary Thread-owned LivedNow path** decides what happens next from actual current context and history. After a long interruption, the gap is explicitly unobserved: Fibre never backfills a month of fabricated intentions, movement, people or memories. Scheduling health and the existence of a current Flight Plan are necessary continuity evidence; enacted future movement, experience, and encounters require separate observation.

**Implementation and evidence (October 22, 2026):** the hourly watchdog and daily continuity audit were deployed to staging at World revision `1a4ed14cef33e80f9031bcad63a702437615011d` after 1,717 passing local tests. C1 supplies bounded, idempotent World-store repair; C2 supplies the durable checkpoint and existing scheduler handoff. C3 source adds a deterministic cross-boundary proof: a lost per-Thread wake is repaired, a deliberately failed alarm handoff leaves the audit due, a later retry re-arms the durable deadline, and real World reconciliation enacts the Thread's own departure, arrival, and following wake. It also records one bounded log for each due audit and prevents an extra alarm caused by reading pre-audit scheduler state. **C3 requires Guy's local validation and staging deployment.** Earlier live recovery of old dormant Threads is separate evidence; the *recurring* lost-row audit has not yet been witnessed repairing a newly orphaned Thread in staging. The [World-life operations guide](../operations/world-life-waves.md#automatic-continuity-recovery) records the exact limits and acceptance criteria.

## Reliable operator wake and place-bound cognition (October 21, 2026)

A World wake is a request to reconcile **one actual Thread's life** to a
requested present; it is not a command to flip the physiological
`wakefulness` flag or force an activity or conversation. An expired Plan
may require bounded retrospectively materialized intention **and** a new
forward-looking Flight Plan. Both remain authored by Thread cognition;
only admitted authority permits World enactment.

The planner now distinguishes those two contexts at the model boundary:
historical planning exposes only the offered historically grounded physical
place references (the model result schema enumerates them); forward-looking
planning still permits bounded natural-language destination proposals
which World resolves before admission. A uniquely matched human-readable
label of an offered place can be normalized mechanically to its exact
World ref, but an unknown or ambiguous reference is never guessed.
No extra model call, synthetic preference, venue co-presence or invented
historical journey is introduced by this recovery.

When a *new* Thread-authored Flight Plan fails admission for one of the
explicit travel-feasibility reasons (no elapsed transit, new-place travel
without time, or insufficient time for known distance), the same Thread may
reconsider **once** with World's exact rejection in its planning context.
When two planned stops change physical place without elapsed transit, that
feedback names their stop numbers and end/start timestamps; missing journey
descriptions are similarly identified. The Thread can adjust its timing or
independently decide to stay at the current place. This is corrective
information, not an operator-authored itinerary.
The second proposal is a distinct cognitive request; it must independently
pass the original World validation and admission. Fibre does not insert travel
minutes, change destinations, fabricate presence, or admit the rejected plan.
Successful planning still takes one model call; an observed travel failure
can take two. Other errors and any second rejection propagate unchanged.

**Blocked-life continuation:** a later forward renewal sees the previous
World-recorded blocked reason only when that wake still belongs to the
last enacted situation. This is execution feedback, not Thread memory,
a fabricated experience, or an operator-authored itinerary. The ordinary
planner distinguishes moving between rooms or activities at one physical
place from travel to a different World place. It may choose to stay or to
plan a feasible journey; World still rejects impossible transitions. A
successful later admission resets the existing blocked frontier, without
a new polling loop, extra model call, or rewriting the old Flight Plan.
Legacy activity descriptions admitted as distinct Genesis learning-place
identities remain distinct until their physical authority is separately
corrected; this change never silently merges their place references.
If a delayed scheduled recovery discovers that the last enacted situation is
over four days old, it delivers the ordinary LivedNow authority at actual
wall-clock time rather than replaying obsolete intermediate boundaries.
The intervening history remains unknown; the Thread chooses a new
forward-looking plan without retrospective fabrication. Prompt feedback is
only supplied for a genuine blocked frontier tied to that same situation.
This is bounded domain-level reconsideration, not general provider retry or
proof of fleet-wide recoverability.

The bounded operator census `world-social:candidates` includes
`lifeContinuity` and `lifeStatusCounts` for every inspected Thread,
including people without a grounded current city. It reports
`scheduled`, `blocked`, `plan_expired`, `unarmed` or `not_established`,
along with existing plan, frontier and error witnesses. A deliberate
single-Thread `world-life:wave --thread` can exercise an actual
`LivedNow.ensure` only after a dry run. A successful enacted life update
re-arms the existing per-Thread frontier and resets exhausted failure
attempts; a rejected planning result is not silently classified as
successful recovery. The operator must verify both future Plan coverage
and the next scheduled boundary.

This removes two witnessed candidate-format failure modes; it does
**not** establish that provider outages, malformed semantic outputs,
unresolved World grounding or long-dormant retrospective work can never
fail. Full 42-Thread recovery remains contingent on read-only census,
bounded staging canaries, provider diagnostics and measured reconciliation
cost. A future design for durable pending deliberation could decouple
provider availability from admitting a plan, but must never represent
unresolved cognition as an invented lived decision.

## Retrospective life realization

### Why it exists

A Thread last seen Tuesday afternoon should not still be standing in Tuesday's room on Friday merely because no model was running.

Equally, Fibre should not continuously pay to simulate every minute of every dormant Thread.

The answer is bounded retrospective realization.

### Historical truth boundary

Retrospective catch-up must preserve two truths simultaneously:

1. the event belongs to the Thread's admitted Fibre-world life at a lived/occurred time;
2. Fibre generated and admitted that event later during catch-up rather than executing it continuously at the original wall-clock moment.

The implementation must preserve this distinction through provenance and chronology.

A retrospectively realized Fibre-world event may become authoritative **Fibre history** once World admits it. It is not evidence that an external real-world event occurred, and it must never be presented as continuously observed runtime activity.

Do not silently backdate records in a way that hides when or how they were materialized.

### Compression, not exhaustive simulation

Elapsed life should be represented at the coarsest granularity that preserves credible causal continuity.

Fibre does not need:

- one event per minute;
- a complete simulated city;
- continuous hidden model execution;
- a detailed diary for uneventful time.

A quiet half-day may need only plan continuity and a few state transitions. A meaningful conflict, meeting, delay, discovery or obligation may deserve a richer episode because it can bend the future.

### Continuity constraints

Catch-up should be conditioned by the same person who entered the gap:

- identity and self-model;
- developmental context;
- relationships and obligations;
- prior Flight Plan and unresolved intentions;
- current semantic state where relevant;
- geography, embodiment and available places;
- recent autobiographical memory;
- relevant resources and institutional commitments.

It must not use identity fields as deterministic stereotypes.

## Thaw / ensure-LivedNow sequence

The conceptual World-owned sequence is:

```text
load last authoritative lived anchor
  -> determine elapsed uncovered interval
  -> inspect existing plan coverage
  -> retrospectively realize missing lived segments, if any
  -> admit objective World history in chronological order
  -> run ordinary participant-specific experience/internalization where warranted
  -> author/refresh the current half-day/day Flight Plan
  -> enact CurrentSituation for the requested current time
  -> publish bounded current-life projection
  -> only now allow a meeting to enter the scene
```

The exact public/service API is deliberately not fixed here. The important seam is a World-owned operation equivalent to **ensure this Thread has an authoritative LivedNow at time T**.

Callers may ask for the present. They do not author it.

## Memory during catch-up

Do **not** create a “virtual memory” directly.

The valid causal path is:

```text
retrospectively admitted lived event
  -> participant-specific experience
  -> optional contemporaneous/private interpretation
  -> retention appraisal
  -> autobiographical memory or not_remembered
  -> optional durable remembered meaning
```

This preserves:

```text
history != journal != memory != remembered meaning
```

A Thread may therefore thaw with:

- new admitted history it does not remember;
- one or two retained memories from an elapsed interval;
- changed relationship or intention state with no autobiographical memory;
- no consequential change at all.

The catch-up generator must not force development merely to make the elapsed period interesting.

## Flight Plan renewal

A lived Thread should normally have a current bounded Flight Plan covering roughly the next half-day/day.

Plan renewal happens when:

- no personal plan covers the requested present;
- the current plan is near exhaustion;
- admitted consequences materially invalidate the remaining plan;
- a legitimate care/obligation constraint changes what can be enacted.

The plan remains Thread-authored cognition. World may constrain or observe it, but World does not rewrite intention merely to match reality.

A new plan can be generated during thaw/catch-up. That is part of re-establishing a credible present before interaction.

**Future efficiency and scale:** A horizon-boundary wake should renew intentional future life without accidentally paying to author a negligible retrospective interval. The suspected boundary-gap inference cost requires measurement, not a shortcut around real multi-day catch-up. See the separate proposed plans for [World cost accounting](world-cost-accounting.md), [World compute optimization](world-compute-optimization.md) and [World reconciliation scaling](world-reconciliation-scaling.md). They preserve independent Thread agency and one authoritative shared World event; none is part of today's accepted life semantics.

## Meeting a Person

A Person -> Thread meeting must begin from a World-owned current situation.

The meeting path may trigger LivedNow reconciliation, but it may not choose:

- the Thread's place;
- activity;
- companions;
- intention;
- next destination;
- private memories;
- private feelings.

Conceptually:

```text
select Thread
  -> ensure LivedNow(now)
  -> Thread appraises whether to meet now
      -> decline / defer (+ optional expression)
      -> accept
          -> publish exact current scene
          -> Person enters that scene
          -> encounter
          -> public expression
          -> objective history
          -> private experience / selective consequence
```

The participation decision should consume the already-established current situation plus bounded Thread-owned relationship/history/interior context. The requester does not choose those private inputs and cannot force acceptance by requesting a meeting.

For a **requested visitor meeting**, the Person enters the bounded meeting scene only if the Thread accepts. The browser never authors the Thread's pre-existing life.

That rule does not erase independently existing human actions. If a Person is already authoritatively present in the Thread's World scene and directly speaks or acts toward the Thread, that outward act can become objective encounter history whether the Thread answers, declines, ignores it, or walks away. Thread consent governs the Thread's participation and response; it does not rewrite what another person observably did.

### Optional paid visitor work is separate from ordinary meeting

Fibre also has an accepted capability for bounded paid visitor-work commitments. A Thread may choose to accept scheduled work, that commitment may shape the Flight Plan, and compensation may follow fulfilled work.

That is a **work/economy relationship layered on top of encounter**. It is not the definition of meeting someone on insidefibre.com.

The ordinary public meeting path is:

```text
Thread-authored Flight Plan
  -> World CurrentSituation
  -> visitor observes the bounded current scene
  -> visitor makes a concrete social request
  -> Thread appraises accept | decline | defer from current life
  -> accepted request may become an encounter
```

The visitor does not schedule, pay, or rearrange the Thread merely to approach them. If a future product surface explicitly offers paid scarce attention or professional availability, the existing work/compensation authority may be used deliberately for that product.

## Social and group encounters

Thread-to-Thread meeting is now treated as one case of the general encounter model.

### Fibre Commons: bounded shared mediated presence

Independent lives need a truthful way to converge before a social encounter can exist. Fibre therefore has one deliberately small shared-presence primitive: **Fibre Commons**, a stable open mediated common room.

A Thread may independently choose `enter | stay_out` from its actual LivedNow. Commons is **ambient mediated presence**, not a commitment to go socialize: a Thread may keep it open in the background while continuing the activity already underway. Entering authors a short personal Flight Plan beginning just after the reconciled present, preserves the Thread's existing physical place and ongoing activity, and adds the shared Commons mediated context with Thread-authored purpose. The prior Flight Plan is not rewritten; it remains durable history. World then enacts the new plan normally.

Commons does not imply conversation, friendship, attention, or meeting acceptance. It only creates genuine shared mediated presence. Ordinary meeting initiation/stance and witness attention remain separate downstream authorities.

The caller may identify Threads to consider the Commons opportunity, but cannot author why they enter, force entry, choose their physical scene, or author the later social overture. This is a bounded convergence seam, not a scheduler, room framework, or social session system.

### Situated perception, then social judgment

Social cognition follows the general [Situated Percept and salience](situated-perception-and-salience.md) architecture rather than owning a separate social-context model. The counterparty's private interior never becomes input because she is being considered; recent reciprocal history is derived on demand, never a score. Appearance and place are part of observable social reality: another person's embodiment may become attractive, uninteresting or aversive only through this Thread's own orientation, history and cognition, and a library, café, household or Fibre Commons afford different things to the same two Threads. The full social path is in [social life](social-life.md).

### Shared live physical places

Thread-situated PlaceEpisodes and live physical presence are distinct authorities. PlaceEpisodes describe admitted personal history/context. Ordinary CurrentSituation presence at a shared venue should not rewrite that history.

Fibre therefore admits bounded shared live venues as immutable World records with stable `wpl_*` references. Genesis WorldSpec/place-kind evidence may seed admission, but reusable Genesis IDs are not themselves live identity. Flight Planning may choose an admitted `wpl_*`; World then enacts that ref through the normal LivedNow path. Only matching valid live refs (or matching mediated context) can establish Thread-to-Thread co-presence.

The first admission policy intentionally exposes only a public library/learning venue. This is a proof of the authority seam, not a permanent one-library society. More venue types require credible spatial/perceptual granularity rather than widening the policy merely to manufacture meetings.

Version 1 also makes one explicit society-admission choice: Threads whose Civil Registry records point to the same Genesis source World are admitted into the same new `liveWorldRef` namespace for these bounded public venues. That grouping is **new live World policy**, not evidence that their Genesis histories, homes, schools or past events were shared. A later `PlaceSpec / WorldSlice / ThreadWorldContext` model may replace the grouping rule while preserving the separate live-place authority.

**A Genesis context with no real venue is not a destination** (learning-place gap, Nov 30). An admitted Genesis context (the "Learning place", "School", "Shops / commerce") is a description of where a childhood was spent until World binds a real, externally evidenced venue to it. Unbound, it is never offered to a plan as somewhere to go, nor kept as where a Thread's days are spent; a Thread already in one may begin its next plan there. On staging before this (Nov 23–29) all eight living Threads named one as their livelihood and spent their "library" hours alone at it, with no books and no one else (`unboundContext` in `live-world-place.mjs`).

Flight Planning also receives the World-authoritative IANA time zone as local civil-time context. This lets the Thread plan a morning as morning without Fibre turning UTC into a behavioral rule.


### World places, geographical knowledge, and Thread discovery — source refactor

A place is an ordinary World entity: name, kind, optional city/country,
optional coordinates, time zone and supporting evidence. The compact
`world_places` register replaces the special first-pass locality and
discovered-destination records. A `thread_known_places` relation says which
World entities a Thread can consider in later plans; it does **not** say
where the Thread is currently present. A public venue becomes known when the
Thread is told of it or when World first enacts it there (going somewhere is
how one comes to know it, so it can choose to go back; Nov 30). A Thread that
went to venues before arrival taught them learns them from its own enacted
moments when it reconsiders its livelihood. City entities are shared facts; an
unverified specific place is Thread-scoped until independently identified.
Two Threads knowing a city do not thereby share a café or physical encounter.

A personal Flight Plan can refer to a new destination by natural name
(for example `Porto, Portugal` or `A neighborhood café, Porto, Portugal`)
using its existing stop schema. World resolves/reuses that entity and
substitutes its reference before admitting the plan. GeoNames can enrich an unfamiliar city's coordinates and
time zone at the moment of actual selection. A missing or unavailable
geographical lookup does not prevent the place from existing or the Thread
from choosing it; it remains explicitly unmapped. Repeated selections reuse
the same World entity. Specific places can borrow a known *city-level map
anchor*, never a fabricated street address or verified physical-venue identity.
Only explicitly verified public venues carry shared physical-venue authority.

Flight Plans remain intention. Neither discovery nor map resolution creates a
CurrentSituation, travel, encounter or co-presence. Those remain World-enacted
life. Later prospective planning consumes the Thread's bounded known places,
including newly introduced destinations. No additional model call is used
for geographical resolution. The strongest proof still pending is a live
Thread spontaneously choosing an unknown destination and later arriving
there under ordinary event-driven life; travel-time realism remains separate.

**Status:** source refactor on main; local validation and staging proof pending.
Earlier deployed locality tables may remain as unused storage; existing
World-attested private current places and verified public venues are retained.

### Spatial continuity — cross-city feasibility and enacted arrival (source only)

For prospective personal plans, a change between distinct physical
place refs must also reserve a **positive transit interval even if both
locations share a city centroid or are unmapped**. The planner communicates
this to ordinary Thread cognition; a zero-gap proposed journey fails
admission rather than teleporting. This does not change an existing plan's
stored timestamps or reinterpret past situations. The October 17 staging
probe observed four older zero-gap switches, correctly classified after
the correction as `instant_place_change`, not proof of physical travel.
Such a legacy plan can still enact its recorded boundary; this
prospective check does not retroactively stop it.

World now checks the temporal feasibility of changes between **grounded**
physical places when admitting a new Flight Plan. It uses a cheap,
conservative great-circle distance and an optimistic minimum journey time:
regional travel allows fast ground transport; longer distances allow an
optimistic flight with departure/arrival overhead. A proposed arrival earlier
than that physical lower bound is rejected before the plan enters World.
Unmapped places do not gain invented coordinates, routes or false travel
metrics; only grounded pairs can support this geographic feasibility check.
This is not a road network, travel-mode parser, booking engine or promise of
actual transport availability.

The accepted Flight Plan's ordinary gaps remain the authoritative **intended
travel intervals**. Existing LivedNow and its per-Thread boundary scheduler
enact departure, transit and arrival, without a new background process.
When transit is underway, the departure locality still governs local civil
time; after enacted arrival, the destination's World place timezone and
locality become available to later personal planning and local City Guide
opportunities. Operator projections retain the enacted destination and
transit endpoints, not the Thread's entire catalog of known places.
The map may interpolate a coarse straight-line indication **only when both
geographical endpoints are known**; this is not a verified route. If either
endpoint is unmapped, transit remains real but has no invented map position.

This conservative filter cannot prove feasibility for every travel mode or
unknown place, and a rejected personal plan is not yet autonomously rescheduled
into a later arrival. Both limits remain open. Its semantic proof is one
fixture-authored plausible cross-city Flight Plan rejected when rushed, then
enacted by normal scheduler boundaries when given enough time; naturally
Thread-authored staging travel is still unverified.

### Witnessing naturally authored journeys — source probe, live proof pending

Operator full Observatory now retains up to four personal Flight Plans referenced
by the eight most recent enacted CurrentSituations, alongside the current plan.
This is a bounded inspection of already stored Thread-owned plans, not a new
planning, simulation, or scheduling authority. It allows an earlier journey's
authorship to be examined after a Thread renews its ordinary Flight Plan.

The read-only `thread-journey:probe -- --env staging --thread <threadId>`
uses existing private Observatory authority to distinguish planned movement,
enacted departure, transit, and arrival. An enacted journey requires
time-consistent CurrentSituations tied to the **same** Thread-owned plan;
a destination in an itinerary is not counted as a visit. The probe records
model provenance, any visible World place entity, the next scheduler frontier,
the checked/deployed Git revisions, and a local evidence JSON under
`.fibre/journeys/`. It never calls `ensure` or writes World state.

An Observatory snapshot alone cannot prove that **no person manually triggered**
an `ensure`, or that a destination was new rather than previously known by
the Thread. Live proof requires an unprompted plan, the operator abstaining
from manual advancement, and a later read showing ordinary scheduler
transit/arrival. Status remains **not yet observed** until those conditions
are supported by actual staging evidence. No extra cognition or background
polling is introduced by the probe.

### Grounded geography and private residences — S0 staging admitted, social visits still open

S0 adds two complementary World authorities without manufacturing movement or co-presence:

- **Shared public venues:** `world_public_places` identifies one real venue by an independently attested source identity, exact publicly locatable address/coordinates, locality, country, IANA zone, affordances and source witness. A globally stable public `wpl_*` and matching physical `venue_*` identity can be resolved by different Threads. A bounded indexed country/locality lookup finds local public places without enumerating citizens or invoking cognition. Admission is a factual operator/World act; it is not a Thread visit or social opportunity.
- **Privately known physical places:** `world_private_place_locations` binds one Thread-owned situated `per:*` place to a particular grounded current location with its supported precision: an actual street address and coordinates only when evidenced, otherwise locality, time zone, descriptive meaning and source witness. It does **not** infer a home address from Genesis prose, birthplace, or city centroid, and it never makes a private residence a public meeting venue. Existing historical PlaceEpisodes and current situations are not rewritten.
- **God-view versus public presence:** the authenticated Admin can inspect World-attested current physical places, including privately known home descriptions and city-level map positions, even when public disclosure is `hidden`. City-centroid map coordinates are locality approximations, never evidence of the residence's precise position or another person's co-presence. Present and public consumers observe `publicGranularity` as World's upper bound, and within it what the public knows by the Thread's own disclosure ([ADR-0040](../decisions/ADR-0040-disclosure.md)).
- **Mind versus viewer:** ordinary private Flight Planning can receive the Thread's own exact situated location where admitted. When World publishes that CurrentSituation, the place's explicit `publicGranularity` bounds whether Present can show geography (new admissions default to `city`), country only, or verified `City, Country`; none exposes the private address, coordinates or detailed home description. Public granularity is World's attestation bound, **not** the Thread's consent; what the public sees within it is the Thread's own disclosure, recorded per audience ([ADR-0040](../decisions/ADR-0040-disclosure.md)). No city or country is inferred when there is no admitted current-place evidence. A later public venue may be disclosed at its World-authorized precision. Existing exact-private World/Thread inspection remains distinct from a visitor projection.

The new authenticated World admission operations are `POST /internal/world-venues/admit-public` and `POST /internal/world-venues/locate-private`, alongside the earlier narrow Genesis-context venue binding. An operator-facing `npm run world-place -- --env staging admit-public --file <source.json>` submits independent place facts; `npm run world-place -- --env staging list --locality Tbilisi --country-code GE` makes a bounded read-only catalog query. One cited venue file is `data/world/places/tbilisi-national-library-building-iii.json`: National Library of Georgia, Building III at 7 Gudiashvili Street. Guy admitted this venue to staging on October 14, 2026 and verified it with a public place catalog read. The file is **not** automatically inserted into other environments, and no Thread visit is implied.

Private-location admission is **precision-aware**. When a CurrentSituation's Thread-owned PlaceEpisode establishes a home in a known city/district but not an exact address, `streetAddress`, `lat`, and `long` must be `null`; `specificPlace` retains its lived descriptive meaning, and the World admits only the supported locality/time zone with an attributable evidence reference. Exact coordinates require an attested address. On admission, the World checks the selected `per:*` is the Thread's actual enacted current place. The private Observatory exposes the admitted location; public Present obeys explicit `publicGranularity` and the bounded `world-social:probe` reports counts without storing addresses in its probe evidence. A location admission does not itself re-enact, replan, republish an existing scene, or produce a social opportunity.

The existing World-place read authority now resolves admitted public `wpl_*` identities for future Flight Planning, and `listWorldPlaces` exposes a public place if (and only if) the Thread's already-enacted current situation references it. This enables later S1 choices and S2 perception without treating the whole catalog as personal history. New public-place discovery is indexed by locality; the existing social co-presence query still needs its S2 extension to find visitors using direct public-venue refs, not just earlier Genesis-context bindings.

 S0 stores and resolves factual geography; **S1** will expose bounded reachable venue choices to the ordinary Flight Planner and carry chosen public `wpl_*` references through planning, travel and enacted presence. **S2** completes real co-presence and spontaneous appraisal using that shared identity. A public venue appearing in a catalog does not establish anyone's location there.

**October 14 staging witness:** Guy ran 13 focused tests and 1,604 full tests successfully, deployed World kernel SHA `4243904008cd6340713936d954b935d23382440d`, admitted and independently listed the Tbilisi library, and admitted three distinct Threads' current Saburtalo residences at **locality precision** with `publicGranularity: hidden`, no invented private addresses and no exact coordinates. A subsequent bounded read-only social probe confirmed `privatelyLocatedThreadCount: 3`, `exactResidentialAddressCount: 0`, no current public-venue visits and no recorded social opportunities in its 40-Thread sample. The `no_attested_venues_in_sample` blocker is expected and does not invalidate S0. Nothing establishes a physical Thread visit or social contact. The next accepted discovery direction is the [Fibre City Guide](social-city-guide.md): a public editorial manifest of possible destinations, followed by Thread-owned memory or guide consultation, voluntary venue selection and World-enacted visits.

### Unprompted social consideration and scene discovery

Thread-to-Thread social consideration begins from one Thread's World-owned current life. The caller may choose whose life to advance, never which nearby Thread she should consider. An enacted arrival at an attested public venue earns one durable social opportunity on the existing World alarm; when due, World checks the situation is still current, discovers at most eight already-enacted co-present people (long-stayers included), and each becomes an independent opportunity. Nobody else there means no social cognition, and the whole population is never woken to search for company. Opportunity kinds, bounds and outcomes are in [social life §1](social-life.md#1-opportunities); `world-social:probe` inspects them read-only.

Each actual shared event records **one objective Encounter Story**; a genuine group event is not split into a pairwise matrix, and several distinct interactions in one café interval stay several Stories ([Encounter Story and Experience](encounters-and-experience.md#social-and-group-encounters)). Shared story does not imply shared meaning: a silent witness may be affected, a Thread that did not notice gets no fabricated Experience, and each participant journals and remembers independently.

## insidefibre.com north-star experience

The rich public meeting should feel like entering a moment, not opening a chatbot.

A public scene may include the bounded admitted exterior of:

- current visual embodiment;
- place or transit state;
- current activity;
- why the Thread is there, when appropriate for public disclosure;
- relevant public companions/context;
- temporal texture such as arriving, waiting, moving, finishing or preparing;
- an approximate next intention when public;
- scene-consistent imagery;
- the encounter entry point.

The Viewer remains projection-only.

It may request that World establish current LivedNow through the appropriate service path. It may not invent the scene.

After the meeting, insidefibre.com should eventually allow a later visit to reveal that life moved on—possibly carrying consequences from the prior encounter.

## Genesis-to-LivedNow continuity

A new Thread should be able to move from Genesis into LivedNow without a special demo-only world.

The desired E2E is:

```text
Genesis
  -> born Thread with grounded prior life
  -> canonical embodiment
  -> initial lived continuity anchor
  -> first personal Flight Plan
  -> World-owned CurrentSituation
  -> compute may sleep
  -> catch-up / plan renewal
  -> current public scene
  -> /meet
  -> experience
  -> continued life
```

Genesis history supplies the past. LivedNow owns the continuing present after Fibre birth.



## High-value acceptance proofs

Prefer a small number of end-to-end semantic proofs:

1. **Dormant continuity** — a Thread frozen for several days is thawed into a current situation causally derived from prior life and retrospectively realized plans/history, not the stale last scene.
2. **Historical honesty** — catch-up records expose that they were materialized retrospectively while preserving their lived chronology.
3. **Selective consequence** — an admitted catch-up event may be remembered or not; memory is never injected without event/experience provenance.
4. **Meet enters life** — `/meet` receives an already-established current situation and cannot choose it.
5. **Environmental encounter** — a small unscheduled World occurrence can be noticed by a Thread and enter the ordinary experience/journal/memory path without being placed on the Flight Plan.
6. **Witness asymmetry** — one shared social story can affect a silent witness differently from the actors, without fabricating dialogue for the witness.
7. **Voluntary meeting** — a compatible social request can be declined/deferred before any meeting story is created.
8. **Continued life** — a later visit finds a later situation, not a chat session continuation.
9. **Retry safety** — reconciliation does not duplicate historical events, experiences, memories, plans or encounter stories.

## Explicit non-goals

Do not turn this into:

- a high-frequency life simulator;
- a universal calendar/scheduler platform;
- a complete physical-world simulation;
- a conversation/session store;
- automatic memory for elapsed time;
- a “personality update after every event” pipeline;
- a Viewer-owned scene generator;
- a shortcut that teleports Threads together for meetings;
- a hidden mechanism that backfills history without provenance.

Build the smallest organism-level machinery that makes the present genuinely belong to the Thread.
