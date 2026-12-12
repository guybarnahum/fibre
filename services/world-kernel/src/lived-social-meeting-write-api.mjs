// Role in Fibre: Internal HTTP API for triggering co-present social meeting
// evaluation between Threads.
import {
  assertExactKeys,
  assertId,
  assertPlainObject,
} from "./persistence-common.mjs";
import { constantTimeEqual, jsonNoStore as json } from "./http-common.mjs";

export function createSocialMeetingWriteApi({
  meetingService,
  privateToken,
  now = () => new Date().toISOString(),
}) {
  if (meetingService === null || typeof meetingService !== "object" || typeof meetingService.meet !== "function") {
    throw new TypeError("social meeting API requires meetingService.meet");
  }
  if (typeof privateToken !== "string" || privateToken.trim() === "") {
    throw new TypeError("social meeting API requires privateToken");
  }

  return Object.freeze({
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname !== "/internal/social-meeting") return null;
      if (request.method !== "POST") return json({ error:"method_not_allowed" }, 405);
      if (!constantTimeEqual(request.headers.get("x-fibre-private-token"), privateToken)) {
        return json({ error:"private_token_required" }, 403);
      }

      let body;
      try {
        body = await request.json();
        assertPlainObject("social meeting request", body);
        assertExactKeys("social meeting request", body, ["initiatorThreadId"]);
        assertId("social meeting initiatorThreadId", body.initiatorThreadId);
      } catch (error) {
        return json({ error:"invalid_social_meeting", detail:error.message }, 400);
      }

      const result = await meetingService.meet({
        initiatorThreadId:body.initiatorThreadId,
        at:now(),
      });
      return json({ ok:true, result });
    },
  });
}
