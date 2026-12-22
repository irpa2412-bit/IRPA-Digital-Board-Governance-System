import test,{after}from"node:test";
import assert from"node:assert/strict";
import{createDocumentsStorageManagerRouter}from"../src/documentsStorageManager.mjs";

const host=process.env.FIRESTORE_EMULATOR_HOST;
const project=process.env.GCLOUD_PROJECT||"demo-irpa-storage-manager";
const base=host?"http://"+host+"/v1/projects/"+project+"/databases/(default)/documents":"";
const suffix="storage-manager-"+Date.now();
const ownerUid=suffix+"-owner",documentId=suffix+"-document",fileId=suffix+"-drive-file";
const documentPath="documents/"+documentId;
const auditPath=documentPath+"/storageDeletionAudit";
const deleted=new Set(),operations=[];
const encode=value=>{
 if(value===null)return{nullValue:null};
 if(typeof value==="boolean")return{booleanValue:value};
 if(typeof value==="number")return Number.isInteger(value)?{integerValue:String(value)}:{doubleValue:value};
 if(Array.isArray(value))return{arrayValue:{values:value.map(encode)}};
 if(value&&typeof value==="object")return{mapValue:{fields:Object.fromEntries(Object.entries(value).map(([k,v])=>[k,encode(v)]))}};
 return{stringValue:String(value)};
};
const decode=value=>{
 if(!value||typeof value!=="object")return value;
 if("stringValue"in value)return value.stringValue;
 if("integerValue"in value)return Number(value.integerValue);
 if("doubleValue"in value)return Number(value.doubleValue);
 if("booleanValue"in value)return value.booleanValue;
 if("nullValue"in value)return null;
 if("arrayValue"in value)return(value.arrayValue.values||[]).map(decode);
 if("mapValue"in value)return Object.fromEntries(Object.entries(value.mapValue.fields||{}).map(([k,v])=>[k,decode(v)]));
 return value;
};
const plain=raw=>Object.fromEntries(Object.entries(raw?.fields||{}).map(([k,v])=>[k,decode(v)]));
async function firestore(path,method="GET",body){
 const response=await fetch(base+"/"+path,{method,headers:{"content-type":"application/json","authorization":"Bearer emulator-only"},...(body?{body:JSON.stringify(body)}:{})});
 return response;
}
async function getDocument(path){const response=await firestore(path);if(response.status===404)return null;if(!response.ok)throw new Error("Emulator read failed: "+response.status);return response.json();}
async function patchDocument(path,patch){
 const fields=Object.fromEntries(Object.entries(patch).map(([k,v])=>[k,encode(v)]));
 const mask=Object.keys(patch).map(k=>"updateMask.fieldPaths="+encodeURIComponent(k)).join("&");
 const response=await fetch(base+"/"+path+"?"+mask,{method:"PATCH",headers:{"content-type":"application/json","authorization":"Bearer emulator-only"},body:JSON.stringify({fields})});
 if(!response.ok)throw new Error("Emulator patch failed: "+response.status);
 return response.json();
}
async function listCollection(collection){
 const response=await firestore(collection);
 if(response.status===404)return[];
 if(!response.ok)throw new Error("Emulator list failed: "+response.status);
 const body=await response.json();
 return(body.documents||[]).map(raw=>({...plain(raw),id:raw.name.split("/").pop()}));
}
const metadata={id:fileId,name:"trial-storage-test.pdf",mimeType:"application/pdf",size:"256",createdTime:"2026-12-01T00:00:00.000Z",modifiedTime:"2026-12-02T00:00:00.000Z",trashed:false,description:JSON.stringify({irpaGovernance:true,documentId,ownerUid,sha256:"c".repeat(64)})};
const deps={
 json:(body,status=200)=>({body,status}),corsHeaders:()=>({}),
 getDriveAccessToken:async()=>"drive-token",
 driveFetch:async(_env,_token,path)=>{
  if(path.startsWith("/drive/v3/about"))return{storageQuota:{usage:"1000",limit:"10000",usageInDrive:"900"}};
  const id=decodeURIComponent(path.split("/files/")[1].split("?")[0]);
  if(deleted.has(id))throw new Error("Drive file not found.");
  return{...metadata,id};
 },
 fetch:async(url,options={})=>{
  if(!String(url).includes("googleapis.com/drive/v3/files/"))return fetch(url,options);
  const method=String(options.method||"GET").toUpperCase();
  if(method==="DELETE"){operations.push("drive-delete");deleted.add(fileId);return{ok:true,status:204};}
  operations.push("drive-verify");
  return deleted.has(fileId)?{ok:false,status:404,json:async()=>({error:{message:"File not found"}})}:{ok:true,status:200,json:async()=>metadata};
 },
 getDocument:async(_env,_identity,id)=>{const raw=await getDocument("documents/"+id);return raw?plain(raw):null;},
 listDocuments:async()=>listCollection("documents"),
 commitDocumentAndAudit:async(_env,claims,id,patch,event,details)=>{
  operations.push("audit:"+event);
  if(Object.keys(patch||{}).length)await patchDocument("documents/"+id,patch);
  const response=await fetch(base+"/"+auditPath,{method:"POST",headers:{"content-type":"application/json","authorization":"Bearer emulator-only"},body:JSON.stringify({fields:Object.fromEntries(Object.entries({event,actorUid:claims.user_id,details,createdAt:new Date().toISOString()}).map(([k,v])=>[k,encode(v)]))})});
  if(!response.ok)throw new Error("Emulator audit write failed: "+response.status);
 },
 getFirestoreAdminAccessToken:async()=>"emulator-only",
 getFirestoreDocument:async(_env,path)=>getDocument(path),
 getFirestoreDocumentsByField:async(_env,collection,field,value)=>{
  const response=await fetch(base+":runQuery",{method:"POST",headers:{"content-type":"application/json","authorization":"Bearer emulator-only"},body:JSON.stringify({structuredQuery:{from:[{collectionId:collection}],where:{fieldFilter:{field:{fieldPath:field},op:"EQUAL",value:encode(value)}},limit:50}})});
  if(!response.ok)throw new Error("Emulator query failed: "+response.status);
  return(await response.json()).filter(row=>row.document).map(row=>row.document);
 },
 firestoreDocumentToPlain:plain,
 recordLifecycleFailure:async()=>{}
};
const router=createDocumentsStorageManagerRouter(deps);
const env={DOCUMENTS_STORAGE_MANAGER_ENABLED:"true"};
const request=async(path,body)=>router(new Request("https://gateway.example"+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}),env,{pathname:path,method:"POST",claims:{user_id:ownerUid,email:"owner@example.invalid"},identity:{uid:ownerUid}});
test("Firestore emulator: permanent Drive confirmation precedes metadata tombstone and immutable audit", {skip:!host},async()=>{
 const seed={documentId,ownerUid,recordOrigin:"TRIAL",environment:"TRIAL",title:"Trial storage manager fixture",reference:"TRIAL-STORAGE-1",documentType:"Administrative",archiveCategory:"Administrative Documents",status:"WORKING",documentDate:"2026-12-01",fileId,fileName:metadata.name,contentType:"application/pdf",fileSize:256,sha256:"c".repeat(64)};
 const seedResponse=await fetch(base+"/documents?documentId="+encodeURIComponent(documentId),{method:"POST",headers:{"content-type":"application/json","authorization":"Bearer emulator-only"},body:JSON.stringify({fields:Object.fromEntries(Object.entries(seed).map(([k,v])=>[k,encode(v)]))})});
 const seedBody=await seedResponse.text();
 assert.equal(seedResponse.ok,true,"Firestore emulator seed failed: HTTP "+seedResponse.status+" "+seedBody);
 const result=await request("/api/document-lifecycle/storage/delete",{items:[{documentId,fileId}],reason:"Remove isolated TRIAL fixture",confirmation:"DELETE PERMANENTLY"});
 assert.equal(result.status,200);
 assert.equal(result.body.deletedCount,1);
 assert.equal(result.body.totalBytesFreed,256);
 assert.deepEqual(operations,["audit:STORAGE_DELETE_REQUESTED","drive-delete","drive-verify","audit:STORAGE_PERMANENTLY_DELETED"]);
 const stored=plain(await getDocument(documentPath));
 assert.deepEqual(stored.storageDeletedFileIds,[fileId]);
 const audit=await listCollection(auditPath);
 assert.equal(audit.length,2);
 assert.deepEqual(audit.map(row=>row.event).sort(),["STORAGE_DELETE_REQUESTED","STORAGE_PERMANENTLY_DELETED"]);
});
after(async()=>{
 if(!host)return;
 try{await firestore(documentPath,"DELETE");}catch{}
 try{const rows=await listCollection(auditPath);await Promise.all(rows.map(row=>firestore(auditPath+"/"+row.id,"DELETE")));}catch{}
});
