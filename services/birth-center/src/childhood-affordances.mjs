// Role in Fibre: what is around a child (ADR-0053): the particular pursuits
// its world makes available: a pigeon loft next door, a chess club at school,
// an uncle's krar, a madrasa, an athletics coach at Jan Meda. Circumstances,
// never passions: Fibre draws a different set for each childhood from its
// household's class and faith. What the child does among them is lived, and
// how each felt is its own Body's (childhood-body.mjs).
import { canonicalJson, sha256 } from "./genesis-development-contracts.mjs";

const unit = (seed) => parseInt(sha256(seed).slice(0, 12), 16) / 2 ** 48;

// classes: who can reach it (omitted: anyone). faith: only in that faith.
const A = (what, { classes = null, faith = null } = {}) => Object.freeze({ what, classes, faith });
export const CHILDHOOD_AFFORDANCES = Object.freeze([
  A("an athletics coach who trains children at dawn on the Jan Meda grounds"),
  A("a volleyball net strung between two poles behind the kebele office"),
  A("a table-tennis table in a youth centre"),
  A("a basketball court at a nearby school", { classes: ["lower middle", "middle", "comfortable"] }),
  A("a bicycle-repair stall at the corner where boys and girls hang around"),
  A("a neighbour who races and keeps pigeons on the roof"),
  A("a beekeeper relative with hives at the edge of the city"),
  A("chickens and a goat kept in the compound"),
  A("a stretch of eucalyptus on the hill where birds and insects can be watched"),
  A("a carpenter's workshop two doors down"),
  A("a weaver's loom in a relative's house"),
  A("a tailor's shop where offcuts are given away"),
  A("an aunt who embroiders dresses for weddings"),
  A("a basket-weaving grandmother"),
  A("a radio and electronics repairer at the market"),
  A("an uncle who plays the krar at gatherings"),
  A("a masinko player who busks near the bus station"),
  A("a kebero drum at the church or a wedding band's drum"),
  A("a church school teaching zema chant and Ge'ez", { faith: "Ethiopian Orthodox" }),
  A("a madrasa teaching Qur'an recitation", { faith: "Muslim" }),
  A("a gospel youth choir and band at the church", { faith: "Protestant (P'ente)" }),
  A("a Catholic mission school with a brass band", { faith: "Catholic" }),
  A("a piano teacher at a music school", { classes: ["middle", "comfortable"] }),
  A("an old man who teaches qene poetry"),
  A("a school chess club with a cracked board"),
  A("gebeta played with pebbles by old men in the shade"),
  A("a stack of second-hand comics at a kiosk"),
  A("a library corner with picture atlases"),
  A("a cousin with a telescope", { classes: ["middle", "comfortable"] }),
  A("a video house showing Bollywood and kung-fu films"),
  A("a café television showing the English league on Saturdays"),
  A("radio dramas on a set in the kitchen"),
  A("a neighbour's satellite dish with nature documentaries", { classes: ["lower middle", "middle", "comfortable"] }),
  A("a photography studio on the main road"),
  A("an internet café with cheap hours after school"),
  A("a hairdresser's salon run by an aunt"),
  A("an injera bakery run by a neighbour"),
  A("a coffee-roasting corner at a relative's shop"),
  A("a mother's or grandmother's kitchen garden"),
  A("a youth theatre group at the community hall"),
  A("an eskista dance group for festivals"),
  A("a gugs (wrestling) circle at festival time"),
  A("a kite-making craze among the neighbourhood children"),
  A("a football team of the street with a real ball"),
  A("a mechanic's garage where a cousin works"),
  A("a calligraphy teacher for Amharic fidel"),
  A("a scout troop"),
  A("an athletics club for long-distance runners"),
  A("a swimming pool at a hotel the family can sometimes use", { classes: ["middle", "comfortable"] }),
  A("a computer at home or at a parent's office", { classes: ["middle", "comfortable"] }),
]);

// The particular pursuits around one childhood: ten, by seed, that its class
// and faith can reach.
export function localAffordancesFor({ threadId, seed, strata, count = 10 }) {
  const reachable = CHILDHOOD_AFFORDANCES.filter((a) => (!a.classes || a.classes.includes(strata.class)) && (!a.faith || a.faith === strata.faith));
  return Object.freeze(reachable.map((a) => ({ a, key: unit(`${seed}:around:${threadId}:${a.what}`) })).sort((x, y) => x.key - y.key)
    .slice(0, count).map(({ a }) => a));
}

// What the grown-ups of a household may do in their spare time: drawn for
// each household by seed from what its class and faith reach, so households
// differ as a city's do (in lab run 4 every father followed football when the
// model chose, Dec 21). The household author gives these to its members.
const P = (what, { classes = null, faith = null } = {}) => Object.freeze({ what, classes, faith });
export const HOUSEHOLD_PASTIMES = Object.freeze([
  P("follows Ethiopian Premier League football on the radio"),
  P("follows the English league at a café on Saturdays"),
  P("follows the long-distance runners and keeps their times"),
  P("keeps and races pigeons on the roof"),
  P("plays the krar in the evenings"),
  P("plays the masinko at family gatherings"),
  P("sings in the church choir", { faith: "Ethiopian Orthodox" }),
  P("leads gospel songs at the fellowship", { faith: "Protestant (P'ente)" }),
  P("recites the Qur'an with a group at the mosque", { faith: "Muslim" }),
  P("writes qene verses for feast days", { faith: "Ethiopian Orthodox" }),
  P("reads the Bible aloud with a study group", { faith: "Protestant (P'ente)" }),
  P("grows coffee plants, rue and herbs in tins"),
  P("keeps chickens in the compound"),
  P("repairs radios and torches for neighbours"),
  P("does carpentry at home: stools, shelves, a door"),
  P("sews and alters clothes for the neighbourhood"),
  P("embroiders dresses for weddings"),
  P("weaves baskets and mesob"),
  P("plays chess at the kebele hall"),
  P("plays gebeta with neighbours in the shade"),
  P("plays cards with friends after work"),
  P("reads the newspaper aloud and argues about it"),
  P("listens to old Ethiopian records and cassettes"),
  P("tells long stories of the countryside"),
  P("cooks for weddings and funerals"),
  P("brews tella for feast days", { faith: "Ethiopian Orthodox" }),
  P("roasts and grinds coffee for the neighbours' ceremony"),
  P("draws and paints shop signs"),
  P("photographs family events with an old camera", { classes: ["lower middle", "middle", "comfortable"] }),
  P("rides a bicycle out of the city on Sundays", { classes: ["lower middle", "middle", "comfortable"] }),
  P("plays table tennis at the youth centre"),
  P("tinkers with a car engine", { classes: ["middle", "comfortable"] }),
  P("reads history books in Amharic"),
  P("knits jumpers for the family"),
  P("volunteers at the mosque on Fridays", { faith: "Muslim" }),
  P("teaches neighbours' children to read"),
]);
export function householdPastimesFor({ threadId, seed, strata, count = 6 }) {
  const reachable = HOUSEHOLD_PASTIMES.filter((p) => (!p.classes || p.classes.includes(strata.class)) && (!p.faith || p.faith === strata.faith));
  return Object.freeze(reachable.map((p) => ({ p, key: unit(`${seed}:pastime:${threadId}:${p.what}`) })).sort((x, y) => x.key - y.key)
    .slice(0, count).map(({ p }) => p.what));
}

export const affordancesDigest = () => `sha256:${sha256(canonicalJson(CHILDHOOD_AFFORDANCES))}`;
