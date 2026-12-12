// Role in Fibre: Barrel exports for Fibre physical genome, ancestry, and
// phenotype rendering projection primitives.
export {normalizeAncestry, inheritedAncestry} from "./ancestry.mjs";
export {phenotypeFromPhysicalGenome} from "./phenotype.mjs";
export {sampleFamilyAncestry} from "./population-ancestry.mjs";
export {PHYSICAL_GENOME_VERSION,createPhysicalGenome,recombinePhysicalGenomes,expressPhysicalGenome,physicalGenomeLoci} from "./physical-genome.mjs";
export {sampleFounderPhysicalGenome} from "./founder-genome.mjs";
export {resolveBirthPhysicalInheritance} from "./birth-inheritance.mjs";
export {physicalPhenotypeRenderingProjection} from "./rendering-projection.mjs";

export {createReferencePopulationModel,referencePopulationBaseCalibration,referencePopulationIds,referencePopulationPrior,referencePopulationVariation} from "./reference-populations.mjs";
