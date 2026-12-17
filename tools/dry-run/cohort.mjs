// Role in Fibre: Universal dry-run cohort loader and shared simulation utilities.
// Provides one reusable, zero-hardcoding path for every $0 mechanism dry run:
//   - With `--snapshot <world.sqlite>`: loads real living Threads and their
//     expressed urge loci directly from any Fibre World snapshot.
//   - Offline / in CI tests: synthesizes a deterministic cohort of generic
//     Threads (`Thread-01`..`Thread-NN`) directly from Fibre's canonical birth
//     generator (`selectedUrgesForBirth` in `core/src/inherited-urges.mjs`).
// Live Threads belong in the Fibre World, never hardcoded in Git.
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  lateExpressedPositions,
  lateExpressedUrges,
  selectedUrgesForBirth,
  URGE_FAMILIES,
  URGE_FAMILY_BY_NAME,
} from "#core/src/inherited-urges.mjs";
import { THREAD_SPECIES_PROFILE } from "#core/src/intrinsic-regulation.mjs";

const sha256 = (value) => `sha256:${createHash("sha256").update(value).digest("hex")}`;

function freezeLocus(entry) {
  return Object.freeze({
    family: entry.family,
    kind: entry.kind,
    orientation: entry.orientation,
    positions: Object.freeze({ ...(entry.positions ?? {}) }),
  });
}

function buildMember({ id, name, genomeDigest, urgeProjection, city = null, resting = false }) {
  const normalized = Object.freeze(urgeProjection.map(freezeLocus));
  const loci = Object.freeze(Object.fromEntries(normalized.map((entry) => [entry.family, entry])));
  return Object.freeze({
    id,
    name,
    genomeDigest,
    city,
    resting,
    urgeProjection: normalized,
    loci,
  });
}

// Synthesize `count` generic Threads from Fibre's canonical urge birth library.
// Deterministic for a given `(count, seed)`; zero real Thread names or digests.
export function syntheticCohort({ count = 12, seed = "fibre-dry-run-cohort" } = {}) {
  if (!Number.isSafeInteger(count) || count < 1 || count > 256) {
    throw new TypeError("syntheticCohort count must be an integer between 1 and 256");
  }
  const width = Math.max(2, String(count).length);
  const members = [];
  for (let i = 0; i < count; i += 1) {
    const ordinal = String(i + 1).padStart(width, "0");
    const id = `sim_thread_${ordinal}`;
    const name = `Thread-${ordinal}`;
    const requestId = `${seed}:${ordinal}`;
    const birth = selectedUrgesForBirth(requestId);
    const variantIds = birth.originMaterial.variantIds;
    const urgeProjection = URGE_FAMILIES.map((family, index) => {
      const variant = family.variants.find((item) => item.variantId === variantIds[index]);
      return {
        family: family.family,
        kind: family.kind,
        orientation: variant.orientation,
        positions: variant.positions,
      };
    });
    const genomeDigest = sha256(`fibre-synthetic-cohort:${requestId}:${variantIds.join(",")}`);
    members.push(buildMember({ id, name, genomeDigest, urgeProjection }));
  }
  return Object.freeze(members);
}

// Load real living Threads from any Fibre World SQLite snapshot (read-only).
// Backfills any late-expressed urge families/positions deterministically from
// each Thread's own genome digest so older snapshots work seamlessly.
export function snapshotCohort(snapshotPath, { city = null, onlyAwake = false, limit = null } = {}) {
  if (typeof snapshotPath !== "string" || snapshotPath.trim() === "") {
    throw new TypeError("snapshotCohort requires a snapshot SQLite path");
  }
  const db = new DatabaseSync(snapshotPath, { readOnly: true });
  try {
    const tables = new Set(
      db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name),
    );
    if (!tables.has("threads")) {
      throw new Error(`snapshot ${snapshotPath} does not contain a threads table`);
    }
    const hasGenomes = tables.has("symbolic_genomes");
    const hasRest = tables.has("thread_life_rest");
    const sql = `
      SELECT t.thread_id AS threadId,
             t.status AS status,
             t.state_json AS stateJson
             ${hasGenomes ? ", g.genome_digest AS genomeDigest" : ", NULL AS genomeDigest"}
             ${hasRest ? ", r.rested_at AS restedAt" : ", NULL AS restedAt"}
      FROM threads t
      ${hasGenomes ? "LEFT JOIN symbolic_genomes g ON g.owner_kind = 'thread' AND g.owner_id = t.thread_id" : ""}
      ${hasRest ? "LEFT JOIN thread_life_rest r ON r.thread_id = t.thread_id" : ""}
      WHERE t.status NOT IN ('genesis_candidate', 'retired')
      ORDER BY t.created_at ASC, t.thread_id ASC
    `;
    const rows = db.prepare(sql).all();
    const members = [];
    const cityNeedle = typeof city === "string" && city.trim() !== "" ? city.trim().toLowerCase() : null;
    for (const row of rows) {
      const resting = row.restedAt !== null && row.restedAt !== undefined;
      if (onlyAwake && resting) continue;
      const state = JSON.parse(row.stateJson);
      const threadCity = state.identity?.birthPlace?.city ?? state.identity?.birthCity ?? null;
      if (cityNeedle !== null && !String(threadCity ?? "").toLowerCase().includes(cityNeedle)) continue;
      const genomeDigest = typeof row.genomeDigest === "string" && /^sha256:[0-9a-f]{64}$/u.test(row.genomeDigest)
        ? row.genomeDigest
        : sha256(`fibre-snapshot-thread:${row.threadId}`);
      const existing = Array.isArray(state.genome?.urgeProjection) ? state.genome.urgeProjection : [];
      const addedPositions = new Map(
        lateExpressedPositions({ urgeProjection: existing }).map((item) => [item.family, item.positions]),
      );
      const mergedExisting = existing.map((locus) => {
        const extra = addedPositions.get(locus.family);
        return extra ? { ...locus, positions: { ...(locus.positions ?? {}), ...extra } } : locus;
      });
      const late = lateExpressedUrges({ urgeProjection: mergedExisting, genomeDigest }).map((item) => ({
        family: item.family,
        kind: item.kind,
        orientation: item.orientation,
        positions: item.positions,
      }));
      const fullName = state.identity?.name ?? state.identity?.displayName ?? row.threadId;
      members.push(buildMember({
        id: row.threadId,
        name: fullName,
        genomeDigest,
        city: threadCity,
        resting,
        urgeProjection: [...mergedExisting, ...late],
      }));
      if (Number.isSafeInteger(limit) && limit > 0 && members.length >= limit) break;
    }
    return Object.freeze(members);
  } finally {
    db.close();
  }
}

export function parseFlagString(argv, flag, fallback = null) {
  if (!Array.isArray(argv)) return fallback;
  const idx = argv.indexOf(flag);
  return idx >= 0 && typeof argv[idx + 1] === "string" ? argv[idx + 1] : fallback;
}

export function parseFlagNumber(argv, flag, fallback) {
  const raw = parseFlagString(argv, flag, null);
  if (raw === null) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

// Unified entry point for all dry runs: reads `--snapshot <world.sqlite>` when
// supplied, otherwise synthesizes a deterministic generic cohort of `count` Threads.
export function loadDryRunCohort({
  argv = [],
  snapshotPath = null,
  count = 12,
  seed = "fibre-dry-run-cohort",
  city = null,
  onlyAwake = false,
  limit = null,
} = {}) {
  const resolvedSnapshot = snapshotPath ?? parseFlagString(argv, "--snapshot", null);
  const resolvedCity = city ?? parseFlagString(argv, "--city", null);
  const resolvedAwake = onlyAwake || (Array.isArray(argv) && argv.includes("--awake"));
  const resolvedLimit = limit ?? parseFlagNumber(argv, "--limit", null);
  if (resolvedSnapshot) {
    const threads = snapshotCohort(resolvedSnapshot, {
      city: resolvedCity,
      onlyAwake: resolvedAwake,
      limit: resolvedLimit,
    });
    return Object.freeze({ source: "snapshot", snapshotPath: resolvedSnapshot, threads });
  }
  const resolvedCount = parseFlagNumber(argv, "--count", count);
  const resolvedSeed = parseFlagString(argv, "--seed", seed);
  return Object.freeze({
    source: "synthetic",
    snapshotPath: null,
    threads: syntheticCohort({ count: resolvedCount, seed: resolvedSeed }),
  });
}

// Deterministic `lateExpressedUrges`-identical draw for a proposed (pre-ADR) urge family.
export function deriveProposedLocus(genomeDigest, familyName, variants) {
  const hash = createHash("sha256").update(`fibre-urge-expression:${genomeDigest}:${familyName}`).digest("hex");
  return variants[Number.parseInt(hash.slice(0, 12), 16) % variants.length];
}

// Read one axis of a cohort member's expressed locus (for Body-level persistence
// and Spearman gene-correlation diagnostics in offline dry runs).
export function locusAxis(member, family, axis, fallback = 0) {
  const locus = member?.loci?.[family];
  const map = locus?.positions;
  if (!map || typeof map !== "object") return fallback;
  const value = map[axis];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function locusOrientation(member, family, fallback = "undirected") {
  return member?.loci?.[family]?.orientation ?? fallback;
}

export function locusTuple(member, family, axes = ["gain", "feltThreshold", "persistence"]) {
  return Object.freeze([
    locusOrientation(member, family),
    ...axes.map((axis) => locusAxis(member, family, axis, 0)),
  ]);
}

// Build an `urgeProjection` subset for `evaluateIntrinsicRegulation`.
export function projectionFor(member, families, { neutral = false } = {}) {
  return families.map((family) => {
    const spec = URGE_FAMILY_BY_NAME.get(family);
    const locus = member?.loci?.[family];
    const kind = locus?.kind ?? spec?.kind ?? "directional";
    if (neutral) {
      const zeroPositions = Object.fromEntries(
        Object.keys(locus?.positions ?? { gain: 0, feltThreshold: 0, persistence: 0 }).map((k) => [k, 0]),
      );
      return {
        family,
        kind,
        orientation: kind === "triggered" ? "all" : "undirected",
        positions: zeroPositions,
      };
    }
    return {
      family,
      kind,
      orientation: locus?.orientation ?? "undirected",
      positions: { ...(locus?.positions ?? {}) },
    };
  });
}

// Deterministic PRNG shared across dry runs.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Exact Spearman rank correlation (with mid-rank tie handling).
export function spearmanRho(xs, ys) {
  const n = xs.length;
  if (n < 3 || n !== ys.length) return 0;
  const rank = (arr) => {
    const indexed = arr.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const out = new Array(n);
    for (let i = 0; i < n;) {
      let j = i;
      while (j + 1 < n && indexed[j + 1].v === indexed[i].v) j += 1;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k += 1) out[indexed[k].i] = avg;
      i = j + 1;
    }
    return out;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const mean = (n + 1) / 2;
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = rx[i] - mean;
    const dy = ry[i] - mean;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  return dx2 === 0 || dy2 === 0 ? 0 : num / Math.sqrt(dx2 * dy2);
}

// Softmax draw over `{ optionKey: utility }` map.
export function softmaxChoice(utilities, temperature, random) {
  const entries = Object.entries(utilities);
  const maxU = Math.max(...entries.map(([, u]) => u));
  const weights = entries.map(([k, u]) => [k, Math.exp((u - maxU) / temperature)]);
  const total = weights.reduce((s, [, w]) => s + w, 0);
  let r = random() * total;
  for (const [k, w] of weights) {
    r -= w;
    if (r <= 0) return k;
  }
  return weights[weights.length - 1][0];
}

// Canonical `feltUrges` threshold check for simplified offline stand-in dry runs.
export function feltPressure(pressure, gainPosition, thresholdPosition = 0) {
  const gain = 2 ** gainPosition;
  const threshold = Math.min(
    THREAD_SPECIES_PROFILE.speciesFeltThresholdCeiling,
    THREAD_SPECIES_PROFILE.speciesFeltThreshold * 2 ** (-THREAD_SPECIES_PROFILE.speciesFeltThresholdOctaves * thresholdPosition),
  );
  const scaled = pressure * gain;
  return scaled >= threshold ? scaled : 0;
}
