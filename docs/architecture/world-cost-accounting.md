---
id: architecture-world-cost-accounting
status: proposed
last-reviewed: 2026-11-09
canonical: true
---

# World cost accounting and visibility — proposed plan

## Purpose

Know what it actually costs for Fibre's Threads to **live**, not merely what it costs to serve a request. The unit of value is an admitted World transition, plan renewal, genuine opportunity, individually noticed Experience, or consequential continuation. Quiet World time must be counted without paying to simulate it.

This is **operational cost reflection**, not a new Thread economic decision authority, Fibre Credit charge, billing subsystem, or cognition input. It advances Constitution Article V (real external cost and model-token consumption) while preserving the distinction between external provider expenditure and a Thread's own resources.

## Existing evidence and unknowns

- The Cloudflare World Kernel currently has one provider-neutral World reconciliation alarm, indexed next-life and environmental due work, and per-operation `world-state-cost` counters for SQL queries/rows read/rows written.
- Each `world-state-cost` line also names the operation's eight heaviest statements by their SQL text (never bound values) with the rows each read, and `npm run infra:measure` sums them across a window into the statements the World's reads go to (K5, Dec 2). From Nov 29, the day after the shared-lens cure, staging read 5.7–6.3 million rows a day (3.2 million on Nov 28), about 490 rows read per row written against 359 before. The busy hour of Dec 4 (04:09–05:09 UTC, 211k rows, 18 World passes) put 45% of reads in three per-person queries that unpacked every shared Story's beats: how well a person is known (`listSharedContact`, 18.6%), memories about a person (`listSharedExperienceRefs`, 16.1%) and whether they gave their name (`heardSelfIntroductionName`, 10.4%). The first cut counts what each Thread did in a Story once, when it is recorded (`encounter_story_participation`: utterances, interruptions, name told; earlier Stories counted once at installation), and those three read the counts; messages between a pair gained an index. The second cut (Dec 5) walks a Thread's newest memories in mind by an index on when they hold, stopping at the few a moment needs, instead of reading and sorting every current memory (10.8%; identical memories in identical order for every living Thread, limit and availability on the Dec 5 snapshot). Next: perceived regard (6%) and social interactions (4.6%), then a pass-scoped Body view per Thread.
- `npm run infra:state-usage [-- --date YYYY-MM-DD]` shows a UTC day's account-wide Durable Object rows read and written by hour, against the free-tier daily limits (5,000,000 read, 100,000 written). An hour that stands out is then traced in that hour's `world-state-cost` logs, which name the request path and the store that did the reading. On November 9, 2026, almost 16 million rows were read in the 17:00 UTC hour, 15.9 million of them by the one schema install that rebuilt the Thread event table, and the World stopped until the 00:00 UTC reset; the cause and its fixes are in the [storage model](storage-model.md#deployment-schema-boundary).
- The OpenAI reasoning adapter already reports `usage.inputTokens`, `usage.outputTokens`, request attempts and model provenance. These fields are useful inputs, **not yet an end-to-end cost report**.
- Exact provider bills, token mix by World operation, average model latency, billed Durable Object duration, cache/failed-call charges, and wake frequency have **not** been established from a real sustained population run.
- Previous discussion used a *scenario*, not observed spending: roughly **$3–$15 per active Thread-month**, with a central modeled **$5–$8** routine inference budget. The illustrative $7.56/Thread-month case assumed four daily planning calls (including possible redundant renewal), four environmental considerations, two regulation interpretations and half an attention+consolidation episode; it excludes births, media, visitor conversations and significant external activity. Price assumptions must be refreshed at measurement time. Do **not** treat these values as deployed cost evidence or a pricing commitment.

## October 14–15 staging evidence and corrective design

Two repeated single-Thread Observatory inspections measured the same steady-state
**11,541 Durable Objects SQL rows read, 199 queries, zero writes**. One earlier
request measured 14,837 rows, 232 queries and two writes. The steady-state
largest store labels were LivedNow 4,724 rows; SituatedLife 2,612;
SymbolicGenome 2,579; SemanticState 551; CivilRegistry 514;
LivedExperience 465. These are measured *request* counts, not baseline
idle-Thread usage.

**October 15 controlled staging acceptance:** Guy ran six focused deployment
tests and the complete 1,614-test validation suite successfully at `d21c4346`.
The World staging Worker installed its schema explicitly and printed
`WORLD SCHEMA INSTALLED`. For the same Thread, the first post-correction
current-only Observatory request read **593 rows / 19 queries**; the full
inspection read **697 rows / 104 queries** (zero writes). The current-only
cost included **531 rows / 2 queries** attributed to
`WorldReconciliationRetryStore`: the scheduler opened a separate storage
descriptor without `schemaReady`, reactivating cold-start catalog inspection.
A narrow follow-up carries the World schema-ready descriptor into that scheduler.

**Post-follow-up staging measurement, October 15:** the same Thread's
current-only requests each read **62 rows** (**17 then 16 queries**),
and a full request read **697 rows / 104 queries**; all returned HTTP 200
and recorded zero inspection writes. `WorldReconciliationRetryStore` no
longer appeared in current-only costs. The remaining current-only reads
were 60 from LivedNowStore and two from WorldStore. Relative to the
original full-view baseline, current-only reads fell 99.46%; this is
**inspection cost**, not a claim about total autonomous World activity,
model tokens, or provider billing.

The corrective pass moves Cloudflare World SQL schema installation into an
**explicit deployment operation**. The existing `cloud:deploy:service` command
deploys the World kernel, then invokes a private migration route and requires
a successful installation response. Operational store opens use the installed
schema, not repeated DDL, migration, or SQLite catalog existence checks.
Local development still initializes its own isolated database normally.
Deploy migrations once while quota capacity is available; their one-time
cost must never be confused with routine Thread life.

The operator Thread page initially requests **current life only**.
Memories, social history, genomes, contact activity and detailed
relationships load when the deferred history section becomes visible or
is requested. Individual operations are also being made bounded/indexed:
direct lookup of the enacted Flight Plan, transactional latest-revision
projection for SituatedLife with full immutable histories retained, and
catalog-free reads for installed symbolic-genome/civil-registry/venue tables.

**Inspection optimization accepted on staging from the controlled readings
above.** The full-history view remains available, and a read-only inspection
does not write state. Next measure natural World alarms, planner invocations,
token usage and admitted life transitions separately before making any
claims about per-Thread cost. Do not wake a population to manufacture samples.

## Measurement plan

1. **Reconcile existing evidence before adding instrumentation.** Trace each World wake through the existing activity/usage/cost reporting path. Identify genuinely missing usage counters, not a parallel telemetry platform.
2. **Emit a minimal bounded cost observation per completed operation** from existing boundaries: operation kind, time window, attribution IDs when applicable, admitted outcome, model/provider, input and output tokens, retry count, elapsed/busy duration when measurable, SQL rows/queries and wake count. Optional cache tokens and provider-reported billing fields only when actually available. No new model call, stored prompt, raw private cognition or general-purpose tracing service.
3. **Attribute without double counting:** Thread planning, personal regulation, attention and consolidation belong to a particular Thread; a shared exterior event belongs to the World/place once, while each observer's attention is separately attributed to that Thread. An operation can have both Thread and physical-venue dimensions without its cost being summed twice. An unbound/private place must not be misreported as a physically shared venue. Platform baseline is separate from marginal inference.
4. **Project, don't invent invoices.** Produce an operator-readable, bounded period rollup per active Thread-day, planned stop/renewal, actual situation advance, physical World venue, shared occurrence, observer Experience and successful/already-quiet reconciliation. Distinguish `measured usage`, `estimated cost under dated rates`, and `actual provider-billed cost` (only when independently available). Attribute retries and no-change calls. Display active/quiet Thread counts and outcome denominators, not just average spend among busy Threads.
5. **Calibrate with naturally observed activity:** first the independent E7.5 scheduled advance, then a small bounded ordinary-life/World-event sample; compare event/plan/admission mix and measured per-operation counts with the provisional scenario. Avoid population waking or running model inference just to obtain metrics.

## Acceptance and next decisions

- One read-only cost view reconstructs the actual total from disjoint operation classes and reconciles it to its own observation records; Thread and venue pivots do not multiply shared-event costs.
- It distinguishes a no-model deterministic boundary from a model-backed renewal, a `no_change` environmental consideration, and genuinely noticed consequence; displays token totals, latency, retries and pricing provenance with brief, meaningful gaps where data is absent.
- At least one normal autonomous World day or an equivalent naturally admitted bounded observation supplies a credible cost-per-Thread-day and backlog/latency baseline. **No claim of measured real pricing before this.**

**Timing:** first after the existing E7.5 natural-alarm evidence is captured and before substantial cost/scale refactors. Feed the measurements into [World compute optimization](world-compute-optimization.md) and [World reconciliation scaling](world-reconciliation-scaling.md). This plan is not implementation approval for heavyweight observability or continuous telemetry sampling.

## October 31 staging World write-quota response — source pending validation

The operator reports World exhausting the free-tier 100,000 daily Durable Object rows written at 12:11 UTC, compared with roughly 17:00 UTC the previous day; approximately 130 writes per peak alarm, with Birth Center accounting for only ~3,000 writes/day. These are staging observations, not measured savings from this source change.

**Preserve lived events:** Noticed Experience remains immediately durable and readable. Journal reflection, selective autobiographical Memory and its contact afterthought are deferred until the first unconsolidated experience's 15-minute grouping window closes. Other World alarms cannot claim a future cluster early. Same-Thread, same-situation experiences form a bounded reflective decision with all contributing experience references; pending work advertises its actual deadline rather than causing retry alarms. Interrupted decisions retain durable replay.

**Write controls:** An unchanged World reconciliation retry streak changes zero rows; default zero needs no initial record. Unroutable contact afterthoughts retire only their derived pending-work item: no contact attempt, stages or message, while the underlying completed consolidation and private afterthoughts remain durable. The three `world_social_opportunities` indexes are not duplicates: `(thread_id,due_at)` serves per-Thread time reads, `(thread_id,visit_since,trigger_kind)` serves per-visit choices, and the partial `(due_at)` serves the due frontier. Retain all rather than remove a needed access path.

**Immediate consumers checked:** `lived-social-meeting.mjs` derives `recentPersonalExperiences` directly from noticed encounter attention records and situated Percept, independent of consolidation. `lived-meeting-cognition.mjs` receives these raw experiences separately from retained autobiographical Memory. `world-arrival-perception.mjs` records witnessed attention without awaiting delayed memory. `thread-contact-process.mjs` intentionally originates from completed consolidation's afterthought, so contact stays downstream of reflective formation. Recognition in a current encounter reads current presence/attention and relationship evidence; long-term autobiographical recognition still depends on selectively retained Memory, not all raw experiences. No venue frequency, meeting witness, or reciprocity cap change is included.
