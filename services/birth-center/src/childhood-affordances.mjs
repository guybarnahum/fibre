// Role in Fibre: what is around a child (ADR-0053): the particular pursuits
// its world makes available: a pigeon loft next door, a chess club at school,
// an uncle's krar, a madrasa, an athletics coach at Jan Meda. Circumstances,
// never passions: Fibre draws a different set for each childhood from its
// household's class and faith; which one a child tries is weighted by its
// inherited leanings, and whether it comes back is the Body's answer to how
// it went (core `pursuitPull`). Nothing here reaches a model but the
// affordance's words.
import { canonicalJson, sha256 } from "./genesis-development-contracts.mjs";

const unit = (seed) => parseInt(sha256(seed).slice(0, 12), 16) / 2 ** 48;

// tags: what an affordance asks of a child, which the leanings weigh.
// classes: who can reach it (omitted: anyone). faith: only in that faith.
const A = (what, tags, { classes = null, faith = null } = {}) => Object.freeze({ what, tags: Object.freeze(tags), classes, faith });
export const CHILDHOOD_AFFORDANCES = Object.freeze([
  A("an athletics coach who trains children at dawn on the Jan Meda grounds", ["moving", "competing"]),
  A("a volleyball net strung between two poles behind the kebele office", ["moving", "social", "competing"]),
  A("a table-tennis table in a youth centre", ["moving", "competing"]),
  A("a basketball court at a nearby school", ["moving", "social", "competing"], { classes: ["lower middle", "middle", "comfortable"] }),
  A("a bicycle-repair stall at the corner where boys and girls hang around", ["making", "moving"]),
  A("a neighbour who races and keeps pigeons on the roof", ["nature", "caring"]),
  A("a beekeeper relative with hives at the edge of the city", ["nature", "making"]),
  A("chickens and a goat kept in the compound", ["nature", "caring"]),
  A("a stretch of eucalyptus on the hill where birds and insects can be watched", ["nature", "mind"]),
  A("a carpenter's workshop two doors down", ["making"]),
  A("a weaver's loom in a relative's house", ["making", "sound"]),
  A("a tailor's shop where offcuts are given away", ["making"]),
  A("an aunt who embroiders dresses for weddings", ["making", "caring"]),
  A("a basket-weaving grandmother", ["making", "caring"]),
  A("a radio and electronics repairer at the market", ["making", "mind"]),
  A("an uncle who plays the krar at gatherings", ["sound", "social"]),
  A("a masinko player who busks near the bus station", ["sound"]),
  A("a kebero drum at the church or a wedding band's drum", ["sound", "social"]),
  A("a church school teaching zema chant and Ge'ez", ["sound", "faith", "mind"], { faith: "Ethiopian Orthodox" }),
  A("a madrasa teaching Qur'an recitation", ["sound", "faith", "mind"], { faith: "Muslim" }),
  A("a gospel youth choir and band at the church", ["sound", "faith", "social"], { faith: "Protestant (P'ente)" }),
  A("a Catholic mission school with a brass band", ["sound", "mind"], { faith: "Catholic" }),
  A("a piano teacher at a music school", ["sound", "mind"], { classes: ["middle", "comfortable"] }),
  A("an old man who teaches qene poetry", ["mind", "sound"]),
  A("a school chess club with a cracked board", ["mind", "competing"]),
  A("gebeta played with pebbles by old men in the shade", ["mind", "social", "competing"]),
  A("a stack of second-hand comics at a kiosk", ["mind", "screen"]),
  A("a library corner with picture atlases", ["mind"]),
  A("a cousin with a telescope", ["mind", "nature"], { classes: ["middle", "comfortable"] }),
  A("a video house showing Bollywood and kung-fu films", ["screen", "social"]),
  A("a café television showing the English league on Saturdays", ["screen", "social", "competing"]),
  A("radio dramas on a set in the kitchen", ["screen", "sound"]),
  A("a neighbour's satellite dish with nature documentaries", ["screen", "nature"], { classes: ["lower middle", "middle", "comfortable"] }),
  A("a photography studio on the main road", ["making", "screen"]),
  A("an internet café with cheap hours after school", ["screen", "mind"]),
  A("a hairdresser's salon run by an aunt", ["making", "social", "caring"]),
  A("an injera bakery run by a neighbour", ["making", "caring"]),
  A("a coffee-roasting corner at a relative's shop", ["making", "social"]),
  A("a mother's or grandmother's kitchen garden", ["nature", "making", "caring"]),
  A("a youth theatre group at the community hall", ["social", "sound", "competing"]),
  A("an eskista dance group for festivals", ["moving", "sound", "social"]),
  A("a gugs (wrestling) circle at festival time", ["moving", "competing"]),
  A("a kite-making craze among the neighbourhood children", ["making", "moving", "social"]),
  A("a football team of the street with a real ball", ["moving", "social", "competing"]),
  A("a mechanic's garage where a cousin works", ["making", "mind"]),
  A("a calligraphy teacher for Amharic fidel", ["making", "mind"]),
  A("a scout troop", ["moving", "social", "nature"]),
  A("an athletics club for long-distance runners", ["moving", "competing"]),
  A("a swimming pool at a hotel the family can sometimes use", ["moving"], { classes: ["middle", "comfortable"] }),
  A("a computer at home or at a parent's office", ["screen", "mind"], { classes: ["middle", "comfortable"] }),
]);

// What leaning weighs which tag (gains −1..1 from core `inheritedLeanings`).
const TAG_LEANING = Object.freeze({
  social: ["social_contact", 0.6], sound: ["social_contact", 0.3], competing: ["standing", 0.6], moving: ["presence", 0.5],
  making: ["mastery_itch", 0.6], mind: ["exploration", 0.6], nature: ["exploration", 0.4], screen: ["exploration", 0.3],
  caring: ["attachment_proximity", 0.6], faith: ["attachment_proximity", 0.3],
});

// The particular pursuits around one childhood: ten, by seed, that its class
// and faith can reach.
export function localAffordancesFor({ threadId, seed, strata, count = 10 }) {
  const reachable = CHILDHOOD_AFFORDANCES.filter((a) => (!a.classes || a.classes.includes(strata.class)) && (!a.faith || a.faith === strata.faith));
  return Object.freeze(reachable.map((a) => ({ a, key: unit(`${seed}:around:${threadId}:${a.what}`) })).sort((x, y) => x.key - y.key)
    .slice(0, count).map(({ a }) => a));
}

// Which affordance a child tries, by its leanings (outside cognition,
// witnessed by seed), among those around it that it has not tried.
export function affordanceTried({ around, leanings, tried = [], seed }) {
  const open = around.filter((a) => !tried.includes(a.what));
  if (open.length === 0) return null;
  const weight = (a) => Math.max(0.3, 1 + a.tags.reduce((sum, tag) => {
    const [family, size] = TAG_LEANING[tag] ?? [null, 0];
    return sum + (leanings[family] ?? 0) * size;
  }, 0));
  return open.map((a) => ({ a, key: unit(`${seed}:try:${a.what}`) ** (1 / weight(a)) })).sort((x, y) => y.key - x.key)[0].a;
}

export const affordancesDigest = () => `sha256:${sha256(canonicalJson(CHILDHOOD_AFFORDANCES))}`;
