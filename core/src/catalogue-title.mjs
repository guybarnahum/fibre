// Role in Fibre: Shared bibliographic title cleanup stripping leaked MARC 245 subfield delimiters.

// Strip raw MARC 245 subfield delimiters (e.g. ": $b ", "; $b ", "/ $c ") that
// leak through library catalogue titles without touching currency or "$Libra".
export function cleanCatalogueTitle(value) {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return null;
  return raw
    .replace(/\s*([:;])\s*\$[a-z]\s+/gu, "$1 ")
    .replace(/\s*\/\s*\$[a-z]\s+/gu, " — ")
    .replace(/\s+\$[a-z]\s+/gu, " ")
    .replace(/\s{2,}/gu, " ")
    .trim();
}
