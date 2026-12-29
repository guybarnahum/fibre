// Role in Fibre: what the world has done to this Thread itself, felt by its
// safety locus (exploration-and-caution design, E2). Being threatened, harmed
// or put in danger, as the Thread itself read it, builds a first-hand threat
// that fades with its own persistence (the World measures what is still with
// it, safety-body.mjs). How it eases is the Thread's inheritance: a Body that
// seeks shelter is eased at home as far as it is bonded to who is there; one
// that reaches for help from a known person, by the bond with whoever known is
// near; one that keeps its distance from threat, by being away from where it
// happened. A warm home is a refuge; a cold one is not; nothing here sends a
// Thread anywhere (the Mind feels it and chooses).
//
// Pure and species-level: the gene is read only to know which way this Body
// eases; gain and threshold are applied in feltUrges like any urge.
const round = (value) => Math.round(value * 1e6) / 1e6;
const FAMILY = "safety_threat";
const SPECIES_EASE = "shelter";

// How far where it is now eases the threat, by the way this Body eases.
export function safetyEase(safety, orientation) {
  if (orientation === "help_from_known_person") return safety.helperBond;
  if (orientation === "distance_from_threat") return safety.distance;
  return safety.atHome ? safety.homeBond : 0;
}

// The first-hand safety drive, or none.
export function safetyDrives({ percept, urgeProjection = null, policy = null, drive }) {
  const safety = percept.safety;
  if (safety === null || safety.threat <= 0) return [];
  const gene = (urgeProjection ?? []).find((item) => item.family === FAMILY) ?? null;
  const orientation = gene !== null && policy?.inheritedSpread !== 0 ? gene.orientation : SPECIES_EASE;
  const ease = Math.max(0, Math.min(1, safetyEase(safety, orientation)));
  const pressure = round(safety.threat * (1 - ease));
  return [{ ...drive({ family: FAMILY, targetRef: "self:safety", orientation: "avoid", pressure, urgency: pressure,
    progressError: round(safety.threat * ease), attained: ease > 0, evidenceRefs: safety.evidenceRefs }), easedBy: orientation }];
}
