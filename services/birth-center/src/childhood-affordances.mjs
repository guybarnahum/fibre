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

// A cohort is drawn as a neighbourhood is (gap 3, Dec 25: in a lab of eight,
// four households had a "retired municipal labourer", two a sign painter, and
// radios and atlases everywhere): what earlier childhoods of this cohort were
// already dealt comes after what none was, so a thing repeats only once the
// rest has gone round. `dealt` counts what this cohort has had so far.
function deal(items, { seed, label, threadId, dealt, count, keyOf }) {
  return items.map((item) => ({ item, key: (dealt?.get(keyOf(item)) ?? 0) + unit(`${seed}:${label}:${threadId}:${keyOf(item)}`) }))
    .sort((x, y) => x.key - y.key).slice(0, count).map(({ item }) => item);
}

// The particular pursuits around one childhood: ten, by seed, that its class
// and faith can reach.
export function localAffordancesFor({ threadId, seed, strata, count = 10, dealt = null }) {
  const reachable = CHILDHOOD_AFFORDANCES.filter((a) => (!a.classes || a.classes.includes(strata.class)) && (!a.faith || a.faith === strata.faith));
  return Object.freeze(deal(reachable, { seed, label: "around", threadId, dealt, count, keyOf: (a) => a.what }));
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
export function householdPastimesFor({ threadId, seed, strata, count = 6, dealt = null }) {
  const reachable = HOUSEHOLD_PASTIMES.filter((p) => (!p.classes || p.classes.includes(strata.class)) && (!p.faith || p.faith === strata.faith));
  return Object.freeze(deal(reachable, { seed, label: "pastime", threadId, dealt, count, keyOf: (p) => p.what }).map((p) => p.what));
}

// What the other grown-ups of a household do for a living (not the parents,
// whose work the strata fix): drawn from the trades of a city at about the
// household's level, each given to at most one member.
const W = (what, classes) => Object.freeze({ what, classes });
const ALL = ["poor", "working", "lower middle", "middle", "comfortable"];
export const HOUSEHOLD_WORK = Object.freeze([
  W("shoe shiner", ["poor"]), W("porter at the bus station", ["poor"]), W("lottery-ticket seller", ["poor", "working"]),
  W("night guard at a warehouse", ["poor", "working"]), W("domestic worker", ["poor", "working"]), W("street vendor of roasted corn", ["poor"]),
  W("charcoal seller", ["poor"]), W("injera baker for a restaurant", ["poor", "working"]), W("laundry worker", ["poor"]),
  W("bajaj driver", ["poor", "working"]), W("cobbler", ["poor", "working"]), W("waiter at a café", ["poor", "working", "lower middle"]),
  W("butcher", ["working"]), W("barber", ["working"]), W("mobile-phone repairer", ["working", "lower middle"]),
  W("metalworker making gates and window grilles", ["working"]), W("house painter", ["working"]), W("plumber", ["working", "lower middle"]),
  W("baker", ["working"]), W("kiosk keeper", ["working", "lower middle"]), W("cook at a school canteen", ["working"]),
  W("seamstress", ["working", "lower middle"]), W("traffic police officer", ["lower middle"]), W("bank teller", ["lower middle", "middle"]),
  W("kindergarten teacher", ["lower middle"]), W("supermarket cashier", ["lower middle"]), W("photographer at a studio", ["working", "lower middle"]),
  W("driver for an NGO", ["lower middle"]), W("health extension worker", ["lower middle"]), W("lab technician at a clinic", ["lower middle", "middle"]),
  W("hotel receptionist", ["lower middle", "middle"]), W("software developer", ["middle", "comfortable"]), W("architect", ["middle", "comfortable"]),
  W("airline ground staff", ["middle"]), W("journalist at a radio station", ["middle"]), W("veterinarian", ["middle"]),
  W("coffee exporter", ["comfortable"]), W("lawyer", ["middle", "comfortable"]), W("dentist", ["comfortable"]),
  W("hairdresser", ALL.slice(0, 3)), W("tailor", ALL.slice(0, 3)), W("weaver", ["poor", "working"]), W("carpenter", ["poor", "working"]),
  W("construction worker", ["poor", "working"]), W("market trader in grain", ["working", "lower middle"]), W("minibus conductor", ["poor", "working"]),
]);
export function householdWorkFor({ threadId, seed, strata, count = 6, dealt = null }) {
  const reachable = HOUSEHOLD_WORK.filter((w) => w.classes.includes(strata.class));
  return Object.freeze(deal(reachable, { seed, label: "work", threadId, dealt, count, keyOf: (w) => w.what }).map((w) => w.what));
}

export const affordancesDigest = () => `sha256:${sha256(canonicalJson(CHILDHOOD_AFFORDANCES))}`;
