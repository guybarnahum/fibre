// Role in Fibre: $0 peer teaching & closeness credit dry run (ADR-0041 W3 / G4.1 + G4.2).
// Tests the deferred follow-up to `learnedFromTelling` before wiring teaching credit
// into `social-body.mjs`:
//   genes (8 living staging Threads' real Dec 12 loci: exploration, social_contact,
//   attachment_proximity, trust, standing) -> reading & `learnedFromTelling` ->
//   `bodyLevel` novelty/warmth/knowing -> core `evaluateIntrinsicRegulation`
//   (`self:share`, `exploration`, `attachment_proximity`, `standing`, `trust`) ->
//   whom to approach, whether to tell, multi-hop knowledge chains (`book -> A -> B -> C`),
//   and whether genuine favourites emerge without warm-talk inflation or echo-chamber lock-in.
//
//   npm run dry-run:peer-teaching [-- --days 60] [--seeds 30]
import { pathToFileURL } from "node:url";
import { bodyLevel, DAY_MS, HOUR_MS, inheritedHalfLife } from "#core/src/body-level.mjs";
import { evaluateIntrinsicRegulation } from "#core/src/intrinsic-regulation.mjs";
import { DEFAULT_ORGANISM_POLICY, normalizeOrganismPolicy } from "#core/src/organism-policy.mjs";
import { bondOf } from "#services/world-kernel/src/social-body.mjs";
import { spearmanRho } from "./economic-work.mjs";

// Real expressed loci for the 8 living staging Threads (Dec 12 snapshot,
// world-staging-2026-12-12T02-17-24.856Z.sqlite): [orientation, G, T, P].
export const LIVING_TEACHING_GENES = Object.freeze({
  Kadir: Object.freeze({
    exploration: Object.freeze(["people", -0.92, 0.77, -0.71]),
    social_contact: Object.freeze(["familiar_person", 0.12, -0.10, 0.00]),
    attachment_proximity: Object.freeze(["shared_presence", -0.55, -0.18, 0.31]),
    trust: Object.freeze(["reliability", -0.30, 0.18, 0.27]),
    standing: Object.freeze(["deference", -0.45, 0.22, -0.60]),
  }),
  Hassan: Object.freeze({
    exploration: Object.freeze(["people", 0.97, 0.43, -0.93]),
    social_contact: Object.freeze(["ambient_company", 0.94, -0.77, 0.12]),
    attachment_proximity: Object.freeze(["familiar_person", -0.14, -0.69, -0.55]),
    trust: Object.freeze(["warmth", -0.30, 0.18, 0.27]),
    standing: Object.freeze(["deference", 0.95, 0.48, -0.25]),
  }),
  Nathan: Object.freeze({
    exploration: Object.freeze(["places", 0.87, 0.12, 0.38]),
    social_contact: Object.freeze(["familiar_person", 0.12, -0.10, 0.00]),
    attachment_proximity: Object.freeze(["reciprocal_contact", -0.94, 0.33, -0.21]),
    trust: Object.freeze(["warmth", -0.86, 0.64, -0.35]),
    standing: Object.freeze(["deference", -0.45, 0.22, -0.60]),
  }),
  Mikias: Object.freeze({
    exploration: Object.freeze(["people", -0.92, 0.77, -0.71]),
    social_contact: Object.freeze(["closeness", -0.14, -0.57, 0.67]),
    attachment_proximity: Object.freeze(["caregiver", 0.42, -0.97, 0.95]),
    trust: Object.freeze(["reciprocity", 0.44, 0.90, -0.15]),
    standing: Object.freeze(["deference", -0.86, -0.70, 0.88]),
  }),
  Surafel: Object.freeze({
    exploration: Object.freeze(["places", -0.23, -0.23, 0.98]),
    social_contact: Object.freeze(["closeness", 0.30, -0.94, -0.90]),
    attachment_proximity: Object.freeze(["shared_presence", -0.55, -0.18, 0.31]),
    trust: Object.freeze(["warmth", -0.30, 0.18, 0.27]),
    standing: Object.freeze(["belonging", 0.45, -0.33, -0.70]),
  }),
  Kaleb: Object.freeze({
    exploration: Object.freeze(["places", 0.06, 0.66, 0.43]),
    social_contact: Object.freeze(["familiar_person", -0.49, 0.19, -0.32]),
    attachment_proximity: Object.freeze(["familiar_person", -0.14, -0.69, -0.55]),
    trust: Object.freeze(["reliability", -0.30, 0.18, 0.27]),
    standing: Object.freeze(["recognition", 0.88, -0.40, 0.30]),
  }),
  Habiba: Object.freeze({
    exploration: Object.freeze(["ideas", -0.23, -0.23, 0.98]),
    social_contact: Object.freeze(["closeness", -0.14, -0.57, 0.67]),
    attachment_proximity: Object.freeze(["reciprocal_contact", -0.94, 0.33, -0.21]),
    trust: Object.freeze(["familiarity", 0.58, -0.70, -0.52]),
    standing: Object.freeze(["deference", 0.95, 0.48, -0.25]),
  }),
  Bontu: Object.freeze({
    exploration: Object.freeze(["people", 0.97, 0.43, -0.93]),
    social_contact: Object.freeze(["ambient_company", 0.35, 0.26, -0.19]),
    attachment_proximity: Object.freeze(["shared_presence", 0.70, 0.98, -0.19]),
    trust: Object.freeze(["reciprocity", 0.44, 0.90, -0.15]),
    standing: Object.freeze(["belonging", -0.70, -0.10, 0.62]),
  }),
});

const NAMES = Object.freeze(Object.keys(LIVING_TEACHING_GENES));
const FAMILIES = Object.freeze([
  "exploration",
  "social_contact",
  "attachment_proximity",
  "trust",
  "standing",
]);

const POLICY = normalizeOrganismPolicy({
  ...DEFAULT_ORGANISM_POLICY,
  enabledFamilies: [...FAMILIES],
});

// World of 144 distinct subjects across 6 thematic shelves (24 subjects/shelf).
// Each Thread starts with a slight niche lean so peers genuinely know different things.
const SHELVES = Object.freeze(["history", "craft", "literature", "science", "civic", "ecology"]);
const SUBJECTS_PER_SHELF = 24;
const HOME_SHELF = Object.freeze({
  Kadir: 0,
  Hassan: 1,
  Nathan: 2,
  Mikias: 3,
  Surafel: 4,
  Kaleb: 5,
  Habiba: 2,
  Bontu: 4,
});

export const SPECIES = Object.freeze({
  noveltyHalfLifeHours: 12,        // matches knowledge.mjs NOVELTY_HALF_LIFE_HOURS
  warmthHalfLifeDays: 14,          // teaching closeness warmth fades over 2 weeks if unrenewed
  knowingHalfLifeDays: 730,        // matches social-body.mjs KNOWING_HALF_LIFE_DAYS
  knowingScale: 4,
  trustScale: 4,
  contactsPerDay: 2,               // ~2 social chances/Thread/day (talk + message)
  hearerWarmthCredit: 0.36,        // warmth pulse to hearer when teller teaches an unknown subject
  tellerWarmthCredit: 0.24,        // mutual warmth pulse to teller when their teaching lands
  dullCooling: -0.14,              // cooling when an exchange brings nothing_new
  approachTemperature: 0.26,       // softmax temperature for choosing whom to seek out
});

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function genomeProjectionFor(name, { neutral = false } = {}) {
  const genes = LIVING_TEACHING_GENES[name];
  return FAMILIES.map((family) => {
    const [orientation, gain, feltThreshold, persistence] = genes[family];
    return {
      family,
      kind: "directional",
      orientation,
      positions: neutral
        ? { gain: 0, feltThreshold: 0, persistence: 0 }
        : { gain, feltThreshold, persistence },
    };
  });
}

function pruneEvents(events, nowMs, maxAgeMs) {
  const cutoff = nowMs - maxAgeMs;
  while (events.length > 0 && events[0].at < cutoff) events.shift();
}

function evaluateSocialShareBody({ name, neutral, noveltyLevel, unmetHours, peerBonds = [], atIso }) {
  const frame = evaluateIntrinsicRegulation({
    perceptFrame: {
      asOf: atIso,
      exploration: {
        novelty: Math.max(0, Math.min(1, noveltyLevel)),
        unfamiliarPeople: [...peerBonds]
          .sort((a, b) => (b.promise + (1 - b.knowing)) - (a.promise + (1 - a.knowing)))
          .slice(0, 4)
          .map((p) => ({
            personRef: p.peer,
            unfamiliarity: Math.max(0, Math.min(1, 1 - p.knowing)),
            staleness: 0,
            promise: Math.max(0, Math.min(1, p.promise)),
            evidenceRefs: [`teach:peer:${p.peer}`],
          })),
      },
      bonds: [...peerBonds]
        .sort((a, b) => b.longing - a.longing)
        .slice(0, 7)
        .map((p) => ({
          personRef: p.peer,
          present: false,
          bond: Math.max(0, Math.min(1, p.bond)),
          longing: Math.max(0, Math.min(1, p.longing)),
          joy: 0,
          reminded: false,
          evidenceRefs: [`teach:bond:${p.peer}`],
        })),
      contact: { observedUnmetHours: Math.max(0, Math.min(96, unmetHours)), evidenceRefs: ["teach:contact"] },
      evidenceRefs: ["teach:world"],
    },
    urgeProjection: genomeProjectionFor(name, { neutral }),
    organismPolicy: POLICY,
  });
  let explorationHunger = 0;
  let sharePull = 0;
  let connectionPull = 0;
  const bondPullByPeer = new Map();
  const promisePullByPeer = new Map();
  for (const drive of frame.drives ?? []) {
    if (!drive.felt) continue;
    if (drive.family === "exploration" && drive.targetRef === "world:novelty") {
      explorationHunger = drive.pressure;
    } else if (drive.family === "exploration" && drive.targetRef.startsWith("person:")) {
      promisePullByPeer.set(drive.targetRef.slice("person:".length), drive.pressure);
    } else if (drive.family === "attachment_proximity" && drive.targetRef.startsWith("person:")) {
      bondPullByPeer.set(drive.targetRef.slice("person:".length), drive.pressure);
    } else if (drive.family === "social_contact" && drive.targetRef === "self:share") {
      sharePull = drive.pressure;
    } else if (drive.family === "social_contact" && drive.targetRef === "self:connection") {
      connectionPull = drive.pressure;
    }
  }
  return { explorationHunger, sharePull, connectionPull, bondPullByPeer, promisePullByPeer };
}

function softmaxPick(items, scores, temperature, rand) {
  const maxS = Math.max(...scores);
  const weights = scores.map((s) => Math.exp((s - maxS) / temperature));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rand() * total;
  for (let i = 0; i < items.length; i += 1) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

export function simulatePeerTeaching({
  days = 60,
  seeds = 30,
  neutralGenome = false,
  withTeachingCredit = true,
  creditAllTalk = false,
  withWarmthFading = true,
  withMultiHopRelay = true,
} = {}) {
  const aggregate = Object.fromEntries(NAMES.map((name) => [name, {
    bookDiscoveries: 0,
    heardDiscoveries: 0,
    multiHopDiscoveries: 0,
    tellingsDelivered: 0,
    teachingLanded: 0,
    favouriteRuns: 0,
    topShareSum: 0,
    distinctPartnersSum: 0,
    meanWarmthSum: 0,
    maxWarmthSum: 0,
    uniqueSubjectsEndSum: 0,
    h1Heard: 0,
    h2Heard: 0,
  }]));

  const baseEpochMs = Date.UTC(2026, 11, 21, 8, 0, 0);
  const splitDay = Math.floor(days / 2);
  const weeks = days / 7;

  for (let seed = 1; seed <= seeds; seed += 1) {
    const rand = mulberry32(seed * 6151 + 97);

    const state = Object.fromEntries(NAMES.map((name) => {
      const genes = LIVING_TEACHING_GENES[name];
      const pExpl = neutralGenome ? 0 : genes.exploration[3];
      const pAttach = neutralGenome ? 0 : genes.attachment_proximity[3];
      const peers = NAMES.filter((n) => n !== name);
      return [name, {
        known: new Map(), // subjectId -> { learnedAt, hop, sourceKind, sourceRef }
        noveltyEvents: [],
        noveltyHalfLifeMs: inheritedHalfLife(SPECIES.noveltyHalfLifeHours * HOUR_MS, pExpl),
        warmthHalfLifeMs: withWarmthFading
          ? inheritedHalfLife(SPECIES.warmthHalfLifeDays * DAY_MS, pAttach)
          : Infinity,
        lastContactMs: baseEpochMs - 6 * HOUR_MS,
        // Per-peer social state mirroring social-body.mjs
        pairs: Object.fromEntries(peers.map((peer) => [peer, {
          knowingBase: 0.6,
          trustBuilt: 1.2,
          warmthEvents: [],
          approaches: 0,
          taughtMeCount: 0,
        }])),
      }];
    }));

    const pairWarmth = (st, peer, nowMs) => {
      const p = st.pairs[peer];
      if (withWarmthFading) pruneEvents(p.warmthEvents, nowMs, 60 * DAY_MS);
      const level = bodyLevel({
        at: nowMs,
        events: p.warmthEvents,
        halfLife: st.warmthHalfLifeMs,
        combine: "sum",
        bound: { min: -0.6, max: 1.0 },
      }).level;
      return level;
    };

    const pairBond = (st, peer, nowMs) => {
      const p = st.pairs[peer];
      const knowing = 1 - 2 ** (-p.knowingBase / SPECIES.knowingScale);
      const trust = 1 - 2 ** (-p.trustBuilt / SPECIES.trustScale);
      const warmth = pairWarmth(st, peer, nowMs);
      const bond = bondOf({
        regard: { knowing, trust, warmth },
        doors: ["conversation", "contact", "place"],
      });
      return { knowing, trust, warmth, bond };
    };

    for (let day = 0; day < days; day += 1) {
      const dayStartMs = baseEpochMs + day * DAY_MS;

      // 1. Daily reading & discovery (driven by core `exploration` urge).
      for (const name of NAMES) {
        const st = state[name];
        const readMs = dayStartMs + 2 * HOUR_MS;
        const readIso = new Date(readMs).toISOString();
        pruneEvents(st.noveltyEvents, readMs, 7 * DAY_MS);
        const nov = bodyLevel({
          at: readMs,
          events: st.noveltyEvents,
          halfLife: st.noveltyHalfLifeMs,
          bound: { saturate: 1 },
        }).level;
        const body = evaluateSocialShareBody({
          name,
          neutral: neutralGenome,
          noveltyLevel: nov,
          unmetHours: (readMs - st.lastContactMs) / HOUR_MS,
          atIso: readIso,
        });

        // Higher exploration hunger makes picking up a new book likelier.
        const readProb = Math.min(0.95, 0.30 + 0.72 * body.explorationHunger);
        if (rand() < readProb) {
          // 65% own shelf, 35% neighboring shelf -> distinct knowledge pools across cohort.
          const shelfIdx = rand() < 0.65 ? HOME_SHELF[name] : Math.floor(rand() * SHELVES.length);
          const subjId = `${SHELVES[shelfIdx]}:${Math.floor(rand() * SUBJECTS_PER_SHELF)}`;
          if (!st.known.has(subjId)) {
            st.known.set(subjId, { learnedAt: readMs, hop: 0, sourceKind: "book", sourceRef: `book:${subjId}` });
            st.noveltyEvents.push({ at: readMs, size: 1.0 });
            aggregate[name].bookDiscoveries += 1;
          } else {
            st.noveltyEvents.push({ at: readMs, size: 0.15 });
          }
        }
      }

      // 2. Social encounters & messages: choosing whom to approach and whether to share.
      for (let slot = 0; slot < SPECIES.contactsPerDay; slot += 1) {
        const contactMs = dayStartMs + (6 + slot * 5) * HOUR_MS;
        const contactIso = new Date(contactMs).toISOString();
        for (const tellerName of NAMES) {
          const teller = state[tellerName];
          pruneEvents(teller.noveltyEvents, contactMs, 7 * DAY_MS);
          const nov = bodyLevel({
            at: contactMs,
            events: teller.noveltyEvents,
            halfLife: teller.noveltyHalfLifeMs,
            bound: { saturate: 1 },
          }).level;
          const peers = NAMES.filter((n) => n !== tellerName);
          const peerBonds = peers.map((peer) => {
            const { knowing, warmth, bond } = pairBond(teller, peer, contactMs);
            return {
              peer,
              knowing,
              bond,
              longing: Math.min(1, bond * 0.9),
              promise: Math.max(0, warmth),
            };
          });
          const body = evaluateSocialShareBody({
            name: tellerName,
            neutral: neutralGenome,
            noveltyLevel: nov,
            unmetHours: (contactMs - teller.lastContactMs) / HOUR_MS,
            peerBonds,
            atIso: contactIso,
          });

          // Decide whether to initiate contact based on core social_contact drives.
          const initProb = Math.min(0.92, 0.22 + 0.55 * Math.max(body.sharePull, body.connectionPull));
          if (rand() >= initProb) continue;

          // Choose whom to approach via softmax over the core's own felt peer drives
          // (attachment_proximity bond pull + exploration promise pull — zero gene reads outside core).
          const scores = peers.map((peer) => {
            const bondPull = body.bondPullByPeer.get(peer) ?? 0;
            const promisePull = body.promisePullByPeer.get(peer) ?? 0;
            return bondPull * 1.1 + promisePull * 0.45;
          });
          const hearerName = softmaxPick(peers, scores, SPECIES.approachTemperature, rand);
          const hearer = state[hearerName];

          teller.lastContactMs = contactMs;
          hearer.lastContactMs = contactMs;
          teller.pairs[hearerName].approaches += 1;
          teller.pairs[hearerName].knowingBase += 0.45;
          hearer.pairs[tellerName].knowingBase += 0.45;
          teller.pairs[hearerName].trustBuilt += 0.25;
          hearer.pairs[tellerName].trustBuilt += 0.25;

          // Does the teller share something freshly learned? Driven by core `self:share` pressure.
          const recentItems = [...teller.known.entries()]
            .filter(([, meta]) => (contactMs - meta.learnedAt) <= 7 * DAY_MS
              && (withMultiHopRelay || meta.hop === 0))
            .sort((a, b) => b[1].learnedAt - a[1].learnedAt)
            .slice(0, 6);

          const shareProb = recentItems.length === 0
            ? 0
            : Math.min(0.95, 0.12 + 0.85 * body.sharePull);
          const shares = rand() < shareProb;

          let taughtNew = false;
          if (shares) {
            aggregate[tellerName].tellingsDelivered += 1;
            const [subjId, meta] = recentItems[Math.floor(rand() * Math.min(3, recentItems.length))];
            if (!hearer.known.has(subjId)) {
              taughtNew = true;
              const nextHop = meta.hop + 1;
              hearer.known.set(subjId, {
                learnedAt: contactMs,
                hop: nextHop,
                sourceKind: "heard",
                sourceRef: `thread:${tellerName}`,
              });
              hearer.noveltyEvents.push({ at: contactMs, size: 0.85 });
              aggregate[hearerName].heardDiscoveries += 1;
              if (day < splitDay) aggregate[hearerName].h1Heard += 1;
              else aggregate[hearerName].h2Heard += 1;
              if (nextHop >= 2) aggregate[hearerName].multiHopDiscoveries += 1;
              aggregate[tellerName].teachingLanded += 1;
              hearer.pairs[tellerName].taughtMeCount += 1;
            }
          }

          // Closeness credit & dull-talk cooling (the proposed `social-body.mjs` mechanism).
          if (creditAllTalk) {
            // Ablation: ungrounded warm-talk inflation — every interaction credits warmth.
            hearer.pairs[tellerName].warmthEvents.push({ at: contactMs, size: SPECIES.hearerWarmthCredit });
            teller.pairs[hearerName].warmthEvents.push({ at: contactMs, size: SPECIES.tellerWarmthCredit });
          } else if (withTeachingCredit && taughtNew) {
            // Proposed: only genuine new discovery builds teaching closeness & trust.
            hearer.pairs[tellerName].warmthEvents.push({ at: contactMs, size: SPECIES.hearerWarmthCredit });
            hearer.pairs[tellerName].trustBuilt += 0.50;
            teller.pairs[hearerName].warmthEvents.push({ at: contactMs, size: SPECIES.tellerWarmthCredit });
            teller.pairs[hearerName].trustBuilt += 0.30;
          } else if (!taughtNew && rand() < 0.45) {
            // Only truly repetitive `nothing_new` exchanges cool warmth; ordinary pleasant talk stays neutral.
            hearer.pairs[tellerName].warmthEvents.push({ at: contactMs, size: SPECIES.dullCooling });
          }
        }
      }
    }

    const endMs = baseEpochMs + days * DAY_MS;
    for (const name of NAMES) {
      const st = state[name];
      const peers = NAMES.filter((n) => n !== name);
      const counts = peers.map((p) => st.pairs[p].approaches).sort((a, b) => b - a);
      const total = counts.reduce((a, b) => a + b, 0);
      const restMean = counts.slice(1).reduce((a, b) => a + b, 0) / Math.max(1, counts.length - 1);
      // Exact goal:score G4.1 favourite definition: top peer sought >= 2x mean of the rest (min 4 approaches).
      const hasFavourite = counts[0] >= 4 && restMean > 0 && counts[0] >= 2 * restMean;
      if (hasFavourite) aggregate[name].favouriteRuns += 1;
      aggregate[name].topShareSum += total > 0 ? counts[0] / total : 0;
      aggregate[name].distinctPartnersSum += peers.filter((p) => st.pairs[p].approaches >= 2).length;
      const warmths = peers.map((p) => pairWarmth(st, p, endMs));
      aggregate[name].meanWarmthSum += warmths.reduce((a, b) => a + b, 0) / warmths.length;
      aggregate[name].maxWarmthSum += Math.max(...warmths);
      aggregate[name].uniqueSubjectsEndSum += st.known.size;
    }
  }

  const perThread = NAMES.map((name) => {
    const a = aggregate[name];
    const genes = LIVING_TEACHING_GENES[name];
    return {
      name,
      genes: {
        explorationGain: genes.exploration[1],
        socialContactGain: genes.social_contact[1],
        attachmentGain: genes.attachment_proximity[1],
        standingGain: genes.standing[1],
      },
      bookPerWeek: Number((a.bookDiscoveries / (seeds * weeks)).toFixed(2)),
      heardPerWeek: Number((a.heardDiscoveries / (seeds * weeks)).toFixed(2)),
      multiHopPerRun: Number((a.multiHopDiscoveries / seeds).toFixed(1)),
      tellingsPerWeek: Number((a.tellingsDelivered / (seeds * weeks)).toFixed(2)),
      teachingLandedPerRun: Number((a.teachingLanded / seeds).toFixed(1)),
      favouriteRate: a.favouriteRuns / seeds,
      topPeerShare: a.topShareSum / seeds,
      distinctPartners: Number((a.distinctPartnersSum / seeds).toFixed(1)),
      meanWarmth: Number((a.meanWarmthSum / seeds).toFixed(2)),
      maxWarmth: Number((a.maxWarmthSum / seeds).toFixed(2)),
      uniqueSubjectsEnd: Number((a.uniqueSubjectsEndSum / seeds).toFixed(1)),
      h1HeardPerWeek: Number((a.h1Heard / (seeds * (weeks / 2))).toFixed(2)),
      h2HeardPerWeek: Number((a.h2Heard / (seeds * (weeks / 2))).toFixed(2)),
    };
  });

  const mean = (fn) => perThread.reduce((s, t) => s + fn(t), 0) / perThread.length;

  const geneCorrelations = {
    explorationGainToBooks: Number(spearmanRho(
      perThread.map((t) => t.genes.explorationGain),
      perThread.map((t) => t.bookPerWeek),
    ).toFixed(2)),
    socialContactGainToTellings: Number(spearmanRho(
      perThread.map((t) => t.genes.socialContactGain),
      perThread.map((t) => t.tellingsPerWeek),
    ).toFixed(2)),
    attachmentGainToTopPeerShare: Number(spearmanRho(
      perThread.map((t) => t.genes.attachmentGain),
      perThread.map((t) => t.topPeerShare),
    ).toFixed(2)),
  };

  return {
    summary: {
      heardPerThreadWeek: Number(mean((t) => t.heardPerWeek).toFixed(2)),
      multiHopPerThread: Number(mean((t) => t.multiHopPerRun).toFixed(1)),
      uniqueSubjectsEnd: Number(mean((t) => t.uniqueSubjectsEnd).toFixed(1)),
      favouriteThreadShare: mean((t) => t.favouriteRate),
      meanTopPeerShare: mean((t) => t.topPeerShare),
      meanDistinctPartners: Number(mean((t) => t.distinctPartners).toFixed(1)),
      meanPairWarmth: Number(mean((t) => t.meanWarmth).toFixed(2)),
      meanMaxWarmth: Number(mean((t) => t.maxWarmth).toFixed(2)),
      h1HeardPerWeek: Number(mean((t) => t.h1HeardPerWeek).toFixed(2)),
      h2HeardPerWeek: Number(mean((t) => t.h2HeardPerWeek).toFixed(2)),
      geneCorrelations,
    },
    perThread,
  };
}

function pct(v) { return `${(v * 100).toFixed(1)}%`; }

function parseArgs(argv) {
  let days = 60;
  let seeds = 30;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--days" && argv[i + 1]) { days = Number(argv[i + 1]); i += 1; }
    else if (argv[i] === "--seeds" && argv[i + 1]) { seeds = Number(argv[i + 1]); i += 1; }
  }
  return { days, seeds };
}

function main() {
  const { days, seeds } = parseArgs(process.argv.slice(2));
  const arms = [
    ["proposed (living genes + self:share + discovery teaching credit + 14d fade + multi-hop)", simulatePeerTeaching({ days, seeds })],
    ["ablate: no teaching closeness credit (as built today)", simulatePeerTeaching({ days, seeds, withTeachingCredit: false })],
    ["ablate: credit all talk (warm-talk inflation trap)", simulatePeerTeaching({ days, seeds, creditAllTalk: true })],
    ["ablate: no warmth fading (echo-chamber lock-in check)", simulatePeerTeaching({ days, seeds, withWarmthFading: false })],
    ["ablate: neutral species genome (no genetic individuality)", simulatePeerTeaching({ days, seeds, neutralGenome: true })],
    ["ablate: no multi-hop relay (book-only telling)", simulatePeerTeaching({ days, seeds, withMultiHopRelay: false })],
  ];

  console.log(`G4.2 Peer Teaching & Closeness Credit Dry Run · ${days} days · ${seeds} seeds · 8 living Threads\n`);
  for (const [label, res] of arms) {
    const s = res.summary;
    console.log(`■ ${label}`);
    console.log(
      `  heard=${s.heardPerThreadWeek}/wk (multi-hop ${s.multiHopPerThread}/Thread, subjects ${s.uniqueSubjectsEnd}) · `
      + `favourites=${pct(s.favouriteThreadShare)} (top-peer ${pct(s.meanTopPeerShare)}, partners ${s.meanDistinctPartners}/7) · `
      + `warmth mean=${s.meanPairWarmth} max=${s.meanMaxWarmth}`,
    );
  }

  const prop = arms[0][1];
  const rho = prop.summary.geneCorrelations;
  console.log(`\nStability (H1 → H2 heard/Thread-wk): ${prop.summary.h1HeardPerWeek} → ${prop.summary.h2HeardPerWeek}`);
  console.log(
    "Gene → Behavior Spearman Rank Correlations (proposed, n=8):\n"
    + `  exploration.gain → books/wk ρ=${rho.explorationGainToBooks} · `
    + `social_contact.gain → tellings/wk ρ=${rho.socialContactGainToTellings} · `
    + `attachment.gain → top-peer share ρ=${rho.attachmentGainToTopPeerShare}`,
  );

  console.log("\nPer-Thread breakdown (proposed arm):");
  for (const t of prop.perThread) {
    console.log(
      `  ${t.name.padEnd(8)} books=${String(t.bookPerWeek).padStart(4)}/wk · heard=${String(t.heardPerWeek).padStart(4)}/wk (2+hop ${String(t.multiHopPerRun).padStart(4)}) · `
      + `taught=${String(t.teachingLandedPerRun).padStart(4)} · fav=${pct(t.favouriteRate).padStart(5)} (top ${pct(t.topPeerShare).padStart(5)}, ${t.distinctPartners}/7 peers) · `
      + `warmth ${t.meanWarmth}/${t.maxWarmth}`,
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
