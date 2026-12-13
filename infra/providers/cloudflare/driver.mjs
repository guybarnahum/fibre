// Role in Fibre: Cloudflare infrastructure provider adapter for driver (createCloudflareServicePort, createCloudflareObjectPort, createCloudflareWorkflowPort, createCloudflareInfraDriver).
// Implements Fibre storage, queue, schedule, or channel ports on Cloudflare Workers/DO/D1/R2.
//
// Where this sits in Fibre:
//   Provider-portable `InfraDriver` (`cloudflare-v1`) implementation. Translates
//   Fibre's domain-neutral ports (`state`, `objects`, `workflows`, `services`,
//   `streams`, `realtime`, `catalog`) onto Cloudflare Workers primitives while
//   keeping cloud-native locators and retention limits out of domain logic.
//
// Key invariants:
//   - R2 `putImmutable` uses conditional `onlyIf: { etagDoesNotMatch: "*" }`
//     plus SHA-256 verification and full-byte/metadata parity on duplicate writes.
//   - Workflow idempotency is anchored by immutable R2 input/started witnesses,
//     so expired Cloudflare workflow retention never silently re-runs a Fibre job.
import {
  INFRA_DRIVER_VERSION,
  InfraImmutableObjectConflictError,
  InfraServiceCallError,
  InfraWorkflowConflictError,
  assertInfraDriver,
} from "#infra";
import {
  assertInfraId,
  assertInfraJsonValue,
  assertInfraNonEmpty,
  assertInfraPlainObject,
  infraCanonicalJson,
} from "../../internal.mjs";
import {
  createCloudflareCatalogPort,
  createCloudflareStreamPort,
} from "./presentation-ports.mjs";
import { createCloudflareRealtimePort } from "./realtime.mjs";
import { createCloudflareTransactionalStatePort } from "./transactional-state.mjs";

const DIGEST_META = "fibre-digest";
const JSON_META = "fibre-metadata";
const OBJECT_PREFIX = "fibre/objects/";
const WORKFLOW_INPUT_PREFIX = "workflowinput";
const WORKFLOW_STARTED_PREFIX = "workflowstarted";

function assertR2Bucket(bucket) {
  if (!bucket || typeof bucket.put !== "function" || typeof bucket.get !== "function" || typeof bucket.head !== "function") {
    throw new TypeError("Cloudflare R2 bucket binding must provide put/get/head");
  }
  return bucket;
}

function assertWorkflowBinding(binding, workflowName) {
  if (!binding || typeof binding.create !== "function" || typeof binding.get !== "function") {
    throw new TypeError(`Cloudflare Workflow binding for ${workflowName} must provide create/get`);
  }
  return binding;
}

function assertServiceBinding(binding, serviceName) {
  if (!binding || typeof binding.fetch !== "function") {
    throw new TypeError(`Cloudflare service binding for ${serviceName} must provide fetch`);
  }
  return binding;
}

// ---------------------------------------------------------------------------
// Service Binding Port (Authenticated Internal RPC over Worker Bindings)
// ---------------------------------------------------------------------------

function serviceOperationPath(operation){
  assertInfraId("service operation",operation);
  return "/internal/"+operation.split(".").join("/");
}

export function createCloudflareServicePort({serviceBindings,privateToken}={}){
  assertInfraPlainObject("serviceBindings",serviceBindings);
  assertInfraNonEmpty("privateToken",privateToken);
  return Object.freeze({
    async call(serviceName,operation,input){
      assertInfraId("serviceName",serviceName);
      assertInfraJsonValue("service input",input);
      const binding=assertServiceBinding(serviceBindings[serviceName],serviceName);
      const response=await binding.fetch(new Request(
        "https://fibre.internal"+serviceOperationPath(operation),
        {
          method:"POST",
          headers:{
            Accept:"application/json",
            "Content-Type":"application/json",
            "x-fibre-private-token":privateToken,
          },
          body:JSON.stringify(input),
        },
      ));
      const payload=await response.json().catch(()=>null);
      if(!response.ok||payload?.ok!==true){
        throw new InfraServiceCallError(
          payload?.detail??payload?.error??`service ${serviceName} returned HTTP ${response.status}`,
          {
            serviceName,
            operation,
            retryable:typeof payload?.retryable==="boolean"?payload.retryable:response.status>=500,
            status:response.status,
          },
        );
      }
      assertInfraJsonValue("service result",payload.result);
      return structuredClone(payload.result);
    },
  });
}

// ---------------------------------------------------------------------------
// Immutable Object Port (Cloudflare R2 with Conditional Put & SHA-256)
// ---------------------------------------------------------------------------

function cloneBytes(value) {
  if (typeof value === "string") return new TextEncoder().encode(value);
  if (value instanceof Uint8Array) return value.slice();
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  throw new TypeError("object bytes must be string, Uint8Array, ArrayBuffer, or ArrayBufferView");
}

function sameBytes(left, right) {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) if (left[index] !== right[index]) return false;
  return true;
}

function objectKey(objectRef) {
  assertInfraId("objectRef", objectRef);
  return `${OBJECT_PREFIX}${objectRef}`;
}

function encodeMetadata(digest, metadata) {
  assertInfraNonEmpty("digest", digest);
  assertInfraPlainObject("metadata", metadata);
  assertInfraJsonValue("metadata", metadata);
  return {
    [DIGEST_META]: digest,
    [JSON_META]: infraCanonicalJson(metadata),
  };
}

function decodeStoredMetadata(object, objectRef) {
  const custom = object?.customMetadata ?? {};
  const digest = custom[DIGEST_META];
  const rawMetadata = custom[JSON_META];
  if (typeof digest !== "string" || typeof rawMetadata !== "string") {
    throw new Error(`Cloudflare R2 object ${objectRef} is missing Fibre metadata`);
  }
  let metadata;
  try { metadata = JSON.parse(rawMetadata); }
  catch { throw new Error(`Cloudflare R2 object ${objectRef} has invalid Fibre metadata`); }
  assertInfraPlainObject("stored metadata", metadata);
  assertInfraJsonValue("stored metadata", metadata);
  return { digest, metadata };
}

function sha256ArrayBuffer(digest) {
  if (!/^sha256:[0-9a-f]{64}$/.test(digest)) throw new TypeError("digest must be sha256:<64 lowercase hex>");
  const hex = digest.slice("sha256:".length);
  const bytes = new Uint8Array(32);
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  return bytes.buffer;
}

async function readR2Bytes(object) {
  if (typeof object.arrayBuffer !== "function") throw new Error("Cloudflare R2 object body lacks arrayBuffer()");
  return new Uint8Array(await object.arrayBuffer());
}

export function createCloudflareObjectPort(bucketBinding) {
  const bucket = assertR2Bucket(bucketBinding);
  return Object.freeze({
    async putImmutable(objectRef, bytes, digest, metadata = {}) {
      const key = objectKey(objectRef);
      const copied = cloneBytes(bytes);
      const customMetadata = encodeMetadata(digest, metadata);
      const created = await bucket.put(key, copied, {
        onlyIf: { etagDoesNotMatch: "*" },
        customMetadata,
        sha256: sha256ArrayBuffer(digest),
      });
      if (created !== null) return { objectRef, digest, duplicate: false };

      const existing = await bucket.get(key);
      if (existing === null) throw new Error(`Cloudflare R2 conditional write for ${objectRef} failed but object is missing`);
      const stored = decodeStoredMetadata(existing, objectRef);
      const existingBytes = await readR2Bytes(existing);
      if (stored.digest !== digest
        || infraCanonicalJson(stored.metadata) !== infraCanonicalJson(metadata)
        || !sameBytes(existingBytes, copied)) {
        throw new InfraImmutableObjectConflictError(`immutable object ${objectRef} already exists with different content`);
      }
      return { objectRef, digest, duplicate: true };
    },

    async get(objectRef) {
      const object = await bucket.get(objectKey(objectRef));
      if (object === null) return null;
      const stored = decodeStoredMetadata(object, objectRef);
      return {
        bytes: await readR2Bytes(object),
        digest: stored.digest,
        metadata: structuredClone(stored.metadata),
      };
    },

    async head(objectRef) {
      const object = await bucket.head(objectKey(objectRef));
      if (object === null) return null;
      const stored = decodeStoredMetadata(object, objectRef);
      return {
        objectRef,
        digest: stored.digest,
        metadata: structuredClone(stored.metadata),
      };
    },

    async remove(objectRef) {
      if (typeof bucket.delete !== "function") throw new Error("Cloudflare R2 bucket binding does not support delete");
      const key=objectKey(objectRef);
      const prior=await bucket.head(key);
      if(prior===null)return false;
      await bucket.delete(key);
      return true;
    },
  });
}

// ---------------------------------------------------------------------------
// Durable Workflow Port (R2 Input/Started Witnesses + Cloudflare Workflows)
// ---------------------------------------------------------------------------

async function sha256Text(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return `sha256:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

const CLOUDFLARE_WORKFLOW_INSTANCE_ID=/^[A-Za-z0-9_-]{1,100}$/u;

async function cloudflareWorkflowInstanceId(instanceId){
  if(CLOUDFLARE_WORKFLOW_INSTANCE_ID.test(instanceId))return instanceId;
  const digest=(await sha256Text(instanceId)).slice("sha256:".length);
  return `fibre_${digest}`;
}

function workflowWitnessRef(workflowName, instanceId) {
  return `${WORKFLOW_INPUT_PREFIX}:${workflowName}:${instanceId}`;
}

function workflowStartedRef(workflowName, instanceId) {
  return `${WORKFLOW_STARTED_PREFIX}:${workflowName}:${instanceId}`;
}

function normalizeWorkflowStatus(status) {
  const value = status?.status;
  return typeof value === "string" && value.length > 0 ? value : "unknown";
}

function normalizeWorkflowError(error) {
  if (!error || typeof error !== "object") return null;
  const name = typeof error.name === "string" && error.name.length > 0 ? error.name : "Error";
  const message = typeof error.message === "string" && error.message.length > 0 ? error.message : "Workflow failed";
  return Object.freeze({ name, message });
}

function observeWorkflowStatus(status) {
  return Object.freeze({
    status: normalizeWorkflowStatus(status),
    error: normalizeWorkflowError(status?.error),
  });
}

function workflowLookupError(err) {
  const message = String(err?.message ?? err ?? "").trim();
  // Cloudflare deletes workflow instances after retention expiry (`not found`);
  // treat retention expiry as unknown status with null error while surfacing real
  // lookup faults in the same `{ name, message }` shape as `normalizeWorkflowError`.
  if (/not\s*found/iu.test(message)) return null;
  const name = typeof err?.name === "string" && err.name.length > 0 ? err.name : "WorkflowLookupError";
  return Object.freeze({ name, message: message.slice(0, 240) || "workflow lookup failed" });
}

export function createCloudflareWorkflowPort({ workflowBindings, objects }) {
  assertInfraPlainObject("workflowBindings", workflowBindings);
  if (!objects || typeof objects.putImmutable !== "function" || typeof objects.get !== "function" || typeof objects.head !== "function") {
    throw new TypeError("Cloudflare workflow port requires the InfraDriver object port for durable workflow witnesses");
  }

  function bindingFor(workflowName) {
    assertInfraId("workflowName", workflowName);
    const binding = workflowBindings[workflowName];
    if (!binding) throw new TypeError(`no Cloudflare Workflow binding configured for ${workflowName}`);
    return assertWorkflowBinding(binding, workflowName);
  }

  return Object.freeze({
    async start(workflowName, instanceId, input) {
      assertInfraId("workflowName", workflowName);
      assertInfraId("workflow instanceId", instanceId);
      assertInfraJsonValue("workflow input", input);
      const binding = bindingFor(workflowName);
      const physicalInstanceId=await cloudflareWorkflowInstanceId(instanceId);
      const serialized = infraCanonicalJson(input);
      const inputDigest = await sha256Text(serialized);
      const witnessRef = workflowWitnessRef(workflowName, instanceId);
      const startedRef = workflowStartedRef(workflowName, instanceId);

      let duplicate = false;
      try {
        const stored = await objects.putImmutable(witnessRef, serialized, inputDigest, {
          kind: "cloudflare_workflow_input",
          workflowName,
          instanceId,
        });
        duplicate = stored.duplicate;
      } catch (error) {
        if (error instanceof InfraImmutableObjectConflictError) {
          throw new InfraWorkflowConflictError(`workflow ${instanceId} already exists with different input`);
        }
        throw error;
      }

      const started = await objects.head(startedRef);
      let instance;
      if (duplicate && started !== null) {
        try {
          instance = await binding.get(physicalInstanceId);
          return {
            workflowName,
            instanceId,
            ...observeWorkflowStatus(await instance.status()),
            duplicate: true,
          };
        } catch (err) {
          return {
            workflowName,
            instanceId,
            status: "unknown",
            error: workflowLookupError(err),
            duplicate: true,
          };
        }
      }

      try {
        instance = await binding.create({ id: physicalInstanceId, params: structuredClone(input) });
      } catch (error) {
        try { instance = await binding.get(physicalInstanceId); }
        catch { throw error; }
      }

      const startedDigest = await sha256Text("started");
      await objects.putImmutable(startedRef, "started", startedDigest, {
        kind: "cloudflare_workflow_started",
        workflowName,
        instanceId,
      });

      return {
        workflowName,
        instanceId,
        ...observeWorkflowStatus(await instance.status()),
        duplicate,
      };
    },

    async get(workflowName, instanceId) {
      assertInfraId("workflowName", workflowName);
      assertInfraId("workflow instanceId", instanceId);
      const witness = await objects.get(workflowWitnessRef(workflowName, instanceId));
      if (witness === null) return null;
      let input;
      try {
        input = JSON.parse(new TextDecoder().decode(witness.bytes));
      } catch {
        throw new Error(`Cloudflare workflow input witness for ${instanceId} is invalid`);
      }
      const binding = bindingFor(workflowName);
      const physicalInstanceId=await cloudflareWorkflowInstanceId(instanceId);
      let observation = { status: "unknown", error: null };
      try {
        const instance = await binding.get(physicalInstanceId);
        observation = observeWorkflowStatus(await instance.status());
      } catch (err) {
        observation = { status: "unknown", error: workflowLookupError(err) };
      }
      return { workflowName, instanceId, ...observation, input };
    },
  });
}

// ---------------------------------------------------------------------------
// Cloudflare InfraDriver Assembly (`cloudflare-v1`)
// ---------------------------------------------------------------------------

export function createCloudflareInfraDriver({
  stateScopes = {},
  objectBucket = null,
  workflowBindings = {},
  serviceBindings = {},
  privateToken = null,
  presentationChannels = null,
  realtimeChannels = null,
  catalogDatabase = null,
  runtimeSchemaGuard = null,
} = {}) {
  const driver = {
    driverId: "cloudflare-v1",
    driverVersion: INFRA_DRIVER_VERSION,
    capabilities: [],
  };
  if (Object.keys(stateScopes).length > 0) {
    driver.state = createCloudflareTransactionalStatePort({
      scopes:stateScopes,schemaGuard:runtimeSchemaGuard,
    });
    driver.capabilities.push("state");
  }
  if (objectBucket !== null) {
    driver.objects = createCloudflareObjectPort(objectBucket);
    driver.capabilities.push("objects");
  }
  if (Object.keys(workflowBindings).length > 0) {
    if (!driver.objects) throw new TypeError("Cloudflare workflows require objectBucket for durable workflow witnesses");
    driver.workflows = createCloudflareWorkflowPort({ workflowBindings, objects: driver.objects });
    driver.capabilities.push("workflows");
  }
  if (Object.keys(serviceBindings).length > 0) {
    driver.services = createCloudflareServicePort({serviceBindings,privateToken});
    driver.capabilities.push("services");
  }
  if (presentationChannels !== null) {
    driver.streams = createCloudflareStreamPort(presentationChannels);
    driver.capabilities.push("streams");
  }
  const realtimeNamespace = realtimeChannels ?? presentationChannels;
  if (realtimeNamespace !== null) {
    driver.realtime = createCloudflareRealtimePort(realtimeNamespace);
    driver.capabilities.push("realtime");
  }
  if (catalogDatabase !== null) {
    driver.catalog = createCloudflareCatalogPort(catalogDatabase);
    driver.capabilities.push("catalog");
  }
  return assertInfraDriver(driver);
}

export {
  createCloudflareCatalogPort,
  createCloudflareRealtimePort,
  createCloudflareStreamPort,
  createCloudflareTransactionalStatePort,
};
