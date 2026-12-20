// Role in Fibre: Public barrel exports for the standalone Work Market service (fibre-work-v1).
export {
  BUYER_VERDICTS,
  WORK_DECISIONS,
  WorkMarketStore,
  normalizeWorkOffer,
  openWorkMarketStore,
} from "./work-market-store.mjs";
export {
  createWorkMarketClient,
  createWorkMarketHandler,
} from "./work-market-api.mjs";
export {
  buildWorkerCv,
  rankBidsByVerifiableCv,
  verifyWorkCvDigest,
} from "./work-cv.mjs";
