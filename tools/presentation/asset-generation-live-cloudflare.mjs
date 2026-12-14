import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_LIVE_FIXTURE,
  DEFAULT_LIVE_MEDIA_ID,
  loadThreadPresentationLiveTarget,
  normalizeLiveFixtureName,
  normalizeLiveMediaId,
} from "./thread-presentation-live-target.mjs";

const THIS_FILE = fileURLToPath(import.meta.url);
const REPO_ROOT = resolve(dirname(THIS_FILE), "../..");
const OUTPUT_ROOT = join(REPO_ROOT, "artifacts/generated/asset-live-cloudflare");
const FAILURE_OBSERVATION_VERSION = "asset-generation-failure-observation-v0.2";

function nonEmpty(name, value) {
  if (typeof value !== "string" || value.trim() === "") throw new TypeError(`${name} must be a non-empty string`);
  return value;
}

export function shortFibreRef(value, visibleDigestChars = 12) {
  const checked = nonEmpty("Fibre reference", value);
  if (!Number.isInteger(visibleDigestChars) || visibleDigestChars < 4) {
    throw new TypeError("visibleDigestChars must be an integer >= 4");
  }
  const match = /^(.+_)([0-9a-f]{16,})$/.exec(checked);
  if (!match) return checked;
  return `${match[1]}${match[2].slice(0, visibleDigestChars)}…`;
}

function parseArgs(argv) {
  const parsed = {
    fixture: DEFAULT_LIVE_FIXTURE,
    mediaId: DEFAULT_LIVE_MEDIA_ID,
    baseUrl: process.env.FIBRE_PRESENTATION_URL ?? "http://127.0.0.1:8788",
    providerMode:"primary",
    primaryProfile:null,
    dryRun: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--dry-run") { parsed.dryRun = true; continue; }
    if (value === "--fixture") {
      if (index + 1 >= argv.length) throw new TypeError("--fixture requires a value");
      parsed.fixture = normalizeLiveFixtureName(argv[++index]);
      continue;
    }
    if (value === "--media-id") {
      if (index + 1 >= argv.length) throw new TypeError("--media-id requires a value");
      parsed.mediaId = normalizeLiveMediaId(argv[++index]);
      continue;
    }
    if (value === "--base-url") {
      if (index + 1 >= argv.length) throw new TypeError("--base-url requires a value");
      parsed.baseUrl = nonEmpty("base-url", argv[++index]).replace(/\/$/, "");
      continue;
    }
    if (value === "--provider-mode") {
      if (index + 1 >= argv.length) throw new TypeError("--provider-mode requires primary or secondary");
      parsed.providerMode = nonEmpty("provider-mode", argv[++index]);
      if (!["primary", "secondary"].includes(parsed.providerMode)) {
        throw new TypeError("--provider-mode must be primary or secondary");
      }
      continue;
    }
    if (value === "--primary-profile") {
      if (index + 1 >= argv.length) throw new TypeError("--primary-profile requires a value");
      parsed.primaryProfile = nonEmpty("primary-profile", argv[++index]);
      continue;
    }
    throw new TypeError(`unknown Cloudflare live asset argument: ${value}`);
  }
  return parsed;
}

async function jsonFetch(url, init) {
  let response;
  try {
    response = await fetch(url, { ...init, signal: init?.signal ?? AbortSignal.timeout(30_000) });
  } catch (error) {
    throw new Error(`${init?.method ?? "GET"} ${url} could not connect: ${error instanceof Error ? error.message : String(error)}`);
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`${init?.method ?? "GET"} ${url} failed ${response.status}: ${JSON.stringify(payload)}`);
  return payload;
}

function sleep(ms) { return new Promise((resolvePromise) => setTimeout(resolvePromise, ms)); }
function outputStem(mediaId) { return mediaId.replace(/[^A-Za-z0-9._-]/g, "_"); }
function runDirectoryName(timestamp) { return timestamp.replace(/[:.]/g, "-"); }

function failureObservation(workflow) {
  const message = workflow?.error?.message;
  if (typeof message !== "string" || message.length === 0) return null;
  const jsonStart = message.indexOf("{");
  for (const candidate of jsonStart > 0 ? [message, message.slice(jsonStart)] : [message]) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed?.failureVersion === FAILURE_OBSERVATION_VERSION) return parsed;
    } catch {}
  }
  return null;
}

export function describeWorkflowFailure({ jobId, workflow }) {
  const displayJobId = shortFibreRef(jobId);
  const observed = failureObservation(workflow);
  const providerProfile = workflow?.input?.providerProfile ?? "unknown";
  const provider = observed?.provider ?? providerProfile;
  const model = observed?.model ?? null;
  const phase = observed?.phase ?? "workflow";
  const retryable = typeof observed?.retryable === "boolean" ? observed.retryable : null;
  const detail = observed?.detail ?? workflow?.error?.message ?? "no failure detail reported";
  const errorName = workflow?.error?.name ?? "unknown";
  return [
    `${displayJobId} workflow ended as ${workflow?.status ?? "unknown"}`,
    `phase: ${phase}`,
    `provider: ${model === null ? provider : `${provider}/${model}`}`,
    `retryable: ${retryable === null ? "unknown" : retryable ? "yes" : "no"}`,
    `error: ${errorName}: ${detail}`,
  ].join("\n");
}

function renderWaiting({ startedAt, workflowStatus, head, width, jobId }) {
  const elapsed = Math.round((Date.now() - startedAt) / 1000);
  const message = `      still generating... ${elapsed}s elapsed | job=${shortFibreRef(jobId)} | workflow=${workflowStatus} | stream=${head}`;
  const nextWidth = Math.max(width, message.length);
  process.stdout.write(`\r${message.padEnd(nextWidth)}`);
  return nextWidth;
}

function clearWaiting(width) {
  if (width > 0) process.stdout.write(`\r${" ".repeat(width)}\r`);
}

export async function runCloudflareLiveAssetSmoke({
  fixture = DEFAULT_LIVE_FIXTURE,
  mediaId = DEFAULT_LIVE_MEDIA_ID,
  baseUrl = process.env.FIBRE_PRESENTATION_URL ?? "http://127.0.0.1:8788",
  timeoutMs = Number(process.env.ASSET_LIVE_CLOUDFLARE_TIMEOUT_MS ?? 10 * 60 * 1000),
  pollMs = Number(process.env.ASSET_LIVE_CLOUDFLARE_POLL_MS ?? 2000),
  providerMode = "primary",
  primaryProfile = null,
} = {}) {
  if (!["primary", "secondary"].includes(providerMode)) throw new TypeError("providerMode must be primary or secondary");
  const target = await loadThreadPresentationLiveTarget({ fixture, mediaId });
  const base = nonEmpty("baseUrl", baseUrl).replace(/\/$/, "");
  const startedAt = Date.now();
  const runStartedAt = new Date(startedAt).toISOString();

  console.log("FIBRE CLOUDFLARE LIVE ASSET SMOKE: START");
  console.log(`[1/5] Target: ${target.label} (${target.mediaAsset.mediaId}) on Thread ${target.threadId}`);
  console.log(`[2/5] Checking Cloudflare Presentation runtime at ${base}...`);
  await jsonFetch(`${base}/healthz`);

  console.log("[3/5] Seeding the selected fixture through the Cloudflare dev-only fixture seam...");
  await jsonFetch(`${base}/__p3/fixtures/thread`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bundle: target.bundle }),
  });

  console.log(`[4/5] Scheduling the selected media through Presentation → Workflow → Asset Generator (mode=${providerMode}${primaryProfile ? `, primary=${primaryProfile}` : ""})...`);
  const scheduled = await jsonFetch(`${base}/__p3/fixtures/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      threadId:target.threadId,
      mediaId:target.mediaAsset.mediaId,
      providerMode,
      primaryProfile,
    }),
  });
  console.log(`      job=${scheduled.jobId}`);

  let readyAsset = null;
  let readySnapshot = null;
  let workflow = scheduled.workflow;
  let heartbeatWidth = 0;
  while (Date.now() - startedAt < timeoutMs) {
    const status = await jsonFetch(`${base}/__p3/workflows/${encodeURIComponent(scheduled.jobId)}`);
    workflow = status.workflow;
    if (["errored", "terminated"].includes(workflow.status)) {
      clearWaiting(heartbeatWidth);
      throw new Error(describeWorkflowFailure({ jobId: scheduled.jobId, workflow }));
    }

    const snapshot = await jsonFetch(`${base}/api/threads/${encodeURIComponent(target.threadId)}/snapshot`);
    readyAsset = snapshot.snapshot?.media?.assets?.find((asset) =>
      asset.mediaId === target.mediaAsset.mediaId && asset.status === "ready"
    ) ?? null;
    if (readyAsset) {
      readySnapshot = snapshot;
      clearWaiting(heartbeatWidth);
      break;
    }
    heartbeatWidth = renderWaiting({
      startedAt,
      workflowStatus: workflow.status,
      head: snapshot.pointer?.sequence ?? snapshot.snapshot?.cursor ?? 0,
      width: heartbeatWidth,
      jobId: scheduled.jobId,
    });
    await sleep(pollMs);
  }
  clearWaiting(heartbeatWidth);
  if (!readyAsset || !readySnapshot) throw new Error(`timed out waiting for ${target.mediaAsset.mediaId} to become ready in the Thread snapshot`);
  if (readyAsset.locator !== scheduled.objectRef) throw new Error("ready media objectRef does not match scheduled job");

  console.log("[5/5] Fetching the published asset and verifying Fibre provenance classification...");
  const mediaResponse = await fetch(`${base}/api/assets/${encodeURIComponent(readyAsset.locator)}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!mediaResponse.ok) throw new Error(`generated asset fetch failed ${mediaResponse.status}`);
  if (mediaResponse.headers.get("x-fibre-provenance") !== "generated_reconstruction") {
    throw new Error("generated media is missing generated_reconstruction serving classification");
  }
  const mediaType = mediaResponse.headers.get("content-type");
  const bytes = new Uint8Array(await mediaResponse.arrayBuffer());
  if (bytes.length === 0) throw new Error("generated media is empty");

  const outputDirectory = join(OUTPUT_ROOT, runDirectoryName(runStartedAt));
  await mkdir(outputDirectory, { recursive: true });
  const extension = mediaType === "image/png" ? "png" : mediaType === "image/jpeg" ? "jpg" : "bin";
  const imagePath = join(outputDirectory, `${outputStem(target.mediaAsset.mediaId)}.${extension}`);
  const evidencePath = join(outputDirectory, "evidence.json");
  await writeFile(imagePath, bytes);

  const evidence = {
    evidenceVersion: "fibre-cloudflare-live-asset-smoke-v0.2",
    runStartedAt,
    fixture: target.fixtureName,
    threadId: target.threadId,
    lifecycleStatus: target.lifecycleStatus,
    mediaId: target.mediaAsset.mediaId,
    label: target.label,
    providerMode,
    requestedPrimaryProfile:primaryProfile,
    providerProfile:scheduled.providerProfile,
    demandId: scheduled.demandId,
    jobId: scheduled.jobId,
    workflowStatus: workflow.status,
    snapshotVersion: readySnapshot.pointer?.snapshotVersion ?? null,
    snapshotDigest: readySnapshot.pointer?.snapshotDigest ?? null,
    snapshotCursor: readySnapshot.pointer?.sequence ?? readySnapshot.snapshot?.cursor ?? null,
    objectRef: readyAsset.locator,
    finalAssetDigest: readyAsset.sha256,
    mediaType,
    byteLength: bytes.length,
    provenance: {
      classification: mediaResponse.headers.get("x-fibre-provenance"),
      etag: mediaResponse.headers.get("etag"),
      finalAssetDigest: readyAsset.sha256,
    },
    path: {
      scheduling: "thread-presentation -> InfraDriver.workflows -> Cloudflare Workflow -> asset-generator",
      completion: "InfraDriver.queues -> Cloudflare Queue -> thread-presentation -> ready media in Thread snapshot",
      serving: "GET /api/assets/:objectRef -> provider-neutral resolver -> InfraDriver.objects",
    },
    output: imagePath.slice(REPO_ROOT.length + 1),
  };
  await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");

  console.log(`FIBRE CLOUDFLARE LIVE ASSET SMOKE: PASS (${((Date.now() - startedAt) / 1000).toFixed(1)}s total)`);
  console.log(`Image: ${evidence.output}`);
  console.log(`Digest: ${evidence.finalAssetDigest}`);
  return evidence;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const target = await loadThreadPresentationLiveTarget({ fixture: args.fixture, mediaId: args.mediaId });
  if (args.dryRun) {
    console.log("FIBRE CLOUDFLARE LIVE ASSET SMOKE: DRY RUN");
    console.log(`Fixture: ${target.fixtureName}`);
    console.log(`Thread: ${target.threadId}`);
    console.log(`Target: ${target.label} (${target.mediaAsset.mediaId})`);
    console.log(`Presentation: ${args.baseUrl}`);
    console.log(`Provider mode: ${args.providerMode}`);
    console.log(`Primary profile: ${args.primaryProfile ?? "deployment default"}`);
    return;
  }
  await runCloudflareLiveAssetSmoke(args);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(THIS_FILE)) {
  main().catch((error) => {
    process.stdout.write("\n");
    console.error(`FIBRE CLOUDFLARE LIVE ASSET SMOKE: FAIL: ${error.message}`);
    process.exitCode = 1;
  });
}
