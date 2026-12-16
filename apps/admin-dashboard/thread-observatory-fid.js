// Fibre Identity Card (FID) section, reissue continuation, and official photo correction workflow.
import { decorateActionButton, setWaitingContent } from "./fa-icons.js";
import { createFibreFinCard } from "./fibre-fin-card.js";
import { openThreadActionDialog } from "./thread-action-dialog.js";
import {
  human,
  identityWithFidPublication,
  prettyDate,
  threadName,
} from "./thread-observatory-model.mjs";
import { el, fact, imageButton, section } from "./thread-observatory-dom.js";

function fidReissueKey() {
  return `admin_fid_reissue_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function reissueFidCard(threadId, { idempotencyKey = fidReissueKey() } = {}) {
  const response = await fetch(`/api/threads/${encodeURIComponent(threadId)}/fid/reissue`, {
    method:"POST",
    headers:{ Accept:"application/json", "Content-Type":"application/json" },
    body:JSON.stringify({ idempotencyKey }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.detail ?? payload?.error ?? `HTTP ${response.status}`);
  return payload;
}

export async function resumeFidReissue(threadId, {
  idempotencyKey,
  initialResult,
  wait = (ms) => new Promise((resolve) => globalThis.setTimeout(resolve, ms)),
  maxAttempts = 120,
} = {}) {
  if (typeof idempotencyKey !== "string" || idempotencyKey.trim() === "") {
    throw new TypeError("FID reissue continuation requires idempotencyKey");
  }
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) {
    throw new TypeError("FID reissue continuation maxAttempts must be a positive integer");
  }

  let result = initialResult ?? await reissueFidCard(threadId, { idempotencyKey });
  let delayMs = 500;
  for (let attempt = 0; result?.state === "derivation_requested" && attempt < maxAttempts; attempt += 1) {
    await wait(delayMs);
    result = await reissueFidCard(threadId, { idempotencyKey });
    delayMs = Math.min(5_000, Math.round(delayMs * 1.6));
  }
  return result;
}

function fidPhotoCorrectionKey() {
  return `fid_photo_correction_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

async function fidPhotoCorrectionRequest(threadId, correctionId, method = "GET", action = "") {
  const response = await fetch(
    `/api/threads/${encodeURIComponent(threadId)}/fid/photo-corrections/${encodeURIComponent(correctionId)}${action}`,
    { method, headers:{ Accept:"application/json" } },
  );
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error?.detail ?? result?.detail ?? `HTTP ${response.status}`);
  return result;
}

async function waitForFidPhotoCorrection(threadId, correctionId) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const result = await fidPhotoCorrectionRequest(threadId, correctionId);
    if (result.state === "ready" || result.state === "approved") return result;
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  throw new Error("Photo is still processing; no new generation was requested");
}

export function renderFidSection(identity, threadId) {
  const presentation = identity.presentation?.presentation ?? null;
  const card = presentation?.identityCard ?? null;
  const wrap = section("Fibre Identity Card", card ? `Revision ${card.revision ?? "—"} · ${human(card.status ?? "unknown")}` : "Card not issued");
  wrap.classList.add("thread-fid-section");
  const assets = Array.isArray(identity.assets) ? identity.assets : [];
  const officialPhotoMediaRef = typeof card?.officialPhotoMediaRef === "string" ? card.officialPhotoMediaRef : null;
  const officialPhoto = assets.find((asset) => asset?.role === "official_id_photo" && asset?.url)
    ?? (officialPhotoMediaRef === null ? null : assets.find((asset) => asset?.mediaId === officialPhotoMediaRef && asset?.url))
    ?? null;

  const visuals = el("div", "thread-fid-visuals");
  const photoPane = el("article", "thread-fid-photo");
  if (officialPhoto) {
    photoPane.append(
      imageButton(officialPhoto, "Official identity photo", "thread-fid-photo-preview"),
      el("strong", null, "Official ID photo"),
    );
  } else {
    photoPane.append(
      el("div", "thread-fid-photo-missing", "No published official ID photo"),
      el("strong", null, "Official ID photo"),
    );
  }
  visuals.append(photoPane);

  const cardPane = el("div", "thread-fid-cards");
  if (card === null) {
    cardPane.append(el("p", "thread-empty-note", "No active Fibre Identity Card is projected for this Thread."));
  } else {
    const front = typeof card.frontMediaRef === "string"
      ? assets.find((asset) => asset.mediaId === card.frontMediaRef && asset.url) ?? null
      : null;
    const back = typeof card.backMediaRef === "string"
      ? assets.find((asset) => asset.mediaId === card.backMediaRef && asset.url) ?? null
      : null;
    const descriptor = assets.find((asset) => asset.role === "fibre_identity_card"
      && asset.kind === "document" && asset.url) ?? null;

    if (front && back) {
      cardPane.append(createFibreFinCard({
        front,
        back,
        descriptor,
        label:`Fibre Identity Card revision ${card.revision ?? ""}`.trim(),
      }));
    } else {
      cardPane.append(el("p", "thread-empty-note", card.credentialVersion === "fibre-identity-card-credential-v0.1"
        ? "Legacy identity credential metadata exists; rendered front/back card media has not been issued."
        : "Identity credential exists, but rendered card media is not currently available to Admin."));
    }
  }
  visuals.append(cardPane);
  wrap.append(visuals);

  const actionStatus = el("p", "thread-empty-note");
  actionStatus.hidden = true;
  const actions = el("div", "thread-repair-actions");
  const correction = el("button", "secondary thread-repair-button");
  correction.id = "correct-official-id-photo";
  correction.type = "button";
  decorateActionButton(correction, {
    icon:"image",
    label:"Correct Official ID Photo",
    tooltip:"Create and review one new OpenAI photo from the canonical portrait before reissuing",
  });
  const review = el("div", "thread-fid-visuals");
  let pendingCorrectionId = null;
  correction.addEventListener("click", () => {
    openThreadActionDialog({
      threadId,
      threadName:threadName(identity),
      label:"Generate corrected ID photo",
      eyebrow:"Fibre visual identity",
      description:"Generate one OpenAI candidate from the existing canonical portrait. The current card remains active until you review and approve the image.",
      run:async () => {
        const correctionId = pendingCorrectionId ?? fidPhotoCorrectionKey();
        pendingCorrectionId = correctionId;
        await fidPhotoCorrectionRequest(threadId, correctionId, "POST");
        correction.disabled = true;
        actionStatus.hidden = false;
        setWaitingContent(actionStatus, "Preparing corrected ID photograph");
        void waitForFidPhotoCorrection(threadId, correctionId).then(() => {
          actionStatus.textContent = "Review the new photograph against the Thread's canonical likeness before approving.";
          const prefix = `/api/threads/${encodeURIComponent(threadId)}/fid/photo-corrections/${encodeURIComponent(correctionId)}`;
          const previewUrl = `${prefix}/preview`;
          const canonicalPane = el("article", "thread-fid-photo");
          canonicalPane.append(
            imageButton({ url:`${prefix}/canonical` }, "Canonical portrait", "thread-fid-photo-preview"),
            el("strong", null, "Canonical identity (source)"),
          );
          const candidatePane = el("article", "thread-fid-photo");
          candidatePane.append(
            imageButton({ url:previewUrl }, "Corrected Official ID photograph", "thread-fid-photo-preview"),
            el("strong", null, "Proposed replacement photograph"),
          );
          const approve = el("button", "primary thread-repair-button", "Approve photo & reissue card");
          approve.type = "button";
          const discard = el("button", "secondary thread-repair-button", "Discard candidate");
          discard.type = "button";
          discard.addEventListener("click", () => {
            review.replaceChildren();
            pendingCorrectionId = null;
            actionStatus.textContent = "Candidate discarded. Existing FID Card remains unchanged.";
            correction.disabled = false;
          });
          approve.addEventListener("click", () => {
            openThreadActionDialog({
              threadId,
              threadName:threadName(identity),
              label:"Approve photo & reissue card",
              eyebrow:"Fibre Identity Card",
              description:"Approve this Thread's corrected FID photograph and issue a replacement card. The FIN, canonical identity, and previous card history remain unchanged.",
              run:async () => {
                await fidPhotoCorrectionRequest(threadId, correctionId, "POST", "/approve");
                let result = await reissueFidCard(threadId, { idempotencyKey:correctionId });
                if (result.state === "derivation_requested") {
                  result = await resumeFidReissue(threadId, {
                    idempotencyKey:correctionId,
                    initialResult:result,
                  });
                }
                if (result.state !== "active") throw new Error(`FID correction did not activate: ${result.state}`);
                actionStatus.textContent = `Corrected FID Card · revision ${result.credential?.revision ?? "?"}`;
                review.replaceChildren();
                pendingCorrectionId = null;
                window.dispatchEvent(new CustomEvent("fibre:fid-card-reissued", {
                  detail:{ threadId, result, identity:identityWithFidPublication(identity, result) },
                }));
              },
            });
          });
          review.replaceChildren(canonicalPane, candidatePane, approve, discard);
        }).catch((error) => {
          actionStatus.textContent = `Photo correction: ${error.message}`;
          correction.disabled = false;
        });
      },
    });
  });
  actions.append(correction);
  wrap.append(actions, actionStatus, review);

  if (card !== null) {
    const meta = el("div", "thread-person-facts thread-fid-meta");
    meta.append(
      fact("FIN", identity.fibreIdentityNumber, { mono:true }),
      fact("Credential", card.credentialId, { mono:true }),
      fact("Issued", prettyDate(card.issuedAt)),
      fact("Visibility", card.visibility ? human(card.visibility) : null),
    );
    wrap.append(meta);
  }
  return wrap;
}
