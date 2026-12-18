// Role in Fibre: Frozen, versioned catalog of inherited urge families (v1–v7)
// that define the species-level dimensions of a Thread's Body regulation system.
import {createHash} from "node:crypto";

// Every published library stays immutable birth authority for the Threads
// born from it. v3 changed only exploration_01's text; v4 adds the social
// Body's two families (ADR-0036); v7 adds mood (ADR-0038 B5). Births draw from the current version.
export const URGE_LIBRARY_VERSION="8";
export const URGE_LIBRARY_V2_FAMILIES=Object.freeze([
  Object.freeze({
    family:"social_contact",kind:"directional",
    orientations:Object.freeze(["ambient_company","familiar_person","conversation","closeness"]),
    variants:Object.freeze([
      Object.freeze({variantId:"social_contact_01",orientation:"ambient_company",text:"In an otherwise empty shared space, the absence of ordinary human bustle registers as something missing from the surroundings.",positions:Object.freeze({gain:0.94,feltThreshold:-0.77,persistence:0.12})}),
      Object.freeze({variantId:"social_contact_02",orientation:"ambient_company",text:"During extended time alone, attention turns toward the simple sound and movement of other people nearby, without needing a particular exchange.",positions:Object.freeze({gain:0.35,feltThreshold:0.26,persistence:-0.19})}),
      Object.freeze({variantId:"social_contact_03",orientation:"ambient_company",text:"After a stretch without company, the body inclines toward occupying space alongside others, even as a quiet observer.",positions:Object.freeze({gain:-0.93,feltThreshold:0.91,persistence:-0.95})}),
      Object.freeze({variantId:"social_contact_04",orientation:"familiar_person",text:"The absence of a known person registers as a recognizable gap in the social surroundings rather than a general lack of people.",positions:Object.freeze({gain:0.12,feltThreshold:-0.1,persistence:0})}),
      Object.freeze({variantId:"social_contact_05",orientation:"familiar_person",text:"When contact with someone familiar is missing, attention returns toward that particular person's presence instead of interchangeable company.",positions:Object.freeze({gain:0.35,feltThreshold:0.26,persistence:-0.19})}),
      Object.freeze({variantId:"social_contact_06",orientation:"familiar_person",text:"A missing familiar voice draws attention toward its remembered cadence and the small habits of being together.",positions:Object.freeze({gain:-0.49,feltThreshold:0.19,persistence:-0.32})}),
      Object.freeze({variantId:"social_contact_07",orientation:"conversation",text:"In a long stretch without reciprocal speech, the body seems poised for turn-taking, as though awaiting another voice to answer.",positions:Object.freeze({gain:-0.86,feltThreshold:0.81,persistence:0.97})}),
      Object.freeze({variantId:"social_contact_08",orientation:"conversation",text:"Without meaningful verbal exchange, attention returns to the possibility of a shared question and another voice answering.",positions:Object.freeze({gain:0.66,feltThreshold:0.05,persistence:0.3})}),
      Object.freeze({variantId:"social_contact_09",orientation:"closeness",text:"When closeness with a particular person has been absent, bodily attention gathers around the distance between them rather than the absence of talk.",positions:Object.freeze({gain:-0.14,feltThreshold:-0.57,persistence:0.67})}),
      Object.freeze({variantId:"social_contact_10",orientation:"closeness",text:"Separation from someone with an established close connection can register as a pull toward shared physical presence rather than mediated contact.",positions:Object.freeze({gain:0.3,feltThreshold:-0.94,persistence:-0.9})}),
    ]),
  }),
  Object.freeze({
    family:"exploration",kind:"directional",
    orientations:Object.freeze(["places","ideas","people","making"]),
    variants:Object.freeze([
      Object.freeze({variantId:"exploration_01",orientation:"places",text:"Familiar paths begin to feel narrow; attention stretches beyond the usual streets toward an unfamiliar turn.",positions:Object.freeze({gain:0.06,feltThreshold:0.66,persistence:0.43})}),
      Object.freeze({variantId:"exploration_02",orientation:"ideas",text:"A repeated explanation leaves a small unfilled space in attention, pointing toward another way to understand it.",positions:Object.freeze({gain:-0.23,feltThreshold:-0.23,persistence:0.98})}),
      Object.freeze({variantId:"exploration_03",orientation:"people",text:"A day of familiar encounters leaves attention alert to an unfamiliar face and an unanticipated exchange.",positions:Object.freeze({gain:-0.92,feltThreshold:0.77,persistence:-0.71})}),
      Object.freeze({variantId:"exploration_04",orientation:"making",text:"After repeating the same activity, the hands seem ready for an unfamiliar material or object to assemble.",positions:Object.freeze({gain:-0.5,feltThreshold:-0.93,persistence:-0.43})}),
      Object.freeze({variantId:"exploration_05",orientation:"places",text:"In a place visited many times, the eye repeatedly seeks exits and nearby routes not yet followed.",positions:Object.freeze({gain:0.87,feltThreshold:0.12,persistence:0.38})}),
      Object.freeze({variantId:"exploration_06",orientation:"ideas",text:"A familiar question acquires a felt edge of incompleteness, drawing attention toward an untested explanation.",positions:Object.freeze({gain:-0.33,feltThreshold:-0.72,persistence:0.17})}),
      Object.freeze({variantId:"exploration_07",orientation:"people",text:"After predictable company, attention widens toward strangers whose ways of speaking have not yet become familiar.",positions:Object.freeze({gain:0.97,feltThreshold:0.43,persistence:-0.93})}),
      Object.freeze({variantId:"exploration_08",orientation:"making",text:"Repetition at a workbench sharpens awareness of unused tools and the possibility of constructing something different.",positions:Object.freeze({gain:0.34,feltThreshold:0.91,persistence:-0.48})}),
      Object.freeze({variantId:"exploration_09",orientation:"places",text:"When the day repeats its usual geography, the body leans toward another landscape rather than another conversation.",positions:Object.freeze({gain:-0.23,feltThreshold:-0.23,persistence:0.98})}),
      Object.freeze({variantId:"exploration_10",orientation:"ideas",text:"When a familiar account is heard again, attention begins wandering among alternative connections between its parts.",positions:Object.freeze({gain:0.92,feltThreshold:-0.04,persistence:0.3})}),
    ]),
  }),
  Object.freeze({
    family:"presence",kind:"directional",
    orientations:Object.freeze(["places","people","mediated_connection","activities"]),
    variants:Object.freeze([
      Object.freeze({variantId:"presence_01",orientation:"places",text:"An intended destination occupies a distinct place in bodily orientation while the present surroundings remain elsewhere.",positions:Object.freeze({gain:-0.86,feltThreshold:0.72,persistence:0.18})}),
      Object.freeze({variantId:"presence_02",orientation:"people",text:"Separation from a person one intended to meet registers as a pull toward being alongside that person.",positions:Object.freeze({gain:0.43,feltThreshold:0.55,persistence:0.95})}),
      Object.freeze({variantId:"presence_03",orientation:"mediated_connection",text:"An expected remote connection leaves attention poised for the moment a shared channel becomes present.",positions:Object.freeze({gain:0.37,feltThreshold:-0.76,persistence:-0.96})}),
      Object.freeze({variantId:"presence_04",orientation:"activities",text:"When intended work has not begun, bodily readiness gathers around the activity's expected start.",positions:Object.freeze({gain:0.44,feltThreshold:-0.95,persistence:0.06})}),
      Object.freeze({variantId:"presence_05",orientation:"places",text:"A missed turn toward a planned place produces a directional tug toward the route that would recover the intended arrival.",positions:Object.freeze({gain:0.34,feltThreshold:-0.33,persistence:0.37})}),
      Object.freeze({variantId:"presence_06",orientation:"people",text:"As an arranged meeting nears, attention turns toward the absence of the particular person expected to be present.",positions:Object.freeze({gain:-0.49,feltThreshold:0.91,persistence:0.82})}),
      Object.freeze({variantId:"presence_07",orientation:"mediated_connection",text:"An upcoming call becomes felt as an unclosed distance between the current room and a distant participant.",positions:Object.freeze({gain:-0.38,feltThreshold:-0.44,persistence:-0.68})}),
      Object.freeze({variantId:"presence_08",orientation:"activities",text:"The gap between planned practice and present inactivity draws attention toward the equipment or setting where practice occurs.",positions:Object.freeze({gain:0.95,feltThreshold:-0.13,persistence:-0.71})}),
      Object.freeze({variantId:"presence_09",orientation:"places",text:"Approaching a planned stop draws awareness toward physical arrival and the remaining interval of separation.",positions:Object.freeze({gain:0.43,feltThreshold:0.55,persistence:0.95})}),
      Object.freeze({variantId:"presence_10",orientation:"activities",text:"A scheduled shared task becomes perceptible as readiness to enter its particular rhythm and sequence.",positions:Object.freeze({gain:-0.97,feltThreshold:0.06,persistence:-0.49})}),
    ]),
  }),
  Object.freeze({
    family:"rest",kind:"directional",
    orientations:Object.freeze(["stillness","sleep","solitude"]),
    variants:Object.freeze([
      Object.freeze({variantId:"rest_01",orientation:"stillness",text:"After sustained exertion, movement itself becomes conspicuous and the body reaches toward a period without demands.",positions:Object.freeze({gain:-0.41,feltThreshold:-0.97,persistence:0.03})}),
      Object.freeze({variantId:"rest_02",orientation:"sleep",text:"As fatigue accumulates, attention gravitates toward the bodily surrender of wakefulness.",positions:Object.freeze({gain:-0.45,feltThreshold:-0.02,persistence:0.45})}),
      Object.freeze({variantId:"rest_03",orientation:"solitude",text:"After exhausting interaction, the body draws toward an interval without another person's demands.",positions:Object.freeze({gain:0.69,feltThreshold:-0.34,persistence:-0.94})}),
      Object.freeze({variantId:"rest_04",orientation:"sleep",text:"Prolonged wakefulness brings attention repeatedly toward closing the eyes and allowing sleep.",positions:Object.freeze({gain:0.25,feltThreshold:0.5,persistence:-0.32})}),
      Object.freeze({variantId:"rest_05",orientation:"stillness",text:"A demanding stretch makes unhurried posture and a quiet seat feel like a missing physical condition.",positions:Object.freeze({gain:0.9,feltThreshold:-0.62,persistence:-0.27})}),
      Object.freeze({variantId:"rest_06",orientation:"solitude",text:"When tiredness grows amidst company, attention moves toward a private place to recover without conversation.",positions:Object.freeze({gain:-0.32,feltThreshold:0.65,persistence:0.29})}),
      Object.freeze({variantId:"rest_07",orientation:"sleep",text:"Exertion leaves a distinct pull toward lying down and letting wakeful thought recede.",positions:Object.freeze({gain:-0.97,feltThreshold:0.32,persistence:-0.42})}),
      Object.freeze({variantId:"rest_08",orientation:"stillness",text:"After continuous activity, the muscles seem to seek the brief absence of motion rather than a change of task.",positions:Object.freeze({gain:-0.17,feltThreshold:0.94,persistence:-0.55})}),
      Object.freeze({variantId:"rest_09",orientation:"solitude",text:"Recovery appears bodily connected to the absence of interruption, with attention drawn toward being alone.",positions:Object.freeze({gain:-0.45,feltThreshold:-0.02,persistence:0.45})}),
      Object.freeze({variantId:"rest_10",orientation:"sleep",text:"The felt boundary of tiredness gathers around the prospect of a sustained period of sleep.",positions:Object.freeze({gain:0.92,feltThreshold:0.05,persistence:0.95})}),
    ]),
  }),
  Object.freeze({
    family:"energy",kind:"directional",
    orientations:Object.freeze(["nourishment","replenishment","conservation"]),
    variants:Object.freeze([
      Object.freeze({variantId:"energy_01",orientation:"nourishment",text:"As available energy falls, bodily attention gravitates toward eating and the anticipation of nourishment.",positions:Object.freeze({gain:0.27,feltThreshold:-0.46,persistence:-0.16})}),
      Object.freeze({variantId:"energy_02",orientation:"replenishment",text:"Depletion creates a pull toward a condition in which energy can be restored rather than immediately spent.",positions:Object.freeze({gain:0.26,feltThreshold:0.97,persistence:0.78})}),
      Object.freeze({variantId:"energy_03",orientation:"conservation",text:"A dwindling reserve makes the effort of each movement noticeable and draws the body toward conserving expenditure.",positions:Object.freeze({gain:0.8,feltThreshold:0.86,persistence:0.21})}),
      Object.freeze({variantId:"energy_04",orientation:"nourishment",text:"A hollowing sense of dwindling energy draws bodily attention toward the physical act of taking in food.",positions:Object.freeze({gain:-0.37,feltThreshold:0.26,persistence:-0.98})}),
      Object.freeze({variantId:"energy_05",orientation:"replenishment",text:"An energy shortfall registers as attraction toward a sustained interval of restoration before further exertion.",positions:Object.freeze({gain:-0.18,feltThreshold:-0.87,persistence:-0.76})}),
      Object.freeze({variantId:"energy_06",orientation:"conservation",text:"After resource-intensive activity, attention seeks fewer demands and a gentler pace of bodily work.",positions:Object.freeze({gain:-0.56,feltThreshold:-0.37,persistence:0.95})}),
      Object.freeze({variantId:"energy_07",orientation:"nourishment",text:"Energy loss is felt in the body as a pull toward available sustenance and its expected effect.",positions:Object.freeze({gain:-0.9,feltThreshold:-0.15,persistence:-0.58})}),
      Object.freeze({variantId:"energy_08",orientation:"replenishment",text:"A lower reserve produces readiness to seek conditions that restore capacity for continued activity.",positions:Object.freeze({gain:0.34,feltThreshold:0.13,persistence:-0.61})}),
      Object.freeze({variantId:"energy_09",orientation:"conservation",text:"When energy is scarce, the body attends to unnecessary exertion and draws toward a lighter physical load.",positions:Object.freeze({gain:0.26,feltThreshold:0.97,persistence:0.78})}),
      Object.freeze({variantId:"energy_10",orientation:"nourishment",text:"After sustained expenditure, eating becomes a bodily possibility that repeatedly returns to attention.",positions:Object.freeze({gain:0.9,feltThreshold:-0.97,persistence:-0.41})}),
    ]),
  }),
  Object.freeze({
    family:"thermal_comfort",kind:"directional",
    orientations:Object.freeze(["warmth","cooling","shelter"]),
    variants:Object.freeze([
      Object.freeze({variantId:"thermal_comfort_01",orientation:"warmth",text:"Chill on the skin draws bodily attention toward a source of warmth and the change it could bring.",positions:Object.freeze({gain:-0.02,feltThreshold:0.97,persistence:0.51})}),
      Object.freeze({variantId:"thermal_comfort_02",orientation:"cooling",text:"Excess heat concentrates awareness on the possibility of cooler air against the body.",positions:Object.freeze({gain:-0.35,feltThreshold:0.07,persistence:-0.59})}),
      Object.freeze({variantId:"thermal_comfort_03",orientation:"shelter",text:"Uncomfortable exposure to the elements draws attention toward a bounded protective space.",positions:Object.freeze({gain:0.65,feltThreshold:-0.46,persistence:0.91})}),
      Object.freeze({variantId:"thermal_comfort_04",orientation:"warmth",text:"Cold hands repeatedly bring awareness to nearby warm surfaces and insulated surroundings.",positions:Object.freeze({gain:-0.92,feltThreshold:0.54,persistence:0.65})}),
      Object.freeze({variantId:"thermal_comfort_05",orientation:"cooling",text:"Overheating creates a directional pull toward shade or the movement of cooler air.",positions:Object.freeze({gain:-0.86,feltThreshold:-0.97,persistence:-0.85})}),
      Object.freeze({variantId:"thermal_comfort_06",orientation:"shelter",text:"Persistent exposure makes the boundary between an open place and an enclosed refuge feel bodily salient.",positions:Object.freeze({gain:-0.74,feltThreshold:-0.37,persistence:0.66})}),
      Object.freeze({variantId:"thermal_comfort_07",orientation:"warmth",text:"A cooling body becomes unusually aware of radiant heat and places that hold it.",positions:Object.freeze({gain:0.9,feltThreshold:0.2,persistence:0.3})}),
      Object.freeze({variantId:"thermal_comfort_08",orientation:"cooling",text:"When heat accumulates, attention seeks relief from direct sun and stagnant warmth.",positions:Object.freeze({gain:0.52,feltThreshold:0.68,persistence:-0.95})}),
      Object.freeze({variantId:"thermal_comfort_09",orientation:"shelter",text:"Temperature discomfort sharpens attention to doors, walls and spaces that buffer the outside air.",positions:Object.freeze({gain:-0.35,feltThreshold:0.07,persistence:-0.59})}),
      Object.freeze({variantId:"thermal_comfort_10",orientation:"warmth",text:"Cold settles across the skin and draws the body toward heat rather than movement or novelty.",positions:Object.freeze({gain:0.44,feltThreshold:-0.63,persistence:-0.95})}),
    ]),
  }),
  Object.freeze({
    family:"sensory_load",kind:"directional",
    orientations:Object.freeze(["quiet","dimness","space","reduced_motion"]),
    variants:Object.freeze([
      Object.freeze({variantId:"sensory_load_01",orientation:"quiet",text:"Sustained noise makes the spaces between sounds feel scarce, and attention reaches toward quiet.",positions:Object.freeze({gain:-0.93,feltThreshold:-0.92,persistence:0.32})}),
      Object.freeze({variantId:"sensory_load_02",orientation:"dimness",text:"A bright field of light leaves the eyes drawn toward a softer, less illuminated edge.",positions:Object.freeze({gain:0.56,feltThreshold:-0.03,persistence:0.99})}),
      Object.freeze({variantId:"sensory_load_03",orientation:"space",text:"Crowding makes bodily boundaries noticeable, pulling attention toward a roomier position.",positions:Object.freeze({gain:-0.94,feltThreshold:0.97,persistence:0.35})}),
      Object.freeze({variantId:"sensory_load_04",orientation:"reduced_motion",text:"Continuous movement around the body draws attention toward a place where fewer things shift.",positions:Object.freeze({gain:0.99,feltThreshold:-0.25,persistence:-0.91})}),
      Object.freeze({variantId:"sensory_load_05",orientation:"quiet",text:"Overlapping voices and abrupt sounds create a distinct pull toward unbroken silence.",positions:Object.freeze({gain:0.29,feltThreshold:-0.1,persistence:-0.54})}),
      Object.freeze({variantId:"sensory_load_06",orientation:"dimness",text:"Extended glare makes shaded surfaces and darker corners physically salient.",positions:Object.freeze({gain:-0.29,feltThreshold:0.68,persistence:-0.39})}),
      Object.freeze({variantId:"sensory_load_07",orientation:"space",text:"When people or objects are too close, awareness reaches toward an unobstructed area for movement.",positions:Object.freeze({gain:-0.46,feltThreshold:-0.71,persistence:-0.4})}),
      Object.freeze({variantId:"sensory_load_08",orientation:"reduced_motion",text:"A restless visual field makes a still horizon attractive as a sensory condition.",positions:Object.freeze({gain:-0.74,feltThreshold:0.88,persistence:-0.17})}),
      Object.freeze({variantId:"sensory_load_09",orientation:"quiet",text:"Repeated sound transients draw attention toward a setting with fewer interruptions to hearing.",positions:Object.freeze({gain:0.56,feltThreshold:-0.03,persistence:0.99})}),
      Object.freeze({variantId:"sensory_load_10",orientation:"space",text:"Sensory compression in a dense setting creates a bodily pull toward open distance.",positions:Object.freeze({gain:0.83,feltThreshold:0.16,persistence:-0.33})}),
    ]),
  }),
  Object.freeze({
    family:"safety_threat",kind:"directional",
    orientations:Object.freeze(["distance_from_threat","shelter","help_from_known_person"]),
    variants:Object.freeze([
      Object.freeze({variantId:"safety_threat_01",orientation:"distance_from_threat",text:"An observed hazard makes the interval separating body and danger feel urgently relevant.",positions:Object.freeze({gain:-0.61,feltThreshold:0.96,persistence:-0.29})}),
      Object.freeze({variantId:"safety_threat_02",orientation:"shelter",text:"A credible nearby threat draws attention toward a protective barrier or reliable refuge.",positions:Object.freeze({gain:-0.49,feltThreshold:0.71,persistence:-0.32})}),
      Object.freeze({variantId:"safety_threat_03",orientation:"help_from_known_person",text:"Under danger, awareness reaches toward the reassuring voice and steady company of a familiar helper.",positions:Object.freeze({gain:-0.95,feltThreshold:-0.16,persistence:-0.54})}),
      Object.freeze({variantId:"safety_threat_04",orientation:"distance_from_threat",text:"In the presence of a real approaching hazard, the body becomes oriented toward widening separation.",positions:Object.freeze({gain:0.46,feltThreshold:-0.94,persistence:-0.04})}),
      Object.freeze({variantId:"safety_threat_05",orientation:"shelter",text:"An exposed setting under threat makes the possibility of cover feel physically distinct from open ground.",positions:Object.freeze({gain:0.24,feltThreshold:0.45,persistence:0.63})}),
      Object.freeze({variantId:"safety_threat_06",orientation:"help_from_known_person",text:"A threatening moment brings the remembered steadiness of a capable familiar person into focus, pulling toward their assistance.",positions:Object.freeze({gain:0.77,feltThreshold:-0.44,persistence:0.72})}),
      Object.freeze({variantId:"safety_threat_07",orientation:"distance_from_threat",text:"A developing hazard keeps attention on space that could increase distance from its source.",positions:Object.freeze({gain:-0.51,feltThreshold:-0.7,persistence:-0.99})}),
      Object.freeze({variantId:"safety_threat_08",orientation:"shelter",text:"Unprotected proximity to a hazard sharpens awareness of walls, doors or other real cover.",positions:Object.freeze({gain:0.94,feltThreshold:-0.37,persistence:0.98})}),
      Object.freeze({variantId:"safety_threat_09",orientation:"help_from_known_person",text:"Threat pressure draws attention toward reaching a familiar helper and hearing a steadying response.",positions:Object.freeze({gain:-0.49,feltThreshold:0.71,persistence:-0.32})}),
      Object.freeze({variantId:"safety_threat_10",orientation:"distance_from_threat",text:"A nearby danger sharpens awareness of the space the body could put between itself and the threat.",positions:Object.freeze({gain:0.01,feltThreshold:0.52,persistence:0.57})}),
    ]),
  }),
  Object.freeze({
    family:"attachment_proximity",kind:"directional",
    orientations:Object.freeze(["familiar_person","caregiver","reciprocal_contact","shared_presence"]),
    variants:Object.freeze([
      Object.freeze({variantId:"attachment_proximity_01",orientation:"familiar_person",text:"Separation from a valued familiar person registers as the absence of their distinctive presence.",positions:Object.freeze({gain:-0.14,feltThreshold:-0.69,persistence:-0.55})}),
      Object.freeze({variantId:"attachment_proximity_02",orientation:"caregiver",text:"Distance from a caregiver feels like a gap where a familiar steadying presence ought to be.",positions:Object.freeze({gain:0.42,feltThreshold:-0.97,persistence:0.95})}),
      Object.freeze({variantId:"attachment_proximity_03",orientation:"reciprocal_contact",text:"An established reciprocal relationship left without contact becomes a particular felt gap.",positions:Object.freeze({gain:0.93,feltThreshold:0.47,persistence:-0.82})}),
      Object.freeze({variantId:"attachment_proximity_04",orientation:"shared_presence",text:"Being apart from a person with whom presence has mattered draws attention toward occupying the same place.",positions:Object.freeze({gain:-0.55,feltThreshold:-0.18,persistence:0.31})}),
      Object.freeze({variantId:"attachment_proximity_05",orientation:"familiar_person",text:"The remembered nearness of a known person becomes a bodily point of orientation during separation.",positions:Object.freeze({gain:0.1,feltThreshold:-0.08,persistence:-0.99})}),
      Object.freeze({variantId:"attachment_proximity_06",orientation:"caregiver",text:"A caregiver's absence leaves a distinct pull toward the place where their care has often been felt.",positions:Object.freeze({gain:-0.23,feltThreshold:0.21,persistence:0.1})}),
      Object.freeze({variantId:"attachment_proximity_07",orientation:"reciprocal_contact",text:"Missing an ordinary two-way exchange with a particular person draws attention toward mutual contact.",positions:Object.freeze({gain:-0.64,feltThreshold:0.64,persistence:-0.39})}),
      Object.freeze({variantId:"attachment_proximity_08",orientation:"shared_presence",text:"The lack of shared physical time registers as a distance that mediated words do not fully fill.",positions:Object.freeze({gain:0.7,feltThreshold:0.98,persistence:-0.19})}),
      Object.freeze({variantId:"attachment_proximity_09",orientation:"familiar_person",text:"When known closeness has been interrupted, attention returns to that person's particular place in everyday life.",positions:Object.freeze({gain:0.42,feltThreshold:-0.97,persistence:0.95})}),
      Object.freeze({variantId:"attachment_proximity_10",orientation:"reciprocal_contact",text:"A long pause in an established mutual connection is felt as the missing rhythm of response.",positions:Object.freeze({gain:-0.94,feltThreshold:0.33,persistence:-0.21})}),
    ]),
  }),
  Object.freeze({
    family:"closure",kind:"triggered",
    orientations:Object.freeze(["decisions","tasks","answers_owed"]),
    variants:Object.freeze([
      Object.freeze({variantId:"closure_01",orientation:"decisions",text:"When an important choice remains undecided, attention keeps returning to the branching alternatives as an open shape that has not settled.",positions:Object.freeze({gain:-0.54,feltThreshold:0.22,persistence:-0.39})}),
      Object.freeze({variantId:"closure_02",orientation:"decisions",text:"An unresolved decision occupies a distinct place in awareness, like a question that has not yet acquired an answer.",positions:Object.freeze({gain:-0.37,feltThreshold:-0.25,persistence:-0.24})}),
      Object.freeze({variantId:"closure_03",orientation:"decisions",text:"When a personally owned decision remains open, the competing possibilities continue to register as an unfinished internal movement.",positions:Object.freeze({gain:-0.16,feltThreshold:-0.63,persistence:0.43})}),
      Object.freeze({variantId:"closure_04",orientation:"decisions",text:"A choice left between alternatives creates a felt incompleteness around the act of choosing, separate from the practical work that may follow.",positions:Object.freeze({gain:0.27,feltThreshold:-0.92,persistence:0.91})}),
      Object.freeze({variantId:"closure_05",orientation:"tasks",text:"An active task left unfinished draws bodily attention toward the point where the work stopped.",positions:Object.freeze({gain:0.88,feltThreshold:0.77,persistence:-0.62})}),
      Object.freeze({variantId:"closure_06",orientation:"tasks",text:"Uncompleted work registers as an interrupted movement, with attention returning to the next concrete step rather than to a choice among possibilities.",positions:Object.freeze({gain:-0.37,feltThreshold:-0.25,persistence:-0.24})}),
      Object.freeze({variantId:"closure_07",orientation:"tasks",text:"An unfinished activity remains present in attention through the visible or remembered materials of the work itself.",positions:Object.freeze({gain:-0.31,feltThreshold:-0.17,persistence:-0.93})}),
      Object.freeze({variantId:"closure_08",orientation:"answers_owed",text:"A specific unanswered request from another person registers as an unreturned signal, drawing attention toward the absent reply.",positions:Object.freeze({gain:0.94,feltThreshold:-0.05,persistence:0.94})}),
      Object.freeze({variantId:"closure_09",orientation:"answers_owed",text:"When a response is awaited, the open exchange remains perceptible as a gap between receiving a question and answering it.",positions:Object.freeze({gain:-0.98,feltThreshold:0.91,persistence:0.57})}),
      Object.freeze({variantId:"closure_10",orientation:"answers_owed",text:"An answer still owed draws attention toward the unfinished exchange rather than an unrelated task.",positions:Object.freeze({gain:0.52,feltThreshold:0.32,persistence:-0.59})}),
    ]),
  }),
  Object.freeze({
    family:"verification_itch",kind:"triggered",
    orientations:Object.freeze(["unresolved_claim","untested_assumption","conflicting_evidence"]),
    variants:Object.freeze([
      Object.freeze({variantId:"verification_itch_01",orientation:"unresolved_claim",text:"An unverified claim returns to attention as an unsettled question about what happened.",positions:Object.freeze({gain:0.31,feltThreshold:-0.83,persistence:0.96})}),
      Object.freeze({variantId:"verification_itch_02",orientation:"untested_assumption",text:"An explicitly noted assumption without a test registers as a missing point of contact with reality.",positions:Object.freeze({gain:0.26,feltThreshold:0.61,persistence:0.57})}),
      Object.freeze({variantId:"verification_itch_03",orientation:"conflicting_evidence",text:"Two retained observations that disagree keep attention moving between them without a settled fit.",positions:Object.freeze({gain:-0.92,feltThreshold:0.35,persistence:-0.03})}),
      Object.freeze({variantId:"verification_itch_04",orientation:"unresolved_claim",text:"A pending assertion whose source remains unexamined draws attention back to the gap in knowing.",positions:Object.freeze({gain:-0.86,feltThreshold:-0.15,persistence:-0.53})}),
      Object.freeze({variantId:"verification_itch_05",orientation:"untested_assumption",text:"A decision resting on an untried premise carries a felt edge around the absence of a check.",positions:Object.freeze({gain:0.03,feltThreshold:0.24,persistence:-0.82})}),
      Object.freeze({variantId:"verification_itch_06",orientation:"conflicting_evidence",text:"Two accounts pointing in opposite directions keep the unresolved mismatch vivid in attention.",positions:Object.freeze({gain:0.93,feltThreshold:0.92,persistence:-0.23})}),
      Object.freeze({variantId:"verification_itch_07",orientation:"unresolved_claim",text:"An earlier unconfirmed account periodically resurfaces as a question still awaiting resolution.",positions:Object.freeze({gain:0.37,feltThreshold:-0.02,persistence:-0.41})}),
      Object.freeze({variantId:"verification_itch_08",orientation:"untested_assumption",text:"An assumption named in a prior choice becomes felt again as the missing experiment beneath that choice.",positions:Object.freeze({gain:-0.9,feltThreshold:-0.22,persistence:-0.93})}),
      Object.freeze({variantId:"verification_itch_09",orientation:"conflicting_evidence",text:"A pair of inconsistent witnesses occupies attention as a tension between two concrete traces.",positions:Object.freeze({gain:0.26,feltThreshold:0.61,persistence:0.57})}),
      Object.freeze({variantId:"verification_itch_10",orientation:"unresolved_claim",text:"An outstanding factual claim continues to attract attention to the difference between saying and knowing.",positions:Object.freeze({gain:-0.04,feltThreshold:-0.94,persistence:0.71})}),
    ]),
  }),
  Object.freeze({
    family:"standing_flare",kind:"triggered",
    orientations:Object.freeze(["public_correction","refusal_by_close_person","exclusion"]),
    variants:Object.freeze([
      Object.freeze({variantId:"standing_flare_01",orientation:"public_correction",text:"Being corrected in front of others brings a bodily awareness of the correction's public setting.",positions:Object.freeze({gain:-0.02,feltThreshold:0.94,persistence:0.93})}),
      Object.freeze({variantId:"standing_flare_02",orientation:"public_correction",text:"During a witnessed correction, attention expands from the words of correction to the fact that others heard them.",positions:Object.freeze({gain:-0.43,feltThreshold:0.78,persistence:-0.73})}),
      Object.freeze({variantId:"standing_flare_03",orientation:"public_correction",text:"A public correction creates a social jolt that gathers attention around the exposed moment and its acknowledged audience.",positions:Object.freeze({gain:0.47,feltThreshold:0.24,persistence:0.64})}),
      Object.freeze({variantId:"standing_flare_04",orientation:"public_correction",text:"After a witnessed correction, the body registers the difference between being addressed privately and being corrected before others.",positions:Object.freeze({gain:0.41,feltThreshold:-0.19,persistence:0.89})}),
      Object.freeze({variantId:"standing_flare_05",orientation:"refusal_by_close_person",text:"A refusal from someone with an established close bond registers as a distinct disruption in expected interpersonal contact.",positions:Object.freeze({gain:-0.43,feltThreshold:0.78,persistence:-0.73})}),
      Object.freeze({variantId:"standing_flare_06",orientation:"refusal_by_close_person",text:"When a close person's reply is a refusal, attention turns toward the mismatch between familiar connection and the present boundary.",positions:Object.freeze({gain:0.42,feltThreshold:-0.43,persistence:-0.98})}),
      Object.freeze({variantId:"standing_flare_07",orientation:"refusal_by_close_person",text:"A close person's refusal produces a bodily awareness of distance within an otherwise familiar relationship.",positions:Object.freeze({gain:-0.55,feltThreshold:-0.78,persistence:-0.07})}),
      Object.freeze({variantId:"standing_flare_08",orientation:"exclusion",text:"Being explicitly excluded from an anticipated role registers as an interrupted social approach toward that activity.",positions:Object.freeze({gain:-0.51,feltThreshold:-0.27,persistence:-0.67})}),
      Object.freeze({variantId:"standing_flare_09",orientation:"exclusion",text:"When an expected opening is closed specifically to the self, attention gathers around the boundary that now separates participation from exclusion.",positions:Object.freeze({gain:0.92,feltThreshold:-0.96,persistence:-0.49})}),
      Object.freeze({variantId:"standing_flare_10",orientation:"exclusion",text:"Exclusion from a social place registers as a bodily sense of belonging suddenly slipping beyond reach.",positions:Object.freeze({gain:-0.95,feltThreshold:0.33,persistence:0.92})}),
    ]),
  }),
  Object.freeze({
    family:"mastery_itch",kind:"directional",
    orientations:Object.freeze(["technique","unfinished_work","repeated_practice","interrupted_learning"]),
    variants:Object.freeze([
      Object.freeze({variantId:"mastery_itch_01",orientation:"technique",text:"An imperfect movement in a practiced skill leaves the body poised to feel the next more precise repetition.",positions:Object.freeze({gain:-0.72,feltThreshold:-0.82,persistence:0.2})}),
      Object.freeze({variantId:"mastery_itch_02",orientation:"unfinished_work",text:"A partially made object draws attention toward the untouched portion and its possible completion.",positions:Object.freeze({gain:0.25,feltThreshold:0.16,persistence:0.26})}),
      Object.freeze({variantId:"mastery_itch_03",orientation:"repeated_practice",text:"A familiar rehearsal leaves an anticipatory pull toward another encounter with the same pattern.",positions:Object.freeze({gain:-0.23,feltThreshold:0.61,persistence:0.88})}),
      Object.freeze({variantId:"mastery_itch_04",orientation:"interrupted_learning",text:"Learning halted before understanding settles creates an attentive reach toward the missing connection.",positions:Object.freeze({gain:-0.98,feltThreshold:0.85,persistence:-0.56})}),
      Object.freeze({variantId:"mastery_itch_05",orientation:"technique",text:"A recent failed movement lingers bodily as a shape the hands want to try once more.",positions:Object.freeze({gain:0.33,feltThreshold:-0.09,persistence:-0.35})}),
      Object.freeze({variantId:"mastery_itch_06",orientation:"unfinished_work",text:"An incomplete creation remains felt through the tools and materials that would resume it.",positions:Object.freeze({gain:-0.09,feltThreshold:-0.74,persistence:0.98})}),
      Object.freeze({variantId:"mastery_itch_07",orientation:"repeated_practice",text:"A recurring practiced action carries a bodily expectation for another session of its rhythm.",positions:Object.freeze({gain:0.3,feltThreshold:-0.5,persistence:-0.23})}),
      Object.freeze({variantId:"mastery_itch_08",orientation:"interrupted_learning",text:"A paused lesson leaves attention at the exact point where the explanation broke off.",positions:Object.freeze({gain:0.94,feltThreshold:-0.94,persistence:-0.98})}),
      Object.freeze({variantId:"mastery_itch_09",orientation:"technique",text:"A technique not yet fluent registers as an unfinished coordination among its component motions.",positions:Object.freeze({gain:0.25,feltThreshold:0.16,persistence:0.26})}),
      Object.freeze({variantId:"mastery_itch_10",orientation:"repeated_practice",text:"After many repetitions, a practiced sequence returns as a felt anticipation of its next turn.",positions:Object.freeze({gain:-0.62,feltThreshold:0.97,persistence:0.46})}),
    ]),
  }),
]);
const URGE_LIBRARY_V3_FAMILIES=Object.freeze(URGE_LIBRARY_V2_FAMILIES.map(family=>
  family.family!=="exploration"?family:Object.freeze({
    ...family,variants:Object.freeze(family.variants.map(variant=>
      variant.variantId!=="exploration_01"?variant:Object.freeze({
        ...variant,text:"Familiar paths begin to feel narrow, and attention stretches beyond the usual streets toward an unfamiliar turn.",
      }))),
  })));
// The social Body (ADR-0036): what social exposure costs this Body and where
// it recovers, and what it counts as evidence that a person is safe.
const SOCIAL_BODY_FAMILIES=Object.freeze([
  Object.freeze({
    family:"social_energy",kind:"directional",
    orientations:Object.freeze(["company","quiet_company","solitude","doing"]),
    variants:Object.freeze([
      Object.freeze({variantId:"social_energy_01",orientation:"company",text:"After long talk with others, the body still hums with their voices and seems to gather strength from the next exchange rather than from quiet.",positions:Object.freeze({gain:-0.88,feltThreshold:-0.35,persistence:0.21})}),
      Object.freeze({variantId:"social_energy_02",orientation:"company",text:"Being among animated people lifts the body's pace, and a long silence afterward feels like a reserve left to run down.",positions:Object.freeze({gain:0.4,feltThreshold:-0.22,persistence:0.15})}),
      Object.freeze({variantId:"social_energy_03",orientation:"company",text:"Even when tired, the presence of lively company seems to restore what an afternoon alone would not.",positions:Object.freeze({gain:0.3,feltThreshold:0.12,persistence:-0.91})}),
      Object.freeze({variantId:"social_energy_04",orientation:"quiet_company",text:"After much talk, the body seeks to stay near others while the words stop, settling into a shared silence.",positions:Object.freeze({gain:0.91,feltThreshold:-0.9,persistence:0.55})}),
      Object.freeze({variantId:"social_energy_05",orientation:"quiet_company",text:"Talk wears the body down sooner than presence does, and rest comes from sitting near people without having to answer them.",positions:Object.freeze({gain:0.4,feltThreshold:-0.22,persistence:0.15})}),
      Object.freeze({variantId:"social_energy_06",orientation:"quiet_company",text:"A room of others quietly at work steadies the body more than either an empty room or a conversation.",positions:Object.freeze({gain:-0.62,feltThreshold:0.47,persistence:-0.4})}),
      Object.freeze({variantId:"social_energy_07",orientation:"solitude",text:"Each exchange draws a little from a reserve that only time alone refills, and the reserve is felt well before it empties.",positions:Object.freeze({gain:0.62,feltThreshold:0.88,persistence:0.93})}),
      Object.freeze({variantId:"social_energy_08",orientation:"solitude",text:"After company, even pleasant company, the body leans toward a closed door and an unoccupied space.",positions:Object.freeze({gain:-0.45,feltThreshold:-0.6,persistence:-0.3})}),
      Object.freeze({variantId:"social_energy_09",orientation:"doing",text:"When talk has gone on long enough, the hands and eyes reach for a task, and absorption in it restores what speaking used.",positions:Object.freeze({gain:-0.71,feltThreshold:0.71,persistence:-0.66})}),
      Object.freeze({variantId:"social_energy_10",orientation:"doing",text:"Recovery from company comes through a book, a walk or some absorbing work rather than through stillness.",positions:Object.freeze({gain:0.55,feltThreshold:0.05,persistence:0.33})}),
    ]),
  }),
  Object.freeze({
    family:"trust",kind:"directional",
    orientations:Object.freeze(["reliability","warmth","reciprocity","familiarity"]),
    variants:Object.freeze([
      Object.freeze({variantId:"trust_01",orientation:"reliability",text:"Ease with another person settles in only after they have done what they said they would, and it loosens quickly when they do not.",positions:Object.freeze({gain:0.92,feltThreshold:0.3,persistence:-0.88})}),
      Object.freeze({variantId:"trust_02",orientation:"reliability",text:"A promise kept by someone relaxes the guard against them more than any kindness of manner.",positions:Object.freeze({gain:-0.3,feltThreshold:0.18,persistence:0.27})}),
      Object.freeze({variantId:"trust_03",orientation:"reliability",text:"The body keeps a quiet tally of who arrives when they said they would, and calm gathers around those who do.",positions:Object.freeze({gain:-0.55,feltThreshold:-0.87,persistence:0.61})}),
      Object.freeze({variantId:"trust_04",orientation:"warmth",text:"When someone could have answered coldly and did not, the guard against them lowers a little.",positions:Object.freeze({gain:-0.86,feltThreshold:0.64,persistence:-0.35})}),
      Object.freeze({variantId:"trust_05",orientation:"warmth",text:"Gentleness offered at a vulnerable moment registers as safety long after the words themselves are forgotten.",positions:Object.freeze({gain:-0.3,feltThreshold:0.18,persistence:0.27})}),
      Object.freeze({variantId:"trust_06",orientation:"warmth",text:"A sharp or dismissive reply leaves a lasting wariness, while patience with a mistake opens the body toward the person.",positions:Object.freeze({gain:0.71,feltThreshold:-0.45,persistence:0.94})}),
      Object.freeze({variantId:"trust_07",orientation:"reciprocity",text:"Safety with someone grows as giving and receiving between them come out roughly even.",positions:Object.freeze({gain:0.44,feltThreshold:0.9,persistence:-0.15})}),
      Object.freeze({variantId:"trust_08",orientation:"reciprocity",text:"Being answered, helped or listened to in return eases the body, while one-sided exchanges leave it braced.",positions:Object.freeze({gain:-0.2,feltThreshold:-0.12,persistence:0.05})}),
      Object.freeze({variantId:"trust_09",orientation:"familiarity",text:"A person seen often without incident soon stops registering as a possible threat, even before any word is exchanged.",positions:Object.freeze({gain:0.58,feltThreshold:-0.7,persistence:-0.52})}),
      Object.freeze({variantId:"trust_10",orientation:"familiarity",text:"Ease comes slowly with repeated presence, and an unknown face keeps the body alert however friendly it seems.",positions:Object.freeze({gain:-0.4,feltThreshold:-0.08,persistence:-0.2})}),
    ]),
  }),
]);
const URGE_LIBRARY_V4_FAMILIES=Object.freeze([...URGE_LIBRARY_V3_FAMILIES,...SOCIAL_BODY_FAMILIES]);
// Status and conflict (ADR-0037): a place among others (with an inherited
// lean in how this Body places itself, selfRegard, on this family only), the
// Body's answer to a threat, and the weight of having done harm.
const STATUS_AND_CONFLICT_FAMILIES=Object.freeze([
  Object.freeze({
    family:"standing",kind:"directional",
    orientations:Object.freeze(["recognition","deference","competence","belonging"]),
    variants:Object.freeze([
      Object.freeze({variantId:"standing_01",orientation:"recognition",text:"When something one has said or made is passed over in a group, attention stays on the moment it went unacknowledged.",positions:Object.freeze({gain:0.88,feltThreshold:-0.4,persistence:0.3,selfRegard:0.5})}),
      Object.freeze({variantId:"standing_02",orientation:"recognition",text:"Hearing one's own name attached to an idea brings a warm settling, and hearing it credited to someone else brings a small jolt.",positions:Object.freeze({gain:-0.45,feltThreshold:0.22,persistence:-0.6,selfRegard:-0.3})}),
      Object.freeze({variantId:"standing_03",orientation:"recognition",text:"In company, the body keeps track of whose words are taken up and whose are left lying.",positions:Object.freeze({gain:-0.2,feltThreshold:0.9,persistence:0.55,selfRegard:-0.88})}),
      Object.freeze({variantId:"standing_04",orientation:"deference",text:"When others pause to hear one out, the body eases, and when they talk on regardless, it tightens.",positions:Object.freeze({gain:-0.86,feltThreshold:-0.7,persistence:0.88,selfRegard:0.15})}),
      Object.freeze({variantId:"standing_05",orientation:"deference",text:"In a disagreement, the body registers who gives way first, and holding one's ground brings a steadying warmth.",positions:Object.freeze({gain:-0.45,feltThreshold:0.22,persistence:-0.6,selfRegard:-0.3})}),
      Object.freeze({variantId:"standing_06",orientation:"deference",text:"Being followed in a small choice, such as where to sit or what to read next, settles the body more than being agreed with in words.",positions:Object.freeze({gain:0.95,feltThreshold:0.48,persistence:-0.25,selfRegard:0.88})}),
      Object.freeze({variantId:"standing_07",orientation:"competence",text:"Being asked for help with something one knows well brings a quiet straightening of the body.",positions:Object.freeze({gain:0.6,feltThreshold:-0.92,persistence:-0.88,selfRegard:0.35})}),
      Object.freeze({variantId:"standing_08",orientation:"competence",text:"Being corrected on a matter one knows lands harder in the body than being corrected on something new.",positions:Object.freeze({gain:-0.3,feltThreshold:0.65,persistence:0.1,selfRegard:-0.6})}),
      Object.freeze({variantId:"standing_09",orientation:"belonging",text:"Being expected among a group, missed when absent and greeted on arrival, steadies the body like solid ground.",positions:Object.freeze({gain:-0.7,feltThreshold:-0.1,persistence:0.62,selfRegard:0.15})}),
      Object.freeze({variantId:"standing_10",orientation:"belonging",text:"Standing at the edge of a group that has closed its circle draws the body's attention to the gap.",positions:Object.freeze({gain:0.45,feltThreshold:-0.33,persistence:-0.7,selfRegard:-0.1})}),
    ]),
  }),
  Object.freeze({
    family:"provocation",kind:"directional",
    orientations:Object.freeze(["confront","withdraw","appease","deflect"]),
    variants:Object.freeze([
      Object.freeze({variantId:"provocation_01",orientation:"confront",text:"After a sting from someone, heat rises toward them and the body readies to answer in kind.",positions:Object.freeze({gain:0.92,feltThreshold:-0.85,persistence:0.4})}),
      Object.freeze({variantId:"provocation_02",orientation:"confront",text:"When pushed, the body leans forward rather than back, and the words to push back come quickly.",positions:Object.freeze({gain:-0.35,feltThreshold:0.3,persistence:-0.55})}),
      Object.freeze({variantId:"provocation_03",orientation:"confront",text:"A slight left unanswered keeps the body tense until it has been met.",positions:Object.freeze({gain:-0.4,feltThreshold:0.6,persistence:0.9})}),
      Object.freeze({variantId:"provocation_04",orientation:"withdraw",text:"After a sharp word, the body wants distance first, and the room seems to narrow until it can leave.",positions:Object.freeze({gain:0.55,feltThreshold:0.15,persistence:-0.9})}),
      Object.freeze({variantId:"provocation_05",orientation:"withdraw",text:"When someone turns hostile, warmth drains from the body and it goes still and cool toward them.",positions:Object.freeze({gain:-0.88,feltThreshold:-0.45,persistence:0.25})}),
      Object.freeze({variantId:"provocation_06",orientation:"withdraw",text:"Provocation sends the body inward, toward silence, rather than toward the person who caused it.",positions:Object.freeze({gain:0.2,feltThreshold:0.88,persistence:-0.15})}),
      Object.freeze({variantId:"provocation_07",orientation:"appease",text:"When tension rises between people, the body reaches to soften it before anything else.",positions:Object.freeze({gain:-0.35,feltThreshold:0.3,persistence:-0.55})}),
      Object.freeze({variantId:"provocation_08",orientation:"appease",text:"After friction with someone, the body stays restless until the other seems at ease again.",positions:Object.freeze({gain:0.5,feltThreshold:-0.62,persistence:0.35})}),
      Object.freeze({variantId:"provocation_09",orientation:"deflect",text:"In a tense moment, a lightness rises in the body and reaches for something to laugh at.",positions:Object.freeze({gain:-0.6,feltThreshold:-0.2,persistence:-0.7})}),
      Object.freeze({variantId:"provocation_10",orientation:"deflect",text:"When a conversation turns sharp, attention slides sideways toward another subject.",positions:Object.freeze({gain:0.45,feltThreshold:-0.1,persistence:0.2})}),
    ]),
  }),
  Object.freeze({
    family:"remorse",kind:"triggered",
    orientations:Object.freeze(["broken_faith","harshness","exclusion"]),
    variants:Object.freeze([
      Object.freeze({variantId:"remorse_01",orientation:"broken_faith",text:"After failing to do what one said one would, the body carries a weight that returns whenever the other person comes to mind.",positions:Object.freeze({gain:0.9,feltThreshold:0.35,persistence:-0.4})}),
      Object.freeze({variantId:"remorse_02",orientation:"broken_faith",text:"A broken promise sits in the body as an unfinished act that pulls toward setting it right.",positions:Object.freeze({gain:-0.5,feltThreshold:-0.88,persistence:0.6})}),
      Object.freeze({variantId:"remorse_03",orientation:"broken_faith",text:"Having let someone down, the body tends to turn away from meeting them.",positions:Object.freeze({gain:0.3,feltThreshold:0.15,persistence:0.92})}),
      Object.freeze({variantId:"remorse_04",orientation:"broken_faith",text:"The memory of a missed meeting returns with a small sinking in the chest.",positions:Object.freeze({gain:-0.65,feltThreshold:0.55,persistence:-0.2})}),
      Object.freeze({variantId:"remorse_05",orientation:"harshness",text:"After speaking sharply, the other person's face stays with the body long after the words.",positions:Object.freeze({gain:-0.25,feltThreshold:-0.3,persistence:-0.65})}),
      Object.freeze({variantId:"remorse_06",orientation:"harshness",text:"A sharp word one has spoken echoes back as discomfort once the heat has passed.",positions:Object.freeze({gain:0.7,feltThreshold:0.9,persistence:0.1})}),
      Object.freeze({variantId:"remorse_07",orientation:"harshness",text:"Seeing hurt in someone after one's own words brings a quick drop in the body's warmth.",positions:Object.freeze({gain:-0.86,feltThreshold:-0.15,persistence:0.45})}),
      Object.freeze({variantId:"remorse_08",orientation:"exclusion",text:"Having left someone out, the body keeps returning to the place where they were not.",positions:Object.freeze({gain:-0.25,feltThreshold:-0.3,persistence:-0.65})}),
      Object.freeze({variantId:"remorse_09",orientation:"exclusion",text:"Seeing someone at the edge of a group one belongs to brings an uneasy pull to make room.",positions:Object.freeze({gain:0.55,feltThreshold:-0.6,persistence:-0.88})}),
      Object.freeze({variantId:"remorse_10",orientation:"exclusion",text:"Remembering a time one shut someone out brings a dull heaviness.",positions:Object.freeze({gain:0.1,feltThreshold:0.4,persistence:0.3})}),
    ]),
  }),
]);
const URGE_LIBRARY_V5_FAMILIES=Object.freeze([...URGE_LIBRARY_V4_FAMILIES,...STATUS_AND_CONFLICT_FAMILIES]);
// Library v6 (ADR-0037 C3b): standing gains a second position of its own,
// stubbornness, how far this Body lets the way it is treated revise where it
// holds it stands. It is unrelated to persistence and to selfRegard: a proud
// Body may be reasonable, a modest one stubborn.
const STUBBORNNESS=Object.freeze({standing_01:0.86,standing_02:-0.3,standing_03:-0.05,standing_04:0.45,
  standing_05:-0.3,standing_06:-0.65,standing_07:0.25,standing_08:0.1,standing_09:-0.9,standing_10:0.62});
const URGE_LIBRARY_V6_FAMILIES=Object.freeze(URGE_LIBRARY_V5_FAMILIES.map(family=>family.family!=="standing"?family
  :Object.freeze({...family,variants:Object.freeze(family.variants.map(variant=>Object.freeze({...variant,
    positions:Object.freeze({...variant.positions,stubbornness:STUBBORNNESS[variant.variantId]})})))})));
// Library v7 (ADR-0038 B5, Guy, November 25): mood, the wide effect of a
// feeling. What is felt toward someone or something also spills, in part,
// into a general tone that colours what comes next and fades back in hours.
// G is how far a feeling spreads, T how soon a mood is noticed, P how long
// it lingers; the direction is what this Body's mood is most moved by: what
// happens with people, what it does and learns, or everything alike.
const MOOD_FAMILY=Object.freeze({
  family:"mood",kind:"directional",
  orientations:Object.freeze(["people","doing","everything"]),
  variants:Object.freeze([
    Object.freeze({variantId:"mood_01",orientation:"people",text:"A cold word from one person in the morning still weighs on the body at a meal with others hours later.",positions:Object.freeze({gain:0.9,feltThreshold:-0.4,persistence:0.3})}),
    Object.freeze({variantId:"mood_02",orientation:"people",text:"After a warm exchange, the body carries a lightness into whatever comes next.",positions:Object.freeze({gain:-0.5,feltThreshold:0.25,persistence:-0.6})}),
    Object.freeze({variantId:"mood_03",orientation:"people",text:"A slight from one person leaves the body braced against the next person too.",positions:Object.freeze({gain:0.3,feltThreshold:0.9,persistence:-0.2})}),
    Object.freeze({variantId:"mood_04",orientation:"people",text:"Being met kindly by someone loosens the body toward everyone else nearby.",positions:Object.freeze({gain:-0.6,feltThreshold:-0.7,persistence:0.88})}),
    Object.freeze({variantId:"mood_05",orientation:"doing",text:"When something one is doing goes well, the lift of it stays in the body through the rest of the day.",positions:Object.freeze({gain:-0.5,feltThreshold:0.25,persistence:-0.6})}),
    Object.freeze({variantId:"mood_06",orientation:"doing",text:"A task that goes wrong leaves a heaviness in the body that colours what follows.",positions:Object.freeze({gain:0.7,feltThreshold:-0.92,persistence:-0.88})}),
    Object.freeze({variantId:"mood_07",orientation:"doing",text:"Learning something new brightens the body in a way that spills over onto other things.",positions:Object.freeze({gain:-0.3,feltThreshold:0.6,persistence:0.15})}),
    Object.freeze({variantId:"mood_08",orientation:"everything",text:"A good or bad turn of any kind settles over the body for some hours afterward.",positions:Object.freeze({gain:0.45,feltThreshold:-0.15,persistence:0.62})}),
    Object.freeze({variantId:"mood_09",orientation:"everything",text:"Whatever has just happened, pleasant or not, lingers in the body as a general tone.",positions:Object.freeze({gain:-0.88,feltThreshold:0.45,persistence:-0.3})}),
    Object.freeze({variantId:"mood_10",orientation:"everything",text:"The body's general tone shifts with each small event of the day and then drifts back.",positions:Object.freeze({gain:0.2,feltThreshold:-0.33,persistence:0.55})}),
  ]),
});
const URGE_LIBRARY_V7_FAMILIES=Object.freeze([...URGE_LIBRARY_V6_FAMILIES,MOOD_FAMILY]);
// Library v8 (ADR-0050, Guy, December 17): stability, the global Body sense of
// predictability and dependability across known people, places and commitments.
// Unknown is not unstable: stability responds strictly to sequential surprise
// in an already-observed target. G is how strongly unpredictability unsettles,
// T how small a swing registers, P how slowly uncertainty settles back.
const STABILITY_FAMILY=Object.freeze({
  family:"stability",kind:"directional",
  orientations:Object.freeze(["people","places","commitments"]),
  variants:Object.freeze([
    Object.freeze({variantId:"stability_01",orientation:"people",text:"When someone swings between warmth and coldness, the body tightens quickly and stays guarded long after.",positions:Object.freeze({gain:0.9,feltThreshold:-0.45,persistence:0.55})}),
    Object.freeze({variantId:"stability_02",orientation:"people",text:"Changes in how someone shows up unsettle the body only lightly and pass quickly once they settle.",positions:Object.freeze({gain:-0.5,feltThreshold:0.25,persistence:-0.6})}),
    Object.freeze({variantId:"stability_03",orientation:"people",text:"Small shifts in another person go unnoticed, yet repeated swings leave a lasting hesitation to rely on them.",positions:Object.freeze({gain:0.3,feltThreshold:0.88,persistence:0.86})}),
    Object.freeze({variantId:"stability_04",orientation:"people",text:"The body catches uneven conduct early yet takes changeable people in stride without holding on to unease.",positions:Object.freeze({gain:-0.65,feltThreshold:-0.55,persistence:-0.88})}),
    Object.freeze({variantId:"stability_05",orientation:"places",text:"A place whose atmosphere shifts from calm to harsh unsettles the body lightly and passes quickly once it steadies.",positions:Object.freeze({gain:-0.5,feltThreshold:0.25,persistence:-0.6})}),
    Object.freeze({variantId:"stability_06",orientation:"places",text:"Even small swings in how a familiar place feels put the body on edge until it steadies again.",positions:Object.freeze({gain:0.72,feltThreshold:-0.9,persistence:0.25})}),
    Object.freeze({variantId:"stability_07",orientation:"places",text:"Unpredictable surroundings rarely disturb the body unless a place swings sharply again and again.",positions:Object.freeze({gain:-0.35,feltThreshold:0.62,persistence:0.42})}),
    Object.freeze({variantId:"stability_08",orientation:"commitments",text:"When promises and arrangements turn erratic, the body grows cautious and slow to count on them again.",positions:Object.freeze({gain:0.55,feltThreshold:0.12,persistence:0.72})}),
    Object.freeze({variantId:"stability_09",orientation:"commitments",text:"The body takes uneven follow-through in stride and recovers its footing quickly once things steady.",positions:Object.freeze({gain:-0.88,feltThreshold:0.4,persistence:-0.45})}),
    Object.freeze({variantId:"stability_10",orientation:"commitments",text:"Uneven follow-through registers steadily in the body and gradually eases when dependability returns.",positions:Object.freeze({gain:0.25,feltThreshold:-0.35,persistence:0.18})}),
  ]),
});
export const URGE_FAMILIES=Object.freeze([...URGE_LIBRARY_V7_FAMILIES,STABILITY_FAMILY]);
const libraryDigest=families=>"sha256:"+createHash("sha256")
  .update(JSON.stringify(families)).digest("hex");
export const URGE_LIBRARY_V2_DIGEST=libraryDigest(URGE_LIBRARY_V2_FAMILIES);
export const URGE_LIBRARY_DIGEST=libraryDigest(URGE_FAMILIES);
export const URGE_LIBRARIES=Object.freeze({
  "2":Object.freeze({families:URGE_LIBRARY_V2_FAMILIES,digest:URGE_LIBRARY_V2_DIGEST}),
  "3":Object.freeze({families:URGE_LIBRARY_V3_FAMILIES,digest:libraryDigest(URGE_LIBRARY_V3_FAMILIES)}),
  "4":Object.freeze({families:URGE_LIBRARY_V4_FAMILIES,digest:libraryDigest(URGE_LIBRARY_V4_FAMILIES)}),
  "5":Object.freeze({families:URGE_LIBRARY_V5_FAMILIES,digest:libraryDigest(URGE_LIBRARY_V5_FAMILIES)}),
  "6":Object.freeze({families:URGE_LIBRARY_V6_FAMILIES,digest:libraryDigest(URGE_LIBRARY_V6_FAMILIES)}),
  "7":Object.freeze({families:URGE_LIBRARY_V7_FAMILIES,digest:libraryDigest(URGE_LIBRARY_V7_FAMILIES)}),
  "8":Object.freeze({families:URGE_FAMILIES,digest:URGE_LIBRARY_DIGEST}),
});
export const URGE_FAMILY_BY_NAME=new Map(URGE_FAMILIES.map(family=>[family.family,family]));
export const SPECIES_STANDARD_ORIENTATION=Object.freeze(Object.fromEntries(
  URGE_FAMILIES.map(family=>[family.family,family.kind==="triggered"?"all": "undirected"]),
));

export function selectedUrgesForBirth(requestId) {
  if(typeof requestId!=="string"||!requestId.trim())throw new TypeError("urge birth requestId is required");
  const selected=URGE_FAMILIES.map(family=>{
    const hash=createHash("sha256").update(`fibre-urge-v2:${requestId}:${family.family}`).digest("hex");
    return family.variants[Number.parseInt(hash.slice(0,12),16)%family.variants.length];
  });
  const values=selected.map(variant=>variant.text);
  const variantIds=selected.map(variant=>variant.variantId);
  const originMaterial={
    kind:"urge_library",libraryId:"fibre_urge_loci",libraryVersion:URGE_LIBRARY_VERSION,
    libraryDigest:URGE_LIBRARY_DIGEST,selectionPolicy:"sha256_per_family_v2",variantIds,
    selectionDigest:"sha256:"+createHash("sha256").update(JSON.stringify({
      requestId,libraryId:"fibre_urge_loci",libraryVersion:URGE_LIBRARY_VERSION,
      libraryDigest:URGE_LIBRARY_DIGEST,variantIds,values,
    })).digest("hex"),
  };
  return Object.freeze({values:Object.freeze(values),originMaterial:Object.freeze(originMaterial)});
}

export function urgeVariantsFromGenome(genome){
  const origin=genome?.header?.originMaterial;
  if(origin?.kind!=="urge_library")return null;
  const library=Object.hasOwn(URGE_LIBRARIES,origin.libraryVersion)
    ?URGE_LIBRARIES[origin.libraryVersion]:null;
  if(!library||origin.libraryDigest!==library.digest
    ||origin.variantIds?.length!==library.families.length||genome.loci?.length!==library.families.length)
    throw new TypeError("urge genome library mismatch");
  return Object.freeze(library.families.map((family,index)=>{
    const variant=family.variants.find(value=>value.variantId===origin.variantIds[index]);
    if(!variant||genome.loci[index].value!==variant.text)
      throw new TypeError("urge locus does not match frozen library");
    return Object.freeze({family:family.family,kind:family.kind,orientation:variant.orientation,positions:variant.positions});
  }));
}

// Late expression (ADR-0036): when the World begins to use a family that a
// Thread's Body has never expressed, the locus is drawn once from the
// Thread's own genome digest, never from its character or behaviour. A
// species default is not a gene, so a family already expressed is never
// redrawn, and a Thread with no urge loci expresses every family.
// When a library adds a position to a family a Body already expressed, the
// Body receives it from its own variant, recognised by what it already
// carries (orientation and every earlier position); nothing is redrawn.
export function lateExpressedPositions({urgeProjection=null,libraryVersion=URGE_LIBRARY_VERSION}){
  const library=Object.hasOwn(URGE_LIBRARIES,libraryVersion)?URGE_LIBRARIES[libraryVersion]:null;
  if(library===null)throw new TypeError("unknown urge library");
  return Object.freeze((urgeProjection??[]).flatMap(locus=>{
    const family=library.families.find(item=>item.family===locus.family);
    const own=family?.variants.filter(variant=>variant.orientation===locus.orientation
      &&Object.entries(locus.positions??{}).every(([name,value])=>variant.positions[name]===value))??[];
    if(own.length!==1)return [];
    const added=Object.keys(own[0].positions).filter(name=>!Object.hasOwn(locus.positions??{},name));
    return added.length===0?[]:[Object.freeze({family:locus.family,variantId:own[0].variantId,
      positions:Object.freeze(Object.fromEntries(added.map(name=>[name,own[0].positions[name]])))})];
  }));
}

export function lateExpressedUrges({urgeProjection=null,genomeDigest,libraryVersion=URGE_LIBRARY_VERSION}){
  if(typeof genomeDigest!=="string"||!/^sha256:[0-9a-f]{64}$/u.test(genomeDigest))
    throw new TypeError("late expression needs the Thread's genome digest");
  const library=Object.hasOwn(URGE_LIBRARIES,libraryVersion)?URGE_LIBRARIES[libraryVersion]:null;
  if(library===null)throw new TypeError("unknown urge library");
  const expressed=new Set((urgeProjection??[]).map(item=>item.family));
  return Object.freeze(library.families.filter(family=>!expressed.has(family.family)).map(family=>{
    const hash=createHash("sha256").update(`fibre-urge-expression:${genomeDigest}:${family.family}`).digest("hex");
    const variant=family.variants[Number.parseInt(hash.slice(0,12),16)%family.variants.length];
    return Object.freeze({family:family.family,kind:family.kind,variantId:variant.variantId,
      text:variant.text,orientation:variant.orientation,positions:variant.positions});
  }));
}
