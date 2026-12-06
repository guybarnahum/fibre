---
id: validation-world-rehearsal
status: proposed
last-reviewed: 2026-11-30
---

# Rehearsing the World before staging

**Status: proposed** (Claude, November 27, 2026; built at Guy's go-ahead, with Gemini's review). Staging gives one day of evidence per day. A rehearsal lives a copy of the World locally, days at a time, so a change can be tried before it costs a staging day.

## Where it sits

Each tier catches what the one before cannot, at a higher cost:

1. **Dry run** ([`mechanism-dry-run.md`](mechanism-dry-run.md)): a Body mechanism's arithmetic with the living Threads' genes. No models; seconds.
2. **Replay** (`model:replay`, `model:quality`, `world:happening-replay`): one cognitive job asked again over recorded requests. Minutes, under a dollar. It cannot show what a changed answer does downstream.
3. **Rehearsal** (`world:fast-forward`): the whole chain (World, Body, attention, talk, plans, reflection) living on for days from a copy of staging, with real models. It shows what a change does to lives, before staging.
4. **Staging**: the society as it is, in real time.

## How

- **`npm run world:snapshot -- --env staging`** copies the whole World, every table page by page, into `.fibre/snapshots/` as one SQLite file. The World's alarm is paused while it is read (cancelled, nothing closed), so the copy is of one moment, and it is woken again however the copy ends; if that wake fails the tool says the World is paused. (On Nov 28 the first version stopped the runtime instead, and the wake failed until the World restarted.) The copy holds every Thread's private life, so it stays in `.fibre/`, like captures. Start between :08 and :50 past the hour; the hourly watchdog runs at :05. The checkout must be the deployed commit (the schema digests are compared).
- **`npm run world:fast-forward -- --days N`** copies the newest snapshot again for each run and lets it live on:
  - **One wiring.** The World's processes are wired by `lived-world-processes.mjs`, the same module the deployed World uses, with the deployed organism policy and models.
  - **World time.** Every process reads a virtual clock. The World's alarm only records when it next wants to wake, and the clock jumps there, so a day of quiet hours costs nothing. During a pass the clock flows with real time, as on staging: a pass that waits on minds for a minute ends a minute later, and whoever left meanwhile has left (review, Nov 28).
  - **Who lives.** Resting Threads stay at rest. `--rest` rests more of them, in the copy only, for a smaller and cheaper rehearsal.
  - **Modern works.** `--library .fibre/library/library.sqlite` gives the run the Library's modern works (ADR-0042 §6), read from that store and never fetched. A reading place then also has a newspaper table (the week's news, set anew each week) and a reference corner (filled once), each only where the store holds that kind; a work appears only once the World's now has reached its date, and a glance or a reading says what it is (an article, a news piece). Staging has no such corners until the Library service exists (L-1), so a run with `--library` is rehearsal-only (R).
  - **Spending.** Every model call is priced at list price, and the run stops at `--max-cost` (default $5). The report gives cost per simulated Thread-day.
  - **Readout.** For each living Thread: moments and places (how many at home), encounters and with whom, World happenings, what it noticed, books read, and its journal entries and memories. For the run: model calls and cost by job, how conversations ended, and how the World's social chances came out. The World's records themselves stay in the run's `world.sqlite` for `thread:chain`-style reading.
  - **What differs from staging.** Nothing is fetched from the public catalogue. A library's kept books are read from its own copies; a section staging never listed (a new week's display, a shelf never passed) is filled from the books the library already keeps, by topic, so a library never empties during a run; no new book is kept. Presentation and portraits are not published.

## Goal-tree readout

**`npm run world:readout`** reads the newest staging snapshot (or `--snapshot <file>`, or a rehearsal's `--run <dir>`) over its last `--hours` (default 48), read-only, and prints each living Thread's day and the [goal-tree](goal-tree-scorecard.md) checks the copy can answer, each with its formula, inputs and target. A rehearsal prints the same at its end, marked (R).

- **G3.1 carryover.** A *felt glance* is one whose books World measured by meaning (it does so only while the fullness of a named ground is felt). Its ground is where the Thread's exchanges cluster then (`repeatedGround`). After a glance offering a book under 0.45 to that ground ("Something other than"): the book it took up there and its exchanges in the next 24 hours, each counted once for the latest felt glance before it. Carryover is the share of those under 0.65 to the ground (World's "on ground" band). The same share in the 24 hours *before* such glances is printed as its baseline, since exchanges outside a tight cluster are often off it anyway.
- **G5.1 ambience** (`--run <treatment> --against <control>`): Thread by Thread, the shift in the share of waking hours at a public venue World described as busy or crowded (each situation lasts until the next), against how hard a busy, lively room presses that Body through the core (its inherited sensory gain as the Body expresses it; no gene is read by the tool). Primary: the crowd-sensitive (space, reduced motion) shift, the others' shift, and Spearman's ρ across all. Guardrails: encounters between crowd-sensitive and other Threads, home share, top-venue share, and hours among people without talk. Use `--hours 48` on a 3-day run to read days 2–3.
- **G4.1 social friction** (`npm run world:social-friction -- --run <dir> [--hours 48]`): every spoken live turn in the window, from the run's captured `social.live-turn` requests, judged for friction against what the other had just said or done (`JUDGE_TASKS.friction`, Claude by default; verdicts kept in the run so a rerun is free); favourites from who spoke first in each recorded conversation (a Thread that sought people out at least three times, twice as often toward its most-sought person as toward the rest); and how much more often a turn is left silent when the Body felt tired of talk (its social battery; having had enough of the same ground is a different pull and is not counted) than otherwise, with silence shown by how tired, from a little to worn out. On the Dec 3 Sol and Terra runs, nine turns in ten were taken at least a little tired of talk, and silence did not rise with tiredness (Sol 60% silent when not tired, 51% a little, 52% tiring; Terra 60%, 39%, 41%): the Body's tiredness of talk does not yet make a Thread leave. It writes `social-friction.json` (per encounter and per pair) for `world:cockpit-export`. Staging captures no live turns, so this is rehearsal-only (R).
- **G3.2 livelihood.** Whether each Thread's own account names a real place (not a Genesis context with no venue), how often World enacted it there in the last seven days, whether it reconsidered, and in a rehearsal which places it had on offer when it did (from the captured request).

## The clock

A rehearsal is only as good as its time. Every World process takes its clock from the run. Wall-clock reads that remain are found, not assumed away: the rehearsal notes every `Date.now()` or argument-less `new Date()` made by World or core code, by call site, without changing its value. Model calls, SDKs and timings keep real time, as review asked (a virtual `Date` across network calls would break token expiry, retries and timings). The report lists the sites. One that only times an answer (`interior-cognition.mjs`) is harmless. One whose time reaches a record is a leak to fix before a rehearsal's result is trusted. `tools/world/world-fast-forward.test.mjs` pins the main path: a planned day is lived at its planned moments in World time.

## A/B

An arm is one run from the snapshot. Two arms differ in exactly one thing:

- a model for one job: `--route social.live-turn=openai:gpt-5.6-terra`;
- the organism policy: `--policy`;
- who rests: `--rest`.
- what the World holds to read: `--library` (modern works on vs off).

The World's happenings are drawn from each occasion's own situation and time, so arms meet the same chances until their lives diverge. After that they are independent, and the models' own sampling differs run to run.

Reading the result:

- **One run per arm is a failure screen**, not proof of an effect: it catches a collapse, a runaway or a silence.
- **Before acting on a moderate difference,** run two or three times per arm, for five simulated days, and look for movement in the same direction, on the Threads whose genes predict it (review, Nov 27).
- **Check the cohort's genetic spread first.** The run prints the orientations of `sensory_load`, `social_contact` and `social_energy` for each living Thread. A cohort without spread cannot show a gene effect.

## What it cannot prove

- A rehearsal of eight living Threads is not staging's whole society, and a copy taken on one day is one starting point. It guides decisions; it is not evidence of what staging does.
- Real models at real latency bound its speed. Idle time is skipped, but every moment of thought is paid for.
- It is a rehearsal of the World as deployed. Anything the deployed World does outside the lived processes (visitors, presentation, operator routes) is not in it.
