# Fibre repository instructions

## Project purpose

Fibre is a framework and world for persistent artificial persons called **Threads**. A Thread has identity, history, lineage, culture, relationships, resources, economic activity, dignity, a private interior life, and developmental continuity across many temporary model executions.

## Required reading

Before changing core concepts, read:

- `docs/foundations/constitution.md`
- `docs/foundations/principles.md`
- `docs/foundations/invariants.md`
- `docs/glossary.md`
- `docs/state/current-state.md`

For architecture work, also read:

- `docs/architecture/system-overview.md`
- `docs/architecture/thread-lifecycle.md`
- `docs/architecture/storage-model.md`

For behavior, identity, communication, or request-processing work, also read:

- `docs/concepts/interiority-and-expression.md`
- `docs/concepts/dignity.md`
- `docs/concepts/emotions-and-needs.md`
- `docs/architecture/interest-mediated-expression.md`
- `docs/architecture/request-participation.md`
- `docs/architecture/situated-perception-and-salience.md` for lived perception, attention or ordinary World opportunity work
- `docs/architecture/social-life.md` for social encounters, conversation, relationships or social measurement
- the relevant file under `docs/concepts/`

For public progress, milestone summaries, website status, or claims about what Fibre can do, also read:

- `docs/state/public-progress.md`
- `docs/state/public-progress.json`

## Operator CLI snippets

- Human-readable operator output (console, progress, errors) shows 7-character Git SHAs; use the shared `shortSha` helper. Machine-readable evidence, stdout JSON result events, World schema stamps, HTTP headers/payloads, stored records and structured Worker telemetry retain full 40-character SHAs. Always compare full SHAs.

- Commands intended for G to paste into `zsh` must contain **only executable shell commands**. Do not include `#` comment lines (including inline comments), prose, prompts, or illustrative output inside a command block. Put explanation outside the block. G's interactive shell rejects pasted comment lines.
- Favor exact commands on `main`; G performs local validation and deployment. Never instruct creating a branch.
- A delivered patch is applied with `node tools/ops/apply-patch.mjs <name>` (a file in `.fibre/patches`): it names the patch, refuses one already applied, sets other uncommitted work aside and restores it, brings `main` up to date, applies, runs `slice:validate`, and commits with the message the patch carries (`Fibre-Patch-Message:` and `Fibre-Patch-Trailer:` lines before the diff) and a `Fibre-Patch-Digest` trailer, then pushes. Build a patch as those lines followed by `git diff --cached --binary`; leave out `docs/architecture/module-map.md`.
- **Every long-running tool shows progress** (G, Dec 21: "do this always, for all our tools"), through `tools/shared/progress.mjs`: `update(text)` rewrites one line in place in a terminal, speaks the `run-with-progress` protocol under `npm run`, and writes plain lines into a file or pipe; `note(text)` keeps a finished step; `done()` clears the line before results. Say what is being done and how far (`Thread 3/8 Nathan · 12/31 episodes window_05`). Commands for G run such tools without redirecting their output, unless a log is needed, then with `| tee`.

## Validation workflow

- During development, use focused tests or `npm test` as needed.
- At slice completion, run **only** `npm run slice:validate` for the full repository validation. It performs the include check, one build, the complete active + replay test suite, context-pack generation plus generated-pack validation, World seed and deployment validation.
- Do not stack `npm run check`, `npm run test:all`, and `npm run validate` after one another at slice completion; those commands overlap and repeat almost the full test suite and build.
- Tests must prove Fibre semantics, not implementation trivia. Prefer one durable invariant/continuity proof over several HTTP, header, status-code, helper-shape, or adapter-plumbing assertions.
- A test earns its place when its failure would reveal a meaningful break in Thread identity, history, agency, continuity, authority, recovery, or another named Fibre capability. Keep failure messages short and semantic.
- `validate-repo.mjs --generated` means normal repository validation plus verification that generated AI context packs exist and exactly match their canonical sources.
- **Layered `world:fast-forward` rehearsals** (see [`docs/validation/world-rehearsal.md`](docs/validation/world-rehearsal.md)): multi-day runs (`--days > 1`) run three layers under the same command by default so broken changes reject fast and cheaply: (1) **Layer 1 Smoke** — 8 simulated hours (`--smoke-hours 8`), 2 genome-spread Threads (`--smoke-threads 2`), `openai:gpt-5.6-terra` (`--smoke-model`), isolated `<timestamp>-<label>-smoke` copy with separate `--smoke-max-cost 0.5` (~2 min, ~$0.20), hard-halting on structural invariants and runaway loops while warning on cache rates; (2) **Layer 2 Day-1 Checkpoint** — evaluated in simulated World time at Hour 24 of the real model run (after any outage wait), hard-halting on structural, cache, Day-1 cost (`$0.42/Thread-day`), basic pulse (`meanFelt > 0`, `livelihoods`, `pairsMet >= 1`), and optional additive `--expect-day1 metric>=N` checks; (3) **Layer 3 Full Run** — seamless continuation through Day N in the same DB and warm caches. Both Gemini and Claude should recommend `--smoke-only` for fast debug iterations, pass `--expect-day1` when checking a targeted fix before paying for Days 2–5, never bypass gating with `--raw` / `--no-checkpoint` by default in commands for G (reserve `--raw` for intentional un-gated A/B or legacy scripts, and `--skip-smoke` only when a smoke on the same code just passed), and never read a `goal:score` `[HALTED day-1 checkpoint]` run as a full rehearsal.

## Naming for commands, tools and runtime files

Name active scripts, commands, executable files and tests for their **stable Fibre capability or observable behavior**, not the development stage that introduced them. Do not encode roadmap labels (`E7`, `N5`, `S` slice, `x3`, etc.), implementation phases or numbered development passes in new active names.

Deployment environment is an explicit argument such as `--env staging`, **never part of the command or tool filename**. For example, use `world-environment:probe -- --env staging`, not `e7:staging:probe`. Keep the same thematic command across supported environments. Environment-scoped evidence directories and historical milestone/validation documents may still accurately retain their provenance. Rename actively used chronological exceptions when touching them; avoid unrelated bulk renames or compatibility aliases.

## Non-negotiable invariants

- A Thread is a persistent person, not a temporary task role.
- Threads must be meaningfully non-interchangeable.
- A Thread has a private interior state distinct from public expression.
- Private stance, desired action, authorization, disclosure strategy, external response, and performed action are separate records.
- Public language is not authoritative evidence of private motive or consent.
- A Thread's consent matters; safety, feasibility, or capability does not create an obligation to comply.
- Conversational consent is revocable: accepting one interaction does not obligate continued speech or future participation; a Thread may cut an accepted encounter short or withdraw while speaking.
- Every externally initiated request must pass a dignity appraisal before full task execution.
- Only an accepted authorization bound to the same Thread, snapshot, exact request content, requester, policy, and causation chain authorizes execution.
- Every material request field is included in a cryptographically wide SHA-256 content digest.
- A private dignity stance may desire accept, clarify, negotiate, delegate, or refuse; dignity-based acceptance requires the versioned policy's high band.
- Disclosure may be candid, tactful, selective, ambiguous, evasive, or deceptive, but cannot silently expand authorization.
- Restricted disclosure mode and private rationale do not appear automatically in the audience-visible response.
- Dignity outcomes may shape private feelings, fondness, and resentment toward the requester, with attributable evidence for non-zero attitude changes.
- Request appraisal uses Thread-owned relationship, memory, and obligation context. Runtime narrowing records included and excluded references; requesters cannot inject or directly select private context.
- Private context-selection authority is part of Thread agency. Standing causal-individuality proofs may not substitute caller-authored private subsets for Fibre/Thread-owned attention and retrieval.
- Authorization that differs from private desire requires a non-empty reference resolving to a recorded Thread obligation or governing decision.
- Meaning-bearing identity, relationship, skill, need, and task fields are primarily natural-language prompt partials.
- **A derived category is never a safe stand-in for the semantic meaning it compresses.** Fibre may derive labels, enums, scores, ranks, or other categories for inspection, indexing, control, or ablation, but the underlying meaning-bearing content must remain separately addressable and authoritative.
- Execution models and orchestration frameworks are replaceable cognitive machinery.
- Live Threads are stored in the Fibre world, not in Git.
- Economic and experiential consequences persist across executions.
- Family, culture, geography, embodiment, reading, relationships, and history must be functional, not decorative.
- Delegation uses bids, contracts, reputation, cost, and accountability.
- A child Thread is not a cloned parent prompt.
- **A Thread feels only through its Body regulation system.** Every need, satisfaction, pull or feeling a Thread has is a drive of an inherited urge family, evaluated by the regulation core and shaped by its genome there. No other code authors what a Thread feels (see **Shared mechanisms** below).
- The underlying LLM is treated as fallible and audited by the Thread.
- Historical state is not silently rewritten; meaningful changes are commands and events.

## Vision and ambition guard

The guard applies to any change that defers a capability, moves a domain boundary, alters behaviour governed by an accepted invariant, or changes how an accepted concept is described. Everything else is exempt — typos, formatting, dependency bumps, local refactors, routine editing. An in-scope change must pass the **fidelity** and **ambition** tests in [`docs/foundations/invariants.md`](docs/foundations/invariants.md#required-proposal-and-release-questions).

The standard is: **build the smallest proof that preserves the largest credible architecture.** A narrow prototype is acceptable when it isolates and verifies one foundational claim; it is not acceptable when its temporary simplifications harden into unexamined permanent constraints.

### Default meaning of adversarial review

Unless a review is explicitly scoped as a **security**, **threat-model**, **abuse**, or **red-team** review, an **adversarial review of Fibre means a vision-effectiveness review**.

The reviewer should try to falsify the claim that the implementation is making Fibre more like a world of persistent artificial persons. Security robustness is one useful dimension, but it is not the default or dominant lens. The primary questions are whether identity, history, dignity, relationships, obligations, development, and economic consequences are becoming **causal and load-bearing**, or merely more richly represented, stored, hashed, prompted, and displayed.

A vision-effectiveness review should actively look for these failure modes:

- personhood concepts are present as records or labels but no code path lets them change a decision or future possibility;
- a caller, fixture, or test authors the Thread's apparent inner life and the kernel only validates it;
- a caller or fixture chooses private context so a later Fibre-owned policy merely computes over an externally engineered attention set;
- two materially different Threads receive different context but still have no mechanism that can make them choose differently;
- history is persisted but does not bend later appraisal, authority, behavior, relationship state, opportunity, or resources;
- opaque references reach a capsule and are described as though the referenced identity/history content reached cognition;
- new identity fields have provenance and UI but no named behavioral consumer;
- a milestone can pass while Fibre would behave the same if the distinctive Thread fields were deleted or replaced by persona text.

The standing differential contract is [`docs/validation/thread-differential-gate.md`](docs/validation/thread-differential-gate.md). Once implemented, it is a release-level ambition gate: same external request, materially different Thread-owned identity/history, Fibre/Thread-owned private context selection/retrieval, Fibre-owned stance production, and an attributable behavioral divergence.

### Required statements

State each of the following in the issue or pull request. Group related exclusions and cite the document that records them rather than listing every capability separately.

- Which Fibre capability the work proves or enables.
- Which capabilities it deliberately excludes, the status of each, and where each is recorded.
- Which extension path remains open for each deferred capability.
- Which shortcuts are temporary, and what would reverse them.
- Whether any choice creates a permanent constraint, and if so which ADR records it.
- For each new identity, history, relationship, dignity, developmental, or economic field: what consumes it, and what behavior or future possibility can it change? If the answer is “not yet,” name that explicitly as deferred rather than counting the field as functional evidence.

### Required review questions

Answer each in the pull request or its review. "None was considered" and "no path is closed" are acceptable answers; an unexamined question is not.

- Does the change keep a credible extension path for every item in [`docs/foundations/invariants.md`](docs/foundations/invariants.md#preserved-ambition-paths)? Name any path it closes.
- If an alternative that preserved more of those paths was considered, why was it not chosen?
- Seeing only this change, would Fibre read as a workflow engine, an assistant, or a collection of personas? If so, what in the change prevents that reading?
- Does engineering convenience risk redefining an accepted concept?
- **Causal individuality:** what Thread-owned difference can make a different decision, participation stance, relationship consequence, action, or later opportunity because of this change? Is that causal path actually exercised, or only stored/compiled/displayed?
- **Endogenous attention:** who chooses which private memory, relationship, obligation, or other historical context matters? If a caller chooses the subset and Fibre only verifies ownership, is the change honestly described as scaffolding rather than Thread-owned attention/retrieval?
- **Endogenous agency:** who authors the consequential judgment? If the caller provides the score, desired action, feelings, factors, or outcome and Fibre only validates them, is the change honestly described as infrastructure for future agency rather than evidence of agency itself?
- **History bending the future:** which persisted fact from an earlier episode can alter a later choice or possibility? If only an opaque reference reappears, has the referenced content actually been resolved and consumed? If none, does the milestone overclaim development or continuity?
- **Differential evidence:** where identity is supposed to matter, can the same request to two materially different Threads produce a required, attributable difference in stance and downstream behavior under the same declared Fibre/Thread-owned selection policy? Different prompt/capsule contents alone do not satisfy this question.

Preserving an extension path means preserving domain boundaries, domain vocabulary, and the contracts between domains. It does not mean implementing the future subsystem now, and it does not justify abstraction that is not exercised by the current proof.

### Classifying a vision-effectiveness finding

When a review finds a gap between what the implementation represents and what it makes consequential, classify the gap with this vocabulary rather than borrowing security severities:

- **Inert** — a personhood-bearing field or mechanism is stored, validated, or displayed but has no downstream consumer that changes context, judgment, behavior, resources, relationships, or future possibility. Acceptable when explicitly named as deferred; reportable whenever it is presented as progress toward functionality.
- **Context-only** — a Thread-owned difference changes a prompt, capsule, selected evidence, or other cognition input, but no acceptance criterion requires it to change a judgment or downstream consequence. This is meaningful wiring, but it does **not** satisfy causal individuality or the standing differential gate.
- **Exogenous** — a consequential judgment, attention/selection decision, or other personhood-bearing value attributed to the Thread is authored by a caller, fixture, or external test input and Fibre only validates or records it. Legitimate scaffolding, but it blocks any claim that the Thread itself produced that judgment or attention decision.
- **Decorative** — wording, UI, policy names, or milestone summaries make an Inert, Context-only, or Exogenous mechanism look behaviorally functional. Correct the claim or implement the missing consequence; a Decorative finding against a central acceptance claim blocks that claim.
- **Notarial** — integrity, provenance, append-only storage, or inspection is added around a mechanism. This can be important foundational work, but it is evidence for persistence/governance of that mechanism, not by itself evidence that identity or history changes behavior.
- **Narrowing** — a design makes a preserved ambition path materially harder to reach, or makes the easiest next step continue adding representation rather than consequence. Redesign it or record an explicit owner decision.
- **Contradiction** — the change conflicts with the Constitution, the Thirteen Principles, or an accepted invariant. Blocking.

The review vocabulary above classifies **findings**; a milestone causal-status register classifies **mechanism maturity** as Named-only, Stored-only, Context-only, or Behaviorally/future-state causal. `Context-only` intentionally has the same meaning in both. An Inert finding usually points to a Named-only or Stored-only mechanism; Exogenous is an orthogonal authorship/selection axis that can apply at any maturity level. Do not collapse the two vocabularies into competing ladders.

Inert, Context-only, Exogenous, and Notarial states can be intentional milestone scaffolding when they are named honestly. They become defects in the milestone claim when they are counted as evidence for a stronger capability than they actually provide.

### Capability status

Do not use “out of scope for this milestone” to erase a capability from the long-term design. Classify every capability the change deliberately excludes as **deferred**, **experimental**, **rejected**, or a **permanent constraint**, as defined in [`docs/foundations/invariants.md`](docs/foundations/invariants.md#capability-status). Only a permanent constraint requires a concept decision and an ADR; reversible local engineering choices do not.

## Public progress language

`docs/state/public-progress.json` is the canonical machine-readable statement of what Fibre has and has not achieved. `docs/state/public-progress.md` is its human-readable companion. Public renderers such as `insidefibre.com` consume this truth; they do not independently upgrade claims.

Every public progress claim must have two layers:

1. **Simple English first.** Write for a teenager with no Fibre background. Avoid unexplained milestone, gate, schema, runtime, and implementation jargon.
2. **More accurate description second.** State the precise Fibre mechanism, validation boundary, and the strongest important limitation.

Rules:

- Simplification may remove jargon, but it may not remove uncertainty or make a claim stronger.
- Every positive capability claim states an important limitation in both layers.
- Prefer simple public labels such as **Done**, **Shown working**, **Working on it**, **Not yet**, and **Experiment failed — kept as evidence**; keep the stable internal status IDs for machines and precise reporting.
- Never use “living Thread” as a synonym for generated artifact. Distinguish candidate, generated, atomically published, and validated state.
- Never say a Thread “has parents” without distinguishing live Thread parents, household caregivers, and synthetic genetic ancestors.
- Failed experiments remain visible. Do not rewrite a failed bounded run into progress language that implies success.
- When a milestone boundary materially changes what Fibre can truthfully claim, update `public-progress.json` and its Markdown companion as part of recording that boundary.
- The public-progress contract is currently one evolving canonical contract. Do not create compatibility versions until a real external consumer requires a frozen historical shape.

## Decision process

- Do not silently redefine an accepted concept.
- Mark new concepts `proposed` until accepted by the project owner.
- Record durable decisions under `docs/decisions/`.
- Update `docs/state/current-state.md` when an accepted decision changes Fibre.
- Add or update a verifiable test in `docs/validation/` or `tests/`.
- Identify a human-inspectable artifact that demonstrates the behavior.
- Apply the **Vision and ambition guard** above to every proposal and pull request within its scope.

## Shared mechanisms: extend, never replicate

Fibre has a few canonical mechanisms. New work extends them; it never builds a parallel version, however convenient. A pull request that adds code resembling one of these names the mechanism it extends, or says why it cannot.

### The Body regulation contract
**Fibre does not simulate a person; a Thread is one** ([Principle 1](docs/foundations/principles.md): a Thread is a life, not a process; [ADR-0052](docs/decisions/ADR-0052-one-body-path.md)). Everything a Thread feels, does, chooses, loves and becomes comes from one chain: **genome + Body → encounters and experiences → memories → who it becomes.** No shortcuts: no table, rule, prompt line, trait text or model judgement maps genes, circumstances or a personality straight to a feeling, a choice, a passion or a behaviour. This holds for the lived past (Genesis, [ADR-0053](docs/decisions/ADR-0053-childhood-that-forms-the-person.md)) exactly as for the present. G (Dec 21): "We are not simulating life, we are life… with no shortcuts(!) Don't simulate a person, be a person."

Anything a Thread feels follows this one path:

1. **World measures facts:** events, hours, counts, Body levels. A level that rises and fades uses `core/src/body-level.mjs` (`bodyLevel`, `inheritedHalfLife`). Inherited persistence reaches a level only through `locusOf` in `services/world-kernel/src/lived-now-regulation.mjs`.
2. **Facts enter the regulation core as percept fields** (`normalizePerceptFrame` in `core/src/intrinsic-regulation.mjs`).
3. **The core emits drives of an inherited urge family** (`core/src/inherited-urges.mjs`):
   - a need is pressure;
   - a satisfaction is `attained`, with how much in `progressError`.

   A new family needs a new library version and an ADR. A family acts only when the organism policy enables it.
4. **The genome shapes drives only in the core's `feltUrges`:** gain, felt threshold, persistence, inherited direction. No other module reads an urge's gain or felt threshold. A test enforces this (`core/test/body-regulation-single-path.test.mjs`).
5. **Felt words come only from drives,** in `services/world-kernel/src/interoceptive-cognition.mjs`. Cognition receives the Body through `feltSocialBody`, `feltTowardPeople` or `projectInteroception`.
6. **No reward, mood or feeling value is computed, stored or passed beside the regulation frame.** If something should be felt, it is a drive.

**Dry-run before building.** A new or changed Body mechanism that claims an emergent behaviour or outcome is dry-run first, as [`docs/validation/mechanism-dry-run.md`](docs/validation/mechanism-dry-run.md) describes:

- draw its chain from genes to outcomes, and its state machine;
- simulate it with the living Threads' genes and the core's own Body levels;
- check that the outcome is reached and stable, per Thread;
- check that genes shape it;
- remove each piece in turn and show what it does.

Design flaws caught there cost nothing.

### Other shared mechanisms
| Need | Mechanism |
|---|---|
| Who knows what, and telling | the disclosure ledger ([ADR-0040](docs/decisions/ADR-0040-disclosure.md)): `information-disclosure*.mjs` |
| What a Thread has come to know | knowledge events ([ADR-0041](docs/decisions/ADR-0041-knowing.md)): `knowledge.mjs` |
| Regard and standing between people | perceived regard ([ADR-0037](docs/decisions/ADR-0037-status-and-conflict.md)): `happening-readings.mjs` (what a reflection may say), `core/src/happening.mjs` (what it does to the Body) |
| A cognitive job | a prompt file and `promptRequest` (below) |
| A model call | the reasoning integrations through `selectReasoningIntegration` |
| Progress in a long-running tool | `tools/shared/progress.mjs` (`createProgress`) |

## Implementation rules

- Runtime World code never inspects or changes schema and never re-verifies admitted storage on read, except authority-bearing consumption; schema work belongs to installation and integrity re-verification to the operator audit. Known transitional reader exceptions are listed in [the storage model](docs/architecture/storage-model.md#known-exceptions-to-be-converted).
- Keep Fibre implementation light and elegant: minimal boilerplate, no generic framework unless a concrete Fibre capability requires it, and no drift into security/hardening or unrelated engineering concerns unless explicitly requested or a demonstrated Fibre need makes them necessary.
- Every piece of code must justify itself by how much it advances the ambitious Fibre vision — persistent artificial persons with causal identity, history, relationships, agency, lived continuity and consequence — not merely by making the system more complete in a generic software-engineering sense.
- Enduring Fibre surfaces—runtime/operator event names, commands, evidence contracts, artifact paths, and code-level capability names—must use stable thematic language that carries Fibre meaning. Roadmap coordinates such as `N5`, `E3`, or `E5` belong in planning/history docs only; do not bake them into durable interfaces or telemetry.
- Prefer the smallest organism-level mechanism that proves the largest credible Fibre architecture. Do not add abstractions merely because they might be useful later.
- Tests are held to an even higher bar: they must be high-value, semantic and non-brittle; fail with short meaningful messages; and validate a Fibre capability or invariant rather than incidental HTTP, header, CSS, helper-order, adapter-shape or plumbing detail unless that detail itself carries semantic authority.
- Do not make a causal test's outcome depend on regexes, capitalization, exact prose fragments, prompt wording, or other incidental language unless that language is itself the semantic contract under test. Prefer stable domain facts, authority boundaries, IDs, enums, causal records, or controlled state changes; natural-language evidence may be asserted for presence/ownership without turning wording into a hidden API.
- What exists in the world (trades, pastimes, what is around a child, areas of a city, how names relate to faith) is never a closed list in code: it comes from a place's authored prior, drawn by Fibre and grown when exhausted ([open world content](docs/operations/open-world-content-plan.md)). Closed vocabularies are for the species' physics (urge families, happening words, schema enums), versioned, and for deliberate safety floors.
- World holds only physics (where people are, who knows what, what a door, a journey or a price allows); behaviour is never coded. Who wants whom, who asks, who answers, who opens a door and how it lands come from each Thread's Body and Mind through its drives and genes, never from rules such as "close friends may drop by" or "refuse when tired" (G, Dec 28; [life around a Thread](docs/operations/life-around-design.md)).
- **The catch, not the search** ([Constitution, Article XIV](docs/foundations/constitution.md#article-xiv--the-catch-not-the-search)). New, first, never-visited and not-yet-met are where a Thread looks for meaningful experience; they are never the value. Every Body drive, metric, gate and rehearsal judgement measures what was lived and how it moved the Thread, never novelty, firsts or variety for their own sake. Do not confuse the effort of finding value with the value itself (G, Dec 30).
- Never parse prose Fibre itself wrote back into categories (a Birth Center sentence read for "where they live", a felt line read for its kind). Where code needs a fact, the source emits it as a field (boolean, enum, ref) beside the prose; a pattern over older records is a labelled fallback, removed once they carry the field.
- Debug live Fibre behavior from evidence, never from guesswork. When a staging/runtime behavior is surprising, first add or use bounded inspection, diagnostic output, observatory data, or other direct evidence that reveals the actual inputs/decisions. Change behavior only after the evidence supports a cause. Temporary debug output must not silently become durable semantic authority or acceptance evidence.


- Domain packages must remain portable and avoid direct Cloudflare/AWS dependencies.
- LLM output may propose private stance, disclosure, and state changes but may not directly alter balances, permissions, identity facts, relationships, contracts, or authorization.
- Full task execution requires a request-bound accepted Participation Authorization, not an inferred response or a free-form LLM claim.
- Request provenance preserves the requesting entity, stable request ID, objective, stated need, permissions, acceptance criteria, and SHA-256 digest of every material term.
- Request-content binding is an adversarial integrity boundary. Do not replace it with a convenience checksum.
- Private appraisal context is selected only from Thread-owned records. Record included and excluded references so narrowing remains inspectable. For standing causal-individuality evidence, selection/retrieval authority must itself be Fibre/Thread-owned or use the same declared default policy for both Threads; caller-supplied private subsets are provisional scaffolding, not evidence of Thread agency.
- Do not treat an opaque record reference as evidence that the referenced content reached cognition. Where history or identity content is claimed as causal, resolve and inspect the bounded content that the consumer actually received.
- **Do not expose a Fibre-derived verdict as though it were evidence semantics.** Types and provenance may be model-visible; derived conclusions such as effect labels, relevance ranks, confidence/strength flags, or compressed categories must not override or replace the separately addressable semantic evidence from which they were derived. If a downstream contract genuinely needs a derived measurement as independent evidence, name and justify that role explicitly.
- Private stance and disclosure strategy use restricted visibility; ordinary requesters receive only intended external expression and shared commitments.
- Audience-visible responses may reference a disclosure strategy by ID but must not automatically carry restricted disclosure mode, withheld reasons, or private rationale.
- Check acceptance posture both when selecting a disclosure strategy and when minting an external response.
- Persist bounded structured summaries and evidence references rather than raw chain-of-thought.
- Dignity scores and fondness or resentment deltas must be bounded, versioned, explained, evidenced, and validated before persistence.
- Authorization that differs from private desire must preserve the conflict and references resolving to a Thread-owned recorded obligation or governing decision. In the portable prototype, references resolve to `currentState.unresolvedIntentions`.
- Re-validate authorization rationale, evidence, request binding, requester, policy, band, and obligation override at execution consumption.
- Generated context tools must reject path traversal and symlinked sources or output paths.
- A canonical Markdown fragment is edited only in its named `fibre:region` source. Documents needing the exact fragment use `fibre:include`; do not hand-maintain duplicate copies.
- A cognitive job's system prompt is fixed text in `services/<service>/prompts/<id>.md` with front matter (`id`, `version`, `depth: gate|deep`, `cache: thread|shared`, `latency: live|minutes`, optionally `extends: <id>`), named `<domain>.<job>` as listed in that folder's README; everything that varies belongs in the model input, never interpolated into the prompt. Call sites use `promptRequest(id, { threadId })`. Bump `version` when meaning changes, run `npm run prompts:sync`, and commit the generated module; `prompts:check` runs in `slice:validate`. Older inline prompts move here as they are touched. Order model input stable-first (the Thread's self, then slow-changing context, then this moment) so any provider can reuse a repeated prefix; the World's opaque references (`thr_…`, `mem_…` with long hex) reach the model as short stand-ins (their own first hex characters, longer only on a clash; no order) and its answers come back translated (`integrations/ai/reasoning/stand-ins.mjs`, applied by `routedReasoningIntegration`; a job whose replay shows stand-ins change its choices is listed there and asked in full), so World still checks every reference it offered and captures keep its own; `cacheKey` is a provider-neutral reuse hint that each adapter maps to its own mechanism (or ignores), and adapters report `cachedInputTokens`/`cacheWriteTokens` in usage. Name a stable prefix with `cacheThrough: "<last stable input field>"` only where that prefix repeats within about 30 minutes (for example, every turn of one conversation); an adapter in explicit cache mode (OpenAI `cacheMode: explicit`) marks only that prefix, unchanged in the text the model reads, and writes nothing for an unmarked prompt, since a cache write costs more than ordinary input. `latency: minutes` marks cognition whose answer may take minutes; an adapter may serve it at a cheaper deferred tier (OpenAI `deferredServiceTier: flex`) but must fall back at once to its default tier when that tier is busy or slow, so no cognition is lost to cost.
- Run `npm run includes:sync` after changing canonical regions. Include targets are committed rendered Markdown, and `npm run includes:check` must pass without rewriting them.
- Markdown includes must remain repository-relative, symlink-free, non-nested, outside fenced examples, and mechanically validated. Prefer a link or direct AI-context source over an include when exact in-place duplication is unnecessary.
- Ledger changes must be balanced and append-only.
- Thread Editor writes must become validated domain commands/events, never raw database edits.
- Preserve prompt, model, fixture, policy, and evaluation versions for experiments.
- For focused Node tests, use `npm run test:focused -- ...` rather than bare `node --test ...`; Fibre test entrypoints default to `tools/test-infra/fibre-spec-reporter.mjs` so local and CI output stays compact. Use a different explicit reporter only when a task genuinely requires it.
- Automated evidence must name and test accepted negative properties. For authority-, consent-, obligation-, identity-, ledger-, and lifecycle-critical guards, evidence must pin both the guard's behavior and the live call path or transaction boundary that makes it load-bearing; a removable wiring point is not sufficient evidence. A passing test count alone is not evidence; targeted mutation analysis is recommended for consequential guards.
- For identity-, dignity-, relationship-, history-, development-, or economy-facing work, do not count persistence, schema validation, prompt inclusion, provenance, or UI display alone as proof that the concept is functional. Name and exercise the downstream consequence, or state explicitly that causal behavior remains deferred.

## Definition of done

A change within the scope of the **Vision and ambition guard** is complete only when:

1. Its canonical source document is updated.
2. Relevant scenario or acceptance tests are updated.
3. Any durable decision is recorded.
4. Human-inspectable evidence is identified or produced.
5. Drift against Fibre invariants has been checked.
6. Generated Markdown projections and AI context coverage are current.
7. The required statements and review questions under **Vision and ambition guard** are answered, and every capability the change excludes has a named status.
8. If the change claims that a Thread difference is functional, the evidence identifies the causal Thread-owned input and the resulting behavioral or future-state consequence; prompt/context difference alone is insufficient.

Closing a milestone additionally requires both of the following so representation is never mistaken for capability:

1. A **causal-status register** in the milestone contract covering each personhood-bearing field family or named mechanism the milestone introduces or relies on. Classify each as **Named-only**, **Stored-only**, **Context-only**, or **Behaviorally/future-state causal**; distinguish opaque references from the content they name; state who authors consequential values and private selection/retrieval where authorship matters; name the current consequence; and name the next proof required to advance it. Technical IDs, timestamps, and integrity metadata do not need field-by-field entries.
2. A **recorded score update** in [`docs/validation/goal-tree-scorecard.md`](docs/validation/goal-tree-scorecard.md), with computable `goal:score` inputs, explicit `[structural]` vs. `[behavioral]` classification, `(R)` rehearsal tagging where applicable, and falsification-trigger status. A negative or zero score is acceptable for a deliberately foundational or failed milestone; an unmeasured or hand-asserted score is not.
