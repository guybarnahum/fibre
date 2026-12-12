// Role in Fibre: Internal HTTP API for admitting World environmental
// encounters.
import {
  assertExactKeys,
  assertId,
  assertPlainObject,
} from "./persistence-common.mjs";
import { constantTimeEqual, jsonNoStore as json } from "./http-common.mjs";

export function createEnvironmentalEncounterWriteApi({
  encounterService,
  privateToken,
  now = () => new Date().toISOString(),
} = {}) {
  if (!encounterService || typeof encounterService.encounter !== "function") {
    throw new TypeError("environmental encounter API requires encounterService.encounter");
  }
  if (typeof privateToken !== "string" || privateToken.trim() === "") {
    throw new TypeError("environmental encounter API requires privateToken");
  }
  if (typeof now !== "function") throw new TypeError("environmental encounter API requires now()");

  return Object.freeze({
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname !== "/internal/environmental-encounter") return null;
      if (request.method !== "POST") return json({ error:"method_not_allowed" }, 405);
      if (!constantTimeEqual(request.headers.get("x-fibre-private-token"), privateToken)) {
        return json({ error:"private_token_required" }, 403);
      }

      let body;
      try {
        body = await request.json();
        assertPlainObject("environmental encounter request", body);
        assertExactKeys("environmental encounter request", body, ["threadId"]);
        assertId("environmental encounter threadId", body.threadId);
      } catch (error) {
        return json({ error:"invalid_environmental_encounter", detail:error.message }, 400);
      }

      const result = await encounterService.encounter({
        threadId:body.threadId,
        at:now(),
      });
      return json({ ok:true, result });
    },
  });
}
