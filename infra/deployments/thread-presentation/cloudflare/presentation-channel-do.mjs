// Role in Fibre: Deployment composition (thread-presentation / cloudflare) for presentation channel Durable Object (FibrePresentationChannelDurableObject).
// Extends the service-unaware CloudflareChannelDurableObject with public whereabouts replay projection for Thread Presentation streams.
import { CloudflareChannelDurableObject } from "#infra/providers/cloudflare/channel-do";
import { normalizePublicWhereabouts, publicPresentPayload } from "fibre/thread-presentation/current-present";

export class FibrePresentationChannelDurableObject extends CloudflareChannelDurableObject {
  // Replayed history is read as the public may read it: a present recorded
  // before v0.2 without the private intention it carried, and no more of
  // where the Thread was than the public knows now (set by the read API).
  transformReplayEvent(event, request) {
    if (event?.kind !== "present.updated") return event;
    let whereabouts = null;
    try {
      whereabouts = normalizePublicWhereabouts(
        JSON.parse(request.headers.get("x-fibre-public-whereabouts") ?? "null"),
      );
    } catch {
      whereabouts = null;
    }
    return { ...event, payload: publicPresentPayload(event.payload, whereabouts) };
  }
}
