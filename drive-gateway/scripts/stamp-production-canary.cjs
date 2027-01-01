const crypto=require("node:crypto"),fs=require("node:fs");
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
let edToken="",edSessionId="",edCreated=false,nonEdCreated=false,memberCreated=false,edMemberCreated=false,adminBefore=null,adminExisted=false;
let healthBefore=null,workerBefore=null,primaryError=null;
async function health(){const r=await fetch(gateway+"/health");if(!r.ok)throw Error("HEALTH_HTTP_"+r.status);const h=await r.json();if(h.ok!==true||h.environment==="staging"||!h.commit)throw Error("HEALTH_INVALID");return h;}
async function worker(){const r=await fetch("https://api.cloudflare.com/client/v4/accounts/"+process.env.CLOUDFLARE_ACCOUNT_ID+"/workers/scripts/irpa-google-drive-gateway/deployments",{headers:{Authorization:"Bearer "+process.env.CLOUDFLARE_API_TOKEN}});const j=await r.json();const d=j.result?.deployments?.[0],v=d?.versions?.find(x=>Number(x.percentage)===100)?.version_id;if(!r.ok||!j.success||!d?.id||!v)throw Error("WORKER_VERSION_UNVERIFIED");return{version:v,id:d.id};}
async function ensure(uid,email,label){try{const u=await auth.getUser(uid);if(u.email!==email||u.disabled)throw Error(label+"_FIXTURE_CONFLICT");return false;}catch(e){if(e.code!=="auth/user-not-found")throw e;await auth.createUser({uid,email,emailVerified:true,disabled:false,displayName:"IRPA stamp fixture "+label});return true;}}
async function token(uid){const custom=await auth.createCustomToken(uid);const r=await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key="+encodeURIComponent(process.env.FIREBASE_WEB_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:custom,returnSecureToken:true})});const j=await r.json();if(!r.ok||!j.idToken)throw Error("FIREBASE_TOKEN_EXCHANGE_HTTP_"+r.status);return j.idToken;}
async function call(path,{token:bearer=edToken,method="POST",body,headers={}}={}){const r=await fetch(gateway+path,{method,headers:{...(bearer?{Authorization:"Bearer "+bearer}:{}),...headers},...(body===undefined?{}:{body})});return{status:r.status,json:await r.json().catch(()=>({}))};}
async function pdf(){const p=await PDFDocument.create();p.addPage([360,480]);return Buffer.from(await p.save());}
async function docx(){const z=new JSZip();z.file("[Content_Types].xml",'<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');z.file("word/document.xml",'<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Stamp fixture</w:t></w:r></w:p></w:body></w:document>');return Buffer.from(await z.generateAsync({type:"nodebuffer"}));}
async function financeWorkbook(fields){
 const xml=value=>String(value??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
 const cell=(ref,value)=>'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>';
 const rows=[["IRPA FINANCE DOCUMENT"],...Object.entries(fields).map(([key,value])=>[key,String(value??"")])];
 const sheetRows=rows.map((row,index)=>{
  const rowNumber=index+1;
  return '<row r="'+rowNumber+'">'+row.map((value,column)=>cell(String.fromCharCode(65+column)+rowNumber,value)).join("")+'</row>';
 }).join("");
 const z=new JSZip();
 z.file("[Content_Types].xml",'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
 z.file("_rels/.rels",'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
 z.file("xl/workbook.xml",'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="IRPA Finance Document" sheetId="1" r:id="rId1"/></sheets></workbook>');
 z.file("xl/_rels/workbook.xml.rels",'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
 z.file("xl/worksheets/sheet1.xml",'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+sheetRows+'</sheetData></worksheet>');
 return Buffer.from(await z.generateAsync({type:"nodebuffer"}));
}
async function uploadDocx(name,bytes){const id="DOC-STAMP-CANARY-"+suffix+"-DOCX";const r=await call("/api/document-lifecycle/upload",{headers:{"x-irpa-access-session":edSessionId},body:JSON.stringify({canaryDocumentId:id,fileName:name,contentType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",base64:bytes.toString("base64"),title:"Stamp production DOCX fixture",documentType:"Administrative",archiveCategory:"Administrative Documents",classification:"Internal"})});if(r.status!==201||r.json.documentId!==id||r.json.status!=="WORKING")throw Error("DOCX_FIXTURE_UPLOAD_HTTP_"+r.status+"_"+(r.json.error||"FAILED"));docIds.push(id);return{id,hash:sha(bytes)};}
async function issuePdf(bytes){const id="DOC-STAMP-CANARY-"+suffix+"-PDF";const fields={date:"2026-12-15",donor:"IRPA production canary",project:"Document stamp verification",periodStart:"2026-12-01",periodEnd:"2026-12-15",currency:"TZS",preparedBy:"IRPA production canary",approvedBy:"Executive Director"};const issued=await call("/api/document-lifecycle/issue",{headers:{"x-irpa-access-session":edSessionId},body:JSON.stringify({documentType:"DONOR_FINANCIAL_REPORT",canaryDocumentId:id,fields})});if(issued.status!==201||issued.json.documentId!==id||issued.json.status!=="PENDING_PDF")throw Error("PDF_ISSUANCE_HTTP_"+issued.status+"_"+(issued.json.error||"FAILED"));docIds.push(id);const workbookBytes=await financeWorkbook(fields),workbookHash=sha(workbookBytes);const attached=await call("/api/document-lifecycle/attach-issued-pdf",{body:JSON.stringify({documentId:id,base64:bytes.toString("base64"),workbookBase64:workbookBytes.toString("base64")})});if(attached.status!==200||attached.json.issuanceStatus!=="ISSUED"||!attached.json.workbookFileId||attached.json.workbookSha256!==workbookHash)throw Error("PDF_ISSUED_ATTACHMENT_HTTP_"+attached.status+"_"+(attached.json.error||"FINANCE_WORKBOOK_VERIFICATION_FAILED"));return{id,hash:sha(bytes),workbookHash};}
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
 const selected=await call("/api/auth/access-authority-session",{body:JSON.stringify({authorityRole:"Executive Director"}),headers:{"content-type":"application/json","x-irpa-access-session":edSessionId}});
 if(selected.status!==200||selected.json.ok!==true||selected.json.session?.authorityRole!=="Executive Director"||!selected.json.sessionId)throw Error("ED_ACCESS_AUTHORITY_SESSION_FAILED_HTTP_"+selected.status);
 edSessionId=selected.json.sessionId;
 const stale=await call("/api/documents/cleanup-stamp-canary-fixtures",{headers:{"x-irpa-access-session":edSessionId}});
 if(stale.status!==200||stale.json.ok!==true)throw Error("STALE_STAMP_CANARY_CLEANUP_HTTP_"+stale.status+"_"+(stale.json.error||"FAILED"));
 console.log("STALE_STAMP_CANARY_CLEANUP=PASS count="+stale.json.cleaned);
 const versionedStamp=await call("/api/electronic-stamp/envelopes/ZZ-STAMP-CANARY-"+suffix+"/versions",{method:"GET",headers:{"x-irpa-access-session":edSessionId}});
 if(versionedStamp.status!==404&&versionedStamp.status!==410)throw Error("ELECTRONIC_STAMP_MODULE_NOT_DISABLED_HTTP_"+versionedStamp.status);
 const nonEdModule=await call("/api/electronic-stamp/envelopes/ZZ-STAMP-CANARY-"+suffix+"/versions",{token:nonEdToken,method:"GET"});
 if(nonEdModule.status!==404&&nonEdModule.status!==410)throw Error("ELECTRONIC_STAMP_MODULE_NOT_DISABLED_FOR_NON_ED_HTTP_"+nonEdModule.status);
 const prior=await fetch(gateway+"/api/admin-profile/stamp-image",{headers:{Authorization:"Bearer "+edToken,"x-irpa-access-session":edSessionId},cache:"no-store"});
 if(prior.status!==200)throw Error(prior.status===404?"EXECUTIVE_DIRECTOR_STAMP_IMAGE_NOT_STORED":"EXISTING_STAMP_IMAGE_READ_FAILED_HTTP_"+prior.status);
 const nonEdProfile=await fetch(gateway+"/api/admin-profile/stamp-image",{headers:{Authorization:"Bearer "+nonEdToken},cache:"no-store"});
 if(nonEdProfile.status!==403)throw Error("ADMIN_PROFILE_STAMP_IMAGE_NON_ED_NOT_REFUSED_HTTP_"+nonEdProfile.status);
 const priorBytes=Buffer.from(await prior.arrayBuffer()),priorHash=sha(priorBytes);
 if(prior.headers.get("x-irpa-stamp-enabled")!=="true")throw Error("EXISTING_EXECUTIVE_DIRECTOR_STAMP_IS_DISABLED");
 if(prior.headers.get("x-irpa-stamp-sha256")!==priorHash)throw Error("EXISTING_EXECUTIVE_DIRECTOR_STAMP_HASH_MISMATCH");
 if(prior.headers.get("x-irpa-stamp-ink-saved")!=="true")throw Error("EXECUTIVE_DIRECTOR_STAMP_INK_NOT_SAVED");
 const p=await pdf(),w=await docx(),P=await issuePdf(p),D=await uploadDocx("ZZ-STAMP-CANARY-"+suffix+".docx",w);
 const ps=await call("/api/documents/"+P.id+"/stamp",{body:JSON.stringify({placement:{page:1,x:25,y:25,width:70,height:40}}),headers:{"content-type":"application/json","x-irpa-access-session":edSessionId}});
 const ds=await call("/api/documents/"+D.id+"/stamp",{body:JSON.stringify({placement:{paragraphIndex:0,width:70,height:40}}),headers:{"content-type":"application/json","x-irpa-access-session":edSessionId}});
 if(ps.status!==200||ps.json.format!=="pdf"||!ps.json.auditId||ps.json.originalSha256!==P.hash)throw Error("PDF_STAMP_FAILED_HTTP_"+ps.status);
 if(ds.status!==200||ds.json.format!=="docx"||!ds.json.auditId||ds.json.originalSha256!==D.hash)throw Error("DOCX_STAMP_FAILED_HTTP_"+ds.status);
 for(const d of [P,D])for(const a of ["stamp","remove-stamp"]){const r=await call("/api/documents/"+d.id+"/"+a,{token:nonEdToken,body:"{} ",headers:{"content-type":"application/json"}});if(r.status!==403)throw Error("NON_ED_"+a+"_NOT_REFUSED_HTTP_"+r.status);}
 const oldForm=new FormData();oldForm.set("file",new Blob([Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1])],{type:"application/msword"}),"ZZ-STAMP-CANARY-"+suffix+".doc");oldForm.set("archives","administrative-documents");oldForm.set("classification","Internal");
 const old=await fetch(gateway+"/api/documents",{method:"POST",headers:{Authorization:"Bearer "+edToken},body:oldForm}),oldJson=await old.json();if(old.status!==415||oldJson.error!=="Save as .docx to stamp")throw Error("DOC_REFUSAL_NOT_EXACT");
 const pr=await call("/api/documents/"+P.id+"/remove-stamp",{headers:{"x-irpa-access-session":edSessionId}}),dr=await call("/api/documents/"+D.id+"/remove-stamp",{headers:{"x-irpa-access-session":edSessionId}});
 if(pr.status!==200||!pr.json.verified||pr.json.restoredSha256!==P.hash||!pr.json.auditId)throw Error("PDF_RESTORATION_HASH_MISMATCH");
 if(dr.status!==200||!dr.json.verified||dr.json.restoredSha256!==D.hash||!dr.json.auditId)throw Error("DOCX_RESTORATION_HASH_MISMATCH");
 if(new Set([ps.json.auditId,ds.json.auditId,pr.json.auditId,dr.json.auditId]).size!==4)throw Error("AUDIT_ENTRY_IDS_NOT_UNIQUE");
 console.log("STAMP_PRODUCTION_CANARY=PASS");
 fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,"### Production stamp canary\n- PDF stamp/remove and original SHA-256 restoration: PASS\n- DOCX stamp/remove and original SHA-256 restoration: PASS\n- Non-ED stamp/remove refusal on both: PASS (403)\n- Legacy .doc exact refusal: PASS\n- Four distinct stamp/remove audit entry IDs: PASS\n- Versioned electronic-stamp module: disabled (404/410) for ED and non-ED: PASS\n");
}
(async()=>{
 try{await main();}catch(e){primaryError=e;console.error("STAMP_PRODUCTION_CANARY=FAIL "+e.message);}
 finally{
  const errors=[];
  for(const id of docIds){try{const r=await call("/api/documents/"+id+"/cleanup-fixture",{headers:{"x-irpa-access-session":edSessionId}});if(r.status!==200||!r.json.cleaned)throw Error("HTTP_"+r.status);}catch(e){errors.push("document cleanup "+id+": "+e.message);}}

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
