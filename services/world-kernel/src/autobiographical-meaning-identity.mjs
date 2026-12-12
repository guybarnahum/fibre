// Role in Fibre: World Kernel Thread identity module for autobiographical meaning identity (autobiographicalMeaningId).
// Owns durable identity assertions, provenance, and civil registration records.
import {
  assertId,
  canonicalJson,
  sha256,
} from "./persistence-common.mjs";

export function autobiographicalMeaningId(memoryRef) {
  assertId("meaning memoryRef", memoryRef);
  return `mean_${sha256(canonicalJson({ memoryRef }))}`;
}
