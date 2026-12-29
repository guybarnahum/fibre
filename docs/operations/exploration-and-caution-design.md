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

## Slices

| Slice | What | Owner |
|---|---|---|
| **E1** | Novelty by flavour from firsts, surprise, stretch and elsewhere, weighed in the core; flight plan marks places never been to | Gemini (`thread_firsts`, writes at arrival and first meetings, reads); Claude (novelty percept by flavour, core weighting, flight plan) |
| **E2** | First-hand safety percept; threatened, harmed, in danger feed it; shelter and a known helper ease it by bond | Claude (core percept, happening vocabulary, World percept from own happenings, counterfactual test) |
| **E3** | Development in the World Body: daily persisted snapshot, offsets applied to every locus, plasticity from a dry run | Gemini (`thread_development_snapshots`, ledger rebuild, inherited-locus offsets, policy); Claude (dry run on the Addis 8, plasticity value) |

**Gates (3-day rehearsal, then 7):** Thread-to-Thread live turns and social chances acted back at or above the p2-w1 level; firsts at a cohort median of at least one a Thread-day, spread following the exploration locus; exploration pressure varies by flavour and by how new each Thread's days were; E2's controlled counterfactual (the same threat, warm home against cold) shows the warm home easing safety and the cold one not, then seven days observed; development offsets bounded and explainable per Thread, none pinned for all eight (dry run first); at most 25 more DO rows per cold frame; no new model calls; cost unchanged.

## Never

No rule that sends a Thread out or keeps it home; no quota of firsts; no World-written feeling. The Body feels, the Mind chooses.
