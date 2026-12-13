import test from "node:test";
import assert from "node:assert/strict";

import { createMemoryInfraDriver } from "#infra/providers/local";
import { createPresentationReadApi } from "../src/http/read-api.mjs";
import { AI_VERIFICATION_REGISTRY_CONTRACT } from "../src/public-verification-registry.mjs";

async function seededReadApi() {
  const infra = createMemoryInfraDriver();
  await infra.catalog.upsert("presentation:thr_habiba_001", {
    channelId: "presentation:thr_habiba_001",
    threadId: "thr_habiba_001",
    publiclyVisible: true,
    lifecycleStatus: "active",
    latestSnapshotVersion: "snap_004",
    latestSnapshotDigest: `sha256:${"a".repeat(64)}`,
    publicDirectory: {
      displayName: "Habiba Duguma",
      fibreIdentityNumber: "FIN-ET-2026-000142",
      birthDate: "1998-04-12",
      birthPlace: { displayName: "Addis Ababa, Ethiopia", country: "Ethiopia", countryCode: "ET" },
      homePlaceRef: "per:private_home_habiba:1",
      languages: ["Amharic", "English"],
      identityCardVisibility: "public",
      portraitThumbnailObjectRef: "obj_habiba_thumb_01",
    },
  });
  await infra.catalog.upsert("presentation:thr_private_002", {
    channelId: "presentation:thr_private_002",
    threadId: "thr_private_002",
    publiclyVisible: false,
    lifecycleStatus: "active",
    publicDirectory: {
      displayName: "Hidden Thread",
      fibreIdentityNumber: "FIN-ET-2026-000999",
      identityCardVisibility: "public",
    },
  });
  await infra.catalog.upsert("presentation:thr_card_hidden_003", {
    channelId: "presentation:thr_card_hidden_003",
    threadId: "thr_card_hidden_003",
    publiclyVisible: true,
    lifecycleStatus: "active",
    publicDirectory: {
      displayName: "Card Restricted",
      fibreIdentityNumber: "FIN-ET-2026-000888",
      identityCardVisibility: "private",
    },
  });

  return createPresentationReadApi({
    infra,
    presentationServer: {
      async getSnapshot() { return null; },
      async readEvents() { return []; },
      async getHead() { return { sequence: 0 }; },
    },
    openStream() { return new Response(null, { status: 426 }); },
    viewerOrigin: "https://insidefibre.com",
  });
}

test("GET /api/verify verifies a public Thread by FIN and discloses AI personhood without private home refs", async () => {
  const api = await seededReadApi();
  const res = await api.fetch(new Request("https://api.insidefibre.com/api/verify?fin=fin-et-2026-000142"));
  assert.equal(res.status, 200);
  const body = await res.json();

  assert.equal(body.contract, AI_VERIFICATION_REGISTRY_CONTRACT);
  assert.equal(body.verified, true);
  assert.equal(body.matchCount, 1);
  assert.equal(body.matches[0].isArtificialPerson, true);
  assert.equal(body.matches[0].species, "fibre_thread");
  assert.equal(body.matches[0].threadId, "thr_habiba_001");
  assert.equal(body.matches[0].fibreIdentityNumber, "FIN-ET-2026-000142");
  assert.equal(body.matches[0].identityProof.signatureAlgorithm, "Ed25519");
  assert.equal("homePlaceRef" in body.matches[0], false);
});

test("GET /api/verify matches by public name and hides unpublished or identity-restricted Threads", async () => {
  const api = await seededReadApi();

  const byName = await api.fetch(new Request("https://api.insidefibre.com/api/verify?name=habiba"));
  assert.equal(byName.status, 200);
  const byNameBody = await byName.json();
  assert.equal(byNameBody.verified, true);
  assert.equal(byNameBody.matches[0].displayName, "Habiba Duguma");

  const hidden = await api.fetch(new Request("https://api.insidefibre.com/api/verify?fin=FIN-ET-2026-000999"));
  assert.equal(hidden.status, 200);
  assert.equal((await hidden.json()).verified, false);

  const restricted = await api.fetch(new Request("https://api.insidefibre.com/api/verify?fin=FIN-ET-2026-000888"));
  assert.equal(restricted.status, 200);
  assert.equal((await restricted.json()).verified, false);
});

test("GET /api/verify rejects empty or unknown query parameters cleanly", async () => {
  const api = await seededReadApi();
  const empty = await api.fetch(new Request("https://api.insidefibre.com/api/verify"));
  assert.equal(empty.status, 400);

  const unknown = await api.fetch(new Request("https://api.insidefibre.com/api/verify?email=foo@example.com"));
  assert.equal(unknown.status, 400);
});
