---
id: adr-0051-unobserved-world
status: accepted
last-reviewed: 2026-12-17
canonical: true
---

# ADR-0051 — The unobserved World: no compute where no one is looking, and marks for whoever comes

**Accepted by Guy, December 17, 2026.**

## Why
Guy (Dec 17): World events should not consume resources when no Thread or human observes them. When a tree falls in the forest and no one is there, it is not simulated; when a Thread later comes and examines the forest, after several events were skipped, it finds the forest as if they had happened. This is an exception to the true-to-life rule, strictly for cost and compute. The World must be both economical and rich, and catching up must ride on a model call that already runs, never a new one.

## Decision
1. **No observer, no compute.** World events that no Thread perceives (awake and present, or able to perceive them from where it is) and no human is viewing are not generated: no model call, no image, no row beyond what history needs.
2. **A Thread's own life is always observed.** The rule is for the World around Threads and what is drawn for humans, never for a Thread's lived time.
3. **Derived, not simulated.** What would have happened unobserved is derived when someone comes, from the place and the time alone, never from who arrives or when, so every observer finds the same.
4. **Marks.** Skipped events matter by the marks they leave. A place keeps the marks its happenings left (a branch across a path, puddles, a poster put up), each with when it was left and how long it lasts (hours, days, weeks), and at most six are shown. Marks are World facts, never feelings; they fade by their own lasting when read, never by a write.
5. **Caught up on arrival, at $0, for the call that already runs.** Before the existing `world.happening` call, the World reads the marks still standing, when anyone was last seen at the place, and the place's own schedule now (open or closed, what is on, what has just ended).
6. **No new model call.** `world.happening@5` receives those (`placeNow`, `sinceAnyoneWasLastHere`). Its happening may be the finding of a trace of what happened meanwhile with no one there, ordinary for the place and the span. It says whether its happening, should it come, leaves a mark and for how long (`leavesMark`, `markLasts`). A mark is kept only when the happening comes.
7. **History is kept and never contradicted.** Marks are append-only. A found trace must not contradict the marks given. Nothing derived involves a Thread, a human or luck aimed at an observer; only the place changes.
8. **Drawn for humans only when a human looks.** Images of a Thread's present are made when a human first views them, from the scene facts recorded when the situation was enacted.

## Audit (Dec 17)
Already observer-gated or lazy: the due-driven World wake loop (no polling; one hourly watchdog); `world.happening` (no call without an awake, present observer); happening follow-ups (no call when no one could notice); arrival perception and contact reception while a Thread sleeps; venue programs (derived from the schedule when planning); retrospective lived pasts. Leak (structural): publishing a present requested its depiction image at once, whether or not any human ever viewed it. In practice staging ran 0 present depictions in December (Gemini, Dec 17: 301 in Sep, 72 in Oct, 2 in Nov), because autonomous life boundaries do not publish presents at all; only `/internal/lived-now/ensure` and visitor meetings do. Rule 8 (`a7c380d`) seals the leak: depictions are requested on a human's first view.

## Consequences
- Compute follows attention: a Thread or a human looking.
- Places remember; what one Thread witnessed becomes part of the world for the next; a Thread can find what it missed and tell of it.
- One prompt version (`world.happening@5`) and one table (`world_place_marks`); no new model call.

## Not chosen
- A separate catch-up model call on arrival (adds a call).
- Simulating everywhere and pruning later (pays for what no one sees).
- Pausing Thread lives when no human watches (breaks the vision).
- Real weather for the unobserved span: a later option; it adds an outside data source.
