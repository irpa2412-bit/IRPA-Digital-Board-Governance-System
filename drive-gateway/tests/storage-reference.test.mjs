import test from "node:test";
import assert from "node:assert/strict";
import { createStorageReference, createFirestoreDocumentMeta } from "../src/storageReference.mjs";
import { sha256 } from "../src/stampCore.mjs";

function adapter(prefix){
  const values=new Map();let sequence=0;
  return {values,async put({bytes}){const id=prefix+"-"+(++sequence);values.set(id,new Uint8Array(bytes));return{id};},async get(id){return values.has(id)?new Uint8Array(values.get(id)):null;}};
}

test("storage reference reads, writes and hashes Drive references",async()=>{
  const drive=adapter("drive"),storage=createStorageReference({drive});
  const original=new TextEncoder().encode("IRPA issued PDF");
  const hash=await storage.hash(original);
  const ref=await storage.write({provider:"drive",fileId:"source-id"},{path:"stamps/copy.pdf",bytes:original,contentType:"application/pdf"});
  assert.equal(ref.provider,"drive");
  assert.deepEqual(await storage.read(ref),original);
  assert.equal(await storage.hashReference(ref),hash);
});

test("storage reference reads, writes and hashes R2 references",async()=>{
  const r2=adapter("r2"),storage=createStorageReference({r2});
  const original=new TextEncoder().encode("R2 source");
  const ref=await storage.write({provider:"r2",primaryStorageId:"source-key"},{path:"stamps/copy.pdf",bytes:original,contentType:"application/pdf"});
  assert.deepEqual(await storage.read(ref),original);
  assert.equal(await storage.hashReference(ref),await sha256(original));
});

test("storage reference refuses an unavailable provider instead of falling back",async()=>{
  const storage=createStorageReference({drive:adapter("drive")});
  await assert.rejects(()=>storage.read({provider:"r2",primaryStorageId:"missing"}),{code:"STORAGE_PROVIDER_UNAVAILABLE"});
});

test("Firestore document adapter reads and updates issued-document records only",async()=>{
  const calls=[];
  const meta=createFirestoreDocumentMeta({
    env:{FIREBASE_PROJECT_ID:"irpa-test"},
    getFirestoreAdminAccessToken:async()=>"admin-token",
    getFirestoreDocument:async(_env,path)=>{calls.push(["get",path]);return{name:path};},
    updateFirestoreDocument:async(_env,path,_token,fields,mask)=>calls.push(["update",path,fields,mask]),
    firestoreDocumentToPlain:()=>({fileId:"drive-file",issuanceStatus:"ISSUED"})
  });
  const document=await meta.get("documents","DOC-1");
  assert.equal(document.fileId,"drive-file");
  await meta.update("documents","DOC-1",{stampAppliedBy:"ed",stampOriginalSha256:"a".repeat(64),stampOriginalStorageId:null});
  assert.equal(calls[1][0],"update");
  assert.deepEqual(calls[1][3],["stampAppliedBy","stampOriginalSha256","stampOriginalStorageId"]);
  assert.deepEqual(calls[1][2].stampOriginalStorageId,{nullValue:"NULL_VALUE"});
  await assert.rejects(()=>meta.update("stampAudit","x",{}),/Only issued-document metadata/);
});
