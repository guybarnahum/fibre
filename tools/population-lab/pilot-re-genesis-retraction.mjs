// Role in Fibre: Population Lab entry point for append-only pilot re-genesis
// retraction (ADR-0053 §5). Delegates to World Kernel's canonical module so
// local lab rehearsals and the live operator re-genesis route share one path.
export {
  PILOT_RE_GENESIS_REASON,
  RETRACTABLE_IDENTITY_DOMAINS,
  activeBodySnapshot,
  inspectRetractableThreadState,
  retractThreadForPilotReGenesis,
} from "#services/world-kernel/src/thread-re-genesis-retraction.mjs";
