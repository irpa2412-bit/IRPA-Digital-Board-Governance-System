import test from "node:test";
import assert from "node:assert/strict";
import {createFormTemplateAuthorisationRouter} from "../src/formTemplateAuthorisationRoutes.mjs";
import {buildExecutableFormCatalog,FORM_TEMPLATE_APPROVAL_SCOPE} from "../../src/authorization/formExecutionRegistry.mjs";

const today="2026-12-20",future="2027-12-31";
const employee=(uid,position)=>({uid,fullName:uid,status:"Active",currentAppointment:{title:position,effectiveFrom:"2020-01-01",effectiveTo:future,current:true}});
const ed=employee("ed-1","Executive Director");
const director=employee("dio-1","Director Internal Oversight");
const boardSecretary=employee("bs-1","Board Secretary");

function decode(value){
 if(!value)return undefined;
 if(Object.prototype.hasOwnProperty.call(value,"nullValue"))return null;
 if(value.stringValue!==undefined)return value.stringValue;
 if(value.booleanValue!==undefined)return value.booleanValue;
 if(value.integerValue!==undefined)return Number(value.integerValue);
 if(value.timestampValue!==undefined)return value.timestampValue;
 if(value.arrayValue)return(value.arrayValue.values||[]).map(decode);
 if(value.mapValue)return Object.fromEntries(Object.entries(value.mapValue.fields||{}).map(([key,item])=>[key,decode(item)]));
 return undefined;
}
function makeHarness({actor=ed,sessionRole="Executive Director",delegations=[]}={}){
 const rows=new Map(),audits=new Map();
 const employees=[ed,director,boardSecretary];
 const doc=(collection,id,data)=>({name:"projects/mock/databases/(default)/documents/"+collection+"/"+id,data:{...data,id}});
 const query=async(_env,collection,field,value)=>{
  const source=collection==="employees"?employees:collection==="approverDelegations"?[...delegations]:collection==="formTemplateAuthorisations"?[...rows.values()]:collection==="formTemplateAuthorisationAudit"?[...audits.values()]:[];
  return source.filter(item=>item[field]===value).map(item=>doc(collection,item.id||item.uid,item));
 };
 const fetchFn=async(url,options)=>{
  const match=url.match(/documents\/([^/?]+)(?:\?documentId=([^&]+)|\/([^/?]+))/);
  assert.ok(match,"Firestore write path is recognised");
  const collection=match[1],id=decodeURIComponent(match[2]||match[3]||"");
  const payload=JSON.parse(options.body||"{}"),data=Object.fromEntries(Object.entries(payload.fields||{}).map(([key,value])=>[key,decode(value)]));
  const target=collection==="formTemplateAuthorisations"?rows:collection==="formTemplateAuthorisationAudit"?audits:null;
  if(target)target.set(id,{...data,id});
  return new Response(JSON.stringify({name:"projects/mock/databases/(default)/documents/"+collection+"/"+id}),{status:200});
 };
 const deps={
  authenticateFirebaseRequest:async()=>({user_id:actor.uid}),
  readAccessAuthoritySession:async()=>({uid:actor.uid,authorityRole:sessionRole}),
  getFirestoreAdminAccessToken:async()=>"mock-token",
  getFirestoreDocumentsByField:query,
  firestoreDocumentToPlain:raw=>raw.data,
  json:(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers}),
  corsHeaders:()=>({}),
  fetchFn
 };
 return {route:createFormTemplateAuthorisationRouter(deps),rows,audits};
}
const request=(method,body=null)=>new Request("https://worker.test/api/admin-profile/form-template-authorisations",{method,headers:{"content-type":"application/json","x-irpa-access-session":"session"},...(body?{body:JSON.stringify(body)}:{})});
const read=async response=>response.json();

test("ED authorises one reviewed blank template version exactly once and receives a system label and workflow link",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock",IRPA_APP_URL:"https://irpa-digital-board-governance.web.app"};
 const catalog=await read(await h.route(request("GET"),env,"/api/admin-profile/form-template-authorisations"));
 assert.equal(catalog.ok,true);
 assert.ok(catalog.forms.length>0);
 const form=catalog.forms.find(item=>item.formKey==="SPECIAL_LEAVE_FORM");
 assert.ok(form.workflowUrl.includes("#/staff-forms/special-leave-form"));
 const body={action:"AUTHORISE",formId:form.id,templateFingerprint:form.templateFingerprint,reviewConfirmed:true};
 const first=await h.route(request("POST",body),env,"/api/admin-profile/form-template-authorisations");
 const result=await read(first);
 assert.equal(first.status,201);
 assert.match(result.record.authorizationLabel,/^IRPA-AF-[A-F0-9]{20}$/);
 assert.equal(result.record.workflowUrl,form.workflowUrl);
 assert.equal(result.record.version,1);
 const replay=await h.route(request("POST",body),env,"/api/admin-profile/form-template-authorisations");
 assert.equal(replay.status,409);
 assert.equal((await read(replay)).code,"FORM_VERSION_ALREADY_PROCESSED");
 assert.equal(h.audits.size,1);
});

test("an authorisation cannot be issued without confirming the current reviewed fingerprint",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const catalog=await read(await h.route(request("GET"),env,"/api/admin-profile/form-template-authorisations"));
 const form=catalog.forms[0];
 const response=await h.route(request("POST",{action:"AUTHORISE",formId:form.id,templateFingerprint:"stale-template",reviewConfirmed:true}),env,"/api/admin-profile/form-template-authorisations");
 assert.equal(response.status,409);
 assert.equal((await read(response)).code,"FORM_REVIEW_CONFIRMATION_REQUIRED");
 assert.equal(h.rows.size,0);
});

test("an active ED delegate with the dedicated scope can authorise; a delegate without it is denied",async()=>{
 const grant={id:"delegation-1",employeeUid:director.uid,edUid:ed.uid,grantType:"APPROVER",portal:"DOCUMENTS",docTypes:[FORM_TEMPLATE_APPROVAL_SCOPE],effectiveFrom:"2026-01-01",effectiveTo:future,status:"ACTIVE",ruleVersion:"test"};
 const env={FIREBASE_PROJECT_ID:"mock"};
 const allowed=makeHarness({actor:director,sessionRole:"Director Internal Oversight",delegations:[grant]});
 const catalog=await read(await allowed.route(request("GET"),env,"/api/admin-profile/form-template-authorisations"));
 assert.equal(catalog.ok,true);
 const form=catalog.forms[0];
 const response=await allowed.route(request("POST",{action:"AUTHORISE",formId:form.id,templateFingerprint:form.templateFingerprint,reviewConfirmed:true}),env,"/api/admin-profile/form-template-authorisations");
 assert.equal(response.status,201);
 const denied=makeHarness({actor:director,sessionRole:"Director Internal Oversight"});
 const refused=await denied.route(request("GET"),env,"/api/admin-profile/form-template-authorisations");
 assert.equal(refused.status,403);
 assert.equal((await read(refused)).code,"FORM_TEMPLATE_AUTHORITY_REQUIRED");
});

test("Board Secretary office alone cannot authorise an executable form template",async()=>{
 const h=makeHarness({actor:boardSecretary,sessionRole:"Board Secretary"});
 const response=await h.route(request("GET"),{FIREBASE_PROJECT_ID:"mock"},"/api/admin-profile/form-template-authorisations");
 assert.equal(response.status,403);
 assert.equal((await read(response)).code,"FORM_TEMPLATE_AUTHORITY_REQUIRED");
});

test("a previously superseded template fingerprint cannot be authorised again",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const catalog=await read(await h.route(request("GET"),env,"/api/admin-profile/form-template-authorisations"));
 const form=catalog.forms[0];
 h.rows.set("historical-superseded",{id:"historical-superseded",formId:form.id,formKey:form.formKey,templateFingerprint:form.templateFingerprint,authorizationLabel:"IRPA-AF-0123456789ABCDEF0123",status:"SUPERSEDED",version:2});
 const response=await h.route(request("POST",{action:"AUTHORISE",formId:form.id,templateFingerprint:form.templateFingerprint,reviewConfirmed:true}),env,"/api/admin-profile/form-template-authorisations");
 assert.equal(response.status,409);
 assert.equal((await read(response)).code,"FORM_VERSION_ALREADY_PROCESSED");
 assert.equal(h.audits.size,0);
});

test("an authorised form can be marked redundant without deleting its record",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const catalog=await read(await h.route(request("GET"),env,"/api/admin-profile/form-template-authorisations"));
 const form=catalog.forms[0];
 const first=await h.route(request("POST",{action:"AUTHORISE",formId:form.id,templateFingerprint:form.templateFingerprint,reviewConfirmed:true}),env,"/api/admin-profile/form-template-authorisations");
 assert.equal(first.status,201);
 const retired=await h.route(request("POST",{action:"REDUNDANT",formId:form.id}),env,"/api/admin-profile/form-template-authorisations");
 assert.equal(retired.status,200);
 assert.equal((await read(retired)).record.status,"REDUNDANT");
 assert.equal(h.rows.size,1);
 assert.equal(h.audits.size,2);
});


test("one folder authorisation covers every child form and blocks duplicate form-level approval",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock",IRPA_APP_URL:"https://irpa-digital-board-governance.web.app"};
 const catalog=await read(await h.route(request("GET"),env,"/api/admin-profile/form-template-authorisations"));
 const folder=catalog.folders.find(item=>item.group==="STAFF");
 assert.ok(folder);
 assert.ok(folder.formCount>1);
 const approved=await h.route(request("POST",{action:"AUTHORISE",scopeType:"FOLDER",folderGroup:folder.group,templateFingerprint:folder.templateFingerprint,reviewConfirmed:true}),env,"/api/admin-profile/form-template-authorisations");
 assert.equal(approved.status,201);
 assert.equal((await read(approved)).record.formCount,folder.formCount);
 const after=await read(await h.route(request("GET"),env,"/api/admin-profile/form-template-authorisations"));
 const children=after.forms.filter(item=>item.group==="STAFF");
 assert.equal(children.length,folder.formCount);
 assert.ok(children.every(item=>item.status==="AUTHORISED"&&item.authorisationScope==="FOLDER"));
 const child=children[0];
 const duplicate=await h.route(request("POST",{action:"AUTHORISE",scopeType:"FORM",formId:child.id,templateFingerprint:child.templateFingerprint,reviewConfirmed:true}),env,"/api/admin-profile/form-template-authorisations");
 assert.equal(duplicate.status,409);
 assert.equal((await read(duplicate)).code,"FORM_SCOPE_COVERED_BY_FOLDER");
 assert.equal(h.rows.size,1);
 assert.equal(h.audits.size,1);
});

test("one individual form authorisation covers its fields but does not authorise sibling forms",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const catalog=await read(await h.route(request("GET"),env,"/api/admin-profile/form-template-authorisations"));
 const form=catalog.forms.find(item=>item.group==="STAFF");
 const sibling=catalog.forms.find(item=>item.group==="STAFF"&&item.id!==form.id);
 assert.ok(form&&sibling);
 const approved=await h.route(request("POST",{action:"AUTHORISE",scopeType:"FORM",formId:form.id,templateFingerprint:form.templateFingerprint,reviewConfirmed:true}),env,"/api/admin-profile/form-template-authorisations");
 assert.equal(approved.status,201);
 const after=await read(await h.route(request("GET"),env,"/api/admin-profile/form-template-authorisations"));
 const selected=after.forms.find(item=>item.id===form.id);
 const other=after.forms.find(item=>item.id===sibling.id);
 assert.equal(selected.status,"AUTHORISED");
 assert.equal(selected.authorisationScope,"FORM");
 assert.equal(other.status,"UNAUTHORISED");
 assert.equal(other.authorisationScope,null);
 assert.equal(after.folders.find(item=>item.group==="STAFF").status,"UNAUTHORISED");
});

test("folder authorisation supersedes prior child approvals and remains the single effective scope",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const catalog=await read(await h.route(request("GET"),env,"/api/admin-profile/form-template-authorisations"));
 const form=catalog.forms.find(item=>item.group==="DOCUMENTS");
 const folder=catalog.folders.find(item=>item.group==="DOCUMENTS");
 const formApproval=await h.route(request("POST",{action:"AUTHORISE",scopeType:"FORM",formId:form.id,templateFingerprint:form.templateFingerprint,reviewConfirmed:true}),env,"/api/admin-profile/form-template-authorisations");
 assert.equal(formApproval.status,201);
 const folderApproval=await h.route(request("POST",{action:"AUTHORISE",scopeType:"FOLDER",folderGroup:folder.group,templateFingerprint:folder.templateFingerprint,reviewConfirmed:true}),env,"/api/admin-profile/form-template-authorisations");
 assert.equal(folderApproval.status,201);
 const after=await read(await h.route(request("GET"),env,"/api/admin-profile/form-template-authorisations"));
 const selected=after.forms.find(item=>item.id===form.id);
 assert.equal(selected.status,"AUTHORISED");
 assert.equal(selected.authorisationScope,"FOLDER");
 const storedChild=[...h.rows.values()].find(row=>row.scopeType!=="FOLDER"&&row.formId===form.id);
 assert.equal(storedChild.status,"SUPERSEDED");
});


test("retiring a folder authorisation reopens individual child-form review without reviving stale approvals",async()=>{
 const h=makeHarness(),env={FIREBASE_PROJECT_ID:"mock"};
 const catalog=await read(await h.route(request("GET"),env,"/api/admin-profile/form-template-authorisations"));
 const folder=catalog.folders.find(item=>item.group==="STAFF");
 const child=catalog.forms.find(item=>item.group==="STAFF");
 const firstIndividual=await h.route(request("POST",{action:"AUTHORISE",scopeType:"FORM",formId:child.id,templateFingerprint:child.templateFingerprint,reviewConfirmed:true}),env,"/api/admin-profile/form-template-authorisations");
 assert.equal(firstIndividual.status,201);
 const folderApproval=await h.route(request("POST",{action:"AUTHORISE",scopeType:"FOLDER",folderGroup:folder.group,templateFingerprint:folder.templateFingerprint,reviewConfirmed:true}),env,"/api/admin-profile/form-template-authorisations");
 assert.equal(folderApproval.status,201);
 const retired=await h.route(request("POST",{action:"REDUNDANT",scopeType:"FOLDER",folderGroup:folder.group}),env,"/api/admin-profile/form-template-authorisations");
 assert.equal(retired.status,200);
 const afterRetire=await read(await h.route(request("GET"),env,"/api/admin-profile/form-template-authorisations"));
 const reopened=afterRetire.forms.find(item=>item.id===child.id);
 assert.equal(reopened.status,"REVIEW_REQUIRED");
 const individual=await h.route(request("POST",{action:"AUTHORISE",scopeType:"FORM",formId:child.id,templateFingerprint:child.templateFingerprint,reviewConfirmed:true}),env,"/api/admin-profile/form-template-authorisations");
 assert.equal(individual.status,201);
 const afterIndividual=await read(await h.route(request("GET"),env,"/api/admin-profile/form-template-authorisations"));
 assert.equal(afterIndividual.forms.find(item=>item.id===child.id).authorisationScope,"FORM");
 assert.equal(afterIndividual.forms.find(item=>item.id!==child.id&&item.group==="STAFF").status,"REVIEW_REQUIRED");
});
