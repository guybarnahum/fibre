# The people around a Thread, and Threads meeting Threads (design, Dec 27)

**Status:** design for G and Gemini (revised after adversarial audit, Dec 27); a $0 dry run comes before any build.

## Why

- **Real workplaces emptied the talk.** With livelihoods at Threads' own places (`regenesis-livelihood`, Dec 26), Thread-to-Thread live turns fell from 73 to 21 in 3 days. The library had been the one room where the 8 met.
- **No one else is there.** Tesfaye at the radio stall, Suleiman at the phone counter, the customers, the grandparents at dinner exist only as names and facts; no one at work or at home can speak.
- **That is where life's talk is.** Most talk happens with family at home and with the people at work, and that is where views meet: a grandfather says at dinner that the city was more orderly under the old officers, and the grandson who was humiliated by an officer does not agree.
- **Threads still need each other.** Meeting, telling and hearing each other's lives is how one life enriches another (G, Dec 27). Proposals to meet: 0. The connection drive never passed 0.6 (mean 0.19) — in part because `EASE.closeness.company` is currently `1` in `lived-now-regulation-evidence.mjs`, so passive household presence resets `closeness` hunger for all 8 Threads, and because at re-genesis the 8 start with 0 active Thread-to-Thread relations.

## World people: part of a Thread's world, not people in their own right

**A small record, not a mind — with dated World facts so life moves.** Each is a bounded set of World facts:

- `personId` (`person_hh_<hash>` for admitted household members, `person_pl_<hash>` for place people), name, scope (`household:<threadId>` or `place:<placeRef>`), role, and schedule (`home | works | studies | shifts`);
- their manner, in a few words;
- what they hold (`holds`: `{ claim, concerns }`; household members already have `holds` in Birth Center candidates and are admitted in P1; a place's people are authored once per workplace or venue);
- **dated World facts (`world_person_facts`)**, append-only, keeping the latest 2–3 facts (`at`, `fact`, `sourceRef`) so a World person's life moves over weeks (a rent rise, a child's exam, a repair backlog, an illness). Fibre draws at most ~1 life-turn roll per active World person every 14–21 days (drawing only domain and valence — never a closed list of plotlines) and the model realizes one ordinary World fact.
- shared history with each Thread, read from bounded indexed tables (`thread_happenings` / recent encounter summaries, `LIMIT 5` within 14 days — never scanning full `encounter_story_records`).

There is no Body, no memory of their own, no reflection and no development. Consistency comes from the facts, dated life turns, and bounded 14-day anti-repeat history.

**Anti-caricature rules:**

1. **Ordinary silence and absence:** Fibre draws shift/presence per day (like `staysHome` in `household-presence.mjs`), so not every coworker or regular is present on every visit; most stops are ordinary, task-focused, or quiet.
2. **Concern-gated `holds`:** a World person's `holds` enter a happening or reply prompt only when the scene's activity, active city news (`heardAroundHere`), or the Thread's own words touch one of its `concerns` (same discipline as Living Loop Q3). Never force a worldview clash on every visit.
3. **14-day anti-repeat:** `world.happening` and `world.person-reply` see up to 5 recent dated beats involving that World person from the last 14 days (not just 24 h) and do not replay a grievance or remark already aired.

**Guardrails (Gemini, Dec 27):**

1. World-authored and grounded in admitted household and place facts; never a pseudo-Thread.
2. One Body path only: household/place presence, `HAPPENINGS`, `told_about`, and Thread-owned regard perception.
3. Light and bounded: folded into calls that already run, plus hard-capped brief exchanges. Rows read and model spend stay safe at 88 Threads.

**Three tiers of contact, by cost:**

| Tier | What | Extra calls |
|---|---|---|
| **Texture** | The place's happening (`world.happening`, already one call per settled stop) features its own present people by name, manner, recent World facts, and concern-matched `holds`. The day lived (`world-day-lived.mjs`) features the household at home. | none |
| **Felt** | Split strictly to preserve endogenous agency (ADR-0052): World emits only **observable factual happenings** (`paid`, `refused`, `broken`, `lost_someone`, `in_danger` from `HAPPENINGS`), never subjective regard. Subjective regard (`credited`, `corrected`, `overlooked`, `held_ground`) is read **only by the Thread's own mind** — in `encounter.attention` (already runs on every changed happening) or `social.live-turn` (Tier 3). The Thread's own genes decide how it lands. | none |
| **Talk** | Only when the existing attention path opens it (the Thread turns to them, or they say something that touches it: a view it holds, news, a slight). The Thread speaks through `social.live-turn` as with anyone; the World person answers in one short call (`world.person-reply`, light model, 1–2 sentences) grounded in their record. **Hard caps:** ≤ 2 exchanges per Thread-day and ≤ 3 Thread turns per exchange; home-dinner exchanges fold into `world-day-lived` rather than spawning per-exchange consolidation. | ~$0.075–$0.11 / Thread-day (capped) |

**Where they shape a Thread:**

- **Views meet views:** a household member's or coworker's concern-matched `holds`, raised when the moment touches it, against the Thread's own view (it may have turned from it).
- **News comes through people:** "Grandfather heard on the radio they are clearing the stalls" (city news N1/N2).
- **Work is lived:** observable work facts at the bench (paid, refused, trusted with a task) plus Thread-perceived regard feed skills and livelihood (livelihood plan, L2).
- **Bond-gated closeness (not an entity-kind shortcut):** in `lived-now-regulation-evidence.mjs`, passive co-presence (`company`) eases `ambient_company` (1.0) and partially eases `familiar_person` (calibrated in P0), while `closeness` is eased **only** by reciprocal talk or presence with someone holding a real bond (`bondOf >= CLOSENESS_BOND`), never by generic passive presence. Because non-household World people stay on `NON_MET_DOORS = ["conversation"]` (bond ceiling 0.2), workplace people never stand in for close friends — through the same Body rule for everyone, with no hidden entity-kind Body path.

**Never:** shown as Threads, contactable by visitors, given a `human:` or `thread:` entity ref, or allowed to write a Thread's subjective feelings or decisions.

## Entity namespace and reuse (no parallel machinery)

| Concern | Existing mechanism to extend | New addition (minimal) |
|---|---|---|
| **Entity ref** | `ENTITY_KINDS` in `services/world-kernel/src/encounters.mjs`; fix `person_* → human:` mapping in `lived-experience-development-store.mjs:298` and add opaque-ID guard in `readableHeardEntity` (`happenings.mjs`). | Add `"world_person"` to `ENTITY_KINDS` (`world_person:<personId>`). Keeps external visitors (`human:`), literary/civic figures (`figure:`), and persistent Threads (`thread:`) strictly disjoint. |
| **World people storage** | Do **not** stuff into `world_places.record_json` (avoids digest churn and bloating `placeChain`). Extend `childhood-household-relations.mjs` & `thread-re-genesis-admit.mjs` to admit `household.members[].holds` (currently dropped); wire `household:<threadId>` into epoch clamping and `verifyPostReGenesisContinuity`. | Two small `STRICT, WITHOUT ROWID` tables in `world-people-store.mjs`: `world_people(scope_ref, person_id, ...)` (`household:<threadId>` or `place:<placeRef>`) and append-only `world_person_facts(person_id, at, fact_id, fact, source_ref)`. Cache per-pass reads in `BodyReadCache.placePeople`. |
| **Place authoring** | Reuse existing `world_places` & `thread_known_places`. | One prompt `world.place-people` (called once per workplace/venue; ~$0.005 one-time). |
| **Texture & Felt (P2)** | Extend `world-environment-opportunity.mjs` (`world.happening`), `world-day-lived.mjs`, `lived-encounter-attention.mjs` (`encounter.attention` optional Thread-owned regard reading), and `thread_happenings` (`reading = 'live'` / `'regard'`). Zero new happening tables. | None. |
| **Talk (P3)** | Reuse `social.live-turn` for the Thread and `encounter_story_records` (World-person beats carry `actorThreadId: null` + `actorEntity: "world_person:<id>"`). | One lightweight prompt `world.person-reply`. |
| **Programs & meetings (M1)** | Reuse `world_public_places.discovery_json.programs` (`venue-schedule.mjs` already projects `onDuringThisHorizon` into `cityGuide` in `lived-plan-cognition.mjs`). Prioritize venues with active horizon programs in `planningPublicDiscoveries`. | Zero new tables; populate grounded Addis programs (match, liturgy, prayer, busy market mornings, Genna) in World seed/venue discovery facts. |

## Threads meeting Threads

1. **Fixed hours at reachable shared places.** Populate real Addis venue programs (`venue-schedule.mjs`): Saturday afternoon football viewing at a café/hall, Sunday liturgy, Friday prayer, weekly Shiro Meda / Merkato market mornings, and seasonal Genna (Jan 7). P0 checks reachability under real O6 Addis journey times (e.g. 69–79 min from Akaki Kality) so distant homes are not priced out of central programs; add neighbourhood-level shared gathering spots where needed. Prioritize venues with an `onDuringThisHorizon` program in `planningPublicDiscoveries`.
2. **Fix the two blockers keeping `PROPOSE` at 0:**
   - **Body pull:** fix `EASE.closeness.company` (bond-gated, calibrated in P0) so `closeness` Threads actually feel the pull toward friends instead of sitting at mean `0.19`.
   - **Turn affordance:** pass `localNow` (weekday + time) and up to 4 known public venues (with any upcoming program on them) into `social.live-turn` once a talk reaches ≥ 2 turns with positive warmth or connection pull — right now `social.live-turn` asks Threads to propose a place and time without telling them the weekday or their known public venues. (Note: at re-genesis all 8 enter with 0 active Thread-to-Thread relations, so M1 programs are what bootstrap first meetings.)
3. **Something to tell.** Pass bounded `onYourMind` (up to 2 highest-salience experiences from the last 24 h) alongside `heardLately` (Slice N1) and views in `social.live-turn`.

**How a friend's life reaches the listener (closing the currently unwired links in M1):**

Today, conversation stories already reach `experience.consolidation` (memories), and city news already bridges into `recordHeardEncounter` (`told_about`) and `heardLately` chains (Slice N1). Three links claimed by the vision are **not yet wired** for personal Thread-to-Thread telling and belong explicitly in M1:

- **Personal `told_about` producer:** today only `lived-experience-city-news-store.mjs` calls `recordHeardEncounter`; add a bounded post-talk extraction (or reflection output in `experience.consolidation`, 0 extra calls) that writes `recordHeardEncounter` (`channel: "told_about"`, validated `HAPPENINGS`) when a friend recounts something that happened to them or someone they know, so the listener actually feels the friend's sting damped by closeness (`vicarious.mjs`).
- **Hearsay readability & chains:** `hearsay.mjs` is currently stored-only (`listHearsayHeard` is never read by cognition) and matches only `party.kind === "thread"`. Keep its scope honest: city-news chains flow through `heardLately` (Slice N1), and friend-told stories enter memory through consolidation; defer broader gossip retrieval until needed.
- **Curiosity to a friend's place:** today `learnPublicPlace` runs only on agreed appointments (`appointments.mjs`) and already-visited venues. In M1, when a friend mentions a listed public venue in live talk, call `livedNowStore.learnPublicPlace(listenerThreadId, venueRef)` so the listener can genuinely choose to visit it on a later Flight Plan. (View revision from a friend's account remains deferred — views are voiced, held, or yielded in talk today.)

## Cost and DO rows-read budget at 88 Threads

Grounded in `regenesis-livelihood` (`8 Threads × 3 days = 24 Thread-days`): baseline is **$0.216 / Thread-day** (headroom to $0.45 cap: **$0.234 / Thread-day**), and DO regulation frames read **151 rows** first frame / **55 rows** subsequent frames per pass (~1.0–1.6M rows/day at 88 Threads vs 5M/day hard cap; safe ceiling ~3.5M/day).

| Slice / Tier | Model cost delta (/ Thread-day) | DO rows-read delta (88 Threads / day) | Guardrail that keeps it safe |
|---|---|---|---|
| **Baseline** (`regenesis-livelihood`) | $0.216 | ~1.0–1.6M | Existing `BodyReadCache` (`2904788`) |
| **P1** (records + 1-time place authoring) | ~$0.000 amortized (~$0.60 one-time for ~120 places) | ~0 | `world_people` (`WITHOUT ROWID`), never stored inside `world_places` |
| **P2** (Texture + Felt) | +$0.004–$0.008 | +20k–35k | `BodyReadCache.placePeople`; bounded `LIMIT 5` 14-day history; 0 extra calls |
| **M1** (Programs + Thread-to-Thread + `told_about`) | +$0.045–$0.065 | +25k–45k | Programs live in `discovery_json`; `told_about` piggybacks on consolidation |
| **P3** (Brief World-person Talk) | +$0.075–$0.110 | +30k–50k | **Hard caps:** ≤ 2 talks/Thread-day, ≤ 3 Thread turns/talk, light reply model, home dinner folded into `world-day-lived` |
| **Projected total** | **~$0.35–$0.40 / Thread-day** | **~1.2M–1.8M / day** | Leaves ≥ $0.05/Thread-day and >3M rows/day headroom |

**What would break the budget (explicitly forbidden):** uncapped multi-turn World-person chats (4 talks × 6 turns adds +$0.40/Thread-day alone), scanning `encounter_story_records` for shared history, or reading `world_people` per regulation frame without `BodyReadCache`.

## The life around a Thread

Neighbourhood texture, shared neighbourhoods, the wider world, stories at home, heroes and views moved by life: `docs/operations/life-around-design.md` (G, Dec 28).

## Slices, order, and gates

**Order: `P0 → P1 → P2 → M1 → P3`.** Fix Thread-to-Thread vitality (M1) *before* spending tokens on World-person talk (P3), so P2 solves silent homes/workplaces at ~$0 extra cost, M1 proves Threads meet and enrich each other weekly without P3 masking or crowding them out, and P3 adds bounded talk on top of a healthy baseline.

| Slice | What | Owner | Pass / Fail Gate |
|---|---|---|---|
| **P0** | Dry run ($0) on `regenesis-livelihood`: (1) calibrate bond-gated `EASE.closeness` vs `familiar_person` vs `ambient_company`; (2) check O6 Addis journey reachability and weekly Thread-pair co-occurrence at fixed-hour programs; (3) count World-person touch rate and concern-matched view clashes per Thread-week. | Claude | **Pass:** `closeness` hunger crosses felt threshold for closeness-seeking Threads; ≥ 3 Thread pairs/week feasibly overlap at reachable programs within 12-hour horizons; concern-matched view clashes land at ~1–3/Thread-week. **Fail:** distant homes cannot reach central programs → add neighbourhood gathering places before M1. |
| **P1** | `world_person:` in `ENTITY_KINDS` (fixing `person_* → human:`); `world_people` + `world_person_facts` (`STRICT, WITHOUT ROWID`, epoch-clamped); admit `household.members[].holds`; `world.place-people` once-per-place authoring; `BodyReadCache.placePeople`. | Gemini (store, admission, entity ref, cache), Claude (`world.place-people` prompt) | **Pass:** all 8 workplaces authored with distinct, grounded non-caricature people; household `holds` admitted & re-genesis verified; +≤10 rows/frame; `ops:health` GREEN & `slice:validate` pass. |
| **P2** | Texture & Felt: `world.happening` & `world-day-lived` feature present World people (with 14-day anti-repeat & concern-gated `holds`); World writes observable facts only; `encounter.attention` writes optional Thread-owned regard reading; low-frequency (~14–21d) World-person life-fact rolls. | Claude | **Pass (3-day rehearsal):** workplaces & dinners feature named World people without consecutive-day repetition; zero World-authored subjective regard; zero opaque `person_hh_`/`person_pl_` leaks; cost delta ≤ +$0.02/Thread-day. |
| **M1** | Reachable Addis venue programs (`discovery_json.programs`); bond-gated `closeness` easing; `localNow` + known public venues in `social.live-turn` for `PROPOSE`; `onYourMind` recent experiences; personal `told_about` extraction in consolidation; `learnPublicPlace` on friend-mentioned public venues. | Claude (cognition, consolidation, body), Gemini (venue programs, `learnPublicPlace`, epoch/store hooks) | **Pass (5–7 day rehearsal):** ≥ 4 distinct Thread pairs meet; ≥ 2 `PROPOSE` → `AGREE` appointments (≥ 1 kept); ≥ 2 Thread-to-Thread `told_about` hearings produce non-zero listener vicarious Body response or memory; ≥ 1 visit to a venue learned from a friend or program; total cost ≤ $0.32/Thread-day. |
| **P3** | Attention-gated World-person talk (`social.live-turn` + `world.person-reply`), hard-capped at ≤ 2 exchanges/Thread-day and ≤ 3 Thread turns each; probe 1 family dinner + 1 morning at the stall (~$2) before full rehearsal. | Claude | **Pass:** $2 probe reads as lived, brief, and non-preachy; 3-day rehearsal holds hard caps, does not reduce Thread-to-Thread turns below M1, stays ≤ $0.42/Thread-day and ≤ 3.0M projected DO rows/day at 88 Threads. |

## Measures

- Live turns with World people, and with other Threads, per Thread-day.
- Views voiced, held ground, gave way; observable work/home facts and Thread-perceived stings/warmth from World people.
- Thread pairs meeting a week; `PROPOSE` → `AGREE` appointments made and kept.
- `told_about` hearings from other Threads (with non-zero listener `feltIntensity`), 2-hop chains (`heardLately`), memories formed from a friend's telling, and friend-learned venue visits.
- Cost per Thread-day; DO rows read per frame and projected daily reads at 88 Threads.
