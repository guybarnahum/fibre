import assert from "node:assert/strict";
import test from "node:test";

import { simulatePeerTeaching } from "./peer-teaching.mjs";

test("peer teaching closeness credit forms genuine favourites and multi-hop chains without warm-talk inflation", () => {
  const proposed = simulatePeerTeaching({ days: 60, seeds: 10 });
  const noCredit = simulatePeerTeaching({ days: 60, seeds: 10, withTeachingCredit: false });
  const inflateAll = simulatePeerTeaching({ days: 60, seeds: 10, creditAllTalk: true });
  const noFade = simulatePeerTeaching({ days: 60, seeds: 10, withWarmthFading: false });
  const neutral = simulatePeerTeaching({ days: 60, seeds: 10, neutralGenome: true });

  assert.ok(
    proposed.summary.favouriteThreadShare > noCredit.summary.favouriteThreadShare + 0.25,
    "discovery-grounded teaching credit must materially lift earned favourites over baseline",
  );
  assert.ok(
    proposed.summary.meanMaxWarmth < 0.65 && proposed.summary.meanDistinctPartners >= 6.2,
    "teaching closeness credit must stay bounded and keep broad social connectivity",
  );
  assert.ok(
    proposed.summary.multiHopPerThread >= 1.0,
    "peer-to-peer relay must produce genuine multi-hop knowledge chains",
  );
  assert.ok(
    inflateAll.summary.meanPairWarmth > proposed.summary.meanPairWarmth + 0.4,
    "crediting all talk must visibly expose warm-talk inflation",
  );
  assert.ok(
    noFade.summary.meanMaxWarmth > proposed.summary.meanMaxWarmth + 0.3,
    "removing 14-day warmth fading must visibly expose sticky favourite lock-in",
  );
  assert.ok(
    proposed.summary.heardPerThreadWeek > neutral.summary.heardPerThreadWeek,
    "living genetic diversity must lift peer-taught knowledge spread over a uniform species genome",
  );
  assert.ok(
    proposed.summary.geneCorrelations.explorationGainToBooks >= 0.5,
    "exploration.gain must positively shape discovery output",
  );
  assert.ok(
    proposed.summary.geneCorrelations.attachmentGainToTopPeerShare >= 0.45,
    "attachment_proximity.gain must positively shape favourite concentration",
  );
});
