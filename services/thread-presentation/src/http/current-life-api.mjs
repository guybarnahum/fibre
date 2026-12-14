// Role in Fibre: Thread Presentation service module for current life api (createPublicCurrentLifeApi).
// Projects privacy-bounded public Thread profiles, media, and visitor seams.
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;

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
  viewerOrigin = null,
} = {}) {
  if (typeof isPublicThread !== "function") throw new TypeError("public current-life API requires isPublicThread");
  if (typeof ensureCurrentPresent !== "function") throw new TypeError("public current-life API requires ensureCurrentPresent");
  if (typeof submitEncounter !== "function") throw new TypeError("public current-life API requires submitEncounter");

  return Object.freeze({
    async fetch(request) {
      const url=new URL(request.url);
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
      if(presentMatch===null&&encounterMatch===null&&interruptMatch===null)return null;
      const encounter=encounterMatch!==null;
      const interrupt=interruptMatch!==null;
      const match=encounterMatch??interruptMatch??presentMatch;

      if(request.headers.get("Origin")!==null&&allowedOrigin(request,viewerOrigin)===false){
        return json({ error:"origin_not_allowed" },request,viewerOrigin,403);
      }
      if(request.method==="OPTIONS")return new Response(null,{ status:204,headers:cors(request,viewerOrigin) });
      if(request.method!==((encounter||interrupt)?"POST":"GET")){
        return json({ error:"method_not_allowed" },request,viewerOrigin,405);
      }
      if(url.search!==""){
        return json({
          error:(encounter||interrupt)?"invalid_public_encounter":"invalid_public_visit",
          detail:(encounter||interrupt)
            ?"public encounter does not accept caller-authored time or scene parameters"
            :"public visit does not accept caller-authored time or scene parameters",
        },request,viewerOrigin,400);
      }

      let threadId;
      try{
        threadId=id("threadId",decodeURIComponent(match[1]));
      }catch(error){
        return json({
          error:(encounter||interrupt)?"invalid_public_encounter":"invalid_public_visit",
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

        const live=request.headers.get("accept")?.includes("text/event-stream");
        if(live){
          if(typeof streamEncounter!=="function")return json({error:"public_encounter_unavailable"},request,viewerOrigin,503);
          try{
            const response=await streamEncounter(threadId,body,request);
            if(!response.ok)return json({error:"public_encounter_unavailable"},request,viewerOrigin,response.status);
            return new Response(response.body,{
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

        if(result?.outcome==="accepted"
          && typeof result.situationId==="string"
          && typeof result.responseText==="string"
          && typeof result.encounterStoryId==="string"){
          return json({
            outcome:"accepted",
            situationId:result.situationId,
            responseText:result.responseText,
            encounterStoryId:result.encounterStoryId,
          },request,viewerOrigin);
        }
        if((result?.outcome==="decline"||result?.outcome==="defer")
          && typeof result.situationId==="string"){
          return json({
            outcome:result.outcome==="decline"?"declined":"deferred",
            situationId:result.situationId,
            expression:typeof result.expression==="string"?result.expression:null,
            ...(result.outcome==="defer"&&typeof result.suggestedAt==="string"
              ?{ suggestedAt:result.suggestedAt }
              :{}),
          },request,viewerOrigin);
        }
        if(result?.outcome==="unavailable" && typeof result.situationId==="string"){
          return json({
            outcome:"unavailable",
            situationId:result.situationId,
            reason:result.reason==="asleep"?"asleep":"unknown",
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

      return json({ currentPresent:{ payload:{
        ...present,
        // Visit-only, World-supplied clock context; not a rewritten historical present event.
        localTimeZone:admitted?.localTimeZone ?? null,
      } } },request,viewerOrigin);
    },
  });
}
