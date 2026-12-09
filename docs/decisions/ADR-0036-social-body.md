---
id: adr-0036-social-body
status: accepted
last-reviewed: 2026-12-08
canonical: true
---

# ADR-0036 — The social Body: hunger, battery, familiarity and trust

**Accepted by Guy, November 9, 2026**, with the twenty loci in the [review](../validation/social-body-urges-library-review.md). Built in slices S1–S6; S1 (library v4 and late expression) is built, the rest are designed.

## Why

Conversations ended only when an eight-turn compute guard cut them off, or when a Thread said goodbye. Messages ran in loops: Kaleb and Bontu wrote to each other every thirty minutes all day on November 8–9. Nothing in the Body said *enough for now*, *I don't know you yet* or *I trust you*.

Six of the eight living Threads (born before the urge library) have no urge genes at all, so their social Bodies are identical.

Guy's direction: behaviour emerges from Body urges and is never coded, and the genome holds the Body urges and nothing else.

## Decision

**States and urges.** The Body holds states that change with what World records. Inherited urge loci (ADR-0030) set how strongly, how soon and how persistently each is felt. The Thread feels them in words, and its own cognition decides what to do. No rule ends a conversation, delays a reply or grants trust.

**Social hunger** is the existing `social_contact` family. Messages now relieve it too, more weakly than talk.

**Social energy** is a new directional family, `social_energy`: the battery.
- **Drain:** social exposure drains it, as gain × (unfamiliarity + expected harm), plus a small effort term.
- **Charge:** it recharges where this Body is inherited to: `company`, `quiet_company`, `solitude` or `doing`.
- **Trust lowers the drain; it does not add charge** (Guy: "it drains less").

**Familiarity** is history, not a family. It is how much a Thread has lived around a person: co-presence, noticed encounters, conversations, messages, all already recorded. It lowers the uncertainty part of the drain. Existing loci decide whether the unfamiliar is a cost or a pull: exploration `people`, social_contact `familiar_person`, trust `familiarity`.

**Trust** is a new directional family, `trust`, held toward each person met, humans included.
- **What it is:** reduced expected harm. *They could have hurt me, and did not.*
- **It grows** from exposure without harm, and **falls** with harm taken.
- **It fades** toward the species baseline without contact.
- **Inherited:** what counts as evidence of safety: `reliability`, `warmth`, `reciprocity` or `familiarity`.
- **What flows from it:** openness, doors, stance, and less drain.

**Other social states** come from existing ADR-0030 families, each enabled only when World feeds it real evidence:
- `attachment_proximity` (bond);
- `closure` with `answers_owed` (a reply owed, the healthy end of a message chain);
- `standing_flare` (the sting of correction, refusal or exclusion);
- `safety_threat` (distrust felt in the Body);
- `presence` (expecting someone);
- `exploration` (sameness within and across conversations; a pull toward the new).

**Conversations.**
- The live-encounter guard rises to 24 opportunities. If conversations reach it, they will continue in the next invocation instead of ending.
- A `PAUSE:` turn admits a non-verbal moment. Mutual pauses become a `lull`.
- Endings are recorded as `quiescent` (closed), `lull`, `scene_changed` or `bounded`.

**Library v4** adds the two families, ten reviewed loci each, to v3. Births draw all 15, by the same per-family selection.

**Late expression** amends ADR-0030's "never back-filled". World may add a locus for a family **never expressed** for that Thread (a species default is not a gene), under four conditions:
1. **Drawn deterministically** from the Thread's existing genome digest. It is never chosen, and never inferred from character or behaviour.
2. **Recorded** as a timed `THREAD_GENOME_LOCI_EXPRESSED` event. The original genome, its digest and the Thread's history are untouched; earlier decisions stay attributed to what the Thread then had.
3. **Once per family.** A locus already expressed is never redrawn or replaced.
4. **The same library and review** as births. `inheritedSpread = 0` still reverts every inherited and expressed locus to the species default.

The six legacy Threads therefore gain all 15 families, and the two v3 Threads gain the two new ones. This changes their behaviour from the event onward, by design: a legacy Body's regulator sensitivity, derived from its runtime baselines, gives way to its expressed loci, as for every Thread born with urge genes. Its legacy loci stay stored and inert.

**How it runs.** The draw is `sha256("fibre-urge-expression:" + genomeDigest + ":" + family)` over the family's variants, from the Thread's birth genome (`lateExpressedUrges`). The operator runs `world-genome:express -- --env <env>` (`--dry-run` shows what each Thread would receive); retired Threads are left as they are. Replay recomputes the draw and refuses any event whose loci differ from it.

## S2 as built (November 9)

`social_energy` is enabled. What World does, mechanically and read-only, from records it already keeps (`services/world-kernel/src/social-body.mjs`):
- **Familiarity** toward a person is how much this Thread has lived around them: Stories with both present that it noticed, and messages between them, each counting less as it ages (half-life 14 days). Four recent contacts make a person half-known. *(Replaced by knowing and being current in R1, below.)*
- **The battery.** Each turn of talk, spoken or heard, costs `0.03 × (unfamiliarity + 0.5)`; the 0.5 is the species' expected harm from anyone, until trust is lived (S3). A message costs half a turn. Depletion recovers with a 90-minute half-life. World computes it from the last half-day of conversations and messages; nothing new is stored.
- **In a conversation**, each turn sees its battery where it stood when the talk began, drained by every turn since, through the Thread's own `social_energy` locus: gain sets how heavily it weighs, threshold how early it is felt, and the orientation is what the Body is pulled toward to restore it (company, quiet company, solitude or something to do), as every ADR-0030 orientation names the object of a pull. The live turn and the contact decision read it in words; plans and social initiation already read the Body frame.
- **Messages ease hunger:** a message sent or received since the last talk leaves half of the gap built up before it.
- **`PAUSE:`** turns and the `lull` ending; the guard is 24 appraisals.

Simplifications, each to be reversed by evidence: recovery runs at the species rate wherever the Thread is, rather than faster in its inherited setting; familiarity does not yet count co-presence the Thread did not notice; a conversation that reaches the guard ends there rather than continuing in the next invocation, and how often that happens is measured first.

## S5a as built (November 10): curiosity toward the unfamiliar

Guy, November 10: "a stranger is inherently interesting and alluring as it presents new unpredictable behavior. The body urge should kick in and present this as something to be attracted to or avoid depending on the Thread's makeup." The genome already carried it: `exploration`'s `people` orientation ("After predictable company, attention widens toward strangers…").

- **Evidence:** a person this Thread perceives and hardly knows (familiarity below one half) raises `exploration` toward that person by half their unfamiliarity, without a boring day first. It cites the World record of their presence. People it knows add nothing.
- **Where it is felt:** in the glance (a person item may carry `felt`), in choosing whom to approach (the Body frame, and a salience anchor that makes a stranger worth considering), and in live turns with someone new.
- **Whose pull:** only a Body whose `exploration` locus is oriented to `people` feels it as a pull toward the person; others feel novelty toward places, ideas or making, as their loci say. Gain and threshold set how strongly and how soon.
- **The other side:** the same unfamiliarity makes talk cost the battery more, and with S3 a `familiarity`-oriented trust locus will keep an unknown face alerting. Whether a stranger is sought or avoided comes from the Thread's own loci; nothing is coded.

## S3 as built (November 10): trust per person

`trust` is enabled. Trust toward a person is reduced expected harm, measured by World from its records (`regardOf` in `social-body.mjs`):
- **Safe exposure raises it:** each lived contact (a noticed Story with both present, a message between them) and each act by the other that kept faith (accepted, kept, opened, repaired). Four recent ones make a person half-trusted.
- **Harm lowers it:** each act by the other that broke faith (declined, broken, closed); each unit halves what was built. The Thread's own acts never count as harm done to it.
- **It fades** with the same 14-day half-life as familiarity. *(Withdrawn in R1, below: trust does not fade with absence.)*
- **Inherited:** the locus's orientation weights the kinds of evidence (reliability: kept appointments and accepted offers; warmth: time together, and declines sting more; reciprocity: accepted offers and opened doors; familiarity: repeated contact). Gain and threshold set how strongly and how soon wariness is felt. Spread zero counts every kind the species way.
- **What it does:** expected harm in the battery becomes `0.5 × (1 − trust)`, so a trusted friend drains far less than a stranger. Wariness, `0.5 × (1 − trust)²`, is felt toward a stranger and toward someone who let this Thread down, and not toward a trusted friend: in live turns, the glance, choosing whom to approach, and toward each party a message could go to.
- **Two layers:** felt trust is the Body's; the stance (what the person means) is still the Thread's own, authored in consolidation ([relationships concept](../concepts/relationships-doors-and-trust.md)).

Deferred: subtle exposures from the Thread's own appraisal (a confidence kept, a disagreement handled with care), and felt trust in the consolidation that forms stances.

## R1 as built (November 10): knowing, being current, and wounds

Guy, November 10: "Why fade trust? Especially after no contact?" and "time may make us forgive trivial 'sins' but cardinal 'sins' are difficult to forgive." The design and its effect list are in the project's reunion-and-forgiveness proposal, accepted the same day. World computes everything below from its records (`regardOf` in `social-body.mjs`); nothing new is stored.

**Familiarity becomes two facts about a person:**
- **Knowing:** contact weighted by depth (a noticed Story with both present 0.25; one in which both spoke 1, plus 0.1 a turn up to 2; a message 0.5). Each contact's weight halves over two years, so an old friend is still known after years. `knowing = 1 − 2^(−depth/4)`: the first meetings teach the most. The 64 most recent contacts of each kind are read; past them a person is fully known.
- **Being current:** `2^(−days since the last contact / 14)`. Staleness is `knowing × (1 − current)`: only someone known can be out of date.
- **Uses:** each turn costs `0.03 × ((1 − knowing) + 0.25 × staleness + 0.5 × (1 − trust))`. Curiosity toward a person is `(1 − knowing) + 0.5 × staleness` when above one half, so a long-unseen friend draws a people-seeking Body to catch up, felt in words of its own ("It has been a long time since you were with them…").

**Trust is built safety held down by wounds:**
- **Built safety** comes from each contact (by its depth) and each act by the other that kept faith, weighted by the locus's orientation. It never expires.
- **A wound** is what a harm by the other leaves. Severity is trivial (1, declined), moderate (2, broken) or serious (4, closed); grave harms (8) arrive with the confidence, care and commitment doors. Its weight is `severity × orientation weight × (1 + trust just before)/4`, times 1.5 for each earlier harm of the same kind by the same person within a year, times `1 + 0.5 ×` what earlier wounds from them still weigh.
- **A scar** is the share nothing heals: 0, 0, 25%, 60%.
- **Internal forgiveness** is unchosen. The rest of the wound halves every `3 days × severity²` (3, 12 and 48 days; 192 for grave), scaled by `2^(2 × persistence)` of the trust locus, so a forgiving Body heals a broken appointment in days and an unforgiving one in weeks. Each later contact or kept faith by the same person heals a share of what remains, `0.1 × its weight × (1 − the wound's remaining share)`, so kindness heals little while the wound is fresh, and never the scar.
- **A new harm re-opens old ones:** each earlier wound from the same person regains `healed part × 0.5 × min(1, new severity / old severity)`, twice that for the same kind. A trivial slight barely stirs a serious old wound; a second broken appointment brings back much of the first.
- **`trust = (1 − 2^(−built/4)) × 2^(−open wound weight)`.** It does not fade with absence.

**Felt in words:** wariness as before; what still hurts ("What they did still hurts."), in bands of `1 − 2^(−open wound weight)`; and for a week after a harm that re-opened a quarter unit or more, "This brings back the last time they hurt you."

Deferred: excused harm, apology and spoken forgiveness, and the Thread's own grievances (R3–R4 of the proposal); grave severities with their doors.

## R2 as built (November 10): bond, longing and reunion

`attachment_proximity` is enabled. World computes it from its records (`bondOf` and `longingOf` in `social-body.mjs`); nothing new is stored.
- **Bond** toward a person is `knowing × trust × doors`, where the open doors between them add: conversation 0.2 (being able to talk counts a little, so a daily companion is missed a little), contact 0.3, time 0.3, place 0.2, and, when they exist, confidence, care, romance and commitment 0.4 each, up to 1. A stranger has no bond and is never missed; a wound lowers the bond through trust.
- **Longing** while apart is `bond × (1 − 2^(−days/3))²`: barely there the next day, growing over the first week. Past a week it settles toward fond memory, halving every `21 days × 2^(2 × persistence) / (1 − bond)`, so a light bond fades over months and a deep one stays (superseded by [ADR-0038](ADR-0038-body-levels.md) B3 on Nov 13, and amended in [ADR-0038 B3 (Dec 8, proposed)](ADR-0038-body-levels.md#proposed-amendment-to-b3-december-8-2026-missing-grows-then-eases-toward-a-genetic-bond-sized-floor): after 7 days apart, missing eases with a `21 days × 2^(2 × P)` half-life toward a configurable, genetic floor `w × bond^(2 − P)` of itself, where `w` is an organism-policy species weight defaulting to `1` and `P` is the `attachment_proximity` locus's persistence — `P = 0` gives `bond²`, `P = +1` gives `bond`, `P = −1` gives `bond³` — with diminished reminders `0.4 × current missing` plus small memory joy `0.15 × bond` as a `mood` moment (B5), no new gene or urge family; dry run `b5b39fc` / `9dc1bcc` at 120 days keeps `0%` light / `13%` middling / `88%` deep missed, `12` to `> 120` days across Threads for a middling bond, `ρ(persistence) = 0.86`). Apart means not in each other's presence. For a Body whose locus is `reciprocal_contact`, a message ends the apartness too; for `shared_presence` it does not.
- **Reunion:** when a bonded person is present (the glance, choosing whom to approach, a conversation), the drive is attained, felt in proportion to the longing it relieves ("It is good to see them again; you have missed them."). A salience anchor, `reunion_with_missed_person`, makes them worth considering, never an obligation.
- **Apart:** the contact decision feels, toward each party it could write to, whether it misses them ("You miss them." "You miss hearing from them.").
- **Bittersweet:** a friend who wronged the Thread is missed and guarded at once; what the Thread does with both is its own.

Deferred: longing toward an absent person in planning (seeking out where they are), and a silence felt as shared presence between bonded people.

## S5b as built (November 11): weariness of the same

Guy, November 11: boredom is "a subjective feeling of the Thread that can bend due to its interests… Someone who is obsessive about trains tolerates train conversation while a typical person would tire of it faster." The design is in the project (`claude/s5b-sameness-design.md`). It follows the split of perceived regard and status (ADR-0037): World states a fact, the Thread reads how something holds it, and the Body accumulates its readings.

- **The fact (World, `engagement.mjs`).** How much an exchange repeats this Thread's recent ones over two days (its conversations and messages): the mean of the three closest by shared content words. Above 0.2 it reaches cognition in words, in live turns (`sameGround`), reflection and contact decisions: "You have been over this same ground several times lately." Nothing is felt from the fact itself.
  - Word overlap is an English heuristic and misses repetition in other words. A semantic measure through a provider-neutral port is the extension path.
- **The reading (the Thread):**
  - each live turn may open with one private word for how the talk holds it now (`absorbed`, `engaged`, `going_through_motions`, `weary`), never spoken;
  - reflection gives the same reading of the experiences it reflects on (`engagement`).

  Both have the Thread's own interests in view, so what fascinates it can stay absorbing however often it comes up. Readings are kept in `thread_engagement_readings` as its perception.
- **The Body.** Weariness accumulates from its own readings of the last two days:
  - weary 1, going through the motions 0.5, engaged 0, absorbed −1, which relieves it;
  - each fading with a 12-hour half-life scaled by `2^(2 × persistence)` of the `exploration` locus;
  - `weariness = 1 − 2^(−load/2)`.

  It is an `exploration` pull toward something new, in the locus's direction (a new idea, a new person, a change of scene, making something), felt in words: "You have had enough of this for now; something new to think about would be welcome." Each turn of talk also costs the battery `0.5 × weariness × 0.03` more.
- Prompts: `social.live-turn` v11, `experience.consolidation` v7, `contact.decision` v5.

Deferred:
- weariness in the battery cost of messages;
- the semantic measure of repetition.

## S5b repaired (November 20): meaning, and what was new

On staging (November 13) S5b was inert: the Threads reworded one subject, so word overlap stayed under its line, and every reading was `engaged` or `absorbed`, which relieved weariness. Guy accepted the repair on November 20 (design in the project, `claude/s5b-repair-design.md`). Weariness became a Body level (ADR-0038).

- **The fact, by meaning (`exchange-meaning.mjs`).** Each exchange's public words (a conversation, a message) are embedded once, through a replaceable embedding port (`meaning`, Workers AI `@cf/baai/bge-m3` through the World's AI binding), and kept a week in `exchange_meanings`: a derived index, never memory, never shown to a Thread. An exchange's sameness is the mean of its three closest cosines to this Thread's exchanges of the last two days, mapped from 0.55 (other ground) to 0.9 (the same said again). In a live conversation the last three turns are also compared with the earlier ones, so a talk that circles back feels it. Above 0.5 the same `sameGround` words reach cognition. The thresholds are provisional, to be set from staging. Without the port, or when it fails, shared words remain the measure.
- **The reading, of content.** A live turn's first private word and reflection's `engagement` now say what was new to the Thread against what it already knew and had heard or said lately, with its interests in view: `new`, `some_new`, `nothing_new` (and `none` before anything is said). Reflection adds `newToIt`, its own phrase for what was new, shown on the Body panel. Earlier readings stay as history. Prompts: `social.live-turn` v13, `experience.consolidation` v8.
- **The Body level.** Habituation is the baseline: each measured exchange's sameness, accumulated over two days and fading with the 12-hour half-life scaled by the `exploration` locus. Readings are the spikes: `nothing_new` +1, `some_new` +0.3, `new` −0.5 (older readings keep their weights). `weariness = 1 − 2^(−(baseline + spikes)/2)`. Its consumers are unchanged. The panel shows habituation dashed beneath it.

Deferred: embedding reading sessions (the books Threads read); embedding memories and interests for retrieval; topic tracking across the World. Exchanges no cognition has yet measured add nothing to habituation.

**November 25 (Body-drives plan C5 and C1, approved by Guy):**

- **A talk counts once.** Counted turn by turn, one dull talk of ten turns filled weariness, and on staging it read near 1 all day, so it said nothing. A talk is now felt as a whole, by its freshest moment and how it ended (peak and end, as affective association already reads a talk): `(min + last) / 2` of its turns' weights. Reflection's readings count as before. The grouping (`talksOf`) is shared with affective association.
- **What it keeps coming back to, named (`repeated-ground.mjs`).** World finds where the Thread's recent exchanges cluster by meaning: the exchange with the most others within cosine 0.72 (the closest quarter of staging's exchanges, tighter than "ground you have covered" at 0.65, so a shared manner of talking is less often taken for a shared subject), and at least two of them. After each reflection, when that ground has moved (cosine under 0.85 from the last one named) or its name is three days old, the Thread names it in at most eight plain words, from its own words there and never from an interest's label (`experience.repeated-ground` v1). The prompt's examples are deliberately unrelated to staging's own ground, so a name is the Thread's, not the operator's diagnosis repeated; it may answer null when the words share only a manner of talking. The name is kept as a derived index (`thread_repeated_ground`, latest only, never memory), and is current only until the Thread moves on: each reflection looks again, renames it when the cluster has moved and forgets it when there is none, so a stale name lasts at most until the next reflection. Reading the name is one row; the exchanges are read again only at reflection (second review, Nov 26: recomputing the cluster on every conversation turn would have multiplied the World's heaviest reads).
- **Weariness says of what.** "You have had enough of this for now" becomes "You have had enough of <its own name for that ground> for now", wherever the Body's general words reach cognition. A vague feeling did not move Sol; a feeling that names what is in front of it did (`npm run model:felt-probe`, named arm).
- **The fullness on the things in front of it (C3).** While weariness is felt and its ground named:
  - **at a glance**, each book on offer is felt as "More of <ground>, which you have had your fill of for now" when it comes close to that ground by meaning (cosine 0.55 or more), "Something other than <ground>" when it is far from it (under 0.45, with "you are hungry for something new" when that hunger is felt), and is left as it is between. The bands are absolute, so a table of books all far from that ground is never split into more and other (second review, Nov 26); they are first guesses, and each glance logs how close its books came, never their titles, so staging can set them. Books' meanings are measured once and kept in the week-long meaning index (`encounter.glance` v8);
  - **the book in its hands** carries "You have had your fill of <ground> for now; whatever else these pages hold is welcome" only when it was felt as more of that ground, never when the Thread took it up as something other; reading now receives the Body's words (`encounter.reading` v2);
  - **talk** on that ground is told so: "This talk keeps coming back to <ground>" beside the fact of covered ground;
  - **the day's plan** receives the Body's words, and each place it could go is felt as "You have been here again and again lately" (three or more of its last sixteen enacted situations) or "Somewhere you have not been lately" (`interior.flight-plan` v5);
  - **reflection** receives the Body's words as it looks back (`experience.consolidation` v9).
- **Honest status (review, Nov 25).** Which book or place is "more of" that ground is World's measure by meaning, not yet the Thread's own association: Exogenous scaffolding in AGENTS.md's terms, felt only through the Thread's own weariness drive and its own name for the ground. Extension path: Thread-owned cue association, where what the Thread has lived with a book, a place or a person comes to carry its fullness. Two risks are watched rather than assumed away: a name that keeps the Thread talking about its own tiredness of that ground, inside the same frame; and choosing other books without reading them any differently.
- **First measure after deploy (day 3):** of the readings and talks that follow a book felt as "something other than" the ground, the share that falls outside it by meaning (below 0.65 to the named ground). Against today's share, it confirms or refutes the dry run's assumption long before day 14.
- **Expected outcome, dry run as built** (`npm run dry-run:thematic-lens`, calibrated to staging; named feelings moving choices 0.15, as the named arm moved the glance): the shared lens falls from about 0.75 to 0.48 by day 14 and 0.29 by day 30, and nothing new to 13% of engagements. With vague words it stays at 0.75 to day 14. Thinning what comes to mind adds little (0.42 and 0.28) and is deferred.

## Presence as built (November 12): going over, being among people, messages that ease

On November 12, two pairs of friends sat in the same library and exchanged 22 messages without speaking. Contact decisions treated every recipient as absent. Messages kept the need for company just under the level that offers another chance to approach, yet never eased what the Body said. And being among people eased nothing, even for a Body whose words asked for exactly that. The design is in the project (`claude/presence-design.md`); Guy's decisions, November 12, are below.

- **Who is here:** someone at the same place now whom this Thread has seen during this visit, in a Story they were both in (`listSeenSince`). Being in the same building unseen does not count.
- **Going over** (`contact.decision` v6, `interior.social-initiation` v5):
  - the contact decision is offered everyone it can write to and everyone here, each marked as here (with what anyone can see them doing) and whether it can write to them;
  - it may write (`contact`), go over (`go_over`) or keep the thought;
  - going over needs no door, since approaching someone is how doors open; writing still needs the contact route;
  - going over is the ordinary approach (`meetingService.meet`, source `intention`): the Thread chooses how to open, or not to after all, and the other chooses how to answer. What it had on its mind travels with it (`cameOverToSay`), and the person it went to is never in the background;
  - at most three approaches to one person per visit;
  - it is made at most once: an approach begun is recorded first, and is not repeated if cut short.

  The felt line toward someone here is that of a person present (longing attained).
- **Being among people, and each message** ease the need for company between real conversations, by the inherited `social_contact` orientation:

  | Orientation | Among people | Each message |
  |---|---|---|
  | `ambient_company` | fully | 0 |
  | `familiar_person` | fully, if someone it knows is there (any door open) | half |
  | `conversation` | a quarter | half |
  | `closeness` | fully, if someone it knows is there | a quarter |
  | species (spread 0) | half, if someone it knows is there | half |

  - Company is read per lived situation from the venue index.
  - Messages are folded in order, each taking its share of what had built up, so a run of them eases far more than one.
  - The need-band chance to approach is predicted at the rate the need now builds, and never while it is not building.

Deferred:
- whispering or passing a note in a quiet place (venue norms as a World fact about the place);
- noticing someone later in a long stay without a shared Story (the same venue query);
- "someone it knows" as felt bond rather than any open door.

## Status of what this excludes

| Capability | Status | Extension path |
|---|---|---|
| Attraction, romance, couples | deferred | `attachment_proximity` and the accepted attraction concept on the same trust and familiarity |
| Groups, belonging, standing within a group | deferred | groups and institutions; the same states toward many; status toward each person and of oneself is proposed in [ADR-0037](ADR-0037-status-and-conflict.md) |
| Real hazards for `safety_threat` | deferred | World hazards as evidence ([ADR-0043](ADR-0043-their-shoes.md) proposes enabling `safety_threat` for vicarious danger first on the same family) |
| Whole-day fatigue beyond the social battery | deferred | the existing `rest` and `energy` families |
| Recombination of the new families from legacy parents | deferred | the existing family-keyed rule once both parents carry v4 |
| Faster recovery in the Body's inherited setting | deferred | the battery's recovery reads the setting from the Thread's own situations (private place, public venue, journey, reading) |
| Familiarity from unnoticed co-presence | deferred | the same shared-contact query over situations at one venue |
| A conversation continuing past the guard in the next invocation | deferred | the live encounter resumes from its recorded Story, if `bounded` endings appear |
| Thinning what comes to mind from a ground the Thread has had its fill of | deferred | memories' meanings in the same index, and the background retrieval leaving out the nearest half while fullness is felt (dry run: little gain once fullness is named on things) |
| Each interest felt by how it has been lately, in reflection | deferred | interests' meanings against the named ground, as books are |
| A place felt as where someone it misses often is | deferred | longing and the places where that person's situations are enacted |
| Fullness felt on people (one who always talks of that ground) | deferred | the people they talked with on that ground, from the same meanings |

No permanent constraint.

## Evidence (as slices land)

- Mechanical library balance: [review](../validation/social-body-urges-library-review.md).
- S1: deterministic, recorded and idempotent expression; spread-0 ablation.
- S2: the same conversation drains two Bodies differently; familiar strangers drain less; messages relieve hunger.
- S3: a kept appointment makes the next talk drain less, a broken one more.
- R2: seeing a bonded friend again after a week is a joy, after a day hardly anything; a stranger is never missed; a message answers longing for the exchange but not for presence; a light bond settles into memory and a deep one stays; a friend who wronged one is missed and guarded at once.
- R1: an old friend after six months is still known and trusted; time forgives a declined invitation and not a closed door; a friend's harm and a repeated one weigh more; the inherited pace of forgiving; kept faith never heals a scar; a second broken appointment brings back the first.
- Presence: a Thread is offered going over to someone it saw here and not to someone unseen, carries its thought, and stops at three; a morning among people eases each orientation as inherited; a run of messages eases missing someone far more than one, and never a Body that wants bustle.
- On staging: endings by kind; length by familiarity and trust; messages per pair per day; messages between people at the same place; approaches by intention and how many become conversations.
