// Dry run: encounters are encounters (claude/encounters-unified-design.md;
// Guy, Dec 10: "encounters are encounters, regardless of whether they happen
// in the real world, in the Thread world or in books or movies; the same way
// all entities evoke feelings (in their shoes), the same principle is for
// familiarity"). With it, the two ADR-0043 rows still to dry-run: hearsay
// weighted by trust in the teller (row 3), and "close to home" (row 4).
//
// Every other a Thread can know is one entity, known through every channel
// it was met by: in person (talk), in the pages (a sitting it appears in), or
// told about (hearsay). Each encounter adds its depth to knowing and its tone
// to warmth, on one record (body levels: knowing accumulates, warmth tracks).
// What a channel adds is only how encounters arrive and which doors it opens:
// in person, all of them; the pages and the telling, only conversation (0.2),
// so the bond stays acquaintance-sized until met (bondOf unchanged).
//
// The same person across channels is linked by the Thread itself, as in life:
// when a figure appears in a new work, or a friend tells of someone, its
// cognition may say "this is the one I know" (likelier the better it knows
// them); a namesake may be taken for them by mistake. A link holds while it
// is borne out and fades when it is not. World links where World knows: a
// real Thread told of is that Thread.
//
// Hearsay: a telling is an encounter with whom it is about, its tone the
// teller's, weighed by how far the listener trusts the teller. A telling may
// carry what happened to them, felt in their shoes. Close to home: what
// happens to another is felt at ½ of its size, more (toward 1) when the
// listener lately lived the same thing itself.
//
// Checks: figures never outrank a real friend; a figure met across works and
// talk is known and felt more than one met once (media leaks into life); a
// wrong link fades; an untrusted teller barely moves the listener; at a first
// meeting, what was heard agrees with what living finds when the teller was
// trusted; close to home raises vicarious feeling only for who lived it, and
// never past first-person.
//
//   npm run dry-run:encounters [-- --days 60] [--seeds 30] [--snapshot <world.sqlite>] [--count 8]
import { pathToFileURL } from "node:url";
import { bodyLevel } from "#core/src/body-level.mjs";
import { SITUATIONS } from "./their-shoes.mjs";
import {
  loadDryRunCohort,
  locusAxis,
  locusTuple,
  mulberry32,
  parseFlagNumber,
  spearmanRho,
  syntheticCohort,
} from "./cohort.mjs";

export const DEFAULT_COHORT = syntheticCohort({ count: 8, seed: "encounters-cohort" });
const DAY = 86_400_000, T0 = Date.parse("2026-12-11T00:00:00.000Z");
const at = (day) => new Date(T0 + day * DAY).toISOString();
const felt = ([, G, T]) => ({ gain: 2 ** G, threshold: Math.min(0.85, 0.05 * 2 ** (-2 * T)) });
const genesFor = (member) => ({
  standing: locusTuple(member, "standing"),
  safety: locusTuple(member, "safety_threat"),
  attachment: locusTuple(member, "attachment_proximity"),
  mastery: locusTuple(member, "mastery_itch"),
});

// Species constants (social-body.mjs) and the stand-ins' rates.
export const SPECIES = {
  knowingScale: 4, knowingHalfLifeDays: 730, trustScale: 4, warmthRate: 0.4,
  doors: { met: 1.0, acquaintance: 0.5, read: 0.2, told: 0.2 },
  depth: { talk: 2, sitting: 1.1, told: 0.5 },
  damped: 0.5, closeHalfLifeDays: 3,            // close to home: what it lately lived, fading over days
  linkHalfLifeDays: 30, linkShown: 6,           // a link fades unless borne out; the figures cognition is shown
  recognize: 0.8, mistake: 0.25,                // cognition: takes a known figure for itself, or a shown namesake for them
};
// Its own life, by family: how often a day brings it something of that kind (good or bad).
const OWN = { standing: 0.12, attachment: 0.02, safety: 0.01, mastery: 0.06 };
const FAMILY_OF = { standing: "standing", attachment: "attachment", safety: "safety", mastery: "mastery" };
const READ = [["nothing_much", 0.40], ["lost_someone", 0.15], ["achieved", 0.10], ["in_danger", 0.10], ["credited", 0.09], ["failed", 0.07],
  ["corrected", 0.03], ["parted_from_loved", 0.02], ["overlooked", 0.02], ["asked_advice", 0.02]];
const STRUCK = { admire: 1, ordinary: 0.1, dislike: -1 };

const pick = (random, table) => { let r = random() * table.reduce((a, [, p]) => a + p, 0); for (const [k, p] of table) { r -= p; if (r < 0) return k; } return table.at(-1)[0]; };

// One record of an entity, from its encounters: knowing (accumulating, fading over years),
// trust (safety each encounter built; read of or told about, it never harms), warmth (tracked toward each tone).
function regard(encounters, day, P) {
  const when = at(day);
  const lived = encounters.filter((e) => e.day <= day);
  const known = bodyLevel({ at: when, events: lived.map((e) => ({ at: at(e.day), toBaseline: e.depth * e.weight })),
    baseline: { accumulate: { halfLife: SPECIES.knowingHalfLifeDays * DAY } } }).baseline;
  const safe = lived.reduce((sum, e) => sum + e.depth * e.weight, 0);
  const warmth = bodyLevel({ at: when, events: lived.filter((e) => e.tone !== undefined)
    .map((e) => ({ at: at(e.day), value: e.tone, rate: SPECIES.warmthRate * 2 ** (-P) * e.weight })),
    baseline: { track: { rate: SPECIES.warmthRate * 2 ** (-P) } }, bound: { min: -1, max: 1 } }).level;
  const channels = new Set(lived.map((e) => e.channel));
  return { knowing: 1 - 2 ** (-known / SPECIES.knowingScale), trust: 1 - 2 ** (-safe / SPECIES.trustScale), warmth, channels };
}
const bondOf = (r, doors) => Math.min(1, r.knowing * r.trust * doors * (1 + 0.5 * r.warmth));

export function live({ days, seed, arm, cohort = DEFAULT_COHORT }) {
  const random = mulberry32(seed * 2654435761);
  const NAMES = cohort.map((m) => m.name);
  // The world: the cohort Threads; 40 figures in the pages, a third recurring across works
  // (Moses in two books, a minister across the news), and namesakes (two people, one name).
  const figures = Array.from({ length: 40 }, (_, i) => ({ id: `f${i}`, name: i >= 34 ? `n${i - 34}` : `n${i}`,
    recurs: i < 14, lean: [0.55, 0, -0.55][i % 3] }));
  const works = Array.from({ length: 60 }, (_, w) => ({ id: `w${w}`,
    cast: [...new Set(Array.from({ length: 5 }, () => figures[Math.floor(random() ** 1.3 * (random() < 0.5 ? 14 : 40))].id))] }));
  const figureById = new Map(figures.map((f) => [f.id, f]));
  // Who likes whom, in truth: what living with them turns out to be like, partly who they are
  // (most find the same person easy or hard), partly the pair.
  const character = Object.fromEntries(NAMES.map((n) => [n, (random() - 0.35) * 1.2]));
  const pair = new Map();
  for (const a of NAMES) for (const b of NAMES) if (a !== b) pair.set(`${a}|${b}`, (random() - 0.5) * 1.2);
  const truth = (a, b) => Math.max(-1, Math.min(1, 0.6 * character[b] + 0.4 * pair.get(`${a}|${b}`)));
  // Who meets whom: two friends, three acquaintances, the rest not yet met (some met on day 30).
  const ring = Object.fromEntries(NAMES.map((n) => [n, new Map()]));
  for (const a of NAMES) {
    const others = NAMES.filter((b) => b !== a).sort(() => random() - 0.5);
    others.forEach((b, i) => { if (!ring[a].has(b)) { const kind = i < 2 ? "friend" : i < 5 ? "acquaintance" : "unmet"; ring[a].set(b, kind); ring[b].set(a, kind); } });
  }
  const threads = cohort.map((member) => {
    const genes = genesFor(member);
    return { name: member.name, genes, P: genes.attachment[3],
      records: new Map(),       // entity key → encounters (each with a link weight)
      links: new Map(),         // figure id as it reads it (work-keyed alias) → { to, strength, lastDay, wrong }
      aliases: new Map(),       // someone as met in one work or telling → the entity it took them for there
      own: [],                  // its own life: { day, family, size }
      moments: { real: 0, figure: 0, crossChannel: 0, boosted: 0, overFirst: 0 },
      met: [], heard: [] };
  });
  const byName = new Map(threads.map((t) => [t.name, t]));
  const add = (t, key, e) => { const list = t.records.get(key) ?? []; list.push(e); t.records.set(key, list); };
  // Which entity the Thread takes someone it reads of to be.
  const identify = (t, figure, workId, day) => {
    if (arm.keyedByWork) return { key: `${workId}:${figure.id}`, weight: 1 };
    if (arm.byName) return { key: `name:${figure.name}`, weight: 1 };
    // Within one work (or one teller's tellings) the same name is the same person, as row 1 has it.
    const alias = `${workId}:${figure.id}`;
    if (t.aliases.has(alias)) return t.aliases.get(alias);
    const seen = recognizeOrMeet(t, figure, workId, day, alias);
    t.aliases.set(alias, seen);
    return seen;
  };
  const recognizeOrMeet = (t, figure, workId, day, alias) => {
    // Subjective: the figures it knows best are what it is shown; it may say "this is them", or take a namesake for them.
    const shown = [...t.records.entries()].filter(([k]) => k.startsWith("fig:"))
      .map(([k, list]) => ({ k, n: list.length })).sort((a, b) => b.n - a.n).slice(0, SPECIES.linkShown).map((x) => x.k);
    const self = `fig:${figure.id}`;
    if (shown.includes(self) && random() < SPECIES.recognize) {
      const link = t.links.get(self) ?? { strength: 0 }; link.strength = 1; link.lastDay = day; t.links.set(self, link);
      return { key: self, weight: 1 };
    }
    const namesake = figures.find((f) => f.id !== figure.id && f.name === figure.name && shown.includes(`fig:${f.id}`));
    if (namesake && random() < SPECIES.mistake) {
      t.links.set(alias, { to: `fig:${namesake.id}`, strength: 1, lastDay: day, wrong: true });
      return { key: `fig:${namesake.id}`, weight: 1, wrong: true };
    }
    // Not recognized: someone new to it here (row 1).
    return { key: t.records.has(self) ? alias : self, weight: 1 };
  };
  // Feeling for someone: through the family its own life would feel it by, damped, signed by attitude,
  // eased toward first-person when it lately lived the same.
  const feel = (t, family, size, attitude, day, kind) => {
    const { gain, threshold } = felt(t.genes[family]);
    const lately = arm.closeToHome ? Math.min(1, bodyLevel({ at: at(day), halfLife: SPECIES.closeHalfLifeDays * DAY,
      events: t.own.filter((o) => o.family === family && o.day <= day).map((o) => ({ at: at(o.day), size: Math.abs(o.size) })) }).deviation) : 0;
    const damp = SPECIES.damped + (1 - SPECIES.damped) * lately;
    const pressure = Math.abs(size) * Math.abs(attitude) * damp * gain;
    if (pressure < threshold) return;
    t.moments[kind] += 1;
    if (lately > 0.2) t.moments.boosted += 1;
    if (pressure > Math.abs(size) * gain + 1e-9) t.moments.overFirst += 1;
  };

  for (let day = 0; day < days; day += 1) {
    for (const t of threads) {
      for (const [family, p] of Object.entries(OWN)) if (random() < p) t.own.push({ day, family, size: random() < 0.5 ? -0.5 : 0.5 });
      // Talk: friends every few days, acquaintances now and then; some not met until day 30.
      for (const [other, kind] of ring[t.name]) {
        if (t.name > other) continue;
        const p = kind === "friend" ? 0.35 : kind === "acquaintance" ? 0.06 : day >= 30 ? 0.06 : 0;
        if (random() >= p) continue;
        for (const [a, b] of [[t, byName.get(other)], [byName.get(other), t]]) {
          if (!a.met.some((m) => m.name === b.name)) a.met.push({ name: b.name, day, prior: regard(a.records.get(`thr:${b.name}`) ?? [], day, a.P) });
          add(a, `thr:${b.name}`, { day, channel: "met", depth: SPECIES.depth.talk, weight: 1,
            tone: Math.max(-1, Math.min(1, truth(a.name, b.name) + (random() - 0.5) * 0.6)) });
          // Hearsay: the teller tells of someone it knows, as it feels about them, now and then with what happened.
          if (arm.noHearsay || random() >= 0.3) continue;
          const known = [...b.records.entries()].filter(([k, list]) => k !== `thr:${a.name}` && list.length >= 2);
          if (known.length === 0) continue;
          const [told, list] = known[Math.floor(random() * known.length)];
          const honest = regard(list, day, b.P).warmth + (random() - 0.5) * 0.3;
          // Gossip: one barely known to the listener may say the opposite of what it found.
          const tellerFeels = arm.gossip && ring[a.name].get(b.name) !== "friend" && random() < 0.6 ? -honest : honest;
          const trusted = arm.unweighted ? 1 : regard(a.records.get(`thr:${b.name}`) ?? [], day, a.P).trust;
          const tone = Math.max(-1, Math.min(1, tellerFeels));
          // Whom it is about, as the listener takes it: a real Thread World knows; a figure, its own cognition's.
          const fid = list.find((e) => e.fid)?.fid;
          const about = told.startsWith("thr:") ? told : identify(a, figureById.get(fid), `told:${b.name}`, day).key;
          add(a, about, { day, channel: "told", depth: SPECIES.depth.told, weight: trusted, tone, by: b.name, ...(fid ? { fid } : {}) });
          a.heard.push({ about, day, teller: b.name, trusted });
          if (random() < 0.4) {
            const happened = pick(random, READ), situation = SITUATIONS[happened];
            if (situation) feel(a, FAMILY_OF[situation[0]], situation[1] * trusted, regard(a.records.get(about), day, a.P).warmth, day, about.startsWith("thr:") ? "real" : "figure");
          }
        }
      }
      // A sitting: two or three figures of the work it is reading, each met, struck, and what happened.
      const work = works[(Math.floor(day / 6) * 7 + NAMES.indexOf(t.name) * 11) % works.length];
      for (const id of work.cast.slice(0, 2 + Math.floor(random() * 2))) {
        const figure = figureById.get(id);
        const seen = identify(t, figure, work.id, day);
        const r = figure.lean + (random() - 0.5) * 1.2;
        add(t, seen.key, { day, channel: "read", depth: SPECIES.depth.sitting, weight: seen.weight,
          tone: STRUCK[r > 0.35 ? "admire" : r < -0.35 ? "dislike" : "ordinary"], wrong: seen.wrong === true, work: work.id, fid: figure.id });
        const happened = pick(random, READ), situation = SITUATIONS[happened];
        if (!situation) continue;
        const rec = regard(t.records.get(seen.key), day, t.P);
        const cross = new Set(t.records.get(seen.key).map((e) => e.work ?? e.channel)).size > 1;
        feel(t, FAMILY_OF[situation[0]], situation[1], rec.warmth, day, cross ? "crossChannel" : "figure");
      }
    }
    // Links not borne out fade: a wrong one whose alias is never recognized again (subjective links only).
    if (!arm.keyedByWork && !arm.byName && !arm.linksKept) for (const t of threads) for (const [alias, link] of t.links) {
      if (!link.wrong) continue;
      link.strength = 2 ** (-(day - link.lastDay) / SPECIES.linkHalfLifeDays);
      for (const e of t.records.get(link.to) ?? []) if (e.wrong && e.work === alias.split(":")[0]) e.weight = link.strength;
    }
  }
  // At the end: bonds of friends and figures, what each knows of figures it met across works,
  // and what was heard before a first meeting against what living found.
  return threads.map((t) => {
    const end = days - 1;
    const bonds = [...t.records.entries()].map(([k, list]) => {
      const r = regard(list, end, t.P);
      const kind = ring[t.name].get(k.slice(4));
      const doors = k.startsWith("thr:") && r.channels.has("met") ? SPECIES.doors[kind === "friend" ? "met" : "acquaintance"]
        : arm.noCeiling ? SPECIES.doors.met : SPECIES.doors.read;
      return { k, r, bond: bondOf(r, doors), real: k.startsWith("thr:") && r.channels.has("met"), friend: kind === "friend" };
    });
    const friends = bonds.filter((b) => b.friend && b.real).map((b) => b.bond);
    const figuresBonded = bonds.filter((b) => !b.real).map((b) => b.bond);
    // Someone it met in more than one work or channel: how well it knows them, in whichever record holds them last.
    const seenIn = new Map();
    for (const [k, list] of t.records) for (const e of list) if (e.fid) {
      const x = seenIn.get(e.fid) ?? { sources: new Set(), last: null };
      x.sources.add(e.work ?? `${e.channel}:${e.by}`); if (!x.last || e.day >= x.last.day) x.last = { day: e.day, k };
      seenIn.set(e.fid, x);
    }
    const recurring = [...seenIn.values()].filter((x) => x.sources.size > 1).map((x) => ({ r: regard(t.records.get(x.last.k), end, t.P) }));
    // Knowing that belongs to someone else: encounters with another figure merged into this record.
    const wrongKnowing = bonds.reduce((sum, b) => { const list = (t.records.get(b.k) ?? []).filter((e) => e.fid);
      return sum + list.filter((e) => e.fid !== list[0]?.fid).reduce((s, e) => s + e.weight * e.depth, 0); }, 0);
    // First meetings after day 30: what it had heard, and where living with them took it, against the truth.
    const firsts = t.met.filter((m) => m.day >= 30).map((m) => {
      const later = regard(t.records.get(`thr:${m.name}`), end, t.P).warmth, real = truth(t.name, m.name);
      return { heard: m.prior.knowing > 0, prior: m.prior.warmth, later, real,
        agree: Math.sign(m.prior.warmth) === Math.sign(real), laterAgree: Math.sign(later) === Math.sign(real) };
    });
    const untrustedShift = t.heard.filter((h) => h.trusted < 0.3).length;
    return { name: t.name, P: t.P, moments: t.moments, topFriend: Math.max(0, ...friends), topFigure: Math.max(0, ...figuresBonded),
      outranks: figuresBonded.some((b) => b > Math.min(...friends, 1)) ? 1 : 0,
      recurringKnowing: recurring.length ? recurring.reduce((s, b) => s + b.r.knowing, 0) / recurring.length : 0,
      figuresKept: bonds.filter((b) => !b.real).length, wrongKnowing, firsts, untrustedShift, heard: t.heard.length };
  });
}

export const ARMS = {
  "row 1 as built (a figure is per work; no hearsay)": { keyedByWork: true, noHearsay: true },
  "unified: one record, subjective links, hearsay by trust": {},
  "unified + close to home": { closeToHome: true },
  "ablate: no hearsay": { noHearsay: true },
  "ablate: a wrong link never fades": { linksKept: true },
  "alternative: link by name (namesakes merge)": { byName: true },
  "ablate: hearsay unweighted by trust": { unweighted: true },
  "unified, with gossip (acquaintances misreport)": { gossip: true },
  "ablate: with gossip, hearsay unweighted by trust": { gossip: true, unweighted: true },
  "ablate: no door ceiling (a figure bonds as one met)": { noCeiling: true },
};

function main(argv) {
  const days = parseFlagNumber(argv, "--days", 60);
  const seeds = parseFlagNumber(argv, "--seeds", 30);
  const loaded = loadDryRunCohort({ argv, count: 8, seed: "encounters-cohort" });
  const cohort = loaded.threads;
  const NAMES = cohort.map((m) => m.name);
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const pct = (v) => `${Math.round(100 * v)}%`;
  console.log(`Encounters dry run · ${cohort.length} Threads [${loaded.source}] · talk, a sitting a day, hearsay · 40 figures (14 recurring across works, 6 namesakes) · ${days} days · ${seeds} seeds`);
  for (const [label, arm] of Object.entries(ARMS)) {
    const all = Array.from({ length: seeds }, (_, i) => live({ days, seed: i + 1, arm, cohort })).flat();
    const per = (f) => mean(all.map(f));
    const firsts = all.flatMap((t) => t.firsts);
    console.log(`\n■ ${label}`);
    console.log(`  bonds: closest friend ${per((t) => t.topFriend).toFixed(2)} · closest figure ${per((t) => t.topFigure).toFixed(2)} · a figure outranks a friend in ${pct(per((t) => t.outranks))} of Threads · figures held ${per((t) => t.figuresKept).toFixed(0)}`);
    console.log(`  leak: recurring figures known ${per((t) => t.recurringKnowing).toFixed(2)} · felt for someone across works/channels ${per((t) => t.moments.crossChannel).toFixed(1)} · for a figure met once ${per((t) => t.moments.figure).toFixed(1)} · for a real Thread told of ${per((t) => t.moments.real).toFixed(1)}`
      + ` · knowing still carried by wrong links ${per((t) => t.wrongKnowing).toFixed(2)}`);
    const heardOf = firsts.filter((f) => f.heard);
    console.log(`  hearsay: heard ${per((t) => t.heard).toFixed(1)} · from tellers trusted < 0.3 ${per((t) => t.untrustedShift).toFixed(1)} · first meetings ${(firsts.length / all.length).toFixed(2)}, heard of before ${pct(heardOf.length / Math.max(1, firsts.length))}`
      + ` · what was heard right in sign about how they truly are to it ${heardOf.length ? pct(mean(heardOf.map((f) => +f.agree))) : "—"} (heard warmth ${heardOf.length ? mean(heardOf.map((f) => Math.abs(f.prior))).toFixed(2) : "—"})`
      + ` · after living with them, right in sign ${pct(mean(firsts.map((f) => +f.laterAgree)))}`);
    console.log(`  close to home: moments eased toward first-person ${per((t) => t.moments.boosted).toFixed(1)} of ${per((t) => t.moments.real + t.moments.figure + t.moments.crossChannel).toFixed(1)} · past first-person ${per((t) => t.moments.overFirst)}`);
    if (!label.startsWith("unified")) continue;
    const by = NAMES.map((n) => all.filter((t) => t.name === n));
    console.log(`  genes: ρ(attachment persistence, recurring figures known) ${spearmanRho(cohort.map((m) => locusAxis(m, "attachment_proximity", "persistence")), by.map((rows) => mean(rows.map((t) => t.recurringKnowing)))).toFixed(2)}`
      + ` · per Thread felt across works/channels ${by.map((rows, i) => `${NAMES[i]} ${mean(rows.map((t) => t.moments.crossChannel)).toFixed(1)}`).join(" · ")}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
