import { PDFDocument } from "pdf-lib";
import { memoryMeta,memoryStorage } from "../src/adapters.mjs";
import { sha256Hex } from "../src/util.mjs";
import { runDocumentRecoveryV2 } from "../src/documentRecoveryV2.mjs";
export default {async fetch(){
  try{
    const pdf=await PDFDocument.create();pdf.addPage([595,842]);pdf.addPage([595,842]);pdf.addPage([595,842]);
    const bytes=new Uint8Array(await pdf.save()),hash=await sha256Hex(bytes);
    const baseMeta=memoryMeta(),baseStorage=memoryStorage();
    const source=await baseStorage.put({path:"trial/worker-source.pdf",bytes,contentType:"application/pdf",metadata:{}});
    await baseMeta.create("documents","DOC-WORKER-V2",{id:"DOC-WORKER-V2",primaryStorageId:source.id,sha256:hash});
    await baseMeta.create("envelopes","ENV-WORKER-V2",{id:"ENV-WORKER-V2",dataEnvironment:"TRIAL",createdBy:"owner-worker",status:"CompletionFailed",documentId:"DOC-WORKER-V2",documentHash:hash,events:[],signers:[],fields:[]});
    const writes=[];
    const meta={get:(...a)=>baseMeta.get(...a),list:(...a)=>baseMeta.list(...a),
      async create(c,id,value){writes.push({kind:"meta.create",collection:c});return baseMeta.create(c,id,value);},
      async update(c,id,p,o){writes.push({kind:"meta.update",collection:c});return baseMeta.update(c,id,p,o);},
      async delete(c,id){writes.push({kind:"meta.delete",collection:c});return baseMeta.delete(c,id);}};
    const storage={get:(id)=>baseStorage.get(id),async put(){writes.push({kind:"storage.put"});throw new Error("unexpected write");},async delete(){writes.push({kind:"storage.delete"});throw new Error("unexpected delete");}};
    const ctx={meta,storage,env:{IRPA_ENVIRONMENT:"TRIAL"},now(){throw new Error("ctx.now must not run in workerd");}};
    const report=await runDocumentRecoveryV2(ctx,{uid:"owner-worker"},"diagnose","ENV-WORKER-V2");
    return Response.json({ok:true,generatedAt:report.generatedAt,stageStatus:report.steps.map(step=>step.status),writes,attemptId:report.recoveryAttempt.attemptId,logCount:(await baseMeta.list("documentRecoveryLogs")).length});
  }catch(error){return Response.json({ok:false,error:String(error?.message||error),stack:String(error?.stack||"").slice(0,800)},500);}
}};
