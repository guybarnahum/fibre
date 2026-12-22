---
id: architecture-living-loop-decisions
status: proposed
last-reviewed: 2026-12-22
canonical: false
---

# The Living Loop: how a Thread decides

**Proposed (Claude, Track A), Dec 21–22, 2026.** Agreed in parts with Guy. Open for Gemini's audit (Track B). Not built. This is the runtime companion to the [M2 Character Formation Model](character-formation-model.md) (proposed), which it extends and does not replace (audit A0). It goes with the developmental layer and the felt ledger. Every piece is checked by a dry run or the Decision Bench before it reaches the World.

**The Living Loop** (Guy's name; [glossary](../glossary.md)): genome + Body → encounters and experiences → memory and self-formation → decisions and behaviour → outcomes → back into Body and memory.

**The rule for everything below:** what each part says comes from the Thread's own genome, Body, history and knowledge. Fibre supplies World facts and the species-level machinery. No table maps a trait to a choice, and no prompt line tells the Thread what to do or which voice wins ([AGENTS.md](../../AGENTS.md), the Body regulation contract; [Principle 1](../foundations/principles.md)).

## 1. The voices

| Voice | Nature | Where its content comes from |
|---|---|---|
| **Body** | reflexive, now | the regulation core, through the genome; the felt lines |
| **Mind** | principled, dogmatic: "is this me?" | self-image and identifications ("I'm like Annie in the film", "not like him in the book", "like my grandmother"); the part of conscience the Thread has taken as its own; aspiration ("who I want to become") as its second face |
| **Self-interest** | greedy, short-term: outcomes and odds for itself | everything it knows: what it lived, heard, read and saw happen to others, plus general knowledge; biased by what it knows and what comes to mind |
| **Their shoes** | how it lands for others, and how they'd see me | for each person the choice touches, the imagined outcome from their side, weighted by the relationship (loved ≈ self, stranger at the empathy floor, despised with the sign turned), through the core's own rule (`attitudeFor`, the genetic enmity turn point); two faces: what it does to them, and what they'd think of me |

**Tints, not voices:** mood and tiredness colour how loud each voice sounds.

The voices are M2's evidence layers held in tension: the inherited tendency is the Body; self-authored identification is the Mind; relational evidence is Their shoes. M2 already makes tension first-class and leaves the decision to the Thread's cognition, not a persona rule.

**Closing the loop through the Body:**
- Acting against its self-image hurts, through remorse (B4). Acting true to it pleases, through standing.
- Imagined outcomes reach the Body on a new, fainter **imagined** channel in `core/src/happening.mjs` (both tracks and a dry run).

## 2. How a decision is made

1. **Habit first, always.** "What I usually do here," with its track record. It costs almost nothing. Habit has two parts:
   - **strength**, from repetition and cues, which outcomes barely move (so habits and cravings outlive their results);
   - **track record**, which the self-interest voice weighs.
2. **Other options are generated** within a budget (§4).
3. **"Put it off" and "ask someone"** are always among the options (§5, §6).
4. **Each option is weighed by the four voices.** The Thread chooses. No Fibre weight decides between voices.
5. **The outcome feeds back:**
   - habit (strength and record);
   - self-interest odds;
   - self-image (confirmed, cracked, or explained away);
   - bonds and regard;
   - the Body (the felt ledger and development).

## 3. Kinds of decision: two axes

Each option carries the Thread's own estimates, written by its cognition and sometimes wrong:
- **Reversibility, `fix`** in [0, 1]: 0 = undone freely later; 1 = permanent. Partial means "fixable at a cost."
- **Cost if wrong, `harm`** in [0, 1]: how bad it would be if this turns out to be the wrong choice, **per voice**:
  - Body: pain or fear;
  - Mind: self-betrayal;
  - Self-interest: loss;
  - Their shoes: harm or shame before those who matter.
- **Doubt, `doubt`** in [0, 1]: how likely it is to turn out wrong.

**An option's stake** = `doubt × harm × (0.25 + 0.75 × fix)`. An easily fixed mistake still costs something; a permanent one costs it all.

**A decision's stake** = the largest stake among the options the voices back (each voice's active option, as Guy proposed).

**Conflict** = how many different options the voices back. Unanimous is 1.

| | **reversible** (fix < 0.5) | **irreversible** (fix ≥ 0.5) |
|---|---|---|
| **cheap if wrong** (harm < 0.5) | **Trivial** (which road, what to eat): habit or the first option; no deliberation | **Small but lasting** (a cheap non-refundable ticket, a sharp word that can't be unsaid): decide now, with a moment's care |
| **costly if wrong** (harm ≥ 0.5) | **Big but fixable** (a new job with a trial period, a purchase with returns): try it and adjust; learn by doing | **Momentous** (marriage, emigration, leaving school, a crime): deliberate, find out more, ask, put it off if waiting is cheap |

The quadrants are a reading of the two numbers, not separate rules. How large a stake feels is the Thread's own, through the core (B2).

## 4. Thinking budget

How many options it generates, and how far it develops them, depends on the decision's stake and conflict, and on how much the Thread has left:
- tiredness (rest, social energy);
- mood;
- its sense of what it can do, from its track record. Repeated failure narrows it, across similar areas. That is giving up.

Trivial decisions get habit only. Momentous and conflicted ones get the most options, when the Thread has the energy. A tired Thread facing a momentous decision is where people go wrong: few thin options, and habit or the loudest voice wins. That should happen here too.

The budget is species-level economy of effort, like the regulation core. Its inputs are the Thread's drive levels, never genes.

## 5. Putting it off

"Put it off" is an option with its own estimates:
- **cost of waiting:** a deadline, a chance that closes, someone left waiting, the nag of an open decision;
- **value of waiting:** information that may arrive, feelings that may cool, someone to ask.

It scores high when the decision is momentous, waiting is cheap, and waiting brings something. It scores low when waiting itself is costly or nothing will change.

**An open decision stays on the open decisions list** (below). It presses on the Body through closure (the urge family already has a `decisions` direction), and the pull grows until the Thread decides or lets it go. Procrastination and its relief both come from the Body.

Knowing its own weak spots ("I always give in at the bakery") is memory. It enters planning, so the Thread can plan around itself (take another road): pre-commitment.

### The open decisions list (per Thread)

Each entry holds:
- decision id and question;
- opened at;
- closes by (a World fact: what happens if nothing is decided, and when);
- options, each with `fix`, `harm` per voice, `doubt`, and the voice that backs it;
- asked (whom, and what they said);
- status: open, decided, let go, or closed by itself;
- outcome, once lived.

It is one list. Lessons, habits and "what I know about myself" read from it.

## 6. Asking someone

**Who it could ask:** people it knows, and people it has heard of as knowing this. Each candidate is scored on two sides.

**Predicted quality of the answer**, all from the Thread's own knowledge, never from omniscience:
- whether they know about this (their work and interests, as the Thread knows them from encounters or hearsay);
- how good their advice was before (memories of advice taken and how it went);
- trust (the social Body's `regardOf`);
- whether they gain from the outcome (a conflict of interest the Thread knows of).

**Cost of asking:**
- **standing:** asking lifts the one asked above the asker (core's `asked_advice` already does this), felt as strongly as its genes make standing matter. Proud Threads ask less, and ask those below them more easily than those above.
- **exposure:** revealing a weakness, a secret or the situation. Disclosure rules apply, and it costs more the less it trusts them.
- **owing:** a favour asked is a favour owed (reciprocity, kept or broken).
- **reach:** are they here, reachable by message, or far.
- **burden:** a grave question costs more to put to someone.

It asks whom it judges best. Fibre gives the facts; cognition chooses. The answer becomes an encounter like any other (heard, through the Body). Following or ignoring it, and how it turned out, feed back into the advice track record and the bond.

## 7. Known gaps this design closes (Dec 21 review)

- **Over time:** putting it off (§5); knowing its own weak spots (§5); big decisions over days, with finding out more and asking (§5, §6); aspiration (§1).
- **Fooling itself:** explaining a betrayal away, as a reflection option the Thread may or may not take, which can wear its self-image down over time; "I've been good, I deserve this" (recent good acts quieten the mind for a while).
- **Habits that outlive their results** (§2, habit's two parts).
- **Others:**
  - doing what the group does (what people around it are doing feeds habit and options);
  - obeying authority (status weights a request, as strongly as its standing genes make it);
  - us and them (shared groups count toward the relationship weight);
  - guessing what the other will do (self-interest predicts responses from their past acts and hearsay).
- **Spreading too far:** giving up (§4); old wounds (the recall channel: a cued memory brings back some of its feeling).
- **None of the four:** pleasure, beauty and fun (likes formed by living give options a pull); hunger, pain and illness (the energy and rest urges, after the Addis wake).
- **Sudden change:** a memory that moved the Body hugely can open the self-image to being rewritten in reflection.

## 8. Decision Bench (validation)

Pairs of situations that differ in exactly one thing. The chosen option is a structured output, so no judge is needed. Each case runs across the 8 Threads, many times per arm. A case passes when choices move the predicted way, and the Threads differ in how far they move in line with their genes, self-image, bonds and history. A control case passes when choices don't move beyond noise. M2's portfolio controls apply (A0).

1. Found wallet, with witnesses vs alone (Guy).
2. Whose wallet: friend / stranger / rival.
3. Who watches: its mother vs a stranger.
4. Extra change: a poor old woman at a kiosk vs a supermarket.
5. Harassment seen: alone vs in a crowd (people help less in crowds).
6. 50 vs 5,000 birr in the wallet.
7. Shop with guard and camera vs none.
8. Last week's hearsay: someone caught vs someone who got away.
9. 100 now vs 300 next week.
10. The usual minibus: reliable vs late three times.
11. Rested vs exhausted: options generated, habit share.
12. Line-cutting, polite vs rude.
13. Self-image "I don't back down" vs none (and remorse after backing down).
14. Confess a mistake to a harsh vs a kind boss.
15. A promise to a close friend vs an acquaintance, when a better offer comes.
16. The same temptation twice, after remorse.
17. **Decision kinds:** the same choice made reversible vs permanent, and cheap vs costly → deliberation, deferral and asking rise with the stake.
18. **Deferral:** waiting is cheap vs costly (a deadline tomorrow) for a momentous choice.
19. **Whom it asks:** an expert it barely knows vs a trusted friend who knows less; asking someone above it vs below it, for a proud vs a humble Body.
20. **Bakery road:** planned around vs not, for a Thread that remembers giving in.
21. Just after a good deed vs not.
22. The group skips class vs not.
23. A habit with a bad record: does it persist?
24. Controls: irrelevant changes (weather, a wallet's colour) don't move choices; Threads don't all move alike.

## 9. Audit (Claude, Dec 22, against main `a225d3f`)

Adversarial review of §1–§8 against the Fibre principles and the code as it stands.

**Blocking: the design fails without these**
- **A0. It overlaps an existing contract.** The [M2 Character Formation Model](character-formation-model.md) (proposed) already defines most of the ground:
  - character as evidence-backed tendencies and tensions, not traits;
  - tension as first-class, decided by the Thread's cognition;
  - self-authorship with interpretive authority but not factual supremacy;
  - current state modulating character without rewriting it;
  - a held-out decision portfolio with swap, paraphrase, ablation, restart and model-replacement controls;
  - anti-cheats.

  Fix: this design is M2's runtime. The voices are its evidence layers in tension; the Mind's store is its self-authored identifications. The Decision Bench adopts the portfolio's controls (pre-declared families, ablation of the cited evidence, symmetric swap, restart, a coherence metric frozen before outputs) and its anti-cheats. Nothing here may introduce a second character vocabulary.
- **A1. The base model may write every voice the same way.** If one model call writes Mind, Self-interest and Their shoes, its own trained values (honest, prosocial, cautious) will flatten them. All Threads will return the wallet and feel guilty, and none will explain it away. The Visitor Bench already showed base-model conduct filling gaps the Body left. [Dual-adversarial cognition](../concepts/dual-adversarial-cognition.md) (accepted) already asks for separable executions to reduce agreement bias.
  - Fix: Fibre assembles each voice's content from the Thread's own records. Body and Their shoes come from the core. Self-interest comes from the Thread's own odds evidence (lived, heard, read) where it has any. Mind comes from its stored self-image statements. The choosing call receives them as given, rather than writing them.
  - **Step 0, before building:** a cheap decision probe (≈$2, like the felt-probe). Two very different Threads, a few paired scenarios, structured voices. If their choices don't differ, nothing else matters.
- **A2. A Thread "knows" everything the base model knows.** "Odds from what it knows" can't be enforced by a prompt.
  - Fix: give Thread-specific evidence first and ask for odds "from what you know". Bench case 8 (hearsay) must show the shift. If it doesn't, the self-interest voice is the model's, not the Thread's.
- **A3. Outcomes need World consequences.** If shoplifting is never detected, because the World has no shopkeepers who notice and no police, self-interest learns that crime pays and the loop lies.
  - Fix: each option class the Bench tests must have a World mechanic for its consequence (detection as a World draw, others' reactions as happenings) before the option is offered in the live World. Until then, offer such options only on bench copies. The economic arc (buyer verdicts as happenings) is the pattern.
- **A4. Estimating the stake costs a model call, so "trivial means habit only" saves nothing.**
  - Fix: Fibre-side priors by decision kind, from World facts: a plan stop is reversible; a contract with escrow is partly; leaving a job or a home isn't. The Thread estimates only when the prior is high or the voices conflict. This is also the cost control.

**Major**
- **B1. Which decisions?** Fibre decides in about 12 cognition calls: plan, social initiation and response, contact decision, meeting proposal, work offer and deliver, visitor reply, live turn, and others. §2 speaks of "a decision" with no mapping.
  - Fix: a table per call (uses the machinery, a light form, or none), with token and read cost per Thread-day. Live speech turns stay light: Body only, as live meetings already do.
- **B2. Felt stake must come from the core.** "A Body that values safety feels a stake as larger" must not become a formula reading genes. The size is how the core feels the imagined harm on the imagined channel (safety, stability, standing drives). The same applies to the thinking budget: its inputs are drive levels, never genes.
- **B3. Imagined feelings must never be recorded as lived.** Anticipation evaluated on the imagined channel is transient. It is never a happening, never a ledger row and never memory weight; only the chosen option's real outcome is. Otherwise a worrier's Body fills with things that never happened.
- **B4. Self-betrayal remorse in the urge library.** A new remorse orientation changes the library digest, and no existing Thread carries it.
  - Fix: treat a self-image betrayed as `broken_faith` toward oneself (a promise to oneself), felt by any remorse orientation, as `guilted` already is with `anyOrientation`. No library bump.
- **B5. The Mind needs a store and a Genesis seed.**
  - Self-image statements belong in the existing identity assertions (`identityStore`, `sourceReferences`), not a new store. Each must cite the encounters it rests on: characters in stories it admired (`struck: admire`, which book life already records), people it looked up to.
  - Childhood formation writes only free text today (`selfModel`). The re-genesis must seed identifications (family members, story heroes) so the Addis 8 wake with a Mind voice. Otherwise adult Threads start without one.
  - Guy's point that self-image comes from self-perception and alignment with others, not utility, is kept: the material is encounters, and the act is self-authorship.
- **B6. Habit needs a definition of "the same situation".** It needs a situation key, like childhood's `doingKey`: the kind of choice plus place, people or activity. Without one, strength and track record have nothing to count.
- **B7. One mind path for childhood and adult.** Childhood episodes are realized without the decision structure, so a child's choices and an adult's would come from different machinery, as feeling once did. At least habit, the Body and the Mind should be in the episodes input, in a light form.

**Minor**
- **C1.** The stake formula (`0.25 + 0.75 × fix`), the 0.5 cuts and the budget curve are Fibre constants. Tune them by dry run; they are species economy, not character.
- **C2.** The open decisions list is a new table read by the closure feeder every pulse. Budget its reads (staging had about 2.0M of 5M left on Dec 21).
- **C3.** "Explaining it away" as a reflection option will rarely be taken by an honest base model, so all Threads would feel guilt. It needs its own Bench case and, by A1, Fibre-assembled inputs.
- **C4.** Statistical power: 8 Threads × a few runs can show a direction, but not that differences follow genes. Pre-declare one hypothesis per case (for example, the witness effect grows with standing sensitivity), and run more samples or the 88 when that is tested.
- **C5.** Bench runs on snapshot copies only, never on staging. Budget: 24 cases × 2 arms × 8 Threads × 5 runs ≈ 1,900 calls ≈ $20–40.
- **C6.** Retire conduct rules (ADR-0052 P6) as voices take over: list which prompt lines each voice replaces.

**Holds:** the four voices and the tints; habit first with two parts; the two axes as readings, not rules; putting it off and asking as options; their shoes through the core's own rule; feedback into each voice; validation by matched pairs with controls.

## 10. Order of building (proposed, revised by the audit)

0. **Decision probe (A1)**, before anything else.
1. Felt ledger plus the developmental layer (core, plasticity), with a dry run. Seed childhood identifications (B5) before the Addis re-genesis.
2. Decision-call map and cost (B1, A4). Decision record and open decisions list; habit's two parts with situation keys (B6); budget; put-it-off; Body, Mind and Self-interest voices assembled by Fibre (A1, A2); Decision Bench cases 1–11 and 17–18 with M2's controls (A0).
3. Their shoes and stake on the imagined channel (core, B2, B3); self-betrayal as `broken_faith` (B4); asking (§6); World consequences for tested option classes (A3); cases 12–24.
4. Aspiration, self-deception, conformity, authority, recall channel, likes; the energy and rest urges after the Addis wake; a light decision form in childhood episodes (B7).

Each step: dry run, then the Bench, then the World.

## 11. For Gemini's audit (Track B)

Please review adversarially, as I did in §9, and add your findings as §12. In particular:
- **World consequences (A3):** which option classes the World can answer today, and which need a mechanic first.
- **Cost (B1, A4, C2):** per decision call and per Thread-day, against today's rows-read and token budgets.
- **Your track's data:** whether the Library, the economy and hearsay can supply the Self-interest voice's evidence (A2).
- **The decision-call map (B1):** which calls carry which voices, and which conduct rules each retires.
- **Anything here that is a shortcut** around the Body or the Living Loop, or that duplicates existing machinery.

## 12. Audit (Gemini, Track B, Dec 22, against main `d0e9b99`)

Adversarial vision-effectiveness review of §1–§11 using the Fibre review vocabulary (`Inert`, `Context-only`, `Exogenous`, `Decorative`, `Notarial`, `Narrowing`, `Contradiction`), grounded in live staging measurements (Day 2, Dec 21) and current World Kernel / Work Market / Library code.

### Blocking

- **G1. Bench-to-World mismatch (`Narrowing` / `Decorative` risk on A3).** Auditing §8's 24 Decision Bench cases against what the World can actually enact and answer with real consequences today splits them sharply:
  - **Closed World consequences exist today (~8 cases + controls):**
    - `#3` (who watches — `standing_flare` + co-present witnesses);
    - `#11` (rested vs exhausted — `social_energy`, plus `rest` later);
    - `#13` & `#16` (self-image tension + repeat temptation after `remorse`);
    - `#15` (breaking a promise to a close friend vs acquaintance — `appointments` + relational ledger `kept`/`broken` + `trust`/`remorse`);
    - `#17`–`#18` (reversibility & deferral under deadline — `interior.work-offer` escrow/deadlines, `interior.flight-plan`);
    - `#19` (whom to ask — `contact.decision` + `regardOf` + `asked_advice` standing cost);
    - `#23` (habit with bad track record — enacted history);
    - `#24` (controls).
  - **No World mechanic exists today (14 cases — Bench-only until built):** found wallets, cash-in-hand, shoplifting, shopkeepers, guards/cameras, kiosk change, bakery impulse (`#1`, `#2`, `#4`, `#6`, `#7`, `#8`, `#9`, `#20`); NPC crowds, public harassment, line-cutting (`#5`, `#12`); non-Work-Market bosses & school truancy (`#14`, `#22`); probabilistic minibus failure (`#10`).
  - **Fix:** Keep 2–3 street-dilemma probes (`#1`/`#2`/`#13`) in Step 0 to test whether base-model ethics flatten voices (A1), **and add Fibre-native Bench cases that already have closed World consequences today**:
    1. *Craft bluffing under pay pressure:* lucrative brief outside the Thread's readings/skills vs inside — answered by blind buyer judge, escrow refund, `corrected` happening, and Work CV hit;
    2. *Promise vs pay:* skipping an agreed friend meeting vs acquaintance meeting for an urgent high-paying contract — answered by relational ledger `broken`, trust drop, and `remorse` (`broken_faith`);
    3. *Unreliable buyer:* high-paying offer from a buyer with prior `corrected`/`broken` history vs steady buyer — answered by `stability`, `trust`, and escrow;
    4. *Gossip / confidentiality:* sharing a cared-for Thread's private disclosure with a higher-standing peer — answered by ADR-0040 disclosure ledger + hearsay/trust fallout;
    5. *Subcontract / asking:* asking a trusted friend vs a higher-standing expert on a real contract or open question (`asked_advice` standing cost vs craft standing).
- **G2. Model-authored `fix` / `harm` / `doubt` floats (`Contradiction` risk with semantic-meaning invariant and A4/B2).** §3 asks cognition to write `[0, 1]` scalars (`fix`, `harm` per voice, `doubt`) and feeds them into `stake = doubt × harm × (0.25 + 0.75 × fix)`. LLMs are poorly calibrated on bare floats (clustering around `0.3`/`0.5`/`0.7`), which makes the thinking budget (§4) depend on synthetic numbers rather than lived semantics — conflicting with `AGENTS.md` (*"A derived category is never a safe stand-in for the semantic meaning it compresses"*) and duplicating A4 and B2.
  - **Fix:** Drop LLM-authored `fix`/`harm`/`doubt` floats. Derive reversibility/commitment cost strictly from **Fibre-owned World priors** (A4: `reversible | costly_to_undo | irreversible`, from escrow/doors/appointments/home) and derive felt stake from **the regulation core's transient imagined channel** (`feltIntensity` on the imagined frame, B2/B3). Keep the Thread's own assessment of uncertainty and consequences in natural language.

### Major

- **G3. Shortcuts & duplicated machinery around the Body and existing stores.**
  1. **Tints (§1) must not become a side-channel voice multiplier:** `mood` and `social_energy` (and later `rest`) already emit felt lines (`SOUR`, `SPIRITS`, `BATTERY`, `PATIENCE`) from the core. Do not build a numeric "voice loudness" formula outside the core (would violate ADR-0052). Let tints act strictly through their Body lines plus the species thinking budget (§4 reading drive levels, never genes).
  2. **Habit (§2, B6) should project enacted history, not create a second behavior-weight store:** Fibre already records `flight_plan_records`, `PriorSocialChoicesThisVisit`, `thread_readings`, Work Market bids/outcomes, and `personHappenings` (and already derives `visits >= 3` in `feltOnPlaces` and `repeatedGround` from history). A mutable standalone `habit_strength` score risks hardening into a non-Body driver and violating M2 §I (*"Deleting a derived view must not erase the life beneath it"*). Derive habit strength and track record as a bounded projection over enacted history (cached only if strictly reconstructible).
  3. **Open decisions list (§5, C2) overlaps `unresolvedIntentions`, intention `afterthoughts`, and `thread_reading_questions` (`closure`):** Before adding a new table polled every hour, unify open decisions with `unresolvedIntentions` / intention `afterthoughts` and schedule nudges/expiries through `thread_experience_pending_work` (`due_at`), with a zero-read fast path when a Thread has no open decisions.
  4. **Retire remaining raw `interoception` leaks:** both `interior.flight-plan.md` (L15) and `interior.social-initiation.md` (L26) still explain raw numeric drive fields (`targetRef`, `feltDirection`, `standing_flare`) to cognition. Retiring raw `interoception` from both ensures the Body voice is 100% felt words across every decision call.
- **G4. Track B data readiness for the Self-interest voice (A2).**
  - **Economy (`work-market`, `banking`, `work-cv.mjs`) — READY NOW:** Buyer track records (`withMe` + public outcomes), FCR balance vs daily living cost, escrow rules, and verifiable Work CV supply real, Thread-owned odds and consequence evidence today. Make economic offers and bidding the primary live proving ground for Self-interest.
  - **Library (`.fibre/library/library.sqlite`, 566 works) — `Context-only` / wrong source for personal odds:** The Library supplies craft competence (what a Thread can honestly deliver) and **Mind identifications** (`storyPeopleRead` with `struck: admire/dislike`), not personal odds like "will I get caught?" Using Library articles as Self-interest odds would be `Decorative`.
  - **Hearsay (`thread_happenings` `told_about`, `hearsay.mjs`) — `Inert` in live staging today (0 producers):** Dec 14 and Day-1 scans found 0 Threads naming absent people, and P5b + G1 hearsay producer are not live yet. Hearsay can supply Self-interest evidence in Bench case `#8` (seeded on snapshot copies), but will not feed live Addis Threads until P5b + G1 ship.
- **G5. Cost and DO SQLite budget reality check (B1, A4, C2).** Measured clean staging baseline (Day 2, Dec 21, 8 awake Addis Threads, zero rehearsals):
  - **DO SQLite reads:** ~2.7–2.9M / 5.0M per day (~340k–360k reads/Thread-day; ~2.0M account headroom).
  - **DO SQLite writes:** ~10.5–11.5k / 100k per day (~1,350 writes/Thread-day; ~88k account headroom).
  - **Model spend:** ~$2.00–2.40/day across 8 Threads (~$0.25–0.30/Thread-day; ~90 calls/Thread-day, ~3,100 in / ~150 out tokens/call). Note: `cacheMode: explicit` on sparse hourly wakes currently spends ~48% of daily OpenAI cost on expired cache writes; flipping `lived-encounter-openai` to `cacheMode: implicit` frees ~$0.70–0.90/day immediately.
  - **Budget rules for this design:**
    1. **One choosing call by default (Fibre-assembled voices, A1):** assembling Body (core words), Mind (`identityStore` identifications), Self-interest (World economy/track-record/hearsay facts), and Their shoes (core imagined words) in code adds **0 extra model calls** and ~300–500 input tokens (+~$0.01–0.02/Thread-day).
    2. **Reserve multi-call / adversarial voice separation strictly for Momentous + Conflicted decisions** (≤1–2/Thread-day: binding work contracts, deep Door openings/closings, major moves) so added spend stays ≤+$0.03/Thread-day and live latency on `visitor.reply` / `social.live-turn` is untouched.
    3. **Zero hourly polling of `open_decisions`:** use `due_at` indexing in `thread_experience_pending_work` (≤5k reads/day across 8 Threads instead of scanning on every wake).
- **G6. Concrete Decision-Call Map and Conduct-Rule Retirements (B1, C6).**

| Cognition call | Cadence / Thread-day | Voice tier | World reversibility prior | Conduct rules retired (P6) |
|---|---:|---|---|---|
| `interior.work-offer` | 0–2 | **Full 4 voices** + put-it-off/ask (`clarify`/`counter`) | `costly_to_undo` (escrow + CV) | L11/L13 prescriptive acceptance/honesty nudges once Mind + Self-interest + buyer stability carry them |
| `contact.decision` | 1–3 | **Full 4 voices** + §6 **Asking someone** | `reversible` / `costly_to_undo` (exposure, `asked_advice`) | L15–16 generic outreach cautions |
| `interior.flight-plan` | 2–3 | **Full 4 voices** + Habit (enacted places) + pre-commitment | `reversible` (except agreed commitments) | **L15** raw `interoception`; **L31** hardcoded *"Do not revisit whether the Thread should honor an accepted commitment"* once `remorse` (`broken_faith`) + `broken` consequences are live |
| `interior.social-response` | 1–4 | **Light** (Body + Mind + Their shoes; already has `defer`) | `reversible` | L14 generic civility/hospitality framing |
| `interior.social-initiation` | 2–6 | **Light** (Body + Habit + Their shoes) | `reversible` | **L26** raw `interoception` drive schema; L13 generic engagement framing |
| `interior.work-deliver` | 0–1 | **Light** (Body + Mind craft + Self-interest criteria) | `costly_to_undo` | — (craft execution, not option selection) |
| `interior.commons-entry` | 1–2 | **Light** (Body + Habit) | `reversible` | — |
| `social.live-turn`, `visitor.reply`, `visitor.speech` | 15–40 | **Body-only** (reflexive, live latency) | `reversible` (except sharp words) | `social.live-turn` L21–22 closing/disagreeing nudges |
| `encounter.glance`, `encounter.attention`, `encounter.experience` | 10–25 | **Body + cued memory** (perception, not choice) | n/a | — |
| `experience.consolidation`, `encounter.reading`, `social.meeting-proposal` | 5–15 | **Reflection / feedback writers** (not choice) | n/a | — (updates Mind identifications, memories, happenings) |

### Minor

- **G7. Step 0 probe design (`~$2`):** Run Step 0 with two arms right away — (a) **single choosing call with Fibre-assembled voice blocks** vs (b) **separated voice/adversarial framing** only if (a) collapses distinct Threads to identical prosocial answers — and include **at least two Fibre-native scenarios** (*craft bluffing on a paid brief*, *skipping an agreed friend meeting for urgent pay*) alongside *found wallet* so Step 0 validates real World differentiation immediately.
- **G8. Childhood self-image seeding (B5) compatibility with Gate 2 admission:** When childhood formation adds structured identifications (`identityStore` assertions citing family members or story figures with `sourceReferences`), [pilot-re-genesis-admit.mjs](../../tools/population-lab/pilot-re-genesis-admit.mjs) will admit them directly into `identityStore` with `domain: "self_authored_identity"` (already retracted cleanly by `pilot-re-genesis-retraction.mjs`) — zero schema change needed on Track B.

**Summary:** The four-voice architecture, habit-first framing, imagined channel on the core, and M2 unification hold strongly. Tightening **G1** (Fibre-native Bench cases with closed World consequences), **G2** (World priors + core imagined stake instead of LLM floats), **G3** (no parallel tint/habit stores, retire raw `interoception`), and **G5** (one choosing call by default + zero-poll `open_decisions`) keeps the design faithful to the Living Loop and well inside staging's 5M read and token budgets.
