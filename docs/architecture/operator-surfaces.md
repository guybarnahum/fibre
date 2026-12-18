---
id: fibre-operator-surfaces
status: accepted
last-reviewed: 2026-10-11
canonical: true
---

# Fibre operator and status surfaces

Fibre has cloud-facing operational applications and a local Thread inspection surface with deliberately different trust boundaries.

## Admin dashboard

`admin.insidefibre.com` is the authenticated operator application. Staging is `admin.staging.insidefibre.com`.

The first Admin capability is Activity inspection. The Admin Worker has read-only access to the shared structured Activity Log and exposes bounded filters for recent activity, failures/retries, request/Genesis/Thread ID, service, stage and status. It must not become a semantic authority or generic database browser.

Admin has two independent gates:

1. Cloudflare Access authenticates the human and supplies the signed identity JWT.
2. Fibre authorizes that identity from `fibre_admin_entitlements`.

Private/admin service tokens are never delivered to browser JavaScript. Admin entitlement controls access to an operator surface only; it never decides whether a birth, World mutation, Embodiment admission, publication or Thread state is true.

### Thread population

The Activity workspace may expose a **Threads** population view beside Causal and Raw Activity.

World Thread Registry defines the admitted population. Activity only annotates recent observation and may surface identifiers that were observed operationally but never admitted as Threads; those remain explicitly outside the admitted population. Activity records must never be treated as authority for the person's name, sex, lifecycle, health, migration state or recoverability. Those facts are resolved at read time from World and the owning maintenance/reconciliation authorities.

Population statistics such as sex counts, health counts, migration availability and dead-letter counts are therefore computed from authoritative World-derived Thread rows, not from telemetry payloads.

Population inspection is operator-driven and bounded. It should not become a background polling loop or a second directory authority. Normal Activity auto-refresh may pause while the population view is active so population diagnosis does not create avoidable infrastructure load.

While Threads is open, the same single Admin live connection used by other operator views carries best-effort Thread invalidation hints. Thread Presentation publishes those hints only through the provider-neutral `InfraDriver.realtime` capability; no Fibre semantic code depends on Durable Objects, WebSocket sessions or another cloud primitive. The deployment adapter owns the browser transport. Cloudflare currently maps that transport and the `admin` realtime channel to one environment-wide Admin-live Durable Object; another provider may realize the same capability differently. A normal Thread hint causes one exact authoritative reread for that Thread and replaces only that row; an open Thread Observatory also rereads that same Thread rather than remaining stale until reopened. The browser recomputes table statistics and map presentation from its already-authoritative local population state. It must not call the full population endpoint for a single-Thread mutation. A live reconnect is different: because hints may have been missed while disconnected, Admin performs one bounded full population reconciliation. Visual reconciliation has two authoritative edges: when World requeues work it emits a reconciliation hint so Admin can show `pending` immediately, and after World commits completion or terminal dead-letter it emits the final reconciliation hint. The browser therefore cannot depend on reload timing for either transition. Presentation-only media changes may emit Presentation invalidation hints, but raw asset or intermediate FID/Presentation completion is never treated as World readiness.

### World Events live invalidation — October 21 source

World Events now makes one authoritative bounded overview read at page entry,
then subscribes through the **existing** `watchAdminLive` socket and
`view-invalidation` coalescing mechanism. A World-enacted arrival or
departure at an attested public World place emits a small best-effort hint
`{entity:"world",id:"events",aspect:"occurrence"}` after the situation is
committed. The Admin page makes another authoritative overview read only
when notified, when the operator manually refreshes or changes the window,
or when a disconnected/hidden socket reconnects. Multiple hints arriving
during a read collapse to at most one queued read. Hints never contain
new World facts and their publication failure cannot prevent a Thread
from living or moving.

The shared `admin` WebSocket and Durable Object are reused; World does not
open a new subscriber connection or introduce an event-polling interval.
Every World hint still has a nonzero provider fanout cost, so only actual
enacted public movement is emitted in this slice, never plan refreshes,
world-reconciliation iterations, private presence, or model execution.
**Coverage remains explicitly partial:** independent Encounter Story
admissions, changes to historical Memory links, and public-place registry
updates do not yet publish World Events hints; manual refresh or socket
reconciliation can reveal them. The overview remains source-capped, not a
complete World index. The operator must validate locally and in staging
before claiming live delivery works.

### Shared Admin World Map — source implemented 2026-10-11, operator acceptance pending

Threads, Birth Center and Appearance use the **same browser World Map component** (`apps/admin-dashboard/world-map-ui.js`) for SVG geography, bounded projection, timezone meridians and a solar night overlay. Each view contributes only its relevant markers and interactions: authoritative situated Thread/current population, selected birthplace/birth pipeline, or represented appearance calibration demand. A shared client-side solar approximation (`world-daylight.js`) shades geographical night and updates all three maps on one shared 15-minute scheduler only while the tab is focused and at least one map intersects the viewport; a browser-native SVG translation moves the solar boundary continuously between calculations, without redrawing the map or moving markers; the daylight ground is muted 25%-opacity blue and the nighttime polygon uses half-degree scanlines with an approximately 20px feathered terminator below sharp geography/markers; the timer/animation stop when out of focus or offscreen and resume at current solar time; it does **not** query World, schedule life, invoke a model or persist any clock/state.

**Map pointer clock (source only, browser acceptance pending):** the common Map renders a small clock in the lower center below Africa **only while the pointer is inside the map**. Geographic motion outside domain markers selects a **15° longitude hour band**, displaying approximate **24-hour clock time (00:00–23:59)** and a whole-hour comparison written as **“~X hours after local”** or **“~Y hours behind local”** (or “~same as local”). The clock panel has fixed width and height so one-digit/two-digit offsets never shift its position or dimensions. Moving across the map changes only the hour; the local minutes stay unchanged, even when the visitor's home zone has a fractional-hour offset. The western US Pacific coast is one bounded exception to pure solar hour bands: the browser's existing `Intl` clock for `America/Los_Angeles` supplies seasonal PST/PDT, so a California hover matches Arizona in October and is one hour behind in December. This is a **regional approximation**, not a geographic civil-time-zone polygon; do not apply California DST to Arizona or the rest of the map. Hovering a marker or its sibling popup does not overwrite or clear the selected longitude; leaving the map **and its popup** hides the clock and stops its shared one-minute refresh. Clock updates are allowed only when the tab is focused and the map intersects the viewport. No time-zone polygons, location reverse geocoding, civil/DST inference, server calls or new World state are implied. Birthplaces and Appearance map context retain their own distinct meanings; a hovered clock says nothing about whether any Thread is awake or reachable.

**Interpretation limit:** geographical sunlight is contextual information, **not** whether a Thread is awake, asleep, available, consented, or computationally active. Neither a birthplace placeholder nor the runtime state can become asserted current physical presence or sleeping status. Actual sleep/wake/reachability belongs to enacted LivedNow and remains the separate Sophie World consistency investigation. Solar shading is approximate, not a per-place civil time-zone resolver. One meaningful fixed equinox/solstice test protects day/night orientation; local full-suite/browser/staging acceptance is still Guy's responsibility.

### Appearance workbench

Admin **Appearance** is a top-level operator surface over Population Lab coverage, not a second appearance engine and not a subview of Threads, Birth Center or Stillborn.

Its A1 responsibilities are deliberately read-mostly and cheap:

- one bounded World scan of admitted Thread birth-location context plus durable maternal/paternal physical ancestry;
- the shared Population Lab coverage engine classifies explicit, partial, broad, fallback and missing calibration coverage;
- ranked holes are mapped only as represented Thread/family context, never as geographic phenotype inference;
- the model matrix exposes each reference node's local version, parent, calibrated axes and stable population IDs;
- the workbench exposes existing Threads whose stored appearance-calibration dependencies differ from the current registry;
- experiment and research controls prepare explicit Population Lab action specifications in A1; they do not mutate calibration authority.

Thread migration domains remain semantically separate in their owning surfaces, but the Threads population view deliberately exposes only one **Needs migration** filter backed by authoritative `migration_required` health. Appearance-specific impact belongs in Admin Appearance; identity-specific migration detail belongs in Thread Health/Observatory. The population table does not become a second migration taxonomy UI.

### Appearance / Population Lab

Admin **Appearance** is the operator control surface over the shared Population Lab and current Human Appearance registry. It is not a second appearance model and does not infer ancestry in the browser.

World supplies one bounded authoritative projection of:
- admitted Threads;
- canonical birth-location context for mapping demand;
- durable maternal/paternal physical ancestry evidence;
- the calibration dependency snapshot consumed by the current physical genome.

The shared Population Lab coverage engine combines those facts with the current reference-population registry and reports:
- explicit, partial, broad, fallback and missing coverage;
- ranked coverage holes based on actual Thread lineage demand;
- represented locations as context only;
- current reference-node versions and inheritance chains;
- existing Threads whose stored appearance dependencies no longer match the current registry.

The map answers **where Fibre currently has demand for weak calibration**. It must never be interpreted as a map of how people in a country look.

A1 kept expensive work explicit through prepared action specifications. A2 now lets the operator **Run experiment** for a coverage hole that already resolves to durable physical-ancestry evidence. Admin queues a bounded controlled physical cohort through a Cloudflare Workflow and returns immediately; Population Lab persists the manifest, cohort, diagnostics and report through InfraDriver. Missing-provenance holes cannot run a calibration experiment because geography is not ancestry authority. **Prepare research** remains specification-only until A3. Experiment output is evidence only and cannot change appearance authority.

A future approved calibration changes the authoritative versioned registry. That approval deterministically exposes only affected Threads as appearance migration candidates. Threads view provides:
- **Needs migration** — all authoritative `migration_required` Threads;
- **Appearance migration** — only migration-required Threads whose affected domain is appearance;
- **Identity migration** — the corresponding identity-domain subset.

Filters are projections of World health/migration domains, never inferred from whether an action button happens to be rendered.

### Thread health and operator actions

Admin may diagnose and invoke bounded Thread maintenance actions, but the authority for each action remains in the owning Fibre service. The canonical semantics are defined in [`thread-migration-repair-recovery.md`](thread-migration-repair-recovery.md).

Admin must keep three operations visibly distinct:

- **Migrate Thread** — transform an older authoritative representation only when a named migration has legitimate evidence.
- **Fix Thread** — reconstruct state already derivable from current authority.
- **Recover** — reactivate one quarantined/dead-letter work item after its blocker is resolved.

A named migration may declare explicit operator inputs when its domain rule genuinely requires them. Admin may collect and pass only those migration-specific inputs; it must not expose a generic arbitrary-field editor as a substitute for migration authority.

Appearance authority is likewise not generic **Fix**. Thread Details has a dedicated **Appearance** surface for the ordinary inherited-appearance workflow: missing/outdated physical authority uses **Migrate appearance / Upgrade appearance model**, while a current healthy model uses **Re-render appearance**. Recorded parental physical-origin evidence is shown and reused. If none exists, Fibre should preselect one editable maternal/paternal family path from its ranked place/era population context rather than leave required fields empty; the operator may override any proposed value. The proposal is operator assistance, not ancestry authority. Admin also pre-fills routine migration and re-render reasons so the operator edits only when the default is wrong. Admin collects only the explicit inputs declared by World. The browser submits one authority action and never rerolls. Pending appearance work uses the single Admin live invalidation socket rather than a status polling loop. A completion hint triggers one authoritative reread of the affected view; the hint itself carries no Thread state and is never semantic authority.

Changing the canonical specification manually remains an exceptional correction rather than ordinary Admin maintenance. The procedure is defined in [`canonical-visual-identity.md`](canonical-visual-identity.md#operator-runbook-correcting-appearance) and [Appearance operations](../operations/appearance.md).


### Appearance coverage workbench

Admin **Appearance** is the operator UI over the shared Population Lab coverage engine. It does not own phenotype logic, ancestry inference or calibration authority.

Population Lab owns experiment request construction, deterministic cohort provenance, shadow-calibration lineage checks, and numerical comparison/alignment rules in `services/population-lab/src/experiment-lifecycle-domain.mjs` (public `fibre/population-lab/experiment-lifecycle`). The Admin Cloudflare adapter dispatches those decisions through the existing experiment catalog, Asset Generator, Workflow and Admin-live ports. The remaining operator-facing review and calibration admission orchestration still runs in the Admin adapter; future extraction must preserve the existing Population Lab approval and registry contracts rather than create duplicate policy.

One bounded World scan supplies authoritative Thread facts: admitted Thread identity/location plus durable maternal/paternal physical-ancestry evidence. Population Lab classifies those facts against the current versioned reference-population hierarchy and returns:

- explicit, partial, broad, fallback and missing coverage counts;
- ranked coverage holes weighted by actual Thread lineage demand;
- represented birth locations for mapping demand context;
- the current reference-population/version matrix;
- existing Threads whose stored calibration dependency snapshot differs from current authority.

The map must never be interpreted as a country-to-face mapping. Location is context for where Fibre's represented families occur; durable ancestry evidence selects the physical reference.

A1 kept expensive actions explicit through prepared action specifications. A2 now executes bounded Population Lab experiments while preserving that explicit operator boundary: **Run experiment** queues the model-free numerical cohort, and a completed experiment may optionally **Run visuals** for a four-person geometry-first fidelity sample through Asset Generator. **Prepare research** remains specification-only until A3. Neither experiment path can modify calibration authority.

While Appearance is open, visual progress is event-driven through the existing Admin-live invalidation channel. Each durable geometry/portrait adoption publishes a best-effort experiment hint; the browser then rereads the authoritative experiment catalog and derives progress from the indexed image set. There is no progress timer, no polling loop and no second progress store. The live subscription exists only while Appearance is active.

The Threads population view exposes one **Needs migration** filter for all `migration_required` Threads. Filtering is presentation only; World health remains authority.

An admitted appearance calibration invalidates/recomputes the affected migration projection so dependent Threads become visible as `migration_required`. Approval alone remains evidence and creates no migration impact. Unrelated Threads must remain healthy. Existing Thread migration remains explicit; Admin does not silently rewrite a person's physical authority merely because a new calibration was admitted.

Admin presents approved refinements through **Calibration adoption** as `Approved -> Admitted -> Affected -> Converged`. This rail is derived from the immutable approval artifact, append-only runtime calibration registry and current World migration workset; it is not separately persisted workflow truth. **Admit** is the explicit calibration transition: it validates the approved frozen base against World's current calibration, appends exactly one immutable registry version through InfraDriver objects/catalog, and requires no code deployment. Admin then marks Threads belonging to that approval's affected workset and may invoke one scoped **Migrate affected** batch through the existing sequential World migration path. The card reaches **A5 complete** only when the admitted version is current and no projected affected Thread remains stale.

A compound UI action such as **Fix & Recover** may sequence those operations but does not merge their authority. A Thread with unresolved `migration_required`, integrity conflict or operator-decision state remains quarantined rather than being retried merely because an operator opened the page.

Dead-letter reconciliation state and its last failure should be visible in Thread Observatory and the population view. `dead_letter` is operational quarantine, not a Thread lifecycle or personhood state.

### Life Observatory — accepted person-first UX (October 19)

[Life Observatory](life-observatory.md) and
[ADR-0026](../decisions/ADR-0026-life-observatory.md) accept replacing the
low-value Activity **Causal Trail** nesting with **Life & Causes**.
The default workflow is **Threads → compact Thread detail →
dedicated Life & Causes workspace → selected meaningful moment →
conditions/choice/World outcome/consequence**. Do not append the
lifetime timeline to Thread Observatory. Birth Center opens the same
investigation at one
candidate's **Birth execution** or a published person's historical
**Formation**. World Events opens the same inspector from one objective
place/event and separates each participant's subjective history.

**Slice 1 is source-implemented; local and staging acceptance pending.**
The dedicated /life?thread=... page reads bounded recent World
situations, selects an admitted moment and shows a linked Flight Plan
purpose only where exact plan/situation evidence matches. The old
Causal Trail presentation has been removed from Activity; Raw
Activity remains for operations, retries and errors. Four slices are
specified in Life Observatory slices *(archived in Git at 690b3f0)*.
Slices 2–4 remain unimplemented. No new Thread/Genesis/World authority is created.
Decision-time **Causal Witness** capture for Flight Plans and social
choices is proposed as the smallest missing durable provenance,
not a claim that today's historical plans stored Body pressures or
offered City Guide entries. UI summaries only assert exact events,
admitted memory links or demonstrated mechanisms; chronology does not
prove influence. Use bounded current-only overviews and selected-on-demand
history; never reread every Thread to build the Life Timeline.

### World Observatory — proposed place-centric God-view, October 18

The proposed [World Observatory](world-observatory.md) is a separate top-level
**World Events** Admin pane: global pulsing cities based on **actual admitted
World activity** (never runtime execution), city-level zoom to verified venues,
a selected place's objective event timeline, independently grounded
participants/potential witnesses, distinct noticed/not-noticed decisions, and
links to real Experience, Journal, Memory, relationships and evidenced later
choices. It reuses the current Admin SVG World Map and per-Thread Observatory
rather than introducing a second map/event/Memory authority. A tiny
reconstructable event-to-place index and bounded World read projections must
precede the UI; neither the global map nor the browser may scan every Thread,
call cognition, or create an encounter. The proposal remains unimplemented
until aligned with the accepted World occurrence replacement.

### Per-Thread life and history in Admin

A person is the entry point for inspection. On **Threads → [Thread]**, the existing World-backed Thread Observatory groups one person's **World events**, **Encounter episodes**, **Journal**, **Memories**, consolidation, social consequences and current identity. Faith Achieng Odhiambo is a normal Thread, not a special-cased UI or data model.

The read-only World-events section derives enacted scene changes and admitted objective `occurrence` beats from the existing single `/api/threads/:id/observatory` read. Show Thread attention only when recorded; an objective occurrence can be `not_noticed`, must not automatically become Experience, and must not silently create Journal or autobiographical Memory. The existing Encounter Episode view separately resolves exact outward speech, historical scene and linked personal Experience and consequences. Journal authority and the person's presented private book remain distinct; a new public encounter does **not** require a diary entry. Memories remain selective autobiographical authority, not a transcript dump.

Simple in-page World events / Encounters / Journal / Memories links keep those surfaces discoverable. **Copy Thread Observatory** includes a bounded World scene/occurrence view, outward Encounter Story beats, World journal-entry records, the existing journal projection and current Memories; copying is an explicit operator choice. No new World read API, persistence, polling, inference, timeline authority or requirement to journal. Since ADR-0046's Dec 18 amendment, a public decline/defer is an Encounter Story (the visitor's words and the Thread's answer), so it appears here; its outcome stays a refusal, never an accepted encounter. Older refusals, from before the amendment, exist only as request receipts/Activity.

**2026-10-09 source checkpoint:** this additive projection is committed on `main`, awaiting Guy's focused/full CLI validation and staging-only Admin deployment. The latest public Viewer staging observation involved a refusal and disappearance of an ephemeral transcript, not a proven World-history deletion. See [current priorities](../state/current-priorities.md) and the Meet / Encounter audit *(archived in Git at 690b3f0)*.

## Public status

`status.insidefibre.com` is public. Staging is `status.staging.insidefibre.com`.

The Status Worker publishes three experiences a visitor relies on, Thread life, Births and insidefibre.com, each Running, Partly running or Paused with one plain sentence, and the check time. Each is judged from whether its services answer and from real failures that Admin infrastructure health found in them (a coarse level per service, never usage thresholds). It does not expose Thread, request, service, resource, provider, retry, Activity, database or deployment internals; the Admin infrastructure panel holds that detail.

Incident history requires explicit durable incident/publication records; it must not be inferred from missing Activity.

## Thread Editor (retired)

The legacy loopback-only M1 `apps/thread-editor` application has been retired. Authorized Thread inspection now lives inside Admin Dashboard (`admin.insidefibre.com`), visualizing Fibre-native life through production-independent service boundaries:

```text
identity / developmental context
  -> relationships and dependency
  -> personal + care plans
  -> enacted current situation
  -> history / memory / interpretation
  -> embodiment / provenance
```

The editor may consume Thread Directory plus authorized World/Presentation projections. It must not become a second semantic authority, a generic database browser or a direct mutation path.

A future remote Admin Thread Inspector may reuse these deterministic presentation concepts, but must use production-safe authenticated APIs rather than the editor's local token/session scheme.

## Public encounter boundary

insidefibre.com is not an operator surface. It receives public Thread Presentation/Directory projections and lets a visitor encounter a Thread where that person already is.

Thread Editor may explain private/operator-authorized causes. insidefibre.com shows only admitted exterior state appropriate to the encounter.

## Deployment boundary

These are applications, not Fibre semantic authorities. They live under `apps/` with deployment composition under `infra/deployments/`.

Cloudflare Access configuration and operator entitlements remain operational access controls; neither may become Thread-life authority.
