import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";

const sha256Hex=bytes=>createHash("sha256").update(bytes).digest("hex");
import {handlePaymentSheetRoute} from "../src/paymentSheetRouter.mjs";
import {memoryMeta,memoryStorage} from "../src/adapters.mjs";

test("registered IRPA Member can create a structured Payment Sheet through the real Gateway handler",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),mail=[];
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"ordinary-member",email:"member@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetRequester:async user=>user?.uid==="ordinary-member"?{active:true,role:"Member",sourceCollection:"members"}:{active:false},
  resolvePaymentSheetAuthoriserEmail:async email=>String(email||"").toLowerCase()==="delegate@example.org"?{authorised:true,status:"ASSIGNED",email:"delegate@example.org",uid:"delegate-uid",authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"synthetic-delegation"}:{authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_ED_DELEGATION_REQUIRED"},
  resolvePaymentSheetFinanceAttendant:async uid=>uid==="finance-attendant-uid"?{uid,sourceCollection:"employees",sourceRecordId:uid,displayName:"Finance Attendant",engagementType:"Staff"}:null,
  listPaymentSheetFinanceAttendants:async()=>[{uid:"finance-attendant-uid",sourceCollection:"employees",sourceRecordId:"finance-attendant-uid",displayName:"Finance Attendant",engagementType:"Staff"}],
  verifyPaymentSheetExecutiveDirector:async user=>user?.uid==="ed-uid",
  corsHeaders:()=>({}),
  paymentSheetEncryptionKey:"",
  paymentSheetActualDataGate:async()=>false,
  appUrl:"https://irpa.example.org",
  mailer:{sendPaymentSheetLink:async message=>{mail.push(message);return{accepted:true};}}
 };
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/structured",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({
   documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"ordinary-member",authoriserEmail:"delegate@example.org",title:"Field allowance",period:"December 2026",
   ownerCollectionEmail:"owner@example.org",ownerCollectionEmailConfirmation:"owner@example.org",implementerEmail:"implementer@example.org",financeEmail:"finance@example.org",financeAttendantUid:"finance-attendant-uid",
   paymentSheetDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"ordinary-member"},
   signers:[{email:"one@example.org",paymentMethod:"bank_account",dailyAmount:30000,days:3}]
  })
 }),ctx);
 assert.equal(response.status,201);
 const payload=await response.json();
 assert.equal(payload.ok,true);
 assert.equal(payload.signers[0].total,90000);
 const record=await meta.get("paymentSheets",payload.id);
 assert.equal(record.signers[0].amount,90000);
 assert.equal(record.signers[0].dailyAmount,30000);
 assert.equal(record.signers[0].days,3);
 assert.equal(record.paymentMethod,"requester_selected_per_payee");
 assert.equal(record.signers[0].paymentMethod,"bank_account","the payer selects and locks the payee method before invitation dispatch");
 assert.equal(record.signers[0].invitationStatus,"NOT_SENT");
 assert.equal(record.paymentSheetDeclaration.accepted,true);
 assert.equal(record.paymentSheetDeclaration.actorUid,"ordinary-member");
 assert.equal(record.requesterRole,"Member","the requester role is recorded from the active Member Register identity");
 assert.equal(record.requesterRegisterCollection,"members");
 assert.equal(record.authoriserStatus,"ASSIGNED");
 assert.equal(record.authoriserEmail,"delegate@example.org");
 assert.equal(record.authoriserUid,"delegate-uid","the delegated authoriser is assigned before dispatch is possible");
 assert.equal(record.financeAttendantUid,"finance-attendant-uid","the sheet records the selected Finance attendant by UID");
 assert.equal(mail.length,0,"create route stores the draft; dispatch remains the explicit send route");
});

test("IT Specialist creates and sends, signer uses existing email-link flow, and authoriser decides per row",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),mail=[],secret=Buffer.alloc(32,7).toString("base64url");
 const identities={
  "requester-uid":{uid:"requester-uid",email:"requester@example.org",emailVerified:true,registeredRole:"IT Specialist"},
  "two-uid":{uid:"two-uid",email:"two@example.org",emailVerified:true},
  "ed-uid":{uid:"ed-uid",email:"ed@example.org",emailVerified:true},
  "delegate-uid":{uid:"delegate-uid",email:"delegate@example.org",emailVerified:true},
  "dio-uid":{uid:"dio-uid",email:"dio@example.org",emailVerified:true},
   "implementer-uid":{uid:"implementer-uid",email:"implementer@example.org",emailVerified:true},
   "finance-attendant-uid":{uid:"finance-attendant-uid",email:"finance@example.org",emailVerified:true}
 };
 const authority={uid:"ed-uid",authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid:"ed-uid",delegationId:null};
 const ctx={
  firestore:meta,
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async request=>identities[request.headers.get("x-test-uid")||"requester-uid"]||null,
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetRequester:async user=>user?.registeredRole?{active:true,role:user.registeredRole,sourceCollection:user.registerSourceCollection||"employees"}:{active:false},
  resolvePaymentSheetAuthoriserEmail:async email=>email==="ed@example.org"?{authorised:true,status:"ASSIGNED",uid:"ed-uid",email,authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid:"ed-uid"}:email==="delegate@example.org"?{authorised:true,status:"ASSIGNED",uid:"delegate-uid",email,authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"synthetic-delegation"}:{authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_AUTHORISER_EMAIL_UNREGISTERED"},
  resolvePaymentSheetFinanceAttendant:async uid=>uid==="finance-attendant-uid"?{uid,sourceCollection:"employees",sourceRecordId:uid,displayName:"Finance Attendant",engagementType:"Staff"}:null,
  listPaymentSheetFinanceAttendants:async()=>[{uid:"finance-attendant-uid",sourceCollection:"employees",sourceRecordId:"finance-attendant-uid",displayName:"Finance Attendant",engagementType:"Staff"}],
  verifyPaymentSheetExecutiveDirector:async user=>user?.uid==="ed-uid",
  resolvePaymentOversightAuthority:async user=>user?.uid==="ed-uid"?"Executive Director":user?.uid==="dio-uid"?"Director Internal Oversight":null,
    resolvePaymentSheetAuthoriser:async user=>user?.uid==="ed-uid"?authority:user?.uid==="delegate-uid"?{uid:"delegate-uid",authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"synthetic-delegation"}:null,
  resolvePaymentSheetAuthoriserEmail:async email=>String(email||"").toLowerCase()==="ed@example.org"?{authorised:true,email:"ed@example.org",uid:"ed-uid",authorityRole:"Executive Director",edUid:"ed-uid",delegationId:null}:String(email||"").toLowerCase()==="delegate@example.org"?{authorised:true,email:"delegate@example.org",uid:"delegate-uid",authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"synthetic-delegation"}:{authorised:false,email:String(email||"").toLowerCase(),reasonCode:"PAYMENT_SHEET_ED_DELEGATION_REQUIRED"},
  paymentSheetEncryptionKey:secret,
  paymentSheetActualDataGate:async()=>false,
  appUrl:"https://irpa.example.org",
  mailer:{sendPaymentSheetLink:async message=>{mail.push(structuredClone(message));return{accepted:true};}},
  corsHeaders:()=>({})
 };
 const call=(path,{method="GET",user="requester-uid",body}={})=>{
  const headers={"x-test-uid":user,Accept:"application/json"};
  if(body!==undefined&&!(body instanceof FormData))headers["content-type"]="application/json";
  return handlePaymentSheetRoute(new Request("https://gateway.test"+path,{
   method,headers,body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)
  }),ctx);
 };
 const paymentSheetDeclaration={
  accepted:true,
  version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",
  text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",
  acceptedAt:"2026-12-27T06:00:00.000Z",
  actorUid:"requester-uid"
 };
 const created=await call("/api/payment-sheets/structured",{method:"POST",body:{
  documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"requester-uid",authoriserEmail:"delegate@example.org",
  title:"Field allowance",period:"December 2026",
  ownerCollectionEmail:"requester@example.org",ownerCollectionEmailConfirmation:"requester@example.org",implementerEmail:"implementer@example.org",financeEmail:"finance@example.org",financeAttendantUid:"finance-attendant-uid",
  paymentSheetDeclaration,
  signers:[
   {email:"requester@example.org",paymentMethod:"bank_account",dailyAmountMinorUnits:3000000,days:3},
   {email:"two@example.org",paymentMethod:"bank_account",dailyAmountMinorUnits:5000000,days:2}
  ]
 }});
 assert.equal(created.status,201);
 const createdData=await created.json(),sheetId=createdData.id;
 assert.equal(createdData.signers.length,2);
 assert.equal(createdData.authoriserStatus,"ASSIGNED");
 assert.equal(createdData.authoriserEmail,"delegate@example.org");
 const initialRecord=await meta.get("paymentSheets",sheetId);
 assert.equal(initialRecord.paymentSheetDeclaration.accepted,true);
 assert.equal(initialRecord.requesterRole,"IT Specialist","the active Employee Register role is carried into the payment-sheet record");
 assert.equal(initialRecord.requesterRegisterCollection,"employees");
 assert.equal(initialRecord.authoriserStatus,"ASSIGNED","the ED delegate is nominated before invitations are sent");
 assert.equal(initialRecord.authoriserEmail,"delegate@example.org");
  assert.equal(initialRecord.authoriserUid,"delegate-uid");
  assert.equal(initialRecord.financeAttendantUid,"finance-attendant-uid");
 const attendantList=await call("/api/payment-sheets/"+sheetId+"/finance-attendants",{user:"requester-uid"});
 assert.equal(attendantList.status,200);
 assert.equal((await attendantList.json()).attendants[0].uid,"finance-attendant-uid");
 const unrelatedAttendantList=await call("/api/payment-sheets/"+sheetId+"/finance-attendants",{user:"two-uid"});
 assert.equal(unrelatedAttendantList.status,403,"only the document owner or verified ED can view Finance attendant identities");
 const reassignedByOwner=await call("/api/payment-sheets/"+sheetId+"/finance-attendant",{method:"POST",user:"requester-uid",body:{financeAttendantUid:"finance-attendant-uid"}});
 assert.equal(reassignedByOwner.status,200,"the verified document owner can assign or replace the Finance attendant");
 const reassignedByEd=await call("/api/payment-sheets/"+sheetId+"/finance-attendant",{method:"POST",user:"ed-uid",body:{financeAttendantUid:"finance-attendant-uid"}});
 assert.equal(reassignedByEd.status,200,"the verified Executive Director can assign or replace the Finance attendant");
 const deniedFinanceAssignment=await call("/api/payment-sheets/"+sheetId+"/finance-attendant",{method:"POST",user:"two-uid",body:{financeAttendantUid:"finance-attendant-uid"}});
 assert.equal(deniedFinanceAssignment.status,403,"unrelated users cannot reassign the sheet's Finance attendant");
 const terms=await call("/api/payment-sheets/"+sheetId+"/terms",{method:"POST",body:{termsVersion:"IRPA-PAYMENT-TERMS-2026-12-v1"}});
 assert.equal(terms.status,200);
 const sent=await call("/api/payment-sheets/"+sheetId+"/send",{method:"POST"});
 assert.equal(sent.status,200);
 assert.equal(mail.filter(item=>item.kind==="signer").length,2);
 assert.equal(mail.filter(item=>item.kind==="owner").length,1);
  const signerLink=new URL(mail.find(item=>item.kind==="signer").link);
  assert.ok(String(signerLink.searchParams.get("emailSignToken")||"").startsWith("irpa-payment-signer."),"payee invitations reuse the existing email-signature route with the payment signer prefix");
  assert.equal(signerLink.searchParams.has("paymentSignerToken"),false,"payee invitations do not add a second direct route");
  const secondInvitation=mail.find(item=>item.kind==="signer"&&item.email==="two@example.org");
  const secondToken=new URL(secondInvitation.link).searchParams.get("emailSignToken").slice("irpa-payment-signer.".length).split(".").join(".");
  const crossRow=await call("/api/payment-sheets/"+sheetId+"/signers/"+createdData.signers[1].signerId+"/open",{method:"POST",user:"requester-uid",body:{token:secondToken}});
  assert.equal(crossRow.status,403,"a signer cannot open another payee's row, even with that row's invitation token");

  const ownerLink=new URL(mail.find(item=>item.kind==="owner").link);
  assert.equal(ownerLink.searchParams.get("emailSignToken"),"irpa-payment-owner."+sheetId,"the payer invitation reuses the existing email-signature route");
  assert.equal(ownerLink.searchParams.has("paymentOwnerSheet"),false,"owner invitations do not add a second direct route");
 const earlyAssignment=await call("/api/payment-sheets/"+sheetId+"/authoriser",{method:"POST",body:{email:"ed@example.org"}});
 assert.equal(earlyAssignment.status,409,"the requester cannot nominate an authoriser before a payee signs");
 assert.equal((await earlyAssignment.json()).code,"PAYMENT_SHEET_AUTHORISER_REASSIGN_AFTER_SIGNING");
 let current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.signers.map(row=>row.status),["SENT","SENT"]);

 const edSource=await call("/api/payment-sheets/"+sheetId+"/source.pdf",{user:"ed-uid"});
 assert.equal(edSource.status,200,"Executive Director retains full-sheet read access");
 const edComment=await call("/api/payment-sheets/"+sheetId+"/oversight/comments",{method:"POST",user:"ed-uid",body:{comment:"ED comment must not be accepted."}});
 assert.equal(edComment.status,403,"Executive Director full-sheet read access does not grant DIO comment authority");
 const dioOverview=await call("/api/payment-sheets/"+sheetId+"/oversight",{user:"dio-uid"});
 assert.equal(dioOverview.status,200);
 assert.equal((await dioOverview.json()).role,"Director Internal Oversight");
 const dioSource=await call("/api/payment-sheets/"+sheetId+"/source.pdf",{user:"dio-uid"});
 assert.equal(dioSource.status,200,"DIO retains full-sheet read access");
 const dioComment=await call("/api/payment-sheets/"+sheetId+"/oversight/comments",{method:"POST",user:"dio-uid",body:{comment:"DIO read-only oversight note."}});
 assert.equal(dioComment.status,201);
 assert.equal((await dioComment.json()).appendOnly,true);

 const signRow=async({index,user,email})=>{
  const row=createdData.signers[index],invite=mail.find(item=>item.kind==="signer"&&item.email===email);
  assert.ok(invite,"signer has a delivered email-link request");
  const invitationToken=new URL(invite.link).searchParams.get("emailSignToken")||"";
  assert.ok(invitationToken.startsWith("irpa-payment-signer."),"signer opens the existing email-signature invitation route");
  const tokenParts=invitationToken.slice("irpa-payment-signer.".length).split(".");
  assert.equal(tokenParts.length,3,"payment signer invitation contains sheet, signer and existing email-link token");
  const token=tokenParts.join(".");
  const opened=await call("/api/payment-sheets/"+sheetId+"/signers/"+row.signerId+"/open",{method:"POST",user,body:{token}});
  assert.equal(opened.status,200);
  const openedData=await opened.json();
  const particulars=await call("/api/payment-sheets/"+sheetId+"/signers/"+row.signerId+"/particulars",{
   method:"POST",user,body:{particulars:{paymentMethod:"bank_account",bankName:"Example Bank",accountName:"Verified Account Holder",accountNumber:"1234567890"}}
  });
  assert.equal(particulars.status,200);
  const particularData=await particulars.json();
  const signed=await call("/api/payment-sheets/"+sheetId+"/signers/"+row.signerId+"/sign",{
   method:"POST",user,body:{sessionToken:openedData.signer.sessionToken,signature:{type:"typed",value:"Verified Signer "+(index+1)},consent:true,confirmParticulars:true,particularsVersion:particularData.particularsVersion}
  });
  assert.equal(signed.status,200);
  assert.equal((await signed.json()).status,"SIGNED");
  return row.signerId;
 };
 const firstId=await signRow({index:0,user:"requester-uid",email:"requester@example.org"});
 current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.signers.map(row=>row.status),["SIGNED","SENT"]);
 assert.equal(current.status,"IN_PROGRESS","a partially signed structured sheet remains in progress");
 assert.equal(current.authoriserStatus,"ASSIGNED","the delegated authoriser is nominated before invitations are sent");

 const requesterRegister=await call("/api/payment-sheets/"+sheetId+"/manage");
 assert.equal(requesterRegister.status,200);
 assert.equal((await requesterRegister.json()).canReassignAuthoriser,false,"the delegated authoriser is already assigned before payee signing");
 const rejectedNomination=await call("/api/payment-sheets/"+sheetId+"/authoriser",{method:"POST",body:{email:"unknown@example.org"}});
 assert.equal(rejectedNomination.status,403,"an undelegated replacement authoriser is refused");
 assert.equal((await rejectedNomination.json()).code,"PAYMENT_SHEET_ED_DELEGATION_REQUIRED");
 current=await meta.get("paymentSheets",sheetId);
 assert.equal(current.authoriserStatus,"ASSIGNED","the valid delegate remains assigned when an invalid replacement is refused");
 assert.equal(current.authoriserEmail,"delegate@example.org");
 const assigned=await call("/api/payment-sheets/"+sheetId+"/authoriser",{method:"POST",body:{email:"delegate@example.org"}});
 assert.equal(assigned.status,200);
 assert.equal((await assigned.json()).authoriserAssigned,true);
 current=await meta.get("paymentSheets",sheetId);
 assert.equal(current.authoriserEmail,"delegate@example.org");
 assert.equal(current.authoriserUid,"delegate-uid");
 assert.equal(current.authoriserAuthorityRole,"ED Delegate");
 const assignedRegister=await call("/api/payment-sheets/"+sheetId+"/manage");
 assert.equal((await assignedRegister.json()).canReassignAuthoriser,false,"a valid authoriser removes the reassignment prompt");

 const requesterDecision=await call("/api/payment-sheets/"+sheetId+"/authorisation",{method:"POST",user:"requester-uid",body:{decisions:[{signerId:firstId,decision:"AUTHORISED"}],signature:{type:"typed",value:"ED Delegate"}}});
 assert.equal(requesterDecision.status,403,"the requester cannot authorise their own payment sheet");
 const edTasks=await call("/api/payment-sheets/authorisation-tasks",{user:"ed-uid"});
 assert.equal(edTasks.status,200);
 assert.equal((await edTasks.json()).tasks.length,0,"the ED is not automatically substituted for a different nominated authoriser");
 const tasks=await call("/api/payment-sheets/authorisation-tasks",{user:"delegate-uid"});
 assert.equal(tasks.status,200,"a non-ED authoriser with a current ED delegation can view the assigned task");
 const tasksData=await tasks.json();
 assert.equal(tasksData.tasks.length,1);
 assert.deepEqual(tasksData.tasks[0].rows.map(row=>row.signerId),[firstId]);
 const overview=await call("/api/payment-sheets/"+sheetId+"/authorisation",{user:"delegate-uid"});
 assert.equal(overview.status,200,"the assigned authoriser can review verified signed-row particulars");
 const overviewData=await overview.json();
 assert.equal(overviewData.authoriser.authorityRole,"ED Delegate");
 assert.deepEqual(overviewData.rows.map(row=>row.signerId),[firstId]);
 const missingSignature=await call("/api/payment-sheets/"+sheetId+"/authorisation",{method:"POST",user:"delegate-uid",body:{decisions:[{signerId:firstId,decision:"AUTHORISED"}],signature:{type:"typed",value:"ED Delegate"}}});
 assert.equal(missingSignature.status,400,"an authoriser decision requires a captured signature");

 const firstDecision=await call("/api/payment-sheets/"+sheetId+"/authorisation",{
  method:"POST",user:"delegate-uid",body:{decisions:[{signerId:firstId,decision:"AUTHORISED"}]}
 });
 assert.equal(firstDecision.status,200);
 current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.signers.map(row=>row.status),["AUTHORISED","SENT"]);
 assert.match(current.signers[0].authorisation.signatureHash,/^[a-f0-9]{64}$/);
 assert.ok(current.signers[0].authorisation.signatureStorageId,"the authoriser signature is stored privately");
 assert.equal(current.status,"IN_PROGRESS","a later SENT row must not erase the earlier AUTHORISED decision");
 const afterFirstCompiled=await call("/api/payment-sheets/"+sheetId+"/compiled.pdf");
 assert.equal(afterFirstCompiled.status,200);
 const afterFirstCompiledBytes=new Uint8Array(await afterFirstCompiled.arrayBuffer());
 assert.equal(new TextDecoder().decode(afterFirstCompiledBytes.subarray(0,5)),"%PDF-");
 current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.compiledAuthorisedSignerIds,[firstId]);
 assert.equal(await sha256Hex(afterFirstCompiledBytes),current.compiledSheetHash);

 const secondId=await signRow({index:1,user:"two-uid",email:"two@example.org"});
 current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.signers.map(row=>row.status),["AUTHORISED","SIGNED"]);
 assert.equal(current.status,"AWAITING_AUTHORISATION");
 const beforeSecondDecision=await call("/api/payment-sheets/"+sheetId+"/compiled.pdf");
 assert.equal(beforeSecondDecision.status,200);
 const beforeSecondDecisionBytes=new Uint8Array(await beforeSecondDecision.arrayBuffer());
 assert.equal(new TextDecoder().decode(beforeSecondDecisionBytes.subarray(0,5)),"%PDF-");
 current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.compiledAuthorisedSignerIds,[firstId],"signed but not yet authorised rows must not enter the compiled output");
 assert.equal(await sha256Hex(beforeSecondDecisionBytes),current.compiledSheetHash);

 const missingReason=await call("/api/payment-sheets/"+sheetId+"/authorisation",{
  method:"POST",user:"delegate-uid",body:{decisions:[{signerId:secondId,decision:"REJECTED",reason:"  "}],signature:{type:"typed",value:"ED Delegate"}}
 });
 assert.equal(missingReason.status,422);
 assert.equal((await missingReason.json()).code,"PAYMENT_SHEET_REJECTION_REASON_REQUIRED");
 const rejected=await call("/api/payment-sheets/"+sheetId+"/authorisation",{
  method:"POST",user:"delegate-uid",body:{decisions:[{signerId:secondId,decision:"REJECTED",reason:"Supporting particulars need correction."}],signature:{type:"typed",value:"ED Delegate"}}
 });
 assert.equal(rejected.status,200);
 current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.signers.map(row=>row.status),["AUTHORISED","REJECTED"]);
 assert.equal(current.status,"PARTIALLY_AUTHORISED");
 assert.equal(current.signers[1].rejectionReason,"Supporting particulars need correction.");
 assert.ok(current.audit.some(event=>event.event==="PAYMENT_SIGNER_AUTHORISED"&&event.signerId===firstId));
 assert.ok(current.audit.some(event=>event.event==="PAYMENT_SIGNER_REJECTED"&&event.signerId===secondId));
 const finalCompiled=await call("/api/payment-sheets/"+sheetId+"/compiled.pdf");
 assert.equal(finalCompiled.status,200);
 const finalCompiledBytes=new Uint8Array(await finalCompiled.arrayBuffer());
 assert.equal(new TextDecoder().decode(finalCompiledBytes.subarray(0,5)),"%PDF-");
 current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.compiledAuthorisedSignerIds,[firstId],"rejected signer rows must remain outside the compiled authorised PDF");
 assert.equal(await sha256Hex(finalCompiledBytes),current.compiledSheetHash);

 const paid=await call("/api/payment-sheets/"+sheetId+"/signers/"+firstId+"/paid",{method:"POST",user:"ed-uid",body:{idempotencyKey:"not-a-payment"}});
 assert.equal(paid.status,409);
 assert.equal((await paid.json()).code,"PAYMENT_SHEET_NO_PAYMENT_EXECUTION");
 assert.notEqual((await meta.get("paymentSheets",sheetId)).status,"PAID");

  const implementerDelivery=mail.find(item=>item.kind==="payment-sheet-implementer-delivery");
  const financeDelivery=mail.find(item=>item.kind==="payment-sheet-finance-delivery");
  const finalFinanceDelivery=mail.find(item=>item.kind==="payment-sheet-finance-compiled-delivery");
  assert.equal(implementerDelivery.email,"implementer@example.org");
  assert.equal(financeDelivery.email,"finance@example.org");
  assert.ok(implementerDelivery.link.includes("paymentDelivery="));
  assert.ok(financeDelivery.link.includes("paymentDelivery="));
  assert.ok(finalFinanceDelivery.link.includes("paymentDelivery=")&&finalFinanceDelivery.link.includes(".compiled"));
  assert.ok(!JSON.stringify([implementerDelivery,financeDelivery,finalFinanceDelivery]).includes("90000"),"delivery emails contain links only, never amounts or bank particulars");

  const implementerPdf=await call("/api/payment-sheets/"+sheetId+"/delivery/"+firstId,{user:"implementer-uid"});
  assert.equal(implementerPdf.status,200,"the named verified Implementer can open the authorised row document");
  assert.equal(new TextDecoder().decode(new Uint8Array(await implementerPdf.arrayBuffer()).subarray(0,5)),"%PDF-");
  const financePdfRow=await call("/api/payment-sheets/"+sheetId+"/delivery/"+firstId,{user:"finance-attendant-uid"});
  assert.equal(financePdfRow.status,200,"the assigned Finance attendant can open the authorised row document");
  const forwarded=await call("/api/payment-sheets/"+sheetId+"/delivery/"+firstId,{user:"two-uid"});
  assert.equal(forwarded.status,403,"forwarding the delivery link does not grant access");

  const invalidVerificationForm=new FormData();
  invalidVerificationForm.append("attachment",new Blob(["%PDF-1.4\nnot mobile evidence"],{type:"application/pdf"}),"unverified.pdf");
  const invalidVerificationUpload=await call("/api/payment-sheets/"+sheetId+"/finance-verification/"+firstId,{method:"POST",user:"finance-attendant-uid",body:invalidVerificationForm});
  assert.equal(invalidVerificationUpload.status,409,"verification evidence is optional and cannot be attached to an unverified bank row");
  const authorisedRecord=await meta.get("paymentSheets",sheetId);
  authorisedRecord.signers[0].paymentMethod="mobile_money";
  authorisedRecord.signers[0].mobileNumberVerified=true;
  await meta.update("paymentSheets",sheetId,{signers:authorisedRecord.signers});
  const verificationForm=new FormData();
  verificationForm.append("attachment",new Blob(["%PDF-1.4\nIRPA mobile verification evidence"],{type:"application/pdf"}),"mobile-verification.pdf");
  const verificationUpload=await call("/api/payment-sheets/"+sheetId+"/finance-verification/"+firstId,{method:"POST",user:"finance-attendant-uid",body:verificationForm});
  assert.equal(verificationUpload.status,200,"the assigned Finance attendant can retain optional mobile-verification evidence");
  const verificationUploadData=await verificationUpload.json();
  assert.equal(verificationUploadData.attachment.fileName,"mobile-verification.pdf");
  assert.match(verificationUploadData.attachment.hash,/^[a-f0-9]{64}$/);
  const verificationDownload=await call("/api/payment-sheets/"+sheetId+"/finance-verification/"+firstId,{user:"finance-attendant-uid"});
  assert.equal(verificationDownload.status,200);
  assert.equal(verificationDownload.headers.get("content-type"),"application/pdf");
  assert.equal(verificationDownload.headers.get("x-document-sha256"),verificationUploadData.attachment.hash);
  const financeTasks=await call("/api/payment-sheets/finance-tasks",{user:"finance-attendant-uid"});
  assert.equal(financeTasks.status,200);
  const financeTasksData=await financeTasks.json();
  assert.equal(financeTasksData.tasks[0].rejectedRows,1);
  assert.equal(financeTasksData.tasks[0].compiledSheetAvailable,true);
  const compiledFinance=await call("/api/payment-sheets/"+sheetId+"/finance-compiled.pdf",{user:"finance-attendant-uid"});
  assert.equal(compiledFinance.status,200,"the final compiled authorised pages are available in the Finance portal archive");
  assert.equal(new TextDecoder().decode(new Uint8Array(await compiledFinance.arrayBuffer()).subarray(0,5)),"%PDF-");
  const financeReport=await call("/api/payment-sheets/"+sheetId+"/finance.pdf",{user:"finance-attendant-uid"});
  assert.equal(financeReport.status,200,"the assigned Finance attendant can retrieve the separate Finance PDF");
  const wrongFinance=await call("/api/payment-sheets/"+sheetId+"/finance.pdf",{user:"two-uid"});
  assert.equal(wrongFinance.status,403,"other users do not receive this sheet's assigned-attendant PDF");
});

test("active Member and Employee register roles can open the palette, including IT Specialist",async()=>{
 const register={
  "ed-user":{active:true,role:"Executive Director",sourceCollection:"employees"},
  "dio-user":{active:true,role:"Director Internal Oversight",sourceCollection:"employees"},
  "it-specialist-user":{active:true,role:"IT Specialist",sourceCollection:"employees"},
  "ordinary-member":{active:true,role:"Member",sourceCollection:"members"}
 };
 const ctx={
  authenticate:async request=>({uid:request.headers.get("x-test-uid")||"ordinary-member",email:"person@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetRequester:async user=>register[user.uid]||{active:false},
  corsHeaders:()=>({})
 };
 for(const [uid,role] of Object.entries(register)){
  const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/palette-access",{headers:{"x-test-uid":uid}}),ctx);
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{ok:true,allowed:true,requesterRole:role.role});
 }
 const unregistered=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/palette-access",{headers:{"x-test-uid":"external-user"}}),ctx);
 assert.equal(unregistered.status,200);
 assert.deepEqual(await unregistered.json(),{ok:true,allowed:false,requesterRole:""});
});



test("a signed-in account without an active Member or Employee register record cannot create a Payment Sheet",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"unregistered-uid",email:"unregistered@example.invalid",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetRequester:async()=>({active:false,role:null,sourceCollection:null}),
  corsHeaders:()=>({})
 };
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/structured",{
  method:"POST",headers:{"content-type":"application/json"},body:"{}"
 }),ctx);
 assert.equal(response.status,403);
 assert.equal((await response.json()).code,"PAYMENT_SHEET_REQUESTER_REGISTER_REQUIRED");
 assert.deepEqual(await meta.list("paymentSheets"),[]);
});

test("the superseded PDF/raster-masking preparation route is retired for all callers",async()=>{
 const ctx={
  authenticate:async()=>({uid:"ordinary-member",email:"member@example.org",emailVerified:true}),
  resolvePaymentSheetRequester:async()=>({active:true,role:"IT Specialist",sourceCollection:"employees"}),
  corsHeaders:()=>({})
 };
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/prepare",{method:"POST",body:""}),ctx);
 assert.equal(response.status,410);
 assert.equal((await response.json()).code,"PAYMENT_SHEET_LEGACY_MASKING_RETIRED");
});

test("signer particulars JSX keeps the account-holder label as a valid opening tag",()=>{
 const signerPage=readFileSync(new URL("../../src/pages/PaymentSheetSigningPage.jsx",import.meta.url),"utf8");
 assert.doesNotMatch(signerPage,/}\s*<<\s*label\b/);
});

test("structured signer page displays the payer-selected method and never offers the payee a method selector",()=>{
 const signerPage=readFileSync(new URL("../../src/pages/PaymentSheetSigningPage.jsx",import.meta.url),"utf8");
 assert.match(signerPage,/Payment method/);
 assert.match(signerPage,/signer\.paymentMethod/);
 assert.match(signerPage,/submittedParticulars\.paymentMethod/);
 assert.doesNotMatch(signerPage,/<label>Payment method<select aria-label="Payment method"/);
 assert.match(signerPage,/mobile_money/);
 assert.match(signerPage,/bank_account/);
});

test("requester can set the missing method on an already-sent unsigned payee row",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 await meta.create("paymentSheets","PAY-LEGACY-12345678",{
  id:"PAY-LEGACY-12345678",documentType:"PAYMENT_SHEET",requesterUid:"requester-uid",documentOwnerUid:"requester-uid",
  ownerCollectionEmail:"requester@example.org",confidentialityDeclaration:{accepted:true},paymentMethod:"signer_selected",audit:[],
  signers:[{signerId:"legacy-row",email:"one@example.org",status:"PENDING",invitationStatus:"SENT",paymentMethod:null,particularsCiphertext:null,particularsVersion:0}]
 });
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"requester-uid",email:"requester@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  paymentSheetEncryptionKey:"",
  paymentSheetActualDataGate:async()=>false,
  corsHeaders:()=>({}),
  audit:{write:async()=>({ok:true})}
 };
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/PAY-LEGACY-12345678/signers/legacy-row/payment-method",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({paymentMethod:"mobile_money"})
 }),ctx);
 assert.equal(response.status,200);
 const payload=await response.json();assert.equal(payload.ok,true);assert.equal(payload.paymentMethod,"mobile_money");
 const stored=await meta.get("paymentSheets","PAY-LEGACY-12345678");
 assert.equal(stored.signers[0].paymentMethod,"mobile_money");
 assert.equal(stored.paymentMethod,"requester_selected_per_payee");
});


test("payee cannot change the payer-selected method through direct Gateway requests",async()=>{
 const meta=memoryMeta(),storage=memoryStorage();
 await meta.create("paymentSheets","PAY-DIRECT-12345678",{
  id:"PAY-DIRECT-12345678",documentType:"PAYMENT_SHEET",requesterUid:"payer-uid",documentOwnerUid:"payer-uid",
  ownerCollectionEmail:"payer@example.org",confidentialityDeclaration:{accepted:true},paymentMethod:"requester_selected_per_payee",audit:[],
  signers:[{signerId:"payee-row",uid:"payee-uid",email:"payee@example.org",status:"PENDING",invitationStatus:"SENT",paymentMethod:"bank_account",particularsMode:"signer",particularsCiphertext:null,particularsVersion:0}]
 });
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"payee-uid",email:"payee@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  paymentSheetEncryptionKey:"",
  paymentSheetActualDataGate:async()=>false,
  corsHeaders:()=>({})
 };
 const changeMethod=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/PAY-DIRECT-12345678/signers/payee-row/payment-method",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({paymentMethod:"mobile_money"})
 }),ctx);
 assert.equal(changeMethod.status,403);
 assert.equal((await changeMethod.json()).code,"PAYMENT_SHEET_OWNER_REQUIRED");
 const changeParticulars=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/PAY-DIRECT-12345678/signers/payee-row/particulars",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({particulars:{paymentMethod:"mobile_money",provider:"Synthetic",mobileNumber:"255700000001",registeredName:"Synthetic Payee"}})
 }),ctx);
 assert.equal(changeParticulars.status,403);
 assert.equal((await changeParticulars.json()).code,"PAYMENT_SHEET_PAYMENT_METHOD_LOCKED");
 const stored=await meta.get("paymentSheets","PAY-DIRECT-12345678");
 assert.equal(stored.signers[0].paymentMethod,"bank_account");
 assert.equal(stored.signers[0].particularsCiphertext,null);
});

test("an undelegated authoriser email is rejected before a Payment Sheet or any invitation is created",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),mail=[];
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"requester-uid",email:"requester@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetRequester:async()=>({active:true,role:"IT Specialist",sourceCollection:"employees"}),
  resolvePaymentSheetAuthoriserEmail:async email=>email==="alternate@example.org"
   ?{authorised:true,status:"ASSIGNED",uid:"alternate-uid",email,authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"payment-sheet-grant"}
   :{authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_ED_DELEGATION_REQUIRED"},
  paymentSheetActualDataGate:async()=>false,
  mailer:{sendPaymentSheetLink:async message=>{mail.push(message);return{accepted:true};}},
  corsHeaders:()=>({})
 };
 const declaration={accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"requester-uid"};
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/structured",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"requester-uid",authoriserEmail:"unknown@example.org",title:"Field allowance",period:"December 2026",ownerCollectionEmail:"requester@example.org",ownerCollectionEmailConfirmation:"requester@example.org",paymentSheetDeclaration:declaration,signers:[{email:"payee@example.org",paymentMethod:"bank_account",dailyAmount:30000,days:2}]})
 }),ctx);
 assert.equal(response.status,403);
 assert.equal((await response.json()).code,"PAYMENT_SHEET_ED_DELEGATION_REQUIRED");
 assert.deepEqual(await meta.list("paymentSheets"),[],"an undelegated nomination must not create a sendable sheet");
 assert.equal(mail.length,0,"no signer or owner invitation is sent before a delegated authoriser is selected");
});

test("a missing authoriser email is refused before a Payment Sheet or invitation is created",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),mail=[];
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"requester-uid",email:"requester@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetRequester:async()=>({active:true,role:"IT Specialist",sourceCollection:"employees"}),
  resolvePaymentSheetAuthoriserEmail:async()=>({authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_AUTHORISER_EMAIL_INVALID"}),
  paymentSheetActualDataGate:async()=>false,
  mailer:{sendPaymentSheetLink:async message=>{mail.push(message);return{accepted:true};}},
  corsHeaders:()=>({})
 };
 const declaration={accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"requester-uid"};
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/structured",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"requester-uid",title:"Field allowance",period:"December 2026",ownerCollectionEmail:"requester@example.org",ownerCollectionEmailConfirmation:"requester@example.org",paymentSheetDeclaration:declaration,signers:[{email:"payee@example.org",paymentMethod:"bank_account",dailyAmount:30000,days:2}]})
 }),ctx);
 assert.equal(response.status,403);
 assert.equal((await response.json()).code,"PAYMENT_SHEET_AUTHORISER_EMAIL_INVALID");
 assert.deepEqual(await meta.list("paymentSheets"),[]);
 assert.equal(mail.length,0);
});
