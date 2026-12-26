# Third-party integrations

Concrete adapters for external AI/media services live here. They are **not** `InfraDriver` implementations and must not select storage, queues, workflows, cloud infrastructure, or deployment topology.

Current layout:

```text
integrations/
  ai/
    reasoning/
      openai.mjs
      google.mjs
      cloudflare.mjs
    image/
      openai.mjs
      bfl.mjs
    embedding/
      cloudflare.mjs
    moderation/
      contract.mjs
      openai.mjs
      cloudflare.mjs
      fallback.mjs
  books/
    gutenberg-text.mjs
  geography/
    geonames.mjs
    google-routes.mjs
  library/
    remote-library-client.mjs
    wikipedia.mjs
    global-voices.mjs
    arxiv.mjs
    gutenberg-stories.mjs
    ...
```

## Pluggable AI provider shapes

All AI/external integrations are declared once in `infra/deployments/environments/integrations.yaml` (`schema: fibre-integrations`) and inherited by thin environment overlays (`local.yaml`, `cloudflare.yaml`, and future cloud targets such as AWS) via `catalog: integrations.yaml`. Selection, certification enforcement, live operator overrides, and primary-to-secondary failover run through one portable routing layer (`infra/deployments/routing/`). Services never import concrete providers directly.

Callers can extend `DEFAULT_AI_PROVIDER_REGISTRY` with `.extend({ "<kind>": { "<vendor>": factory } })` to plug in new cloud vendors (e.g. AWS Bedrock, Anthropic) or test doubles without modifying core selection code.

| Integration kind | Primary / secondary config | Adapter contract shape | Selection entrypoint |
|---|---|---|---|
| `ai.reasoning` | `config.model`, optional `config.secondaryIntegration` (must pass `model:quality` certification for that prompt version; availability-only fallback) | `{ provider, modelId, invoke(request), streamExpression?(request) }` | `selectReasoningIntegration`, `routedReasoningIntegration` |
| `ai.image` | `config.model`, optional `config.secondaryProfile` | `{ generateImage(request) }` | `selectImageIntegration`, `selectImageProviderRoute` |
| `ai.embedding` | `config.model`, `config.binding` | `{ embed(texts) }` | `selectMeaningIntegration` |
| `ai.moderation` | `config.model`, optional `config.timeoutMs`, `config.threshold`, `config.binding`, `config.secondaryIntegration` | `{ provider: string, modelId: string, configured: boolean, classify(utterance: string): Promise<{ distress: boolean, provider: string, modelId: string, scores?: Record<string, number> }> }` | `selectModerationIntegration`, `selectModerationRoute` (`providers` registry accepts custom provider factories) |

`services/` owns Fibre semantics and inward-facing contracts. `infra/deployments/` owns provider/profile/secret selection and executable composition. `infra/providers/` owns reusable physical infrastructure adapters.

The small contract bridge modules under `integrations/ai/` intentionally point inward to service-owned contracts so concrete adapters can implement those contracts without copying Fibre semantics. Services must not select concrete providers, and integrations must not know Fibre service topology.

Fibre-native embedded media proof is not a third-party integration. FIN card proof is implemented inside Fibre; if Asset Generator later embeds signed PNG provenance, it should reuse/extract that native proof primitive rather than add another external integration.
