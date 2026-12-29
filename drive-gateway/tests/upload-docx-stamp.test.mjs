import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { makeContext, route } from "../src/router.mjs";
import { memoryMeta, memoryStorage } from "../src/adapters.mjs";

const ed={uid:"stamp-docx-upload-ed",role:"Executive Director",roles:["Executive Director"]};
async function docxFixture(){
  const zip=new JSZip();
  zip.file("[Content_Types].xml",'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file("word/document.xml",'<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Stamp canary fixture</w:t></w:r></w:p></w:body></w:document>');
  return zip.generateAsync({type:"uint8array",compression:"DEFLATE"});
}
function setup(){
  const meta=memoryMeta(),storage=memoryStorage();
  const ctx=makeContext({env:{IRPA_ENVIRONMENT:"test",DRIVE_MOCK:"true"},meta,storage,verifyUser:async()=>ed,now:()=>new Date("2026-12-09T05:00:00.000Z"),logger:{error(){}}});
  return{ctx,meta,storage};
}
async function upload(ctx,name,bytes,mime){
  const form=new FormData();
  form.set("file",new Blob([bytes],{type:mime}),name);
  form.set("documentId","DOC-STAMP-CANARY");
  form.set("classification","Internal");
  form.set("archives","administrative-documents");
  form.set("fixture","true");
  return route(new Request("https://gateway.test/api/documents",{method:"POST",body:form}),ctx);
}

test("controlled upload stores a valid DOCX with its original SHA-256 for stamping",async()=>{
  const state=setup(),bytes=await docxFixture();
  const response=await upload(state.ctx,"ZZ-STAMP-CANARY-upload.docx",bytes,"application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  assert.equal(response.status,201);
  const body=await response.json();
  assert.equal(body.format,"docx");assert.equal(body.fixture,true);
  const record=await state.meta.get("documents",body.documentId);
  assert.equal(record.status,"Stored");assert.equal(record.fixture,true);
  assert.equal(record.hash,body.sha256);
  assert.deepEqual(await state.storage.get(record.primaryStorageId),bytes);
});

test("controlled upload rejects legacy .doc with the exact stamp conversion message",async()=>{
  const state=setup(),bytes=new Uint8Array([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]);
  const response=await upload(state.ctx,"ZZ-STAMP-CANARY-legacy.doc",bytes,"application/msword");
  assert.equal(response.status,415);
  assert.equal((await response.json()).error,"Save as .docx to stamp");
  assert.equal(await state.meta.get("documents","DOC-STAMP-CANARY"),null);
});
