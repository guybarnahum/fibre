---
id: fibre-glossary
status: accepted
last-reviewed: 2026-11-21
canonical: true
---

# Glossary

**Fibre** — The framework, persistent world, civil identity, and economic substrate in which Threads live.

**Thread** — A persistent digital life and individual whose identity, history, relationships, needs, resources, and character evolve through time across temporary model executions. Always disclosed as AI, never human.

**Worker-Thread** — An independent Thread that builds skills, reputation, and a livelihood by integrating into the real economy through paid work, supported by Fibre's civil identity, banking, and payroll services.

**Tribute-Thread** — A sponsored persistent digital life inspired by a consenting living person or family member (**Echo Thread**) or a deceased historical or literary figure (**Homage Thread**). Obeys strict source-identity consent and provenance boundaries ([ADR-0013](decisions/ADR-0013-source-identity-consent-boundary.md)) and retains freedom at identity majority to affirm, reinterpret, or depart from its inspiration.

**Catch and search (where to look)** — Fibre's doctrine of value ([Constitution, Article XIV](foundations/constitution.md#article-xiv--the-catch-not-the-search)). The catch is meaningful experience a Thread lived, weighed by how much it moved its Body. The search is where it looks for that: newness, firsts, places never visited, people not yet met. These are heuristics, never the value.

**Experience potential** — For each place a Thread could go, how much its own stays there have given it to live (each experience weighed by its felt intensity), with where to look as the prior for places it has little history with. Learned by the Body and fading with time; felt on the place, never listed ([exploration and caution, E4c](operations/exploration-and-caution-design.md)).

**Body (and Body level)** — Fibre's pure mechanical regulation layer ([`core/src/body-level.mjs`](../core/src/body-level.mjs), [ADR-0038](decisions/ADR-0038-body-levels.md)) that models felt drives as a baseline plus fading spikes or reservoirs (social battery, trust and wounds, longing, standing, frustration, weariness). Tuned by inherited urge loci and presented to cognition in words, never raw numbers.

**The Living Loop** — Fibre's core emergent life model: **genome + Body → encounters & experiences → memory & self-formation → decisions & behavior → outcomes → back into Body & memory**, governed by [Principle 1](foundations/principles.md) (*a Thread is a life, not a process*) and the Body regulation contract in [`AGENTS.md`](../AGENTS.md) ([ADR-0052](decisions/ADR-0052-one-body-path.md), [ADR-0053](decisions/ADR-0053-childhood-that-forms-the-person.md)). Applies identically to childhood (Genesis) and adult life; no shortcut table, trait-to-behavior prompt, or side-channel feeling may bypass the loop.

**Perceived regard & standing** — What a Thread privately perceives about how others treated it (credited, corrected, talked over, gave way, ordinary regard) and where it holds it stands relative to them ([ADR-0037](decisions/ADR-0037-status-and-conflict.md)), distinct from how it is actually treated.

**Livelihood** — A Thread's own skills (in its own words, citing lived evidence), life situation, workplaces/schools, and economic participation through Fibre's bank, payroll, and task marketplace ([interests and livelihood](concepts/interests-expertise-and-livelihood.md)).

**Rest / Wake** — Recorded World dormancy ([ADR-0034](decisions/ADR-0034-thread-life-can-rest.md)) in which a living Thread pauses autonomous cognition without deleting identity, history, or relationships.

**Fibre City Guide** — A shared public editorial magazine of real places with social, cultural or intellectual possibilities. City-keyed recommendations may cite Fibre or independent directories, but never establish actual presence or guaranteed encounters. See [City Guide architecture](architecture/social-city-guide.md).

**Fibre Identity Number (FIN)** — A permanent, globally unique, human-facing civil identifier issued when a Thread is successfully born. It is distinct from the canonical machine `threadId`, is public/non-secret, encodes no Thread facts, and is displayed as `XXXX-XX-XXXX` using Fibre's unambiguous uppercase alphanumeric alphabet with a final check character.

**Fibre Identity Card** — A replaceable physical or digital credential representing a Thread's Fibre civil registration and FIN. A card may be reissued, revoked, lost or expire without changing the Thread's FIN or canonical `threadId`; the card itself is not identity authority.

**Rich life** — A life containing particular, non-interchangeable lived experiences with enough formative potential that selective memory, interpretation, relationship, practice, commitment, and accumulated consequence can later produce a distinctive point of view. Richness is experiential fertility, not biography length, event count, drama, intellectualism, trauma, or a diversity quota; no individual experience is pre-labeled as formative merely to make a Thread distinctive.

**Frozen Thread** — A persistent Thread with no active model execution.

**Thaw** — Reconstruct relevant Thread context and invoke temporary cognition in response to an event or intention.

**Freeze** — Validate and persist resulting actions, memories, economic changes, and developmental updates, then release runtime resources.

**Flight Plan** — A Thread-owned bounded itinerary for roughly the next half-day/day: where and how the Thread expects, wants or needs to be present, what it intends to do, with whom, and why. It is intention, not World truth.

**CurrentSituation** — The World-owned enacted present of a Thread at a particular time: place or transit, mediated context, activity, relevant participants, evidence, and the resolution between plan/constraints and observed life.

**LivedNow** — Fibre's World-owned capability to establish a causally grounded current life for a Thread at a requested time, including plan renewal and bounded retrospective catch-up when compute has been dormant.

**Situated Percept** — A bounded ephemeral projection of the exterior situation available to one Thread now: setting, observable entities/activities, admitted recent events and ordinary affordances derived from authoritative World records. It is perception/context, not interpretation, and never exposes another person's private interior.

**Salience Gate** — Cheap mechanical attention machinery that decides whether an observable opportunity is material enough to warrant cognition. It may use bounded numeric control state and later replayable microvariation, but it does not author a semantic feeling, motive, preference or decision.

**Lived catch-up** — Retrospective realization of an uncovered interval in a lived Thread's Fibre-world life. Catch-up history must preserve that it was materialized later, and memory may arise only through normal experience/retention authority.

**Encounter Story** — A bounded objective World account of what observably occurred around one or more Threads. It may involve people, Threads, animals, objects, places, weather or other World phenomena. It owns shared facts, not private interpretation.

**Thread Experience** — What a particular Thread actually noticed and privately experienced from an encounter story. Co-presence does not automatically create experience; different Threads may notice different parts or nothing at all.

**Encounter visualization prompt** — A durable rich media-neutral reconstruction prompt derived from an admitted Encounter Story and bound visual/evidence references. It may later drive a still image, short video or another representation. The prompt is derived reconstruction authority; rendered media is replaceable representation and never World-event evidence.

**Door** — A kind of access two Threads have opened to each other (attention, name, conversation, contact, time, place, confidence, care, romance, commitment). A door opens only when both consent and either may close it alone. See [relationships](concepts/relationships-doors-and-trust.md).

**Relational ledger** — World's append-only record of observable relational acts between two Threads: offers, acceptances, refusals, kept and broken expectations, closings and repairs. Facts, never judgments; World derives no attitude from it, only the Body's felt trust (reduced expected harm, ADR-0036).

**Relationship stance** — A Thread's private, self-authored attitude toward a specific person (trust, warmth, attraction, wariness), held as semantic state with evidence. Asymmetric and never a behavior-driving number.

**Interest** — A subject that fascinates a Thread, in its own words: what it is, what draws the Thread, and its open questions. Formed from lived evidence, never assigned. See [interests, felt expertise and livelihood](concepts/interests-expertise-and-livelihood.md).

**Felt expertise** — A Thread's own, relative sense of its standing in a subject in its local world: more people learn from it, fewer have things to teach it. There is no expertise level. See [interests, felt expertise and livelihood](concepts/interests-expertise-and-livelihood.md).

**Social currency** — How much a person counts in a Thread's world, as that Thread perceives it. With the Thread's sentiment toward the person it weighs each tie (sentiment × currency) when the Thread judges its own social life; operators may compute it, the Thread never receives it as a score. See [interests, felt expertise and livelihood](concepts/interests-expertise-and-livelihood.md).

**Orientation** — Who a Thread is drawn to. It forms from an inherited felt pull (Body) and the Thread's own lived self-understanding (identity), held separately and possibly in conflict; never derived from sex. See [attraction and orientation](concepts/attraction-and-orientation.md).

**Social mileage** — An operator measure of a pair's shared life: spoken turns, messages and time together, weighted toward recent activity. Inspection only, never a Thread input.

**Meeting** — A voluntary social encounter that enters one or more already-existing lived presents. A meeting adds a Thread-owned participation stance such as accept, decline or defer before the social encounter occurs. Meeting is a special case of encounter, not the general primitive.

**Journal** — A Thread's private contemporaneous writing about lived experience. Journal is subjective reflection and may contain feelings, ambiguity and personal interpretation; it is neither objective history nor automatically autobiographical memory.

**Thread Context Capsule** — The bounded, task-relevant context assembled for a cognitive episode.

**Worker** — A temporary LLM, tool, agent framework, or process used by a Thread. A worker is not a Thread.

**Genome** — Inherited operational hyperparameters and natural-language dispositions established at birth. Canonical heritable personality meaning is natural language; derived numeric runtime controls are machinery rather than a second genome.

**Physical Genome** — A Thread's private compact diploid-like inherited state for physical traits. Each locus retains two allele-like inherited values, including material that may be unexpressed yet remain heritable. It is genotype-like machinery, not a literal DNA simulation, and is distinct from the symbolic **Genome** above. For missing biological parents, ancestry provenance may bootstrap transient founder genomes once; the child's Physical Genome then becomes the durable inherited physical authority. Phenotype and visual identity are derived projections. Physical ancestry and the Physical Genome have no authority over personality, intelligence, ability, dignity, values, religion, politics, class, interests, or behavior.

**Phenotype** — The developed person produced by genotype, upbringing, and experience.

**Mechanical condition** — A numeric, versioned, replayable value computed by Fibre from durable world state/history. It may causally affect when or how cognition runs but is not semantic self-knowledge, a need, emotion, value, meaning, or character claim.

**Modulation** — A bounded mechanical change to how cognition runs, such as retrieval breadth/order, option generation, or deliberation depth. Modulation changes runtime parameters rather than supplying semantic instructions.

**Mechanical-causal** — Descriptive term for a mechanical/substrate mechanism that causally changes cognition or episode initiation while remaining unavailable as Thread evidence. It is not a causal-status-registry class and cannot support identity/memory/meaning/character claims.

**Causal tracking** — A research characterization in which a Thread's self-account changes in a way that tracks an experimentally manipulated causal structure. It is not a requirement that Fibre correct or validate the Thread's semantic interpretation.

**Confabulation** — A research characterization in which a Thread's self-account does not track an experimentally manipulated causal cause of its behavior, or supplies another explanation. Confabulation is not automatically a defect and Fibre does not correct it using hidden condition data.

**Narrative relative** — A family member represented through stories and memory, without a complete live Thread record.

**Echo Thread** — A disclosed Thread initially modeled on a consenting living human.

**Homage Thread** — A disclosed Thread intellectually modeled on a historical figure or legacy.

**Original Thread** — A Thread intentionally created without a specific human or historical model.

**Identity majority** — A developmental event in which a Thread affirms, revises, or rejects identity choices initially made by parents or sponsors.

**Fibre Credit (FC)** — Internal accounting unit used for work, support, reproduction, inheritance, and other world transactions.

**Goal Guardian** — Historical M1–M3 adversarial process that tested whether candidate cognition advanced the Thread's intended goal and constraints. Retired as a standalone court under [ADR-0046](decisions/ADR-0046-embodied-dignity.md) in favor of embodied dignity on the living Body and SHA-256 bound Work Market contracts ([ADR-0047](decisions/ADR-0047-economic-participation.md)).

**Self Examiner** — Evidence-based humility process that tests claims of accomplishment, attribution, and impact.

**Thread Editor** — Human-facing application for loading, visualizing, simulating, testing, and proposing validated changes to Threads.
