// Role in Fibre: Provider-neutral infrastructure contract for infra driver (InfraSequenceConflictError, InfraSnapshotConflictError, InfraIdempotencyConflictError, InfraImmutableObjectConflictError).
// Keeps Fibre services decoupled from specific cloud or local runtime vendors.
import { assertInfraNonEmpty, assertInfraPlainObject } from "./internal.mjs";
import { assertSchedulerPort, SCHEDULER_VERSION } from "./scheduler.mjs";
import {
  ACTIVITY_RECORD_VERSION,
  TELEMETRY_VERSION,
  assertTelemetryPort,
} from "./telemetry.mjs";
import {
  FIBRE_BIRTH_STATE_REQUIREMENTS,
  FIBRE_WORLD_STATE_REQUIREMENTS,
  assertTransactionalStatePort,
  requireTransactionalStateGuarantees,
} from "./transactional-state.mjs";

export {
  ACTIVITY_RECORD_VERSION,
  FIBRE_BIRTH_STATE_REQUIREMENTS,
  FIBRE_WORLD_STATE_REQUIREMENTS,
  SCHEDULER_VERSION,
  TELEMETRY_VERSION,
  requireTransactionalStateGuarantees,
};

export const INFRA_DRIVER_VERSION = "infra-driver-v0.1";

export class InfraSequenceConflictError extends Error {}
export class InfraSnapshotConflictError extends Error {}
export class InfraIdempotencyConflictError extends Error {}
export class InfraImmutableObjectConflictError extends Error {}
export class InfraWorkflowConflictError extends Error {}
export class InfraCapacityExhaustedError extends Error {
  constructor(capability,{retryAfterAt=null,cause=null}={}){
    super("infrastructure capacity exhausted: "+capability,{cause});
    this.name="InfraCapacityExhaustedError";
    this.code="INFRA_CAPACITY_EXHAUSTED";
    this.capability=capability;
    this.retryable=true;
    this.retryAfterAt=retryAfterAt;
  }
}
export class InfraServiceCallError extends Error {
  constructor(message,{serviceName=null,operation=null,retryable=true,status=null}={}){
    super(message);
    this.name="InfraServiceCallError";
    this.serviceName=serviceName;
    this.operation=operation;
    this.retryable=retryable;
    this.status=status;
  }
}

export const INFRA_CAPABILITIES = Object.freeze([
  "state",
  "streams",
  "objects",
  "catalog",
  "realtime",
  "queues",
  "scheduler",
  "workflows",
  "coordination",
  "secrets",
  "cache",
  "telemetry",
  "services",
]);

const CAPABILITY_SET = new Set(INFRA_CAPABILITIES);
const REQUIRED_METHODS = Object.freeze({
  streams: ["getHead", "append", "readAfter", "publishSnapshot", "getSnapshotPointer"],
  objects: ["putImmutable", "get", "head"],
  catalog: ["upsert", "get", "remove", "list"],
  realtime: ["publish"],
  queues: ["send"],
  workflows: ["start", "get"],
  services: ["call"],
});

export function assertInfraDriver(driver, { required = [] } = {}) {
  assertInfraPlainObject("infra driver", driver);
  assertInfraNonEmpty("infra driver.driverId", driver.driverId);
  if (driver.driverVersion !== INFRA_DRIVER_VERSION) {
    throw new TypeError(`unsupported infra driver version ${driver.driverVersion}`);
  }
  if (!Array.isArray(driver.capabilities)) throw new TypeError("infra driver.capabilities must be an array");
  const declared = new Set();
  for (const [index, capability] of driver.capabilities.entries()) {
    if (!CAPABILITY_SET.has(capability)) throw new TypeError(`infra driver.capabilities[${index}] is unsupported`);
    if (declared.has(capability)) throw new TypeError("infra driver.capabilities must be unique");
    declared.add(capability);
    if (driver[capability] === undefined) throw new TypeError(`infra driver declares ${capability} without a port`);
  }
  for (const capability of required) {
    if (!CAPABILITY_SET.has(capability)) throw new TypeError(`unknown required infra capability ${capability}`);
    if (!declared.has(capability)) throw new TypeError(`infra driver lacks required capability ${capability}`);
  }
  if (driver.health !== undefined) {
    assertInfraPlainObject("infra driver.health", driver.health);
    if (typeof driver.health.check !== "function") throw new TypeError("infra driver.health.check must be a function");
  }
  if (declared.has("state")) assertTransactionalStatePort(driver.state);
  if (declared.has("scheduler")) assertSchedulerPort(driver.scheduler);
  if (declared.has("telemetry")) assertTelemetryPort(driver.telemetry);
  for (const [capability, methods] of Object.entries(REQUIRED_METHODS)) {
    if (!declared.has(capability)) continue;
    assertInfraPlainObject(`infra driver.${capability}`, driver[capability]);
    for (const method of methods) {
      if (typeof driver[capability][method] !== "function") {
        throw new TypeError(`infra driver.${capability}.${method} must be a function`);
      }
    }
  }
  return driver;
}

export function requireInfraCapabilities(driver, ...capabilities) {
  return assertInfraDriver(driver, { required: capabilities.flat() });
}
