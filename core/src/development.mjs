// Role in Fibre: the Body changing with what it lives (Living Loop design
// §4.11, ADR-0052). A felt ledger keeps, for each lived moment, the drives
// that clearly moved the Body; development reads the ledger back as how far
// each urge family's felt threshold and persistence have moved from what was
// inherited (and how strongly it is felt). The genome is never edited: the regulation core applies these
// offsets on top of the inherited positions (intrinsic-regulation.mjs), and
// with organism-policy plasticity 0 nothing changes.
//
// Key invariants (for humans & AI):
//   - Rows come only from a regulation frame (movingDrives, the same measure
//     as felt intensity): what moved the Body, never a model's judgment.
//   - Only what was lived or recalled is kept; an imagined frame never
//     shapes the Body (design R9).
//   - Species rules, bounded: what moves a family strongly, pressed or
//     satisfied, sensitizes it (felt sooner and more strongly, held longer:
//     a hurt that cut deep makes the next one cut deeper; a joy that lit it
//     up grows the appetite for it); frequent mild pressure with nothing
//     strong dulls it (habituation, the exposure effect). Mild joys change
//     nothing yet: dulling of joys (reward adaptation) is a later phase, and
//     the dry run showed it draining every child's curiosity, since what is
//     new is mostly a mild lift.
//   - Two timescales: a fast part fades with plasticityHalfLifeDays; a slow,
//     consolidated part, larger the younger the Body was when it lived the
//     moment (sensitive periods), keeps a childhood (design D3).
//   - Rebuildable: offsets are a pure function of the ledger, the moment and
//     the birth date.
import { movingDrives } from "./felt-intensity.mjs";

const DAY_MS = 86_400_000;
const YEAR_MS = 365.2425 * DAY_MS;
const round = (value) => Math.round(value * 1000) / 1000 || 0; // never -0 (m1-gate-5)
const strengthOf = (item) => Math.max(item.pressure ?? 0, item.attained ? (item.progressError ?? 0) : 0);

// Species constants, tuned by the development dry run (tools/dry-run/development.mjs).
export const DEVELOPMENT_SPECIES = Object.freeze({
  // A drive is kept when it moved the Body at least this much; at most a few per moment.
  ledgerFloor: 0.2,
  ledgerPerMoment: 3,
  // A move above the pivot sensitizes, below it dulls.
  pivot: 0.45,
  // How much ledger weight brings an offset most of the way to its bound: a
  // few strongly moving moments are formative (development dry run, Dec 22:
  // at 3, 28 childhood episodes left every family within a tenth of its bound).
  scale: 1.5,
  // The largest offset, in inherited position units, at plasticity 1.
  margin: 0.5,
  // A recalled moment shapes the Body less than a lived one.
  recalledWeight: 0.5,
  // The consolidated part fades over years, not months.
  slowHalfLifeDays: 3650,
  // Share of a moment that consolidates: all of it up to childAge, falling to
  // adultShare by adultAge (sensitive periods).
  childAge: 12,
  adultAge: 25,
  adultShare: 0.1,
  // Measured against what can be: wariness toward a person never passes half
  // (intrinsic-regulation: 0.5 x (1 - trust)^2), so a betrayal (trust near
  // 0.1) is a strong move for it, not a mild one that dulls it (Gemini's
  // E-slice audit, Dec 29: every child's trust dulled).
  ceiling: Object.freeze({ trust: 0.5 }),
  // A moment kept against the Body it met: only what it moved further than
  // the Body already was, or turned (pressed to eased, or back).
  rise: 0.05,
});
const CHANNELS = new Set(["lived", "recalled"]);

// The drives that clearly moved the Body in one moment, as ledger rows.
// The same drive, as the Body was before this moment.
const sameDrive = (item, frame) => (frame?.drives ?? []).find((other) => other.family === item.family && other.targetRef === item.targetRef) ?? null;
// Moved by this moment: new, turned, or risen past where the Body already was.
const movedBy = (item, before) => {
  const was = sameDrive(item, before);
  return was === null || Boolean(was.attained) !== Boolean(item.attained) || strengthOf(item) >= strengthOf(was) + DEVELOPMENT_SPECIES.rise;
};
// Strength on the family's own scale.
const scaled = (item) => strengthOf(item) / (DEVELOPMENT_SPECIES.ceiling[item.family] ?? 1);

// before: the Body just before this moment, when known; then only what the
// moment itself moved is kept, never what it carried in from earlier ones.
export function feltLedgerRows(frame, { at, channel = "lived", sourceRef, concerned = new Set(), before = null } = {}) {
  if (!CHANNELS.has(channel)) throw new TypeError(`a felt ledger row is lived or recalled, never ${channel}`);
  if (typeof at !== "string" || !Number.isFinite(Date.parse(at))) throw new TypeError("a felt ledger row needs at");
  if (typeof sourceRef !== "string" || sourceRef.length === 0) throw new TypeError("a felt ledger row needs a sourceRef");
  // The pull to tell someone is the echo of another family's lift, already
  // kept as that family's row (development dry run, Dec 22: as social rows it
  // moved every child's sociability by how many good moments it had).
  return movingDrives(frame, { concerned })
    .filter((item) => item.targetRef !== "self:share")
    // The ordinary guard toward someone not yet known is the Body at rest;
    // only wariness of someone who hurt it is a moment that teaches it.
    .filter((item) => item.family !== "trust" || (item.hurt ?? 0) > 0)
    .filter((item) => before === null || movedBy(item, before))
    .filter((item) => scaled(item) >= DEVELOPMENT_SPECIES.ledgerFloor)
    .sort((a, b) => scaled(b) - scaled(a))
    .slice(0, DEVELOPMENT_SPECIES.ledgerPerMoment)
    .map((item) => Object.freeze({
      at, family: item.family, triggerKind: item.triggerKind ?? item.inheritedDirection ?? null,
      targetKind: String(item.targetRef ?? "").split(":")[0] || null,
      valence: item.attained ? "satisfied" : "pressed", strength: round(Math.min(1, scaled(item))), channel, sourceRef,
    }));
}

// How much of a moment lived at this age consolidates.
export function consolidatedShare(ageYears) {
  const s = DEVELOPMENT_SPECIES;
  if (!Number.isFinite(ageYears) || ageYears <= s.childAge) return 1;
  if (ageYears >= s.adultAge) return s.adultShare;
  return round(1 - (1 - s.adultShare) * ((ageYears - s.childAge) / (s.adultAge - s.childAge)));
}

// Per urge family, how far its gain, felt threshold and persistence have
// moved, in inherited position units (positive: felt more strongly, sooner,
// and held longer). One signed measure moves all three together.
export function developmentFrom({ ledger = [], at, birthDate = null, policy }) {
  const plasticity = policy?.plasticity ?? 0;
  if (plasticity <= 0) return Object.freeze({});
  const s = DEVELOPMENT_SPECIES;
  const now = Date.parse(at);
  const born = birthDate === null ? null : Date.parse(`${String(birthDate).slice(0, 10)}T12:00:00Z`);
  const fastHalfLife = policy.plasticityHalfLifeDays;
  const net = new Map();
  for (const row of ledger) {
    const when = Date.parse(row.at);
    if (!Number.isFinite(when) || when > now || !CHANNELS.has(row.channel)) continue;
    const days = (now - when) / DAY_MS;
    const share = born === null ? s.adultShare : consolidatedShare((when - born) / YEAR_MS);
    const weight = share * 2 ** (-days / s.slowHalfLifeDays) + (1 - share) * 2 ** (-days / fastHalfLife);
    const lived = row.channel === "recalled" ? s.recalledWeight : 1;
    const move = row.valence === "satisfied" ? Math.max(0, row.strength - s.pivot) : row.strength - s.pivot;
    if (move === 0) continue;
    net.set(row.family, (net.get(row.family) ?? 0) + move * weight * lived);
  }
  const bound = plasticity * s.margin;
  return Object.freeze(Object.fromEntries([...net].map(([family, value]) => {
    const offset = round(bound * Math.tanh(value / s.scale));
    return [family, Object.freeze({ gain: offset, feltThreshold: offset, persistence: offset })];
  }).filter(([, offset]) => offset.feltThreshold !== 0)));
}
