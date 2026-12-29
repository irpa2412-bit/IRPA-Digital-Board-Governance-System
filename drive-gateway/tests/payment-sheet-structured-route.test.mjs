import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";

const sha256Hex=bytes=>createHash("sha256").update(bytes).digest("hex");
import {handlePaymentSheetRoute} from "../src/paymentSheetRouter.mjs";
import {memoryMeta,memoryStorage} from "../src/adapters.mjs";

test("an unassigned authoriser never blocks payee invitations",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),mail=[],secret=Buffer.alloc(32,8).toString("base64url");
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"ordinary-member",email:"member@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetRequester:async user=>user?.uid==="ordinary-member"?{active:true,role:"Member",sourceCollection:"members"}:{active:false},
  resolvePaymentSheetAuthoriserEmail:async()=>({authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_ED_DELEGATION_REQUIRED"}),
  corsHeaders:()=>({}),paymentSheetEncryptionKey:secret,paymentSheetActualDataGate:async()=>false,
  appUrl:"https://irpa.example.org",
  mailer:{sendPaymentSheetLink:async message=>{mail.push(message);return{accepted:true};}}
 };
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/structured",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({
   documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"ordinary-member",authoriserEmail:"unknown@example.org",title:"Field allowance",period:"December 2026",
   ownerCollectionEmail:"member@example.org",ownerCollectionEmailConfirmation:"member@example.org",
   paymentSheetDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"ordinary-member"},
   signers:[{email:"one@example.org",paymentMethod:"bank_account",dailyAmount:30000,days:3}]
  })
 }),ctx);
 assert.equal(response.status,201,"an invalid authoriser does not block creation of payee signing");
 const created=await response.json(),record=await meta.get("paymentSheets",created.id);
 assert.equal(record.authoriserStatus,"NOT_FOUND");
 assert.equal(record.authoriserUid,null);
 const terms=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+created.id+"/terms",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({termsVersion:"IRPA-PAYMENT-TERMS-2026-12-v1"})
 }),ctx);
 assert.equal(terms.status,200);
 const sent=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+created.id+"/send",{method:"POST"}),ctx);
 assert.equal(sent.status,200,"payee and payer links are sent without a delegated authoriser");
 assert.equal(mail.filter(item=>item.kind==="signer").length,1);
 assert.equal(mail.filter(item=>item.kind==="owner").length,1);
 assert.equal(mail.some(item=>item.kind==="authoriser"||item.kind==="payment-sheet-signed-row-authoriser-notice"),false);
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
  "finance-uid":{uid:"finance-uid",email:"finance@example.org",emailVerified:true}
 };
 const authority={uid:"ed-uid",authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid:"ed-uid",delegationId:null};
 let delegationActive=true,authoriserSession="";
 const ctx={
  firestore:meta,
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async request=>{const uid=request.headers.get("x-test-uid");return uid?identities[uid]||null:null;},
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetRequester:async user=>user?.registeredRole?{active:true,role:user.registeredRole,sourceCollection:user.registerSourceCollection||"employees"}:{active:false},
  resolvePaymentSheetAuthoriserEmail:async email=>email==="ed@example.org"?{authorised:true,status:"ASSIGNED",uid:"ed-uid",email,authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid:"ed-uid"}:email==="delegate@example.org"?{authorised:true,status:"ASSIGNED",uid:"delegate-uid",email,authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"synthetic-delegation"}:{authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_AUTHORISER_EMAIL_UNREGISTERED"},
  resolvePaymentOversightAuthority:async user=>user?.uid==="ed-uid"?"Executive Director":user?.uid==="dio-uid"?"Director Internal Oversight":null,
    resolvePaymentSheetAuthoriser:async user=>user?.uid==="ed-uid"?authority:user?.uid==="delegate-uid"&&delegationActive?{uid:"delegate-uid",authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"synthetic-delegation"}:null,
  resolvePaymentSheetAuthoriserUid:async uid=>!delegationActive?null:uid==="delegate-uid"?{uid:"delegate-uid",authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"synthetic-delegation"}:uid==="ed-uid"?authority:null,
  resolvePaymentSheetAuthoriserEmail:async email=>String(email||"").toLowerCase()==="ed@example.org"?{authorised:true,email:"ed@example.org",uid:"ed-uid",authorityRole:"Executive Director",edUid:"ed-uid",delegationId:null}:String(email||"").toLowerCase()==="delegate@example.org"?{authorised:true,email:"delegate@example.org",uid:"delegate-uid",authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"synthetic-delegation"}:{authorised:false,email:String(email||"").toLowerCase(),reasonCode:"PAYMENT_SHEET_ED_DELEGATION_REQUIRED"},
  resolvePaymentSheetFinanceAttendant:async uid=>uid==="finance-uid"?{uid:"finance-uid",sourceCollection:"employees",sourceRecordId:"finance-uid",displayName:"Finance Attendant",role:"Finance Officer",email:"finance@example.org"}:null,
  listPaymentSheetFinanceAttendants:async()=>[{uid:"finance-uid",sourceCollection:"employees",sourceRecordId:"finance-uid",displayName:"Finance Attendant",role:"Finance Officer"}],
  verifyPaymentSheetExecutiveDirector:async user=>user?.uid==="ed-uid",
  paymentSheetEncryptionKey:secret,
  paymentSheetActualDataGate:async()=>false,
  appUrl:"https://irpa.example.org",
  mailer:{sendPaymentSheetLink:async message=>{mail.push(structuredClone(message));return{accepted:true};}},
  corsHeaders:()=>({})
 };
 const DRAWN_SIGNATURE="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";
 const call=(path,{method="GET",user="requester-uid",body,sessionToken}={})=>{
  const headers={Accept:"application/json"};if(user!==null)headers["x-test-uid"]=user;
  if(sessionToken)headers["X-Payment-Session"]=sessionToken;
  if(body!==undefined)headers["content-type"]="application/json";
  return handlePaymentSheetRoute(new Request("https://gateway.test"+path,{
   method,headers,body:body===undefined?undefined:JSON.stringify(body)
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
  implementerEmail:"implementer@example.org",financeAttendantUid:"finance-uid",deliveryRecipientsRequired:true,
  title:"Field allowance",period:"December 2026",
  ownerCollectionEmail:"requester@example.org",ownerCollectionEmailConfirmation:"requester@example.org",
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
 const terms=await call("/api/payment-sheets/"+sheetId+"/terms",{method:"POST",body:{termsVersion:"IRPA-PAYMENT-TERMS-2026-12-v1"}});
 assert.equal(terms.status,200);
 const sent=await call("/api/payment-sheets/"+sheetId+"/send",{method:"POST"});
 assert.equal(sent.status,200);
 assert.equal(mail.filter(item=>item.kind==="signer").length,2);
 assert.equal(mail.filter(item=>item.kind==="owner").length,1);
 fix/payment-bearer-full-document-lifecycle-20261228
 assert.equal(mail.filter(item=>item.kind==="authoriser").length,0,"the delegated authoriser is not emailed at dispatch");

 assert.equal(mail.filter(item=>item.kind==="authoriser").length,1,"an identifier-only authoriser link is delivered; it does not carry a bearer secret");
  const authoriserEmailLink=new URL(mail.find(item=>item.kind==="authoriser").link);
  assert.equal(authoriserEmailLink.searchParams.get("emailSignToken"),"irpa-payment-authoriser."+sheetId);
  assert.equal(authoriserEmailLink.searchParams.get("emailSignToken").split(".").length,2,"authoriser email link contains no bearer credential");
 main
 const dispatchedRecord=await meta.get("paymentSheets",sheetId),issuedSecrets=[];
 assert.equal(dispatchedRecord.authoriserLinkDeliveryStatus,"WAITING_FOR_PAYEE_SIGNATURE");
 for(const message of mail.filter(item=>item.kind==="signer")){
  const value=String(new URL(message.link).searchParams.get("emailSignToken")||"");
  const parts=value.replace(/^irpa-payment-signer\./,"").split(".");
  assert.equal(parts.length,3);
  assert.match(parts[2],/^[a-f0-9]{64}$/i,"payee bearer secret is 256-bit hexadecimal");
  const row=dispatchedRecord.signers.find(item=>item.signerId===parts[1]);
  assert.ok(row);
  assert.equal(row.tokenHash,sha256Hex(Buffer.from(parts[2])));
  assert.notEqual(row.tokenHash,parts[2],"only the SHA-256 token hash is persisted");
  issuedSecrets.push(parts[2]);
 }
 fix/payment-bearer-full-document-lifecycle-20261228
 assert.equal(new Set(issuedSecrets).size,2,"payee invitations use independent random secrets");

 assert.equal(new Set(issuedSecrets).size,2,"payee invitations use independent random secrets; authoriser identity is authenticated separately");
 main
 for(const secret of issuedSecrets)assert.equal(JSON.stringify(dispatchedRecord).includes(secret),false,"raw bearer secrets are never persisted");
 const firstRowId=createdData.signers[0].signerId,secondRowId=createdData.signers[1].signerId;
 const firstOldLink=new URL(mail.find(item=>item.kind==="signer"&&item.email==="requester@example.org").link);
 const firstOldToken=firstOldLink.searchParams.get("emailSignToken").slice("irpa-payment-signer.".length);
 const replacedFirst=await call("/api/payment-sheets/"+sheetId+"/signers/"+firstRowId+"/invitation/replace",{method:"POST"});
 assert.equal(replacedFirst.status,200,"the authenticated requester can replace a payee bearer invitation");
 const firstOldOpen=await call("/api/payment-sheets/"+sheetId+"/signers/"+firstRowId+"/open",{method:"POST",body:{token:firstOldToken}});
 assert.equal(firstOldOpen.status,401,"the previous payee token is invalid immediately after replacement");
 const secondOldLink=new URL(mail.find(item=>item.kind==="signer"&&item.email==="two@example.org").link);
 const secondOldToken=secondOldLink.searchParams.get("emailSignToken").slice("irpa-payment-signer.".length);
 const revokedSecond=await call("/api/payment-sheets/"+sheetId+"/signers/"+secondRowId+"/invitation/revoke",{method:"POST"});
 assert.equal(revokedSecond.status,200,"the authenticated requester can revoke an unsigned payee invitation");
 const revokedOpen=await call("/api/payment-sheets/"+sheetId+"/signers/"+secondRowId+"/open",{method:"POST",body:{token:secondOldToken}});
 assert.equal(revokedOpen.status,403,"a revoked payee token cannot open its row");
 const replacedSecond=await call("/api/payment-sheets/"+sheetId+"/signers/"+secondRowId+"/invitation/replace",{method:"POST"});
 assert.equal(replacedSecond.status,200,"a revoked invitation can be replaced without changing the payee row");
  const signerLink=new URL(mail.filter(item=>item.kind==="signer"&&item.email==="requester@example.org").at(-1).link);
  assert.ok(String(signerLink.searchParams.get("emailSignToken")||"").startsWith("irpa-payment-signer."),"payee invitations reuse the existing email-signature route with the payment signer prefix");
  assert.equal(signerLink.searchParams.has("paymentSignerToken"),false,"payee invitations do not add a second direct route");
  const secondInvitation=mail.filter(item=>item.kind==="signer"&&item.email==="two@example.org").at(-1);
  const secondToken=new URL(secondInvitation.link).searchParams.get("emailSignToken").slice("irpa-payment-signer.".length).split(".").join(".");
  const crossRow=await call("/api/payment-sheets/"+sheetId+"/signers/"+createdData.signers[0].signerId+"/open",{method:"POST",body:{token:secondToken}});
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
  const row=createdData.signers[index],invite=mail.filter(item=>item.kind==="signer"&&item.email===email).at(-1);
  assert.ok(invite,"signer has a delivered email-link request");
  const invitationToken=new URL(invite.link).searchParams.get("emailSignToken")||"";
  assert.ok(invitationToken.startsWith("irpa-payment-signer."),"signer opens the existing email-signature invitation route");
  const tokenParts=invitationToken.slice("irpa-payment-signer.".length).split(".");
  assert.equal(tokenParts.length,3,"payment signer invitation contains sheet, signer and existing email-link token");
  const token=tokenParts.join(".");
  const opened=await call("/api/payment-sheets/"+sheetId+"/signers/"+row.signerId+"/open",{method:"POST",body:{token}});
  assert.equal(opened.status,200);
  const openedData=await opened.json();
  const particulars=await call("/api/payment-sheets/"+sheetId+"/signers/"+row.signerId+"/particulars",{
   method:"POST",sessionToken:openedData.signer.sessionToken,body:{particulars:{paymentMethod:"bank_account",bankName:"Example Bank",accountName:"Verified Account Holder",accountNumber:"1234567890"}}
  });
  assert.equal(particulars.status,200);
  const particularData=await particulars.json();
  const signed=await call("/api/payment-sheets/"+sheetId+"/signers/"+row.signerId+"/sign",{
   method:"POST",user:null,body:{sessionToken:openedData.signer.sessionToken,signature:{type:"typed",value:"Verified Signer "+(index+1)},consent:true,confirmParticulars:true,particularsVersion:particularData.particularsVersion}
  });
  assert.equal(signed.status,200);
  assert.equal((await signed.json()).status,"SIGNED");
  return row.signerId;
 };
 delegationActive=false;
 const firstId=await signRow({index:0,user:"requester-uid",email:"requester@example.org"});
 fix/payment-bearer-full-document-lifecycle-20261228
 assert.equal(mail.filter(item=>item.kind==="authoriser-signed-payee").length,1,"the assigned authoriser is emailed immediately after the first payee finalises signing");

 assert.equal(mail.filter(item=>item.kind==="payment-sheet-signed-row-authoriser-notice").length,0,"a revoked delegate does not receive a stale signed-row notice");
 main
 current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.signers.map(row=>row.status),["SIGNED","SENT"]);
 assert.equal(current.status,"IN_PROGRESS","a partially signed structured sheet remains in progress");
 assert.equal(current.authoriserStatus,"NOT_FOUND","payee signing continues after the selected delegation expires");
 assert.equal(current.authoriserUid,null);

 const requesterRegister=await call("/api/payment-sheets/"+sheetId+"/manage");
 assert.equal(requesterRegister.status,200);
 assert.equal((await requesterRegister.json()).canReassignAuthoriser,true,"the requester can nominate a replacement after delegation expiry without re-signing the payee row");
 const rejectedNomination=await call("/api/payment-sheets/"+sheetId+"/authoriser",{method:"POST",body:{email:"unknown@example.org"}});
 assert.equal(rejectedNomination.status,200,"an undelegated replacement is recorded while payee signing remains complete");
 assert.equal((await rejectedNomination.json()).authoriserStatus,"NOT_FOUND");
 current=await meta.get("paymentSheets",sheetId);
 assert.equal(current.authoriserStatus,"NOT_FOUND");
 assert.equal(current.authoriserBlockedEmails.at(-1).email,"unknown@example.org");
 const returnedToRequester=await call("/api/payment-sheets/"+sheetId+"/collection",{user:"requester-uid"});
 assert.equal(returnedToRequester.status,200);
 const returnedData=await returnedToRequester.json();
 assert.equal(returnedData.authoriserStatus,"NOT_FOUND");
 assert.equal(returnedData.rows.find(row=>row.signerId===firstId).status,"SIGNED","the signed payee row returns to the requester without being reset");
 const blockedReentry=await call("/api/payment-sheets/"+sheetId+"/authoriser",{method:"POST",body:{email:"unknown@example.org"}});
 assert.equal(blockedReentry.status,409,"the server blocks re-entry of the rejected authoriser email for this sheet");
 assert.equal((await blockedReentry.json()).code,"PAYMENT_SHEET_AUTHORISER_EMAIL_BLOCKED");
 delegationActive=true;
 const replacement=await call("/api/payment-sheets/"+sheetId+"/authoriser",{method:"POST",body:{email:"delegate@example.org"}});
 assert.equal(replacement.status,200,"the requester can assign a new delegated authoriser without payees signing again");
 assert.equal((await replacement.json()).authoriserStatus,"ASSIGNED");
 current=await meta.get("paymentSheets",sheetId);
 assert.equal(current.authoriserUid,"delegate-uid");
 assert.deepEqual(current.signers.map(row=>row.status),["SIGNED","SENT"],"replacement does not reset payee signatures");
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

 fix/payment-bearer-full-document-lifecycle-20261228
 const requesterDecision=await call("/api/payment-sheets/"+sheetId+"/authorisation",{method:"POST",user:"requester-uid",body:{decisions:[{signerId:firstId,decision:"AUTHORISED"}],signature:{type:"drawn",value:DRAWN_SIGNATURE}}});
 assert.equal(requesterDecision.status,403,"the requester cannot authorise their own payment sheet");
 const edTasks=await call("/api/payment-sheets/authorisation-tasks",{user:"ed-uid"});
 assert.equal(edTasks.status,200);
 assert.equal((await edTasks.json()).tasks.length,0,"the ED is not automatically substituted for a different nominated authoriser");
 const tasks=await call("/api/payment-sheets/authorisation-tasks",{user:"delegate-uid"});
 assert.equal(tasks.status,200,"a non-ED authoriser with a current ED delegation can view the assigned task");
 const tasksData=await tasks.json();
 assert.equal(tasksData.tasks.length,1);
 assert.deepEqual(tasksData.tasks[0].rows.map(row=>row.signerId),[firstId]);

 const initialAuthoriserLink=new URL(mail.find(item=>item.kind==="authoriser-signed-payee").link);
 const initialAuthoriserToken=String(initialAuthoriserLink.searchParams.get("emailSignToken")||"").slice("irpa-payment-authoriser.".length);
 const authoriserLink=new URL(mail.filter(item=>item.kind==="authoriser-signed-payee").at(-1).link);
 const authoriserToken=String(authoriserLink.searchParams.get("emailSignToken")||"").slice("irpa-payment-authoriser.".length);
 const guessedAuthoriser=await call("/api/payment-sheets/"+sheetId+"/authoriser/open",{method:"POST",user:"delegate-uid",body:{token:sheetId}});
 assert.notEqual(guessedAuthoriser.status,200,"a sheet ID alone cannot open an authoriser item");
 const alteredAuthoriser=await call("/api/payment-sheets/"+sheetId+"/authoriser/open",{method:"POST",user:"delegate-uid",body:{token:authoriserToken.slice(0,-1)+(authoriserToken.endsWith("a")?"b":"a")}});
 assert.equal(alteredAuthoriser.status,401,"an altered authoriser bearer token is rejected");
 delegationActive=false;
 const revokedBeforeOpen=await call("/api/payment-sheets/"+sheetId+"/authoriser/open",{method:"POST",user:"delegate-uid",body:{token:authoriserToken}});
 assert.equal(revokedBeforeOpen.status,403,"a revoked ED delegation cannot redeem an invitation or view signed payee data");
 delegationActive=true;
 const authoriserOpen=await call("/api/payment-sheets/"+sheetId+"/authoriser/open",{method:"POST",user:"delegate-uid",body:{token:authoriserToken}});
 assert.equal(authoriserOpen.status,200,"the signed-in assigned ED delegate can redeem the invitation after current delegation verification");
 authoriserSession=(await authoriserOpen.json()).sessionToken;
 const forwardedDocument=await call("/api/payment-sheets/"+sheetId+"/authoriser/document.pdf",{user:"requester-uid",sessionToken:authoriserSession});
 assert.equal(forwardedDocument.status,403,"an authoriser session token alone cannot retrieve the confidential PDF");
 const authorisedDocument=await call("/api/payment-sheets/"+sheetId+"/authoriser/document.pdf",{user:"delegate-uid",sessionToken:authoriserSession});
 assert.equal(authorisedDocument.status,200,"only the signed-in assigned delegate can retrieve the complete signed PDF");
 assert.equal(new TextDecoder().decode(new Uint8Array(await authorisedDocument.arrayBuffer()).subarray(0,5)),"%PDF-");
 const replayAuthoriser=await call("/api/payment-sheets/"+sheetId+"/authoriser/open",{method:"POST",user:"delegate-uid",body:{token:authoriserToken}});
 assert.equal(replayAuthoriser.status,410,"authoriser invitation token is single-use");
 const replacedAuthoriser=await call("/api/payment-sheets/"+sheetId+"/authoriser/open",{method:"POST",user:"delegate-uid",body:{token:initialAuthoriserToken}});
 assert.notEqual(replacedAuthoriser.status,200,"replaced authoriser invitation cannot be redeemed");
 delegationActive=false;
 const revokedDelegationDecision=await call("/api/payment-sheets/"+sheetId+"/authorisation",{
  method:"POST",user:"delegate-uid",sessionToken:authoriserSession,body:{decisions:[{signerId:firstId,decision:"AUTHORISED"}],signature:{type:"drawn",value:DRAWN_SIGNATURE}}
 });
 assert.equal(revokedDelegationDecision.status,403,"Gateway rechecks the assigned UID's current ED delegation at decision time");
 delegationActive=true;
 const firstDecision=await call("/api/payment-sheets/"+sheetId+"/authorisation",{
  method:"POST",user:"delegate-uid",sessionToken:authoriserSession,body:{decisions:[{signerId:firstId,decision:"AUTHORISED"}],signature:{type:"drawn",value:DRAWN_SIGNATURE}}
 });
 assert.equal(firstDecision.status,200);
 current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.signers.map(row=>row.status),["AUTHORISED","SENT"]);
 assert.equal(current.status,"IN_PROGRESS","a later SENT row must not erase the earlier AUTHORISED decision");
 const afterFirstCompiled=await call("/api/payment-sheets/"+sheetId+"/compiled.pdf");
 assert.equal(afterFirstCompiled.status,200);
 const afterFirstCompiledBytes=new Uint8Array(await afterFirstCompiled.arrayBuffer());
 assert.equal(new TextDecoder().decode(afterFirstCompiledBytes.subarray(0,5)),"%PDF-");
 current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.compiledAuthorisedSignerIds,[firstId]);
 assert.equal(await sha256Hex(afterFirstCompiledBytes),current.compiledSheetHash);


  const requesterDecision=await call("/api/payment-sheets/"+sheetId+"/authorisation",{method:"POST",user:"requester-uid",body:{decisions:[{signerId:firstId,decision:"AUTHORISED"}],signature:{type:"drawn",value:DRAWN_SIGNATURE}}});
  assert.equal(requesterDecision.status,403,"the requester cannot authorise their own payment sheet");
  const noLoginAuthoriserOpen=await call("/api/payment-sheets/"+sheetId+"/authoriser/open",{user:null});
  assert.equal(noLoginAuthoriserOpen.status,401,"an authoriser link without sign-in cannot open or disclose the document");
  const wrongUserOpen=await call("/api/payment-sheets/"+sheetId+"/authoriser/open",{user:"ed-uid"});
  assert.equal(wrongUserOpen.status,403,"a signed-in but non-selected user cannot open the document");
  const declarationRequired=await call("/api/payment-sheets/"+sheetId+"/authoriser/open",{user:"delegate-uid"});
  assert.equal(declarationRequired.status,428,"the selected authoriser must accept the access-category declaration before seeing the document");
  assert.equal((await declarationRequired.json()).code,"PAYMENT_SHEET_ACCESS_DECLARATION_REQUIRED");
  const declarationText="I confirm that I am entering the Payment Sheet authorisation category as the selected Executive Director or current ED delegate. I understand that the Gateway verifies my signed-in identity and current authority before opening this confidential document or accepting a decision."; 
  const acceptedDeclaration=await call("/api/payment-sheets/"+sheetId+"/authoriser/access-declaration",{method:"POST",user:"delegate-uid",body:{accepted:true,version:"IRPA-PAYMENT-SHEET-AUTHORISER-ACCESS-1.0",text:declarationText}});
  assert.equal(acceptedDeclaration.status,200);
  const directDocument=await call("/api/payment-sheets/"+sheetId+"/authoriser/open",{user:"delegate-uid"});
  assert.equal(directDocument.status,200,"the signed-in, declared authoriser opens the requested document directly");
  assert.deepEqual((await directDocument.json()).task.rows.map(row=>row.signerId),[firstId]);
  const tasks=await call("/api/payment-sheets/authorisation-tasks",{user:"delegate-uid"});
  assert.equal(tasks.status,200);
  assert.equal((await tasks.json()).tasks.length,1);
  delegationActive=false;
  const revokedDecision=await call("/api/payment-sheets/"+sheetId+"/authorisation",{method:"POST",user:"delegate-uid",body:{decisions:[{signerId:firstId,decision:"AUTHORISED"}],signature:{type:"drawn",value:DRAWN_SIGNATURE}}});
  assert.equal(revokedDecision.status,403,"a revoked ED delegation cannot decide rows");
  delegationActive=true;
  const firstDecision=await call("/api/payment-sheets/"+sheetId+"/authorisation",{method:"POST",user:"delegate-uid",body:{decisions:[{signerId:firstId,decision:"AUTHORISED"}],signature:{type:"drawn",value:DRAWN_SIGNATURE}}});
  assert.equal(firstDecision.status,200);
  current=await meta.get("paymentSheets",sheetId);
  assert.deepEqual(current.signers.map(row=>row.status),["AUTHORISED","SENT"]);
  assert.equal(current.status,"IN_PROGRESS","a later SENT row must not erase the earlier AUTHORISED decision");
  const afterFirstCompiled=await call("/api/payment-sheets/"+sheetId+"/compiled.pdf");
  assert.equal(afterFirstCompiled.status,200);
  const afterFirstCompiledBytes=new Uint8Array(await afterFirstCompiled.arrayBuffer());
  assert.equal(new TextDecoder().decode(afterFirstCompiledBytes.subarray(0,5)),"%PDF-");
  current=await meta.get("paymentSheets",sheetId);
  assert.deepEqual(current.compiledAuthorisedSignerIds,[firstId]);
  assert.equal(await sha256Hex(afterFirstCompiledBytes),current.compiledSheetHash);
  
 main
 const secondId=await signRow({index:1,user:"two-uid",email:"two@example.org"});
 const currentAuthoriserNotice=mail.filter(item=>item.kind==="payment-sheet-signed-row-authoriser-notice").at(-1);
 assert.ok(currentAuthoriserNotice,"the replacement authoriser is notified immediately when another payee signs");
 assert.equal(currentAuthoriserNotice.email,"delegate@example.org");
 assert.equal(new URL(currentAuthoriserNotice.link).searchParams.get("emailSignToken"),"irpa-payment-authoriser."+sheetId);
 assert.deepEqual(Object.keys(currentAuthoriserNotice).sort(),["email","kind","link"]);
 current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.signers.map(row=>row.status),["AUTHORISED","SIGNED"]);
 assert.equal(current.status,"AWAITING_AUTHORISATION");
 const refreshedRows=await call("/api/payment-sheets/authorisation-tasks",{user:"delegate-uid"});
 assert.equal(refreshedRows.status,200,"the signed-in selected authoriser can refresh newly signed rows");
 const refreshedTasks=(await refreshedRows.json()).tasks.find(task=>task.id===sheetId);
 assert.deepEqual(refreshedTasks.rows.map(row=>row.signerId),[secondId]);

 const beforeSecondDecision=await call("/api/payment-sheets/"+sheetId+"/compiled.pdf");
 assert.equal(beforeSecondDecision.status,200);
 const beforeSecondDecisionBytes=new Uint8Array(await beforeSecondDecision.arrayBuffer());
 assert.equal(new TextDecoder().decode(beforeSecondDecisionBytes.subarray(0,5)),"%PDF-");
 current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.compiledAuthorisedSignerIds,[firstId],"signed but not yet authorised rows must not enter the compiled output");
 assert.equal(await sha256Hex(beforeSecondDecisionBytes),current.compiledSheetHash);

 const missingReason=await call("/api/payment-sheets/"+sheetId+"/authorisation",{
  method:"POST",user:"delegate-uid",body:{decisions:[{signerId:secondId,decision:"REJECTED",reason:"  "}],signature:{type:"drawn",value:DRAWN_SIGNATURE}}

 });
 assert.equal(missingReason.status,422);
 assert.equal((await missingReason.json()).code,"PAYMENT_SHEET_REJECTION_REASON_REQUIRED");
 const rejected=await call("/api/payment-sheets/"+sheetId+"/authorisation",{
  method:"POST",user:"delegate-uid",body:{decisions:[{signerId:secondId,decision:"REJECTED",reason:"Supporting particulars need correction."}],signature:{type:"drawn",value:DRAWN_SIGNATURE}}

 });
 assert.equal(rejected.status,200);
 current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.signers.map(row=>row.status),["AUTHORISED","REJECTED"]);
 assert.equal(current.status,"PARTIALLY_AUTHORISED");
 assert.equal(current.signers[1].rejectionReason,"Supporting particulars need correction.");
 assert.equal(mail.filter(item=>item.kind==="payment-sheet-implementer-delivery").length,1,"only the authorised row is sent to the named Implementer");
 assert.equal(mail.filter(item=>item.kind==="payment-sheet-finance-delivery").length,1,"only the authorised row is sent to Finance");
 assert.equal(mail.filter(item=>item.kind==="payment-sheet-finance-compiled-delivery").length,1,"Finance receives the final compiled authorised pages after all decisions");
 assert.ok(current.audit.some(event=>event.event==="PAYMENT_SIGNER_AUTHORISED"&&event.signerId===firstId));
 assert.ok(current.audit.some(event=>event.event==="PAYMENT_SIGNER_REJECTED"&&event.signerId===secondId));
 const finalCompiled=await call("/api/payment-sheets/"+sheetId+"/compiled.pdf");
 assert.equal(finalCompiled.status,200);
 const finalCompiledBytes=new Uint8Array(await finalCompiled.arrayBuffer());
 assert.equal(new TextDecoder().decode(finalCompiledBytes.subarray(0,5)),"%PDF-");
 current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.compiledAuthorisedSignerIds,[firstId],"rejected signer rows must remain outside the compiled authorised PDF");
 assert.equal(await sha256Hex(finalCompiledBytes),current.compiledSheetHash);

 const implementerDelivery=await call("/api/payment-sheets/"+sheetId+"/delivery/"+firstId,{user:"implementer-uid"});
 assert.equal(implementerDelivery.status,200,"the verified named Implementer can retrieve the authorised row only");
 assert.equal(new TextDecoder().decode(new Uint8Array(await implementerDelivery.arrayBuffer()).subarray(0,5)),"%PDF-");
 const financeDelivery=await call("/api/payment-sheets/"+sheetId+"/delivery/"+firstId,{user:"finance-uid"});
 assert.equal(financeDelivery.status,200,"the assigned Finance attendant can retrieve the authorised row only");
 const financeCompiled=await call("/api/payment-sheets/"+sheetId+"/finance-compiled.pdf",{user:"finance-uid"});
 assert.equal(financeCompiled.status,200,"Finance receives the final compiled authorised document");
 const paid=await call("/api/payment-sheets/"+sheetId+"/signers/"+firstId+"/paid",{method:"POST",user:"ed-uid",body:{idempotencyKey:"not-a-payment"}});
 assert.equal(paid.status,409);
 assert.equal((await paid.json()).code,"PAYMENT_SHEET_NO_PAYMENT_EXECUTION");
 assert.notEqual((await meta.get("paymentSheets",sheetId)).status,"PAID");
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
 const meta=memoryMeta(),storage=memoryStorage(),tokenSecret="f".repeat(64);
 await meta.create("paymentSheets","PAY-DIRECT-12345678",{
  id:"PAY-DIRECT-12345678",documentType:"PAYMENT_SHEET",requesterUid:"payer-uid",documentOwnerUid:"payer-uid",
  ownerCollectionEmail:"payer@example.org",confidentialityDeclaration:{accepted:true},paymentMethod:"requester_selected_per_payee",audit:[],
  signers:[{signerId:"payee-row",uid:"payee-uid",email:"payee@example.org",status:"PENDING",invitationStatus:"SENT",paymentMethod:"bank_account",particularsMode:"signer",particularsCiphertext:null,particularsVersion:0,emailLinkStatus:"issued",tokenHash:sha256Hex(Buffer.from(tokenSecret)),emailHash:sha256Hex(Buffer.from("payee@example.org")),paymentInvitationExpiresAt:new Date(Date.now()+60*60*1000).toISOString(),emailLinkTokenHistory:[],emailLinkSessions:[]}]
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
 const opened=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/PAY-DIRECT-12345678/signers/payee-row/open",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:"PAY-DIRECT-12345678.payee-row."+tokenSecret})
 }),ctx);
 assert.equal(opened.status,200,"payee bearer token redeems without a Firebase login");
 const sessionToken=(await opened.json()).signer.sessionToken;
 const changeParticulars=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/PAY-DIRECT-12345678/signers/payee-row/particulars",{
  method:"POST",headers:{"content-type":"application/json","X-Payment-Session":sessionToken},body:JSON.stringify({particulars:{paymentMethod:"mobile_money",provider:"Synthetic",mobileNumber:"255700000001",registeredName:"Synthetic Payee"}})
 }),ctx);
 assert.equal(changeParticulars.status,403);
 assert.equal((await changeParticulars.json()).code,"PAYMENT_SHEET_PAYMENT_METHOD_LOCKED");
 const stored=await meta.get("paymentSheets","PAY-DIRECT-12345678");
 assert.equal(stored.signers[0].paymentMethod,"bank_account");
 assert.equal(stored.signers[0].particularsCiphertext,null);
});

test("an undelegated authoriser nomination does not block payee or requester invitations",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),mail=[],secret=Buffer.alloc(32,9).toString("base64url");
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"requester-uid",email:"requester@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetRequester:async()=>({active:true,role:"IT Specialist",sourceCollection:"employees"}),
  resolvePaymentSheetAuthoriserEmail:async email=>email==="alternate@example.org"
   ?{authorised:true,status:"ASSIGNED",uid:"alternate-uid",email,authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"payment-sheet-grant"}
   :{authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_ED_DELEGATION_REQUIRED"},
  paymentSheetEncryptionKey:secret,paymentSheetActualDataGate:async()=>false,
  appUrl:"https://irpa.example.org",
  mailer:{sendPaymentSheetLink:async message=>{mail.push(structuredClone(message));return{accepted:true};}},
  corsHeaders:()=>({})
 };
 const declaration={accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"requester-uid"};
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/structured",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"requester-uid",authoriserEmail:"unknown@example.org",title:"Field allowance",period:"December 2026",ownerCollectionEmail:"requester@example.org",ownerCollectionEmailConfirmation:"requester@example.org",paymentSheetDeclaration:declaration,signers:[{email:"payee@example.org",paymentMethod:"bank_account",dailyAmount:30000,days:2}]})
 }),ctx);
 assert.equal(response.status,201);
 const created=await response.json(),sheetId=created.id;
 assert.ok(sheetId);
 let record=await meta.get("paymentSheets",sheetId);
 assert.equal(record.authoriserStatus,"NOT_FOUND");
 assert.equal(record.authoriserUid,null);
 assert.equal(mail.length,0,"creating the sheet does not send invitations before payer terms are accepted");
 const terms=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+sheetId+"/terms",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({termsVersion:"IRPA-PAYMENT-TERMS-2026-12-v1"})
 }),ctx);
 assert.equal(terms.status,200);
 const send=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+sheetId+"/send",{method:"POST"}),ctx);
 assert.equal(send.status,200);
 const dispatched=await send.json();
 assert.equal(dispatched.status,"INVITATIONS_SENT");
 assert.equal(dispatched.signers.length,1);
 assert.equal(dispatched.signers[0].status,"SENT");
 assert.equal(dispatched.ownerCollectionLinkStatus,"SENT");
 assert.equal(dispatched.authoriserLinkStatus,"NOT_ASSIGNED");
 assert.equal(mail.filter(item=>item.kind==="signer").length,1);
 assert.equal(mail.filter(item=>item.kind==="owner").length,1);
 assert.equal(mail.some(item=>item.kind==="authoriser"),false);
 record=await meta.get("paymentSheets",sheetId);
 assert.equal(record.status,"INVITATIONS_SENT");
 assert.equal(record.signers[0].status,"SENT");
 assert.equal(record.ownerCollectionLinkStatus,"SENT");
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
 assert.equal(response.status,422);
 assert.equal((await response.json()).code,"PAYMENT_SHEET_AUTHORISER_EMAIL_REQUIRED");
 assert.deepEqual(await meta.list("paymentSheets"),[]);
 assert.equal(mail.length,0);
});
