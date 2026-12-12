// Role in Fibre: Internal HTTP API for presenting work offers, inspecting
// commitments, and reconciling accepted work.
import {
  assertExactKeys,
  assertFiniteNumber,
  assertId,
  assertIsoTimestamp,
  assertPlainObject,
} from "./persistence-common.mjs";
import { constantTimeEqual, jsonNoStore as json, requireMethod } from "./http-common.mjs";

export function createInsideFibreWorkWriteApi({
  workService,
  workStore,
  fibreCreditStore,
  privateToken,
  now = () => new Date().toISOString(),
}) {
  requireMethod(workService, "Inside Fibre workService", "considerOffer");
  requireMethod(workService, "Inside Fibre workService", "reconcileAcceptedWork");
  requireMethod(workStore, "Inside Fibre workStore", "listCommitments");
  requireMethod(fibreCreditStore, "Inside Fibre fibreCreditStore", "balance");
  requireMethod(fibreCreditStore, "Inside Fibre fibreCreditStore", "listEntries");
  if (typeof privateToken !== "string" || privateToken.trim() === "") {
    throw new TypeError("Inside Fibre work API requires privateToken");
  }
  if (typeof now !== "function") throw new TypeError("Inside Fibre work API requires now()");

  return Object.freeze({
    async fetch(request) {
      const url = new URL(request.url);
      const offerRoute = url.pathname === "/internal/inside-fibre/work-offer";
      const stateRoute = url.pathname === "/internal/inside-fibre/work-state";
      if (!offerRoute && !stateRoute) return null;

      if (!constantTimeEqual(request.headers.get("x-fibre-private-token"), privateToken)) {
        return json({ error:"private_token_required" }, 403);
      }

      if (stateRoute) {
        if (request.method !== "GET") return json({ error:"method_not_allowed" }, 405);
        try {
          const threadId = url.searchParams.get("threadId");
          assertId("Inside Fibre work state.threadId", threadId);
          return json({
            ok:true,
            result:{
              threadId,
              fibreCredits:fibreCreditStore.balance(threadId),
              commitments:workStore.listCommitments(threadId).map((commitment) => ({
                commitmentId:commitment.commitmentId,
                startAt:commitment.startAt,
                endAt:commitment.endAt,
                fibreCredits:commitment.compensation.fibreCredits,
              })),
              settlements:fibreCreditStore.listEntries(threadId).map((entry) => ({
                commitmentId:entry.commitmentId,
                encounterStoryId:entry.encounterStoryId,
                amount:entry.amount,
                occurredAt:entry.occurredAt,
              })),
            },
          });
        } catch (error) {
          return json({ error:"invalid_inside_fibre_work_state", detail:error.message }, 400);
        }
      }

      if (request.method !== "POST") return json({ error:"method_not_allowed" }, 405);
      let body;
      try {
        body = await request.json();
        assertPlainObject("Inside Fibre work offer request", body);
        assertExactKeys("Inside Fibre work offer request", body, [
          "threadId",
          "startAt",
          "endAt",
          "fibreCredits",
        ]);
        assertId("Inside Fibre work offer.threadId", body.threadId);
        assertIsoTimestamp("Inside Fibre work offer.startAt", body.startAt);
        assertIsoTimestamp("Inside Fibre work offer.endAt", body.endAt);
        assertFiniteNumber("Inside Fibre work offer.fibreCredits", body.fibreCredits, {
          integer:true,
          minimum:1,
        });
      } catch (error) {
        return json({ error:"invalid_inside_fibre_work_offer", detail:error.message }, 400);
      }

      try {
        const considered = await workService.considerOffer({
          threadId:body.threadId,
          at:now(),
          startAt:body.startAt,
          endAt:body.endAt,
          fibreCredits:body.fibreCredits,
        });
        if (considered.decision === "decline") {
          return json({
            ok:true,
            result:{
              threadId:body.threadId,
              decision:"decline",
              reason:considered.reason,
              offerId:considered.offer.offerId,
              startAt:considered.offer.startAt,
              endAt:considered.offer.endAt,
              fibreCredits:considered.offer.compensation.fibreCredits,
              commitmentId:null,
              planning:null,
            },
          });
        }

        const planning = await workService.reconcileAcceptedWork(considered.commitment.commitmentId);
        return json({
          ok:true,
          result:{
            threadId:body.threadId,
            decision:"accept",
            reason:considered.reason,
            offerId:considered.offer.offerId,
            startAt:considered.commitment.startAt,
            endAt:considered.commitment.endAt,
            fibreCredits:considered.commitment.compensation.fibreCredits,
            commitmentId:considered.commitment.commitmentId,
            planning:{
              state:planning.state,
              planId:planning.plan?.planId ?? null,
            },
          },
        });
      } catch (error) {
        return json({
          error:"inside_fibre_work_offer_failed",
          detail:error instanceof Error ? error.message : String(error),
        }, 503);
      }
    },
  });
}
