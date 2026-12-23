// Role in Fibre: whether the Living Loop's decisions are on in this World
// (organism policy livingLoopDecisions; set with the organism policy by
// configureWorldOrganismPolicy). A small module of its own so the decision
// path can read it without importing the regulation module.
let on = false;
export function configureLivingLoop(policy) { on = policy?.livingLoopDecisions === true; }
export const livingLoopDecisionsOn = () => on;
