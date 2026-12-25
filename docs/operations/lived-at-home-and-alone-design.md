# Lived at home and alone: design for review (Dec 24)

**Status:** A, B, C and D built (Dec 24, below), after Gemini's review; for a rehearsal. Pre-wake fix 1 of 4 for the Addis 8 ([addis-8-re-genesis.md](addis-8-re-genesis.md)). Evidence: the 5-day rehearsal `2026-12-24T05-48-44.565Z-regenesis-told`, read at $0.

## What the rehearsal shows

1. **Only encounters become experience.** A Thread's life becomes an Experience only through an Encounter Story: a meeting, a glance, a World happening. Its own activity never does.
   - Across the 8, 191 awake stretches of 45 minutes or more (about 5 per Thread a day, 2,000–3,800 minutes each over 5 days) were lived and left nothing.
   - Mikias practised table tennis 8 times and helped at home every day. His only 8 experiences were interruptions (the lights cutting out, a minibus conductor's call), and his own reflection judged all 8 not worth remembering: 0 memories in 5 days.
2. **Family is never company.** The household is admitted at re-genesis as life relations (roles, occupations, who lives at home), but nothing in the World places them anywhere.
   - In 117 of 123 stretches at home with family (by the rule in A below), the Body felt the need for company (not counting the wish to share something): "You miss company; it has been a while", "It is closeness you want". Mikias felt it all day at home with his mother and three siblings.
   - That is why family never reaches talk: a Thread has no recent life with its family to tell. Their plans already say "share the evening with my family"; nothing lives it.

## Principle

A Thread observes its own life (ADR-0051, rule 2): its lived time is always lived, whether or not anything happens or anyone else is there. World attests facts; the Thread lives them.

## A. Who is home (World fact, $0)

- **Household now:** the current life relations admitted with the childhood (v4) facts `alive_at_entry: yes` and `lived_with_child: yes`, whose `lives_at` is this home: it names the family home, or the area of the city the home is in. An adult sibling who grew up here but lives in another area now is not home (Gemini's catch: Kaleb has three). A parent "living separately" is not home. Older (v3) relations, which lack these facts, are left out: they wait for their own re-genesis.
- **Each member's day,** derived from their admitted occupation, in local time:
  - works (any paid work, including a student who also works): out 07:00–18:00, Monday to Saturday;
  - studies (school or college only): out 07:00–13:00, Monday to Friday;
  - home (homemaker, retired, not working, a small child): home.
  - Everyone is home 19:00–06:00. On a day drawn by Fibre from the member and the date (about 1 in 7), a worker stays home.
- **Read-only:** `householdAt({threadId, at})` derives it from records World already keeps, with no new table, no model call, no writes. It says who is there; it never authors what they say or do. Family members are not acting persons yet (later: household figures).
- **Home** is the Thread's admitted home, read at run time as its private place (`livedNowStore.getPrivatePlace`; re-genesis attests the home as one), or a place whose parent is that home. Gemini admits a home's parts (a cooking yard, a shared yard, a balcony) as children of the home place; until a lab is re-admitted with that, those parts do not count (Mikias spent 13 of his 19 home stretches in "the shared cooking yard at the family home").

## B. Family is company (social Body, $0)

- In `collectSocialContactEvidence`, a stretch at home with someone of the household there counts as company, like time at a venue with someone known. The need for company then builds by the Body's own inherited ease, as it does among friends: not at all for ambient_company, familiar_person or closeness; at three quarters of the rate for conversation, which still wants talk.
- **Being together:** half an hour or more at home with family counts as contact, as a talk does, for a Body eased by company itself (the need that built up while out goes). A Body that wants talk is only eased while family is there (it builds at three quarters of the rate).
- **Evidence:** the household member's relation ref in `evidenceRefs`.
- Alone at home (everyone out) stays alone.
- **Built** (`household-presence.mjs`, `LivedNowStore.listHousehold`, `collectSocialContactEvidence`). $0 dry run on the rehearsal copy, stretches at the admitted home with family there:

  | | before | after |
  |---|---:|---:|
  | the Body felt the need for company | 117 of 123 | 0 of 104 |

  The 19 stretches no longer counted were at places not yet read as home (above), mostly Mikias's. Out and alone, nothing changes.

## C. The day, lived back at sleep (one Experience and one reflection per Thread-day)

Gemini's review (d) recommended reflecting on a day's stretches together at sleep: consolidation is the most expensive call, and four or five thin reflections a day fragment a quiet day. This goes one step further: the day comes back as one Experience, which is how an ordinary day is remembered, and needs no change to how reflection groups.

- **When:** a Thread falls asleep (its situation turns `asleep`). World queues the day (`world_day_lived_pending`, one row per sleep, removed once done).
- **The stretches:** back from that sleep to the last one (at most 20 hours), each situation awake, at a place, 45 minutes or more, that left no Experience of its own. Up to 8.
- **The story,** written by World from facts ($0): one `stretch` beat per stretch, the Thread's own (`actorThreadId` is itself), with local times, the place, what it was there to do (its plan's activity), who of its household was home, and how its Body felt then (up to two felt lines, at the stretch's end). Nothing invented: no event, no one's words.
- **The experience:** the existing `encounter.experience` call (v2 says what stretch beats are: the day coming back as it settles to sleep; nothing else happened in those hours).
- **Reflection:** queued like every Experience, so its own reflection decides what to keep, weighted by what the Body felt.
- **Cost:** about $0.02 per Thread-day (one experience, one reflection), +6%. Writes: about 45 rows per Thread-day.
- **$0 dry run** (rehearsal copy, 6 nights each): 2.8–5.3 stretches lived back per day (Mikias 5.3, Kadir 4.8), with family in 6–21 of them each, about 1,500–1,950 characters of story per day. Mikias's day, as World writes it: "16:45–19:45, The youth centre in Kirkos: I want to practise table tennis, work on my serve and rallies, and be among other people for a while. How you felt then: …"

## D. Places hold places, and a walk inside one takes time (Guy, Dec 24)

The rehearsal `regenesis-household` failed 7 plans (Kaleb, Bontu): moving from home to its kitchen or yard, which Gemini now admits as parts of home (`parentRef: home.ref`), was treated as a journey with no travel time.

- **Places nest.** City, then neighbourhood, then a home or venue, then its parts (a yard, a cooking corner, a museum's galleries, a station's platforms). A Thread in the yard is at home; the planner sees `partOf: "your home"` (or the venue's name) on such a place.
- **A walk inside a place takes real time, never zero**, set by the smallest place that holds both ends (`place-containment.mjs`): a dwelling 30 s, a compound 90 s, a building 3 min, a complex (a station, a campus) 6 min. A place states its `scale` when admitted; a home is a dwelling and a public venue a building otherwise. A neighbourhood or a city is not walked within: moving between two places in it is a journey, as before.
- **Short walks are part of the next stop.** Under World's smallest lived step (5 min), the walk is the first moments of the next stop: no gap, no transit situation, no extra boundary or writes; World writes its `travelFromPrevious` ("A few steps within home."). A longer walk inside a large place needs its own time, as a journey does.
- **$0 check** on the rehearsal copy: the two homes with admitted parts (Kaleb's yard and kitchen, Bontu's sitting room and cooking corner) are walks of 30 s, home to part and part to part; each part is `partOf: "your home"`.
- **Later:** a gap a plan leaves between two parts of one place is still enacted as transit between them (rare); who can meet whom can follow containment (talk in the same room, only "around" elsewhere in the same museum); public venues get their parts and `scale` at admission (Gemini).

## Validation

1. $0 dry run on the rehearsal copy: per Thread, stretches that would be lived; family-home stretches whose Body still feels lonely (target: none with family there; unchanged when alone).
2. A 3-day `world:fast-forward` from the same lab (about $8): memories per Thread (Mikias and Kadir above 0), family in experiences and memories, family and home in talk (was 0–2%), cost per Thread-day.

## Questions

- **Guy:** after the rehearsal, whether a day lived back at sleep is enough, or some stretches (work, practice) should be lived when they end.
- **Later:** household members as acting persons (they speak, ask, need), not only present.
