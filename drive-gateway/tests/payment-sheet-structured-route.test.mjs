import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";

const sha256Hex=bytes=>createHash("sha256").update(bytes).digest("hex");
const TEST_SIGNATURE_DATA_URL="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";
async function installRequesterSignatureProfile(meta,uid,email){
 const bytes=Buffer.from(TEST_SIGNATURE_DATA_URL.slice("data:image/png;base64,".length),"base64");
 await meta.create("signatureProfiles",uid,{uid,email,status:"Active",signatureUrl:TEST_SIGNATURE_DATA_URL,signatureSha256:sha256Hex(bytes)});
}
import {handlePaymentSheetRoute} from "../src/paymentSheetRouter.mjs";
import {memoryMeta,memoryStorage} from "../src/adapters.mjs";

test("an unassigned authoriser never blocks payee invitations",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),mail=[],secret=Buffer.alloc(32,8).toString("base64url");
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"ordinary-member",email:"member@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetRequester:async user=>user?.uid==="ordinary-member"?{active:true,role:"Member",sourceCollection:"members",displayName:"Ordinary Member",appointmentTitle:"Member"}:{active:false},
  resolvePaymentSheetAuthoriserEmail:async()=>({authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_ED_DELEGATION_REQUIRED"}),
  corsHeaders:()=>({}),paymentSheetEncryptionKey:secret,paymentSheetActualDataGate:async()=>false,
  appUrl:"https://irpa.example.org",
  mailer:{sendPaymentSheetLink:async message=>{mail.push(message);return{accepted:true};}}
 };
 await installRequesterSignatureProfile(meta,"ordinary-member","member@example.org");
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
 assert.equal(record.authoriserStatus,"NOT_ASSIGNED");
 assert.equal(record.authoriserEmail,"");
 assert.equal(record.authoriserUid,null);
 const terms=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+created.id+"/terms",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({termsVersion:"IRPA-PAYMENT-TERMS-2026-12-v1"})
 }),ctx);
 assert.equal(terms.status,200);
 const sent=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/"+created.id+"/send",{method:"POST"}),ctx);
 assert.equal(sent.status,200,"payee-only invitations are sent without a delegated authoriser");
 assert.equal(mail.filter(item=>item.kind==="signer").length,1);
 assert.equal(mail.filter(item=>item.kind==="owner").length,0,"the requester receives no initial owner invitation");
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
  "finance-uid":{uid:"finance-uid",email:"finance@example.org",emailVerified:true}
 };
 const authority={uid:"ed-uid",authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid:"ed-uid",delegationId:null,displayName:"Synthetic Executive Director",appointmentTitle:"Executive Director"};
 let delegationActive=true;
 let failRequesterNoticeOnce=true;
 let syntheticClock=new Date("2026-12-27T06:00:00.000Z");
 const ctx={

  firestore:meta,
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  authenticate:async request=>{const uid=request.headers.get("x-test-uid");return uid?identities[uid]||null:null;},
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetRequester:async user=>user?.registeredRole?{active:true,role:user.registeredRole,sourceCollection:user.registerSourceCollection||"employees",displayName:"Synthetic Requester",appointmentTitle:user.registeredRole}:{active:false},
  resolvePaymentSheetAuthoriserEmail:async email=>email==="ed@example.org"?{authorised:true,status:"ASSIGNED",uid:"ed-uid",email,authorityRole:"Executive Director",capacity:"OFFICE_HOLDER",edUid:"ed-uid"}:email==="delegate@example.org"?{authorised:true,status:"ASSIGNED",uid:"delegate-uid",email,authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"synthetic-delegation"}:{authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_AUTHORISER_EMAIL_UNREGISTERED"},
  resolvePaymentOversightAuthority:async user=>user?.uid==="ed-uid"?"Executive Director":user?.uid==="dio-uid"?"Director Internal Oversight":null,
  resolvePaymentFinanceAuthority:async user=>user?.uid==="finance-uid",
    resolvePaymentSheetAuthoriser:async user=>user?.uid==="ed-uid"?authority:user?.uid==="delegate-uid"&&delegationActive?{uid:"delegate-uid",authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"synthetic-delegation",displayName:"Synthetic Delegate",appointmentTitle:"Programme Officer"}:null,
  resolvePaymentSheetAuthoriserUid:async uid=>!delegationActive?null:uid==="delegate-uid"?{uid:"delegate-uid",authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"synthetic-delegation"}:uid==="ed-uid"?authority:null,
  resolvePaymentSheetAuthoriserEmail:async email=>String(email||"").toLowerCase()==="ed@example.org"?{authorised:true,email:"ed@example.org",uid:"ed-uid",authorityRole:"Executive Director",edUid:"ed-uid",delegationId:null}:String(email||"").toLowerCase()==="delegate@example.org"?{authorised:true,email:"delegate@example.org",uid:"delegate-uid",authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"synthetic-delegation"}:{authorised:false,email:String(email||"").toLowerCase(),reasonCode:"PAYMENT_SHEET_ED_DELEGATION_REQUIRED"},
  paymentSheetEncryptionKey:secret,
  paymentSheetActualDataGate:async()=>false,
  appUrl:"https://irpa.example.org",
   clock:()=>new Date(syntheticClock),
  mailer:{sendPaymentSheetLink:async message=>{mail.push(structuredClone(message));if(message.kind==="requester-notice"&&failRequesterNoticeOnce){failRequesterNoticeOnce=false;return{accepted:false};}return{accepted:true};}},
  corsHeaders:()=>({})
 };
 const DRAWN_SIGNATURE="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";
 const savedProfileBytes=Buffer.from(DRAWN_SIGNATURE.split(",")[1],"base64");
 await installRequesterSignatureProfile(meta,"requester-uid","requester@example.org");
 await meta.create("signatureProfiles","delegate-uid",{uid:"delegate-uid",email:"delegate@example.org",status:"Active",signatureUrl:DRAWN_SIGNATURE,signatureSha256:sha256Hex(savedProfileBytes)});
 await meta.create("signatureProfiles","ed-uid",{uid:"ed-uid",email:"ed@example.org",status:"Active",signatureUrl:DRAWN_SIGNATURE,signatureSha256:sha256Hex(savedProfileBytes)});
 const call=(path,{method="GET",user="requester-uid",body,sessionToken}={})=>{
  const headers={Accept:"application/json"};if(user!==null)headers["x-test-uid"]=user;
  if(sessionToken)headers["X-Payment-Session"]=sessionToken;
  if(body!==undefined)headers["content-type"]="application/json";
  return handlePaymentSheetRoute(new Request("https://gateway.test"+path,{
   method,headers,body:body===undefined?undefined:JSON.stringify(body)
  }),ctx);
 };
 const assertUnder45Seconds=(stage,startedAt)=>{
  const elapsedMs=performance.now()-startedAt;
  assert.ok(elapsedMs<45_000,stage+" took "+elapsedMs.toFixed(1)+" ms in the synthetic TRIAL Gateway path");
 };
 const paymentSheetDeclaration={
  accepted:true,
  version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",
  text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",
  acceptedAt:"2026-12-27T06:00:00.000Z",
  actorUid:"requester-uid"
 };
 const createStartedAt=performance.now();
 const created=await call("/api/payment-sheets/structured",{method:"POST",body:{
  documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"requester-uid",authoriserEmail:"delegate@example.org",
  title:"Field allowance",period:"December 2026",
  ownerCollectionEmail:"requester@example.org",ownerCollectionEmailConfirmation:"requester@example.org",
  paymentSheetDeclaration,
  signers:[
   {email:"one@example.org",paymentMethod:"bank_account",dailyAmountMinorUnits:3000000,days:3},
   {email:"two@example.org",paymentMethod:"bank_account",dailyAmountMinorUnits:5000000,days:2}
  ]
 }});
 assert.equal(created.status,201);
 assertUnder45Seconds("structured Payment Sheet link creation",createStartedAt);
 const createdData=await created.json(),sheetId=createdData.id;
 assert.equal(createdData.signers.length,2);
 assert.equal(createdData.authoriserStatus,"NOT_ASSIGNED");
 assert.equal(createdData.authoriserEmail,"");
 const initialRecord=await meta.get("paymentSheets",sheetId);
 assert.equal(initialRecord.paymentSheetDeclaration.accepted,true);
 assert.equal(initialRecord.requesterRole,"IT Specialist","the active Employee Register role is carried into the payment-sheet record");
 assert.equal(initialRecord.requesterRegisterCollection,"employees");
 assert.equal(initialRecord.authoriserStatus,"NOT_ASSIGNED","authoriser selection is deferred until the signed payee record returns");
 assert.equal(initialRecord.authoriserEmail,"");
 assert.equal(initialRecord.authoriserUid,null);
 const terms=await call("/api/payment-sheets/"+sheetId+"/terms",{method:"POST",body:{termsVersion:"IRPA-PAYMENT-TERMS-2026-12-v1"}});
 assert.equal(terms.status,200);
 const dispatchStartedAt=performance.now();
 const sent=await call("/api/payment-sheets/"+sheetId+"/send",{method:"POST"});
 assert.equal(sent.status,200);
 assertUnder45Seconds("parallel payee invitation dispatch",dispatchStartedAt);
 assert.equal(mail.filter(item=>item.kind==="signer").length,2);
 assert.deepEqual(mail.map(item=>item.email).sort(),["one@example.org","two@example.org"],"initial invitations go only to the two payees; requester is not a recipient");
 assert.ok(mail.every(item=>item.kind==="signer"),"initial dispatch contains payee signing invitations only");
 assert.equal(mail.filter(item=>item.kind==="owner").length,0,"the requester receives no initial owner invitation");
 assert.equal(mail.filter(item=>item.kind==="authoriser").length,0,"payee dispatch must not send an authoriser link");
 const dispatchedRecord=await meta.get("paymentSheets",sheetId),issuedSecrets=[];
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
 assert.equal(new Set(issuedSecrets).size,2,"payee invitations use independent random secrets; authoriser identity is authenticated separately");
 for(const secret of issuedSecrets)assert.equal(JSON.stringify(dispatchedRecord).includes(secret),false,"raw bearer secrets are never persisted");
 const firstRowId=createdData.signers[0].signerId,secondRowId=createdData.signers[1].signerId;
 const firstOldLink=new URL(mail.find(item=>item.kind==="signer"&&item.email==="one@example.org").link);
 const firstOldToken=firstOldLink.searchParams.get("emailSignToken").slice("irpa-payment-signer.".length);
 const replacedFirst=await call("/api/payment-sheets/"+sheetId+"/signers/"+firstRowId+"/invitation/replace",{method:"POST"});
 assert.equal(replacedFirst.status,200,"the authenticated requester can replace a payee bearer invitation");
 const firstOldOpen=await call("/api/payment-sheets/"+sheetId+"/signers/"+firstRowId+"/open",{method:"POST",body:{token:firstOldToken}});
 assert.equal(firstOldOpen.status,401,"the previous payee token is invalid immediately after replacement");
 const secondOldLink=new URL(mail.find(item=>item.kind==="signer"&&item.email==="two@example.org").link);
 const secondOldToken=secondOldLink.searchParams.get("emailSignToken").slice("irpa-payment-signer.".length);
 const signerLink=firstOldLink;
 assert.ok(String(signerLink.searchParams.get("emailSignToken")||"").startsWith("irpa-payment-signer."),"payee invitations reuse the existing email-signature route with the payment signer prefix");
 assert.equal(signerLink.searchParams.has("paymentSignerToken"),false,"payee invitations do not add a second direct route");
 const crossRow=await call("/api/payment-sheets/"+sheetId+"/signers/"+createdData.signers[0].signerId+"/open",{method:"POST",body:{token:secondOldToken}});
 assert.equal(crossRow.status,403,"a signer cannot open another payee's row, even with that row's invitation token");
 const revokedSecond=await call("/api/payment-sheets/"+sheetId+"/signers/"+secondRowId+"/invitation/revoke",{method:"POST"});
 assert.equal(revokedSecond.status,200,"the authenticated requester can revoke an unsigned payee invitation");
 const revokedOpen=await call("/api/payment-sheets/"+sheetId+"/signers/"+secondRowId+"/open",{method:"POST",body:{token:secondOldToken}});
 assert.equal(revokedOpen.status,403,"a revoked payee token cannot open its row");
 const replacedSecond=await call("/api/payment-sheets/"+sheetId+"/signers/"+secondRowId+"/invitation/replace",{method:"POST"});
 assert.equal(replacedSecond.status,200,"a revoked invitation can be replaced without changing the payee row");

  assert.equal(mail.some(item=>item.kind==="owner"),false,"no requester collection invitation is sent with initial payee invitations");
 const earlyAssignment=await call("/api/payment-sheets/"+sheetId+"/authoriser",{method:"POST",body:{email:"ed@example.org"}});
 assert.equal(earlyAssignment.status,200,"the requester may nominate the current ED before any payee signs");
 assert.equal((await earlyAssignment.json()).authoriserAssigned,true,"nomination records authority but sends no link");
 assert.equal(mail.filter(item=>item.kind==="authoriser").length,0,"pre-signature nomination does not notify the authoriser");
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
  const signingFlowStartedAt=performance.now();
  const openStartedAt=performance.now();
  const opened=await call("/api/payment-sheets/"+sheetId+"/signers/"+row.signerId+"/open",{method:"POST",body:{token}});
  assert.equal(opened.status,200);
  assertUnder45Seconds("payee invitation link opening",openStartedAt);
  const openedData=await opened.json();
  assert.equal(openedData.signer.sessionExpiresAt,null,"a redeemed payee session remains active until submission or revocation");
  const copyStartedAt=performance.now();
  const privateCopy=await call("/api/payment-sheets/"+sheetId+"/signers/"+row.signerId+"/copy.pdf",{method:"GET",user:null,sessionToken:openedData.signer.sessionToken});
  assert.equal(privateCopy.status,200);
  assertUnder45Seconds("private signer-copy retrieval",copyStartedAt);
  const initialClock=syntheticClock;
  syntheticClock=new Date(syntheticClock.getTime()+2*60*60*1000);
  const particularsStartedAt=performance.now();
  const particulars=await call("/api/payment-sheets/"+sheetId+"/signers/"+row.signerId+"/particulars",{
   method:"POST",sessionToken:openedData.signer.sessionToken,body:{particulars:{paymentMethod:"bank_account",bankName:"Example Bank",accountName:"Verified Account Holder",accountNumber:"1234567890"}}
  });
  assert.equal(particulars.status,200);
  assertUnder45Seconds("encrypted payment-particulars save",particularsStartedAt);
  const particularData=await particulars.json();
  const expectedRequesterNoticeStatus=failRequesterNoticeOnce?"FAILED":"SENT";
  const signStartedAt=performance.now();
  const signed=await call("/api/payment-sheets/"+sheetId+"/signers/"+row.signerId+"/sign",{
   method:"POST",user:null,body:{sessionToken:openedData.signer.sessionToken,signature:{type:"typed",value:"Verified Signer "+(index+1)},consent:true,confirmParticulars:true,particularsVersion:particularData.particularsVersion}
  });
  assert.equal(signed.status,200);
  assertUnder45Seconds("signed PDF creation and submission",signStartedAt);
  assert.equal((await signed.json()).status,"SIGNED");
  const postSubmitCopy=await call("/api/payment-sheets/"+sheetId+"/signers/"+row.signerId+"/copy.pdf",{method:"GET",user:null,sessionToken:openedData.signer.sessionToken});
  assert.equal(postSubmitCopy.status,403,"the payee session cannot retrieve its signer copy after submission");
  const postSubmitParticulars=await call("/api/payment-sheets/"+sheetId+"/signers/"+row.signerId+"/particulars",{
   method:"POST",user:null,sessionToken:openedData.signer.sessionToken,body:{particulars:{paymentMethod:"bank_account",bankName:"Example Bank",accountName:"Verified Account Holder",accountNumber:"1234567890"}}
  });
  assert.equal(postSubmitParticulars.status,403,"the payee session cannot save further particulars after submission");
  const signedRecord=await meta.get("paymentSheets",sheetId);
  assert.equal(signedRecord.signers.find(item=>item.signerId===row.signerId)?.sessionTokenStatus,"used");
  assert.equal(signedRecord.signers.find(item=>item.signerId===row.signerId)?.sessionTokenHash,null);
  assertUnder45Seconds("complete payee link-to-submission process",signingFlowStartedAt);
  syntheticClock=initialClock;
  const persistedNotice=signedRecord.signers.find(item=>item.signerId===row.signerId)?.requesterNotice;
  assert.equal(persistedNotice?.status,expectedRequesterNoticeStatus,"the SMTP result is retained against the signed payee row without undoing the signature");
  assert.equal(persistedNotice?.attempts,1);
  const requesterNotice=mail.filter(item=>item.kind==="requester-notice"&&item.email==="requester@example.org").at(-1);
  assert.ok(requesterNotice,"payee signing notifies the requester");
  const requesterUrl=new URL(requesterNotice.link);
  assert.equal(requesterUrl.searchParams.get("portal"),"Signature Platform");
  assert.equal(requesterUrl.searchParams.get("paymentRequesterSheet"),sheetId,"the signed row returns to the requester register, not the payee or owner page");
  assert.equal(requesterUrl.searchParams.has("emailSignToken"),false,"requester navigation is a portal route, never a bearer credential");
  return row.signerId;
 };
 delegationActive=false;
 const firstId=await signRow({index:0,user:"requester-uid",email:"one@example.org"});
 const firstSignedRecord=await meta.get("paymentSheets",sheetId);
 assert.equal(firstSignedRecord.signers.find(row=>row.signerId===firstId)?.requesterNotice?.status,"FAILED","failed SMTP acceptance is retained after the payee signature is committed");
 const financeBeforeAuthorisation=await call("/api/payment-sheets/finance-tasks",{user:"finance-uid"});
 assert.equal(financeBeforeAuthorisation.status,200);
 assert.equal((await financeBeforeAuthorisation.json()).tasks.some(task=>task.id===sheetId),false,"Finance receives no Payment Sheet before requester submission and authorisation");

 const returnedTasks=await call("/api/payment-sheets/requester-tasks");
 const returnedData=await returnedTasks.json();
 assert.equal(returnedData.tasks.length,1,"the requester can find the signed row even though its return email failed");
 assert.equal(returnedData.tasks[0].rows.find(row=>row.signerId===firstId)?.canRetryRequesterNotice,true);
 const returnedRetry=await call("/api/payment-sheets/"+sheetId+"/requester-notices/"+firstId+"/retry",{method:"POST"});
 assert.equal(returnedRetry.status,200,"the authenticated requester can recover the failed return email");
 assert.equal((await meta.get("paymentSheets",sheetId)).signers.find(row=>row.signerId===firstId)?.requesterNotice?.status,"SENT");
 assert.equal(mail.filter(item=>item.kind==="payment-sheet-signed-row-authoriser-notice").length,0,"a revoked delegate does not receive a stale signed-row notice");
 current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.signers.map(row=>row.status),["SIGNED","SENT"]);
 assert.equal(current.status,"IN_PROGRESS","a partially signed structured sheet remains in progress");
 assert.equal(current.authoriserStatus,"ASSIGNED","the authoriser may be nominated before payee signing");
 assert.equal(current.authoriserUid,"ed-uid");

 const requesterRegister=await call("/api/payment-sheets/"+sheetId+"/manage");
 assert.equal(requesterRegister.status,200);
 assert.equal((await requesterRegister.json()).canReassignAuthoriser,false,"the current ED is already assigned before payee signatures complete");
 const rejectedNomination=await call("/api/payment-sheets/"+sheetId+"/authoriser",{method:"POST",body:{email:"unknown@example.org",reason:"Try unregistered address"}});
 assert.equal(rejectedNomination.status,422,"an email not mapped to a current ED or active ED delegate cannot be selected");
 current=await meta.get("paymentSheets",sheetId);
 assert.equal(current.authoriserStatus,"ASSIGNED","an invalid replacement must preserve the current ED assignment");
 assert.equal(current.authoriserUid,"ed-uid");
 assert.deepEqual(current.authoriserBlockedEmails||[],[],"do not persist email-only nominations or blocked-email state");
 const revokeCurrentEd=await call("/api/payment-sheets/"+sheetId+"/authoriser/revoke",{method:"POST"});
 assert.equal(revokeCurrentEd.status,200,"the requester may revoke an assigned but not-yet-sent authoriser before any row decision");
 current=await meta.get("paymentSheets",sheetId);
 assert.equal(current.authoriserUid,null,"revocation clears the previous ED assignment before a delegate is selected");
 const returnedToRequester=await call("/api/payment-sheets/"+sheetId+"/collection",{user:"requester-uid"});
 assert.equal(returnedToRequester.status,200);
 const collectionData=await returnedToRequester.json();
 assert.equal(collectionData.authoriserStatus,"ASSIGNED");
 assert.equal(collectionData.rows.find(row=>row.signerId===firstId).status,"SIGNED","the signed payee row returns to the requester without being reset");
 delegationActive=true;
 const assigned=await call("/api/payment-sheets/"+sheetId+"/authoriser",{method:"POST",body:{email:"delegate@example.org",reason:"Current ED delegation confirmed for this signed Payment Sheet."}});
 assert.equal(assigned.status,200);
 assert.equal((await assigned.json()).authoriserAssigned,true);
 current=await meta.get("paymentSheets",sheetId);
 assert.equal(current.authoriserEmail,"delegate@example.org");
 assert.equal(current.authoriserUid,"delegate-uid");
 assert.equal(current.authoriserAuthorityRole,"ED Delegate");
 assert.equal(current.authoriserLinkDeliveryStatus,"NOT_SENT","selection does not send automatically");
 assert.equal(mail.filter(item=>item.kind==="authoriser").length,0);
 const beforeSendTasks=await call("/api/payment-sheets/authorisation-tasks",{user:"delegate-uid"});assert.deepEqual((await beforeSendTasks.json()).tasks,[],"an assigned but unsent authoriser has no dashboard item");
 const beforeSendOpen=await call("/api/payment-sheets/"+sheetId+"/authoriser/open",{user:"delegate-uid"});assert.equal(beforeSendOpen.status,403,"a direct URL cannot bypass the requester send action");
 const noReviewSend=await call("/api/payment-sheets/"+sheetId+"/authoriser/send",{method:"POST",body:{signerIds:[firstId]}});
 assert.equal(noReviewSend.status,428,"the Gateway requires the requester declaration before dispatch");
 assert.equal((await noReviewSend.json()).code,"PAYMENT_SHEET_REQUESTER_CHECK_REQUIRED");
 assert.equal(mail.filter(item=>item.kind==="authoriser").length,0,"a request without review evidence sends no authoriser email");
 const explicitSend=await call("/api/payment-sheets/"+sheetId+"/authoriser/send",{method:"POST",body:{signerIds:[firstId],requesterDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-REQUESTER-CHECK-1.0",text:"I confirm that I have reviewed the returned signed Payment Sheet and checked the payee name, payment particulars, signature and date against the prepared pane before requesting authorisation."},checkedBy:"Synthetic Requester — IT Specialist"}});
 assert.equal(explicitSend.status,200);
 assert.equal((await explicitSend.json()).authoriserLinkDeliveryStatus,"SENT");
 assert.equal(mail.filter(item=>item.kind==="authoriser").length,1,"only the explicit SEND FOR AUTHORIZATION action sends the link");
 const authoriserLink=new URL(mail.find(item=>item.kind==="authoriser").link);
 assert.equal(authoriserLink.searchParams.get("emailSignToken"),"irpa-payment-authoriser."+sheetId);
 assert.equal(authoriserLink.searchParams.get("emailSignToken").split(".").length,2,"the link identifies the document but is not a bearer credential");
 const assignedRegister=await call("/api/payment-sheets/"+sheetId+"/manage");
 assert.equal((await assignedRegister.json()).canReassignAuthoriser,false,"a valid authoriser removes the reassignment prompt");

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
  const requesterDecisionNotice=mail.filter(item=>item.kind==="requester-authorisation-notice"&&item.email==="requester@example.org").at(-1);
  assert.ok(requesterDecisionNotice,"authoriser decision notifies the requester");
  const requesterDecisionUrl=new URL(requesterDecisionNotice.link);
  assert.equal(requesterDecisionUrl.searchParams.get("portal"),"Signature Platform");
  assert.equal(requesterDecisionUrl.searchParams.get("paymentRequesterSheet"),sheetId);
  assert.equal(requesterDecisionUrl.searchParams.has("emailSignToken"),false);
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

  const financeQueueResponse=await call("/api/payment-sheets/finance-tasks",{user:"finance-uid"});
  assert.equal(financeQueueResponse.status,200,"the registered Finance account can open its authorised Payment Sheet box");
  const financeQueueData=await financeQueueResponse.json();
  const financeQueueEntry=financeQueueData.tasks.find(task=>task.id===sheetId);
  assert.ok(financeQueueEntry,"the authorised sheet is visible in Finance's AUTHORIZED_PAYMENT_SHEETS queue");
  assert.equal(financeQueueEntry.destinationOffice,"Finance");
  assert.equal(financeQueueEntry.destinationQueue,"AUTHORISED_PAYMENT_SHEETS");
  assert.equal(financeQueueEntry.authorisedRows,1);
  assert.equal(financeQueueEntry.readyRows,1);
  assert.equal(financeQueueEntry.financeHandoffStatus,"READY_FOR_PAYMENT","the archived, hash-verified bank-transfer row reaches Finance ready status");
  
 const secondId=await signRow({index:1,user:"two-uid",email:"two@example.org"});
 assert.equal(mail.filter(item=>item.kind==="payment-sheet-signed-row-authoriser-notice").length,0,"later payee signatures do not trigger automatic authoriser notices");
 assert.equal(mail.filter(item=>item.kind==="authoriser").length,1,"the requester-selected authoriser receives only the explicitly sent link");
 current=await meta.get("paymentSheets",sheetId);
 assert.deepEqual(current.signers.map(row=>row.status),["AUTHORISED","SIGNED"]);
 assert.equal(current.status,"AWAITING_AUTHORISATION");
 const refreshedRows=await call("/api/payment-sheets/authorisation-tasks",{user:"delegate-uid"});
 assert.equal(refreshedRows.status,200,"the selected authoriser can refresh only the currently sent-row set");
 const beforeSecondSend=(await refreshedRows.json()).tasks.find(task=>task.id===sheetId);
 assert.deepEqual(beforeSecondSend.rows.map(row=>row.signerId),[firstId],"the later payee signature remains hidden until the requester selects and sends it");
 assert.equal(beforeSecondSend.rows[0].canDecide,false,"the already authorised row is read-only");
 const unsubmittedDecision=await call("/api/payment-sheets/"+sheetId+"/authorisation",{method:"POST",user:"delegate-uid",body:{decisions:[{signerId:secondId,decision:"AUTHORISED"}],signature:{type:"drawn",value:DRAWN_SIGNATURE}}});
 assert.equal(unsubmittedDecision.status,403,"a direct request cannot decide a signed row that was not sent");
 assert.equal((await unsubmittedDecision.json()).code,"PAYMENT_SHEET_ROW_NOT_SENT_FOR_AUTHORISATION");
 const secondSend=await call("/api/payment-sheets/"+sheetId+"/authoriser/send",{method:"POST",body:{signerIds:[secondId],requesterDeclaration:{accepted:true,version:"IRPA-PAYMENT-SHEET-REQUESTER-CHECK-1.0",text:"I confirm that I have reviewed the returned signed Payment Sheet and checked the payee name, payment particulars, signature and date against the prepared pane before requesting authorisation."},checkedBy:"Synthetic Requester — IT Specialist"}});
 assert.equal(secondSend.status,200,"the requester can explicitly add the newly signed row to the authoriser route");
 const afterSecondSend=await call("/api/payment-sheets/authorisation-tasks",{user:"delegate-uid"});
 const refreshedTasks=(await afterSecondSend.json()).tasks.find(task=>task.id===sheetId);
 assert.deepEqual(refreshedTasks.rows.map(row=>row.signerId),[firstId,secondId]);
 assert.equal(refreshedTasks.rows.find(row=>row.signerId===secondId).canDecide,true);
 const directNextRow=await call("/api/payment-sheets/"+sheetId+"/authoriser/open",{user:"delegate-uid"});
 assert.deepEqual((await directNextRow.json()).task.rows.map(row=>row.signerId),[secondId],"direct authoriser open returns only outstanding sent signed rows");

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
 assert.ok(current.audit.some(event=>event.event==="PAYMENT_SIGNER_AUTHORISED"&&event.signerId===firstId));
 assert.ok(current.audit.some(event=>event.event==="PAYMENT_SIGNER_REJECTED"&&event.signerId===secondId));
 const returnedInboxAfterDecision=await call("/api/payment-sheets/requester-tasks");
 assert.equal(returnedInboxAfterDecision.status,200);
 const returnedTaskAfterDecision=(await returnedInboxAfterDecision.json()).tasks.find(task=>task.id===sheetId);
 assert.ok(returnedTaskAfterDecision,"the same requester inbox keeps the sheet after the authoriser rejects one payee row");
 assert.equal(returnedTaskAfterDecision.rows.find(row=>row.signerId===secondId)?.status,"REJECTED");
 assert.equal(returnedTaskAfterDecision.rows.find(row=>row.signerId===secondId)?.requesterNoticeStatus,"SENT");
 const rejectedRowInRequesterRegister=await call("/api/payment-sheets/"+sheetId+"/collection",{user:"requester-uid"});
 assert.equal(rejectedRowInRequesterRegister.status,200);
 const requesterAfterRejectionData=await rejectedRowInRequesterRegister.json();
 assert.equal(requesterAfterRejectionData.rows.find(row=>row.signerId===secondId)?.status,"REJECTED");
 assert.equal(requesterAfterRejectionData.rows.find(row=>row.signerId===secondId)?.rejectionReason,"Supporting particulars need correction.");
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
  resolvePaymentSheetRequester:async()=>({active:true,role:"IT Specialist",sourceCollection:"employees",displayName:"Synthetic Requester",appointmentTitle:"IT Specialist"}),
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
  signers:[{signerId:"payee-row",uid:"payee-uid",email:"payee@example.org",status:"PENDING",invitationStatus:"SENT",paymentMethod:"bank_account",particularsMode:"signer",particularsCiphertext:null,particularsVersion:0,emailLinkStatus:"issued",tokenHash:sha256Hex(Buffer.from(tokenSecret)),emailHash:sha256Hex(Buffer.from("payee@example.org")),emailLinkTokenHistory:[],emailLinkSessions:[]}]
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
  resolvePaymentSheetRequester:async()=>({active:true,role:"IT Specialist",sourceCollection:"employees",displayName:"Synthetic Requester",appointmentTitle:"IT Specialist"}),
  resolvePaymentSheetAuthoriserEmail:async email=>email==="alternate@example.org"
   ?{authorised:true,status:"ASSIGNED",uid:"alternate-uid",email,authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"ed-uid",delegationId:"payment-sheet-grant"}
   :{authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_ED_DELEGATION_REQUIRED"},
  paymentSheetEncryptionKey:secret,paymentSheetActualDataGate:async()=>false,
  appUrl:"https://irpa.example.org",
  mailer:{sendPaymentSheetLink:async message=>{mail.push(structuredClone(message));return{accepted:true};}},
  corsHeaders:()=>({})
 };
 await installRequesterSignatureProfile(meta,"requester-uid","requester@example.org");
 const declaration={accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"requester-uid"};
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/structured",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"requester-uid",authoriserEmail:"unknown@example.org",title:"Field allowance",period:"December 2026",ownerCollectionEmail:"requester@example.org",ownerCollectionEmailConfirmation:"requester@example.org",paymentSheetDeclaration:declaration,signers:[{email:"payee@example.org",paymentMethod:"bank_account",dailyAmount:30000,days:2}]})
 }),ctx);
 assert.equal(response.status,201);
 const created=await response.json(),sheetId=created.id;
 assert.ok(sheetId);
 let record=await meta.get("paymentSheets",sheetId);
 assert.equal(record.authoriserStatus,"NOT_ASSIGNED");
 assert.equal(record.authoriserUid,null);
 assert.equal(record.authoriserEmail,"");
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
 assert.equal(dispatched.ownerCollectionLinkStatus,"NOT_SENT");
 assert.equal(dispatched.authoriserLinkStatus,"NOT_ASSIGNED");
 assert.equal(mail.filter(item=>item.kind==="signer").length,1);
 assert.equal(mail.filter(item=>item.kind==="owner").length,0,"the requester receives no initial owner invitation");
 assert.equal(mail.some(item=>item.kind==="authoriser"),false);
 record=await meta.get("paymentSheets",sheetId);
 assert.equal(record.status,"INVITATIONS_SENT");
 assert.equal(record.signers[0].status,"SENT");
 assert.equal(record.ownerCollectionLinkStatus,"NOT_SENT");
});
test("a Payment Sheet can be created without preselecting an authoriser",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),mail=[];
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"requester-uid",email:"requester@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetRequester:async()=>({active:true,role:"IT Specialist",sourceCollection:"employees",displayName:"Synthetic Requester",appointmentTitle:"IT Specialist"}),
  resolvePaymentSheetAuthoriserEmail:async()=>({authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_AUTHORISER_EMAIL_INVALID"}),
  paymentSheetActualDataGate:async()=>false,
  mailer:{sendPaymentSheetLink:async message=>{mail.push(message);return{accepted:true};}},
  corsHeaders:()=>({})
 };
 await installRequesterSignatureProfile(meta,"requester-uid","requester@example.org");
 const declaration={accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"requester-uid"};
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/structured",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"requester-uid",title:"Field allowance",period:"December 2026",ownerCollectionEmail:"requester@example.org",ownerCollectionEmailConfirmation:"requester@example.org",paymentSheetDeclaration:declaration,signers:[{email:"payee@example.org",paymentMethod:"bank_account",dailyAmount:30000,days:2}]})
 }),ctx);
 assert.equal(response.status,201);
 const created=await response.json();
 const record=await meta.get("paymentSheets",created.id);
 assert.equal(record.authoriserStatus,"NOT_ASSIGNED");
 assert.equal(record.authoriserUid,null);
 assert.equal(record.authoriserEmail,"");
 assert.deepEqual(await meta.list("paymentSheets").then(rows=>rows.map(row=>row.id)),[created.id]);
 assert.equal(mail.length,0,"no authoriser notification is sent during creation");
});

test("structured Payment Sheet creation fails closed without the requester's active Signature Profile",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),secret=Buffer.alloc(32,10).toString("base64url");
 const ctx={
  firestore:meta,storage,
  authenticate:async()=>({uid:"requester-uid",email:"requester@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  resolvePaymentSheetRequester:async()=>({active:true,role:"IT Specialist",sourceCollection:"employees",displayName:"Synthetic Requester",appointmentTitle:"IT Specialist"}),
  paymentSheetEncryptionKey:secret,paymentSheetActualDataGate:async()=>false,corsHeaders:()=>({})
 };
 const declaration={accepted:true,version:"IRPA-PAYMENT-SHEET-DECLARATION-1.0",text:"I confirm that I am authorised to initiate the selected signing workflow. For Payment Sheets, I understand that each invited payee receives an individual payment sheet prepared by the Gateway for their own particulars and signature.",acceptedAt:"2026-12-27T06:00:00.000Z",actorUid:"requester-uid"};
 const response=await handlePaymentSheetRoute(new Request("https://gateway.test/api/payment-sheets/structured",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({documentType:"PAYMENT_SHEET",dataMode:"TRIAL",requesterUid:"requester-uid",title:"Field allowance",period:"December 2026",ownerCollectionEmail:"requester@example.org",ownerCollectionEmailConfirmation:"requester@example.org",paymentSheetDeclaration:declaration,signers:[{email:"payee@example.org",paymentMethod:"bank_account",dailyAmount:30000,days:2}]})
 }),ctx);
 assert.equal(response.status,403);
 assert.equal((await response.json()).code,"PAYMENT_SHEET_REQUESTER_SIGNATURE_PROFILE_REQUIRED");
 assert.deepEqual(await meta.list("paymentSheets"),[],"no payment sheet is created without verified requester signature evidence");
});


test("signed Payment Sheets stay visible in the authenticated requester inbox and failed return email can be retried",async()=>{
 const meta=memoryMeta(),storage=memoryStorage(),mail=[],secret=Buffer.alloc(32,9).toString("base64url");
 const signedBytes=new TextEncoder().encode("%PDF-1.7 requester signed evidence");
 const stored=await storage.put({path:"payment-sheets/test-sheet/signers/row-one/signed.pdf",bytes:signedBytes,contentType:"application/pdf"});
 const signedHash=sha256Hex(signedBytes);
 await meta.create("paymentSheets","test-sheet-12345678",{
  id:"test-sheet-12345678",documentType:"PAYMENT_SHEET",requesterUid:"requester-1",documentOwnerUid:"requester-1",
  requesterEmail:"requester@example.org",ownerCollectionEmail:"requester@example.org",
  title:"Field allowance",period:"December 2026",status:"IN_PROGRESS",authoriserStatus:"NOT_ASSIGNED",
  requesterAccessExpiresAt:null,audit:[],
  signers:[
   {signerId:"row-one",signerName:"Payee One",status:"SIGNED",confirmed:true,flagged:false,signedAt:"2026-12-31T10:00:00.000Z",signedStorageId:stored.id,signedHash,requesterNotice:{status:"FAILED",attempts:1,lastAttemptAt:"2026-12-31T10:00:01.000Z",lastErrorCode:"SMTP_TEMPORARY_FAILURE"}},
   {signerId:"row-two",signerName:"Payee Two",status:"SENT",confirmed:false,flagged:false}
  ]
 });
 // Simulate a signed sheet created before requesterNotice metadata and retry support existed.
 const legacyStored=await storage.put({path:"payment-sheets/legacy-sheet-12345678/signers/legacy-row/signed.pdf",bytes:signedBytes,contentType:"application/pdf"});
 await meta.create("paymentSheets","legacy-sheet-12345678",{
  id:"legacy-sheet-12345678",documentType:"PAYMENT_SHEET",requesterUid:"requester-1",documentOwnerUid:"requester-1",
  requesterEmail:"requester@example.org",ownerCollectionEmail:"requester@example.org",
  title:"Earlier signed allowance",period:"November 2026",status:"IN_PROGRESS",authoriserStatus:"NOT_ASSIGNED",
  requesterAccessExpiresAt:null,audit:[],
  signers:[{signerId:"legacy-row",signerName:"Earlier Payee",status:"SIGNED",confirmed:true,flagged:false,signedAt:"2026-11-30T10:00:00.000Z",signedStorageId:legacyStored.id,signedHash}]
 });
 let acceptReturnNotice=false;
 const ctx={
  firestore:meta,
  storage:{put:item=>storage.put(item),get:(path,id)=>storage.get(id),delete:(path,id)=>storage.delete(id)},
  paymentSheetEncryptionKey:secret,
  authenticate:async request=>({uid:request.headers.get("x-test-uid")||"requester-1",email:request.headers.get("x-test-email")||"requester@example.org",emailVerified:true}),
  verifyFreshEmail:async user=>user,
  appUrl:"https://irpa.example.org",paymentSheetActualDataGate:async()=>false,corsHeaders:()=>({}),
  mailer:{sendPaymentSheetLink:async message=>{mail.push(structuredClone(message));return{accepted:acceptReturnNotice};}}
 };
 const call=(path,{method="GET",uid="requester-1"}={})=>handlePaymentSheetRoute(new Request("https://gateway.test"+path,{method,headers:{"x-test-uid":uid}}),ctx);
 const inbox=await call("/api/payment-sheets/requester-tasks");
 assert.equal(inbox.status,200);
 const inboxData=await inbox.json();
 assert.equal(inboxData.tasks.length,2,"the inbox shows both a failed-notice sheet and a pre-fix signed sheet");
 const currentTask=inboxData.tasks.find(task=>task.id==="test-sheet-12345678");
 assert.ok(currentTask,"the new-format signed Payment Sheet is discoverable without email");
 assert.equal(currentTask.pendingAuthorisationRows,1);
 assert.equal(currentTask.rows[0].requesterNoticeStatus,"FAILED");
 assert.equal(currentTask.rows[0].canRetryRequesterNotice,true);
 const legacyTask=inboxData.tasks.find(task=>task.id==="legacy-sheet-12345678");
 assert.ok(legacyTask,"a signed sheet created before this repair is discoverable from its original persisted requester identity and signed-row fields");
 assert.equal(legacyTask.rows[0].requesterNoticeStatus,"NOT_RECORDED","older signed rows do not require the new notice metadata field");
 assert.equal(legacyTask.rows[0].canRetryRequesterNotice,true,"the requester can recover its return notice without recreating or changing the signed record");
 const otherInbox=await call("/api/payment-sheets/requester-tasks",{uid:"someone-else"});
 assert.equal((await otherInbox.json()).tasks.length,0,"requester inbox results are scoped to the authenticated requester UID");
 const retried=await call("/api/payment-sheets/test-sheet-12345678/requester-notices/row-one/retry",{method:"POST",uid:"someone-else"});
 assert.equal(retried.status,403,"another signed-in account cannot resend the requester return email");
 const failedRetry=await call("/api/payment-sheets/test-sheet-12345678/requester-notices/row-one/retry",{method:"POST"});
 assert.equal(failedRetry.status,503,"a failed SMTP attempt is surfaced without discarding the signed row");
 const savedFailure=await meta.get("paymentSheets","test-sheet-12345678");
 assert.equal(savedFailure.signers[0].requesterNotice.status,"FAILED");
 assert.equal(savedFailure.signers[0].requesterNotice.attempts,2);
 acceptReturnNotice=true;
 const ownRetry=await call("/api/payment-sheets/test-sheet-12345678/requester-notices/row-one/retry",{method:"POST"});
 assert.equal(ownRetry.status,200);
 const legacyRetry=await call("/api/payment-sheets/legacy-sheet-12345678/requester-notices/legacy-row/retry",{method:"POST"});
 assert.equal(legacyRetry.status,200,"a pre-fix signed row can be recovered by the authenticated requester without changing its signed evidence");
 const legacySaved=await meta.get("paymentSheets","legacy-sheet-12345678");
 assert.equal(legacySaved.signers[0].requesterNotice.status,"SENT");
 assert.equal(legacySaved.signers[0].requesterNotice.attempts,1);
 assert.equal(mail.length,3);
 assert.equal(mail[0].kind,"requester-notice");
 assert.equal(mail[1].email,"requester@example.org");
 const route=new URL(mail[1].link);
 assert.equal(route.searchParams.get("paymentRequesterSheet"),"test-sheet-12345678");
 const legacyRoute=new URL(mail[2].link);
 assert.equal(legacyRoute.searchParams.get("paymentRequesterSheet"),"legacy-sheet-12345678");
 const saved=await meta.get("paymentSheets","test-sheet-12345678");
 assert.equal(saved.signers[0].requesterNotice.status,"SENT");
 assert.equal(saved.signers[0].requesterNotice.attempts,3);
 assert.ok(saved.audit.some(event=>event.event==="PAYMENT_REQUESTER_NOTIFICATION_RESEND_FAILED"));
 assert.ok(saved.audit.some(event=>event.event==="PAYMENT_REQUESTER_NOTIFICATION_RESENT"));
 const refreshed=await call("/api/payment-sheets/requester-tasks");
 const refreshedTask=(await refreshed.json()).tasks[0];
 assert.equal(refreshedTask.rows[0].requesterNoticeStatus,"SENT");
 assert.equal(refreshedTask.rows[0].canRetryRequesterNotice,false);
});
