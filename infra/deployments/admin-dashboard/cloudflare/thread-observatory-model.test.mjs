import assert from "node:assert/strict";
import test from "node:test";

import {
  identityWithFidPublication,
  memoryAgeLabel,
  mergeObservatoryWorldIdentity,
  observatoryCurrentPlace,
  portraitAsset,
  portraitThumbnailAsset,
  threadObservatoryDebugSnapshot,
  threadSituationPlace,
} from "#apps/admin-dashboard/thread-observatory-model.mjs";

test("mergeObservatoryWorldIdentity prefers newer authoritative World identity without adopting placeholder names", () => {
  const merged = mergeObservatoryWorldIdentity(
    { displayName:"Kaleb Bekele", version:3, languages:["Amharic"] },
    {
      thread:{
        version:5,
        status:"active",
        identity:{
          name:"Fibre Thread",
          sex:"male",
          birthDate:"1998-04-12",
          birthCity:"Addis Ababa, Ethiopia",
          languages:["Amharic", "English"],
          selfDescription:"Quiet reader of notebooks.",
        },
      },
    },
  );
  assert.equal(merged.displayName, "Kaleb Bekele", "placeholder World name must not overwrite finished displayName");
  assert.equal(merged.version, 5);
  assert.deepEqual(merged.languages, ["Amharic", "English"]);
  assert.equal(merged.birthPlace, "Addis Ababa, Ethiopia");
});

test("observatoryCurrentPlace and threadSituationPlace resolve private, public, genesis, and transit settings", () => {
  const livedNow = {
    currentSituation:{
      situationId:"sit_1",
      establishedAt:"2026-12-14T10:00:00.000Z",
      activity:"reading",
      location:{ kind:"place", placeRef:"wpl_abrehot" },
    },
    currentLocation:{ kind:"place", locality:"Addis Ababa", country:"Ethiopia", countryCode:"ET" },
    worldPlaces:[{ ref:"wpl_abrehot", authority:"world-public-place-v1", displayName:"Abrehot Library" }],
  };
  assert.equal(observatoryCurrentPlace(livedNow), "Abrehot Library · Addis Ababa, Ethiopia");
  assert.deepEqual(threadSituationPlace(livedNow.currentSituation, livedNow), {
    kind:"place",
    placeRef:"wpl_abrehot",
    name:"Abrehot Library",
  });

  const transit = {
    location:{ kind:"transit", fromPlaceRef:"place_modern_abcdef123456_home", toPlaceRef:"wpl_abrehot" },
  };
  assert.equal(threadSituationPlace(transit, livedNow).name, "In transit · Home → Abrehot Library");
});

test("memoryAgeLabel, portrait selection, FID publication projection, and debug snapshot stay deterministic", () => {
  assert.equal(
    memoryAgeLabel({ subjectPeriod:{ startAt:"2005-06-15T00:00:00.000Z" } }, "1998-04-12"),
    "Age 7y 2m",
  );
  assert.equal(
    memoryAgeLabel({ recordedAt:"2000-01-01T00:00:00.000Z" }, null),
    "Age — · birth date missing",
  );

  const identity = {
    displayName:"Kaleb Bekele",
    assets:[
      { role:"portrait_thumbnail", url:"/api/thread-assets/thumb", mediaType:"image/webp", source:"current_public_presentation" },
      { role:"canonical_portrait", url:"/api/thread-assets/canon", mediaType:"image/png", source:"world_embodiment" },
    ],
  };
  assert.equal(portraitThumbnailAsset(identity).url, "/api/thread-assets/thumb");
  assert.equal(portraitAsset(identity).url, "/api/thread-assets/canon");

  const updated = identityWithFidPublication(identity, {
    presentation:{
      publication:{
        snapshot:{
          presentation:{ identityCard:{ revision:2 } },
          media:{ assets:[{ role:"official_id_photo", status:"ready", locator:"obj_id_2", mediaType:"image/png" }] },
        },
      },
    },
  });
  assert.equal(updated.assets.some((asset) => asset.objectRef === "obj_id_2"), true);
  assert.equal(updated.assets.some((asset) => asset.role === "canonical_portrait"), true);

  const snapshot = threadObservatoryDebugSnapshot({ threadId:"thr_kaleb", identity:updated });
  assert.equal(snapshot.threadId, "thr_kaleb");
  assert.equal(snapshot.name, "Kaleb Bekele");
  assert.equal(snapshot.current, null);
});
