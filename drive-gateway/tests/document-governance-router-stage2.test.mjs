import test from "node:test";
import assert from "node:assert/strict";
import { createDocumentGovernanceRouter } from "../src/documentGovernanceRouter.mjs";

function memoryBinding(){
 const values=new Map(),indexes=new Map();
 return {
  idFromName:key=>key,
  get:key=>({fetch:async(_url,init)=>{
   const body=JSON.parse(init.body||"{}"),name=String(body.key||key),op=body.op;
   if(name==="__index__"){
    const keys=indexes.get(name)||new Set();
    if(op==="add")keys.add(body.recordKey);
    if(op==="remove")keys.delete(body.recordKey);
    indexes.set(name,keys);
    if(op==="list")return new Response(JSON.stringify({keys:[...keys]}));
    return new Response(JSON.stringify({ok:true}));
   }
   if(op==="get")return new Response(JSON.stringify({value:values.get(name)||null}));
   if(op==="create"){
    if(values.has(name))return new Response(JSON.stringify({error:"exists"}),{status:409});
    values.set(name,body.value);return new Response(JSON.stringify({ok:true}));
   }
   if(op==="update"){
    const current=values.get(name);
    if(!current)return new Response(JSON.stringify({error:"missing"}),{status:404});
    values.set(name,{...current,...body.patch});return new Response(JSON.stringify({ok:true}));
   }
   if(op==="delete"){values.delete(name);return new Response(JSON.stringify({ok:true}));}
   return new Response(JSON.stringify({error:"unsupported"}),{status:400});
  }})
 };
}
function setup(initialUid="employee-1"){
 const state={uid:initialUid,authority:"",authorityUid:"ed-1",roles:{"ed-1":"Executive Director","dio-1":"Director Internal Oversight","hr-1":"Director Human Resources"},directorProfiles:[]};
 const env={ESIGN_DO:memoryBinding()};
 const deps={
  authenticateFirebaseRequest:async request=>({user_id:request.headers.get("x-test-user")||state.uid,email:"test@example.invalid",token:"test"}),
  resolveActivatedIdentity:async({claims})=>({activated:true,uid:claims.user_id,employeeRecord:{plain:{uid:claims.user_id,active:true,role:state.roles[claims.user_id]||"Finance Officer",documentRequestRights:{PAYMENT_VOUCHER:true}}},memberRecord:null,adminRecord:null}),
  firestoreDocumentToPlain:doc=>doc?.plain||{},
  resolveGovernanceActor:(_resolved,claims)=>({uid:claims.user_id,authorityRole:state.roles[claims.user_id]||"Finance Officer"}),
  verifyDocumentAuthority:async({claims,expectedRole})=>claims.user_id===state.authorityUid&&state.authority===expectedRole?{verified:true,authorityRole:expectedRole}:{verified:false,authorityRole:""},
  getFirestoreAdminAccessToken:async()=>"test",
  getFirestoreDocument:async()=>null,
  getInstitutionalProfileForUser:async()=>null,
  getFirestoreDocumentsByEmail:async()=>[],
  getFirestoreDocumentsByField:async()=>state.directorProfiles,
  json:(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json",...headers}}),
  corsHeaders:()=>({})
 };
 const router=createDocumentGovernanceRouter(deps);
 const req=(path,method="GET",body,user="employee-1")=>new Request("https://example.test"+path,{method,headers:{"content-type":"application/json","x-test-user":user,...{"x-irpa-access-session":user+"-session"}},...(body?{body:JSON.stringify(body)}:{})});
 return {router,req,env,state};
}
test("Gateway routes Tier 1 request through verified ED assignment and approval",async()=>{
 const {router,req,env,state}=setup();
 const created=await router(req("/api/document-governance/requests","POST",{documentType:"PAYMENT_VOUCHER",details:{amount:250000,currency:"TZS"}}),env);
 assert.equal(created.status,201);
 const requestId=(await created.json()).request.id;
 state.authority="Executive Director";state.authorityUid="ed-1";
 const queue=await router(req("/api/document-governance/my-tasks","GET",null,"ed-1"),env);
 assert.equal(queue.status,200);
 assert.equal((await queue.json()).tasks.some(task=>task.id===requestId),true);
 const assigned=await router(req("/api/document-governance/requests/"+requestId+"/assign","POST",{},"ed-1"),env);
 assert.equal(assigned.status,200);
 const approved=await router(req("/api/document-governance/requests/"+requestId+"/decision","POST",{decision:"APPROVED"},"ed-1"),env);
 assert.equal(approved.status,200);
 assert.equal((await approved.json()).request.status,"APPROVED");
});
test("Gateway rejects self-approval and Board Secretary approval",async()=>{
 const {router,req,env,state}=setup();
 const created=await router(req("/api/document-governance/requests","POST",{documentType:"PAYMENT_VOUCHER",details:{amount:100}}),env);
 const requestId=(await created.json()).request.id;
 state.authority="Executive Director";state.authorityUid="ed-1";
 const edCreated=await router(req("/api/document-governance/requests","POST",{documentType:"PAYMENT_VOUCHER",details:{amount:200}},"ed-1"),env);
 const edRequestId=(await edCreated.json()).request.id;
 const self=await router(req("/api/document-governance/requests/"+edRequestId+"/assign","POST",{},"ed-1"),env);
 assert.equal(self.status,409);
 assert.equal((await self.json()).code,"DOCUMENT_NO_ELIGIBLE_DIRECTOR");
 const board=await router(req("/api/document-governance/requests/"+requestId+"/decision","POST",{decision:"APPROVED"},"board-secretary"),env);
 assert.equal(board.status,403);
});
test("Gateway requires reasons for reject and return and persists return state",async()=>{
 const {router,req,env,state}=setup();
 const created=await router(req("/api/document-governance/requests","POST",{documentType:"PAYMENT_VOUCHER",details:{amount:100}}),env);
 const requestId=(await created.json()).request.id;
 state.authority="Executive Director";state.authorityUid="ed-1";
 await router(req("/api/document-governance/requests/"+requestId+"/assign","POST",{},"ed-1"),env);
 state.authorityUid="ed-1";
 const noReason=await router(req("/api/document-governance/requests/"+requestId+"/decision","POST",{decision:"RETURNED"},"ed-1"),env);
 assert.equal(noReason.status,400);
 const returned=await router(req("/api/document-governance/requests/"+requestId+"/decision","POST",{decision:"RETURNED",reason:"Attach the invoice"},"ed-1"),env);
 assert.equal(returned.status,200);
 assert.equal((await returned.json()).request.status,"RETURNED");
});

test("ED's own request is assigned to the most senior available director who can approve it",async()=>{
 const {router,req,env,state}=setup();
 const created=await router(req("/api/document-governance/requests","POST",{documentType:"PAYMENT_VOUCHER",details:{amount:500}},"ed-1"),env);
 assert.equal(created.status,201);
 const requestId=(await created.json()).request.id;
 state.directorProfiles=[
  {plain:{uid:"hr-1",subjectUid:"hr-1",recordType:"EMPLOYEE",institutionalDesignation:"Director Human Resources",status:"Active",seniorityRank:2,documentApprovalAvailable:true}},
  {plain:{uid:"dio-1",subjectUid:"dio-1",recordType:"EMPLOYEE",institutionalDesignation:"Director Internal Oversight",status:"Active",seniorityRank:1,documentApprovalAvailable:true}}
 ];
 state.authority="Executive Director";state.authorityUid="ed-1";
 const assigned=await router(req("/api/document-governance/requests/"+requestId+"/assign","POST",{},"ed-1"),env);
 console.log("ED_REQUEST_ASSIGN_DIAGNOSTIC",await assigned.clone().text());
 assert.equal(assigned.status,200);
 assert.equal((await assigned.json()).request.assigneeUid,"dio-1");
 state.authority="Director Internal Oversight";state.authorityUid="dio-1";
 const approved=await router(req("/api/document-governance/requests/"+requestId+"/decision","POST",{decision:"APPROVED"},"dio-1"),env);
 assert.equal(approved.status,200);
 assert.equal((await approved.json()).request.status,"APPROVED");
});
