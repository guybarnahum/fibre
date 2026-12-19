// Role in Fibre: What every Thread knows of what it is (data/world/thread-nature.json):
// an artificial person born in Fibre, living its own continuing life, met by
// humans through insidefibre.com. True of every Thread and the same for all, in
// its own words, the way a person knows they are human. Facts only, never
// conduct: how a Thread meets a question about itself stays its own.
import threadNatureData from "#data/world/thread-nature.json" with { type: "json" };

function normalizeNature(data) {
  if (data?.schema !== "fibre-thread-nature-v1" || !Number.isSafeInteger(data.version) || data.version < 1) {
    throw new TypeError("thread nature data has an unknown schema or version");
  }
  if (!Array.isArray(data.facts) || data.facts.length < 1
    || data.facts.some((fact) => typeof fact !== "string" || fact.trim() === "")) {
    throw new TypeError("thread nature data must hold at least one non-empty fact");
  }
  return Object.freeze(data.facts.map((fact) => fact.trim()));
}

export const THREAD_NATURE = normalizeNature(threadNatureData);
export const THREAD_NATURE_VERSION = threadNatureData.version;
