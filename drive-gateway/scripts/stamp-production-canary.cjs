const crypto=require("node:crypto"),zlib=require("node:zlib"),fs=require("node:fs");
const {initializeApp,cert}=require("firebase-admin/app");
const {getAuth}=require("firebase-admin/auth");
const {getFirestore}=require("firebase-admin/firestore");
const {PDFDocument}=require("pdf-lib"),JSZip=require("jszip");
const gateway=process.env.GATEWAY_URL.replace(/\/+$/,""),projectId="irpa-digital-board-governance";
const edUid="zz-stamp-release-canary",edEmail="zz-stamp-release-canary@example.invalid";
const nonEdUid="zz-stamp-release-non-ed",nonEdEmail="zz-stamp-release-non-ed@example.invalid";
const suffix=Date.now().toString(36),docIds=[],sha=b=>crypto.createHash("sha256").update(b).digest("hex");
const serviceAccount=JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
if(serviceAccount.project_id!==projectId)throw Error("SERVICE_ACCOUNT_PROJECT_MISMATCH");
const app=initializeApp({credential:cert(serviceAccount),projectId}),auth=getAuth(app),db=getFirestore(app);
let edToken="",edSessionId="",asset=false,priorStamp=null,priorStampEnabled=false,edCreated=false,nonEdCreated=false,memberCreated=false,edMemberCreated=false,adminBefore=null,adminExisted=false;
let healthBefore=null,workerBefore=null,primaryError=null;
async function health(){const r=await fetch(gateway+"/health");if(!r.ok)throw Error("HEALTH_HTTP_"+r.status);const h=await r.json();if(h.ok!==true||h.environment==="staging"||!h.commit)throw Error("HEALTH_INVALID");return h;}
async function worker(){const r=await fetch("https://api.cloudflare.com/client/v4/accounts/"+process.env.CLOUDFLARE_ACCOUNT_ID+"/workers/scripts/irpa-google-drive-gateway/deployments",{headers:{Authorization:"Bearer "+process.env.CLOUDFLARE_API_TOKEN}});const j=await r.json();const d=j.result?.deployments?.[0],v=d?.versions?.find(x=>Number(x.percentage)===100)?.version_id;if(!r.ok||!j.success||!d?.id||!v)throw Error("WORKER_VERSION_UNVERIFIED");return{version:v,id:d.id};}
async function ensure(uid,email,label){try{const u=await auth.getUser(uid);if(u.email!==email||u.disabled)throw Error(label+"_FIXTURE_CONFLICT");return false;}catch(e){if(e.code!=="auth/user-not-found")throw e;await auth.createUser({uid,email,emailVerified:true,disabled:false,displayName:"IRPA stamp fixture "+label});return true;}}
async function token(uid){const custom=await auth.createCustomToken(uid);const r=await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key="+encodeURIComponent(process.env.FIREBASE_WEB_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:custom,returnSecureToken:true})});const j=await r.json();if(!r.ok||!j.idToken)throw Error("FIREBASE_TOKEN_EXCHANGE_HTTP_"+r.status);return j.idToken;}
async function call(path,{token:bearer=edToken,method="POST",body,headers={}}={}){const r=await fetch(gateway+path,{method,headers:{...(bearer?{Authorization:"Bearer "+bearer}:{}),...headers},...(body===undefined?{}:{body})});return{status:r.status,json:await r.json().catch(()=>({}))};}
function chunk(type,data){const name=Buffer.from(type),body=Buffer.concat([name,data]),len=Buffer.alloc(4),crc=Buffer.alloc(4);len.writeUInt32BE(data.length);let c=0xffffffff;for(const x of body){c^=x;for(let k=0;k<8;k++)c=(c>>>1)^(c&1?0xedb88320:0);}crc.writeUInt32BE((c^0xffffffff)>>>0);return Buffer.concat([len,body,crc]);}
function png(){const h=Buffer.alloc(13);h.writeUInt32BE(8,0);h.writeUInt32BE(8,4);h[8]=8;h[9]=6;const raw=Buffer.alloc(264);for(let y=0;y<8;y++)for(let x=0;x<8;x++){const i=y*33+1+x*4;raw[i]=25;raw[i+1]=90;raw[i+2]=155;raw[i+3]=255;}return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",h),chunk("IDAT",zlib.deflateSync(raw)),chunk("IEND",Buffer.alloc(0))]);}
async function pdf(){const p=await PDFDocument.create();p.addPage([360,480]);return Buffer.from(await p.save());}
async function docx(){const z=new JSZip();z.file("[Content_Types].xml",'<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');z.file("word/document.xml",'<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Stamp fixture</w:t></w:r></w:p></w:body></w:document>');return Buffer.from(await z.generateAsync({type:"nodebuffer"}));}
async function upload(name,bytes,mime){const form=new FormData();form.set("file",new Blob([bytes],{type:mime}),name);form.set("documentId","DOC-STAMP-CANARY-"+suffix+(name.endsWith(".docx")?"-DOCX":"-PDF"));form.set("title","Stamp production fixture");form.set("classification","Internal");form.set("archives","administrative-documents");form.set("fixture","true");const r=await fetch(gateway+"/api/documents",{method:"POST",headers:{Authorization:"Bearer "+edToken},body:form});const j=await r.json();if(r.status!==201||!j.ok||!j.fixture||j.sha256!==sha(bytes))throw Error("UPLOAD_"+name+"_HTTP_"+r.status+"_"+(j.error||"FAILED"));docIds.push(j.documentId);return{id:j.documentId,hash:j.sha256};}
async function main(){
 healthBefore=await health();workerBefore=await worker();
 const expectedCommit=process.env.EXPECTED_COMMIT||process.env.GITHUB_SHA;if(healthBefore.commit!==expectedCommit)throw Error("WORKER_COMMIT_DOES_NOT_MATCH_CHECKED_OUT_MAIN");
 edCreated=await ensure(edUid,edEmail,"ED");nonEdCreated=await ensure(nonEdUid,nonEdEmail,"NON_ED");
 const admin=db.collection("adminProfiles").doc(edUid),snap=await admin.get();adminExisted=snap.exists;adminBefore=snap.exists?snap.data():null;
 if(adminExisted&&!adminBefore.fixture&&!adminBefore.stampCanaryFixture)throw Error("ED_FIXTURE_PROFILE_CONFLICT");
 await admin.set({uid:edUid,email:edEmail,role:"Executive Director",roles:["Executive Director"],assignedRoles:["Executive Director"],active:true,fixture:true,environment:"TRIAL",stampCanaryFixture:true});
 const edMember=db.collection("members").doc(edUid),eds=await edMember.get();
 if(eds.exists){const m=eds.data();if(m.email!==edEmail||!m.fixture||m.recordOrigin!=="TRIAL"||m.status!=="Active"||!Array.isArray(m.roles)||!m.roles.includes("Executive Director"))throw Error("ED_REGISTER_FIXTURE_CONFLICT");}
 else{await edMember.create({uid:edUid,email:edEmail,status:"Active",registrationStatus:"Activated",role:"Executive Director",roles:["Executive Director"],assignedRoles:["Executive Director"],fixture:true,recordOrigin:"TRIAL"});edMemberCreated=true;}
 const member=db.collection("members").doc(nonEdUid),ms=await member.get();
 if(ms.exists){const m=ms.data();if(m.email!==nonEdEmail||!m.fixture||m.recordOrigin!=="TRIAL")throw Error("NON_ED_FIXTURE_PROFILE_CONFLICT");}
 else{await member.create({uid:nonEdUid,email:nonEdEmail,status:"Active",registrationStatus:"Activated",fixture:true,recordOrigin:"TRIAL"});memberCreated=true;}
 edToken=await token(edUid);const nonEdToken=await token(nonEdUid);
 const selected=await call("/api/auth/access-authority-session",{body:JSON.stringify({authorityRole:"Executive Director"}),headers:{"content-type":"application/json"}});
 if(selected.status!==200||selected.json.ok!==true||selected.json.session?.authorityRole!=="Executive Director"||!selected.json.sessionId)throw Error("ED_ACCESS_AUTHORITY_SESSION_FAILED_HTTP_"+selected.status);
 edSessionId=selected.json.sessionId;
 const moduleWithoutSession=await call("/api/electronic-stamp/envelopes/ZZ-STAMP-CANARY-"+suffix+"/versions",{method:"GET"});
 if(moduleWithoutSession.status!==403||moduleWithoutSession.json.code!=="STAMP_ED_AUTHORITY_REQUIRED")throw Error("ELECTRONIC_STAMP_SESSION_GATE_FAILED_HTTP_"+moduleWithoutSession.status);
 const moduleVersions=await call("/api/electronic-stamp/envelopes/ZZ-STAMP-CANARY-"+suffix+"/versions",{method:"GET",headers:{"x-irpa-access-session":edSessionId}});
 if(moduleVersions.status!==200||moduleVersions.json.ok!==true||!Array.isArray(moduleVersions.json.versions))throw Error("ELECTRONIC_STAMP_MODULE_LIVE_ROUTE_FAILED_HTTP_"+moduleVersions.status);
 const nonEdModule=await call("/api/electronic-stamp/envelopes/ZZ-STAMP-CANARY-"+suffix+"/versions",{token:nonEdToken,method:"GET"});
 if(nonEdModule.status!==403)throw Error("ELECTRONIC_STAMP_NON_ED_DENIAL_FAILED_HTTP_"+nonEdModule.status);
 const prior=await fetch(gateway+"/api/admin-profile/stamp-image",{headers:{Authorization:"Bearer "+edToken},cache:"no-store"});
 if(prior.status===200){priorStamp=Buffer.from(await prior.arrayBuffer());priorStampEnabled=prior.headers.get("x-irpa-stamp-enabled")==="true";}
 else if(prior.status!==404)throw Error("EXISTING_STAMP_IMAGE_READ_FAILED_HTTP_"+prior.status);
 const im=await call("/api/admin-profile/upload-stamp-image",{body:png(),headers:{"content-type":"image/png"}});
 if(im.status!==200||!im.json.enabled)throw Error("STAMP_IMAGE_UPLOAD_HTTP_"+im.status);asset=true;
 const p=await pdf(),w=await docx(),P=await upload("ZZ-STAMP-CANARY-"+suffix+".pdf",p,"application/pdf"),D=await upload("ZZ-STAMP-CANARY-"+suffix+".docx",w,"application/vnd.openxmlformats-officedocument.wordprocessingml.document");
 const ps=await call("/api/documents/"+P.id+"/stamp",{body:JSON.stringify({placement:{page:1,x:25,y:25,width:70,height:40}}),headers:{"content-type":"application/json"}});
 const ds=await call("/api/documents/"+D.id+"/stamp",{body:JSON.stringify({placement:{paragraphIndex:0,width:70,height:40}}),headers:{"content-type":"application/json"}});
 if(ps.status!==200||ps.json.format!=="pdf"||!ps.json.auditId||ps.json.originalSha256!==P.hash)throw Error("PDF_STAMP_FAILED_HTTP_"+ps.status);
 if(ds.status!==200||ds.json.format!=="docx"||!ds.json.auditId||ds.json.originalSha256!==D.hash)throw Error("DOCX_STAMP_FAILED_HTTP_"+ds.status);
 for(const d of [P,D])for(const a of ["stamp","remove-stamp"]){const r=await call("/api/documents/"+d.id+"/"+a,{token:nonEdToken,body:"{} ",headers:{"content-type":"application/json"}});if(r.status!==403)throw Error("NON_ED_"+a+"_NOT_REFUSED_HTTP_"+r.status);}
 const oldForm=new FormData();oldForm.set("file",new Blob([Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1])],{type:"application/msword"}),"ZZ-STAMP-CANARY-"+suffix+".doc");oldForm.set("archives","administrative-documents");oldForm.set("classification","Internal");
 const old=await fetch(gateway+"/api/documents",{method:"POST",headers:{Authorization:"Bearer "+edToken},body:oldForm}),oldJson=await old.json();if(old.status!==415||oldJson.error!=="Save as .docx to stamp")throw Error("DOC_REFUSAL_NOT_EXACT");
 const pr=await call("/api/documents/"+P.id+"/remove-stamp"),dr=await call("/api/documents/"+D.id+"/remove-stamp");
 if(pr.status!==200||!pr.json.verified||pr.json.restoredSha256!==P.hash||!pr.json.auditId)throw Error("PDF_RESTORATION_HASH_MISMATCH");
 if(dr.status!==200||!dr.json.verified||dr.json.restoredSha256!==D.hash||!dr.json.auditId)throw Error("DOCX_RESTORATION_HASH_MISMATCH");
 if(new Set([ps.json.auditId,ds.json.auditId,pr.json.auditId,dr.json.auditId]).size!==4)throw Error("AUDIT_ENTRY_IDS_NOT_UNIQUE");
 console.log("STAMP_PRODUCTION_CANARY=PASS");
 fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,"### Production stamp canary\n- PDF stamp/remove and original SHA-256 restoration: PASS\n- DOCX stamp/remove and original SHA-256 restoration: PASS\n- Non-ED stamp/remove refusal on both: PASS (403)\n- Legacy .doc exact refusal: PASS\n- Four distinct stamp/remove audit entry IDs: PASS\n- Versioned electronic-stamp module: live ED session required and accepted; non-ED denied: PASS\n");
}
(async()=>{
 try{await main();}catch(e){primaryError=e;console.error("STAMP_PRODUCTION_CANARY=FAIL "+e.message);}
 finally{
  const errors=[];
  for(const id of docIds){try{const r=await call("/api/documents/"+id+"/cleanup-fixture");if(r.status!==200||!r.json.cleaned)throw Error("HTTP_"+r.status);}catch(e){errors.push("document cleanup "+id+": "+e.message);}}
  if(asset&&edToken){try{if(priorStamp){const restored=await call("/api/admin-profile/upload-stamp-image",{body:priorStamp,headers:{"content-type":"image/png"}});if(restored.status!==200)throw Error("RESTORE_HTTP_"+restored.status);if(!priorStampEnabled){const disabled=await call("/api/admin-profile/disable-stamp-image");if(disabled.status!==200)throw Error("DISABLE_RESTORE_HTTP_"+disabled.status);}}else{const r=await call("/api/admin-profile/remove-stamp-image");if(r.status!==200||!r.json.removed)throw Error("HTTP_"+r.status);}}catch(e){errors.push("stamp asset restore: "+e.message);}}
  try{const ref=db.collection("adminProfiles").doc(edUid);if(adminExisted)await ref.set(adminBefore);else await ref.delete();}catch(e){errors.push("ED role restore: "+e.message);}
  try{if(memberCreated)await db.collection("members").doc(nonEdUid).delete();}catch(e){errors.push("non-ED member cleanup: "+e.message);}
  try{if(edMemberCreated)await db.collection("members").doc(edUid).delete();}catch(e){errors.push("ED member cleanup: "+e.message);}
  try{if(edCreated)await auth.deleteUser(edUid);}catch(e){errors.push("ED auth cleanup: "+e.message);}
  try{if(nonEdCreated)await auth.deleteUser(nonEdUid);}catch(e){errors.push("non-ED auth cleanup: "+e.message);}
  try{if(healthBefore){const after=await health(),v=await worker();for(const k of ["ok","commit","environment","documentPathwayV2Enabled","documentPathwayV2Mode","documentPathwayV2CanaryCount"])if((healthBefore[k]??null)!==(after[k]??null))throw Error("HEALTH_CHANGED_"+k);if(v.version!==workerBefore.version||v.id!==workerBefore.id)throw Error("WORKER_VERSION_CHANGED");fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,"- Cleanup: PASS; live health and active Worker version unchanged.\n");}}catch(e){errors.push("health invariance: "+e.message);}
  if(errors.length){console.error("STAMP_CANARY_CLEANUP=FAIL "+errors.join(" | "));fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,"- Cleanup: FAIL — "+errors.join(" | ")+"\n");}
  if(primaryError||errors.length)process.exitCode=1;
 }
})();
