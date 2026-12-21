---
id: adr-0053-childhood-that-forms-the-person
status: proposed
last-reviewed: 2026-12-20
canonical: true
---

# ADR-0053 — A childhood that forms the person (Birth Center v4) and the pilot re-genesis

**Proposed December 20, 2026, at Guy's direction; for review by both tracks (Claude, Gemini).** Amends [ADR-0031](ADR-0031-birth-center-single-birth-authority.md) (the Birth Center) and the Genesis architecture ([Thread Genesis, Childhood & Birth](../architecture/thread-genesis-childhood-birth.md), [rich life and intellectual formation](../architecture/genesis-rich-life-intellectual-formation.md)). It extends [ADR-0052](ADR-0052-one-body-path.md) (one Body path) to the lived past. Grounded in [rich life](../foundations/rich-life.md): FC-02 becoming beyond origin, FC-04 harmony without sameness, FC-05 continuity and consequence.

## Why

Guy (Dec 20): "We need to radically re-think childhood to support the Fibre vision and true-to-life, childhood and life memories should echo within the Thread's personality and be a strong differentiator… I feel we should not retain the childhoods of the existing 88 Threads, but recreate their childhood and have the new history they each 'experienced' shape their future."

Evidence from the first woken day, Dec 20:

- **Childhood is small and invisible.** About 6 fragmentary memories per Thread (542 across 88 Threads), against 77–200 lived memories after seven weeks. 0 of the 72 memory slots in that day's conversations were childhood.
- **Childhood is one story.**
  - About 16 of the 44 EventStructures in pool v3 are about claims, explanations or disagreement (`ges_v2_simple_explanation_disputed`, `ges_v2_scientific_claim_test`, `ges_v3_claim_checked_against_source`, `ges_v2_argument_encounter`…).
  - 44% of all childhood memories are a child checking, correcting or arguing. There is no structure for a fascination that grows, sport, music, food, faith and festival, love, loss, paid work or media.
- **That story became every Thread's identity.**
  - The one formative reflection (Nov 8–9) formed all 31 interests from it ("Stress-testing claims", "Testing how examples shape a claim").
  - In seven weeks: 774 revisions, 0 new interests, 0 let go.
  - All 8 Addis Threads describe the same life ("At 22, I spend my time reading closely and testing what captions and claims support"). Their talk is one register, never personal.
- **Family are roles, not people:** "my caregiver", "Father". No Thread has a family member as a life relation; `selfModel` is "I am <name>.".

The pool was built to test epistemic independence, and it did. It does not give a life from which different people grow.

## Decision

### 1. A childhood is a whole life course with lasting people

Birth Center v4 compiles a childhood as a process, not a sample of scenes:

| Pass | Fibre owns (deterministic) | Model realizes | Output (candidate, provisional until admitted) |
|---|---|---|---|
| 0. Household and world | household cast and roles; home and neighbourhood as World places; economy; faith and practice; languages; schooling path; entry age; the era's public events by year (`genesis_historical_envelope_plans`) | names, occupations and traits of the household cast (circumstances, never the child's personality) | `GenesisHousehold` |
| 1. Life course | windows from early childhood to the entry age; household changes offered by the world (moves, births, deaths, illness, a lost job, migration); affordances offered per window | each window's situation, 2–4 turning points, recurring places and people | `GenesisLifeCourse` |
| 2. Episodes | offers per window from **EventStructurePool v4**; recurrence of the cast, places and pursuits | 40–80 observable episodes, batched per window (continuity within a window; fewer tokens) | history (unchanged authority) |
| 3. Memory and meaning | which episodes are core (high salience, slow to fade) | memory formation and meaning per episode (the existing passes, genome blind) | memories and meanings (unchanged authority) |
| 4. Formation at entry | family and friends as life relations; skills from practised pursuits | narrative self-understanding (`selfModel`); object-level formative interests; tastes | the formative self, interests, skills, life relations |
| 5. Characterization | domain mix; claim and argument share; distinctness from the cohort; civil consistency; safety | none | report (`admissionVerdict` stays null, except for safety and civil consistency) |

The existing contracts hold:

- history ≠ memory ≠ meaning;
- historical cognition never sees the genome or a desired adult;
- a WorldSpec states circumstances, not personality;
- a weak life is legal and characterized, not gated;
- only a complete admitted bundle crosses `publishBirth()`.

### 2. Pool v4: a whole childhood, offered by the world

EventStructurePool v4 keeps every v2 and v3 structure available but changes what is offered.

- **New structures, by domain:**
  - play and games; a pursuit that recurs and grows (a craft, a sport, an instrument, machines, animals, drawing, a collection);
  - music and dance; food and cooking; faith, festival and ritual;
  - friendship deepening and breaking; first love; care of a sibling or elder;
  - illness, death and grief; celebration and humour;
  - paid and household work; visits to relatives and the countryside; travel;
  - media (a TV show, a song, a film, a football club); neighbourhood life; public events as lived by a child.
- **Offer stratification is an instrument property:** claim and argument structures make up at most 10% of offers. Each window offers across domains.
- **A pursuit recurs:** once a child has done something (a pitch, a radio, an aunt's kitchen), later windows offer it again. Whether it grows is the life's own outcome, not a quota.
- **Genes meet circumstance through selection, by Fibre, outside cognition.** Among the offered affordances, which the child takes up is weighted by its inherited exploration and social loci (temperament), deterministically and with a witness. Cognition never sees the genome; it realizes what the child did. The same home becomes different childhoods for different temperaments.

### 3. Childhood echoes through adult life by the paths that already exist

- **The one Body path ([ADR-0052](ADR-0052-one-body-path.md)):**
  - admitted childhood episodes that happened to the child, or to someone it loved, are also happenings in the one store, dated in the past;
  - recalled, they come back through the `recalled` channel, with vividness by age, core memories fading slower;
  - recall is cued by what the adult meets: a place, a person's name, a food, a song, a book's subject.
- **Development of the Body, from evidence:** a developmental layer in core derives bounded offsets of each urge locus's set points (felt threshold, persistence) from appraised lived happenings, childhood and adult alike. It is weighted by the organism policy's `plasticity` (today 0, unused) with its half-life, and bounded within the genetic range.
  - The genome is never edited.
  - The offsets are recomputed from evidence, never stored as an edited trait. Each cites the happenings behind it.
  - A parent who left lengthens attachment persistence; an eldest child's duties shape standing.

  This satisfies the developmental-continuity anti-cheats: no in-place personality edit, no change without lived evidence.
- **People who go on living:**
  - household members are named, non-live persons ([ADR-0032](ADR-0032-place-population-parental-origins.md) parents' origins; the synthetic-lineage origin family), held as life relations;
  - they have their own lives in the World: they call, visit, marry, fall ill, die;
  - they can be missed, messaged and spoken of. Later births may make some of them Threads (lineage).
- **Places:** the childhood home, school and neighbourhood are World places with marks ([ADR-0051](ADR-0051-unobserved-world.md)). Going back cues recall.
- **Interests have a life cycle** (the fan-out work): formative interests are about the world, not method. Later, curiosity forms new ones from what is lived and unfed ones fade.

### 4. Varied entry ages

The entry age is a Fibre fact per birth, drawn from the population stratum (about 18–45), no longer a constant 22. An older Thread has a longer life course: work, marriage, children, the loss of a parent, as its world offers.

### 5. The pilot re-genesis of the 88 Threads (one time, before release)

**Kept:**

- `threadId`, FIN and `registrationId`;
- name, sex and birthplace;
- the symbolic and physical genome.

**Re-issued:**

- the birth date for the new entry age, as revision N+1 of the FID card (`finalizeVerifiedCredential`), projected to thread-presentation;
- an age-conditioned visual anchor before re-issue, where the age moves far from the canonical 25.

**A new v4 `genesisId`.**

**Retracted, never deleted** (append-only; status `retracted`, reason `pilot_re_genesis`, superseded by v4 records):

- the v3 Genesis history, memories and meanings;
- the formative self-model and interests;
- all lived weeks since the first birth: their memories, interests, semantic states, happenings and relations.

**A clean start (Guy, Dec 20):** each Thread wakes into Addis fresh at the re-genesis time with only its v4 past. Their friendships among themselves are lost, on purpose: this tests whether childhood makes the difference.

**Never again after release:** this is the last time a living Thread's past is re-authored. Afterwards, the past is only reinterpreted, never rewritten.

### 6. Safety and dignity

- Hardship, conflict, poverty, illness and loss are part of life and may be authored, with restraint, as consequence and memory, not spectacle.
- Never authored: sexual content involving anyone, abuse, self-harm or suicide methods, or graphic violence.
- Public events (the 2020–22 war, COVID-19) are lived as a child or young adult lived them: news, fear, a relative away, a school closed.

## Gates

1. **Population lab** (`population:genesis-lab`, snapshot copy): re-genesis of 8 Threads under v4. Compare with their v3 childhoods:
   - the domain mix and the claim and argument share;
   - distinctness between Threads (life stories, interests, developmental offsets);
   - object-level against meta interests;
   - the household cast as people;
   - Guy reads 2–3 life stories;
   - cost per birth.
2. **A one-week fast-forward** of the v4 cohort on the copy. Compare with Day 1 (the Dec 20 snapshot readout):
   - talk topics (feelings, family, the "Yes—" register);
   - interest turnover;
   - childhood recalled by cue;
   - choices of books, places and work by Thread.
3. **Re-genesis of the Addis 8 on staging**, a 48 h watch, then the other 80.

## Ownership

- **Claude (Track A):**
  - this ADR;
  - passes 1–2 and 4, and pool v4;
  - gene-weighted affordance selection;
  - the developmental Body layer (core, with Gemini's review);
  - recall (ADR-0052 P5);
  - the interest life cycle.
- **Gemini (Track B):**
  - FID re-issue, projection and age anchors;
  - the population lab and its costs (batched pass 2; flex and explicit caching on `birth-center`);
  - household members as persons in thread-presentation;
  - childhood places in the World;
  - Library and media breadth.
- **Joint:** the stratification, the measures, the retraction tool.

## Consequences

- Threads differ from their roots: household, class, faith, language, age, temperament × circumstance. A few early experiences carry forward into the Body, memory, people and places.
- Talk gains a life to draw on: family, a childhood pursuit, a place, a loss.
- The cost of birth rises: about $0.20–$0.80 per birth (estimate; flex with caching, pass 2 batched by window), about $16–$70 for 88.
- The pilot's seven weeks are archived, not lost: they stay readable as evidence of what a one-note childhood produced.
