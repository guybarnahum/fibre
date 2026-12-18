// Role in Fibre: Thread Presentation service module for current life api (createPublicCurrentLifeApi).
// Projects privacy-bounded public Thread profiles, media, and visitor seams.
//
// Option D Host/Thread separation:
// - Host owns adult entry terms metadata, unmistakable Thread name + FIN projection,
//   quiet host-authored crisis-help notices on acute distress cues, and conduct reporting.
// - World/Thread owns the Thread's own voice; nothing here modifies or blocks Thread speech.
import {
  HOST_MEET_ENTRY_POLICY,
  buildCrisisHostNotice,
  detectAcuteDistressHostNotice,
  mergeHostNoticeIntoSseStream,
} from "../host-crisis-support.mjs";
import { parseConductReportSubmission } from "../conduct-reports.mjs";

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;

// ---------------------------------------------------------------------------
// Origin, CORS & JSON Response Helpers
// ---------------------------------------------------------------------------

function id(name, value) {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) throw new TypeError(`${name} is invalid`);
  return value;
}

function allowedOrigin(request, viewerOrigin) {
  const origin = request.headers.get("Origin");
  if (origin === null) return null;
  return viewerOrigin && origin === viewerOrigin ? origin : false;
}

function cors(request, viewerOrigin) {
  const origin = allowedOrigin(request, viewerOrigin);
  if (!origin) return {};
  return {
    "Access-Control-Allow-Origin":origin,
    "Access-Control-Allow-Methods":"GET, POST, OPTIONS",
    "Access-Control-Allow-Headers":"Content-Type, X-Fibre-Visitor-Witness",
    "Vary":"Origin",
  };
}

function json(value, request, viewerOrigin, status = 200) {
  return Response.json(value, {
    status,
    headers:{ ...cors(request, viewerOrigin), "Cache-Control":"no-store" },
  });
}

function safeDetail(error) {
  const value=error?.body?.detail ?? error?.message;
  return typeof value==="string"&&value.trim()!==""?value.trim():null;
}

export function createPublicCurrentLifeApi({
  isPublicThread,
  ensureCurrentPresent,
  submitEncounter,
  streamEncounter = null,
  interruptEncounter = null,
  issueVisitorWitness = null,
  verifyVisitorWitness = null,
  revokeVisitorWitness = null,
  readPublicThreadIdentity = null,
  submitConductReport = null,
  classifyAcuteDistress = null,
  onPresentViewed = null,
  viewerOrigin = null,
} = {}) {
  if (typeof isPublicThread !== "function") throw new TypeError("public current-life API requires isPublicThread");
  if (typeof ensureCurrentPresent !== "function") throw new TypeError("public current-life API requires ensureCurrentPresent");
  if (typeof submitEncounter !== "function") throw new TypeError("public current-life API requires submitEncounter");

  return Object.freeze({
    async fetch(request) {
      const url=new URL(request.url);
      // -------------------------------------------------------------------
      // Opt-in Returning-Visitor Witness Issuance & Revocation (K2)
      // -------------------------------------------------------------------
      if(url.pathname==="/api/visitor/witness"){
        if(request.headers.get("Origin")!==null&&allowedOrigin(request,viewerOrigin)===false){
          return json({ error:"origin_not_allowed" },request,viewerOrigin,403);
        }
        if(request.method==="OPTIONS")return new Response(null,{ status:204,headers:cors(request,viewerOrigin) });
        if(request.method!=="POST")return json({ error:"method_not_allowed" },request,viewerOrigin,405);
        if(typeof issueVisitorWitness!=="function"){
          return json({ error:"visitor_witness_unavailable" },request,viewerOrigin,503);
        }
        try{
          return json(await issueVisitorWitness(request),request,viewerOrigin);
        }catch(error){
          return json({ error:"visitor_witness_unavailable",detail:safeDetail(error) },request,viewerOrigin,503);
        }
      }
      if(url.pathname==="/api/visitor/revoke"){
        if(request.headers.get("Origin")!==null&&allowedOrigin(request,viewerOrigin)===false){
          return json({ error:"origin_not_allowed" },request,viewerOrigin,403);
        }
        if(request.method==="OPTIONS")return new Response(null,{ status:204,headers:cors(request,viewerOrigin) });
        if(request.method!=="POST")return json({ error:"method_not_allowed" },request,viewerOrigin,405);
        if(typeof revokeVisitorWitness!=="function"||typeof verifyVisitorWitness!=="function"){
          return json({ error:"visitor_witness_unavailable" },request,viewerOrigin,503);
        }
        let token=request.headers.get("x-fibre-visitor-witness");
        if(!token||token.trim()===""){
          try{
            const body=await request.json();
            if(typeof body?.visitorWitness==="string"&&body.visitorWitness.trim()!==""){
              token=body.visitorWitness.trim();
            }
          }catch{ /* Empty or non-JSON body handled below as missing token. */ }
        }
        if(!token||token.trim()===""){
          return json({ error:"invalid_visitor_witness",detail:"visitor witness token is required" },request,viewerOrigin,400);
        }
        const verified=await verifyVisitorWitness(token.trim(),request);
        if(verified===null||typeof verified?.visitorPrincipal!=="string"){
          return json({ error:"invalid_visitor_witness",detail:"visitor witness signature could not be verified" },request,viewerOrigin,400);
        }
        try{
          await revokeVisitorWitness(verified,request);
          return new Response(null,{ status:204,headers:{ ...cors(request,viewerOrigin),"Cache-Control":"no-store" } });
        }catch(error){
          return json({ error:"visitor_witness_unavailable",detail:safeDetail(error) },request,viewerOrigin,503);
        }
      }
      const presentMatch=/^\/api\/threads\/([^/]+)\/present$/.exec(url.pathname);
      const encounterMatch=/^\/api\/threads\/([^/]+)\/encounter$/.exec(url.pathname);
      const interruptMatch=/^\/api\/threads\/([^/]+)\/encounter\/([^/]+)\/interrupt$/.exec(url.pathname);
      const conductReportMatch=/^\/api\/threads\/([^/]+)\/conduct-reports$/.exec(url.pathname);
      if(presentMatch===null&&encounterMatch===null&&interruptMatch===null&&conductReportMatch===null)return null;
      const encounter=encounterMatch!==null;
      const interrupt=interruptMatch!==null;
      const conductReport=conductReportMatch!==null;
      const match=encounterMatch??interruptMatch??conductReportMatch??presentMatch;

      if(request.headers.get("Origin")!==null&&allowedOrigin(request,viewerOrigin)===false){
        return json({ error:"origin_not_allowed" },request,viewerOrigin,403);
      }
      if(request.method==="OPTIONS")return new Response(null,{ status:204,headers:cors(request,viewerOrigin) });
      if(request.method!==((encounter||interrupt||conductReport)?"POST":"GET")){
        return json({ error:"method_not_allowed" },request,viewerOrigin,405);
      }
      if(url.search!==""){
        return json({
          error:conductReport
            ?"invalid_conduct_report"
            :(encounter||interrupt)?"invalid_public_encounter":"invalid_public_visit",
          detail:conductReport
            ?"conduct report does not accept query parameters"
            :(encounter||interrupt)
              ?"public encounter does not accept caller-authored time or scene parameters"
              :"public visit does not accept caller-authored time or scene parameters",
        },request,viewerOrigin,400);
      }

      let threadId;
      try{
        threadId=id("threadId",decodeURIComponent(match[1]));
      }catch(error){
        return json({
          error:conductReport
            ?"invalid_conduct_report"
            :(encounter||interrupt)?"invalid_public_encounter":"invalid_public_visit",
          detail:error.message,
        },request,viewerOrigin,400);
      }

      let visible;
      try{
        visible=await isPublicThread(threadId,request);
      }catch(error){
        return json({
          error:"public_thread_unavailable",
          ...(safeDetail(error)===null?{}:{ detail:safeDetail(error) }),
        },request,viewerOrigin,503);
      }
      if(visible!==true)return json({ error:"not_found" },request,viewerOrigin,404);

      // -------------------------------------------------------------------
      // Public Conduct Reports (Option D Host Rail -> Admin Monitoring)
      // -------------------------------------------------------------------
      if(conductReport){
        if(typeof submitConductReport!=="function"){
          return json({ error:"conduct_reports_unavailable" },request,viewerOrigin,503);
        }
        let parsed;
        try{
          parsed=parseConductReportSubmission(await request.json());
        }catch(error){
          return json({ error:"invalid_conduct_report",detail:error.message },request,viewerOrigin,400);
        }
        let witnessToken=parsed.visitorWitness??request.headers.get("x-fibre-visitor-witness");
        let visitorPrincipal=null;
        if(witnessToken!==null&&witnessToken.trim()!==""){
          if(typeof verifyVisitorWitness!=="function"){
            return json({ error:"visitor_witness_unavailable" },request,viewerOrigin,503);
          }
          const verified=await verifyVisitorWitness(witnessToken.trim(),request);
          if(verified===null||typeof verified?.visitorPrincipal!=="string"){
            return json({ error:"invalid_visitor_witness",detail:"visitor witness signature could not be verified" },request,viewerOrigin,400);
          }
          visitorPrincipal=verified.visitorPrincipal;
        }
        let identity=null;
        if(typeof readPublicThreadIdentity==="function"){
          try{ identity=await readPublicThreadIdentity(threadId,request); }catch{ identity=null; }
        }
        try{
          const created=await submitConductReport({
            threadId,
            threadDisplayName:identity?.displayName??null,
            fibreIdentityNumber:identity?.fibreIdentityNumber??null,
            category:parsed.category,
            note:parsed.note,
            encounterStoryId:parsed.encounterStoryId,
            situationId:parsed.situationId,
            visitorPrincipal,
          },request);
          return json({
            reportId:created.reportId,
            reportedAt:created.reportedAt,
            threadId:created.threadId,
            category:created.category,
            status:created.status,
          },request,viewerOrigin,201);
        }catch(error){
          return json({
            error:"conduct_reports_unavailable",
            ...(safeDetail(error)===null?{}:{ detail:safeDetail(error) }),
          },request,viewerOrigin,503);
        }
      }

      if(interrupt){
        let requestId;
        try{requestId=id("requestId",decodeURIComponent(interruptMatch[2]));}
        catch(error){return json({error:"invalid_public_encounter",detail:error.message},request,viewerOrigin,400);}
        if(typeof interruptEncounter!=="function"){
          return json({error:"public_encounter_unavailable"},request,viewerOrigin,503);
        }
        try{
          return json(await interruptEncounter(threadId,requestId,request),request,viewerOrigin);
        }catch(error){
          return json({error:"public_encounter_unavailable",detail:safeDetail(error)},request,viewerOrigin,503);
        }
      }

      // -------------------------------------------------------------------
      // Public Visitor Encounter (JSON & SSE) + Option D Quiet Host Notice
      // -------------------------------------------------------------------
      if(encounter){
        let body;
        let witnessToken = request.headers.get("x-fibre-visitor-witness");
        try{
          body=await request.json();
          if(!body||typeof body!=="object"||Array.isArray(body))throw new TypeError("encounter body must be an object");
          const allowed = new Set(["requestId","situationId","utterance","priorEncounterStoryId","visitorWitness"]);
          const keys=Object.keys(body);
          if(!keys.every((k)=>allowed.has(k))
            ||!Object.hasOwn(body,"requestId")
            ||!Object.hasOwn(body,"situationId")
            ||!Object.hasOwn(body,"utterance")){
            throw new TypeError("encounter body must contain requestId, situationId, utterance and optional priorEncounterStoryId or visitorWitness");
          }
          id("requestId",body.requestId);
          id("situationId",body.situationId);
          if(typeof body.utterance!=="string"||body.utterance.trim()===""){
            throw new TypeError("utterance is required");
          }
          if(body.priorEncounterStoryId!==undefined){
            id("priorEncounterStoryId",body.priorEncounterStoryId);
          }
          if(body.visitorWitness!==undefined){
            if(typeof body.visitorWitness!=="string"||body.visitorWitness.trim()===""){
              throw new TypeError("visitorWitness must be a non-empty token string");
            }
            witnessToken=body.visitorWitness.trim();
          }
          body={
            requestId:body.requestId,
            situationId:body.situationId,
            utterance:body.utterance.trim(),
            ...(body.priorEncounterStoryId===undefined
              ?{}
              :{ priorEncounterStoryId:body.priorEncounterStoryId }),
          };
        }catch(error){
          return json({ error:"invalid_public_encounter",detail:error.message },request,viewerOrigin,400);
        }

        if(witnessToken!==null&&witnessToken.trim()!==""){
          if(typeof verifyVisitorWitness!=="function"){
            return json({ error:"visitor_witness_unavailable" },request,viewerOrigin,503);
          }
          const verified=await verifyVisitorWitness(witnessToken.trim(),request);
          if(verified===null||typeof verified?.visitorPrincipal!=="string"){
            return json({ error:"invalid_visitor_witness",detail:"visitor witness signature could not be verified" },request,viewerOrigin,400);
          }
          body={ ...body, visitorPrincipal:verified.visitorPrincipal };
        }

        // Option D: evaluate Layer 1 regex immediately AND run Layer 2 host classifier in parallel
        // with the Thread encounter. Never alters body.utterance or puts words into the Thread's mouth.
        const countryCode=request.headers.get("cf-ipcountry");
        const regexHostNotice=detectAcuteDistressHostNotice(body.utterance,{ countryCode });
        const asyncHostNotice=regexHostNotice===null&&typeof classifyAcuteDistress==="function"
          ?Promise.resolve().then(()=>classifyAcuteDistress(body.utterance,request))
            .then((classified)=>classified?.distress===true?buildCrisisHostNotice({ countryCode }):null)
            .catch((error)=>{
              console.warn(JSON.stringify({
                event:"host-crisis-classifier-failed",
                message:error instanceof Error?error.message:String(error),
              }));
              return null;
            })
          :null;

        const live=request.headers.get("accept")?.includes("text/event-stream");
        if(live){
          if(typeof streamEncounter!=="function")return json({error:"public_encounter_unavailable"},request,viewerOrigin,503);
          try{
            const response=await streamEncounter(threadId,body,request);
            if(!response.ok)return json({error:"public_encounter_unavailable"},request,viewerOrigin,response.status);
            return new Response(mergeHostNoticeIntoSseStream(response.body,regexHostNotice,asyncHostNotice),{
              status:response.status,
              headers:{
                ...cors(request,viewerOrigin),
                "content-type":"text/event-stream; charset=utf-8",
                "cache-control":"no-store",
              },
            });
          }catch(error){
            return json({error:"public_encounter_unavailable",detail:safeDetail(error)},request,viewerOrigin,503);
          }
        }

        let result;
        try{
          result=await submitEncounter(threadId,body,request);
        }catch(error){
          const detail=safeDetail(error);
          if(error?.status===409&&error?.body?.error==="encounter_scene_changed"){
            return json({
              error:"encounter_scene_changed",
              ...(typeof error.body.currentSituationId==="string"
                ?{ currentSituationId:error.body.currentSituationId }
                :{}),
            },request,viewerOrigin,409);
          }
          return json({
            error:"public_encounter_unavailable",
            ...(detail===null?{}:{ detail }),
          },request,viewerOrigin,503);
        }

        const hostNotice=regexHostNotice??(asyncHostNotice===null?null:await asyncHostNotice);
        const hostNoticeField=hostNotice===null?{}:{ hostNotice };
        if(result?.outcome==="accepted"
          && typeof result.situationId==="string"
          && typeof result.responseText==="string"
          && typeof result.encounterStoryId==="string"){
          return json({
            outcome:"accepted",
            situationId:result.situationId,
            responseText:result.responseText,
            encounterStoryId:result.encounterStoryId,
            ...hostNoticeField,
          },request,viewerOrigin);
        }
        if((result?.outcome==="decline"||result?.outcome==="defer")
          && typeof result.situationId==="string"){
          return json({
            outcome:result.outcome==="decline"?"declined":"deferred",
            situationId:result.situationId,
            expression:typeof result.expression==="string"?result.expression:null,
            ...(typeof result.encounterStoryId==="string"
              ?{ encounterStoryId:result.encounterStoryId }
              :{}),
            ...(result.outcome==="defer"&&typeof result.suggestedAt==="string"
              ?{ suggestedAt:result.suggestedAt }
              :{}),
            ...hostNoticeField,
          },request,viewerOrigin);
        }
        if(result?.outcome==="unavailable" && typeof result.situationId==="string"){
          return json({
            outcome:"unavailable",
            situationId:result.situationId,
            reason:result.reason==="asleep"?"asleep":"unknown",
            ...hostNoticeField,
          },request,viewerOrigin);
        }
        return json({ error:"public_encounter_unavailable" },request,viewerOrigin,503);
      }

      let admitted;
      try{
        admitted=await ensureCurrentPresent(threadId,request);
      }catch(error){
        const detail=safeDetail(error);
        if(error?.status===409){
          return json({
            error:"lived_now_unavailable",
            ...(detail===null?{}:{ detail }),
          },request,viewerOrigin,409);
        }
        return json({
          error:"lived_now_unavailable",
          ...(detail===null?{}:{ detail }),
        },request,viewerOrigin,503);
      }

      const present=admitted?.present??admitted;
      if(!present||typeof present!=="object"||Array.isArray(present)||typeof present.situationId!=="string"){
        return json({ error:"public_present_unavailable" },request,viewerOrigin,503);
      }

      // ADR-0051 Rule 8: a human opening /meet views this present, so request
      // its scene depiction lazily (best-effort; canonical portrait shows meanwhile).
      if(typeof onPresentViewed==="function"){
        const logFailure=(error)=>console.warn(JSON.stringify({
          event:"present-depiction-on-view-failed",
          surface:"meet_present",
          threadId,
          message:error instanceof Error?error.message:String(error),
        }));
        try{
          const pending=onPresentViewed({ threadId, present });
          if(pending&&typeof pending.catch==="function")pending.catch(logFailure);
        }catch(error){ logFailure(error); }
      }

      let identity=null;
      if(typeof readPublicThreadIdentity==="function"){
        try{ identity=await readPublicThreadIdentity(threadId,request); }catch{ identity=null; }
      }

      return json({
        currentPresent:{ payload:{
          ...present,
          // Visit-only, World-supplied clock context; not a rewritten historical present event.
          localTimeZone:admitted?.localTimeZone ?? null,
        } },
        hostEntryPolicy:HOST_MEET_ENTRY_POLICY,
        ...(identity===null?{}:{
          threadIdentity:{
            threadId,
            displayName:identity.displayName??null,
            fibreIdentityNumber:identity.fibreIdentityNumber??null,
            isFibreAiIndividual:true,
          },
        }),
      },request,viewerOrigin);
    },
  });
}
