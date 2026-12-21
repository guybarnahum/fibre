// Role in Fibre: what a Body inherited in one urge family (its locus), read
// in one place for every life (the World's present and a childhood lived at
// Genesis, ADR-0053): the orientation, and the persistence that sets, for
// trust, how fast it forgives, for attachment, how long longing lasts, for
// standing, how long a sting holds; and the self-regard and stubbornness its
// standing is held with. Nothing when inherited differences are switched off.
//
// Gains and felt thresholds are never read here: what is felt, and how
// strongly, is the regulation core's alone (core/test/body-regulation-single-path.test.mjs).
export function inheritedLocus({ urgeProjection = null, family, organismPolicy }) {
  if (!organismPolicy || organismPolicy.inheritedSpread === 0) return null;
  const gene = (urgeProjection ?? []).find((item) => item.family === family) ?? null;
  return gene === null ? null : { orientation: gene.orientation,
    persistence: (gene.positions?.persistence ?? 0) * organismPolicy.inheritedSpread,
    selfRegard: (gene.positions?.selfRegard ?? 0) * organismPolicy.inheritedSpread,
    stubbornness: (gene.positions?.stubbornness ?? 0) * organismPolicy.inheritedSpread };
}
