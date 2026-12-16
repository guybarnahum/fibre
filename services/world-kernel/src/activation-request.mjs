// Role in Fibre: World Kernel activation request shape and fingerprint (validateActivationRequest, normalizeActivationRequest, requestFingerprint): a request for a Thread's participation, every material field bound into one SHA-256 fingerprint.
// Kept from the retired M1 private participation domain (ADR-0046) for the identity context capsule.
import {
  assertExactKeys,
  assertId,
  assertNonEmpty,
  assertPlainObject,
  assertStringArray,
  sha256,
} from "./persistence-common.mjs";

const ENTITY_KINDS = new Set(["human", "thread", "company", "institution", "other"]);

function assertEntityRef(name, entity) {
  assertPlainObject(name, entity);
  assertExactKeys(name, entity, ["entityId", "kind", "displayName"]);
  assertId(`${name}.entityId`, entity.entityId);
  if (!ENTITY_KINDS.has(entity.kind)) throw new TypeError(`${name}.kind is invalid`);
  assertNonEmpty(`${name}.displayName`, entity.displayName);
}

function assertUniqueStringArray(name, value) {
  assertStringArray(name, value);
  if (new Set(value).size !== value.length) throw new TypeError(`${name} must not contain duplicates`);
}

export function validateActivationRequest(request) {
  assertPlainObject("request", request);
  assertExactKeys("request", request, [
    "requestId", "trigger", "requester", "objective", "statedNeed",
    "permissions", "acceptanceCriteria",
  ]);
  assertId("request.requestId", request.requestId);
  assertNonEmpty("request.trigger", request.trigger);
  assertEntityRef("request.requester", request.requester);
  assertNonEmpty("request.objective", request.objective);
  if (request.statedNeed !== undefined) assertNonEmpty("request.statedNeed", request.statedNeed);
  assertUniqueStringArray("request.permissions", request.permissions);
  if (request.acceptanceCriteria !== undefined) {
    assertNonEmpty("request.acceptanceCriteria", request.acceptanceCriteria);
  }
}

function requestCanonicalJson(request) {
  return JSON.stringify({
    requestId: request.requestId,
    trigger: request.trigger,
    requester: {
      entityId: request.requester.entityId,
      kind: request.requester.kind,
      displayName: request.requester.displayName,
    },
    objective: request.objective,
    statedNeed: request.statedNeed ?? null,
    permissions: [...request.permissions].sort(),
    acceptanceCriteria: request.acceptanceCriteria ?? null,
  });
}

export function normalizeActivationRequest(request) {
  validateActivationRequest(request);
  return {
    requestId: request.requestId,
    trigger: request.trigger,
    requester: { ...request.requester },
    objective: request.objective,
    ...(request.statedNeed === undefined ? {} : { statedNeed: request.statedNeed }),
    permissions: [...request.permissions].sort(),
    ...(request.acceptanceCriteria === undefined
      ? {}
      : { acceptanceCriteria: request.acceptanceCriteria }),
  };
}

export function requestFingerprint(request) {
  validateActivationRequest(request);
  return `sha256:${sha256(requestCanonicalJson(request))}`;
}
