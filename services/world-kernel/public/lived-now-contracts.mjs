export { normalizeCurrentSituation } from "../src/lived-now.mjs";
export {
  normalizeLifeRelation,
  normalizePlaceEpisode,
  situatedLifeRecordIsCurrent,
} from "../src/situated-life-domain.mjs";
export { placeEpisodeRevisionRef } from "../src/situated-life-evidence.mjs";
// The Body's own words (ADR-0052): one rendering for every life that is felt,
// read by Genesis childhood (ADR-0053) as by the World's present.
export { feltForOthers, feltSocialBody, feltTowardPeople } from "../src/interoceptive-cognition.mjs";
// The social Body (ADR-0036, ADR-0037): how a person is regarded, bonded,
// missed and met again, read by Genesis childhood over its own lived record.
export { bondOf, longingOf, regardOf, reunionJoy } from "../src/social-body.mjs";
