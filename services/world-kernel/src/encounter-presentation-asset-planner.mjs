// Role in Fibre: Plans visual presentation asset slots for admitted
// Encounter Stories when public encounter media is requested.
import {
  normalizeThreadVisualIdentityProjection,
  threadVisualIdentityProjectionDigest,
} from "./thread-presentation-identity-domain.mjs";
import { presentationAssetSourceDigest } from "./presentation-asset-demand.mjs";
import {resolveVisualAgeReferences} from "./visual-age-anchors.mjs";
import {
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
  sha256,
} from "./persistence-common.mjs";
import {
  CANONICAL_VISUAL_IDENTITY_REFERENCE_AGE_YEARS,
  ageYearsAt,
} from "./visual-identity-reference-domain.mjs";

function unique(values) { return [...new Set(values)]; }

function visualBindingMap(values) {
  if (!Array.isArray(values)) throw new TypeError("encounter visual identities must be an array");
  const byThread = new Map();
  for (const value of values) {
    assertPlainObject("encounter visual identity binding", value);
    assertId("encounter visual identity threadId", value.threadId);
    if (byThread.has(value.threadId)) throw new TypeError("encounter visual identity binding is duplicated");
    const visualIdentity = normalizeThreadVisualIdentityProjection(value.visualIdentity ?? null);
    if (visualIdentity === null) throw new TypeError("encounter visual identity projection is required");
    byThread.set(value.threadId, Object.freeze({
      threadId:value.threadId,
      birthDate:value.birthDate ?? null,
      visualIdentity,
      canonicalReferenceDigest:value.canonicalReferenceDigest??null,
      ageAnchorAdmissions:value.ageAnchorAdmissions??[],
    }));
  }
  return byThread;
}

function normalizedEncounter(encounterStory) {
  assertPlainObject("Encounter Story", encounterStory);
  assertId("Encounter Story.encounterId", encounterStory.encounterId);
  assertIsoTimestamp("Encounter Story.occurredAt", encounterStory.occurredAt);
  if (!Array.isArray(encounterStory.threadPresence) || encounterStory.threadPresence.length < 1) {
    throw new TypeError("Encounter Story threadPresence is required");
  }
  if (!Array.isArray(encounterStory.story?.beats) || encounterStory.story.beats.length < 1) {
    throw new TypeError("Encounter Story beats are required");
  }
  assertPlainObject("Encounter Story visualization", encounterStory.visualization);
  assertNonEmpty("Encounter Story visualizationPrompt", encounterStory.visualization.visualizationPrompt);
  assertNonEmpty("Encounter Story visualizationPromptDigest", encounterStory.visualization.visualizationPromptDigest);
  if (`sha256:${sha256(encounterStory.visualization.visualizationPrompt)}`
    !== encounterStory.visualization.visualizationPromptDigest) {
    throw new TypeError("Encounter Story visualization prompt digest does not match prompt");
  }
  if (!Array.isArray(encounterStory.visualization.visualizationSourceReferences)
    || !Array.isArray(encounterStory.visualization.depictedThreadRefs)) {
    throw new TypeError("Encounter Story visualization lineage is incomplete");
  }
  return encounterStory;
}

function identityInstructions(depicted) {
  let imageIndex=0;
  return depicted.map(({ threadId, targetAgeYears, references }) => {
    const lines=[`Thread ${threadId}: image ${++imageIndex} is this Thread's canonical age-${CANONICAL_VISUAL_IDENTITY_REFERENCE_AGE_YEARS} identity root.`];
    for(const reference of references.slice(1)){
      lines.push(`Image ${++imageIndex} is Thread ${threadId}'s approved age-${reference.targetAgeYears} portrait.`);
    }
    lines.push(targetAgeYears === null
      ? "Preserve this same person's identity without asserting an unsupported encounter age."
      : `Depict this same person at age ${targetAgeYears} at the encounter time.`);
    return lines.join(" ");
  });
}

export function planEncounterPresentationAssetSlot({
  encounterStory: rawEncounterStory,
  visualIdentities = [],
  mediaId,
  assetKind = "image",
  variant = "objective",
} = {}) {
  const encounterStory = normalizedEncounter(rawEncounterStory);
  assertId("encounter mediaId", mediaId);
  assertNonEmpty("encounter media variant", variant);
  if (!["image", "video"].includes(assetKind)) {
    throw new TypeError("encounter rendering supports image or video");
  }

  const present = new Set(encounterStory.threadPresence.map((entry) => entry.threadId));
  const depictedThreadRefs = unique(encounterStory.visualization.depictedThreadRefs);
  for (const threadId of depictedThreadRefs) {
    assertId("Encounter Story depictedThreadRef", threadId);
    if (!present.has(threadId)) throw new TypeError("depicted Thread must be present in Encounter Story");
  }

  const bindings = visualBindingMap(visualIdentities);
  const depicted = [];
  let deferredReason = null;
  for (const threadId of depictedThreadRefs) {
    const binding = bindings.get(threadId) ?? null;
    if (binding === null || binding.visualIdentity.referenceObjectRefs.length !== 1) {
      deferredReason = "deferred_missing_visual_identity_reference";
      continue;
    }
    const targetAgeYears=ageYearsAt(binding.birthDate,encounterStory.occurredAt);
    const rootRef=binding.visualIdentity.referenceObjectRefs[0];
    const resolved=targetAgeYears!==null && targetAgeYears>=0
      &&binding.canonicalReferenceDigest!==null
      ?resolveVisualAgeReferences({
        threadId,targetAgeYears,
        canonicalReferenceObjectRef:rootRef,
        canonicalReferenceDigest:binding.canonicalReferenceDigest,
        admissions:binding.ageAnchorAdmissions,
      }):null;
    const references=resolved?.references??[{
      targetAgeYears:CANONICAL_VISUAL_IDENTITY_REFERENCE_AGE_YEARS,
      objectRef:rootRef,admissionId:null,
    }];
    depicted.push(Object.freeze({
      threadId,
      visualIdentity:binding.visualIdentity,
      visualIdentityDigest:threadVisualIdentityProjectionDigest(binding.visualIdentity),
      targetAgeYears,
      references,
    }));
  }

  const ready = deferredReason === null;
  const referenceObjectRefs = ready
    ? unique(depicted.flatMap((entry) => entry.references.map(ref=>ref.objectRef)))
    : [];
  if(ready && referenceObjectRefs.length!==depicted.reduce((n,entry)=>n+entry.references.length,0)){
    throw new TypeError("Encounter reference image belongs to multiple Thread identity groups");
  }
  const identityInputs = ready
    ? unique(depicted.flatMap((entry) => [
        entry.visualIdentity.embodimentId,
        entry.visualIdentity.provenanceRef,
        ...entry.visualIdentity.sourceReferences,
        ...entry.visualIdentity.permissionReferences,
        ...entry.references.filter(ref=>ref.admissionId!==null).map(ref=>ref.admissionId),
      ]))
    : [];
  const source = {
    encounterId:encounterStory.encounterId,
    visualizationPromptDigest:encounterStory.visualization.visualizationPromptDigest,
    visualizationSourceReferences:encounterStory.visualization.visualizationSourceReferences,
    depictedThreads:depicted.map((entry) => ({
      threadId:entry.threadId,
      visualIdentityDigest:entry.visualIdentityDigest,
      targetAgeYears:entry.targetAgeYears,
      ...(entry.references.length>1?{referenceImages:entry.references.map(ref=>({
        objectRef:ref.objectRef,
        targetAgeYears:ref.targetAgeYears,
        ...(ref.admissionId===null?{}:{admissionId:ref.admissionId,digest:ref.digest}),
      }))}:{}),
    })),
  };
  const brief = ready ? {
    description:[
      encounterStory.visualization.visualizationPrompt,
      ...identityInstructions(depicted),
    ].join("\n\n"),
    constraints:[
      "Use the Encounter Story visualization prompt as the objective scene authority; identity conditioning may only establish who a depicted Thread is and their encounter-time age.",
      "Generated encounter media is replaceable representation, not World evidence, Thread Experience, journal, memory, relationship state, or identity authority.",
      "Each Thread has its own ordered group of reference images, beginning with its canonical age-25 identity root. Approved age portraits only guide that Thread's age-local likeness, never another participant's identity.",
      "Do not copy reference portraits' neutral poses or backgrounds into the Encounter Story scene.",
      "Do not add dialogue, action, emotion, motive, or hidden participants that are absent from the admitted Encounter Story.",
      ...(assetKind === "video"
        ? ["Do not invent identity-specific voices; absent an authorized voice reference, keep spoken audio non-identifying or omit it."]
        : []),
    ],
  } : null;

  return Object.freeze({
    slotKey:`encounter:${encounterStory.encounterId}:media:${mediaId}`,
    entityKind:"experience",
    entityRef:encounterStory.encounterId,
    mediaId,
    assetKind,
    role:"encounter_scene",
    variant,
    status:ready ? "missing" : "deferred",
    brief,
    inputReferences:unique([
      encounterStory.encounterId,
      ...encounterStory.visualization.visualizationSourceReferences,
      ...identityInputs,
    ]),
    referenceObjectRefs,
    sourceDigest:presentationAssetSourceDigest(source),
    provenanceRef:encounterStory.encounterId,
    deferredReason:ready ? null : deferredReason,
    context:{
      kind:"experience_presentation_media",
      eventRef:encounterStory.encounterId,
      mediaId,
      encounterStory:true,
      visualizationPromptDigest:encounterStory.visualization.visualizationPromptDigest,
      depictedThreads:source.depictedThreads,
    },
  });
}
