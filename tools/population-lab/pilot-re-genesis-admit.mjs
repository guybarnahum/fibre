// Role in Fibre: Population Lab entry point for v4 Childhood Admission (ADR-0053).
// Delegates to World Kernel's provider-neutral admission module so local lab
// rehearsals and the live operator re-genesis route share one path.
export {
  admitChildhoodV4Candidate,
  planChildhoodV4Admission,
} from "#services/world-kernel/src/thread-re-genesis-admit.mjs";
