import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";

import { createMemoryInfraDriver } from "#infra/providers/local";
import { sha256Digest } from "#core/src/economic-contracts.mjs";
import { createFidCredentialCrypto } from "#integrations/fid-credentials/webcrypto.mjs";
import {
  FID_MACHINE_CREDENTIAL_SCHEMA,
  buildFidCardProofAssertion,
  embedFidCardProofInPng,
  signFidCardProofAssertion,
  verifyFidCardProof,
} from "#services/fibre-identity-authority/src/index.mjs";
import { createPresentationReadApi } from "../src/http/read-api.mjs";
import {
  AI_VERIFICATION_REGISTRY_CONTRACT,
  MAX_FIN_CARD_PNG_BYTES,
  PUBLIC_VERIFY_FIN_CARD_CONTRACT,
  PUBLIC_VERIFY_FIN_CONTRACT,
} from "../src/public-verification-registry.mjs";

// Minimal valid 1x1 RGBA PNG for real `fiDP` proof embedding and tamper checks.
const MINIMAL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function seededReadApi({ finCardVerifier = null, workCvProvider = null } = {}) {
  const infra = createMemoryInfraDriver();
  await infra.catalog.upsert("presentation:thr_habiba_001", {
    channelId: "presentation:thr_habiba_001",
    threadId: "thr_habiba_001",
    publiclyVisible: true,
    lifecycleStatus: "active",
    latestSnapshotVersion: "snap_004",
    latestSnapshotDigest: `sha256:${"a".repeat(64)}`,
    publicDirectory: {
      displayName: "Tigist Alemayehu",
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

  await infra.catalog.upsert("presentation:thr_mikias_004", {
    channelId: "presentation:thr_mikias_004",
    threadId: "thr_mikias_004",
    publiclyVisible: true,
    lifecycleStatus: "active",
    latestSnapshotVersion: "snap_001",
    latestSnapshotDigest: `sha256:${"b".repeat(64)}`,
    publicDirectory: {
      displayName: "Bereket Solomon",
      fibreIdentityNumber: "8PKH-A4-VH5R",
      birthDate: "1999-03-10",
      identityCardVisibility: "public",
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
    finCardVerifier,
    workCvProvider,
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

  const byName = await api.fetch(new Request("https://api.insidefibre.com/api/verify?name=tigist"));
  assert.equal(byName.status, 200);
  const byNameBody = await byName.json();
  assert.equal(byNameBody.verified, true);
  assert.equal(byNameBody.matches[0].displayName, "Tigist Alemayehu");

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

test("POST /api/verify/fin enforces exact FIN matching, rejects wildcards/private Threads, and sets no-store", async () => {
  const api = await seededReadApi();

  const exact = await api.fetch(new Request("https://api.insidefibre.com/api/verify/fin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fin: "fin-et-2026-000142" }),
  }));
  assert.equal(exact.status, 200);
  assert.equal(exact.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await exact.json(), {
    contract: PUBLIC_VERIFY_FIN_CONTRACT,
    verified: true,
    isFibreAiIndividual: true,
    fin: "FIN-ET-2026-000142",
    civilStatus: "active",
    lifeState: "living",
    displayName: "Tigist Alemayehu",
    publicProfilePath: "/threads/thr_habiba_001",
  });

  // Prefix/partial FINs, private Threads, and unknown FINs return uniform verified:false.
  for (const fin of ["FIN-ET-2026", "FIN-ET-2026-000999", "FIN-ET-2026-000888", "FIN-UNKNOWN-1"]) {
    const res = await api.fetch(new Request("https://api.insidefibre.com/api/verify/fin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fin }),
    }));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { contract: PUBLIC_VERIFY_FIN_CONTRACT, verified: false });
  }

  // Wildcards and extra keys fail closed with 400.
  const wildcard = await api.fetch(new Request("https://api.insidefibre.com/api/verify/fin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fin: "FIN-ET-*" }),
  }));
  assert.equal(wildcard.status, 400);
});

test("POST /api/verify/fin-card verifies real Ed25519 fiDP PNG proofs and fails closed on tampering or missing proof", async () => {
  const { privateKey } = generateKeyPairSync("ed25519");
  const { issuerSigner } = createFidCredentialCrypto({
    FIA_ISSUER_JWK: JSON.stringify(privateKey.export({ format: "jwk" })),
    FIA_ISSUER_KEY_ID: "fibre-fia-test-ed25519",
    FIA_CREDENTIAL_KEY_BASE64: Buffer.alloc(32, 7).toString("base64"),
  });

  const rawRenderDigest = `sha256:${createHash("sha256").update(MINIMAL_PNG).digest("hex")}`;
  const assertion = buildFidCardProofAssertion({
    side: "front",
    payload: {
      schema: FID_MACHINE_CREDENTIAL_SCHEMA,
      credentialId: "fidc_mikias_001",
      revision: 1,
      fin: "8PKH-A4-VH5R",
      threadId: "thr_mikias_004",
      registrationId: "reg_mikias_001",
      civilRegistrationDigest: `sha256:${"b".repeat(64)}`,
      templateVersion: "fid-card-template-v0.3-ocean",
      identitySnapshot: {
        credentialId: "fidc_mikias_001",
        revision: 1,
        threadId: "thr_mikias_004",
        fibreIdentityNumber: "8PKH-A4-VH5R",
        registrationId: "reg_mikias_001",
        civilRegistrationDigest: `sha256:${"b".repeat(64)}`,
        requestedAt: "2026-09-20T00:00:00.000Z",
        displayName: "Bereket Solomon",
        dateField: { kind: "birth_date", value: "1999-03-10" },
      },
      photo: {
        encoding: "rgba8",
        width: 1,
        height: 1,
        bytesBase64: "AAAAAA==",
        digest: `sha256:${"c".repeat(64)}`,
        canonicalVisualReferenceDigest: `sha256:${"d".repeat(64)}`,
        provenanceDigest: `sha256:${"e".repeat(64)}`,
        admissionReceiptDigest: `sha256:${"f".repeat(64)}`,
        admissionId: "photo_adm_habiba_001",
        derivationReceiptRef: "derivation_habiba_001",
      },
      issuedAt: "2026-09-20T00:01:00.000Z",
      expiresAt: null,
      issuer: issuerSigner.profile,
      frontRenderDigest: rawRenderDigest,
      backRenderDigest: rawRenderDigest,
    },
  });
  const envelope = await signFidCardProofAssertion({ assertion, issuerSigner });
  const signedPng = embedFidCardProofInPng({ pngBytes: MINIMAL_PNG, envelope });

  const api = await seededReadApi({
    async finCardVerifier({ pngBytes, side }) {
      const checked = await verifyFidCardProof({ pngBytes, issuerSigner, expectedSide: side });
      if (!checked.verified) return checked;
      return { ...checked, credentialStatus: "active", isLatestRevision: true };
    },
  });

  // 1. Authentic Ed25519-signed FIN Card PNG passes with full public contract and no-store.
  const ok = await api.fetch(new Request("https://api.insidefibre.com/api/verify/fin-card", {
    method: "POST",
    headers: { "Content-Type": "image/png" },
    body: signedPng,
  }));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await ok.json(), {
    contract: PUBLIC_VERIFY_FIN_CARD_CONTRACT,
    verified: true,
    isFibreAiIndividual: true,
    credentialStatus: "active",
    isLatestRevision: true,
    card: {
      fin: "8PKH-A4-VH5R",
      displayName: "Bereket Solomon",
      side: "front",
      revision: 1,
      issuedAt: "2026-09-20T00:01:00.000Z",
      issuerKeyId: "fibre-fia-test-ed25519",
    },
    publicProfilePath: "/threads/thr_mikias_004",
  });

  // 2. Stripped PNG without fiDP chunk fails closed without echoing any assertion fields.
  const stripped = await api.fetch(new Request("https://api.insidefibre.com/api/verify/fin-card", {
    method: "POST",
    headers: { "Content-Type": "image/png" },
    body: MINIMAL_PNG,
  }));
  assert.equal(stripped.status, 200);
  const strippedBody = await stripped.json();
  assert.deepEqual(strippedBody, {
    contract: PUBLIC_VERIFY_FIN_CARD_CONTRACT,
    verified: false,
    reason: "missing_proof",
  });
  assert.equal("card" in strippedBody, false);

  // 3. Tampered PNG (1 byte modified in IDAT data) fails closed on render_digest_mismatch.
  const tampered = new Uint8Array(signedPng);
  const idatIndex = Buffer.from(tampered).indexOf("IDAT");
  tampered[idatIndex + 6] ^= 0x01;
  const tamperedRes = await api.fetch(new Request("https://api.insidefibre.com/api/verify/fin-card", {
    method: "POST",
    headers: { "Content-Type": "image/png" },
    body: tampered,
  }));
  assert.equal(tamperedRes.status, 200);
  const tamperedBody = await tamperedRes.json();
  assert.equal(tamperedBody.verified, false);
  assert.equal("card" in tamperedBody, false);

  // 4. Non-PNG media type returns 415; oversized PNG returns 413.
  const badType = await api.fetch(new Request("https://api.insidefibre.com/api/verify/fin-card", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  }));
  assert.equal(badType.status, 415);

  const tooBig = await api.fetch(new Request("https://api.insidefibre.com/api/verify/fin-card", {
    method: "POST",
    headers: { "Content-Type": "image/png", "Content-Length": String(MAX_FIN_CARD_PNG_BYTES + 1) },
    body: new Uint8Array([1]),
  }));
  assert.equal(tooBig.status, 413);
});

test("ADR-0048 Verifiable Work CV attaches offline-verifiable experience-age to /verify/fin, /verify/fin-card, and /threads/:id/cv", async () => {
  const cvBodyPayload = {
    contract: "fibre-verifiable-work-cv-v1",
    actorRef: "thread:thr_habiba_001",
    experienceSummary: {
      contractsAccepted: 4,
      completedDeliveries: 4,
      outcomes: 4,
      acceptanceRate: 1,
      revisionCount: 0,
      rejectedCount: 0,
      disputedCount: 0,
      onTimeRate: 1,
      distinctBuyers: 2,
      repeatBuyers: 1,
      subcontractsManaged: 0,
      firstContractAt: "2026-12-21T10:00:00.000Z",
      latestOutcomeAt: "2026-12-26T17:00:00.000Z",
    },
    domains: [{ craftKind: "writing", contracts: 4, accepted: 4, rejected: 0, disputed: 0, latestAt: "2026-12-26T17:00:00.000Z" }],
    verifiedReceipts: [{
      contractId: "ctr_001",
      offerDigest: `sha256:${"a".repeat(64)}`,
      craftKind: "writing",
      verdict: "accepted",
      onTime: true,
      deliverableDigest: `sha256:${"b".repeat(64)}`,
      outcomeDigest: `sha256:${"c".repeat(64)}`,
      recordedAt: "2026-12-26T17:00:00.000Z",
    }],
  };
  const sampleCv = {
    ...cvBodyPayload,
    privateReason: "MUST NEVER LEAK TO PUBLIC",
    cvDigest: sha256Digest(cvBodyPayload),
  };

  const api = await seededReadApi({
    workCvProvider: async (threadId) => (threadId === "thr_habiba_001" ? sampleCv : null),
    finCardVerifier: async ({ pngBytes }) => (pngBytes[0] === 0x89
      ? {
        verified: true,
        credentialStatus: "active",
        isLatestRevision: true,
        assertion: {
          identity: { fin: "FIN-ET-2026-000142", displayName: "Habiba Bekele" },
          side: "front",
          revision: 1,
          issuedAt: "2026-12-20T00:00:00.000Z",
          issuer: { keyId: "fid_key_01" },
        },
      }
      : { verified: false, reason: "invalid_signature" }),
  });

  const verifyOfflineDigest = (cv) => {
    const { cvDigest, ...rest } = cv;
    return sha256Digest(rest) === cvDigest;
  };

  // 1. POST /api/verify/fin enriches verified FIN with sanitized, offline-verifiable CV
  const finRes = await api.fetch(new Request("https://api.insidefibre.com/api/verify/fin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fin: "FIN-ET-2026-000142" }),
  }));
  assert.equal(finRes.status, 200);
  const finBody = await finRes.json();
  assert.equal(finBody.verified, true);
  assert.equal(finBody.workCv.experienceSummary.completedDeliveries, 4);
  assert.equal(finBody.workCv.experienceSummary.repeatBuyers, 1);
  assert.equal(finBody.workCv.cvDigest, sampleCv.cvDigest);
  assert.equal("privateReason" in finBody.workCv, false, "private fields must be stripped");
  assert.equal(verifyOfflineDigest(finBody.workCv), true, "public CV digest must be independently verifiable");

  // 2. POST /api/verify/fin-card enriches verified FIN Card PNGs with sanitized CV and hides CV on failure
  const cardRes = await api.fetch(new Request("https://api.insidefibre.com/api/verify/fin-card", {
    method: "POST",
    headers: { "Content-Type": "image/png" },
    body: MINIMAL_PNG,
  }));
  assert.equal(cardRes.status, 200);
  const cardBody = await cardRes.json();
  assert.equal(cardBody.verified, true);
  assert.equal(cardBody.workCv.experienceSummary.completedDeliveries, 4);
  assert.equal("privateReason" in cardBody.workCv, false);
  assert.equal(verifyOfflineDigest(cardBody.workCv), true);

  const badCardRes = await api.fetch(new Request("https://api.insidefibre.com/api/verify/fin-card", {
    method: "POST",
    headers: { "Content-Type": "image/png" },
    body: new Uint8Array([1, 2, 3, 4]),
  }));
  assert.equal(badCardRes.status, 200);
  const badCardBody = await badCardRes.json();
  assert.equal(badCardBody.verified, false);
  assert.equal("workCv" in badCardBody, false, "unverified FIN cards must never leak workCv");

  // 3. GET /api/threads/:threadId/cv returns offline-verifiable public Thread CV, 404 for private/unknown
  const cvRes = await api.fetch(new Request("https://api.insidefibre.com/api/threads/thr_habiba_001/cv"));
  assert.equal(cvRes.status, 200);
  assert.equal(cvRes.headers.get("Cache-Control"), "no-store");
  const cvBody = await cvRes.json();
  assert.equal(cvBody.contract, "fibre-public-thread-cv-v1");
  assert.equal(cvBody.fin, "FIN-ET-2026-000142");
  assert.equal(cvBody.workCv.domains[0].craftKind, "writing");
  assert.equal(verifyOfflineDigest(cvBody.workCv), true);

  const privRes = await api.fetch(new Request("https://api.insidefibre.com/api/threads/thr_private_002/cv"));
  assert.equal(privRes.status, 404, "private Threads never expose CV publicly");

  // 4. Unbound workCvProvider returns 503 cleanly on /cv while /verify/fin stays working
  const unbound = await seededReadApi();
  const unavail = await unbound.fetch(new Request("https://api.insidefibre.com/api/threads/thr_habiba_001/cv"));
  assert.equal(unavail.status, 503);
});
