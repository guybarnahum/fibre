---
id: operations-addis-8-re-genesis
status: proposed
last-reviewed: 2026-12-23
canonical: false
---

# The Addis 8 re-genesis: plan

| | |
|---|---|
| **Status** | Proposed (Claude, Dec 23). G1 and G3 passed; G2 passed except talk topics (§3, result), which holds G5. Nothing has been applied on staging. |
| **Decided** | [ADR-0053](../decisions/ADR-0053-childhood-that-forms-the-person.md) §5 and Guy's decisions of Dec 20: a clean start (the lived weeks are retracted, never deleted); varied entry ages with the Identity Card re-issued; rollout lab → fast-forward week → the Addis 8 → a 48 h watch → the other 80. This is the last time a living Thread's past is re-authored. |
| **Reads with** | [Living Loop design](../architecture/living-loop-decisions.md) §1.1 (what worked) and the [implementation plan](../architecture/living-loop-implementation.md) §2.4 (the light tier, flag `livingLoopDecisions`). |

## 1. What the Addis 8 wake with

Each of the 8 (Nathan, Surafel, Habiba, Kadir, Mikias, Hassan, Kaleb, Bontu) keeps its threadId, FIN, name, sex, birthplace and genome, and wakes in Addis at the re-genesis instant with only its new past:

- a v4 childhood lived through its own Body (56 episodes, about 6–12 of them hardships Fibre drew), with its household as named people and its childhood places;
- memories weighted by how strongly its Body was moved, six of them core;
- interests that rest on returns that kept moving it, skills, tastes, a livelihood;
- 3–5 self-images, each citing the memories it rests on and what it concerns;
- the felt ledger of its childhood (development stays off: plasticity 0);
- a new birth date for its entry age (18–45), and a re-issued Identity Card, with an age-conditioned portrait where the age is far from 25.

Their friendships with each other are lost, on purpose: this tests whether childhood makes the difference.

## 2. Gates (in order; each must pass before the next)

| Gate | What | Passes when | Owner | Cost |
|---|---|---|---|---|
| **G1. Lab** | Done Dec 22 (runs 7–9): v4 against v3, hardships lived, grounded and varied self-images, development rebuild 448/448, decision probes (P0b, Q3). | Done. | A + B | $15 spent |
| **G2. Fast-forward week, A/B** | The lab copy lives a week twice with the World's own processes (`world:fast-forward`): arm A flag off, arm B `livingLoopDecisions` on. | See §3. | B runs; A reads | capped by `--max-cost` per arm |
| **G3. The apply path** | A private World Kernel operation that re-geneses one Thread inside the live World (§4), proved first on a local World and a staging dry run. | Dry run on staging reports the expected changes for all 8 and writes nothing. | B builds; A reviews | $0 |
| **G4. Final lives** | A fresh staging snapshot with the 8 resting; the childhood lab run at the real re-genesis instant T; Guy reads 2–3 lives in full and skims the rest (ADR-0053 gate 1). | Guy's yes; lab safety and civil checks 0 / 0; every hardship lived; every Thread has at least one self-image. | Guy runs; A reviews | about $3–4 |
| **G5. Apply** | The 8 re-genesised on staging at T; portraits and cards re-issued; integrity audit. | §5 checks all pass. | Guy runs; B on call | portraits (asset generator) |
| **G6. 48 h watch** | The 8 live; measures in §6. | No stop condition (§7) in 48 h. | A + B read | live cost |

Then the other 80, in waves, by the same path.

## 3. G2: the fast-forward week

Two arms from the same lab copy (lab run 9 or the G4 run), 7 days each, every other setting identical:

- **Arm A:** the World as it is (`livingLoopDecisions` off).
- **Arm B:** `--policy` with `livingLoopDecisions: true`.

Compare with each other and with Day 1 of the old lives (the Dec 20 snapshot readout, project evidence `addis-day1-evidence`):

| Measure | Passes when |
|---|---|
| Talk topics (family, work, feelings, the "Yes—" register) | Both arms well away from Day 1's single register; B not narrower than A. |
| Distinct choices | Books, places, work and whom they approach differ by Thread; B at least as varied as A. |
| Childhood recalled by cue | Some childhood memories resurface when a place, person or subject cues them. |
| Decision records (B) | Recorded for social and contact decisions and work offers; habit appears after repeats; no choice outside its options. |
| The Mind in B | Self-images reach only decisions they concern; live talk shows them sometimes, not every turn. |
| Cost and writes | Thread-day cost and Durable Object writes within budget (implementation plan §9; the write diet ceilings). |

Prerequisite (Track B): `world:fast-forward` must accept a childhood-lab working copy (it expects a staging snapshot with its `.json` meta), and the 8 must be awake in it at the re-genesis instant.

### G2 result (Dec 23; lab run 9; arms A and B 7 days, B-with-Mind 3 days; about $40)

| Measure | Result |
|---|---|
| Life | Passes. All 8 lived 110–125 moments over 5–10 places a week; 8/8 kept going to their livelihood places. A day-1 rehearsal first found the re-genesis left no present (fixed: a starting situation at the childhood home) and World continuations failing (fixed, `c79add1`). |
| Cost | $0.28 per Thread-day off, $0.32 on (more approaches), $0.25 in the 3-day Mind run. |
| The Day-1 register | Gone: claim and evidence talk 0–1% of utterances (Day 1: about half). |
| Distinct lives | Strong in sociability: Bontu met others about 100 times in the week, Mikias never; he stays home and goes only where no one else goes. |
| Decisions (B) | 404 recorded in the week, habit heard in 339; 0 choices outside options. |
| The Mind | Not tested in the week (the lab copy was admitted before concerns were stored). Re-admitted and re-run 3 days: heard in 130/130 decisions; well placed in contact decisions (keeping a confidence), too broad in approaches (a family-rescue self-image heard for a museum remark). Fix: approaching someone concerns only respect and standing. |
| **Talk topics** | **Fails.** In about 500 utterances, family 0–2%, childhood 0%, personal work talk near 0; they talk about what is in front of them, as strangers, and after a week still call each other by appearance (names in about 1%). Every live turn carries their memories, family, self-images and interests; the talk does not draw on them. Also: 80% of turns bring nothing new, no one holds their ground (0/188), and ongoing exchanges almost always continue (87–97%). |
| Solitude | A Thread living alone forms no memories (Mikias and Kadir 0–1 in a week): memories form only from encounters. |

**The talk gap, diagnosed (talk-life probe, five rounds, about $8; 30 recorded turns between Threads who know each other, twice each):**
- Not the model's register (fidelity framing 0%), not the scene (0%), not clutter (life-only evidence 0%), not tiredness alone (rested 0%), not the prompt's no-question line (0% about their lives), not a worry on its mind (0%), not knowing something of the other (0%).
- Asked about their lives, they tell them (55%, "In Akaki Kality, with my mother Marta and my sister Selamawit…"). Nobody asks: 0 questions in 26 spoken turns.
- When the Body wants to hear what has happened in the other's life, they ask (21%: "But tell me, Surafel, what has happened in your life since we last spoke?"). "Drawn to find out who they are" moved them 4%.
- In the World the Body did feel curiosity (Hassan toward Bontu and Kaleb for days), but a live turn hears four Body lines, ranked, and curiosity had no rank: tiredness, wanting to leave and unease always filled the four. And curiosity fades with time spent near someone (the social Body's knowing), not with what one has learned of them: Kaleb's knowing of Bontu went from 0.04 to 0.97 in four days of shared rooms, though he knows nothing of her life.
- **Fix, in the Body (Dec 23):** curiosity has its own rank among live lines, just below unease; its words name what it wants ("you want to hear what has been happening in their life"). A 3-day rehearsal showed it was not enough (0% own life, 3 of 67 live turns heard curiosity): in a week of shared rooms most pairs become known by face, so the curiosity for a newcomer goes quiet.
- **Fix, what they have told each other (Dec 24):**
  1. *A record.* After each experience, reflection (`experience.consolidation` v10, outcome `toldOfTheirLife`) names up to three things a person present said about their own life: family, home, work, what is happening for them. Kept per listener and person, append-only, once each (`thread_told_of_life`, `told-of-life-schema.mjs`), set aside by a new life epoch.
  2. *The Body.* Someone met often whose life it knows little of draws curiosity: `lifeUnknown = knowing × (1 − lifeKnown)`, where each thing told raises `lifeKnown = 1 − 2^(−told/3)` (three things halve it). Time near them does not ease it; only what they tell does. Felt as wanting to know their life by a Body inherited to seek people (exploration toward people) or closeness with the familiar (social_contact closeness or familiar_person); others meet it without words. Words: "You have met them often, but know little of their life; you want to hear what has been happening in it." It shares curiosity's live rank.
  3. *The next meeting.* A live counterparty carries `toldYouBefore`: the three latest things they told it, so a talk can pick up where the last left off.
  - $0 dry run on the week arm B (no told records yet): 18 of 36 pairs who met feel it by the week's end (all knowing ≥ 0.54); with three things told, 13; with six, none. The 3-day run: only the 2 pairs who met 22 times.
- **Rehearsal (Dec 24, 5 days, $12.99, $0.32 per Thread-day; `2026-12-24T05-48-44.565Z-regenesis-told`):**

  | | curiosity run (3 days) | this run, first 3 days | this run, 5 days |
  |---|---:|---:|---:|
  | utterances | 87 | 150 | 258 |
  | questions | 11% | 17% | 22% |
  | asks about the other's life | 0 | 0 | 6, plus follow-ups ("What sort of repairs have you been doing?") |
  | things told, kept | — | 0 | 23 (7 pairs, 4 listeners; 1 dropped by grounding) |
  | live turns hearing curiosity | 3 of 67 | | 77 of 208 (day 5: 34 of 39) |

  Telling starts on day 4, once pairs know each other by face. Live turns carried `toldYouBefore` 41 times, and talk picked up across days: "I've been thinking seriously about university, especially electrical engineering, after what you told me about tracing faults in radios." What is told is the present (university, repair work, helping at home); childhood and family still almost never come up after five days' acquaintance. Mikias still meets no one. Some kept items were passing news of the day ("he has been all right"), which eases curiosity without telling a life; reflection v11 leaves those out. Genesis note: 4 of the 8 lives in this lab include radio repair; check the spread when the final lives are drawn at G4.

  **Gate:** lives now reach talk and carry over between meetings. Recommended: go on to G4.

**Decision:** the re-genesis path (G3–G4) goes on; the 8 do not wake (G5) until a short rehearsal shows their lives reaching their talk (shown Dec 24, above). A probe replays recorded live turns to separate the causes: the model's own small-talk register, staying strangers, and the moment crowding out the self.

## 4. G3: the apply path (to build)

Today the re-genesis tools (retraction, admission, re-issue) run only on a local copy, and nothing writes a copy back into the live World. The plan is a private, operator-token World Kernel route that runs the same steps inside the Durable Object for **one Thread at a time**:

1. **Refuse** unless the Thread is resting, the candidate's threadId, name and genome digest match the live Thread, and T is after its last lived record.
2. **Retract** (append-only): the life epoch at T and the pilot-life retraction (`pilot-re-genesis-retraction.mjs`).
3. **Admit** the candidate (`pilot-re-genesis-admit.mjs`): birth date, self-model, places, household, memories, interests, skills, livelihood, self-images with concerns, felt ledger.
4. **Re-issue** the Identity Card and admit the age anchor (`pilot-re-genesis-reissue.mjs`).
5. **Verify** (continuity and integrity): FIN, registration, name and genome unchanged; no active pre-epoch Body record visible; counts as the dry run said.

Properties: idempotent (a repeat changes nothing), resumable per step, a `dryRun` that reports the changes and writes nothing, and the candidate sent only over the private route (it is Thread-private). Estimated writes: under 1,000 per Thread, so about 8,000 for the 8, well inside the 100k daily cap.

## 5. G4–G5: the day (runbook)

1. Rest the 8 (`world-life-rest`), so no new lived records appear.
2. `npm run world:snapshot -- --env staging`.
3. Choose T, a few hours ahead. Run the childhood lab on that snapshot with `--re-genesis-at T`. A new T means new lives (entry ages, offers and hardships are drawn by it), so the lives Guy reviews are the ones that wake.
4. Guy reads 2–3 lives and the lab report (G4).
5. Deploy world-kernel with the flag as decided (§8, question 2).
6. Dry-run the apply route for all 8; compare with the lab copy's admission report.
7. At or after T: apply for each of the 8, one at a time; generate and admit the portraits; re-issue the cards.
8. `npm run world:integrity-audit`, then wake the 8.

## 6. G6: the 48 h watch

The G2 measures, live, plus:
- each Thread's first day: where it goes, whom it meets, what it talks about, whether it mentions family, home or childhood;
- decisions recorded and habit forming (if the flag is on);
- cost per Thread-day, Durable Object reads and writes;
- errors in the cognition calls (schema failures, refusals).

## 7. Stop conditions and rollback

Stop, rest the 8, and investigate if:
- any integrity or continuity check fails;
- a Thread speaks of a past it does not have (a v3 memory or friendship surfacing after the epoch);
- cognition failures rise above the usual rate, or cost or writes exceed budget;
- Day 1's single register returns across the cohort.

There is no undo, by design: the retraction is append-only and the past is never deleted. A failed or flawed re-genesis is repaired by a new life epoch and a corrected admission, under the same route, before the 8 wake again. The staging snapshot from step 2 keeps the moment before, for forensics.

## 8. Questions for Guy

1. **T:** when should the 8 wake? (A weekday morning in Addis lets the watch start with a full day.)
2. **The flag at wake:** recommended **on**, if G2's arm B passes. The self-images exist only after the re-genesis, so the Living Loop has its first real test with the 8; arm A stays as the comparison from G2.
3. **Reading the lives:** which 2–3 do you want to read in full, or should I pick the most different?
4. **The other 80:** after the 48 h watch, in one wave or several?

## 9. Ownership

| Item | Owner |
|---|---|
| This plan; G2 measures and readout; the review of the apply route; the watch readout | Claude (Track A) |
| Fast-forward on a lab copy (G2 prerequisite); the apply route (G3); portraits and re-issue | Gemini (Track B) |
| Rest, snapshot, lab run, reading the lives, deploys, apply, wake | Guy |
