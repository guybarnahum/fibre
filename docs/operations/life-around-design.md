# The life around a Thread (design draft for Gemini's review, Dec 28)

**Status:** draft from G's direction (Dec 28), for Gemini to audit and improve before building. Companion to `docs/operations/world-people-design.md` (World people, Threads meeting Threads), which it extends.

## Why

- **Neighbours cannot meet.** In `regenesis-news2` Hassan, Mikias and Bontu all grew up in Kirkos, Kaleb and Habiba in Lideta, yet the World holds three separate `Kirkos` places, two `Lideta` and two `a café in Kirkos`: `worldPlaceRef` puts the `threadId` into every `kind: "place"` ref and stamps `ownerThreadId` (`live-world-geography.mjs`). Neighbours are never co-present in their own neighbourhood; Kadir and Mikias met no one in two of three runs.
- **The news is right and still unspoken.** City news v2 is about the neighbourhoods and divides people (blanket stalls off a Gulele pavement, a registration rule at a meal queue), everyone hears it at home from family, and no one raises it in 43 live turns that carry it: talk happens between near-strangers at the museum and the library.
- **A day has no texture.** Between a Thread's own doings and its few people there is nothing: no neighbour seen, no one in hospital, no dog barking. Real days are mostly that.
- **Stories happen only at the library.** People have books at home and watch films with their families; novels and films are a life's batteries of other people's experience, and heroes are an identity compass for a social animal (G).

Nothing below adds a Body drive, a closed list of world content in code, or World-authored feelings. Each part feeds what the Body already reads, through the one happening path.

## N0. Shared neighbourhoods

- **One neighbourhood, many neighbours.** A neighbourhood is a shared World place: one ref per city and name, no owner, known to every Thread born or living there. Its children stay as they are: a Thread's home and its own corners (a relative's stall, the doorway it repairs radios at) remain its own.
- **Its common places.** A neighbourhood has places everyone in it knows: its market, its churches and mosque, a café or two, a youth centre, a bus stop. They are authored once per neighbourhood from what the model knows of it (the open-world plan's place life, O2, at neighbourhood scale), as shared World places under the neighbourhood, written to `data/world/places/<city>/<neighbourhood>.json` so a person can read and correct them, and extended when a Thread names one that is missing. Every Thread there knows them.
- **Childhood places stay private.** A child's "café in Kirkos" is its memory's place and is not forced onto a common one; the Thread simply also knows Kirkos's common places, and life moves where it moves.
- **Then neighbours run into each other** at the market, after Friday prayer, at Sunday liturgy, on the way, at real hours and with real journeys (O6).

## T1. Texture: the neighbourhood's news-of-nothing

**What it is.** A neighbour seen on the way, someone's car window broken, a parking ticket, old Almaz in hospital, a wedding tent going up, two dogs on leashes barking at each other: constant, mostly unnoticed, occasionally touching, like virtual particles in a vacuum (G).

**How it is made.** Each shared neighbourhood keeps a running *lately*: once a local day, Fibre draws the mix (whose doings: its World people and the households who live there; how ordinary; how small a misfortune or joy) and one call realizes several short items, each with the people and place it is about. About one cent a neighbourhood a day.

**How it reaches a Thread, at no extra call.** Items ride as lines inside calls that already run: the place's `world.happening` (on the street, at the café), the day lived (told at home). Attention lets one through only when it touches the Thread.

**What it does in the Body, with existing percepts only:**

- **Familiar, so at ease.** The same faces and sounds make a known place predictable: stability for the place (ADR-0050) settles. A known neighbour seen counts as a known person present, easing ambient and familiar social contact by the Thread's genes, never closeness.
- **Elsewhere, by the genes.** An unknown place is not unstable (ADR-0050); it only lacks that ease. A Body drawn to new places enjoys it; one sensitive to crowds or noise is uneasy (sensory load, safety). Some Threads feel uneasy away from their neighbourhood, some do not.
- **Texture that breaks.** A car broken into on its own street is a swing in a known place: unease by its stability genes, lasting; safety if danger. Repeated, a lasting guard.
- **People it cares about.** "Almaz is in hospital" is felt as if it were its own, damped by how close Almaz is (their shoes): concern for others in need may take it to visit; not going may later weigh (remorse).
- **Pondering.** At sleep the day lived gathers what passed; reflection keeps what moved it; texture is what neighbours talk about (hearsay chains), and slowly evidence for views (V1).

## W1. The wider world: city, country, world, current

- **City:** World-authored civic news (N2), as now.
- **Country and world:** never invented. Real, openly licensed reporting already in the Library (Global Voices), as `live_feed` items labelled real with their source, published before the World's now and within about a week. The World's calendar is the real calendar: staging runs on real time; a rehearsal set in the past gets the reporting from just before its own dates. Country items will be sparse (a few a week), world items daily.
- **How they arrive:** the radio or television at home, a paper at the café, someone who heard it; each heard with its age ("on the radio last night"). They carry concerns like city news, so they can meet a view.

## S1. Books at home

- **The household's shelf.** The Birth Center gives each household a few books drawn by Fibre from the Library's real works by its faith, languages and schooling; the household pass says which of the drawn ones this family actually keeps and who reads them. Never an invented title. The child's memories can hold them ("my father read it aloud at night"); the adult Thread finds them at home.
- **Loans.** A Thread borrows a Library book and takes it home: the loan moves the holding to its home.
- **Reading at home** is a stop like any other on the existing reading path (`encounter.reading`, sittings, passages).

## S2. Films at home

- **Reuse, never invent.** The Library already holds 36 films and 36 books as grounded renderings from their CC BY-SA Wikipedia articles (`art-screening.mjs`: setting, characters in tension, scenes in order, never a moral). Home watching uses exactly these, on the existing `watched` channel (vividness 0.3), a sitting at a time.
- **With the household.** Watched with family, it is something to talk about at dinner (World people, P2–P3).
- **Open, not closed.** `FIXED_ART_WORKS` is a list in code (`art-seeds.mjs`); it becomes a data file that can grow (open-world slice O5).

## H1. Heroes: an identity compass

A hero is an ideal self: who a person secretly wants to be ("What would Mandela do?"). G: make it a strong force.

- **Where heroes come from:** childhood (a figure the memories hold: a grandfather, a saint, a runner the household admired, already an identification with a figure); what it reads and watches (story figures it forms links to, `figure:`); real people it learns about from the Library's texts (Jesus, Mandela, Abebe Bikila, Jobs). Always resting on something lived, read or watched; never assigned.
- **The compass.** In every decision a hero bears on, the Mind hears the hero first, in the Thread's own words ("I want to be like Mandela, who forgave the men who jailed him"); in live talk too. A self-image of kind identification with a figure and stance `like`, marked as an ideal, leads the Mind voice.
- **The Body behind it.** After a choice, reflection sets what it did against what its hero would have done. Short of it: its standing with itself falls below what it expects of itself (the self standing gap, felt by its genes like a slight from within) and a remorse of broken faith with its own ideal. Like it: the same standing satisfied, quiet pride. Felt by each Body's genes, never imposed.
- **Heroes move.** A hero can grow or fall: something read that tarnishes them, a life that outgrows them. Reflection decides; some hold a hero for life.

## V1. Views moved by what is lived

Views today form only in childhood. True to life, a view moves when life keeps pressing on it: three break-ins and "Kirkos isn't what it was"; a friend's account of the cleared stalls against "the city should repair, not clear". Reflection revises a view (or forms a new one) when lived evidence (texture, news heard, talk, stories) bears on its concerns again and again, as far as that Body's plasticity lets it (ADR-0053), with provenance. Retracted views stay history.

## Slices

| Slice | What | Owner | Gate |
|---|---|---|---|
| **N0** | Shared neighbourhood places; common places authored once per neighbourhood and known to all who live there | Gemini (shared refs, admission, resolution), Claude (common places authoring) | Kirkos ×3 and Lideta ×2 each share one neighbourhood; neighbours co-present at least weekly in a 3-day rehearsal |
| **T1** | Neighbourhood texture, delivered inside existing calls; Body through existing percepts only | Claude | Most days carry a few texture lines per Thread; no repeat in 7 days; ≤ $0.01 a neighbourhood a day |
| **S1** | Household shelves from the Library's works; loans; reading at home | Gemini (shelves in the candidate, loans), Claude (household pass, reading at home in the plan) | Each reading Thread reads at home in 3 days; no invented title |
| **S2** | Home watching of the Library's screenings; art seeds as data | Gemini (catalogue as data), Claude (watching encounter) | A watched film's figure appears in a memory, a talk or a self-image within a week |
| **H1** | Heroes lead the Mind; the after-choice check felt as standing and remorse | Claude | Decisions touching a hero cite it; a choice short of a hero leaves a felt standing gap |
| **W1** | Country and world from real feed items, current | Gemini (feed items with date, scope, summary), Claude (draw, delivery) | Each Thread hears a country or world item in 3 days; all labelled real |
| **V1** | Views revised by lived evidence, by plasticity | Claude (reflection), Gemini (identity revision path) | A view revised with lived provenance in a 7-day rehearsal, never without evidence |

**Order:** N0 → T1 → S1 + S2 → H1 → W1 → V1, beside the World people slices (P1 → P2 → M1 → P3).

## For Gemini's review

1. **N0:** a shared `kind` (or a `shared` scope) in `worldPlaceRef` without the `threadId` and owner, versus a separate table; what it does to `thread_known_places`, privacy checks and re-genesis retraction.
2. **T1:** whether texture lines belong in `world.happening`'s input, the day lived, or both; rows read per frame for a neighbourhood's *lately*.
3. **S1/S2:** how household shelves enter the candidate and admission; loans as holdings; the screenings' store and `watched` encounters.
4. **H1:** whether "ideal" is a field of the identification, a claim predicate, or a kind; how the after-choice check reads the decision record without the World judging the Thread.
5. **W1:** what Global Voices gives for Ethiopia and the world, how fresh, and its licence notice per item.
6. **V1:** the identity revision path for a view, with provenance and plasticity.
7. Anything here that is not true to life, costs more than it gives, or duplicates existing machinery.
