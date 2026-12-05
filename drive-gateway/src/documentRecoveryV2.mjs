import { buildSignedPdf } from "./pdf.mjs";
import { sha256Hex, canonicalJson, HttpError } from "./util.mjs";
import { assessRecoveryEvidence } from "./signatureRecovery.mjs";
import { buildUnarchivedCompletedCopy } from "./courtRecoveryCopy.mjs";
import { resolveEnvelopeFinalisationEnvironment, verifyChain } from "./signing.mjs";

const isOwner=(envelope,user)=>Boolean(user?.uid)&&[
  envelope?.createdBy,envelope?.createdByUid,envelope?.ownerUid,envelope?.senderUid
].includes(user.uid);
const safeError=error=>String(error?.message||error||"Unknown error").slice(0,240);
const fail=(stageCode,error)=>({stageCode,status:"FAIL",errorCode:String(error?.code||error?.name||"RECOVERY_STAGE_FAILED"),message:safeError(error)});
const pass=(stageCode,details={})=>({stageCode,status:"PASS",errorCode:null,message:null,...details});
const notChecked=(stageCode,reason="NOT_CHECKED")=>({stageCode,status:"NOT_CHECKED",errorCode:null,message:reason});
const attemptId=async(envelopeId,operation,sourceHash)=>"recovery-"+(await sha256Hex([envelopeId,operation,sourceHash||"NO_SOURCE_HASH"].join("|"))).slice(0,48);

async function loadOwnerTrialEnvelope(ctx,user,envelopeId){
  if(!user?.uid)throw new HttpError(401,"Authentication required.");
  const envelope=await ctx.meta.get("envelopes",envelopeId);
  if(!envelope)throw new HttpError(404,"Envelope not found.");
  if(!isOwner(envelope,user))throw new HttpError(403,"Only the envelope owner may use document recovery.");
  if(!["TRIAL","STAGING"].includes(String(ctx.env?.IRPA_ENVIRONMENT||"").trim().toUpperCase())||
     String(envelope.dataEnvironment||"").trim().toUpperCase()!=="TRIAL"){
    const error=new HttpError(409,"Document Recovery V2 is restricted to TRIAL runtime and TRIAL envelope data.");
    error.code="RECOVERY_TRIAL_ONLY";
    throw error;
  }
  await resolveEnvelopeFinalisationEnvironment(ctx,envelope);
  return envelope;
}

async function verifyLogRecord(record){
  if(!record||typeof record!=="object")throw Object.assign(new Error("RECOVERY_LOG_READBACK_MISSING"),{code:"RECOVERY_LOG_READBACK_MISSING"});
  const { _v, recordHash, ...payload }=record;
  const actual=await sha256Hex(canonicalJson(payload));
  if(!recordHash||actual!==recordHash)throw Object.assign(new Error("RECOVERY_LOG_HASH_MISMATCH"),{code:"RECOVERY_LOG_HASH_MISMATCH"});
  return true;
}
async function persistLog(ctx,envelopeId,operation,sourceHash,stages,resultCode){
  const id=await attemptId(envelopeId,operation,sourceHash);
  const payload={schema:"IRPA-DOCUMENT-RECOVERY-LOG-1",attemptId:id,envelopeId,operation,sourceHash:sourceHash||null,resultCode,
    stages:stages.map((stage,index)=>({sequence:index+1,...stage}))};
  const record={...payload,recordHash:await sha256Hex(canonicalJson(payload))};
  const existing=await ctx.meta.get("documentRecoveryLogs",id);
  if(existing){await verifyLogRecord(existing);return {attemptId:id,reused:true};}
  try{
    await ctx.meta.create("documentRecoveryLogs",id,record);
    const saved=await ctx.meta.get("documentRecoveryLogs",id);
    await verifyLogRecord(saved);
    return{attemptId:id,reused:false};
  }catch(error){
    const raced=await ctx.meta.get("documentRecoveryLogs",id);
    if(raced){await verifyLogRecord(raced);return{attemptId:id,reused:true};}
    throw error;
  }
}

export async function runDocumentRecoveryV2(ctx,user,operation,envelopeId){
  if(!["diagnose","evidence","completed-copy"].includes(operation))throw new HttpError(400,"Unsupported recovery operation.");
  const stages=[];
  let envelope=null,sourceHash=null;
  try{
    envelope=await loadOwnerTrialEnvelope(ctx,user,envelopeId);
    stages.push(pass("AUTHORIZE"),pass("TRIAL_ENVIRONMENT"),pass("LOAD_ENVELOPE"));
  }catch(error){stages.push(fail("AUTHORIZE_OR_ENVIRONMENT",error));throw error;}
  if(operation==="evidence"){
    let result;
    try{result=await assessRecoveryEvidence(ctx,user,envelopeId,{recordAccess:false});sourceHash=result.sourceHash||null;stages.push(pass("ASSESS_EVIDENCE",{sourceHash}));}
    catch(error){stages.push(fail("ASSESS_EVIDENCE",error));await persistLog(ctx,envelopeId,operation,null,stages,"FAIL");throw error;}
    const log=await persistLog(ctx,envelopeId,operation,null,stages,"PASS");
    return {...result,recoveryAttempt:log};
  }
  if(operation==="completed-copy"){
    sourceHash=String(envelope.completion?.archivePending?.finalHash||"").toLowerCase()||null;
    let result;
    try{result=await buildUnarchivedCompletedCopy(ctx,user,envelopeId);stages.push(pass("LOOKUP_ARCHIVE_PENDING"),pass("VERIFY_PRESERVED_COPY",{sha256:result.hash}));}
    catch(error){stages.push(fail("LOOKUP_OR_VERIFY_PRESERVED_COPY",error));await persistLog(ctx,envelopeId,operation,sourceHash,stages,"FAIL");throw error;}
    const log=await persistLog(ctx,envelopeId,operation,sourceHash,stages,"PASS");
    return {...result,generatedAt:result.generatedAt||"NOT RECORDED",recoveryAttempt:log};
  }

  const report={schema:"IRPA-FINALISATION-DIAGNOSTIC-2",envelopeId:String(envelope.id),status:envelope.status,readOnly:true,
    generatedAt:envelope.finalisationRecord?.generatedAt||envelope.completion?.completedAt||"NOT RECORDED",
    timezone:"East Africa Time (UTC+3)",steps:[],fieldChecks:[],
    summary:{passed:0,failed:0,notChecked:0,firstFailedStage:null}};
  const storedStages=envelope.finalisationRecord?.stages;
  const stageRecorded=storedStages&&typeof storedStages==="object"&&Object.keys(storedStages).length>0;
  report.steps.push(stageRecorded?pass("FINALISATION_STAGE_RECORD"):fail("FINALISATION_STAGE_RECORD",Object.assign(new Error("FINALISATION_STAGE_NOT_RECORDED"),{code:"FINALISATION_STAGE_NOT_RECORDED"})));
  stages.push(stageRecorded?pass("VERIFY_FINALISATION_STAGE"):fail("VERIFY_FINALISATION_STAGE",Object.assign(new Error("FINALISATION_STAGE_NOT_RECORDED"),{code:"FINALISATION_STAGE_NOT_RECORDED"})));
  const auditValid=await verifyChain(Array.isArray(envelope.events)?envelope.events:[]);
  report.steps.push(auditValid?pass("AUDIT_CHAIN"):fail("AUDIT_CHAIN",new Error("AUDIT_CHAIN_HASH_MISMATCH")));
  stages.push(auditValid?pass("VERIFY_AUDIT_CHAIN"):fail("VERIFY_AUDIT_CHAIN",new Error("AUDIT_CHAIN_HASH_MISMATCH")));
  const fields=(Array.isArray(envelope.fields)?envelope.fields:[]).filter(field=>[1,3].includes(Number(field?.page)));
  report.fieldChecks=fields.map(field=>({page:Number(field.page),fieldId:String(field.fieldId||"UNKNOWN_FIELD").slice(0,100),
    type:String(field.type||"Unknown"),rotation:Number(field.rotation||0),
    position:{x:Number(field.x),y:Number(field.y),width:Number(field.width),height:Number(field.height)},
    status:["Signature","Initials","Date","Name","Title","Text","Number","Comment","Remarks","Checkbox"].includes(field.type)&&[0,90,180,270].includes(Number(field.rotation||0))&&[field.x,field.y,field.width,field.height].every(value=>Number.isFinite(Number(value)))?"PASS":"FAIL"}));
  let document=null,bytes=null,finalBytes=null;
  try{
    if(!["CompletionFailed","Completing","Completed"].includes(envelope.status))throw new Error("Envelope status is not eligible for finalisation diagnosis.");
    document=await ctx.meta.get("documents",envelope.documentId);
    if(!document?.primaryStorageId)throw new Error("The original PDF storage reference is missing.");
    bytes=await ctx.storage.get(document.primaryStorageId);
    if(!(bytes instanceof Uint8Array)||!bytes.length)throw new Error("The original PDF is unavailable.");
    sourceHash=await sha256Hex(bytes);
    const expected=String(envelope.documentHash||document.sha256||document.hash||"").toLowerCase();
    if(expected&&sourceHash!==expected)throw Object.assign(new Error("The source PDF hash does not match its recorded value."),{code:"SOURCE_HASH_MISMATCH"});
    report.steps.push(pass("SOURCE_HASH",{sha256:sourceHash}));
    stages.push(pass("VERIFY_SOURCE",{sha256:sourceHash}));
  }catch(error){report.steps.push(fail("SOURCE_HASH",error));stages.push(fail("VERIFY_SOURCE",error));}
  if(bytes&&sourceHash&&report.steps.find(step=>step.stageCode==="SOURCE_HASH")?.status==="PASS"){
    try{
      const recordedCompletedAt=envelope.completion?.completedAt||envelope.finalisationRecord?.completedAt||"NOT RECORDED";
      finalBytes=await buildSignedPdf(bytes,{envelopeId:envelope.id,documentId:envelope.documentId,title:envelope.title,
        originalHash:envelope.documentHash||sourceHash,chainHead:envelope.events?.at(-1)?.hash||"GENESIS",
        events:envelope.events||[],completedAt:recordedCompletedAt,
        signers:(envelope.signers||[]).map(s=>({id:s.id,uid:s.uid,name:s.name,email:s.email,signedAt:s.signedAt,ip:s.ip,
          signatureType:s.signatureType,signatureValue:s.signatureValue,fieldValues:s.fieldValues||{},
          signerDeclarations:s.signerDeclarations||{},signerNameMatch:s.signerNameMatch||null,
          declarationDiscrepancy:s.declarationDiscrepancy||null})),fields:envelope.fields||[]});
      report.steps.push(pass("PDF_BUILD",{byteLength:finalBytes.byteLength,completedAt:recordedCompletedAt}));
      const outputHash=await sha256Hex(finalBytes);
      report.steps.push(pass("HASH",{byteLength:finalBytes.byteLength,sha256:outputHash}));
      stages.push(pass("BUILD_AND_HASH_OUTPUT",{sha256:outputHash}));
    }catch(error){report.steps.push(fail("PDF_BUILD",error),notChecked("HASH","PDF_BUILD_FAILED"));stages.push(fail("BUILD_AND_HASH_OUTPUT",error));}
  }else{
    report.steps.push(notChecked("PDF_BUILD","SOURCE_HASH_NOT_VERIFIED"),notChecked("HASH","SOURCE_HASH_NOT_VERIFIED"));
    stages.push(notChecked("BUILD_AND_HASH_OUTPUT","SOURCE_HASH_NOT_VERIFIED"));
  }
  report.steps.push(notChecked("CERTIFICATE","CRYPTOGRAPHIC_EVIDENCE_NOT_CREATED_OR_CHECKED"),
    notChecked("ARCHIVE","NO_ARCHIVE_WRITE_OR_PERMISSION_PROBE_PERFORMED"),
    notChecked("DISTRIBUTION","NO_EMAIL_SENT_OR_TRANSPORT_PROBED"));
  stages.push(notChecked("CRYPTOGRAPHIC_EVIDENCE"),notChecked("ARCHIVE"),notChecked("DISTRIBUTION"));
  report.summary.passed=report.steps.filter(step=>step.status==="PASS").length;
  report.summary.failed=report.steps.filter(step=>step.status==="FAIL").length;
  report.summary.notChecked=report.steps.filter(step=>step.status==="NOT_CHECKED").length;
  report.summary.firstFailedStage=report.steps.find(step=>step.status==="FAIL")?.stageCode||null;
  const log=await persistLog(ctx,envelopeId,operation,sourceHash,stages,report.summary.failed?"FAIL":"PASS");
  report.recoveryAttempt=log;
  return report;
}
