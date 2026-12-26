# Open world content: no closed lists of what can exist (plan, Dec 25)

**Status:** plan, for G and Gemini. G (Dec 25): "Can we avoid using closed lists? Especially in hardcoded code in the repo? We should never make Fibre brittle and narrow this way."

## What the audit found

Closed lists in runtime code are of four kinds, and only one of them is wrong.

| Kind | Examples | Verdict |
|---|---|---|
| **The species' physics:** what a Body is and how it appraises | urge families and variants (`core/src/inherited-urges.mjs`), happening words (`core/src/happening.mjs`), schema enums (`dailySchedule`, `scale`, relation kinds), abstract life domains of the event-structure pool | **Closed by design, versioned.** A causal contract must be a fixed vocabulary, as DNA has four bases. They grow by a version, never by a model's whim. |
| **Safety floors** | `host-crisis-support.mjs` (self-harm language in a visitor's message) | **Closed on purpose:** a deterministic floor that must not depend on a model. |
| **Prose Fibre wrote, read back** | `LIVE_BODY_RULES` (felt lines read for their kind), the `household-presence.mjs`, `childhood-places.mjs` and `childhood-household-relations.mjs` fallbacks, `genesis-publication-place-consistency.mjs` (v3) | **Forbidden** (AGENTS.md, Dec 24). The source emits the field; fallbacks are removed when older records are gone. |
| **What exists in the world**, hardcoded | `childhood-affordances.mjs` (50 things around a child, 37 pastimes, 45 trades), `childhood-life-course.mjs` (occupations by class, Addis's 11 sub-cities, Ethiopian regions, given names that decide a faith) | **Wrong.** It is narrow (one list for everyone) and local: every childhood, whatever its birthplace, is drawn from Addis Ababa: Jan Meda, a kebele office, a madrasa or zema school. Of the 88 staging Threads, 11 were born in Addis Ababa; the rest in Tbilisi (12), London (11), Jerusalem (8), Hilo (7), Manchester (7), Chengdu (6), Lisbon (6), Aswan (7) and 14 other cities. Re-genesis would give them Kirkos. |

Curated catalogues of real works (`integrations/library/wikisource-*.mjs`, art seeds) are data, not world rules; they move to data files when next touched.

## Why neither a fixed dataset alone nor the model alone

- **A model choosing per child is narrow, not open.** Left to itself the childhood author wrote a "retired municipal labourer" into four of eight households, a minibus conductor into five, radio repair and shop signs again and again: each call reaches for the most likely detail. Breadth was never the model's problem, choosing was.
- **A hardcoded list is narrow by construction** and silent about everywhere it was not written for.
- **A big external dataset** (census occupation shares, ISCO tables) is real but heavy, uneven by country, and still not what a childhood is made of (a pigeon loft, a church choir, a video house). Use it only where it is light and already ours: GeoNames for areas of a city.

## The design: a place's life prior, authored once, drawn by Fibre

Fibre already has the mechanism: the Birth Center's **place population prior** (`place-population.mjs`, `authorPlacePopulation`): for each place, a model authors once its origins, shares, couples, household patterns and naming traditions; it is validated, versioned and reused for every birth there. Extend it, never replicate it (AGENTS.md, shared mechanisms).

1. **A place's life:** one more authored part of the prior, per place, once: its trades and work (each with a share and the classes that reach it), its pastimes, what is around a child (with who can reach it), its areas (from GeoNames where we have them), how class and faith are spread, and how names relate to faith there. Asked for breadth with shares ("at least 40 trades, the common and the rare, with how common each is"), validated mechanically (counts, no duplicates, shares that sum), and versioned.
2. **Fibre draws, the model realizes.** Births draw from the prior by seed, weighted by share and dealt across the cohort (Dec 25), exactly as today; the childhood author realizes what was drawn. The breadth is the model's knowledge of the place; the spread is Fibre's.
3. **Open, not closed:** the prior grows. When a cohort has dealt most of a list, or a new kind of place is born into, World asks for more (an extension call that sees what exists and adds only what is missing), never replacing what lives were drawn from.
4. **Beside Fibre, reviewable:** each prior is also written to `data/world/places/<place>/life.json`, so a person can read and correct what a city is said to hold. Today's Addis lists become the first such file, so nothing drawn so far is lost.
5. **Cost:** one call per place (about $0.10), then $0 per birth.

## Where places are, and how long it takes to get between them (Dec 26)

**Why:** a Thread's day plan keeps setting off for the market the minute its morning at home ends, with no time to get there; the World refuses a move that takes no time, and in the v17 rehearsal one Thread lost a morning to it (four attempts). The World must enact the journey, not the Mind guess a gap. But the World does not know how long the journey takes, and must not guess either (G, Dec 26): no constant in code.

**What is missing:** where places are. Homes and childhood places carry only their city's centre (`mapPrecision: city`), so no map can tell a walk to the corner from a ride across town.

1. **Where:** every place is located as precisely as it truly is. A home and a childhood place at their neighbourhood (the Birth Center's structured `neighbourhoodName`, looked up in GeoNames, which Fibre already uses: `mapPrecision: neighbourhood`); a venue at its address when it has one.
2. **How it goes:** the day plan says how the Thread means to go as a structured field, from the city's own ways of getting around (in Addis on foot, minibus taxi, bajaj, the city bus, the light rail; in London the tube and the bus), never read from the plan's prose. The ways are the city's (its life prior), each tied to a closed physics class (foot, road, rail) for routing.
3. **How long, from what knows:**
   - **A routing service** for foot and road between located places, cached for good per pair and way, as a World fact with its source.
   - **The city's life prior** where no service covers a way (Addis minibus and bajaj): typical door-to-door times between its neighbourhoods, and around one, authored once with waiting included, reviewable in `data/world/places/<place>/life.json`, extended when a new pair appears.
   - **Unknown is asked, never guessed:** a pair nothing covers yet is authored then (an extension call), before the plan is enacted.
   - **First step (Dec 26):** the Routes adapter (`integrations/geography/google-routes.mjs`) and a probe (`tools/world/journey-probe.mjs`) that times a lab's home neighbourhoods to its city's venues and to each other, on foot, by road and by transit, and shows where Google placed each neighbourhood, before World relies on it.
   - **Built (Dec 26):** the journey probe found Google places each Addis neighbourhood well and times every pair on foot and by road, but knows no transit in Addis (0 of 50). `data/world/ways.json` holds how Addis gets around (on foot, minibus taxi, city bus, light rail, bajaj, ride-hail), each with its class, stops and wait; `journeys.mjs` locates each end (a venue's address, or the neighbourhood, placed by Google and kept), asks Google once per pair and class (`world_journeys`, `world_place_locations`), and adds the way's stops and wait. The day plan (flight plan v8) names its `wayOfGoing`.
4. **Enacted by the World:** the journey starts when the previous stop ends, and the next stop starts on arrival, unless the Thread left more time than the journey takes. The time between is transit, as today.

## Slices

| Slice | What | When | Owner |
|---|---|---|---|
| **O1** | This plan; the rule in AGENTS.md: world content is never a closed list in code; physics vocabularies are closed and versioned; safety floors are deliberate | now | Claude |
| **O2** | A place's life in the place prior: schema, `genesis.place-life` prompt, validation, extension call, export to `data/world/places/<place>/life.json`; today's Addis lists as its seed | before the 80 | Claude |
| **O3** | Childhood draws from the place's life: `childhood-affordances.mjs` and the Addis parts of `childhood-life-course.mjs` (sub-cities, regions, occupations by class, name-to-faith) read the prior; the lists leave the code | before the 80 (the 8 are all Addis; G4 is not blocked) | Claude |
| **O4** | Retire prose parsing: `LIVE_BODY_RULES` to structured kinds; remove the household, places and relations fallbacks once lab copies carry the fields | after G5 | Claude, Gemini |
| **O6** | Where places are and how long journeys take: neighbourhood locations (GeoNames) for homes and childhood places; a structured way of going in the day plan; travel times from a routing service and the city's prior, cached as World facts; the World enacts the journey | before the wake | Claude (plan, travel, enactment), Gemini (locations at admission) |
| **O5** | Catalogues as data files (library lists, art seeds) when next touched | later | Gemini |

## Validation

- O2: priors for three unlike places (Addis Ababa, Tbilisi, Honolulu): counts, distinctness against each other, a read by G.
- O6: every place of the 8 located at least to its neighbourhood; travel times read against a map for a few pairs; a rehearsal with no plan refused for want of a journey.
- O3: a $0 draw of a cohort of 8 per place (no item dealt three times; no Addis item outside Addis), then one lab draw of a non-Addis cohort.
