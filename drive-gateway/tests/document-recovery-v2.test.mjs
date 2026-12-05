import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { memoryMeta,memoryStorage } from "../src/adapters.mjs";
import { sha256Hex } from "../src/util.mjs";
import { assessRecoveryEvidence } from "../src/signatureRecovery.mjs";
import { buildUnarchivedCompletedCopy } from "../src/courtRecoveryCopy.mjs";
import { runDocumentRecoveryV2 } from "../src/documentRecoveryV2.mjs";

async function fixture({archivePending=true,createdAt=false,expectedHash=true,owner="owner-1",stageRecord=false}={}){
  const pdf=await PDFDocument.create();pdf.addPage([595,842]);pdf.addPage([595,842]);pdf.addPage([595,842]);
  const bytes=new Uint8Array(await pdf.save()),hash=await sha256Hex(bytes);
  const baseMeta=memoryMeta(),baseStorage=memoryStorage();
  const source=await baseStorage.put({path:"trial/source.pdf",bytes,contentType:"application/pdf",metadata:{}});
  const pending=archivePending?await baseStorage.put({path:"trial/preserved.pdf",bytes,contentType:"application/pdf",metadata:{}}):null;
  const envelope={id:"ENV-V2-001",dataEnvironment:"TRIAL",createdBy:owner,status:"CompletionFailed",documentId:"DOC-V2",
    documentHash:expectedHash?hash:"",title:"V2 fixture",events:[],signers:[],fields:[],
    ...(stageRecord?{finalisationRecord:{stages:{PDF_BUILD:{stageCode:"PDF_BUILD",status:"PASS",recordedAt:"2026-11-20T10:00:00.000Z"}}}}:{})};
  if(archivePending)envelope.completion={archivePending:{storageId:pending.id,finalHash:hash,environment:"TRIAL",fileName:"preserved.pdf",...(createdAt?{createdAt:"2026-11-20T10:00:00.000Z"}:{})},finalHash:hash};
  await baseMeta.create("envelopes",envelope.id,envelope);
  await baseMeta.create("documents","DOC-V2",{id:"DOC-V2",primaryStorageId:source.id,sha256:hash});
  const writes=[];
  const meta={
    get:(...args)=>baseMeta.get(...args),
    list:(...args)=>baseMeta.list(...args),
    async create(collection,id,value){writes.push({kind:"meta.create",collection,id});return baseMeta.create(collection,id,value);},
    async update(collection,id,value,options){writes.push({kind:"meta.update",collection,id});return baseMeta.update(collection,id,value,options);},
    async delete(collection,id){writes.push({kind:"meta.delete",collection,id});return baseMeta.delete(collection,id);}
  };
  const storage={
    async get(id){return baseStorage.get(id);},
    async put(value){writes.push({kind:"storage.put"});return baseStorage.put(value);},
    async delete(id){writes.push({kind:"storage.delete"});return baseStorage.delete(id);}
  };
  const ctx={meta,storage,env:{IRPA_ENVIRONMENT:"TRIAL"},now(){throw new Error("ctx.now must not be called");}};
  return{ctx,envelope,bytes,hash,writes,baseMeta,baseStorage};
}

test("V2 diagnostic creates no writes except its separate recovery log and never calls ctx.now",async()=>{
  const f=await fixture();
  const report=await runDocumentRecoveryV2(f.ctx,{uid:"owner-1"},"diagnose",f.envelope.id);
  assert.equal(report.readOnly,true);
  assert.equal(report.generatedAt,"NOT RECORDED");
  assert.equal(report.steps.find(step=>step.stageCode==="FINALISATION_STAGE_RECORD").status,"FAIL");
  assert.equal(report.steps.find(step=>step.stageCode==="FINALISATION_STAGE_RECORD").message,"FINALISATION_STAGE_NOT_RECORDED");
  assert.deepEqual(f.writes.map(write=>write.collection||write.kind),["documentRecoveryLogs"]);
  const log=await f.ctx.meta.get("documentRecoveryLogs",report.recoveryAttempt.attemptId);
  assert.ok(log);
  assert.ok(log.stages.every(stage=>["PASS","FAIL","NOT_CHECKED"].includes(stage.status)));
});

test("V2 evidence assessment matches the old read-only assessment and is idempotent",async()=>{
  const f=await fixture({stageRecord:true});
  const oldResult=await assessRecoveryEvidence(f.ctx,{uid:"owner-1"},f.envelope.id,{recordAccess:false});
  const first=await runDocumentRecoveryV2(f.ctx,{uid:"owner-1"},"evidence",f.envelope.id);
  const second=await runDocumentRecoveryV2(f.ctx,{uid:"owner-1"},"evidence",f.envelope.id);
  for(const key of ["envelopeId","auditChainStatus","sourceHash","sourceHashStatus","stampSlots","finalisationStages","archivePending"])assert.deepEqual(first[key],oldResult[key],key);
  assert.equal(second.recoveryAttempt.attemptId,first.recoveryAttempt.attemptId);
  assert.equal(second.recoveryAttempt.reused,true);
  assert.equal(f.writes.filter(write=>write.collection==="documentRecoveryLogs").length,1);
  assert.equal(f.writes.some(write=>write.collection!=="documentRecoveryLogs"),false);
});

test("V2 preserved-copy retrieval matches old bytes/hash and returns NOT RECORDED without synthesizing time",async()=>{
  const f=await fixture({createdAt:false});
  const oldCopy=await buildUnarchivedCompletedCopy(f.ctx,{uid:"owner-1"},f.envelope.id);
  const newCopy=await runDocumentRecoveryV2(f.ctx,{uid:"owner-1"},"completed-copy",f.envelope.id);
  assert.deepEqual(newCopy.bytes,oldCopy.bytes);
  assert.equal(newCopy.hash,oldCopy.hash);
  assert.equal(newCopy.fileName,oldCopy.fileName);
  assert.equal(newCopy.generatedAt,"NOT RECORDED");
  assert.deepEqual(f.writes.map(write=>write.collection||write.kind),["documentRecoveryLogs"]);
});

test("V2 denies non-owner before any recovery-log or artifact write",async()=>{
  const f=await fixture();
  await assert.rejects(()=>runDocumentRecoveryV2(f.ctx,{uid:"intruder",isAdmin:true},"diagnose",f.envelope.id),error=>error.status===403);
  assert.deepEqual(f.writes,[]);
});

test("V2 reports a source hash mismatch and does not write outside recovery log",async()=>{
  const f=await fixture({expectedHash:false});
  const doc=await f.ctx.meta.get("documents","DOC-V2");
  await f.ctx.meta.update("documents","DOC-V2",{sha256:"0".repeat(64)},{ifVersion:doc._v});
  f.writes.length=0;
  const report=await runDocumentRecoveryV2(f.ctx,{uid:"owner-1"},"diagnose",f.envelope.id);
  assert.equal(report.steps.find(step=>step.stageCode==="SOURCE_HASH").status,"FAIL");
  assert.match(report.steps.find(step=>step.stageCode==="SOURCE_HASH").message,/hash does not match/i);
  assert.deepEqual(f.writes.map(write=>write.collection||write.kind),["documentRecoveryLogs"]);
});

test("V2 reports missing archivePending using the preserved-copy failure contract",async()=>{
  const f=await fixture({archivePending:false});
  await assert.rejects(()=>runDocumentRecoveryV2(f.ctx,{uid:"owner-1"},"completed-copy",f.envelope.id),error=>error.code==="PRESERVED_COPY_MISSING");
  assert.deepEqual(f.writes.map(write=>write.collection||write.kind),["documentRecoveryLogs"]);
});

test("V2 handles a partial recovery-log write and a duplicate request without duplicate logs",async()=>{
  const f=await fixture();
  const create=f.ctx.meta.create;
  let first=true;
  f.ctx.meta.create=async(collection,id,value)=>{
    if(collection==="documentRecoveryLogs"&&first){first=false;await create(collection,id,value);throw new Error("simulated partial log write");}
    return create(collection,id,value);
  };
  const report=await runDocumentRecoveryV2(f.ctx,{uid:"owner-1"},"diagnose",f.envelope.id);
  assert.ok(report.recoveryAttempt.reused);
  assert.equal((await f.ctx.meta.list("documentRecoveryLogs")).length,1);
  assert.deepEqual(f.writes.map(write=>write.collection||write.kind),["documentRecoveryLogs"]);
});

test("V2 preserved-copy hash mismatch matches the old failure code",async()=>{
  const f=await fixture();
  const pending=f.envelope.completion.archivePending;
  pending.finalHash="0".repeat(64);
  const current=await f.ctx.meta.get("envelopes",f.envelope.id);
  await f.ctx.meta.update("envelopes",f.envelope.id,{completion:f.envelope.completion},{ifVersion:current._v});
  f.writes.length=0;
  await assert.rejects(()=>buildUnarchivedCompletedCopy(f.ctx,{uid:"owner-1"},f.envelope.id),error=>error.code==="HASH_MISMATCH");
  await assert.rejects(()=>runDocumentRecoveryV2(f.ctx,{uid:"owner-1"},"completed-copy",f.envelope.id),error=>error.code==="HASH_MISMATCH");
  assert.deepEqual(f.writes.map(write=>write.collection||write.kind),["documentRecoveryLogs"]);
});

test("V2 does not invoke cryptographic key custody or create cryptographic evidence",async()=>{
  const f=await fixture({stageRecord:true});
  f.ctx.crypto={keyProvider:{async getSignerKey(){throw new Error("must not be called");}}};
  const report=await runDocumentRecoveryV2(f.ctx,{uid:"owner-1"},"diagnose",f.envelope.id);
  assert.equal(report.steps.find(step=>step.stageCode==="CERTIFICATE").status,"NOT_CHECKED");
  assert.equal(f.writes.some(write=>write.collection==="cryptographicEvidence"),false);
  assert.equal(f.writes.every(write=>write.collection==="documentRecoveryLogs"),true);
});
