import test from "node:test";
import assert from "node:assert/strict";
import {IRPA_DOCUMENT_GOVERNANCE_TIERS,IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES,documentGovernanceTier} from "../../src/documents/irpaDocumentTypes.mjs";
import {assertCashReceiptIssueAllowed,canAccessOfficialDocumentStamp,createDocumentRequest,employeeCanRequest,selectDocumentAuthoriser,assignDocumentRequest,decideDocumentRequest,recordDocumentReminder,recordDocumentEmergencyAppeal,withdrawAndReassignDocumentRequest,assertDocumentIssueAllowed,markDocumentRequestIssued,markDocumentRequestPdfArchived,markDocumentRequestLifecycleProgress,markDocumentRequestFinalArchived,documentGovernanceRequiredForIssue,WITHDRAWAL_DELAY_MS} from "../src/documentGovernance.mjs";
const T=Date.parse("2026-12-01T00:00:00Z");const clock=()=>T;
const requester={uid:"employee-1",role:"Employee"},ed={uid:"ed-1",authorityRole:"Executive Director",active:true,authorised:true,seniorityRank:1},director={uid:"director-2",authorityRole:"Director Livestock",active:true,authorised:true,seniorityRank:2},board={uid:"board-1",authorityRole:"Board Secretary",active:true,authorised:true};
const profile={active:true,documentRequestRights:{PAYMENT_VOUCHER:true,GOODS_SERVICES_RECEIVED_NOTE:true,INVOICE:true,CASH_RECEIPT:true}};
function requested(type="PAYMENT_VOUCHER"){return createDocumentRequest({id:"req-1",type,requester,profile,clock});}
test("single shared tier map classifies every requested type and register",()=>{assert.deepEqual(IRPA_DOCUMENT_GOVERNANCE_TIERS.tier1,["PAYMENT_VOUCHER","PURCHASE_ORDER","EXPENSE_CLAIM_TRAVEL_AUTHORISATION","PETTY_CASH_IMPREST_VOUCHER","PETTY_CASH_VOUCHER","PROCUREMENT_REQUEST"]);assert.equal(documentGovernanceTier("CASH_RECEIPT"),"tier2");assert.deepEqual(IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES,["CASH_RECEIPT"]);assert.equal(documentGovernanceTier("DOCUMENT_REGISTER"),"readOnly");assert.equal(documentGovernanceTier("GOODS_SERVICES_RECEIVED_NOTE"),"tier3");});
test("delegated initiators require approved Tier 1 and Tier 2 requests while global enforcement stays OFF",()=>{
 const off={DOCUMENT_GOVERNANCE_ENFORCED:"false"};
 for(const type of ["PAYMENT_VOUCHER","INVOICE"])assert.equal(documentGovernanceRequiredForIssue(off,type,{allowed:true}),true,type+" initiator must require approval");
 assert.equal(documentGovernanceRequiredForIssue(off,"CASH_RECEIPT",{allowed:true}),false,"Cash Receipt never enters the request/approval workflow");
 assert.equal(documentGovernanceRequiredForIssue({DOCUMENT_GOVERNANCE_ENFORCED:"true"},"CASH_RECEIPT",{allowed:false}),false,"Cash Receipt remains direct issue when global governance is ON");
 assert.equal(documentGovernanceRequiredForIssue(off,"GOODS_SERVICES_RECEIVED_NOTE",{allowed:true}),false);
 assert.equal(documentGovernanceRequiredForIssue(off,"INVOICE",{allowed:false}),false);
 assert.equal(documentGovernanceRequiredForIssue({DOCUMENT_GOVERNANCE_ENFORCED:"true"},"INVOICE",{allowed:false}),true);
});
test("per-employee profile rights control request creation; positions do not grant rights",()=>{assert.equal(employeeCanRequest(profile,"PAYMENT_VOUCHER"),true);assert.equal(employeeCanRequest({active:true},"PAYMENT_VOUCHER"),false);assert.throws(()=>createDocumentRequest({id:"x",type:"PAYMENT_VOUCHER",requester,profile:{active:true},clock}),{code:"DOCUMENT_REQUEST_FORBIDDEN"});});
test("Board Secretary cannot request, assign, approve or appeal",()=>{assert.throws(()=>createDocumentRequest({id:"x",type:"PAYMENT_VOUCHER",requester:board,profile:{active:true,documentRequestRights:{PAYMENT_VOUCHER:true}},clock}),{status:403});});
test("ED requester is routed to the most senior available director other than the requester",()=>{const director1={uid:"director-1",authorityRole:"Director Internal Oversight",active:true,authorised:true,seniorityRank:1};const director3={uid:"director-3",authorityRole:"Director Finance",active:true,authorised:true,seniorityRank:3};assert.equal(selectDocumentAuthoriser({requester:{uid:"ed-1",authorityRole:"Executive Director"},candidates:[ed,director3,director1,director]}).uid,"director-1");});
test("unranked available directors remain eligible and deterministic",()=>{const first={uid:"z-director",authorityRole:"Director Internal Oversight",active:true,authorised:true};const second={uid:"a-director",authorityRole:"Director Finance & Administration",active:true,authorised:true};assert.equal(selectDocumentAuthoriser({requester:{uid:"ed-1",authorityRole:"Executive Director"},candidates:[first,second]}).uid,"a-director");});
test("self-approval is blocked and rejection requires a reason",()=>{let r=assignDocumentRequest(requested(),{actor:requester,assignee:ed,clock});assert.throws(()=>decideDocumentRequest(r,{actor:requester,decision:"APPROVED",clock}),{code:"DOCUMENT_TASK_FORBIDDEN"});assert.throws(()=>decideDocumentRequest(r,{actor:ed,decision:"REJECTED",clock}),/reason is required/);assert.equal(decideDocumentRequest(r,{actor:ed,decision:"REJECTED",reason:"Insufficient evidence",clock}).status,"REJECTED");});
test("reminder and emergency appeal are separately audited and preserve original assignee",()=>{let r=assignDocumentRequest(requested(),{actor:requester,assignee:ed,clock});r=recordDocumentReminder(r,{actor:requester,clock});r=recordDocumentEmergencyAppeal(r,{actor:requester,authority:director,reason:"Urgent statutory deadline",clock});assert.deepEqual(r.audit.slice(-2).map(x=>x.action),["REMINDER_SENT","EMERGENCY_APPEAL"]);assert.equal(r.assigneeUid,"ed-1");assert.equal(r.appeals[0].originalAssigneeUid,"ed-1");});
test("withdrawal is blocked before 14 days and preserves withdrawn assignment on expiry",()=>{let r=assignDocumentRequest(requested(),{actor:requester,assignee:ed,clock});assert.throws(()=>withdrawAndReassignDocumentRequest(r,{actor:requester,nextAssignee:director,clock:()=>T+WITHDRAWAL_DELAY_MS-1}),{code:"WITHDRAWAL_TOO_EARLY"});r=withdrawAndReassignDocumentRequest(r,{actor:requester,nextAssignee:director,clock:()=>T+WITHDRAWAL_DELAY_MS});assert.equal(r.assignments[0].status,"WITHDRAWN_NO_RESPONSE");assert.equal(r.assignments[1].assigneeUid,"director-2");});
test("Tier 1/2 require approved request; Tier 3 direct issue; register is forbidden",()=>{assert.throws(()=>assertDocumentIssueAllowed("PAYMENT_VOUCHER",null),{code:"DOCUMENT_REQUEST_APPROVAL_REQUIRED"});assert.equal(assertDocumentIssueAllowed("GOODS_SERVICES_RECEIVED_NOTE",null),true);assert.throws(()=>assertDocumentIssueAllowed("DOCUMENT_REGISTER",null),{code:"DOCUMENT_REGISTER_NOT_ISSUABLE"});let r=assignDocumentRequest(requested(),{actor:requester,assignee:ed,clock});r=decideDocumentRequest(r,{actor:ed,decision:"APPROVED",clock});assert.equal(assertDocumentIssueAllowed("PAYMENT_VOUCHER",r),true);r=markDocumentRequestIssued(r,{actor:ed,documentId:"doc-1",reference:"IRPA-PV-2026-000001",clock});assert.equal(r.status,"ISSUED");});

test("INVOICE is requestable and requires an approved Tier 2 request before issue",()=>{
 assert.equal(employeeCanRequest(profile,"INVOICE"),true);
 assert.throws(()=>assertDocumentIssueAllowed("INVOICE",null),{code:"DOCUMENT_REQUEST_APPROVAL_REQUIRED"});
 let r=assignDocumentRequest(requested("INVOICE"),{actor:requester,assignee:ed,clock});
 r=decideDocumentRequest(r,{actor:ed,decision:"APPROVED",clock});
 assert.equal(assertDocumentIssueAllowed("INVOICE",r),true);
});
test("Cash Receipt is direct issue only for the three authorised directors and never requestable",()=>{
  assert.equal(employeeCanRequest(profile,"CASH_RECEIPT"),false);
  assert.throws(()=>createDocumentRequest({id:"cash-1",type:"CASH_RECEIPT",requester,profile,clock}),{code:"DOCUMENT_REQUEST_FORBIDDEN"});
  assert.equal(assertDocumentIssueAllowed("CASH_RECEIPT",null),true);
  const roles=["Executive Director","Director of Internal Oversight","Director Finance & Administration"];
  for(const [index,authorityRole] of roles.entries()){
   const actor={uid:"cash-issuer-"+index,authorityRole,active:true};
   assert.throws(()=>assertCashReceiptIssueAllowed({actor}),{code:"CASH_RECEIPT_DIRECTOR_SIGNATURE_REQUIRED"},authorityRole+" requires its own verified signature");
   assert.equal(assertCashReceiptIssueAllowed({actor,signature:{verified:true,signerUid:actor.uid}}),true,authorityRole+" may issue");
  }
  for(const authorityRole of ["Finance Officer","Board Secretary","Director Livestock"]){
   assert.throws(()=>assertCashReceiptIssueAllowed({actor:{uid:"non-issuer",authorityRole,active:true},signature:{verified:true,signerUid:"non-issuer"}}),{code:"CASH_RECEIPT_DIRECTORATE_REQUIRED"});
  }
});
test("official stamp access is limited to Executive Director and Administrative Secretary, not Board Secretary",()=>{
 assert.equal(canAccessOfficialDocumentStamp({uid:"ed-1",authorityRole:"Executive Director"}),true);
 assert.equal(canAccessOfficialDocumentStamp({uid:"as-1",authorityRole:"Administrative Secretary"}),true);
 assert.equal(canAccessOfficialDocumentStamp(board),false);
 assert.equal(canAccessOfficialDocumentStamp({uid:"dio-1",authorityRole:"Director of Internal Oversight"}),false);
});

test("an authoriser cannot assign a request to themselves",()=>{const record=requested();assert.throws(()=>assignDocumentRequest(record,{actor:{...director,canAssign:true},assignee:director,clock}),{code:"INVALID_DOCUMENT_ASSIGNEE"});});

test("assigned officer retains existing role guard while ED may decide any assigned management request",()=>{
 let r=assignDocumentRequest(requested(),{actor:requester,assignee:ed,clock});
 assert.throws(()=>decideDocumentRequest(r,{actor:{uid:"ed-1",authorityRole:"Finance Officer"},decision:"APPROVED",clock}),{code:"DOCUMENT_ASSIGNEE_ROLE_MISMATCH"});
 assert.equal(decideDocumentRequest(r,{actor:ed,decision:"APPROVED",clock}).status,"APPROVED");
 const assignedToDirector=assignDocumentRequest(requested(),{actor:requester,assignee:director,clock});
 assert.equal(decideDocumentRequest(assignedToDirector,{actor:ed,decision:"APPROVED",clock}).status,"APPROVED");
 assert.throws(()=>decideDocumentRequest(assignedToDirector,{actor:{uid:"director-3",authorityRole:"Director Livestock"},decision:"APPROVED",clock}),{code:"DOCUMENT_TASK_FORBIDDEN"});
});

test("approval by a user other than the persisted assignee cannot authorise issue",()=>{
 let r=assignDocumentRequest(requested(),{actor:requester,assignee:ed,clock});
 r=decideDocumentRequest(r,{actor:ed,decision:"APPROVED",clock});
 assert.equal(assertDocumentIssueAllowed("PAYMENT_VOUCHER",r),true);
 assert.throws(()=>assertDocumentIssueAllowed("PAYMENT_VOUCHER",{...r,assigneeUid:"another-officer"}),{code:"DOCUMENT_REQUEST_APPROVAL_REQUIRED"});
});

test("Purchase Order issue approval accepts only Procurement Officer, Finance Officer or Director Internal Oversight",()=>{
 const invalid={type:"PURCHASE_ORDER",status:"APPROVED",requesterUid:"employee-1",assigneeUid:"director-2",assigneeRole:"Director Finance & Administration",decisionByUid:"director-2"};
 assert.throws(()=>assertDocumentIssueAllowed("PURCHASE_ORDER",invalid),{code:"DOCUMENT_REQUEST_APPROVAL_REQUIRED"});
 const valid={...invalid,assigneeUid:"finance-1",assigneeRole:"Finance Officer",decisionByUid:"finance-1"};
 assert.equal(assertDocumentIssueAllowed("PURCHASE_ORDER",valid),true);
});

test("each dispatched authorization request retains owner identity and an auditable current stage",()=>{
 let r=requested();
 assert.equal(r.ownerUid,requester.uid);
 assert.equal(r.progressStage,"REQUEST_SUBMITTED");
 assert.equal(r.progressLabel,"Request dispatched");
 assert.equal(r.archiveStatus,"NOT_ARCHIVED");
 r=assignDocumentRequest(r,{actor:requester,assignee:ed,clock});
 assert.equal(r.progressStage,"AWAITING_AUTHORISATION");
 assert.equal(r.pendingWithUid,ed.uid);
 assert.match(r.pendingWithLabel,/Executive Director/);
 r=decideDocumentRequest(r,{actor:ed,decision:"APPROVED",clock});
 assert.equal(r.progressStage,"AWAITING_DOCUMENT_ISSUE");
 assert.equal(r.pendingWithUid,requester.uid);
 assert.equal(r.audit.map(item=>item.action).join(","),"REQUESTED,ASSIGNED,APPROVED");
});

test("owner request stays pending until its issued PDF is registered in the dedicated archive",()=>{
 let r=assignDocumentRequest(requested(),{actor:requester,assignee:ed,clock});
 r=decideDocumentRequest(r,{actor:ed,decision:"APPROVED",clock});
 r=markDocumentRequestIssued(r,{actor:requester,documentId:"doc-1",reference:"IRPA-PV-2026-000001",clock});
 assert.equal(r.status,"ISSUED");
 assert.equal(r.archiveStatus,"PENDING_PDF_ARCHIVE");
 assert.equal(r.progressStage,"PDF_ARCHIVE_PENDING");
 const document={documentId:"doc-1",ownerUid:requester.uid,issuanceStatus:"ISSUED",fileId:"pdf-1",fileName:"IRPA-PV-2026-000001.pdf",archiveFolderId:"folder-working",archivePath:"Document Lifecycle/01-Working Documents/Finance Documents/Internal/IRPA-DOC-doc-1",sha256:"a".repeat(64),archiveFileWebViewLink:"https://drive.example/pdf-1",pdfAttachedAt:"2026-12-01T01:00:00.000Z"};
 assert.throws(()=>markDocumentRequestPdfArchived(r,{actor:requester,document:{...document,ownerUid:"another-owner"},clock}),{code:"DOCUMENT_REQUEST_OWNER_MISMATCH"});
 assert.throws(()=>markDocumentRequestPdfArchived(r,{actor:requester,document:{...document,sha256:""},clock}),{code:"DOCUMENT_REQUEST_ARCHIVE_NOT_VERIFIED"});
 r=markDocumentRequestPdfArchived(r,{actor:requester,document,clock});
 assert.equal(r.status,"ISSUED");
 assert.equal(r.archiveStatus,"PDF_ARCHIVED");
 assert.equal(r.archiveFileId,"pdf-1");
 assert.equal(r.archiveFolderId,"folder-working");
 assert.equal(r.progressStage,"READY_FOR_SIGNATURE");
 assert.equal(r.audit.at(-1).action,"PDF_ARCHIVED");
});

test("authorization request completes only after the document reaches 05-Final Archive",()=>{
 let r=assignDocumentRequest(requested(),{actor:requester,assignee:ed,clock});
 r=decideDocumentRequest(r,{actor:ed,decision:"APPROVED",clock});
 r=markDocumentRequestIssued(r,{actor:requester,documentId:"doc-1",reference:"IRPA-PV-2026-000001",clock});
 const working={documentId:"doc-1",ownerUid:requester.uid,issuanceStatus:"ISSUED",fileId:"pdf-1",fileName:"IRPA-PV-2026-000001.pdf",archiveFolderId:"folder-working",archivePath:"Document Lifecycle/01-Working Documents/IRPA-DOC-doc-1",sha256:"b".repeat(64),archiveFileWebViewLink:"https://drive.example/pdf-1"};
 assert.throws(()=>markDocumentRequestFinalArchived(r,{actor:ed,document:{...working,status:"FINAL_ARCHIVE",finalArchiveStatus:"ARCHIVED",finalArchiveFileId:"final-pdf-1"},clock}),{code:"DOCUMENT_REQUEST_PDF_ARCHIVE_REQUIRED"});
 r=markDocumentRequestPdfArchived(r,{actor:requester,document:working,clock});
 const finalArchive={...working,status:"FINAL_ARCHIVE",finalArchiveStatus:"ARCHIVED",finalArchiveFileId:"final-pdf-1",finalArchiveFileWebViewLink:"https://drive.example/final-pdf-1",archiveFolderId:"folder-final",archivePath:"Document Lifecycle/05-Final Archive/IRPA-DOC-doc-1",finalArchivedAt:"2026-12-02T12:00:00.000Z"};
 assert.throws(()=>markDocumentRequestFinalArchived(r,{actor:ed,document:{...finalArchive,finalArchiveFileId:""},clock}),{code:"DOCUMENT_FINAL_ARCHIVE_NOT_VERIFIED"});
 r=markDocumentRequestFinalArchived(r,{actor:ed,document:finalArchive,clock});
 assert.equal(r.status,"COMPLETED");
 assert.equal(r.archiveStatus,"FINAL_ARCHIVED");
 assert.equal(r.progressStage,"FINAL_ARCHIVED");
 assert.equal(r.progressLabel,"Completed — filed in 05-Final Archive");
 assert.equal(r.finalArchiveFileId,"final-pdf-1");
 assert.equal(r.finalArchiveFileWebViewLink,"https://drive.example/final-pdf-1");
 assert.equal(r.finalArchivePath,finalArchive.archivePath);
 assert.equal(r.audit.at(-1).action,"FINAL_ARCHIVED");
});


test("owner tracker follows pending signature, completed signature and post-signature archive work",()=>{
 let r=assignDocumentRequest(requested(),{actor:requester,assignee:ed,clock});
 r=decideDocumentRequest(r,{actor:ed,decision:"APPROVED",clock});
 r=markDocumentRequestIssued(r,{actor:requester,documentId:"doc-2",reference:"IRPA-PV-2026-000002",clock});
 const issuedPdf={documentId:"doc-2",ownerUid:requester.uid,issuanceStatus:"ISSUED",fileId:"pdf-2",fileName:"IRPA-PV-2026-000002.pdf",archiveFolderId:"folder-2",archivePath:"Document Lifecycle/01-Working Documents/IRPA-DOC-doc-2",sha256:"c".repeat(64),status:"WORKING"};
 r=markDocumentRequestPdfArchived(r,{actor:requester,document:issuedPdf,clock});
 assert.equal(r.progressStage,"READY_FOR_SIGNATURE");
 r=markDocumentRequestLifecycleProgress(r,{actor:requester,document:{...issuedPdf,status:"PENDING_SIGNATURE",signatureEnvelopeId:"env-2",pendingSignerUid:"signer-2",pendingSignerLabel:"Assigned Finance Director"},clock});
 assert.equal(r.progressStage,"AWAITING_SIGNATURES");
 assert.equal(r.pendingWithUid,"signer-2");
 assert.equal(r.pendingWithLabel,"Assigned Finance Director");
 r=markDocumentRequestLifecycleProgress(r,{actor:ed,document:{...issuedPdf,status:"SIGNED",signatureEnvelopeId:"env-2"},clock});
 assert.equal(r.progressStage,"POST_SIGNATURE_PENDING");
 assert.equal(r.pendingWithUid,requester.uid);
 r=markDocumentRequestLifecycleProgress(r,{actor:requester,document:{...issuedPdf,status:"POST_SIGNATURE",signatureEnvelopeId:"env-2"},clock});
 assert.equal(r.progressStage,"FINAL_ARCHIVE_PENDING");
 assert.equal(r.pendingWithLabel,"Document owner — move the completed document to 05-Final Archive");
 assert.deepEqual(r.audit.slice(-3).map(item=>item.action),["DOCUMENT_STAGE_UPDATED","DOCUMENT_STAGE_UPDATED","DOCUMENT_STAGE_UPDATED"]);
});


test("owner tracker follows pending signature, completed signature and post-signature archive work",()=>{
 let r=assignDocumentRequest(requested(),{actor:requester,assignee:ed,clock});
 r=decideDocumentRequest(r,{actor:ed,decision:"APPROVED",clock});
 r=markDocumentRequestIssued(r,{actor:requester,documentId:"doc-2",reference:"IRPA-PV-2026-000002",clock});
 const issuedPdf={documentId:"doc-2",ownerUid:requester.uid,issuanceStatus:"ISSUED",fileId:"pdf-2",fileName:"IRPA-PV-2026-000002.pdf",archiveFolderId:"folder-2",archivePath:"Document Lifecycle/01-Working Documents/IRPA-DOC-doc-2",sha256:"c".repeat(64),status:"WORKING"};
 r=markDocumentRequestPdfArchived(r,{actor:requester,document:issuedPdf,clock});
 assert.equal(r.progressStage,"READY_FOR_SIGNATURE");
 r=markDocumentRequestLifecycleProgress(r,{actor:requester,document:{...issuedPdf,status:"PENDING_SIGNATURE",signatureEnvelopeId:"env-2",pendingSignerUid:"signer-2",pendingSignerLabel:"Assigned Finance Director"},clock});
 assert.equal(r.progressStage,"AWAITING_SIGNATURES");
 assert.equal(r.pendingWithUid,"signer-2");
 assert.equal(r.pendingWithLabel,"Assigned Finance Director");
 r=markDocumentRequestLifecycleProgress(r,{actor:ed,document:{...issuedPdf,status:"SIGNED",signatureEnvelopeId:"env-2"},clock});
 assert.equal(r.progressStage,"POST_SIGNATURE_PENDING");
 assert.equal(r.pendingWithUid,requester.uid);
 r=markDocumentRequestLifecycleProgress(r,{actor:requester,document:{...issuedPdf,status:"POST_SIGNATURE",signatureEnvelopeId:"env-2"},clock});
 assert.equal(r.progressStage,"FINAL_ARCHIVE_PENDING");
 assert.equal(r.pendingWithLabel,"Document owner — move the completed document to 05-Final Archive");
 assert.deepEqual(r.audit.slice(-3).map(item=>item.action),["DOCUMENT_STAGE_UPDATED","DOCUMENT_STAGE_UPDATED","DOCUMENT_STAGE_UPDATED"]);
});
