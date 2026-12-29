# The pull outward and the lessons of the world (design, Dec 29)

## Why

G (Dec 29): "Home is an emotional shelter, so it gives the Thread strength, but there is a force of discovery, growth, exploration and risk in the Body that should push it outward into the big wide world. The more the home base gives us confidence, the more we may choose to go out and explore; a bad home may push us out too. The home should not suppress the urge to go out. What should is bad world experiences, which push a Thread back to a comforting home. A Thread with a bad home and a bad world is lost, and that should be very rare." And: "These are key Body urges that push the Thread to exploration and discovery. Threads need to put themselves into situations that maximize exploration and self-growth. It should be in their Body. Bad experiences can teach Threads to be careful, that the world can bite. Some of it is genetic (cautious or optimistic), some is learned the hard way, so older Threads are less naive, and they can learn it from books or others, not only from their own experience."

Evidence (rehearsal p3-warmth, Dec 28): with family warm and present, loneliness eased at home and Thread-to-Thread talk fell (11 live turns, 2 social chances acted, against 17–32 and 5–9 before). Threads did not go out less; nothing pushed them toward what was new. Reading the code:

- The exploration urge (inherited: places, people, ideas, making) is fed only by a subject newly learned and a talk that brought something new (`knowledge.mjs` `noveltyLevel`). A street never walked, a person never met, a thing never done: none of it is new to the Body.
- The safety urge (inherited: distance from threat, shelter, help from a known person) is fed in adult life only by others in danger (`vicarious.mjs`). Being threatened, harmed or humiliated oneself does not reach it, and no shelter eases it.
- Development exists (`core/src/development.mjs`: a felt ledger of what moved the Body, read back as how far each urge has moved from what was inherited; hurts that cut deep sensitize, joys grow the appetite, mild repetition dulls; childhood consolidates more). The World writes ledger rows but never reads them back into the Body, and the deployed organism policy has plasticity 0. So neither a childhood nor an adult life shapes the adult Body: nothing is learned the hard way.

## The principle

Two forces, both in the Body, both inherited and both shaped by life; the Mind feels both and chooses (no coupling rule between them):

- **The pull outward** (exploration, mastery): the hunger for what is new and for growing; it builds with sameness and eases with what is new, each Thread by its own flavour.
- **The lessons of the world** (safety, trust): what the world has done to this Thread and to others it knows of; it eases at a shelter as far as the Thread is bonded to who is there.

A warm home eases loneliness and the safety urge, so nothing holds the pull outward back (the secure base). A cold home eases neither, so loneliness pushes out. A bad world raises the safety urge, which pulls home where home is warm. Only a bad world with a cold home leaves the safety urge with nowhere to settle.

## What feeds the pull outward (exploration and mastery urges)

Each is a lived event the World already records, counted as novelty for the exploration urge (or competence for mastery) and weighted by the Thread's inherited flavour: its own flavour fully, the others partly (as company eases each Thread by its inherited flavour). No new urge, no new rule.

1. **Firsts.** A place first visited; a neighbourhood or part of the city first seen; a World person or Thread first met; a doing first done (the childhood record already marks firstTime); a kind of place never been to (the first market, the first stadium).
2. **Surprise.** A happening, talk or reading that brought something new (engagement readings `new`, `some_new`, already counted) and a view met that the Thread does not hold (a held view contested, from live talk and World people).
3. **Stretch.** Something tried at the edge of what it can do: achieved or failed in a doing, a skill used somewhere new, a book harder than its last. Feeds mastery (competence) and, when first, exploration.
4. **Elsewhere, through others.** What it reads or watches of places and lives far from its own, and what friends and family tell of places and people (`told_about`). Counted at the channel's vividness (read, watched, told: less than lived), so stories feed the hunger without replacing going.
5. **Sameness.** The same few places, people and doings across a week let the hunger build (the existing novelty level fades with the hours; with nothing new it presses).

And what the Mind is offered when the hunger presses, so it has somewhere to go: known places it has never been to, parts of the city it has not seen (the flight plan's structured `newPlace`), programmes on now, people it has heard of. The Mind chooses; the Body only makes it restless.

## What the world teaches (safety and trust urges)

1. **Inherited.** Each Thread's safety and trust loci (gain, felt threshold, persistence) already make it cautious or bold, quick or slow to settle. Unchanged.
2. **Lived first-hand.** When the Thread itself reads that it was threatened, harmed, cheated, humiliated or left in danger (its own regard and live happenings, never the World's judgment), its safety urge rises, its trust toward the one who did it falls (existing), and its trust in strangers and unknown places lowers a little.
3. **Shelter.** The safety urge eases at home as far as it is bonded to who is home there (the same bond-scaled ease as closeness, P2b), and with a known helper (orientation help_from_known_person).
4. **Learned.** Wire development into the World Body: the regulation reads its felt ledger (childhood rows admitted at re-genesis, adult rows written now) through `developmentFrom` and applies the offsets, with a plasticity above 0. Then:
   - a hurt that cut deep sensitizes the safety urge (felt sooner, held longer): the world can bite;
   - joys of discovery grow the appetite to explore (a Thread whose firsts went well goes looking for more);
   - mild repetition dulls (habituation);
   - a childhood carries into the adult Body, consolidated (sensitive periods), so a Thread that entered at 38 has lived more and moves less than one that entered at 19.
5. **From books and others.** Dangers that befell people it read of or was told of already move its safety urge in the moment (their shoes); those frames are lived moments, so their ledger rows shape development too, at the channel's lesser weight.

## Gemini's audit (Dec 29), taken in

- **The hunger already presses; nothing relieves it.** In p3-warmth the exploration urge pressed in 40 of 52 flight plans (median 0.26, up to 0.98), yet going somewhere new is not new to the Body, and the Mind's 20–23 places are not marked as known or never been to. E1 fixes both ends.
- **Development is persisted, not cached in memory** (Durable Objects hibernate): one row per Thread per local day, `thread_development_snapshots` (offsets, ledger count, policy digest, epoch), rebuilt once a day from the childhood rows plus the newest adult rows (the ledger read today orders oldest first and would drop the newest hurts past 2,000 rows), memoized in the pass cache.
- **Development reaches every locus.** The lived regulation also reads inherited loci directly (trust forgiveness, novelty fade, standing, mood persistence); the inherited-locus accessor takes the offsets too, or persistence would never move.
- **Firsts get their own small store.** Situations carry the place inside their record and known places say knowing, not visiting: an append-only, epoch-clamped `thread_firsts` (place, neighbourhood, kind of place, person, doing), indexed by time, read for the week's novelty and for the places never been to.
- **One's own hurts are first-hand, not vicarious.** A dedicated safety percept in the core (threats lived, at home or not, bond with who is home, a known helper near, distance from the threat), one per inherited orientation (shelter, help from a known person, distance from threat), not the others path (damped by half and scaled by attitude). Threatened, harmed and in danger carry a self safety entry in the happening vocabulary; humiliation stays with standing. Wariness of strangers comes from trust sensitizing in development, not a separate variable.
- **Flavour weighting happens in the core** (ADR-0052): the World passes novelty by flavour (places, people, ideas, making); the core weighs it by each Thread's inherited and developed orientation.
- **Gates, sharpened.** E2 is proven by a controlled counterfactual (the same recorded threat with a warm home and a cold one), then observed over seven days. Firsts: cohort median at least one a Thread-day, spread following the exploration locus (a cautious Thread may have quiet days). E3 dry run: no urge family pinned at its bound for all eight. Durable Object reads: at most 25 more rows per cold frame across E1–E3.

## E4: what a place could bring (Dec 29, after the e1-e2 rehearsal)

**The hunger is for new experience, not for new places.** A never-been place is one way to it. A known place also invites new experience: people there not yet met, books on its shelves not yet read, something on today, a thing it affords that the Thread has never done. The e1-e2 rehearsal showed the gap. Firsts fell from 23 to 19 to 2 a day. On day 3, six plans felt hungry for a change of scene, and only 1 of 29 stops went somewhere new. The Mind was offered "never been here" and nothing else new, and it saw no new experience in the places it knew.

**World (physics): what each place on offer could bring this Thread that would be new to it.** These are facts the World already holds, measured against this Thread's own record. They go on each available place in the flight plan as a structured `couldBring`, made of kinds and counts only, with no names and no prose:

| Flavour | What could be new there | World facts |
|---|---|---|
| places | never been here; a neighbourhood not yet seen | `visitedPlaceKeys`; neighbourhood firsts |
| people | its regulars this Thread has not met | World people whose here is the place, less those met (a first meeting, a learned name, regard or tone, own household) |
| ideas | books on its shelves not yet read; a programme on during the horizon not yet attended | venue shelves and readings; `programSittings` and programme firsts |
| making | things the place affords that it has never done | the place's `affordances` and doing firsts |

**Body: the hunger felt on the places that could answer it.** This is the same mechanism that moved the Mind for books (C3: a vague line moved nothing; the same feeling on each thing did). When the novelty drive presses, each place gets a line for what it could bring, only in the Body's own flavour. A Body hungry for anything sees all four flavours. A sated Body sees none. Example lines:
- "There are people there you have not met."
- "There are books there you have not read."
- "Something is on there today that you have never been to."
- "There are things to do there you have never done."
- "Somewhere you have never been."

The Mind still chooses.

**Lived: a new experience at a known place feeds the hunger too.** This closes the loop:
- **The occasion's own newness.** `encounter.attention` returns the Thread's own reading of how new the occasion was (`new` / `some_new` / `none`; no extra call). That reading is kept as an engagement reading with `sourceKind: "occasion"`. It counts as people when the occasion featured people, and as places otherwise. Surprise (item 2 above) now reaches the World's occasions, not only talk and books.
- **Doings.** A flight-plan stop may name a `doing`, chosen from the place's affordances (a structured enum, never parsed from prose). When enacted, it records a doing first, so making is fed for the first time.
- **Programmes.** A programme first attended is recorded as a first, and feeds ideas.

**Cost:** one indexed `here_ref` read per place on offer, with the place cache shared. Shelves, programmes and affordances come from the place record already read. No new model calls.

**Gates (3 days, then 7):**
- Day-3 firsts and new experiences per Thread are at least half of day 1's.
- A Body hungry in one flavour picks a place that could bring that flavour more often than the places on offer would by chance.
- New experiences per Thread-day vary by flavour, following the exploration locus.
- Thread-to-Thread turns hold at or above 17.

| Slice | What | Owner |
|---|---|---|
| **E4a** | `couldBring` per place (places, ideas, making; people through Gemini's met set); felt lines by flavour; `encounter.attention` newness reading → engagement reading `occasion`; flight-plan stop `doing` (enum) | Claude |
| **E4b** | `metPeopleKeys(threadId)` (first meetings, learned names, regard, tones, household); doing first recorded at enactment from the stop's `doing`; programme first at a sitting; an unread-on-shelf read helper | Gemini |

`new-places-felt.patch` (never-been places only) is superseded by E4a and is not applied.

## E4c: where new experience tends to happen (Dec 29, after the e4 rehearsal)

**New is a proxy, not the goal.** The urge is for growth through new experience. A new place is a good bet for new experience, which makes "new" a statistical heuristic and nothing more. Once the new places run out, the urge does not stop. It keeps sending the Thread out of the home, to the known places most likely to bring something new. All of this is Body regulation, and the choice of where to go emerges from it.

The e4 rehearsal showed what happens without this. The new places ran out (firsts per day: 82, 24, 9). New experiences then ran out with them: occasions read as new or some_new went 11, 11, 1 a day. Meanwhile the hunger lines stayed in almost every plan. The Body knew it was hungry but did not know where the new tends to come from, because the felt lines (E4) said only "something here is new", a category that empties.

**The Body learns where the new has come from.** For each place a Thread could go, the World measures one thing from the Thread's own record: how often its stays there have brought it something new. That is the place's **experience potential**, by flavour. It is an expectation learned from experience, much as a person learns which café, market or street tends to surprise them.

- **What counts as a new experience during a stay at a place:**
  - its own readings of what was new: occasions, talk turns, book sittings (`new` counts fully, `some_new` half);
  - firsts made there: people met, things done, places, kinds of place.
  
  These are assigned to the place by time, within that stay. Reflections are not tied to a place.
- **What the stays are:** its own situations at the place over recent weeks.
- **The estimate:** new experiences plus a prior, divided by stays plus the prior's weight. A place that has often brought something new keeps its pull. A place where nothing has happened in many stays loses it. A place visited once or never is judged mostly by its prior.
- **The prior is the World's facts about the place,** read as what it could bring (E4 `couldBring`, felt only):
  - never been, or regulars there it has not met (in the horizon);
  - books, or a programme on;
  - pursuits it has never done.
  
  A place with none of these has a low prior. Home's prior is low, and its own record usually keeps it low.
- **Fading:** older stays and older new experiences count less, at the half-life of the Thread's inherited exploration persistence. A place that once surprised it slowly stops pulling unless it surprises it again.
- **By flavour:** occasions with no people feed places; occasions with people, talk turns and people met feed people; book sittings and programmes feed ideas; things first done feed making. A Body's own flavour counts fully and the others at half, as for novelty itself.

**Felt, not listed.** While the novelty drive presses, each place carries a line banded by its potential in the Body's own flavours:
- "Something new has often come your way there." (learned, high);
- "There is a good chance of something new for you there." (prior or learned, middling);
- nothing when the potential is low.

The hunger line itself stays general ("hungry for a change of scene", "for new faces"). The pull now points at the places most likely to answer it, old or new. A sated Body feels no such lines. The Mind still chooses.

**Cost:** one recent-situations read per plan (the Body already reads the readings and firsts), and a pure computation per place. No new model calls and no new storage.

**Gates (3 days, then 7):**
- New experiences per Thread-day (readings `new`/`some_new` plus firsts, without day-1 doings) do not collapse: day 3 is at least half of day 2.
- Out-of-home stops for hungry plans stay level across days, and are more frequent than for sated plans.
- Places chosen by hungry plans have a higher realized potential than the average place on offer.
- Home is not chosen by hungry plans for hunger's sake. Being at home is decided by the other urges (rest, closeness, shelter).

| Slice | What | Owner |
|---|---|---|
| **E4c** | `experiencePotential` per place (stays, new experiences by flavour, prior from `couldBring`, fading by exploration persistence); felt lines banded by potential replace the categorical lines | Claude |
| **E4d** | A tag in the place data marking each activity as everyday or a pursuit; only pursuits feed making and its prior | Gemini (place loaders, data) |

## Slices

| Slice | What | Owner |
|---|---|---|
| **E1** | Novelty by flavour from firsts, surprise, stretch and elsewhere, weighed in the core; flight plan marks places never been to | Gemini (`thread_firsts`, writes at arrival and first meetings, reads); Claude (novelty percept by flavour, core weighting, flight plan) |
| **E2** | First-hand safety percept; threatened, harmed, in danger feed it; shelter and a known helper ease it by bond | Claude (core percept, happening vocabulary, World percept from own happenings, counterfactual test) |
| **E3** | Development in the World Body: daily persisted snapshot, offsets applied to every locus, plasticity from a dry run | Gemini (`thread_development_snapshots`, ledger rebuild, inherited-locus offsets, policy); Claude (dry run on the Addis 8, plasticity value) |

**Gates (3-day rehearsal, then 7):** Thread-to-Thread live turns and social chances acted back at or above the p2-w1 level; firsts at a cohort median of at least one a Thread-day, spread following the exploration locus; exploration pressure varies by flavour and by how new each Thread's days were; E2's controlled counterfactual (the same threat, warm home against cold) shows the warm home easing safety and the cold one not, then seven days observed; development offsets bounded and explainable per Thread, none pinned for all eight (dry run first); at most 25 more DO rows per cold frame; no new model calls; cost unchanged.

## Never

No rule that sends a Thread out or keeps it home; no quota of firsts; no World-written feeling. The Body feels, the Mind chooses.
