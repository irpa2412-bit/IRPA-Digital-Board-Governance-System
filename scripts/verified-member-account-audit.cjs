"use strict";
const path=require("node:path"),fs=require("node:fs"),crypto=require("node:crypto"),{createRequire}=require("node:module");
const req=createRequire(path.resolve(process.cwd(),"functions/package.json"));
const {initializeApp,applicationDefault}=req("firebase-admin/app"),{getAuth}=req("firebase-admin/auth"),{getFirestore}=req("firebase-admin/firestore"),{GoogleAuth}=req("google-auth-library");
const PROJECT="irpa-digital-board-governance",WINDOW_DAYS=365;
const n=v=>String(v??"").normalize("NFKC").trim().toLowerCase(),v=(o,ks)=>{for(const k of ks)if(o&&o[k]!=null&&String(o[k]).trim())return o[k];return null;};
const dkey=x=>{if(!x)return"";if(x?.toDate)x=x.toDate();const d=new Date(x);return isNaN(d)?n(x):d.toISOString().slice(0,10);};
const eq=(a,b)=>!!n(a)&&n(a)===n(b),deq=(a,b)=>!!dkey(a)&&dkey(a)===dkey(b);
async function col(db,name){const s=await db.collection(name).get();return s.docs.map(x=>({id:x.id,data:x.data()||{}}));}
async function users(auth){let a=[],t;do{const p=await auth.listUsers(1000,t);a.push(...p.users);t=p.pageToken;}while(t);return a;}
function ident(r,type){const x=r.data;return{type,id:r.id,name:v(x,["name","fullName","full_name"]),phone:v(x,["phone","phoneNumber","mobile","mobileNumber"]),nationalId:v(x,["nationalId","nationalID","national_id","identificationNumber","idNumber"]),memberNo:v(x,["memberNumber","membershipNumber","membershipNo"]),employeeNo:v(x,["employeeNumber","staffNumber","personnelNumber"]),role:v(x,["role","boardPosition","position","designation","jobTitle"]),joined:v(x,["dateJoined","joinedDate","startDate","appointmentDate"]),uid:x.uid||"",invitationId:x.invitationId||"",email:x.email||x.firebaseAuthEmail||"",status:v(x,["status","employmentStatus","registrationStatus"])};}
function points(i,r,type){const x=i.data,ids=[x.institutionalRecordId,x.recordId,x.memberId,x.employeeId,x.boardMemberId].filter(Boolean).map(String),types=[x.institutionalRecordType,x.recordType,x.memberType,x.type].filter(Boolean).map(n);return ids.includes(r.id)&&(!types.length||types.some(t=>type==="member"?t.includes("member"):t.includes("employee")||t.includes("staff")));}
function assess(u,r,type,invites,all){
 const z=ident(r,type),is=invites.filter(i=>(z.invitationId&&i.id===z.invitationId)||(points(i,r,type)&&i.data.acceptedUid===u.uid)),bad=all.filter(i=>(points(i,r,type)||(z.invitationId&&i.id===z.invitationId))&&i.data.acceptedUid&&i.data.acceptedUid!==u.uid&&!["cancelled","canceled","revoked"].includes(n(i.data.status)));
 const matches=[],missing=[],diff=[];
 function compare(label,pairs,dates=false){const p=pairs.filter(([a,b])=>a!=null&&b!=null&&String(a).trim()&&String(b).trim());if(!p.length){missing.push(label+": no comparable values");return;}if(p.some(([a,b])=>dates?deq(a,b):eq(a,b)))matches.push(label);else diff.push(label+": values differ");}
 compare("full name",[[u.displayName,z.name],...is.map(i=>[i.data.name,z.name])]);
 compare("phone number",[[u.phoneNumber,z.phone],...is.map(i=>[v(i.data,["phone","phoneNumber"]),z.phone])]);
 compare("national ID",[[v(u.customClaims||{},["nationalId","nationalID"]),z.nationalId],...is.map(i=>[v(i.data,["nationalId","nationalID","national_id"]),z.nationalId])]);
 compare("membership/employee number",[[v(u.customClaims||{},["memberNumber","membershipNumber","employeeNumber"]),z.memberNo||z.employeeNo],...is.map(i=>[v(i.data,["memberNumber","membershipNumber","employeeNumber"]),z.memberNo||z.employeeNo])]);
 compare("institutional role",is.map(i=>[v(i.data,["role","boardPosition","position"]),z.role]));
 compare("date joined",is.map(i=>[v(i.data,["dateJoined","joinedDate","startDate","appointmentDate"]),z.joined]),true);
 const direct=z.uid===u.uid||r.id===u.uid,accepted=is.some(i=>i.data.acceptedUid===u.uid),uidOK=(direct||accepted)&&!bad.length;
 if(!direct&&!accepted)diff.push("UID trail: no direct UID or accepted invitation link");if(bad.length)diff.push("UID trail: invitation accepted by a different UID");
 const found=[...new Set(matches)],verified=found.length>=2&&uidOK;
 return{classification:verified?"VERIFIED":"NOT_VERIFIED",recordType:type,recordId:r.id,name:z.name||u.displayName||"(name unavailable)",role:z.role||"(role unavailable)",email:z.email||u.email||null,particularsMatched:found,matchCount:found.length,notMatched:[...new Set([...diff,...missing])],uidTrail:{authUid:u.uid,recordUid:z.uid||null,recordDocumentId:r.id,invitationIds:is.map(i=>i.id),acceptedUidAgrees:accepted,directUidAgrees:direct,contradictoryInvitationCount:bad.length,agrees:uidOK},institutionalIdentifiers:{memberNumber:z.memberNo||null,employeeNumber:z.employeeNo||null,nationalId:z.nationalId||null,phone:z.phone||null,joinedDate:z.joined||null},institutionalStatus:z.status||null,firebase:{disabled:!!u.disabled,emailVerified:!!u.emailVerified,creationTime:u.metadata?.creationTime||null,lastSignInTime:u.metadata?.lastSignInTime||null},invitationEvidence:is.map(i=>({id:i.id,status:i.data.status||null,acceptedUid:i.data.acceptedUid||null,role:i.data.role||null,targetRecordId:i.data.institutionalRecordId||i.data.recordId||i.data.memberId||i.data.employeeId||i.data.boardMemberId||null}))};
}

function findUidPaths(value,uid,pathName=""){
 const out=[];
 if(Array.isArray(value)){value.forEach((x,i)=>out.push(...findUidPaths(x,uid,pathName+"["+i+"]")));return out;}
 if(!value||typeof value!=="object")return out;
 for(const [k,x] of Object.entries(value)){
  const p=pathName?pathName+"."+k:k;
  if(/(?:uid|userId|signerId|actorId|createdBy|updatedBy|ownerId|memberUid|employeeUid|acceptedUid)/i.test(k)&&String(x??"")===uid)out.push(p);
  if(x&&typeof x==="object")out.push(...findUidPaths(x,uid,p));
 }
 return out;
}
function fieldCoverage(records,type){
 const defs={phone:["phone","phoneNumber","mobile","mobileNumber"],nationalId:["nationalId","nationalID","national_id","identificationNumber","idNumber"],joinedDate:["dateJoined","joinedDate","startDate","appointmentDate"],institutionalNumber:type==="member"?["memberNumber","membershipNumber","membershipNo"]:["employeeNumber","staffNumber","personnelNumber"]};
 const missing={};for(const [field,keys] of Object.entries(defs))missing[field]=records.filter(r=>!v(r.data,keys)).length;
 return{recordCount:records.length,missing};
}
function candidateEvidence(u,records,type){
 const c=u.customClaims||{};
 return records.map(r=>{
  const z=ident(r,type),matches=[],notMatched=[],missing=[];
  const pairs=[
   ["full name",u.displayName,z.name,false],
   ["phone number",u.phoneNumber,z.phone,false],
   ["national ID",v(c,["nationalId","nationalID"]),z.nationalId,false],
   ["membership/employee number",v(c,["memberNumber","membershipNumber","employeeNumber"]),z.memberNo||z.employeeNo,false],
   ["institutional role",v(c,["role","institutionalRole"]),z.role,false],
   ["date joined",u.metadata?.creationTime,z.joined,true]
  ];
  for(const [label,a,b,date] of pairs){
   if(a==null||b==null||!String(a).trim()||!String(b).trim())missing.push(label);
   else if(date?deq(a,b):eq(a,b))matches.push(label);
   else notMatched.push(label);
  }
  return{recordType:type,recordId:r.id,name:z.name||"(name unavailable)",role:z.role||"(role unavailable)",matched:matches,notMatched,notComparable:missing,uidTrailAgrees:false};
 }).filter(x=>x.matched.length||x.notMatched.length);
}

async function logs(){
 const events=new Map(),auth=new GoogleAuth({scopes:["https://www.googleapis.com/auth/cloud-platform"]}),client=await auth.getClient(),start=new Date(Date.now()-WINDOW_DAYS*86400000).toISOString(),filter='timestamp >= "'+start+'" AND protoPayload.serviceName="identitytoolkit.googleapis.com"';
 try{let token,pages=0,count=0;do{const r=await client.request({url:"https://logging.googleapis.com/v2/entries:list",method:"POST",data:{resourceNames:["projects/"+PROJECT],filter,orderBy:"timestamp desc",pageSize:1000,pageToken:token}}),body=r.data||{};for(const e of body.entries||[]){const p=e.protoPayload||{},m=n(p.methodName);if(!/sign.?in|login|authenticate/.test(m))continue;const uid=p.response?.localId||p.response?.uid||String(p.authenticationInfo?.principalSubject||"").replace(/^user:/,"")||p.request?.localId;if(!uid)continue;const a=events.get(uid)||[];a.push({timestamp:e.timestamp||null,method:p.methodName||null,outcome:p.status?.message?"ERROR":"RECORDED"});events.set(uid,a);count++;}token=body.nextPageToken;pages++;}while(token&&pages<5);return{status:"QUERY_SUCCEEDED",events,pages,count,truncated:!!token};}
 catch(e){return{status:"UNAVAILABLE",events,reason:String(e.code||e.name||"LOGGING_QUERY_FAILED").slice(0,80)};}
}
(async()=>{
 if(process.env.IRPA_AUDIT_MODE!=="LOOK_ONLY")throw Error("LOOK_ONLY_MODE_REQUIRED");
 const cp=process.env.GOOGLE_APPLICATION_CREDENTIALS;if(!cp||!fs.existsSync(cp))throw Error("DEDICATED_OIDC_ADC_FILE_MISSING");
 const cfg=JSON.parse(fs.readFileSync(cp,"utf8"));if(cfg.type!=="external_account"||!String(cfg.service_account_impersonation_url||"").includes("irpa-member-recovery@irpa-digital-board-governance.iam.gserviceaccount.com"))throw Error("DEDICATED_SERVICE_ACCOUNT_MISMATCH");
 initializeApp({credential:applicationDefault(),projectId:PROJECT});const a=getAuth(),db=getFirestore();
 const [us,ms,es,ins,sps,sis,sigRows,envRows,eventRows,adminRows,auditorRows,participantRows,boardRows,auditRows,lg]=await Promise.all([users(a),col(db,"members"),col(db,"employees"),col(db,"invitations"),col(db,"signatureProfiles"),col(db,"signerIdentities"),col(db,"signatures"),col(db,"signatureEnvelopes"),col(db,"signatureEvents"),col(db,"adminProfiles"),col(db,"auditorProfiles"),col(db,"participants"),col(db,"boardMembers"),col(db,"audit"),logs()]);
 const uidCollections=await Promise.all((await db.listCollections()).map(async c=>[c.id,await col(db,c.id)]));
 const uidReferences=new Map();
 for(const u of us){const refs=[];for(const [collectionName,records] of uidCollections)for(const r of records){const fields=findUidPaths(r.data,u.uid);if(fields.length||r.id===u.uid)refs.push({collection:collectionName,recordId:r.id,matchedFields:fields,documentIdMatches:r.id===u.uid});}uidReferences.set(u.uid,refs);}
 const registryCoverage={members:fieldCoverage(ms,"member"),employees:fieldCoverage(es,"employee"),invitations:fieldCoverage(ins,"invitation")};
 const rows=[],seen=new Set();
 for(const u of us){
  let cs=[...ms.filter(r=>r.data.uid===u.uid||r.id===u.uid).map(record=>({record,type:"member"})),...es.filter(r=>r.data.uid===u.uid||r.id===u.uid).map(record=>({record,type:"employee"}))];
  for(const i of ins.filter(x=>x.data.acceptedUid===u.uid)){const x=i.data,refs=[["member",x.memberId||(n(x.institutionalRecordType).includes("member")?x.institutionalRecordId:null)||x.boardMemberId],["employee",x.employeeId||(n(x.institutionalRecordType).includes("employee")?x.institutionalRecordId:null)]];for(const [type,id] of refs){if(!id)continue;const source=type==="member"?ms:es,r=source.find(y=>y.id===String(id));if(r&&!cs.some(c=>c.type===type&&c.record.id===r.id))cs.push({record:r,type});}}
  if(!cs.length){const candidates=[...candidateEvidence(u,ms,"member"),...candidateEvidence(u,es,"employee"),...candidateEvidence(u,ins,"invitation")].sort((a,b)=>b.matched.length-a.matched.length);const best=candidates[0];const candidateSummary=best?"Closest candidate "+best.recordType+" "+best.name+" — "+best.role+"; matched: "+(best.matched.join(", ")||"none")+"; not matched: "+(best.notMatched.join(", ")||"none")+"; not comparable: "+(best.notComparable.join(", ")||"none"):"No candidate particulars could be compared.";rows.push({classification:"NOT_VERIFIED",recordType:"auth_user",recordId:null,name:u.displayName||(best?"candidate: "+best.name:"(name unavailable)"),role:v(u.customClaims||{},["role","institutionalRole"])||(best?"candidate: "+best.role:"(no UID-linked institutional role)"),email:u.email||null,particularsMatched:best?.matched||[],matchCount:best?.matched.length||0,notMatched:["No member or employee record linked by UID",candidateSummary,"UID trail does not agree; candidate matches cannot verify identity"],candidateComparisons:candidates,uidTrail:{authUid:u.uid,agrees:false},firebase:{disabled:!!u.disabled,emailVerified:!!u.emailVerified,creationTime:u.metadata?.creationTime||null,lastSignInTime:u.metadata?.lastSignInTime||null},signInHistory:{status:lg.status,events:lg.events.get(u.uid)||[]},relatedUidReferences:uidReferences.get(u.uid)||[]});continue;}
  for(const c of cs){seen.add(c.type+":"+c.record.id);const row=assess(u,c.record,c.type,ins,ins),ev=lg.events.get(u.uid)||[];row.signInHistory={status:lg.status,windowDays:WINDOW_DAYS,events:ev,eventCount:ev.length,firebaseLastSignInTime:u.metadata?.lastSignInTime||null,note:lg.status==="UNAVAILABLE"?"Cloud event history unavailable; last-sign-in metadata is not a full history.":"Cloud log history is limited by retention and audit configuration."};row.relatedUidReferences=uidReferences.get(u.uid)||[];rows.push(row);}
 }
 for(const [type,arr] of [["member",ms],["employee",es]])for(const r of arr)if(!seen.has(type+":"+r.id)){const z=ident(r,type);rows.push({classification:"NOT_VERIFIED",recordType:type,recordId:r.id,name:z.name||"(name unavailable)",role:z.role||"(role unavailable)",email:z.email||null,particularsMatched:[],matchCount:0,notMatched:["No Firebase Auth account linked by UID","No UID trail confirms an account",z.phone?"Phone has no UID-linked Auth comparison":"Phone missing",z.nationalId?"National ID has no UID-linked Auth comparison":"National ID unavailable in this record",z.memberNo||z.employeeNo?"Institutional number has no UID-linked Auth comparison":"Membership/employee number missing"],uidTrail:{recordUid:z.uid||null,recordDocumentId:r.id,agrees:false},institutionalIdentifiers:{memberNumber:z.memberNo||null,employeeNumber:z.employeeNo||null,nationalId:z.nationalId||null,phone:z.phone||null,joinedDate:z.joined||null},institutionalStatus:z.status||null});}
 const grouped=new Map(),orphanRecords=[];
 for(const row of rows){
  const uid=row.uidTrail&&row.uidTrail.authUid;
  if(!uid){orphanRecords.push(row);continue;}
  const list=grouped.get(uid)||[];list.push(row);grouped.set(uid,list);
 }
 const accounts=[...grouped.entries()].map(([uid,list])=>{
  const linked=list.filter(x=>x.recordType!=="auth_user");
  const allVerified=linked.length>0&&linked.length===list.length&&linked.every(x=>x.classification==="VERIFIED");
  const common=linked.length?linked.map(x=>x.particularsMatched||[]).reduce((a,b)=>a.filter(k=>b.includes(k)),linked[0].particularsMatched||[]):[];
  const refs=linked.map(x=>({recordType:x.recordType,recordId:x.recordId,name:x.name,role:x.role,classification:x.classification,particularsMatched:x.particularsMatched||[],notMatched:x.notMatched||[],uidTrail:x.uidTrail}));
  const firstRow=list[0];
  return {...firstRow,classification:allVerified?"VERIFIED":"NOT_VERIFIED",recordType:"account",recordId:null,particularsMatched:common,matchCount:common.length,notMatched:[...new Set(list.flatMap(x=>x.notMatched||[]))],uidTrail:{authUid:uid,agrees:list.every(x=>x.uidTrail&&x.uidTrail.agrees===true),linkedRecordCount:linked.length},linkedRecords:refs,relatedUidReferences:{signatureProfileIds:[...new Set(list.flatMap(x=>x.relatedUidReferences?.signatureProfileIds||[]))],signerIdentityIds:[...new Set(list.flatMap(x=>x.relatedUidReferences?.signerIdentityIds||[]))]}};
 });
 const verified=accounts.filter(x=>x.classification==="VERIFIED"),not=[...accounts.filter(x=>x.classification!=="VERIFIED"),...orphanRecords];
 const report={schemaVersion:3,auditMode:"LOOK_ONLY",mutationPerformed:false,projectId:PROJECT,generatedAt:new Date().toISOString(),criteria:"Account is VERIFIED only when every UID-linked institutional record has at least two matched particulars and the UID trail agrees. Email is never a matching particular.",signInHistory:{status:lg.status,windowDays:WINDOW_DAYS,eventsFound:lg.count||0,truncated:!!lg.truncated,limitation:"Auth metadata provides creation and last-sign-in timestamps. Event history depends on Cloud Logging permissions, configuration and retention."},scannedCounts:{authUsers:us.length,memberRecords:ms.length,employeeRecords:es.length,invitations:ins.length,signatureProfiles:sps.length,signerIdentities:sis.length,signatures:sigRows.length,signatureEnvelopes:envRows.length,signatureEvents:eventRows.length,adminProfiles:adminRows.length,auditorProfiles:auditorRows.length,participants:participantRows.length,boardMembers:boardRows.length,auditRecords:auditRows.length,firestoreTopLevelCollections:uidCollections.length},registryCoverage,verifiedCount:verified.length,notVerifiedCount:not.length,verifiedAccounts:verified,notVerifiedAccounts:not};
 fs.mkdirSync("reports",{recursive:true});fs.writeFileSync("reports/verified-member-account-audit.json",JSON.stringify(report,null,2)+"\n",{mode:0o600});
 const accountRows=rows.filter(x=>x.firebase);
 const fmt=x=>"- "+x.name+" — "+x.role+"; matched: "+((x.particularsMatched||[]).join(", ")||"none")+"; not matched: "+((x.notMatched||[]).join("; ")||"none");
 const verifiedList=verified.map(fmt),notVerifiedList=accountRows.filter(x=>x.classification!=="VERIFIED").map(fmt);
 const coverageLines=Object.entries(registryCoverage).map(([name,c])=>"- "+name+": "+c.recordCount+" records; missing phone "+(c.missing.phone??"n/a")+", national ID "+(c.missing.nationalId??"n/a")+", joining date "+(c.missing.joinedDate??"n/a"));
 const summary=["## IRPA account audit — LOOK ONLY","","| Measure | Result |","|---|---:|","| Auth users | "+us.length+" |","| Member records | "+ms.length+" |","| Employee records | "+es.length+" |","| Invitations | "+ins.length+" |","| Firestore top-level collections scanned | "+uidCollections.length+" |","| Signatures | "+sigRows.length+" |","| Signature envelopes | "+envRows.length+" |","| Signature events | "+eventRows.length+" |","| Board-member records | "+boardRows.length+" |","| VERIFIED records | "+verified.length+" |","| NOT VERIFIED records | "+not.length+" |","| Sign-in history | "+lg.status+" |","| Sign-in events | "+(lg.count||0)+" |","","### Missing registry particulars",...coverageLines,"","### VERIFIED","",...(verifiedList.length?verifiedList:["- None"]), "","### NOT VERIFIED accounts","",...(notVerifiedList.length?notVerifiedList:["- None"]), "","Detailed identity evidence is encrypted for the owner. No production record was changed.",""].join("\n");
 fs.writeFileSync(process.env.GITHUB_STEP_SUMMARY,summary);console.log("IRPA_LOOK_ONLY_AUDIT_COMPLETE");
})().catch(e=>{console.error("IRPA_LOOK_ONLY_AUDIT_FAILED="+String(e.code||e.name||"AUDIT_FAILED").replace(/[^A-Z0-9_:-]/gi,"_").slice(0,80));process.exit(1);});
