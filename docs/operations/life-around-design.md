# The life around a Thread (design, Dec 28)

**Status:** audited and amended by Gemini (Dec 28); ready for G and Claude sign-off before building N0. Companion to `docs/operations/world-people-design.md` (World people, Threads meeting Threads), which it extends.

## Why

- **Neighbours cannot meet.** In `regenesis-news2` Hassan, Mikias and Bontu all grew up in Kirkos, Kaleb and Habiba in Lideta, yet the World holds three separate `Kirkos` places, two `Lideta` and two `a café in Kirkos`: `worldPlaceRef` puts the `threadId` into every `kind: "place"` ref and stamps `ownerThreadId` (`live-world-geography.mjs`). Neighbours are never co-present in their own neighbourhood; Kadir and Mikias met no one in two of three runs.
- **The news is right and still unspoken.** City news v2 is about the neighbourhoods and divides people (blanket stalls off a Gulele pavement, a registration rule at a meal queue), everyone hears it at home from family, and no one raises it in 43 live turns that carry it: talk happens between near-strangers at the museum and the library.
- **A day has no texture.** Between a Thread's own doings and its few people there is nothing: no neighbour seen, no one in hospital, no dog barking. Real days are mostly that.
- **Stories happen only at the library.** People have books at home and watch films with their families; novels and films are a life's batteries of other people's experience, and heroes are an identity compass for a social animal (G).

Nothing below adds a Body drive, a closed list of world content in code, or World-authored feelings. Each part feeds what the Body already reads, through the one happening path.

## N0. Shared neighbourhoods

- **One neighbourhood, many neighbours (`kind: "neighbourhood"` in `world_places`).** Extend `worldPlaceRef` and `resolveWorldPlace` (`live-world-geography.mjs`) with `kind: "neighbourhood"` — keyed by `(kind, name, city, country)` with **no `threadId` and no `ownerThreadId`**, exactly as `kind: "city"` already works today (`parentRef` = the shared city `wpl_...`). No separate neighbourhood table is needed:
  - `thread_known_places` stays unchanged — each resident gets a `(thread_id, neighbourhood_ref)` row on admission/resolution, so Threads only know places they have actually learned.
  - Private homes (`world_private_place_locations`, `place_episode_records`) and personal childhood corners (`kind: "place"`, keeping `ownerThreadId`) stay strictly private per Thread; only their `parentRef` points to the shared `kind: "neighbourhood"` ref.
  - Re-genesis retraction never touches or deletes shared `world_places` rows, so retracting one neighbour never affects another.
  - O6 `world_place_locations` geocodes Kirkos or Lideta **once** for all neighbours instead of once per Thread.
- **Its common places MUST be `world_public_places` (with `physicalVenue`).** Every co-presence, meeting, shared-happening, and appointment path in Fibre (`lived-social-meeting-presence.mjs`, `listCurrentVenueSituations`, `situated-percept.mjs`, `world-environment-opportunity.mjs`, `appointments.mjs`) keys strictly on `place.physicalVenue.ref` in `world_public_places`. A plain shared `world_places` row cannot host Thread-to-Thread co-presence.
  - Therefore, a neighbourhood's common places (its market, churches and mosque, a café or two, youth centre, bus stop) are authored once per neighbourhood to `data/world/places/<city>/<neighbourhood>.json` (open-world slice O2, human-inspectable and extensible) and admitted into **`world_public_places`** carrying `physicalVenue`, linked to their shared neighbourhood (`parentRef` = neighbourhood `wpl_...`, extending `admitWorldPublicPlace` to accept a `kind: "neighbourhood"` parent alongside public venues).
  - Local neighbourhood common places set `discovery.listed = false` so they do not flood city-wide City Guide for strangers across town; every Thread born or living in that neighbourhood receives them via `learnPublicPlace` on admission/arrival.
  - When verified street coordinates are absent, seed them with the neighbourhood's coordinates and `mapPrecision: "neighbourhood"`, so O6 `locatedEnd` resolves intra-neighbourhood trips as local walks (`aroundNeighbourhood.footMinutes`) without fabricating street-level distances.
- **Childhood places stay private.** A child's "café in Kirkos" is its memory's place and is not forced onto a common one; the Thread simply also knows Kirkos's common places, and life moves where it moves.
- **Then neighbours run into each other** at the market, after Friday prayer, at Sunday liturgy, on the way, at real hours and with real journeys (O6), using 100% existing indexed co-presence (`listCurrentVenueSituations`).

## N1. Meeting anywhere, homes included: emergent from the Body (G, Dec 28)

**Why.** Meetings happen only at public venues today: `meetingPlacesFor` offers only World-attested public venues ("only a World-attested public venue is a place two people can actually share", `appointments.mjs`), and co-presence, happenings and appointments all key on `physicalVenue.ref`. A home is private to its Thread and unknowable to others. In life people meet anywhere: a friend comes home for coffee, a neighbour drops by, family visits.

**The rule: World holds only physics; every behaviour comes from the Body (G).** No invitation rules, no standing-invitation constructs, no "close friends only", no scripted refusals. World says where people are, who knows what, and who is behind a door. Who wants whom, who asks, who opens, and how it lands are each Thread's own, from its Body.

**World physics (the only new rules):**

1. **One "here".** Two people are in the same place when they are at the same public venue or in the same private place (a home's rooms and yard fold to the home by place containment). One key, used by co-presence, meetings, happenings and appointments alike.
2. **Knowing where someone lives is knowledge.** A home is known only to those who were told or taken there (with its provenance), like any place a Thread learns.
3. **A private place has a door.** Anyone who knows where a home is may go there; a visitor stands at the door (in the street outside it) until someone inside opens it. Opening is a choice made at that moment, every time, by whoever is inside: the host if home, else the household (World people, from their record), else no one answers.

**Everything else emerges from Bodies, through drives and paths that exist:**

- **Wanting someone's presence.** Longing for a person (attachment), curiosity about them (exploration of people), the pull to hold its own or be recognised (standing), ease with company or with quiet company (social energy), each toward that specific person and by the Thread's own genes, press until the Mind acts: in person, by message, or a plan to go where they are.
- **Asking to meet.** The asking Thread's Mind proposes a time and a place it knows, its own home among them. Whether it offers home or a café comes from how it feels: at ease with this person, or wary of them (trust); wanting closeness, or wanting a crowd around; tired of people, or not.
- **Answering.** The other answers from its own Body toward that specific person: longing, wariness, a sting not yet healed, curiosity, tiredness. It may accept, decline, or offer another time or place. Nothing obliges either.
- **Dropping by.** Having been to someone's home once, a Thread knows the way. When its Body later presses toward that person, it may go and knock, unannounced, as its own choice.
- **At the door.** Whoever is inside decides then, from their Body now: closeness and trust open the door; tiredness, wariness, a meal half eaten, or an old sting keep it shut ("not now, we are about to eat"). An agreed visit is opened almost always, because the promise and the bond weigh in the host's Body (closure, trust), not because a rule says so.
- **How it lands.** Turned away, the guest feels it by its genes: the sting of a refusal from someone close (`refusal_by_close_person`), trust bruised. The host who refused may carry remorse of harshness or of shutting someone out. That is the awkwardness, and the risk an inviter takes, emerging from both Bodies. An inviter who has lived drop-ins it did not want may come to offer a café instead: its memories and its trust in that person carry the lesson, no rule does.
- **Inside.** Talk as anywhere, with the household present (World people) and a home's texture (coffee, food, the television on). Public views never show a home's identity: "visiting a friend in Kirkos".

## T1. Texture: the neighbourhood's news-of-nothing

**What it is.** A neighbour seen on the way, someone's car window broken, a parking ticket, old Almaz in hospital, a wedding tent going up, two dogs on leashes barking at each other: constant, mostly unnoticed, occasionally touching, like virtual particles in a vacuum (G).

**How it is made.** Each shared neighbourhood keeps a running *lately*: once a local day, Fibre draws the mix (whose doings: its World people and the households who live there; how ordinary; how small a misfortune or joy) and one call realizes several short items, each with the people and place it is about. About one cent a neighbourhood a day (~$0.006/Thread-day at 88 Threads).

**Storage and rows read (zero extra rows per regulation frame).** Store in two tiny `STRICT, WITHOUT ROWID` append-only tables: `world_neighbourhood_texture(neighbourhood_ref, day, item_id, ...)` and epoch-clamped `thread_seen_texture(thread_id, item_id, seen_at)`. Regulation frames (`livedRegulationForLivedHistory`) **never** read texture tables directly (0 extra rows/frame). Texture is read only inside `world.happening` (`LIMIT 4`, ~5 rows/call → ~4k rows/day at 88 Threads) and `world-day-lived` (once/Thread/night → ~400 rows/day).

**How it reaches a Thread, at no extra call.** Items ride inside **both** existing calls:
- `world.happening` (street / common-place stops): passes up to 2 unseen neighbourhood texture items; output carries a structured `usedTextureId: string | null` (never prose matching, same rule as `heardAroundHere` in `world.happening@6`). Attention lets it through only when it touches the Thread.
- `world-day-lived` (home evening stretch): folds at most 1 unseen item when a household member is home or the Thread went out in its neighbourhood that day.

**What it does in the Body, with existing percepts only:**

- **Familiar, so at ease.** The same faces and sounds make a known place predictable: stability for the place (ADR-0050) settles through existing `world_ambience_records` and `stabilityPercept`. A known neighbour seen counts as a known person present, easing ambient and familiar social contact by the Thread's genes, never closeness.
- **Elsewhere, by the genes.** An unknown place is not unstable (ADR-0050); it only lacks that ease. A Body drawn to new places enjoys it; one sensitive to crowds or noise is uneasy (sensory load, safety). Some Threads feel uneasy away from their neighbourhood, some do not.
- **Texture that breaks.** A car broken into on its own street enters through an observable happening in `thread_happenings`: a swing in a known place (stability unease, lasting; safety if danger). Repeated, a lasting guard.
- **People it cares about.** "Almaz is in hospital" enters via `recordHeardEncounter` (`channel: "told_about"`, `happened: "in_danger"` or `"hurt"`, `entity: "world_person:<id>"`), felt damped by how close Almaz is (their shoes). Note: visiting Almaz requires a reachable place, and remorse for not going fires only if the Thread forms an explicit unresolved intention or commitment (not automatically from a texture line alone).
- **Pondering.** At sleep the day lived gathers what passed; reflection keeps what moved it; texture is what neighbours talk about, and slowly evidence for views (V1).

## W1. The wider world: city, country, world, current

- **Reuse `world_city_news` (no second news table).** Add `scope TEXT NOT NULL DEFAULT 'city'` (`'city' | 'country' | 'world'`) and optional `attribution` / `license` / `url` metadata (or resolve by `sourceRef = work.ref` from the Library) via install-only migration. Then `thread_heard_news`, `heardLately`, `world.happening`, `world-day-lived`, and Thread-to-Thread spread all work identically across city, country, and world news at $0 extra model calls.
- **City:** World-authored civic news (N2), as now (`scope: 'city'`).
- **Country and world (empirical check on `.fibre/library/library.sqlite`):** never invented. Real, openly licensed reporting from the Library (`global-voices`, `live_feed`, `isReal: true`).
  - **Licence & attribution:** `integrations/library/global-voices.mjs` already verifies every post fail-closed (rejecting partner/All-Rights-Reserved/NC/ND notices) and records `license: "CC BY 3.0"`, `attribution: "Global Voices contributors, Global Voices (CC BY 3.0)"`, and `url`. Every public display preserves that CC BY 3.0 notice and link.
  - **Coverage & freshness reality check:** the current local bundle holds 50 Global Voices items (`2026-10-01` → `2026-12-13`, ~4.5/week globally) with **0 Ethiopia items** and ~2/week for Sub-Saharan Africa. Therefore: (a) keep `sync-library.mjs` running daily on staging for current dates; (b) broaden regional fallback from Ethiopia-only to **Ethiopia → East Africa / Sub-Saharan Africa** (using a 14-day lookback for sparse country/regional items and 7-day for world items) so past-dated rehearsals and live days actually have regional items instead of empty draws; (c) if richer Ethiopia coverage is desired later, add a second verified CC-licensed regional feed without inventing news.
- **How they arrive:** the radio or television at home, a paper at the café, someone who heard it; each heard with its age ("on the radio last night"). They carry concerns like city news, so they can meet a view.

## S1. Books at home

- **The household's shelf (reuse `venue_holdings`, no parallel books table).** The Birth Center gives each household 2–4 real `workRef`s drawn by Fibre from the Library's works by its faith, languages and schooling (`household.books: [{ workRef, title, keptBy, note }]`; the household pass says which of the drawn works this family actually keeps and who reads them; never an invented title). Confirm Library coverage for faith/language buckets before running the draw so households never draw empty sets.
  - **Admission:** admit `household.books` directly into existing `venue_holdings` keyed on `venueRef = home.ref` and `section = "home:shelf"`. Extend `venue-shelves.mjs` / `world-arrival-perception.mjs` so a Thread's private home (`getPrivatePlace !== null`) surfaces `"home:shelf"` and `"home:loans"` (today `shelvesOf` requires `place.physicalVenue`).
  - **Note on timing:** adult loans work immediately for already-living Threads; childhood `household.books` require admission on a Birth Center draw (or an idempotent household-shelf backfill for existing lives).
- **Loans.** Add one small `STRICT, WITHOUT ROWID` table `thread_book_loans(loan_id, thread_id, work_ref, from_venue_ref, home_place_ref, holding_ref, borrowed_at, due_at, returned_at)` (epoch-clamped on `borrowed_at`, max 2 active loans). Borrowing registers the holding under `home_place_ref` (`section = "home:loans"`), so **100% of existing reading (`encounter.reading`, `readHolding`, `booksToContinue`, `reading-closure.mjs`) works at home unchanged.**
- **Reading at home** is a stop like any other on the existing reading path (`encounter.reading`, sittings, passages).

## S2. Films at home

- **Reuse, never invent (zero new tables).** The Library already holds 72 grounded `library-screening` works (36 films + 36 books, CC BY-SA Wikipedia via `integrations/library/art-screening.mjs`: setting, characters in tension, scenes in order, never a moral). Home watching uses these on the existing `thread_readings` / `thread_reading_sittings` / `story_people_read` path by adding `channel TEXT NOT NULL DEFAULT 'read'` (`'read' | 'watched'`, install-only migration) — `ENTITY_CHANNELS` in `encounters.mjs` and `core/src/happening.mjs` (vividness 0.3) already support `"watched"` natively.
- **With the household.** Watched with family, it is something to talk about at dinner (World people, P2–P3).
- **Open, not closed.** Move `FIXED_ART_WORKS` out of `integrations/library/art-seeds.mjs` into a data file, data/library/art-seeds.json (to be created) so the catalogue can grow as data (open-world slice O5).

## H1. Heroes: an identity compass

A hero is an ideal self: who a person secretly wants to be ("What would Mandela do?"). G: make it a strong force.

- **Representation in `IdentityStore`: `kind: "ideal"`, `claimPredicate: { subject: "self", predicate: "aspires_to", object: figure }`** under `domain: "self_authored_identity"` (with `concerns` and `sourceReferences` citing lived memory, `reading:`, `sitting:`, or `encounter:`). Why a distinct `kind: "ideal"` rather than overloading `kind: "identification"`:
  - `decision-voices.mjs` already selects cleanly by `kind` (`identificationsOf` vs `viewsOf`), so `idealsOf(identityView)` stays orthogonal and can lead the Mind voice (`whoYouWantToBe`, ahead of `whoYouTakeYourselfToBe`) in both decisions and live talk;
  - `IdentityStore` locks `(domain, kind)` and `(subject, predicate)` across revisions of a claim, so giving ideals their own `kind` lets a hero grow, revise, or retire (`status: "retracted"`) without mutating childhood `identifies_like` records.
- **Where heroes come from:** childhood (a figure the memories hold), what it reads and watches (`figure:`), real people it learns about from the Library's texts. Always resting on something lived, read or watched; never assigned.
- **The Body behind it — strictly endogenous (never the World judging the Thread).**
  - `lived-experience-decision-store.mjs` already records each decision (`decisionId`, `options`, `voices`, `choice`, `why`, `outcomeRefs`).
  - During **`experience.consolidation`** (the Thread's own reflection, 0 extra calls), when a recent decision had an ideal in its `voices` (or matching its `concerns`), reflection sees `{ decision, ideal }` and **the Thread itself** optionally emits a private self-reading (`lived_up` | `fell_short` | `null`) with its own brief account.
  - That Thread-authored reading enters `thread_happenings` as `subject: "self", by: "self"` (using core `HAPPENINGS`, never a score beside the Body frame). Note: `meetingHappenings` in `happenings.mjs` currently filters `by !== "self"`, so wire `by === "self"` explicitly into `selfStanding` (`social-body.mjs`) and dry-run its magnitude/decay first per ADR-0052.
- **Heroes move.** A hero can grow or fall: something read that tarnishes them, a life that outgrows them. Reflection decides (revising or retracting the `kind: "ideal"` claim); some hold a hero for life.

## V1. Views moved by what is lived

Views today form only in childhood. True to life, a view moves when life keeps pressing on it: three break-ins and "Kirkos isn't what it was"; a friend's account of the cleared stalls against "the city should repair, not clear".

- **IdentityStore revision path (already supported).** `IdentityStore.recordAssertion` already supports append-only contiguous revision chains (`revision: N + 1`, `supersedesAssertionId`) and retraction (`status: "retracted"`), preserving prior revisions immutably.
  - **Predicate-slot rule:** `IdentityStore` forbids changing `claimPredicate.predicate` within a single `claimId` (`samePredicateSlot`). When a Thread revises the wording/nuance of a view, append `revision: N + 1` keeping its predicate; when a Thread *reverses* a borrowed view (e.g. from `shares_view_with` to `turns_from_view_of` or independent `holds_view`), retract the old `claimId` (`status: "retracted"`) and record a new `claimId` citing both the retracted `assertionId` and the new lived `sourceReferences`.
- **Plasticity & evidence bar (reuse `core/src/development.mjs`).** Gate reflection's view-revision slot with `consolidatedShare(ageYears)` from `core/src/development.mjs` (never a second plasticity formula) plus a minimum evidence bar (e.g. ≥ 3 distinct post-epoch lived sources touching that view's `concerns`, scaled by age plasticity), so views move only under sustained lived pressure and never flip-flop after a single talk.

## Slices, combined order, and gates

**Combined order with `world-people-design.md`:** **N0 first** (highest leverage, ~$0 ongoing cost, and gives P1/M1 shared neighbourhood places right away so neighbours stop colliding on duplicate per-Thread places and distant homes get local shared venues without 79-minute cross-town trips):

`N0 → N1 → P0 → P1 + P2 → M1 → T1 + W1 → S1 + S2 → H1 → V1 → P3`

| Slice | What | Owner | Pass / Fail Gate |
|---|---|---|---|
| **N0** | Shared `kind: "neighbourhood"` in `worldPlaceRef`/`world_places`; common places authored once per neighbourhood (`data/world/places/<city>/<neighbourhood>.json`) and admitted into `world_public_places` (`physicalVenue`, `listed: false`, residents learn via `learnPublicPlace`). | Gemini (shared refs, `admitWorldPublicPlace` neighbourhood parent, admission, resolution), Claude (common places authoring) | **Pass:** Kirkos ×3 and Lideta ×2 each share one neighbourhood ref; common places resolve through `listCurrentVenueSituations`; ≥ 2 neighbour pairs co-present at a neighbourhood common place in a 3-day rehearsal; O6 routes intra-neighbourhood walks cleanly. |
| **N1** | Meeting anywhere, emergent from the Body. World physics only: one "here" key for public and private places (replacing `physicalVenue.ref` in co-presence, meetings, happenings, appointments); knowing a home is knowledge with provenance; a private place has a door, opened at the moment by whoever is inside (existing embodied consent, ADR-0046). Behaviour from Bodies: proposals may name the proposer's own home; the other answers from its Body; dropping by is a plan to go where someone is; turned away is felt (`refusal_by_close_person`, trust; remorse for the host). | Gemini (the "here" key, home knowledge with provenance, the door in plan admission and co-presence, privacy), Claude (home among proposal places, the door's consent with the host's Body, dropping by in plans, prompts) | **Pass:** in a 7-day rehearsal at least one visit to a home; every entry decided at the door by someone inside; 0 behaviour rules (no grant or invitation constructs in code). |
| **T1** | Neighbourhood texture (`world_neighbourhood_texture`, `thread_seen_texture`), delivered in `world.happening` (structured `usedTextureId`) and `world-day-lived`; Body through existing percepts only. | Claude | **Pass:** most days carry 1–3 texture lines per Thread; 0 repeats in 7 days; 0 extra rows per regulation frame; ≤ $0.01/neighbourhood/day. |
| **W1** | Extend `world_city_news` with `scope` (`city \| country \| world`) + CC BY 3.0 attribution; ingest Global Voices (Ethiopia → East/Sub-Saharan Africa 14d fallback, world 7d) as `live_feed`. | Gemini (schema, feed ingestion, licence/attribution), Claude (draw, delivery) | **Pass:** each Thread hears ≥ 1 country/regional or world item in 3 days; 100% labelled real with CC BY 3.0 source & URL; $0 extra model calls. |
| **S1** | Household shelves in `venue_holdings` (`home:shelf`, `home:loans`) + `thread_book_loans`; reading at home on existing path. | Gemini (Library coverage check, candidate shelves, admission, loans), Claude (household pass, reading at home in plan) | **Pass:** each reading Thread reads at home in 3 days; 0 invented titles; 0 parallel reading tables. |
| **S2** | Home watching of `library-screening` via `channel: "watched"` on existing reading/story-people tables; a data file, data/library/art-seeds.json (to be created). | Gemini (catalogue as data, `channel` migration), Claude (watching encounter) | **Pass:** a watched film's figure appears in a memory, talk, or self-image within a week; vividness 0.3 through existing `watched` channel. |
| **H1** | `kind: "ideal"` (`aspires_to`) leading Mind voice; Thread-authored after-choice self-reading in `experience.consolidation` → `by: "self"` into `selfStanding` (dry-run first). | Claude (Mind, consolidation, dry-run), Gemini (`IdentityStore` / `idealsOf` / `selfStanding` wire) | **Pass:** dry-run confirms bounded standing/remorse decay; decisions touching a hero cite it; a choice the Thread reads as short of its hero leaves a felt standing gap with zero World judgment. |
| **V1** | Views revised/retracted via `IdentityStore` revision chains, gated by `consolidatedShare(ageYears)` and minimum lived-evidence bar. | Claude (reflection), Gemini (`IdentityStore` view revision/reversal helper) | **Pass:** ≥ 1 view revised with ≥ 3 lived provenance refs in a 7-day rehearsal; 0 revisions without evidence; prior revisions preserved append-only. |
