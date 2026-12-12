// Role in Fibre: World Kernel presentation boundary module for thread presentation server (PresentationSnapshotSequenceConflictError, createThreadPresentationServer).
// Projects privacy-bounded Thread records and asset demand to Presentation.
import { canonicalJson, assertId, assertNonEmpty, sha256 } from "./persistence-common.mjs";
import { requireInfraCapabilities } from "#infra";
import { publicBirthPlaceFromPresentation } from "fibre/thread-presentation/thread-directory";
import { normalizeThreadPresentationBundle } from "./thread-presentation-domain.mjs";
import {
  materializeThreadPresentationEvent,
  normalizeThreadPresentationEventInput,
} from "./thread-presentation-stream-domain.mjs";

export class PresentationSnapshotSequenceConflictError extends Error {}

export function createThreadPresentationServer({ infra }) {
  requireInfraCapabilities(infra, "streams", "objects", "catalog", "realtime");

  return Object.freeze({
    async appendEvent(input, { expectedSequence } = {}) {
      const normalized = normalizeThreadPresentationEventInput(input);
      const accepted = await infra.streams.append(normalized.channelId, normalized, {
        idempotencyKey: normalized.eventId,
        expectedSequence,
      });
      const event = materializeThreadPresentationEvent(accepted.value, accepted.sequence);
      if (!accepted.duplicate) await infra.realtime.publish(normalized.channelId, event);
      return { event, duplicate: accepted.duplicate };
    },

    async readEvents({ channelId, after = 0, limit = 100 }) {
      assertId("channelId", channelId);
      const entries = await infra.streams.readAfter(channelId, after, limit);
      return entries.map(({ sequence, value }) => materializeThreadPresentationEvent(value, sequence));
    },

    async getHead(channelId) {
      assertId("channelId", channelId);
      return infra.streams.getHead(channelId);
    },

    async publishSnapshot({
      channelId,
      objectRef,
      snapshotVersion,
      bundle,
      expectedSequence,
      expectedSnapshotDigest,
      cursor,
      catalog = {},
    }) {
      assertId("channelId", channelId);
      assertId("objectRef", objectRef);
      assertNonEmpty("snapshotVersion", snapshotVersion);
      const normalized = normalizeThreadPresentationBundle(bundle);

      if (expectedSequence !== undefined && expectedSnapshotDigest !== undefined) {
        throw new TypeError("snapshot publication must choose stream-sequence or snapshot-identity concurrency");
      }
      if (cursor !== undefined && (!Number.isSafeInteger(cursor) || cursor < 0)) {
        throw new TypeError("snapshot cursor must be a non-negative safe integer");
      }
      if (expectedSnapshotDigest !== undefined) {
        assertNonEmpty("expectedSnapshotDigest", expectedSnapshotDigest);
        if (cursor === undefined) {
          throw new TypeError("snapshot-identity publication requires the snapshot coverage cursor");
        }
      }

      // Structural rewrites preserve the cursor of the snapshot they actually
      // materialize and CAS against that snapshot's digest. Event-driven
      // publications may continue to CAS against the stream head.
      const sequence = cursor ?? (expectedSequence === undefined
        ? (await infra.streams.getHead(channelId)).sequence
        : expectedSequence);

      const snapshot = {
        snapshotVersion,
        cursor: sequence,
        presentation: normalized.presentation,
        media: normalized.media,
        provenance: normalized.provenance,
      };
      const bytes = canonicalJson(snapshot);
      const digest = `sha256:${sha256(bytes)}`;
      await infra.objects.putImmutable(objectRef, bytes, digest, {
        kind: "thread_presentation_snapshot",
        channelId,
        threadId: normalized.presentation.manifest.threadId,
        snapshotVersion,
        cursor: sequence,
      });
      const pointer = await infra.streams.publishSnapshot(channelId, {
        objectRef,
        snapshotVersion,
        snapshotDigest: digest,
        threadId: normalized.presentation.manifest.threadId,
        sequence,
      }, expectedSnapshotDigest === undefined
        ? { expectedSequence: sequence }
        : { expectedSnapshotDigest });
      const priorCatalog = await infra.catalog.get(channelId);
      const visualSource=normalized.presentation.visualIdentity?.referenceObjectRefs?.[0]??null;
      const readyPortraitThumbnail=normalized.media.assets.find((asset)=>
        asset.role==="portrait_thumbnail" && asset.status==="ready"
        && asset.sourceReferences.includes(visualSource))??null;
      await infra.catalog.upsert(channelId, {
        ...(priorCatalog ?? {}),
        channelId,
        threadId: normalized.presentation.manifest.threadId,
        lifecycleStatus: normalized.presentation.manifest.lifecycleStatus,
        fixture: normalized.presentation.manifest.fixture,
        publicDirectory: {
          displayName: normalized.presentation.subject?.displayName ?? null,
          fibreIdentityNumber: normalized.presentation.civilIdentity?.fibreIdentityNumber ?? null,
          birthDate: normalized.presentation.subject?.birthDate ?? null,
          languages: normalized.presentation.subject?.languages ?? [],
          homePlaceRef: normalized.presentation.subject?.homePlaceRef ?? null,
          birthPlace: publicBirthPlaceFromPresentation(normalized.presentation),
          portraitThumbnailObjectRef: readyPortraitThumbnail?.locator??null,
          headline: normalized.presentation.introduction?.headline ?? null,
          summary: normalized.presentation.introduction?.summary ?? null,
          visualDescription: normalized.presentation.visualIdentity?.subjectDescription ?? null,
          identityCardVisibility: normalized.presentation.identityCard?.visibility ?? null,
        },
        latestSnapshotVersion: snapshotVersion,
        latestSnapshotDigest: digest,
        ...catalog,
      });
      return { snapshot, pointer, digest, objectRef };
    },

    async getSnapshot(channelId) {
      assertId("channelId", channelId);
      const pointer = await infra.streams.getSnapshotPointer(channelId);
      if (pointer === null) return null;
      const stored = await infra.objects.get(pointer.objectRef);
      if (stored === null) throw new Error("snapshot pointer references a missing immutable object");
      if (stored.digest !== pointer.snapshotDigest) throw new Error("snapshot object digest does not match stream pointer");
      return {
        pointer,
        snapshot: JSON.parse(typeof stored.bytes === "string" ? stored.bytes : new TextDecoder().decode(stored.bytes)),
      };
    },

    async getCatalog(channelId) {
      assertId("channelId", channelId);
      return infra.catalog.get(channelId);
    },
  });
}
