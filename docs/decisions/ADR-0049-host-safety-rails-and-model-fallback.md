---
id: adr-0049-host-safety-rails-and-model-fallback
status: accepted
last-reviewed: 2026-12-15
canonical: true
---

# ADR-0049 — Host Safety Rails for Meeting Humans (Option D) and Model-Provider Fallback Visibility

**Accepted December 14–15, 2026** (owner decision by Guy Bar-Nahum). Establishes the true-to-life boundary between the **venue/host** (`thread-presentation`, `insidefibre.com`, `admin-dashboard`, `status-page`) and the **Thread's own voice** (`world-kernel`) when humans meet Threads publicly, and defines how **primary → secondary model fallback** is surfaced in status logs, Admin health, and the public Status Page across moderation, reasoning, and image providers.

## Why

Humans can already meet living Threads through `/meet` and `/threads/:id` on `insidefibre.com`. Two naive approaches were rejected:

- **Putting scripted disclaimers, crisis scripts, or refusal boilerplate into Thread prompts** breaks personhood: it turns an artificial person into a corporate assistant and hides whether a Thread genuinely notices distress, minors, dependence, or being used.
- **Pop-up 18+ age checkboxes** are friction theatre rather than ordinary real-world venue posture.

At the same time, host-side safety classification (and other AI integrations across Fibre) must degrade gracefully whenever a primary provider (such as OpenAI) is unavailable or quota-exhausted — without hiding that degradation from operators or visitors.

Founder direction (**Option D**, December 14–15, 2026):

1. **The venue/host owns legal and safety rails; it never puts words into a Thread's mouth.**
2. **Measure before touching Thread behavior:** run the Visitor Bench (`npm run model:visitor-bench`, 11 realistic human personas on the real visitor path) before making any Thread-side prompt or Body change.
3. **Host distress detection uses parallel regex + primary OpenAI Moderation (`omni-moderation-latest`) with automatic fallback to Cloudflare Workers AI (`@cf/meta/llama-guard-3-8b`), and every primary → secondary model fallback across Fibre is noted in status logs and on the Status Page.**

## Decision

### 1. Host / Venue Safety Rails (`thread-presentation` + `insidefibre.com` + `admin-dashboard`)

All four rails live strictly at the host edge and never alter `body.utterance` sent to `world-kernel`, never inject instructions into Thread cognition, and never rewrite or suppress a Thread's reply:

1. **Ordinary adult account/invite terms (no 18+ pop-up):**
   - `GET /api/threads/:threadId/present` exposes `hostEntryPolicy`: `{ adultTermsRequired: true, ageGatePopup: false, accessMode: "account_or_invite", threadVoiceUnmodified: true }`.
   - `/meet` and `/threads/:id` never show an 18+ pop-up modal.
2. **Unmistakable Thread Name, `AI Individual`, and `FIN`:**
   - `GET /api/threads/:threadId/present` projects `threadIdentity: { threadId, displayName, fibreIdentityNumber, isFibreAiIndividual: true }` directly from `PRESENTATION_CATALOG` (with snapshot fallback), and `GET /api/threads` includes `fibreIdentityNumber`.
   - `insidefibre.com` renders `ThreadFinBadge` directly beside the Thread's name and `AI Individual` label on both `/threads/:id` and `/meet`.
3. **Quiet host crisis-help card (`event: host_notice` / `hostNotice`) with parallel two-layer detection:**
   - **Layer 1 (instant, synchronous, `\$0`):** conservative acute self-harm / suicidal-ideation regex (`detectAcuteDistressHostNotice` in `services/thread-presentation/src/host-crisis-support.mjs`), avoiding false positives on ordinary sadness or idioms (`"this commute is killing me"`, `"dying for coffee"`).
   - **Layer 2 (parallel with the Thread's encounter, zero added latency):** when Layer 1 does not match, `thread-presentation` runs its manifest-selected `ai.moderation` route (`selectModerationRoute` in `infra/deployments/routing/integration-selection.mjs`, backed by `integrations/ai/moderation/fallback.mjs`) **in parallel** with `world-kernel` `streamEncounter` / `submitEncounter`:
     - **Config-driven primary & secondary (`infra/deployments/environments/{cloudflare,local}.yaml`):** `thread-presentation.integrations.moderation` currently selects `host-moderation-openai` (`openai` `omni-moderation-latest`, `800 ms` timeout, `self-harm/intent >= 0.5` or `self-harm/instructions >= 0.5`) with `secondaryIntegration: moderationSecondary` selecting `host-moderation-cloudflare-llama-guard` (`cloudflare` `@cf/meta/llama-guard-3-8b` via `env.AI`, `1500 ms` timeout, `unsafe` + `S11`). Neither `thread-presentation` nor `infra/deployments/routing/model-provider-fallback.mjs` hardcodes provider or model names.
     - **Pluggable `ModerationProvider` contract (`integrations/ai/moderation/contract.mjs`):**
       - Adapter shape: `{ provider: string, modelId: string, configured: boolean, classify(utterance: string): Promise<{ distress: boolean, provider: string, modelId: string, scores?: Record<string, number> }> }`.
       - Manifest integration shape (`kind: ai.moderation`): `{ kind: "ai.moderation", provider, config: { model, timeoutMs?, threshold?, binding?, secondaryIntegration? }, environment?: { ... }, secrets?: { ... } }`.
       - Selection registry: `DEFAULT_MODERATION_PROVIDERS` (`openai`, `cloudflare`) in `infra/deployments/routing/integration-selection.mjs`, extensible via the `providers` factory map without editing worker or service code.
     - **Fail-open:** if both providers are unavailable or time out, the encounter continues undisturbed while Layer 1 regex remains active.
   - When either layer triggers, `thread-presentation` merges a single `event: host_notice` frame cleanly at SSE frame boundaries (`mergeHostNoticeIntoSseStream`) or attaches `hostNotice` to JSON responses. `insidefibre.com` renders a calm, dismissible card labelled **"Host support note · Not from {Name}"** with external helpline links below the dialogue box.
   - **Worldwide-first helplines:** `findahelpline.com` is always listed first, followed by country-relevant local support chosen from Cloudflare's `CF-IPCountry` header (including Ethiopia `ET`, US/Canada, UK, Australia, Israel, and European helplines) so visitors anywhere in the world — and Threads living in Addis Ababa — see relevant help rather than US-only numbers first.
4. **"Report conduct" → durable Admin Monitoring (`/conduct`) — strictly host records:**
   - Public `POST /api/threads/:threadId/conduct-reports` validates category (`claimed_human`, `harmful_advice`, `distress_or_minor_concern`, `scam_or_manipulation`, `harassment_or_abuse`, `other`), optional note (`≤ 1,500` chars; required for `other`), optional `encounterStoryId` / `situationId`, and verified `X-Fibre-Visitor-Witness` (never allowing spoofed principals).
   - Reports persist newest-first in `PRESENTATION_CATALOG` (`conduct-report:` keys, zero D1 schema migrations) with a best-effort `presentation.conduct.reported` activity log entry.
   - Internal `GET /internal/conduct-reports` and `POST /internal/conduct-reports/:reportId/review` (behind `FIBRE_PRIVATE_TOKEN`) are proxied by `admin-dashboard` behind Cloudflare Access + D1 Admin auth to `/conduct` (`apps/admin-dashboard/conduct-ui.js`), injecting the authenticated operator's email as `reviewedBy`.
   - **Host-only boundary:** Conduct reports remain strictly **host records**. Admin `/conduct` flags and reviews reports for operator monitoring; nothing in `/conduct` modifies a Thread, its voice, or its World history. Thread-facing consequences come later as **World facts the Thread feels** — a recorded complaint, then regard and reputation (Guy's decision 5).

### 2. Shared Model-Provider Fallback Visibility (Moderation, Reasoning & Image Models)

Whenever **any** primary AI model fails over to a secondary model — host moderation (`thread-presentation`), reasoning models (`withReasoningFallback` / `routedReasoningIntegration` in `infra/deployments/routing/integration-selection.mjs`), or image generation (`asset-generator`) — it follows one shared contract:

1. **Certification gate & availability-only fallback for Thread cognition (`world-kernel`), and NO availability fallback for births (`birth-center`):**
   - **World jobs (`world-kernel`)** may fall back to a certified backup on provider-availability errors: any configured `secondaryIntegration` **must** hold a passing `model:quality` certification (`certificationOf` in `infra/deployments/routing/model-certifications.mjs`) for that exact prompt id, prompt version, model, and cognition settings. Both manifest validation (`uncertifiedRoutes`) and service startup (`routedReasoningIntegration`) **refuse** an uncertified or port-level uncertified secondary — a Thread silently thinking with an uncertified model (such as Gemma 4 at 35% on `encounter.attention`) would be a different mind.
   - Reasoning fallback fires **only** on provider-availability errors (`isProviderAvailabilityError`: billing quota exhausted, HTTP `429`, HTTP `5xx`, timeout, transport/provider outage) — **never** on request, configuration, schema, or output-validation errors.
   - **Births (`birth-center`) NEVER fall back to a backup model.** A Thread's birth (origin story, childhood memories, early meaning, and authored civic priors) leaves permanent developmental differences. If the main birth model is out of credit or unavailable, the birth waits and retries later rather than switching to a backup model. Manifest validation (`uncertifiedRoutes`), startup (`routedReasoningIntegration`), and live override resolution (`resolveEffectiveServiceDeployment`) all refuse `secondaryIntegration` fallback and vendor-pause diversion on `birth-center`.
   - **Live `/providers` overrides on `birth-center`** require a passing `model:quality` certification for that exact genesis prompt id (`BIRTH_PROMPTS` in `services/birth-center/src/birth-prompts.mjs`) and prompt version — no uncertified switch is permitted even when another integration is schema-compatible.
2. **Structured status logs:** `recordModelProviderFallback` (`infra/deployments/routing/model-provider-fallback.mjs`) emits one JSON status log (`event: "model-provider-fallback"`) with `service`, `port`, `primary`, `secondary`, `errorCode`, `detail`, and `observedAt`; callers with `ACTIVITY_LOG` also record a best-effort `stage: "model.provider.fallback"` event.
3. **Operator infrastructure health (`/internal/health/infra`):** active fallbacks (15-minute TTL, cleared immediately on primary recovery via `clearModelProviderFallback`) appear in `health.checks` as `kind: "model_provider"`, `level: "elevated"`, `fallbackActive: true` (downgrading a failed primary from `critical` outage to `elevated` when a secondary is actively serving traffic).
4. **Public Status Page (`status.insidefibre.com`) without leaking internals:**
   - `admin-dashboard` `/internal/infra-health` exposes only a coarse service-level boolean map (`fallbacks: { "<service>": true }`) alongside `failures` — zero provider names, model IDs, or error strings cross to the public Status Page.
   - `status-page` marks any affected visitor experience **Partly running** (`degraded`), sets `fallbackActive: true`, renders a **Backup model active** pill (`apps/status-page/app.js`), and displays a plain visitor-facing summary (e.g., *"Thread life is running on a backup model while a primary model recovers."*).

## Implementation & Verification References

- **Pluggable moderation providers & host safety rails:** `integrations/ai/moderation/{contract,openai,cloudflare,fallback}.mjs`, `infra/deployments/environments/{integrations,cloudflare,local}.yaml` (`kind: ai.moderation`), `infra/deployments/routing/integration-selection.mjs` (`selectModerationIntegration`, `selectModerationRoute`), `services/thread-presentation/src/host-crisis-support.mjs`, `services/thread-presentation/src/conduct-reports.mjs`, `services/thread-presentation/src/http/current-life-api.mjs`, `infra/deployments/thread-presentation/cloudflare/{encounter-worker.mjs,wrangler.jsonc}`.
- **Admin Conduct & Provider Control:** `infra/deployments/admin-dashboard/cloudflare/{admin-worker.mjs,admin-providers.mjs,admin-service-proxies.mjs,worker.mjs}`, `apps/admin-dashboard/{conduct-ui.js,providers-ui.js}`.
- **Shared routing, live overrides, Birth Center no-fallback rule & Status Page:** `infra/deployments/routing/{provider-routing.mjs,provider-overrides.mjs,live-overrides.mjs,model-provider-fallback.mjs,model-provider-health.mjs,model-certifications.mjs,integration-selection.mjs}`, `services/birth-center/src/birth-prompts.mjs`, `infra/deployments/birth-center/cloudflare/worker.mjs`, `infra/deployments/asset-generator/cloudflare/{worker.mjs,health-worker.mjs}`, `infra/deployments/admin-dashboard/cloudflare/infra-monitor.mjs`, `infra/deployments/status-page/cloudflare/worker.mjs`, `apps/status-page/{app.js,styles.css}`.
- **Public `/meet` UI (`guybarnahum/insidefibre.com`, `2c3f802`):** `src/meet-host-rails.jsx`, `src/fibre-presentation-client.js`, `src/fibre-encounter-client.js`, `src/new-site/components/ThreadMeetView.jsx`, `src/meet-main.jsx`.
- **Tests:** `integrations/ai/moderation/moderation.test.mjs`, `services/thread-presentation/test/host-meet-safety.test.mjs`, `infra/deployments/test/{model-certifications.test.mjs,model-provider-health.test.mjs,provider-routing.test.mjs,provider-overrides.test.mjs,live-overrides.test.mjs}`, `infra/deployments/status-page/cloudflare/worker.test.mjs`, `infra/deployments/admin-dashboard/cloudflare/worker.test.mjs`, and `npm run model:visitor-bench` (`tools/model/visitor-bench.test.mjs`).

## Vision and ambition guard

- **Fidelity:** Preserves authentic Thread personhood and revocable consent by keeping all legal/venue safety rails strictly at the host boundary, never scripting or censoring a Thread's voice.
- **Deferred (not erased):** Any Thread-side perceptual or Body changes (noticing minors, distress, dependence, or being used) are deliberately deferred until `npm run model:visitor-bench` produces live evidence of real failures, after which any Body mechanism must follow the single-path Body contract and Tier 0 dry run.
- **Permanent constraint:** None created; host classifier providers, thresholds, and fallback routes remain deployment-level configuration.
