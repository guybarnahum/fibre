# The people around a Thread, and Threads meeting Threads (design, Dec 27)

**Status:** design for G and Gemini; a $0 dry run comes before any build.

## Why

- **Real workplaces emptied the talk.** With livelihoods at Threads' own places (`regenesis-livelihood`, Dec 26), Thread-to-Thread live turns fell from 73 to 21 in 3 days. The library had been the one room where the 8 met.
- **No one else is there.** Tesfaye at the radio stall, Suleiman at the phone counter, the customers, the grandparents at dinner exist only as names and facts; no one at work or at home can speak.
- **That is where life's talk is.** Most talk happens with family at home and with the people at work, and that is where views meet: a grandfather says at dinner that the city was more orderly under the old officers, and the grandson who was humiliated by an officer does not agree.
- **Threads still need each other.** Meeting, telling and hearing each other's lives is how one life enriches another (G, Dec 27). Proposals to meet: 0. The connection drive never passed 0.6 (mean 0.19).

## World people: part of a Thread's world, not people in their own right

**A small record, not a mind.** Each is a few World facts:

- name, where they belong (a household, or a place: the stall owner, a coworker, a regular customer), role and situation;
- their manner, in a few words;
- what they hold (household members already have `holds`; a place's people are given them the same way);
- shared history with each Thread, which the encounter store already keeps.

There is no Body, no memory of their own, no reflection and no development. Consistency comes from the facts plus the shared history. Their lives change only through World facts (the shop loses its lease, a son marries). Household members come from the Birth Center, which already authored them; a place's people are authored once per workplace or venue.

**Guardrails (Gemini, Dec 27):**

1. World-authored and grounded in admitted household and place facts; never a pseudo-Thread.
2. One Body path only: household presence, the happening vocabulary, `told_about`.
3. Light and bounded: folded into calls that already run, plus at most one or two brief exchanges per Thread-day. Rows read and model spend stay safe at 88 Threads.

**Three tiers of contact, by cost:**

| Tier | What | Extra calls |
|---|---|---|
| **Texture** | The place's happening (`world.happening`, already one call per settled stop) features its own people by name, manner and what they hold: "Tesfaye hands you a radio to test and grumbles that parts from Merkato have doubled." The day lived (`world-day-lived.mjs`) features the household at home. | none |
| **Felt** | What they did reaches the Thread's Body through the happening words: credited, corrected in front of a customer, refused, held close. The Thread's own genes decide how it lands. | none |
| **Talk** | Only when the existing attention path opens it (the Thread turns to them, or they say something that touches it: a view it holds, news, a slight). The Thread speaks through `social.live-turn` as with anyone. The World person answers in one short call, voiced from their record; they have their own work, so it is brief. At most one or two a day. | a few cents a Thread-day |

**Where they shape a Thread:**

- **Views meet views:** a household member's `holds`, said at dinner, against the Thread's own view (it may have turned from it).
- **News comes through people:** "Grandfather heard on the radio they are clearing the stalls" (city news N1/N2).
- **Work is lived:** being trusted, blamed or paid at the bench is evidence for skills and livelihood (livelihood plan, L2).
- **Ambient need, not closeness:** being among familiar faces eases ambient and familiar social contact. Closeness, by a Thread's genes, still needs a real bond, so World people never stand in for friends.

**Never:** shown as Threads, contactable by visitors, or a writer of a Thread's records except through what it lived.

## Threads meeting Threads

1. **Fixed hours at shared places.** Venue programs at their real hours: the Saturday English-league match at a café (Habiba, Hassan and Kadir all love it, and none has been), Sunday liturgy, Friday prayer, Genna. A Thread goes for its own reasons and finds the others there. The venue-life dry run (Dec 16) found fixed hours are what keep people meeting.
2. **Friendship that seeks itself.** With World people easing only ambient need, a Thread whose genes want closeness feels the pull toward the few it is close to and proposes to meet; PROPOSE and AGREE already exist.
3. **Something to tell.** What happened to it lately (the day's salient experiences, what a World person said, news) is on its mind in live talk, beside its views.

**How a friend's life reaches the listener**, all through existing paths:

- the listener records a `told_about` hearing, at hearsay vividness;
- it feels the friend's sting damped, less damped when they are close (their shoes);
- it can become a memory, and a friend's account of a cleared street can meet a view it holds;
- it may pass it on, and the chain of who told whom is kept;
- curiosity may take it to the friend's place.

## Slices

| Slice | What | Owner |
|---|---|---|
| **P0** | Dry run ($0) on the `regenesis-livelihood` World: moments a day that would feature a World person; how often one would touch a Thread's view; with the match, liturgy and prayer at real hours, Thread pairs meeting a week | Claude |
| **P1** | World people records: household members from the candidate; a place's people authored once per place, with holds; World facts | Gemini (admission, places), Claude (authoring prompt) |
| **P2** | Texture and felt: `world.happening` and the day lived feature them; happening words carry what they did | Claude |
| **P3** | Talk with World people: attention-gated, one short World-voiced reply per turn, at most one or two a Thread-day; probe one family dinner and one morning at the stall (~$2) for lived, not performed | Claude |
| **M1** | Venue programs at real hours; recent experiences on its mind in live talk | Claude, Gemini (programs as World facts) |

## Measures

- Live turns with World people, and with other Threads, per Thread-day.
- Views voiced, held ground, gave way; stings and warmth from World people.
- Thread pairs meeting a week; proposals made and kept.
- `told_about` hearings from other Threads; chains; memories formed from a friend's telling.
- Cost per Thread-day; rows read per frame.
