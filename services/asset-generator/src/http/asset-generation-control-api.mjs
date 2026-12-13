// Role in Fibre: Asset Generator service module for asset generation control api (createAssetGenerationControlApi).
// Coordinates provenanced visual asset generation and completion receipts.
import { privateTokenAuthorized } from "#infra/service";

function nonEmpty(name, value) {
  if (typeof value !== "string" || value.trim() === "") throw new TypeError(`${name} is required`);
  return value;
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export function createAssetGenerationControlApi({
  privateToken,
  controlService,
} = {}) {
  const token = nonEmpty("Fibre private token", privateToken);
  if (!controlService || typeof controlService.reconcile !== "function") {
    throw new TypeError("asset generation control API requires controlService.reconcile()");
  }

  return Object.freeze({
    async fetch(request) {
      const url = new URL(request.url);
      if (request.method !== "POST" || url.pathname !== "/internal/generation/reconcile") {
        return json(404, { ok: false, error: "not_found" });
      }
      if (!privateTokenAuthorized(request, token)) {
        return json(403, { ok: false, error: "private_token_required" });
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return json(400, { ok: false, error: "invalid_json" });
      }

      try {
        const result = await controlService.reconcile(body?.job);
        return json(200, { ok: true, result });
      } catch (error) {
        if (error instanceof TypeError) {
          return json(400, { ok: false, error: "invalid_request", detail: error.message, retryable: false });
        }
        const detail = error instanceof Error ? error.message : String(error);
        const retryable = error?.retryable !== false;
        const code = typeof error?.code === "string" && error.code !== ""
          ? error.code
          : "ASSET_GENERATION_FAILED";
        console.error(JSON.stringify({
          event: "asset_generation_failed",
          errorName: error?.constructor?.name ?? "Error",
          code,
          retryable,
          message: detail,
        }));
        return json(retryable ? 500 : 409, {
          ok: false,
          error: "asset_generation_failed",
          code,
          detail,
          retryable,
        });
      }
    },
  });
}
