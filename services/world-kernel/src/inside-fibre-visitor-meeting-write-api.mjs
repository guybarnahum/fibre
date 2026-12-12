// Role in Fibre: Internal HTTP API for scheduled Inside Fibre visitor
// meetings.
import {
  assertExactKeys,
  assertId,
  assertIsoTimestamp,
  assertNonEmpty,
  assertPlainObject,
} from "./persistence-common.mjs";
import { constantTimeEqual, jsonNoStore as json, requireMethod } from "./http-common.mjs";

export function createInsideFibreVisitorMeetingWriteApi({
  meetingService,
  publication,
  privateToken,
  now = () => new Date().toISOString(),
}) {
  requireMethod(meetingService, "Inside Fibre meetingService", "enter");
  requireMethod(meetingService, "Inside Fibre meetingService", "encounter");
  requireMethod(publication, "Inside Fibre publication", "publishCurrentSituation");
  if (typeof privateToken !== "string" || privateToken.trim() === "") {
    throw new TypeError("Inside Fibre meeting API requires privateToken");
  }
  if (typeof now !== "function") throw new TypeError("Inside Fibre meeting API requires now()");

  return Object.freeze({
    async fetch(request) {
      const url = new URL(request.url);
      const entry = url.pathname === "/internal/inside-fibre/meeting-entry";
      const encounter = url.pathname === "/internal/inside-fibre/visitor-encounter";
      if (!entry && !encounter) return null;
      if (request.method !== "POST") return json({ error:"method_not_allowed" }, 405);
      if (!constantTimeEqual(request.headers.get("x-fibre-private-token"), privateToken)) {
        return json({ error:"private_token_required" }, 403);
      }

      let body;
      try {
        body = await request.json();
        assertPlainObject("Inside Fibre meeting request", body);
        if (entry) {
          const keys = Object.hasOwn(body, "expectedSituationId")
            ? ["threadId", "expectedSituationId"]
            : ["threadId"];
          assertExactKeys("Inside Fibre meeting entry", body, keys);
          assertId("Inside Fibre meeting entry.threadId", body.threadId);
          if (Object.hasOwn(body, "expectedSituationId")) {
            assertId("Inside Fibre meeting entry.expectedSituationId", body.expectedSituationId);
          }
        } else {
          assertExactKeys("Inside Fibre visitor encounter", body, [
            "threadId",
            "expectedSituationId",
            "utterance",
            "occurredAt",
          ]);
          assertId("Inside Fibre visitor encounter.threadId", body.threadId);
          assertId("Inside Fibre visitor encounter.expectedSituationId", body.expectedSituationId);
          assertNonEmpty("Inside Fibre visitor encounter.utterance", body.utterance);
          assertIsoTimestamp("Inside Fibre visitor encounter.occurredAt", body.occurredAt);
        }
      } catch (error) {
        return json({ error:"invalid_inside_fibre_meeting", detail:error.message }, 400);
      }

      if (entry) {
        const expectedSituationId = body.expectedSituationId ?? null;
        const admitted = await meetingService.enter({
          threadId:body.threadId,
          at:now(),
          expectedSituationId,
        });
        if (admitted === null) {
          return json({
            error:expectedSituationId === null ? "thread_meeting_unavailable" : "thread_meeting_changed",
          }, 409);
        }
        const published = await publication.publishCurrentSituation(admitted.situation);
        return json({
          ok:true,
          result:{
            threadId:body.threadId,
            situationId:admitted.situation.situationId,
            availability:admitted.availability,
            present:published.present,
          },
        });
      }

      const result = await meetingService.encounter({
        threadId:body.threadId,
        expectedSituationId:body.expectedSituationId,
        utterance:body.utterance,
        at:body.occurredAt,
      });
      if (result === null) return json({ error:"thread_meeting_changed" }, 409);
      return json({
        ok:true,
        result:{
          situationId:result.situationId,
          responseText:result.responseText,
          encounterStoryId:result.encounterStory.encounterId,
        },
      });
    },
  });
}
