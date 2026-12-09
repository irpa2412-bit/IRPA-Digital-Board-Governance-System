fix/signature-docx-preview-20261208
import {Conflict} from "./adapters.mjs";import {assertDocxUpload,validateDocxPackage,hashDocxBytes} from "./docxSigning.mjs";import {archivePath,parseArchiveSelection,parseClassification} from "./archives.mjs";import {MAX_PDF_BYTES,validatePdf} from "./pdf.mjs";import {HttpError,ID_RE,cleanSegment,cleanText,json,randomHex,requireUser,sha256Hex} from "./util.mjs";
async function rollback(ctx,stored,id){for(const o of stored){try{await ctx.storage.delete(o.id)}catch(e){ctx.logger.error("ROLLBACK_DELETE_FAILED",{documentId:id,message:String(e?.message||e)});try{await ctx.meta.create("pendingCleanup",`c-${randomHex(8)}`,{storageId:o.id,documentId:id,createdAt:ctx.now().toISOString()})}catch{}}}}
export async function runCleanup(ctx){let removed=0;for(const r of await ctx.meta.list("pendingCleanup")){try{await ctx.storage.delete(r.storageId);await ctx.meta.delete("pendingCleanup",r.id);removed++}catch(e){ctx.logger.error("CLEANUP_FAILED",{id:r.id,message:String(e?.message||e)})}}return{removed}}
export async function handleUpload(request,ctx){const u=await requireUser(request,ctx);const declared=Number(request.headers.get("content-length")||0);if(declared>MAX_PDF_BYTES+1048576)throw new HttpError(413,"Uploaded documents must not exceed 10 MB.");let form;try{form=await request.formData()}catch{throw new HttpError(400,"Invalid upload form.")}const file=form.get("file");if(!file||typeof file==="string"||typeof file.arrayBuffer!=="function")throw new HttpError(400,"A PDF file is required.");const bytes=new Uint8Array(await file.arrayBuffer());let name=cleanSegment(file.name||"document.pdf",100),pageCount=null,hash,contentType="application/pdf";const isDocx=/\.docx$/i.test(name);if(isDocx){assertDocxUpload(name,file.type);await validateDocxPackage(bytes);hash=await hashDocxBytes(bytes);contentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document";}else{if(!/\.pdf$/i.test(name))throw new HttpError(415,"Only PDF and DOCX files are accepted.");const checked=await validatePdf(bytes);pageCount=checked.pageCount;hash=checked.hash;}const id=String(form.get("documentId")||`DOC-${randomHex(8)}`);if(!ID_RE.test(id))throw new HttpError(400,"Invalid document ID.");const title=cleanText(form.get("title")||name,200),classification=parseClassification(form.get("classification"));const all=form.getAll("archives"),archives=parseArchiveSelection(all.length>1?all:all[0]);try{await ctx.meta.create("documents",id,{id,status:"Pending",ownerUid:u.uid,title,classification,fileName:name,size:bytes.length,pageCount,hash,sha256:hash,contentType,archives:[],authorizedUids:[],createdAt:ctx.now().toISOString()})}catch(e){if(e instanceof Conflict)throw new HttpError(409,"A document with this ID already exists or is being uploaded.");throw e}const stored=[];try{for(const k of archives){const path=archivePath({archiveKey:k,classification,documentId:id,fileName:name});const r=await ctx.storage.put({path,bytes,contentType,metadata:{documentId:id,hash,archive:k,ownerUid:u.uid}});stored.push({archiveKey:k,id:r.id,link:r.link,path})}await ctx.meta.update("documents",id,{status:"Stored",archives:stored,primaryStorageId:stored[0].id,storedAt:ctx.now().toISOString()})}catch(e){await rollback(ctx,stored,id);try{await ctx.meta.delete("documents",id)}catch{}const diagnostic=ctx.env?.IRPA_ENVIRONMENT==="staging"&&ctx.env?.IRPA_STAGING_CRYPTO_TEST_MODE==="true"&&request.headers.get("x-irpa-staging-diagnostics")==="1";const detail=String(e?.message||e).replace(/AIza[0-9A-Za-z_-]{20,}/g,"[REDACTED]").replace(/Bearer\s+\S+/gi,"Bearer [REDACTED]").replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,"[REDACTED EMAIL]").slice(0,160);ctx.logger?.error?.("CONTROLLED_PDF_STORAGE_FAILED",{documentId:id,message:detail});if(diagnostic)return json(502,{ok:false,error:"Storage failed; nothing was saved.",diagnosticCode:String(e?.name||"Error"),diagnosticMessage:detail});throw new HttpError(502,"Storage failed; nothing was saved.")}return json(201,{ok:true,documentId:id,fileName:name,size:bytes.length,pageCount,sha256:hash,contentType,classification,archives:stored.map(({archiveKey,path})=>({archiveKey,path}))})}
export async function handleGetDocumentPdf(request,ctx,id){const u=await requireUser(request,ctx),d=await ctx.meta.get("documents",id);const ok=d&&d.status==="Stored"&&(d.ownerUid===u.uid||u.isAdmin||(d.authorizedUids||[]).includes(u.uid));if(!ok)throw new HttpError(403,"You are not authorized to retrieve this document.");const b=await ctx.storage.get(d.primaryStorageId);if(!b)throw new HttpError(502,"The stored file is missing.");if(await sha256Hex(b)!==d.hash)throw new HttpError(500,"Integrity check failed.");return new Response(b,{status:200,headers:{"content-type":"application/pdf","content-disposition":'inline; filename="'+d.fileName+'"',"x-content-type-options":"nosniff","cache-control":"no-store","x-document-sha256":d.hash}})}
export async function handleGetDocumentDocx(request,ctx,id){const u=await requireUser(request,ctx),d=await ctx.meta.get("documents",id);const ok=d&&d.status==="Stored"&&(d.ownerUid===u.uid||u.isAdmin||(d.authorizedUids||[]).includes(u.uid));if(!ok)throw new HttpError(403,"You are not authorized to retrieve this document.");if(!/\.docx$/i.test(String(d.fileName||""))||!String(d.contentType||"").includes("wordprocessingml.document"))throw new HttpError(415,"The requested document is not a DOCX file.");const b=await ctx.storage.get(d.primaryStorageId);if(!b)throw new HttpError(502,"The stored file is missing.");if(await hashDocxBytes(b)!==String(d.hash||d.sha256||""))throw new HttpError(500,"Integrity check failed.");await validateDocxPackage(b);return new Response(b,{status:200,headers:{"content-type":"application/vnd.openxmlformats-officedocument.wordprocessingml.document","content-disposition":"inline; filename="+JSON.stringify(d.fileName),"x-content-type-options":"nosniff","cache-control":"no-store","x-document-sha256":d.hash}})}

import {Conflict} from "./adapters.mjs";
import {archivePath,parseArchiveSelection,parseClassification} from "./archives.mjs";
import {MAX_PDF_BYTES,validatePdf} from "./pdf.mjs";
import {validateDocxPackage} from "./docxSigning.mjs";
import {HttpError,ID_RE,cleanSegment,cleanText,json,randomHex,requireUser,sha256Hex} from "./util.mjs";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
async function rollback(ctx,stored,id){for(const o of stored){try{await ctx.storage.delete(o.id)}catch(e){ctx.logger.error("ROLLBACK_DELETE_FAILED",{documentId:id,message:String(e?.message||e)});try{await ctx.meta.create("pendingCleanup",`c-${randomHex(8)}`,{storageId:o.id,documentId:id,createdAt:ctx.now().toISOString()})}catch{}}}}
export async function runCleanup(ctx){let removed=0;for(const r of await ctx.meta.list("pendingCleanup")){try{await ctx.storage.delete(r.storageId);await ctx.meta.delete("pendingCleanup",r.id);removed++}catch(e){ctx.logger.error("CLEANUP_FAILED",{id:r.id,message:String(e?.message||e)})}}return{removed}}

export async function handleUpload(request,ctx){
  const u=await requireUser(request,ctx);
  const declared=Number(request.headers.get("content-length")||0);
  if(declared>MAX_PDF_BYTES+1048576)throw new HttpError(413,"Uploaded documents must not exceed 10 MB.");
  let form;try{form=await request.formData()}catch{throw new HttpError(400,"Invalid upload form.")}
  const file=form.get("file");
  if(!file||typeof file==="string"||typeof file.arrayBuffer!=="function")throw new HttpError(400,"A PDF or .docx file is required.");
  const bytes=new Uint8Array(await file.arrayBuffer());
  const suppliedName=cleanSegment(file.name||"document.pdf",100);
  if(/\.doc$/i.test(suppliedName))throw new HttpError(415,"Save as .docx to stamp");
  const format=/\.docx$/i.test(suppliedName)?"docx":"pdf";
  let pageCount=null,hash;
  if(format==="docx"){
    await validateDocxPackage(bytes);
    hash=await sha256Hex(bytes);
  }else{
    const validated=await validatePdf(bytes);pageCount=validated.pageCount;hash=validated.hash;
  }
  const id=String(form.get("documentId")||`DOC-${randomHex(8)}`);
  if(!ID_RE.test(id))throw new HttpError(400,"Invalid document ID.");
  let name=suppliedName;
  if(format==="pdf"&&!/\.pdf$/i.test(name))name+=".pdf";
  if(format==="docx"&&!/\.docx$/i.test(name))name+=".docx";
  const title=cleanText(form.get("title")||name,200),classification=parseClassification(form.get("classification"));
  const all=form.getAll("archives"),archives=parseArchiveSelection(all.length>1?all:all[0]);
  const fixture=form.get("fixture")==="true"&&name.startsWith("ZZ-STAMP-CANARY-");
  try{await ctx.meta.create("documents",id,{id,status:"Pending",ownerUid:u.uid,title,classification,fileName:name,size:bytes.length,...(pageCount?{pageCount}:{}),hash,archives:[],authorizedUids:[],fixture,createdAt:ctx.now().toISOString()})}
  catch(e){if(e instanceof Conflict)throw new HttpError(409,"A document with this ID already exists or is being uploaded.");throw e}
  const stored=[];
  try{
    for(const k of archives){
      const path=archivePath({archiveKey:k,classification,documentId:id,fileName:name});
      const contentType=format==="pdf"?"application/pdf":DOCX_MIME;
      const r=await ctx.storage.put({path,bytes,contentType,metadata:{documentId:id,hash,archive:k,ownerUid:u.uid,fixture}});
      stored.push({archiveKey:k,id:r.id,link:r.link,path});
    }
    await ctx.meta.update("documents",id,{status:"Stored",archives:stored,primaryStorageId:stored[0].id,storedAt:ctx.now().toISOString()});
  }catch(e){
    await rollback(ctx,stored,id);try{await ctx.meta.delete("documents",id)}catch{}
    const diagnostic=ctx.env?.IRPA_ENVIRONMENT==="staging"&&ctx.env?.IRPA_STAGING_CRYPTO_TEST_MODE==="true"&&request.headers.get("x-irpa-staging-diagnostics")==="1";
    const detail=String(e?.message||e).replace(/AIza[0-9A-Za-z_-]{20,}/g,"[REDACTED]").replace(/Bearer\s+\S+/gi,"Bearer [REDACTED]").replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,"[REDACTED EMAIL]").slice(0,160);
    ctx.logger?.error?.("CONTROLLED_DOCUMENT_STORAGE_FAILED",{documentId:id,message:detail});
    if(diagnostic)return json(502,{ok:false,error:"Storage failed; nothing was saved.",diagnosticCode:String(e?.name||"Error"),diagnosticMessage:detail});
    throw new HttpError(502,"Storage failed; nothing was saved.");
  }
  return json(201,{ok:true,documentId:id,fileName:name,format,size:bytes.length,...(pageCount?{pageCount}:{}),sha256:hash,classification,fixture,archives:stored.map(({archiveKey,path})=>({archiveKey,path}))});
}

export async function handleGetDocumentPdf(request,ctx,id){
  const u=await requireUser(request,ctx),d=await ctx.meta.get("documents",id);
  const ok=d&&d.status==="Stored"&&(d.ownerUid===u.uid||u.isAdmin||(d.authorizedUids||[]).includes(u.uid));
  if(!ok)throw new HttpError(403,"You are not authorized to retrieve this document.");
  const b=await ctx.storage.get(d.primaryStorageId);if(!b)throw new HttpError(502,"The stored file is missing.");
  if(await sha256Hex(b)!==d.hash)throw new HttpError(500,"Integrity check failed.");
  const contentType=/\.docx$/i.test(d.fileName||"")?DOCX_MIME:"application/pdf";
  return new Response(b,{status:200,headers:{"content-type":contentType,"content-disposition":'inline; filename="'+d.fileName+'"',"x-content-type-options":"nosniff","cache-control":"no-store","x-document-sha256":d.hash}});
}
main
