// Role in Fibre: Fibre Identity Authority (FIN/FID) module for fid photo source policy (fidPhotoSourceMatchesCanonicalReference).
// Issues, verifies, and manages cryptographic civil identity credentials.
export function fidPhotoSourceMatchesCanonicalReference(source, canonicalReferenceObjectRef) {
  if (typeof canonicalReferenceObjectRef !== "string" || canonicalReferenceObjectRef === "") return false;
  if (!source || source.canonicalVisualReferenceRef !== canonicalReferenceObjectRef) return false;
  return Array.isArray(source.sourceReferences)
    && source.sourceReferences.includes(canonicalReferenceObjectRef);
}
