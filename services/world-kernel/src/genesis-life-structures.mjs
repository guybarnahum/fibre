// Role in Fibre: World Kernel Genesis authority module for the v4 event
// structure pool (ADR-0053): a whole childhood and adult life offered by the
// world, not a script of reasoning tests. Every v2 and v3 structure stays
// available; each structure names the domain of life it opens, and offers
// are stratified across domains, with claim and argument scenes kept to a
// small share. The pool is an instrument property: what a life makes of an
// offer stays the life's own (genesis-rich-life-intellectual-formation §2).
import { createEventStructure, normalizeEventStructure, sampleEventStructures } from "./genesis-history-domain.mjs";
import { GENESIS_EVENT_STRUCTURE_POOL_V3 } from "./genesis-event-structure-pool.mjs";
import { EVENT_STRUCTURE_V2_ACCESS_MODES, EVENT_STRUCTURE_V2_CONTEXT_KINDS } from "./genesis-event-structure-catalog.mjs";
import { canonicalJson, sha256 } from "./persistence-common.mjs";

export const GENESIS_EVENT_STRUCTURE_POOL_V4_VERSION = "genesis-event-structure-pool-v4";
const SOURCE_DERIVATION = "Human-authored portable life affordance (ADR-0053); no source scene, personality, lesson, target profession, or desired adult conclusion retained.";

// The domains of a life a structure opens. `reasoning` holds the claim,
// explanation and disagreement scenes that dominated v3.
export const LIFE_DOMAINS = Object.freeze(["play", "pursuit", "music_dance", "food", "faith_festival", "friendship",
  "love", "care", "loss_illness", "celebration_humour", "work", "kin_travel", "media", "neighbourhood", "public_era",
  "schooling", "household", "practical", "art", "reasoning"]);
// At most this share of offers, over a life, opens the reasoning domain.
export const REASONING_SHARE = 0.1;

function witnesses(a, b, c) {
  return [
    { era: "late_20c", economy: "scarce", culture: "coastal_multilingual", instantiation: a },
    { era: "early_21c", economy: "mixed", culture: "inland_collectivist", instantiation: b },
    { era: "mid_21c", economy: "abundant", culture: "urban_pluralist", instantiation: c },
  ];
}
function entry({ id, domain, situation, roles, range, consequence = "low", contextKinds, accessModes, examples }) {
  return Object.freeze({
    structure: createEventStructure({
      structureId: id, abstractSituation: situation, participatingRoles: roles,
      developmentalRange: { minAge: range[0], maxAge: range[1] }, consequenceClass: consequence,
      instantiationWitnesses: witnesses(...examples), sourceDerivation: SOURCE_DERIVATION,
    }),
    contextKinds: Object.freeze([...contextKinds]), accessModes: Object.freeze([...accessModes]), domain,
  });
}
const P = "ordinary_practical", S = "social_conversation", I = "intellectual_encounter", R = "responsibility_or_conflict", T = "transition_or_access";
const CG = "caregiver_mediated", IN = "institution_mediated", PE = "peer_mediated", SD = "self_directed", IC = "incidental";

export const GENESIS_LIFE_EVENT_STRUCTURES_V4 = Object.freeze([
  // Play and pursuits that can grow.
  entry({ id: "ges_v4_free_play_outdoors", domain: "play", situation: "children play an ordinary game of their own making outdoors until something interrupts it", roles: ["peer", "sibling"], range: [4, 12], contextKinds: [P, S], accessModes: [PE], examples: ["Children race bottle-cap boats down a rain gutter.", "Children play football with a ball of tied plastic bags on a dirt lot.", "Children turn a stairwell into a shop and trade pebbles."] }),
  entry({ id: "ges_v4_pursuit_first_try", domain: "pursuit", situation: "the young person tries an activity for the first time that someone nearby does well: a sport, an instrument, a craft, drawing, cooking, machines or animals", roles: ["caregiver", "sibling", "neighbor", "peer"], range: [5, 16], contextKinds: [P, T], accessModes: [CG, PE, IC], examples: ["An uncle lets a child hold the fishing net for the first time.", "A neighbour shows a child how to tune a borrowed krar string.", "An older cousin lets a child steer a bicycle down the lane."] }),
  entry({ id: "ges_v4_pursuit_practice_again", domain: "pursuit", situation: "the young person returns to an activity tried before and practises it, with ordinary progress or setback", roles: ["peer", "neighbor", "mentor", "caregiver"], range: [6, 45], contextKinds: [P], accessModes: [SD, PE], examples: ["A child practises the same drum pattern on a tin until the neighbours complain.", "A teen spends a Saturday re-sewing a hem until it lies flat.", "A young adult rebuilds a radio a second time with a borrowed soldering iron."] }),
  entry({ id: "ges_v4_pursuit_shown_to_others", domain: "pursuit", situation: "something the young person has been practising is seen or used by others, in a match, a show, a meal, a repair or a sale", roles: ["peer", "caregiver", "neighbor", "teacher"], range: [8, 45], consequence: "moderate", contextKinds: [S, P], accessModes: [PE, CG, IN], examples: ["A teen plays in a neighbourhood football final.", "A child's first injera is served to guests.", "A young woman fixes a neighbour's phone screen for a small fee."] }),
  entry({ id: "ges_v4_collection_or_hobby", domain: "pursuit", situation: "the young person keeps or adds to a small collection, list or hobby of their own over time", roles: ["peer", "sibling"], range: [7, 30], contextKinds: [P], accessModes: [SD], examples: ["A child keeps bottle caps from every brand of soda in a tin.", "A teen copies football league tables into a notebook every week.", "A young man keeps cuttings of plants from every courtyard he visits."] }),
  // Music, dance, art, media.
  entry({ id: "ges_v4_music_at_home", domain: "music_dance", situation: "music plays in the household or street and people sing, dance or argue about it", roles: ["caregiver", "sibling", "neighbor"], range: [3, 18], contextKinds: [S], accessModes: [CG, IC], examples: ["A grandmother hums a church hymn while sifting grain.", "Siblings fight over the radio between a love song and the football.", "A neighbour's wedding music carries over the wall all night."] }),
  entry({ id: "ges_v4_dance_or_sing_together", domain: "music_dance", situation: "the young person sings or dances with others at a gathering, school event or celebration", roles: ["peer", "caregiver", "relative"], range: [5, 45], contextKinds: [S], accessModes: [PE, CG, IN], examples: ["Children learn the shoulder dance at a cousin's wedding.", "A school choir rehearses for a holiday.", "Friends sing along to a famous singer's song in a crowded minibus."] }),
  entry({ id: "ges_v4_screen_story_shared", domain: "media", situation: "the young person watches or listens to a show, film, match or song with others and it becomes something they share", roles: ["sibling", "peer", "caregiver"], range: [5, 45], contextKinds: [S], accessModes: [CG, PE], examples: ["A family watches the evening drama together on one television.", "Friends crowd a café to watch a European football final.", "Classmates trade lines from a film they all saw."] }),
  entry({ id: "ges_v4_making_art", domain: "art", situation: "the young person draws, paints, writes, photographs or builds something for no assignment", roles: ["peer", "sibling", "caregiver"], range: [5, 45], contextKinds: [P], accessModes: [SD], examples: ["A child draws buses on the back of a calendar.", "A teen photographs the market with a cracked phone.", "A young adult writes song lyrics in a notebook at night."] }),
  // Food, faith, celebration, humour.
  entry({ id: "ges_v4_cooking_with_elder", domain: "food", situation: "the young person helps prepare food with an elder and learns one step by doing it", roles: ["caregiver", "relative"], range: [5, 18], contextKinds: [P], accessModes: [CG], examples: ["A child sifts shiro powder while an aunt watches the pan.", "A child is trusted to roast coffee beans for the ceremony.", "A child folds dumplings badly and a grandmother refolds two."] }),
  entry({ id: "ges_v4_shared_meal", domain: "food", situation: "people share a meal that matters to them, and something ordinary happens around it", roles: ["caregiver", "relative", "peer"], range: [3, 45], contextKinds: [S], accessModes: [CG, PE], examples: ["Neighbours share a fasting-day meal on one large platter.", "A family eats at a roadside grill on a long journey.", "Friends pool coins for one plate of meat and argue over the last piece."] }),
  entry({ id: "ges_v4_faith_practice", domain: "faith_festival", situation: "the young person takes part in an ordinary practice of the household's faith or tradition", roles: ["caregiver", "relative", "neighbor"], range: [4, 45], contextKinds: [S, T], accessModes: [CG, IN], examples: ["A child stands through a long dawn church service in white.", "A child fasts for the first full day of Ramadan.", "A family lights incense for an ancestor's memorial."] }),
  entry({ id: "ges_v4_festival", domain: "faith_festival", situation: "the neighbourhood or family celebrates a festival and the young person is part of it", roles: ["caregiver", "relative", "peer", "neighbor"], range: [3, 45], contextKinds: [S], accessModes: [CG, PE, IC], examples: ["Children follow the Timket procession to the water.", "A neighbourhood lights the Meskel bonfire and children dare each other closer.", "A family visits every relative's house on Eid."] }),
  entry({ id: "ges_v4_laughter_or_mischief", domain: "celebration_humour", situation: "something funny or mischievous happens and people laugh about it, then or for years", roles: ["sibling", "peer", "relative"], range: [4, 45], contextKinds: [S], accessModes: [PE, CG], examples: ["A goat walks into a classroom during an exam.", "Siblings swap their father's coffee for salt water.", "A cousin falls into the pond at a family picnic in good clothes."] }),
  entry({ id: "ges_v4_celebration", domain: "celebration_humour", situation: "the household marks a birth, a wedding, a graduation or a homecoming", roles: ["caregiver", "relative", "sibling"], range: [3, 45], contextKinds: [S], accessModes: [CG], examples: ["A family welcomes a new baby with porridge for every visitor.", "An older sister's wedding takes three days of cooking.", "A cousin returns from abroad and the whole street comes."] }),
  // Friendship, love, care.
  entry({ id: "ges_v4_best_friend", domain: "friendship", situation: "the young person and a friend do something together that only the two of them share", roles: ["peer"], range: [6, 45], contextKinds: [S], accessModes: [PE], examples: ["Two friends build a hideout from cardboard behind the shop.", "Two friends walk the long way home every day to talk.", "Two friends save for months to go to the same concert."] }),
  entry({ id: "ges_v4_friendship_strain", domain: "friendship", situation: "a friendship is strained by a move, a rivalry, a secret told or a new group, and the young person does something about it or does not", roles: ["peer"], range: [9, 45], consequence: "moderate", contextKinds: [S, R], accessModes: [PE], examples: ["A best friend moves to another town after exams.", "A friend joins a different crowd and stops waiting at the gate.", "A friend tells a secret and the young person hears it from others."] }),
  entry({ id: "ges_v4_first_love", domain: "love", situation: "the young person is drawn to someone and something small and ordinary happens between them", roles: ["peer"], range: [13, 30], consequence: "moderate", contextKinds: [S], accessModes: [PE], examples: ["A teen walks the same street every day hoping to pass someone.", "Two teens share one umbrella in the rain to the bus stop.", "A young adult is too shy to answer a message for a whole day."] }),
  entry({ id: "ges_v4_partnership", domain: "love", situation: "the adult and a partner make an ordinary shared decision about their life together", roles: ["partner", "relative"], range: [20, 45], consequence: "moderate", contextKinds: [S, R], accessModes: [SD], examples: ["A couple decides which family to spend the holiday with.", "Partners argue over whether to move closer to work.", "A couple saves for a wedding and picks the smaller hall."] }),
  entry({ id: "ges_v4_care_for_younger", domain: "care", situation: "the young person looks after a younger sibling, cousin or child for a stretch of time", roles: ["sibling", "caregiver", "child"], range: [8, 45], consequence: "moderate", contextKinds: [P, R], accessModes: [CG], examples: ["An eldest child walks two siblings to school every morning.", "A teen keeps a baby cousin quiet during a funeral.", "A young parent sits up all night with a feverish child."] }),
  entry({ id: "ges_v4_care_for_elder", domain: "care", situation: "the young person helps an elder who needs it, and something passes between them", roles: ["grandparent", "relative", "neighbor"], range: [8, 45], contextKinds: [P, S], accessModes: [CG, SD], examples: ["A child reads letters aloud for a grandmother who cannot read.", "A teen carries water for an old neighbour every morning.", "A young adult takes a father to the clinic and waits all day."] }),
  // Loss and illness.
  entry({ id: "ges_v4_illness_in_household", domain: "loss_illness", situation: "someone in the household is seriously ill for a time and ordinary life changes around it", roles: ["caregiver", "sibling", "relative"], range: [5, 45], consequence: "formative_capable", contextKinds: [R, T], accessModes: [CG], examples: ["A mother is in hospital for weeks and an aunt runs the house.", "A grandfather's cough means the radio is kept low.", "A father cannot work for a season and the family sells a cow."] }),
  entry({ id: "ges_v4_death_and_mourning", domain: "loss_illness", situation: "someone the young person knows dies and the household mourns in its tradition", roles: ["caregiver", "relative", "neighbor"], range: [5, 45], consequence: "formative_capable", contextKinds: [S, T], accessModes: [CG, IC], examples: ["Neighbours sit in the mourning tent for days with a family.", "A child sees adults cry for a grandmother for the first time.", "A young adult travels overnight for a friend's burial."] }),
  entry({ id: "ges_v4_loss_of_animal_or_place", domain: "loss_illness", situation: "the young person loses something loved that is not a person: an animal, a home, a tree, a field", roles: ["caregiver", "sibling", "neighbor"], range: [5, 30], consequence: "moderate", contextKinds: [T], accessModes: [CG, IC], examples: ["A family dog does not come home after the rains.", "The house the child grew up in is demolished for a new road.", "A sold field means no more harvests with cousins."] }),
  // Work and money.
  entry({ id: "ges_v4_household_work", domain: "household", situation: "the young person does a share of the household's work that others depend on", roles: ["caregiver", "sibling"], range: [6, 22], contextKinds: [P, R], accessModes: [CG], examples: ["A child fetches water before school.", "A teen runs the family kiosk after class.", "A child herds goats on school holidays."] }),
  entry({ id: "ges_v4_first_paid_work", domain: "work", situation: "the young person earns money for the first time and decides something about it", roles: ["employer", "neighbor", "shopkeeper"], range: [12, 30], consequence: "moderate", contextKinds: [P, T], accessModes: [SD], examples: ["A teen shines shoes near the bus station on weekends.", "A young woman sews school uniforms for neighbours.", "A teen carries loads at the market for coins."] }),
  entry({ id: "ges_v4_job_day", domain: "work", situation: "an ordinary working day in the adult's job brings one concrete difficulty or satisfaction", roles: ["coworker", "employer", "customer"], range: [17, 45], contextKinds: [P, R], accessModes: [IN, SD], examples: ["A taxi driver's car breaks down with a passenger aboard.", "A nurse's ward has no gloves for a morning.", "A shop assistant talks a customer out of the wrong phone."] }),
  entry({ id: "ges_v4_money_trouble", domain: "household", situation: "the household runs short of money for a time and choices change", roles: ["caregiver", "sibling", "relative"], range: [6, 45], consequence: "moderate", contextKinds: [R, T], accessModes: [CG], examples: ["School fees are late and a child stays home for a week.", "A family eats lentils every day for a month after a lost job.", "A relative's remittance stops and rent is borrowed."] }),
  // Kin, travel, place.
  entry({ id: "ges_v4_visit_relatives", domain: "kin_travel", situation: "the young person travels to stay with relatives in another place for a while", roles: ["relative", "caregiver", "cousin"], range: [4, 30], contextKinds: [T, S], accessModes: [CG], examples: ["A child spends the rainy season with grandparents in the countryside.", "Cousins from the city teach a village child their games.", "A teen rides a bus for twelve hours to an uncle's town."] }),
  entry({ id: "ges_v4_move_home", domain: "kin_travel", situation: "the household moves to a new home or neighbourhood", roles: ["caregiver", "sibling", "neighbor"], range: [4, 45], consequence: "formative_capable", contextKinds: [T], accessModes: [CG], examples: ["A family moves from a compound house to a new condominium.", "A child changes schools mid-year after a move.", "A young couple rents their first room together."] }),
  entry({ id: "ges_v4_neighbourhood_life", domain: "neighbourhood", situation: "something ordinary happens in the neighbourhood that everyone talks about", roles: ["neighbor", "shopkeeper", "peer"], range: [5, 45], contextKinds: [S], accessModes: [IC], examples: ["The water is off for a week and the whole street shares one tap.", "A new café opens with music outside.", "A neighbour's cow escapes into the main road."] }),
  entry({ id: "ges_v4_animals_and_nature", domain: "neighbourhood", situation: "the young person spends time with animals, plants, the weather or the land and notices something", roles: ["caregiver", "sibling", "peer"], range: [3, 45], contextKinds: [P], accessModes: [SD, CG], examples: ["A child raises a chick behind the kitchen.", "A teen climbs a hill above the city at dawn.", "A child waits for the first heavy rain with a bucket."] }),
  // Public era, lived by a child.
  entry({ id: "ges_v4_public_event_lived", domain: "public_era", situation: "a public event of the era reaches the household's daily life: news, a closure, fear, celebration, a relative away", roles: ["caregiver", "relative", "neighbor"], range: [5, 45], consequence: "moderate", contextKinds: [T, S], accessModes: [IC, CG], examples: ["Schools close for months and children study by radio.", "A city celebrates a new millennium with fireworks.", "An uncle is called away and the family waits for his calls."] }),
  // Schooling without the reasoning test.
  entry({ id: "ges_v4_school_day", domain: "schooling", situation: "an ordinary school day brings a moment with a teacher or classmate that is not about being right", roles: ["teacher", "peer"], range: [6, 18], contextKinds: [S], accessModes: [IN, PE], examples: ["A teacher lets the class out early to watch a rainstorm.", "A classmate shares lunch every day for a term.", "A child is chosen to ring the school bell."] }),
  entry({ id: "ges_v4_exam_or_milestone", domain: "schooling", situation: "the young person faces an exam, a result or a ceremony that decides something near", roles: ["teacher", "caregiver", "peer"], range: [10, 30], consequence: "formative_capable", contextKinds: [T], accessModes: [IN], examples: ["A family listens to national exam results on the radio.", "A student misses the university cut-off by two points.", "A graduate wears a borrowed gown."] }),
  // Adult life.
  entry({ id: "ges_v4_become_parent", domain: "care", situation: "the adult becomes a parent and an ordinary early day of it happens", roles: ["partner", "child", "relative"], range: [20, 45], consequence: "formative_capable", contextKinds: [T, R], accessModes: [SD], examples: ["A new father walks the baby around the room at 3 a.m.", "A mother returns to work and leaves the baby with a grandmother.", "Parents argue about the baby's name for a week."] }),
  entry({ id: "ges_v4_parent_ages", domain: "care", situation: "the adult's parent grows old or ill and the adult takes on something for them", roles: ["parent", "sibling", "relative"], range: [25, 45], consequence: "moderate", contextKinds: [R], accessModes: [SD], examples: ["Siblings take turns staying with their mother after a fall.", "An adult moves back home to help with the shop.", "An adult sends money every month to a father in the countryside."] }),
]);

// v2 and v3 structures keep their meaning; each names its domain here.
const REASONING_V3 = new Set(["ges_v2_simple_explanation_disputed", "ges_v2_question_after_demonstration", "ges_v2_overheard_adult_discussion",
  "ges_v2_family_fact_disagreement", "ges_v2_scientific_claim_test", "ges_v2_friend_disagreement", "ges_v2_argument_encounter",
  "ges_v2_friend_confides_uncertain_view", "ges_v2_text_conflicts_with_expectation", "ges_v2_religious_or_philosophical_text",
  "ges_v2_public_disagreement", "ges_v3_claim_checked_against_source", "ges_v3_friend_uncertain_interpretation",
  "ges_v3_group_disagreement_with_reasons", "ges_v3_peer_plan_disagreement", "ges_v3_institutional_form_or_deadline"]);
const DOMAIN_V3 = Object.freeze({
  ges_v2_small_help_request: "household", ges_v2_shared_object_disagreement: "play", ges_v2_caregiver_reads_and_pauses: "household",
  ges_v2_play_rule_negotiation: "play", ges_v2_lost_small_item: "practical", ges_v2_adult_finishes_task_unasked: "household",
  ges_v2_library_browse_with_adult: "schooling", ges_v2_peer_invitation: "friendship", ges_v2_drawing_or_making_seen: "art",
  ges_v2_small_public_mistake: "practical", ges_v2_first_art_encounter: "art", ges_v2_mundane_errand_independence: "practical",
  ges_v2_peer_joke_or_reference_missed: "friendship", ges_v2_choose_text_self_directed: "schooling", ges_v2_help_younger_person_choose: "care",
  ges_v2_mentor_optional_path: "schooling", ges_v2_art_unsettles_expectation: "art", ges_v2_choose_against_peer_group: "friendship",
  ges_v2_mentor_absence_or_unavailability: "schooling", ges_v2_public_failure_recovery: "pursuit", ges_v2_family_decision_with_future_effect: "household",
  ges_v3_independent_schedule_commitment: "practical", ges_v3_family_boundary_negotiation: "household", ges_v3_public_service_navigation: "practical",
  ges_v3_optional_path_from_mentor: "schooling", ges_v3_visible_mistake_with_responsibility: "work", ges_v3_independent_local_trip: "practical",
  ges_v3_choose_against_peer_preference: "friendship",
});
const domainOf = (structureId) => REASONING_V3.has(structureId) ? "reasoning" : DOMAIN_V3[structureId];

export const GENESIS_EVENT_STRUCTURE_POOL_V4 = Object.freeze([
  ...GENESIS_EVENT_STRUCTURE_POOL_V3.map((item) => Object.freeze({ ...item, domain: domainOf(item.structure.structureId) })),
  ...GENESIS_LIFE_EVENT_STRUCTURES_V4,
]);

export function normalizeEventStructurePoolV4(candidates = GENESIS_EVENT_STRUCTURE_POOL_V4) {
  const entries = candidates.map((item, index) => {
    const structure = normalizeEventStructure(item.structure);
    if (!LIFE_DOMAINS.includes(item.domain)) throw new TypeError(`v4 entry ${index} (${structure.structureId}) has no life domain`);
    for (const value of item.contextKinds) if (!EVENT_STRUCTURE_V2_CONTEXT_KINDS.includes(value)) throw new TypeError(`v4 entry ${index} invalid contextKind ${value}`);
    for (const value of item.accessModes) if (!EVENT_STRUCTURE_V2_ACCESS_MODES.includes(value)) throw new TypeError(`v4 entry ${index} invalid accessMode ${value}`);
    return Object.freeze({ structure, contextKinds: Object.freeze([...item.contextKinds]), accessModes: Object.freeze([...item.accessModes]), domain: item.domain });
  });
  const ids = entries.map((item) => item.structure.structureId);
  if (new Set(ids).size !== ids.length) throw new TypeError("EventStructurePool v4 contains duplicate structure IDs");
  return Object.freeze(entries);
}

export function eventStructurePoolV4Digest(candidates = GENESIS_EVENT_STRUCTURE_POOL_V4) {
  return `sha256:${sha256(canonicalJson({ policyVersion: GENESIS_EVENT_STRUCTURE_POOL_V4_VERSION, entries: normalizeEventStructurePoolV4(candidates) }))}`;
}

const overlaps = (structure, range) => structure.developmentalRange.minAge <= range.maxAge && structure.developmentalRange.maxAge >= range.minAge;
const unit = (seed) => parseInt(sha256(seed).slice(0, 12), 16) / 2 ** 48;

// One window's offer: across domains, at most two from any one domain, and
// a reasoning scene only in about REASONING_SHARE × count of windows' worth
// of offers (deterministic by seed). The low-consequence floor and the 8–10
// offer size stay the shared sampler's.
export function sampleEventStructuresV4(candidates, developmentalRange, { seed, count = 9 } = {}) {
  const entries = normalizeEventStructurePoolV4(candidates).filter((item) => overlaps(item.structure, developmentalRange));
  const reasoningSlots = unit(`${seed}:reasoning`) < REASONING_SHARE * count ? 1 : 0;
  const reasoning = entries.filter((item) => item.domain === "reasoning");
  const life = entries.filter((item) => item.domain !== "reasoning");
  // Spread across domains: rank by seed within domain, take round-robin.
  const byDomain = new Map();
  for (const item of life) byDomain.set(item.domain, [...(byDomain.get(item.domain) ?? []), item]);
  const order = [...byDomain.keys()].sort((a, b) => sha256(`${seed}:${a}`).localeCompare(sha256(`${seed}:${b}`)));
  for (const [domain, items] of byDomain) byDomain.set(domain, items.sort((a, b) =>
    sha256(`${seed}:${a.structure.structureId}`).localeCompare(sha256(`${seed}:${b.structure.structureId}`))));
  const spread = [];
  for (let round = 0; round < 2; round += 1) for (const domain of order) if (byDomain.get(domain)[round]) spread.push(byDomain.get(domain)[round]);
  const pool = [...spread.slice(0, Math.max(count * 2, 16)),
    ...reasoning.sort((a, b) => sha256(`${seed}:${a.structure.structureId}`).localeCompare(sha256(`${seed}:${b.structure.structureId}`))).slice(0, reasoningSlots)];
  const offered = sampleEventStructures(pool.map((item) => item.structure), developmentalRange, { seed, count });
  // The shared sampler may still pick a second reasoning scene from the pool; it holds at most one.
  const ids = new Set(offered.map((item) => item.structureId));
  return Object.freeze(entries.filter((item) => ids.has(item.structure.structureId)));
}
